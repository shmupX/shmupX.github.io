// The ffmpeg tools, as one table.
//
// mcp/ffmpeg.ts registers this table with the MCP SDK; tests/ffmpeg_mcp_test.ts
// calls the same handlers directly against real ffmpeg. Each tool takes paths
// through the Workspace (mcp/lib/ffmpeg/workspace.ts), builds an argument
// array from fields its zod shape has already bounded, and runs it with
// runFfmpeg — there is no tool that passes caller text to ffmpeg as options
// or as a filter.

import { z } from "zod";
import { extname, join } from "@std/path";
import { encodeBase64 } from "@std/encoding/base64";

import {
  assertDistinct,
  IMAGE_EXTS,
  type Kind,
  kindOf,
  Workspace,
} from "./workspace.ts";
import {
  ffmpegBin,
  ffmpegVersion,
  FILE_INPUT,
  type MediaInfo,
  probe,
  runFfmpeg,
  timeoutMs,
} from "./run.ts";
import {
  AUDIO_OUT,
  audioCodecArgs,
  FITS,
  type FrameSpec,
  hexColor,
  IMAGE_OUT,
  LOOKS,
  PRESET_NAMES,
  PRESETS,
  resolveFrame,
  seconds,
  SPEEDS,
  ts,
  VIDEO_OUT,
  videoChain,
  videoCodecArgs,
} from "./filters.ts";

/** ─── plumbing ─────────────────────────────────────────────────────────── */

export interface Ctx {
  ws: Workspace;
  signal?: AbortSignal;
  /** 0..1 and a line saying what is running. */
  progress?: (fraction: number, message: string) => void;
}

export interface Image {
  data: string;
  mimeType: string;
}

export interface Outcome {
  payload: Record<string, unknown>;
  images?: Image[];
}

export interface FfmpegTool<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  title: string;
  description: string;
  shape: S;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
  run: (args: z.infer<z.ZodObject<S>>, ctx: Ctx) => Promise<Outcome>;
}

function tool<S extends z.ZodRawShape>(t: FfmpegTool<S>): FfmpegTool {
  return t as unknown as FfmpegTool;
}

const READ = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

// A render writes one new file; it replaces one only when asked to.
const WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const yn = (b: boolean) => (b ? "-y" : "-n");

async function rendered(
  ctx: Ctx,
  output: string,
  started: number,
  extra: Record<string, unknown> = {},
): Promise<Outcome> {
  const info = await probe(output, ctx.signal);
  return {
    payload: {
      output: ctx.ws.display(output),
      ...extra,
      ...info,
      took_seconds: Math.round((Date.now() - started) / 100) / 10,
    },
  };
}

function progressFor(ctx: Ctx, what: string, duration?: number | null) {
  return {
    signal: ctx.signal,
    duration: duration ?? undefined,
    onProgress: ctx.progress
      ? (f: number, sec: number) =>
        ctx.progress!(f, `${what}: ${ts(sec)}s of ${ts(duration ?? 0)}s`)
      : undefined,
  };
}

/** ─── shared input shapes ──────────────────────────────────────────────── */

const path = (what: string) => z.string().min(1).max(1024).describe(what);

const time = z.union([z.number().min(0), z.string().max(32)]);

const outputShape = {
  output: path(
    "Output file, relative to the workspace (e.g. renders/story.mp4). Folders are created.",
  ),
  overwrite: z.boolean().default(false).describe(
    "Replace the output if it already exists (default false: refuse).",
  ),
};

const frameShape = {
  preset: z.enum(PRESET_NAMES).optional().describe(
    "Size/fps preset: vertical 1080x1920 (TikTok, Reels, Shorts), landscape 1920x1080, " +
      "square 1080x1080, portrait 1080x1350, preview_720p. width/height override it.",
  ),
  width: z.number().int().min(16).max(7680).optional().describe(
    "Output width in px (give height too)",
  ),
  height: z.number().int().min(16).max(7680).optional().describe(
    "Output height in px (give width too)",
  ),
  fps: z.number().min(1).max(120).optional().describe(
    "Output frame rate (default: the preset's, else the source's)",
  ),
  fit: z.enum(FITS).default("pad").describe(
    "How a picture of another shape fills the frame: pad (letterbox), crop (fill and cut), " +
      "blur (whole picture over a blurred copy of itself), stretch",
  ),
  pad_color: z.string().max(16).optional().describe(
    "Letterbox colour for fit=pad, hex like #000000 (default black)",
  ),
  pixel_perfect: z.boolean().default(false).describe(
    "Nearest-neighbour scaling, for pixel art and sprites",
  ),
  look: z.enum(LOOKS).default("none").describe(
    "arcade: early-90s digitized arcade look (low-res pixels, reduced colour depth, scanlines)",
  ),
  pixel_height: z.number().int().min(60).max(1080).default(240).describe(
    "arcade look: rows of pixels the picture is reduced to (default 240)",
  ),
  color_bits: z.number().int().min(2).max(8).default(5).describe(
    "arcade look: bits kept per colour channel (default 5; 8 keeps all)",
  ),
  scanlines: z.boolean().default(true).describe(
    "arcade look: draw scanlines (default true)",
  ),
};

const encodeShape = {
  crf: z.number().int().min(0).max(51).optional().describe(
    "Quality: lower is better and bigger (default 20 for H.264, 32 for VP9)",
  ),
  speed: z.enum(SPEEDS).optional().describe(
    "Encoder speed/size trade-off (default medium)",
  ),
};

type FrameArgs = {
  preset?: (typeof PRESET_NAMES)[number];
  width?: number;
  height?: number;
  fps?: number;
  fit: FrameSpec["fit"];
  pad_color?: string;
  pixel_perfect: boolean;
  look: FrameSpec["look"];
  pixel_height: number;
  color_bits: number;
  scanlines: boolean;
};

function frameSpec(
  args: FrameArgs,
  source: MediaInfo["video"] | null | undefined,
  fallbackFps?: number,
): FrameSpec {
  const r = resolveFrame(args, source);
  return {
    width: r.width,
    height: r.height,
    fps: r.fps ?? fallbackFps,
    fit: args.fit,
    padColor: hexColor(args.pad_color),
    pixelPerfect: args.pixel_perfect,
    look: args.look,
    pixelHeight: args.pixel_height,
    colorBits: args.color_bits,
    scanlines: args.scanlines,
  };
}

const naturalSort = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** ─── tools ────────────────────────────────────────────────────────────── */

const info = tool({
  name: "ffmpeg_info",
  title: "ffmpeg setup",
  description:
    "Which ffmpeg this server runs, the workspace folders it may read and write, and the presets, " +
    "fits, looks and output formats the render tools accept. Call it first when unsure where files go.",
  shape: {},
  annotations: READ,
  run: async (_args, ctx) => ({
    payload: {
      ffmpeg: (await ffmpegVersion()) ??
        `not found (${ffmpegBin()}); install ffmpeg or set FFMPEG_PATH`,
      workspace: ctx.ws.roots,
      timeout_seconds: timeoutMs() / 1000,
      presets: PRESETS,
      fits: FITS,
      looks: LOOKS,
      video_outputs: VIDEO_OUT,
      audio_outputs: AUDIO_OUT,
      image_outputs: IMAGE_OUT,
    },
  }),
});

const listShape = {
  folder: z.string().max(1024).optional().describe(
    "Folder to list, relative to the workspace (default: its top)",
  ),
  recursive: z.boolean().default(true).describe("Include subfolders"),
  kind: z.enum(["all", "video", "audio", "image"]).default("all").describe(
    "Only this kind of media",
  ),
  limit: z.number().int().min(1).max(500).default(100),
  offset: z.number().int().min(0).default(0).describe(
    "Files to skip, for the next page",
  ),
};

const listFiles = tool({
  name: "ffmpeg_list_files",
  title: "List media in the workspace",
  description:
    "List video, audio and image files in the workspace, sorted by path, with size and modified time. " +
    "Paginated: when has_more is true, call again with offset=next_offset.",
  shape: listShape,
  annotations: READ,
  run: async (args, ctx) => {
    const root = await ctx.ws.folder(args.folder);
    const found: {
      path: string;
      kind: Kind;
      size_bytes: number;
      modified: string | null;
    }[] = [];
    let scanned = 0;
    const walk = async (dir: string) => {
      const entries: Deno.DirEntry[] = [];
      for await (const e of Deno.readDir(dir)) entries.push(e);
      entries.sort((a, b) => naturalSort(a.name, b.name));
      for (const e of entries) {
        if (++scanned > 50_000 || e.name.startsWith(".")) continue;
        const full = join(dir, e.name);
        if (e.isDirectory && args.recursive) await walk(full);
        else if (e.isFile) {
          const k = kindOf(e.name);
          if (!k || (args.kind !== "all" && args.kind !== k)) continue;
          const st = await Deno.stat(full);
          found.push({
            path: ctx.ws.display(full),
            kind: k,
            size_bytes: st.size,
            modified: st.mtime?.toISOString() ?? null,
          });
        }
      }
    };
    await walk(root);
    const page = found.slice(args.offset, args.offset + args.limit);
    const next = args.offset + page.length;
    return {
      payload: {
        folder: ctx.ws.display(root),
        total: found.length,
        count: page.length,
        offset: args.offset,
        files: page,
        has_more: next < found.length,
        ...(next < found.length ? { next_offset: next } : {}),
      },
    };
  },
});

const probeTool = tool({
  name: "ffmpeg_probe",
  title: "Probe a media file",
  description:
    "Read a media file's duration, size, container, and its video (codec, width, height, fps, " +
    "rotation) and audio (codec, sample rate, channels) streams with ffprobe.",
  shape: { path: path("Media file, relative to the workspace") },
  annotations: READ,
  run: async ({ path: p }, ctx) => {
    const abs = await ctx.ws.input(p);
    return { payload: { path: ctx.ws.display(abs), ...(await probe(abs)) } };
  },
});

const transcodeShape = {
  input: path("Source video (or audio) file"),
  ...outputShape,
  ...frameShape,
  ...encodeShape,
  start: time.optional().describe(
    "Start at this time (seconds or HH:MM:SS.ms)",
  ),
  duration: z.number().positive().max(86_400).optional().describe(
    "Keep this many seconds",
  ),
  mute: z.boolean().default(false).describe("Drop the audio"),
};

const transcode = tool({
  name: "ffmpeg_transcode",
  title: "Transcode / resize a video",
  description:
    "Re-encode a video to H.264/AAC mp4 (or mov/mkv, or VP9/Opus webm) at a social preset or any size, " +
    "fitting it by pad, crop, blurred backdrop or stretch, with an optional arcade look. An audio " +
    "output (.mp3/.m4a/.wav/.ogg) extracts the soundtrack instead. Examples: a 16:9 clip to a " +
    "TikTok-ready 9:16 → preset=vertical, fit=blur; pixel-art capture → pixel_perfect=true.",
  shape: transcodeShape,
  annotations: WRITE,
  run: async (args, ctx) => {
    const started = Date.now();
    const input = await ctx.ws.input(args.input);
    const output = await ctx.ws.output(
      args.output,
      [...VIDEO_OUT, ...AUDIO_OUT],
      args.overwrite,
    );
    assertDistinct(output, [input]);
    const src = await probe(input, ctx.signal);
    const start = seconds(args.start);
    const total = src.duration === null
      ? undefined
      : Math.max(0, src.duration - (start ?? 0));
    const dur = args.duration ?? total;
    const audioOut = (AUDIO_OUT as readonly string[]).includes(
      extname(output).toLowerCase(),
    );

    const a = [yn(args.overwrite)];
    if (start !== undefined) a.push("-ss", ts(start));
    a.push(...FILE_INPUT, "-i", input);
    if (args.duration !== undefined) a.push("-t", ts(args.duration));

    if (audioOut) {
      if (!src.audio) throw new Error("The input has no audio to extract.");
      a.push("-map", "0:a:0", "-vn", ...audioCodecArgs(output));
    } else {
      if (!src.video) {
        throw new Error(
          "The input has no video. Use ffmpeg_images_to_video to put audio under pictures.",
        );
      }
      a.push(
        "-map",
        "0:v:0",
        "-vf",
        videoChain(frameSpec(args, src.video)),
        ...videoCodecArgs(output, args),
      );
      if (src.audio && !args.mute) {
        a.push("-map", "0:a:0", ...audioCodecArgs(output));
      } else a.push("-an");
    }
    a.push(output);
    await runFfmpeg(a, progressFor(ctx, "Transcoding", dur));
    return rendered(ctx, output, started);
  },
});

const trimShape = {
  input: path("Source video or audio file"),
  ...outputShape,
  start: time.default(0).describe("Start time (seconds or HH:MM:SS.ms)"),
  end: time.optional().describe("End time (give end or duration)"),
  duration: z.number().positive().max(86_400).optional().describe(
    "Seconds to keep",
  ),
  copy: z.boolean().default(false).describe(
    "Cut without re-encoding: instant and lossless, but snaps to keyframes (start may be early). " +
      "Default false: frame-accurate re-encode.",
  ),
  ...encodeShape,
};

const trim = tool({
  name: "ffmpeg_trim",
  title: "Trim a clip",
  description:
    "Cut a section out of a video or audio file, from start to end (or for duration). Re-encodes for " +
    "a frame-accurate cut unless copy=true.",
  shape: trimShape,
  annotations: WRITE,
  run: async (args, ctx) => {
    const started = Date.now();
    const input = await ctx.ws.input(args.input);
    const inExt = extname(input).toLowerCase();
    const output = await ctx.ws.output(
      args.output,
      [...VIDEO_OUT, ...AUDIO_OUT],
      args.overwrite,
    );
    assertDistinct(output, [input]);
    const src = await probe(input, ctx.signal);
    const start = seconds(args.start) ?? 0;
    const end = seconds(args.end);
    let dur = args.duration;
    if (end !== undefined) {
      if (end <= start) throw new Error("end must be after start.");
      dur = end - start;
    }
    if (dur === undefined) {
      if (src.duration === null) throw new Error("Give end or duration.");
      dur = src.duration - start;
    }
    if (dur <= 0) throw new Error("start is past the end of the file.");

    const a = [
      yn(args.overwrite),
      "-ss",
      ts(start),
      ...FILE_INPUT,
      "-i",
      input,
    ];
    a.push("-t", ts(dur));
    if (args.copy) {
      if (extname(output).toLowerCase() !== inExt) {
        throw new Error(
          "copy=true keeps the streams as they are, so the output needs the input's extension.",
        );
      }
      a.push("-map", "0", "-c", "copy", "-avoid_negative_ts", "make_zero");
    } else {
      const audioOut = (AUDIO_OUT as readonly string[]).includes(
        extname(output).toLowerCase(),
      );
      if (src.video && !audioOut) {
        a.push("-map", "0:v:0", ...videoCodecArgs(output, args));
      } else a.push("-vn");
      if (src.audio) a.push("-map", "0:a:0", ...audioCodecArgs(output));
      else a.push("-an");
    }
    a.push(output);
    await runFfmpeg(a, progressFor(ctx, "Trimming", dur));
    return rendered(ctx, output, started);
  },
});

const concatShape = {
  inputs: z.array(path("Clip")).min(2).max(100).describe(
    "Video clips in play order. Sizes, frame rates and audio may differ; each is fitted to the output frame.",
  ),
  ...outputShape,
  ...frameShape,
  ...encodeShape,
};

const concat = tool({
  name: "ffmpeg_concat",
  title: "Join clips",
  description:
    "Join video clips end to end into one video. Every clip is scaled and fitted to one frame size " +
    "(the preset's, else the first clip's) and frame rate; a clip with no audio gets silence so the " +
    "soundtrack stays in sync.",
  shape: concatShape,
  annotations: WRITE,
  run: async (args, ctx) => {
    const started = Date.now();
    const inputs: string[] = [];
    for (const p of args.inputs) inputs.push(await ctx.ws.input(p));
    const output = await ctx.ws.output(args.output, VIDEO_OUT, args.overwrite);
    assertDistinct(output, inputs);

    const infos: MediaInfo[] = [];
    for (const [i, p] of inputs.entries()) {
      const m = await probe(p, ctx.signal);
      if (!m.video) throw new Error(`${args.inputs[i]} has no video.`);
      if (m.duration === null) {
        throw new Error(`${args.inputs[i]} has no readable duration.`);
      }
      infos.push(m);
    }
    const spec = frameSpec(args, infos[0].video, 30);
    const withAudio = infos.some((m) => m.audio);

    const a = [yn(args.overwrite)];
    for (const p of inputs) a.push(...FILE_INPUT, "-i", p);
    const graph: string[] = [];
    const pairs: string[] = [];
    let extra = inputs.length;
    infos.forEach((m, i) => {
      const d = ts(m.duration!);
      graph.push(
        `[${i}:v]${
          videoChain(spec, `c${i}`)
        },trim=end=${d},setpts=PTS-STARTPTS[v${i}]`,
      );
      if (withAudio) {
        let src = `${i}:a:0`;
        if (!m.audio) {
          a.push(
            "-f",
            "lavfi",
            "-t",
            d,
            "-i",
            "anullsrc=r=48000:cl=stereo",
          );
          src = `${extra++}:a`;
        }
        graph.push(
          `[${src}]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,` +
            `apad=whole_dur=${d},atrim=end=${d},asetpts=PTS-STARTPTS[a${i}]`,
        );
        pairs.push(`[v${i}][a${i}]`);
      } else pairs.push(`[v${i}]`);
    });
    graph.push(
      `${pairs.join("")}concat=n=${inputs.length}:v=1:a=${
        withAudio ? 1 : 0
      }[v]${withAudio ? "[a]" : ""}`,
    );
    a.push("-filter_complex", graph.join(";"), "-map", "[v]");
    a.push(...videoCodecArgs(output, args));
    if (withAudio) a.push("-map", "[a]", ...audioCodecArgs(output));
    a.push(output);
    const total = infos.reduce((s, m) => s + (m.duration ?? 0), 0);
    await runFfmpeg(a, progressFor(ctx, "Joining", total));
    return rendered(ctx, output, started, { clips: inputs.length });
  },
});

const slidesShape = {
  images: z.array(path("Image")).min(1).max(5000).optional().describe(
    "Images in order. Give this or folder.",
  ),
  folder: z.string().max(1024).optional().describe(
    "Use every image in this folder, in natural name order (frame2 before frame10)",
  ),
  seconds_per_image: z.number().min(0.001).max(600).default(2).describe(
    "How long each image stays on screen (default 2)",
  ),
  input_fps: z.number().min(0.01).max(120).optional().describe(
    "For a rendered frame sequence: frames per second of the sequence (overrides seconds_per_image)",
  ),
  audio: z.string().max(1024).optional().describe(
    "Soundtrack to put under the pictures (cut at the end of the pictures, silence if shorter)",
  ),
  audio_volume: z.number().min(0).max(4).default(1),
  fade_in: z.number().min(0).max(30).default(0).describe(
    "Seconds of fade from black at the start (video and audio)",
  ),
  fade_out: z.number().min(0).max(30).default(0).describe(
    "Seconds of fade to black at the end (video and audio)",
  ),
  ...outputShape,
  ...frameShape,
  preset: z.enum(PRESET_NAMES).default("vertical").describe(
    "Size/fps preset (default vertical 1080x1920). width/height override it.",
  ),
  ...encodeShape,
};

const slides = tool({
  name: "ffmpeg_images_to_video",
  title: "Images to video",
  description:
    "Render a list or folder of images (story frames, a slideshow, or a rendered frame sequence) into " +
    "a video, each shown for seconds_per_image (or at input_fps), fitted to the preset frame, with an " +
    "optional soundtrack, fades and arcade look. Default output: vertical 1080x1920 30fps, ready for " +
    "TikTok, Reels and Shorts.",
  shape: slidesShape,
  annotations: WRITE,
  run: async (args, ctx) => {
    const started = Date.now();
    const images: string[] = [];
    if (args.images && args.folder) {
      throw new Error("Give images or folder, not both.");
    }
    if (args.images) {
      for (const p of args.images) images.push(await ctx.ws.input(p));
    } else if (args.folder) {
      const dir = await ctx.ws.folder(args.folder);
      const names: string[] = [];
      for await (const e of Deno.readDir(dir)) {
        const ext = extname(e.name).toLowerCase();
        if (
          e.isFile && !e.name.startsWith(".") && ext !== ".gif" &&
          IMAGE_EXTS.includes(ext)
        ) names.push(e.name);
      }
      names.sort(naturalSort);
      if (names.length === 0) throw new Error("That folder has no images.");
      if (names.length > 5000) throw new Error("More than 5000 images.");
      for (const n of names) images.push(await ctx.ws.input(join(dir, n)));
    } else throw new Error("Give images or folder.");

    const audio = args.audio ? await ctx.ws.input(args.audio) : undefined;
    const output = await ctx.ws.output(args.output, VIDEO_OUT, args.overwrite);
    assertDistinct(output, audio ? [...images, audio] : images);

    const each = args.input_fps ? 1 / args.input_fps : args.seconds_per_image;
    const total = each * images.length;
    if (args.fade_in + args.fade_out > total) {
      throw new Error("The fades are longer than the video.");
    }
    const spec = frameSpec(args, null, args.input_fps ?? 30);

    // The concat demuxer reads a list of files with a duration each. The
    // last file is listed twice: the demuxer only honours a duration when
    // another entry follows it.
    const quote = (p: string) => `'${p.replaceAll("'", "'\\''")}'`;
    const lines = ["ffconcat version 1.0"];
    for (const p of images) {
      lines.push(`file ${quote(p)}`, `duration ${ts(each)}`);
    }
    lines.push(`file ${quote(images[images.length - 1])}`);
    const tmp = await Deno.makeTempDir({ prefix: "ffmpeg-mcp-" });
    const list = join(tmp, "list.ffconcat");
    await Deno.writeTextFile(list, lines.join("\n") + "\n");

    try {
      let vf = videoChain(spec);
      if (args.fade_in > 0) vf += `,fade=t=in:st=0:d=${ts(args.fade_in)}`;
      if (args.fade_out > 0) {
        vf += `,fade=t=out:st=${ts(total - args.fade_out)}:d=${
          ts(args.fade_out)
        }`;
      }
      const a = [
        yn(args.overwrite),
        "-f",
        "concat",
        "-safe",
        "0",
        ...FILE_INPUT,
        "-i",
        list,
      ];
      if (audio) a.push(...FILE_INPUT, "-i", audio);
      a.push("-map", "0:v:0", "-vf", vf, ...videoCodecArgs(output, args));
      if (audio) {
        const af = [`volume=${ts(args.audio_volume)}`];
        if (args.fade_in > 0) af.push(`afade=t=in:st=0:d=${ts(args.fade_in)}`);
        if (args.fade_out > 0) {
          af.push(
            `afade=t=out:st=${ts(total - args.fade_out)}:d=${
              ts(args.fade_out)
            }`,
          );
        }
        af.push("apad");
        a.push("-map", "1:a:0", "-af", af.join(","), ...audioCodecArgs(output));
      }
      a.push("-t", ts(total), output);
      await runFfmpeg(a, progressFor(ctx, "Rendering", total));
    } finally {
      await Deno.remove(tmp, { recursive: true }).catch(() => {});
    }
    return rendered(ctx, output, started, { images: images.length });
  },
});

const audioShape = {
  video: path("Video file"),
  audio: path("Audio file (music, voice-over)"),
  ...outputShape,
  mode: z.enum(["replace", "mix"]).default("replace").describe(
    "replace the video's sound, or mix the new audio over it",
  ),
  audio_volume: z.number().min(0).max(4).default(1).describe(
    "Volume of the new audio (1 = as is)",
  ),
  original_volume: z.number().min(0).max(4).default(1).describe(
    "mix mode: volume of the video's own sound",
  ),
  audio_start_at: z.number().min(0).max(86_400).default(0).describe(
    "Seconds into the video the new audio begins",
  ),
  loop_audio: z.boolean().default(false).describe(
    "Repeat the audio until the video ends",
  ),
  fade_in: z.number().min(0).max(30).default(0).describe(
    "Audio fade-in seconds",
  ),
  fade_out: z.number().min(0).max(30).default(0).describe(
    "Audio fade-out seconds at the end of the video",
  ),
  reencode_video: z.boolean().default(false).describe(
    "Re-encode the picture too (default false: copied untouched, which is fast). Needed when " +
      "the output container cannot hold the input's video codec, e.g. H.264 into .webm.",
  ),
  ...encodeShape,
};

const addAudio = tool({
  name: "ffmpeg_add_audio",
  title: "Put audio on a video",
  description:
    "Lay a soundtrack or voice-over on a video: replace its sound or mix with it, set volumes, start " +
    "the audio later, loop it, fade it. The output always lasts as long as the video; the picture is " +
    "copied untouched unless reencode_video=true.",
  shape: audioShape,
  annotations: WRITE,
  run: async (args, ctx) => {
    const started = Date.now();
    const video = await ctx.ws.input(args.video);
    const audio = await ctx.ws.input(args.audio);
    const output = await ctx.ws.output(args.output, VIDEO_OUT, args.overwrite);
    assertDistinct(output, [video, audio]);
    const v = await probe(video, ctx.signal);
    const au = await probe(audio, ctx.signal);
    if (!v.video || v.duration === null) {
      throw new Error(`${args.video} has no video.`);
    }
    if (!au.audio) throw new Error(`${args.audio} has no audio.`);
    const dur = v.duration;

    const a = [yn(args.overwrite), ...FILE_INPUT, "-i", video];
    if (args.loop_audio) a.push("-stream_loop", "-1");
    a.push(...FILE_INPUT, "-i", audio);

    let music = `[1:a:0]volume=${ts(args.audio_volume)}`;
    if (args.audio_start_at > 0) {
      music += `,adelay=${Math.round(args.audio_start_at * 1000)}:all=1`;
    }
    const graph: string[] = [];
    let tail: string;
    if (args.mode === "mix" && v.audio) {
      graph.push(`${music}[m]`);
      graph.push(`[0:a:0]volume=${ts(args.original_volume)}[o]`);
      tail =
        `[o][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,apad`;
    } else {
      tail = `${music},apad`;
    }
    if (args.fade_in > 0) tail += `,afade=t=in:st=0:d=${ts(args.fade_in)}`;
    if (args.fade_out > 0) {
      tail += `,afade=t=out:st=${ts(Math.max(0, dur - args.fade_out))}:d=${
        ts(args.fade_out)
      }`;
    }
    graph.push(`${tail}[aout]`);
    a.push(
      "-filter_complex",
      graph.join(";"),
      "-map",
      "0:v:0",
      "-map",
      "[aout]",
    );
    if (args.reencode_video) a.push(...videoCodecArgs(output, args));
    else {
      a.push("-c:v", "copy");
      if ([".mp4", ".mov"].includes(extname(output).toLowerCase())) {
        a.push("-movflags", "+faststart");
      }
    }
    a.push(...audioCodecArgs(output), "-t", ts(dur), output);
    await runFfmpeg(a, progressFor(ctx, "Mixing audio", dur));
    return rendered(ctx, output, started);
  },
});

const POSITIONS = [
  "top_left",
  "top_right",
  "bottom_left",
  "bottom_right",
  "center",
] as const;

const overlayShape = {
  video: path("Video file"),
  image: path("Image to lay over it (PNG with transparency works best)"),
  ...outputShape,
  position: z.enum(POSITIONS).default("bottom_right"),
  margin: z.number().int().min(0).max(2000).default(32).describe(
    "Pixels from the edges",
  ),
  width: z.number().int().min(4).max(7680).optional().describe(
    "Scale the image to this width in px (keeps its shape)",
  ),
  opacity: z.number().min(0).max(1).default(1),
  start: z.number().min(0).max(86_400).optional().describe(
    "Show from this second (default: the start)",
  ),
  end: z.number().min(0).max(86_400).optional().describe(
    "Show until this second (default: the end)",
  ),
  ...encodeShape,
};

const overlay = tool({
  name: "ffmpeg_overlay_image",
  title: "Overlay an image (logo, watermark, title card)",
  description:
    "Lay an image over a video at a corner or the centre, optionally scaled, faded and only for a " +
    "time window — a channel logo, watermark or title card. Audio is kept.",
  shape: overlayShape,
  annotations: WRITE,
  run: async (args, ctx) => {
    const started = Date.now();
    const video = await ctx.ws.input(args.video);
    const image = await ctx.ws.input(args.image);
    const output = await ctx.ws.output(args.output, VIDEO_OUT, args.overwrite);
    assertDistinct(output, [video, image]);
    const v = await probe(video, ctx.signal);
    if (!v.video) throw new Error(`${args.video} has no video.`);
    if (
      args.start !== undefined && args.end !== undefined &&
      args.end <= args.start
    ) throw new Error("end must be after start.");

    const m = args.margin;
    const xy: Record<(typeof POSITIONS)[number], string> = {
      top_left: `x=${m}:y=${m}`,
      top_right: `x=W-w-${m}:y=${m}`,
      bottom_left: `x=${m}:y=H-h-${m}`,
      bottom_right: `x=W-w-${m}:y=H-h-${m}`,
      center: `x=(W-w)/2:y=(H-h)/2`,
    };
    let logo = "[1:v]";
    if (args.width) logo += `scale=${args.width}:-1,`;
    logo += `format=rgba,colorchannelmixer=aa=${ts(args.opacity)}[wm]`;
    let ov = `[0:v][wm]overlay=${xy[args.position]}:format=auto`;
    if (args.start !== undefined || args.end !== undefined) {
      const s = ts(args.start ?? 0);
      const e = ts(args.end ?? 1e9);
      ov += `:enable='between(t,${s},${e})'`;
    }
    ov += `,format=yuv420p[v]`;
    const a = [
      yn(args.overwrite),
      ...FILE_INPUT,
      "-i",
      video,
      ...FILE_INPUT,
      "-i",
      image,
      "-filter_complex",
      `${logo};${ov}`,
      "-map",
      "[v]",
      ...videoCodecArgs(output, args),
    ];
    if (v.audio) a.push("-map", "0:a:0", ...audioCodecArgs(output));
    a.push(output);
    await runFfmpeg(a, progressFor(ctx, "Overlaying", v.duration));
    return rendered(ctx, output, started);
  },
});

const framesShape = {
  input: path("Video file"),
  output_folder: path("Folder for the frames, relative to the workspace"),
  prefix: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).default("frame").describe(
    "File name prefix (letters, digits, _ and -)",
  ),
  format: z.enum(["jpg", "png", "webp"]).default("jpg"),
  at: z.array(time).min(1).max(100).optional().describe(
    "Exact times to grab (seconds or HH:MM:SS.ms)",
  ),
  every_seconds: z.number().min(0.04).max(3600).optional().describe(
    "Grab one frame every N seconds (up to 100)",
  ),
  count: z.number().int().min(1).max(100).optional().describe(
    "Grab this many frames spread evenly (default 1, from the middle)",
  ),
  width: z.number().int().min(16).max(7680).optional().describe(
    "Scale frames to this width (keeps shape)",
  ),
  overwrite: z.boolean().default(false),
  include_images: z.boolean().default(false).describe(
    "Also return up to 4 of the frames as images in the result, to look at them",
  ),
};

const frames = tool({
  name: "ffmpeg_extract_frames",
  title: "Grab frames / thumbnails",
  description:
    "Save still frames from a video as jpg/png/webp: at given times, every N seconds, or N spread " +
    "evenly (a cover thumbnail is count=1). include_images=true returns up to 4 of them for a look.",
  shape: framesShape,
  annotations: WRITE,
  run: async (args, ctx) => {
    const input = await ctx.ws.input(args.input);
    const v = await probe(input, ctx.signal);
    if (!v.video) throw new Error(`${args.input} has no video.`);
    const dur = v.duration ?? 0;
    const given = [args.at, args.every_seconds, args.count].filter((x) =>
      x !== undefined
    );
    if (given.length > 1) {
      throw new Error("Give only one of at, every_seconds or count.");
    }
    let times: number[];
    if (args.at) times = args.at.map((t) => seconds(t)!);
    else if (args.every_seconds) {
      times = [];
      for (let t = 0; t < dur && times.length < 100; t += args.every_seconds) {
        times.push(t);
      }
    } else {
      const n = args.count ?? 1;
      times = Array.from({ length: n }, (_, i) => (dur * (i + 0.5)) / n);
    }
    const bad = times.find((t) => dur > 0 && t >= dur);
    if (bad !== undefined) {
      throw new Error(`${ts(bad)}s is past the end (${ts(dur)}s).`);
    }

    const folder = await ctx.ws.outputFolder(args.output_folder);
    const pad = String(times.length).length < 3
      ? 3
      : String(times.length).length;
    const saved: { path: string; time: number }[] = [];
    const images: Image[] = [];
    for (const [i, t] of times.entries()) {
      const name = `${args.prefix}_${
        String(i + 1).padStart(pad, "0")
      }.${args.format}`;
      const out = await ctx.ws.output(
        join(folder, name),
        [`.${args.format}`],
        args.overwrite,
      );
      const a = [yn(args.overwrite), "-ss", ts(t), ...FILE_INPUT, "-i", input];
      a.push("-frames:v", "1", "-map", "0:v:0");
      if (args.width) a.push("-vf", `scale=${args.width}:-2`);
      if (args.format === "jpg") a.push("-q:v", "2");
      a.push("-update", "1", out);
      await runFfmpeg(a, { signal: ctx.signal });
      ctx.progress?.(
        (i + 1) / times.length,
        `Frame ${i + 1} of ${times.length}`,
      );
      saved.push({
        path: ctx.ws.display(out),
        time: Math.round(t * 1000) / 1000,
      });
      if (args.include_images && images.length < 4) {
        const bytes = await Deno.readFile(out);
        if (bytes.length <= 1_500_000) {
          images.push({
            data: encodeBase64(bytes),
            mimeType: args.format === "jpg"
              ? "image/jpeg"
              : `image/${args.format}`,
          });
        }
      }
    }
    return {
      payload: { folder: ctx.ws.display(folder), frames: saved },
      images,
    };
  },
});

const gifShape = {
  input: path("Video file"),
  ...outputShape,
  start: time.default(0).describe("Start time (seconds or HH:MM:SS.ms)"),
  duration: z.number().positive().max(60).optional().describe(
    "Seconds to include (default: up to 10)",
  ),
  fps: z.number().int().min(1).max(50).default(12),
  width: z.number().int().min(16).max(1920).default(480).describe(
    "Width in px (height keeps the shape)",
  ),
  pixel_perfect: z.boolean().default(false).describe(
    "Nearest-neighbour scaling, for pixel art",
  ),
  loop: z.boolean().default(true).describe("Loop forever (default true)"),
};

const gif = tool({
  name: "ffmpeg_make_gif",
  title: "Make a GIF",
  description:
    "Turn a stretch of video into an animated GIF with a palette made for that clip (clean colours, " +
    "small file). Good for previews, READMEs and posts that take GIFs.",
  shape: gifShape,
  annotations: WRITE,
  run: async (args, ctx) => {
    const started = Date.now();
    const input = await ctx.ws.input(args.input);
    const output = await ctx.ws.output(args.output, [".gif"], args.overwrite);
    assertDistinct(output, [input]);
    const v = await probe(input, ctx.signal);
    if (!v.video) throw new Error(`${args.input} has no video.`);
    const start = seconds(args.start) ?? 0;
    const dur = args.duration ??
      Math.min(10, Math.max(0.1, (v.duration ?? 10) - start));
    const flags = args.pixel_perfect ? "neighbor" : "lanczos";
    const width = Math.round(args.width / 2) * 2;
    const graph =
      `fps=${args.fps},scale=${width}:-2:flags=${flags},split[a][b];` +
      `[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`;
    await runFfmpeg([
      yn(args.overwrite),
      "-ss",
      ts(start),
      "-t",
      ts(dur),
      ...FILE_INPUT,
      "-i",
      input,
      "-filter_complex",
      graph,
      "-loop",
      args.loop ? "0" : "-1",
      output,
    ], progressFor(ctx, "Making GIF", dur));
    return rendered(ctx, output, started);
  },
});

export const FFMPEG_TOOLS: FfmpegTool[] = [
  info,
  listFiles,
  probeTool,
  transcode,
  trim,
  concat,
  slides,
  addAudio,
  overlay,
  frames,
  gif,
];
