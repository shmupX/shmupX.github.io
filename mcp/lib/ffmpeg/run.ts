// Running ffmpeg and ffprobe.
//
// Both are spawned directly with an argument array — never through a shell —
// and every argument is built by the tools from validated fields, so a tool
// call cannot smuggle in an option of its own. FFMPEG_PATH and FFPROBE_PATH
// name the binaries when they are not on PATH (a Windows install from a zip,
// say).
//
// Each file input is opened with `-protocol_whitelist file` (concat lists
// read through the same file-only whitelist), so a playlist or concat list inside
// the workspace cannot reach out to the network either.

const TAIL = 4000;

export function ffmpegBin(): string {
  return Deno.env.get("FFMPEG_PATH") ?? "ffmpeg";
}

export function ffprobeBin(): string {
  return Deno.env.get("FFPROBE_PATH") ?? "ffprobe";
}

/** FFMPEG_MCP_TIMEOUT_SEC, default 30 minutes. */
export function timeoutMs(): number {
  const sec = Number(Deno.env.get("FFMPEG_MCP_TIMEOUT_SEC") ?? 1800);
  return (Number.isFinite(sec) && sec > 0 ? sec : 1800) * 1000;
}

function notFound(bin: string): Error {
  return new Error(
    `Could not start "${bin}". Install ffmpeg (macOS: brew install ffmpeg; Windows: winget install Gyan.FFmpeg) ` +
      "or set FFMPEG_PATH / FFPROBE_PATH to the binaries.",
  );
}

/** The input options every file input gets. */
export const FILE_INPUT = ["-protocol_whitelist", "file"] as const;

export interface RunOptions {
  signal?: AbortSignal;
  /** Expected output duration in seconds, for progress. */
  duration?: number;
  /** Called with 0..1 as ffmpeg reports progress (at most once a second). */
  onProgress?: (fraction: number, seconds: number) => void;
}

export interface RunResult {
  args: string[];
  ms: number;
}

/**
 * Run ffmpeg with `args` (which should already hold -y or -n). Throws with
 * the tail of ffmpeg's own error output when it exits non-zero.
 */
export async function runFfmpeg(
  args: string[],
  opts: RunOptions = {},
): Promise<RunResult> {
  const full = [
    "-hide_banner",
    "-nostdin",
    "-loglevel",
    "error",
    "-progress",
    "pipe:1",
    "-nostats",
    ...args,
  ];
  const timeout = AbortSignal.timeout(timeoutMs());
  const signal = opts.signal
    ? AbortSignal.any([opts.signal, timeout])
    : timeout;
  const started = Date.now();
  let child: Deno.ChildProcess;
  try {
    child = new Deno.Command(ffmpegBin(), {
      args: full,
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
      signal,
    }).spawn();
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) throw notFound(ffmpegBin());
    throw err;
  }

  const progress = (async () => {
    let last = 0;
    let buf = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) {
      buf += decoder.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        // out_time_us is microseconds; out_time_ms is ALSO microseconds
        // (a long-standing ffmpeg misnomer), so read the honest one.
        const m = /^out_time_us=(\d+)/.exec(line);
        if (m && opts.onProgress && opts.duration && opts.duration > 0) {
          const now = Date.now();
          if (now - last < 1000) continue;
          last = now;
          const sec = Number(m[1]) / 1e6;
          opts.onProgress(Math.min(1, sec / opts.duration), sec);
        }
      }
    }
  })();

  const errText = (async () => {
    let text = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stderr) {
      text += decoder.decode(chunk, { stream: true });
      if (text.length > TAIL * 4) text = text.slice(-TAIL * 2);
    }
    return text.slice(-TAIL);
  })();

  const status = await child.status;
  await progress.catch(() => {});
  const stderr = (await errText.catch(() => "")).trim();

  if (!status.success) {
    if (timeout.aborted) {
      throw new Error(
        `ffmpeg was stopped after ${
          timeoutMs() / 1000
        }s. Raise FFMPEG_MCP_TIMEOUT_SEC for longer renders.`,
      );
    }
    if (opts.signal?.aborted) throw new Error("Cancelled.");
    throw new Error(
      `ffmpeg failed (exit ${status.code}).\n${stderr || "(no error output)"}`,
    );
  }
  return { args: full, ms: Date.now() - started };
}

/** ffprobe's JSON, raw. */
export async function ffprobeJson(
  path: string,
  signal?: AbortSignal,
): Promise<FfprobeJson> {
  let out: Deno.CommandOutput;
  try {
    out = await new Deno.Command(ffprobeBin(), {
      args: [
        "-v",
        "error",
        ...FILE_INPUT,
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        path,
      ],
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(60_000)])
        : AbortSignal.timeout(60_000),
    }).output();
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) throw notFound(ffprobeBin());
    throw err;
  }
  if (!out.success) {
    const msg = new TextDecoder().decode(out.stderr).trim().slice(-TAIL);
    throw new Error(`ffprobe could not read the file.\n${msg}`);
  }
  return JSON.parse(new TextDecoder().decode(out.stdout)) as FfprobeJson;
}

export interface FfprobeStream {
  index: number;
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  nb_frames?: string;
  duration?: string;
  sample_rate?: string;
  channels?: number;
  channel_layout?: string;
  bit_rate?: string;
  tags?: Record<string, string>;
  side_data_list?: { rotation?: number }[];
  disposition?: { attached_pic?: number };
}

export interface FfprobeJson {
  streams?: FfprobeStream[];
  format?: {
    format_name?: string;
    duration?: string;
    size?: string;
    bit_rate?: string;
  };
}

export interface MediaInfo {
  duration: number | null;
  size_bytes: number | null;
  container: string | null;
  bit_rate: number | null;
  video: {
    codec: string | null;
    width: number;
    height: number;
    fps: number | null;
    pix_fmt: string | null;
    rotation: number;
  } | null;
  audio: {
    codec: string | null;
    sample_rate: number | null;
    channels: number | null;
  } | null;
}

function num(v: string | number | undefined): number | null {
  const n = Number(v);
  return v === undefined || !Number.isFinite(n) ? null : n;
}

function rate(r: string | undefined): number | null {
  if (!r) return null;
  const [a, b] = r.split("/").map(Number);
  if (!b || !Number.isFinite(a) || a === 0) return null;
  return Math.round((a / b) * 1000) / 1000;
}

/** The handful of facts the tools and the model care about. */
export function summarizeProbe(json: FfprobeJson): MediaInfo {
  const streams = json.streams ?? [];
  // Cover art in an mp3/m4a is a "video" stream; it is not the picture.
  const v = streams.find((s) =>
    s.codec_type === "video" && !s.disposition?.attached_pic
  );
  const a = streams.find((s) => s.codec_type === "audio");
  const duration = num(json.format?.duration) ?? num(v?.duration) ??
    num(a?.duration);
  return {
    duration: duration === null ? null : Math.round(duration * 1000) / 1000,
    size_bytes: num(json.format?.size),
    container: json.format?.format_name ?? null,
    bit_rate: num(json.format?.bit_rate),
    video: v
      ? {
        codec: v.codec_name ?? null,
        width: v.width ?? 0,
        height: v.height ?? 0,
        fps: rate(v.avg_frame_rate) ?? rate(v.r_frame_rate),
        pix_fmt: v.pix_fmt ?? null,
        rotation: Number(
          v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ??
            v.tags?.rotate ?? 0,
        ),
      }
      : null,
    audio: a
      ? {
        codec: a.codec_name ?? null,
        sample_rate: num(a.sample_rate),
        channels: a.channels ?? null,
      }
      : null,
  };
}

export async function probe(
  path: string,
  signal?: AbortSignal,
): Promise<MediaInfo> {
  return summarizeProbe(await ffprobeJson(path, signal));
}

/** `ffmpeg -version`'s first line, or null when ffmpeg cannot be started. */
export async function ffmpegVersion(): Promise<string | null> {
  try {
    const out = await new Deno.Command(ffmpegBin(), {
      args: ["-hide_banner", "-version"],
      stdout: "piped",
      stderr: "null",
    }).output();
    return new TextDecoder().decode(out.stdout).split("\n")[0].trim() || null;
  } catch {
    return null;
  }
}
