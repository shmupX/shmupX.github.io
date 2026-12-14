// Presets, encoders and the video filter chain the render tools share.
//
// Everything here returns plain strings for ffmpeg's argument array. The only
// values that reach a filter expression are numbers the zod shapes already
// bounded and enum members, so a filter string can never carry a caller's
// text — which matters, because a filter graph can open files (movie=,
// amovie=) and would otherwise be a way around the workspace fence.

import { extname } from "@std/path";

/** Social presets. Every one is H.264 + AAC in an mp4 unless the output says otherwise. */
export const PRESETS = {
  vertical: {
    width: 1080,
    height: 1920,
    fps: 30,
    note: "9:16 for TikTok, Instagram Reels and YouTube Shorts",
  },
  landscape: {
    width: 1920,
    height: 1080,
    fps: 30,
    note: "16:9 for YouTube and the web",
  },
  square: {
    width: 1080,
    height: 1080,
    fps: 30,
    note: "1:1 for feeds",
  },
  portrait: {
    width: 1080,
    height: 1350,
    fps: 30,
    note: "4:5 for the Instagram feed",
  },
  preview_720p: {
    width: 1280,
    height: 720,
    fps: 30,
    note: "Small, quick 16:9 draft render",
  },
} as const;

export type PresetName = keyof typeof PRESETS;
export const PRESET_NAMES = Object.keys(PRESETS) as [
  PresetName,
  ...PresetName[],
];

export const FITS = ["pad", "crop", "blur", "stretch"] as const;
export type Fit = typeof FITS[number];

export const LOOKS = ["none", "arcade"] as const;
export type Look = typeof LOOKS[number];

export const SPEEDS = [
  "ultrafast",
  "veryfast",
  "fast",
  "medium",
  "slow",
] as const;
export type Speed = typeof SPEEDS[number];

export const VIDEO_OUT = [".mp4", ".mov", ".mkv", ".webm"] as const;
export const AUDIO_OUT = [".mp3", ".m4a", ".wav", ".ogg"] as const;
export const IMAGE_OUT = [".png", ".jpg", ".webp"] as const;

export interface FrameSpec {
  /** Target size; undefined keeps the source size (made even). */
  width?: number;
  height?: number;
  fps?: number;
  fit: Fit;
  /** 6-digit hex, no "#". */
  padColor: string;
  /** Nearest-neighbour scaling, for pixel art. */
  pixelPerfect: boolean;
  look: Look;
  /** For the arcade look: the vertical resolution the picture is reduced to. */
  pixelHeight: number;
  /** For the arcade look: bits kept per colour channel. */
  colorBits: number;
  scanlines: boolean;
}

/** A caller's colour (#000000, 000000 or black/white) as 6 hex digits. */
export function hexColor(c: string | undefined): string {
  if (!c) return "000000";
  const named: Record<string, string> = { black: "000000", white: "FFFFFF" };
  if (named[c.toLowerCase()]) return named[c.toLowerCase()];
  const m = /^#?([0-9a-fA-F]{6})$/.exec(c);
  if (!m) {
    throw new Error(`"${c}" is not a colour. Use a hex value like #1a1a2e.`);
  }
  return m[1].toUpperCase();
}

/**
 * The size, fps and fit a render asks for: an explicit width/height wins,
 * then the preset, then the source (made even, which yuv420p needs).
 */
export function resolveFrame(
  args: {
    preset?: PresetName;
    width?: number;
    height?: number;
    fps?: number;
  },
  source?: { width: number; height: number; fps: number | null } | null,
): { width?: number; height?: number; fps?: number } {
  const p = args.preset ? PRESETS[args.preset] : undefined;
  let width = args.width ?? p?.width;
  let height = args.height ?? p?.height;
  if ((width === undefined) !== (height === undefined)) {
    throw new Error("Give both width and height, or neither.");
  }
  if (width === undefined && source && source.width > 0) {
    width = source.width;
    height = source.height;
  }
  const even = (n: number | undefined) =>
    n === undefined ? undefined : Math.max(2, Math.round(n / 2) * 2);
  return {
    width: even(width),
    height: even(height),
    fps: args.fps ?? p?.fps ?? source?.fps ?? undefined,
  };
}

/**
 * The filter graph that turns one input picture into the target frame:
 * fit (pad / crop / blurred backdrop / stretch), the optional arcade look,
 * then constant fps and yuv420p. It has one unlabelled input and one
 * unlabelled output, so it works as -vf as is; `label` prefixes the internal
 * labels so several copies can live in one -filter_complex.
 */
export function videoChain(spec: FrameSpec, label = "x"): string {
  const { width: W, height: H } = spec;
  const flags = spec.pixelPerfect ? "neighbor" : "bicubic";
  const parts: string[] = [];
  let graph = "";

  if (W !== undefined && H !== undefined) {
    switch (spec.fit) {
      case "pad":
        parts.push(
          `scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=${flags}`,
          `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x${spec.padColor}`,
        );
        break;
      case "crop":
        parts.push(
          `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=${flags}`,
          `crop=${W}:${H}`,
        );
        break;
      case "stretch":
        parts.push(`scale=${W}:${H}:flags=${flags}`);
        break;
      case "blur": {
        // The picture whole in the middle, over a blurred, cropped copy of
        // itself: the usual way a 16:9 clip fills a 9:16 frame.
        const bg = `${label}bg`,
          fg = `${label}fg`,
          a = `${label}a`,
          b = `${label}b`;
        graph = `split[${a}][${b}];` +
          `[${a}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=24:2[${bg}];` +
          `[${b}]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=${flags}[${fg}];` +
          `[${bg}][${fg}]overlay=(W-w)/2:(H-h)/2`;
        break;
      }
    }
  } else {
    parts.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
  }

  if (spec.look === "arcade") {
    // Early-90s digitized-arcade look: drop to a low vertical resolution,
    // blow it back up with hard pixel edges, cut the colour depth, and lay
    // scanlines over it. Works on any size; the numbers are the knobs.
    if (W === undefined || H === undefined) {
      throw new Error(
        "The arcade look needs a target size: give a preset, or width and height.",
      );
    }
    const ph = Math.min(spec.pixelHeight, H);
    const keep = (0xff << (8 - spec.colorBits)) & 0xff;
    parts.push(
      `scale=-2:${ph}:flags=${spec.pixelPerfect ? "neighbor" : "area"}`,
      `scale=${W}:${H}:flags=neighbor`,
    );
    if (spec.colorBits < 8) {
      parts.push(
        `format=rgb24`,
        `lutrgb=r=bitand(val\\,${keep}):g=bitand(val\\,${keep}):b=bitand(val\\,${keep})`,
      );
    }
    if (spec.scanlines) {
      // One dark line per source row. drawgrid's cells are as wide as two
      // frames and start one frame to the right, so it draws no columns.
      const cell = Math.max(2, Math.round(H / ph));
      const t = Math.max(1, Math.round(cell / 3));
      parts.push(
        `drawgrid=x=iw:y=0:w=iw*2:h=${cell}:t=${t}:c=black@0.35`,
      );
    }
  }

  if (spec.fps) parts.push(`fps=${spec.fps}`);
  parts.push("setsar=1", "format=yuv420p");

  const chain = parts.join(",");
  return graph ? `${graph},${chain}` : chain;
}

/** Encoder options for a video file, chosen by its extension. */
export function videoCodecArgs(
  output: string,
  opts: { crf?: number; speed?: Speed } = {},
): string[] {
  const ext = extname(output).toLowerCase();
  if (ext === ".webm") {
    return [
      "-c:v",
      "libvpx-vp9",
      "-crf",
      String(opts.crf ?? 32),
      "-b:v",
      "0",
      "-row-mt",
      "1",
      "-deadline",
      "good",
      "-cpu-used",
      opts.speed === "slow" || opts.speed === "medium" ? "2" : "4",
    ];
  }
  return [
    "-c:v",
    "libx264",
    "-preset",
    opts.speed ?? "medium",
    "-crf",
    String(opts.crf ?? 20),
    "-profile:v",
    "high",
    "-pix_fmt",
    "yuv420p",
    ...(ext === ".mp4" || ext === ".mov" ? ["-movflags", "+faststart"] : []),
  ];
}

/** Encoder options for the audio of a file, chosen by its extension. */
export function audioCodecArgs(output: string): string[] {
  switch (extname(output).toLowerCase()) {
    case ".webm":
    case ".ogg":
      return ["-c:a", "libopus", "-b:a", "160k", "-ar", "48000"];
    case ".mp3":
      return ["-c:a", "libmp3lame", "-q:a", "2"];
    case ".wav":
      return ["-c:a", "pcm_s16le"];
    default:
      return ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"];
  }
}

/** Seconds from a number or "HH:MM:SS(.ms)" / "MM:SS(.ms)". */
export function seconds(v: number | string | undefined): number | undefined {
  if (v === undefined) return undefined;
  if (typeof v === "number") return v;
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(v.trim());
  if (m) return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  const n = Number(v);
  if (v.trim() !== "" && Number.isFinite(n)) return n;
  throw new Error(`"${v}" is not a time. Use seconds (12.5) or HH:MM:SS.ms.`);
}

/** A number as ffmpeg should read it: no exponent, at most 3 decimals. */
export function ts(n: number): string {
  return (Math.round(n * 1000) / 1000).toFixed(3).replace(/\.?0+$/, "") || "0";
}
