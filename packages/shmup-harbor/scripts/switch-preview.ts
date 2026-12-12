// scripts/switch-preview.ts — run a Switch build off the console and save
// frames, to see the port draw before copying anything to an SD card.
//
//   deno task switch:preview                       → build/switch/shmupX
//   deno task switch:preview build/switch/MyLevel  → that build
//
// It loads the build's own romfs/main.js — the very file the NRO boots — into
// a stand-in for nx.js: `screen` is a 1280x720 Skia canvas (@napi-rs/canvas,
// the same Skia nx.js draws with), `Image`, `FontFace`, `OffscreenCanvas`,
// `Switch.readFileSync` / `writeFileSync` and `navigator.getGamepads` behave
// as nx.js documents them, `requestAnimationFrame` is stepped by hand on a
// 60 Hz virtual clock, and Web Audio is a recorder that counts what plays.
// A scripted controller waits on the title, presses A, then flies and fires.
//
// Flags:
//   --frames <n>   how many frames to run (default 1500, 25 s of game)
//   --shots <list> comma-separated frames to save (default 60,300,700,1100,1499)
//   --out <dir>    where the PNGs go (default <build>/preview)
//
// What this cannot tell you: speed on a Tegra X1, how nx.js's own Skia build
// renders a font, and anything about sound beyond "it was asked to play".

import { join, resolve, toFileUrl } from "@std/path";
import { ensureDir } from "@std/fs";
import {
  createCanvas,
  GlobalFonts,
  Image as SkiaImage,
} from "npm:@napi-rs/canvas@0.1.80";
import { repoRoot } from "../lib/repo-root.ts";

const args = Deno.args.filter((a) => a !== "--");
const flag = (name: string, fallback: string) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args.splice(i, 2)[1] : fallback;
};
const FRAMES = Number(flag("--frames", "1500"));
const SHOTS = new Set(
  flag("--shots", "60,300,700,1100,1499").split(",").map(Number),
);
const buildDir = resolve(
  args[0] ?? join(repoRoot(), "build", "switch", "shmupX"),
);
const outArg = flag("--out", "");
const outDir = outArg ? resolve(outArg) : join(buildDir, "preview");
const romfsDir = join(buildDir, "romfs");
const sdDir = await Deno.makeTempDir({ prefix: "switch-sd-" });

// deno-lint-ignore no-explicit-any
const G = globalThis as any;

// ---- files
function mapPath(url: string | URL): string {
  const s = String(url);
  if (s.startsWith("romfs:/")) return join(romfsDir, s.slice(7));
  if (s.startsWith("sdmc:/")) return join(sdDir, s.slice(6));
  throw new Error(`unexpected path ${s}`);
}
const readFileSync = (url: string | URL): ArrayBuffer | null => {
  try {
    const bytes = Deno.readFileSync(mapPath(url));
    return bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    );
  } catch {
    return null;
  }
};
const writes: string[] = [];
G.Switch = {
  readFileSync,
  writeFileSync(url: string, data: string | Uint8Array) {
    const path = mapPath(url);
    Deno.mkdirSync(join(path, ".."), { recursive: true });
    if (typeof data === "string") Deno.writeTextFileSync(path, data);
    else Deno.writeFileSync(path, data);
    writes.push(String(url));
  },
  exit() {
    throw new Error("Switch.exit()");
  },
};

// ---- screen, pictures, fonts
const screenCanvas = createCanvas(1280, 720);
const screenCtx = screenCanvas.getContext("2d");
G.screen = { width: 1280, height: 720, getContext: () => screenCtx };
G.OffscreenCanvas = function (w: number, h: number) {
  return createCanvas(Math.max(1, w), Math.max(1, h));
};
G.Image = function NxImage() {
  const img = new SkiaImage();
  // deno-lint-ignore no-explicit-any
  const shell: any = { onload: null, onerror: null };
  Object.defineProperty(shell, "src", {
    set(url: string) {
      queueMicrotask(() => {
        const bytes = readFileSync(url);
        if (!bytes) return shell.onerror?.({ message: `no file ${url}` });
        img.onload = () => {
          shell.img = img;
          shell.width = img.width;
          shell.height = img.height;
          shell.onload?.();
        };
        img.onerror = (e: Error) => shell.onerror?.({ message: e.message });
        img.src = new Uint8Array(bytes);
      });
    },
  });
  return shell;
};
// The shim hands nx.js Image objects straight to drawImage; unwrap ours.
// deno-lint-ignore no-explicit-any
const rawDraw = screenCtx.drawImage.bind(screenCtx) as (...a: any[]) => void;
// deno-lint-ignore no-explicit-any
const unwrap = (src: any) => src?.img ?? src;
// deno-lint-ignore no-explicit-any
(screenCtx as any).drawImage = (src: any, ...rest: number[]) =>
  rawDraw(unwrap(src), ...rest);
const rawOffscreen = G.OffscreenCanvas;
G.OffscreenCanvas = function (w: number, h: number) {
  const canvas = rawOffscreen(w, h);
  const ctx = canvas.getContext("2d");
  const draw = ctx.drawImage.bind(ctx);
  // deno-lint-ignore no-explicit-any
  ctx.drawImage = (src: any, ...rest: number[]) => draw(unwrap(src), ...rest);
  return canvas;
};
G.FontFace = class {
  constructor(readonly family: string, source: ArrayBuffer) {
    GlobalFonts.register(new Uint8Array(source), family);
  }
  load() {
    return Promise.resolve(this);
  }
};
G.fonts = { add() {} };

// ---- clock and frames
let virtualMs = 0;
Object.defineProperty(G, "performance", {
  value: { now: () => virtualMs },
  configurable: true,
  writable: true,
});
let pending: ((t: number) => void) | null = null;
G.requestAnimationFrame = (cb: (t: number) => void) => {
  pending = cb;
  return 1;
};

// ---- controller
type Held = {
  a?: boolean;
  left?: boolean;
  right?: boolean;
  up?: boolean;
  plus?: boolean;
};
let held: Held = {};
Object.defineProperty(G, "navigator", {
  configurable: true,
  writable: true,
  value: {
    getGamepads() {
      const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
      if (held.a) buttons[1].pressed = true;
      if (held.plus) buttons[9].pressed = true;
      if (held.up) buttons[12].pressed = true;
      if (held.left) buttons[14].pressed = true;
      if (held.right) buttons[15].pressed = true;
      return [
        { connected: true, buttons, axes: [0, 0, 0, 0] },
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ];
    },
  },
});

// ---- audio recorder
const played: Record<string, number> = {};
let lastBuffer = "";
G.AudioContext = class {
  currentTime = 0;
  destination = {};
  decodeAudioData(bytes: ArrayBuffer) {
    // RIFF header: data size / byte rate.
    const view = new DataView(bytes);
    const rate = view.getUint32(28, true) || 1;
    return Promise.resolve({
      duration: (bytes.byteLength - 44) / rate,
      id: `${bytes.byteLength}`,
    });
  }
  createGain() {
    return { gain: { value: 1 }, connect() {}, disconnect() {} };
  }
  createBufferSource() {
    return {
      buffer: null as unknown,
      loop: false,
      onended: null,
      connect() {},
      disconnect() {},
      start() {
        // deno-lint-ignore no-explicit-any
        lastBuffer = String((this.buffer as any)?.duration?.toFixed(2));
        played[lastBuffer] = (played[lastBuffer] ?? 0) + 1;
      },
      stop() {},
    };
  }
};

// ---- boot
const logs: string[] = [];
const log = console.log;
console.log = (...a: unknown[]) => {
  logs.push(a.map(String).join(" "));
};
await import(toFileUrl(join(romfsDir, "main.js")).href);
for (let i = 0; i < 400 && !pending && !G.__SHMUPX_FAILED__; i++) {
  await new Promise((r) => setTimeout(r, 10));
}
console.log = log;
if (G.__SHMUPX_FAILED__ || !pending) {
  await ensureDir(outDir);
  await Deno.writeFile(
    join(outDir, "boot-failed.png"),
    screenCanvas.toBuffer("image/png"),
  );
  console.error(`boot failed — see ${join(outDir, "boot-failed.png")}`);
  console.error(logs.join("\n"));
  Deno.exit(1);
}

// ---- play
await ensureDir(outDir);
const saved: string[] = [];
const started = performance.now();
for (let frame = 0; frame < FRAMES; frame++) {
  // Title: wait, then tap A (and once more for any menu after it). After
  // that, keep tapping A (20 frames down, 10 up) so story pages advance and
  // the ship keeps firing, and sweep left and right.
  const t = frame;
  held = {};
  if ((t >= 200 && t < 206) || (t >= 260 && t < 266) || (t >= 320 && t < 326)) {
    held.a = true;
  }
  if (t >= 400) {
    held.a = t % 30 < 20;
    const phase = Math.floor(t / 90) % 2;
    held.left = phase === 0;
    held.right = phase === 1;
  }
  virtualMs += 1000 / 60;
  const cb = pending as ((t: number) => void) | null;
  pending = null;
  cb?.(virtualMs);
  if (G.__SHMUPX_FAILED__) {
    await Deno.writeFile(
      join(outDir, `failed-${frame}.png`),
      screenCanvas.toBuffer("image/png"),
    );
    console.error(
      `the game stopped at frame ${frame} — see failed-${frame}.png`,
    );
    Deno.exit(1);
  }
  if (SHOTS.has(frame)) {
    const file = join(outDir, `frame-${String(frame).padStart(5, "0")}.png`);
    await Deno.writeFile(file, screenCanvas.toBuffer("image/png"));
    saved.push(file);
  }
}

// deno-lint-ignore no-explicit-any
const ctxState = G.__PS2_CTX__ as any;
console.log(
  `ran ${FRAMES} frames in ${
    ((performance.now() - started) / 1000).toFixed(1)
  }s of virtual time`,
);
console.log(
  `scene at the end: ${ctxState?.scenes?.current ?? "?"}, score ${
    ctxState?.state?.score ?? "?"
  }`,
);
console.log(
  `sounds started: ${Object.values(played).reduce((a, b) => a + b, 0)}`,
);
console.log(`saves written: ${writes.length ? writes.join(", ") : "none"}`);
console.log(`frames saved:\n  ${saved.join("\n  ")}`);
await Deno.remove(sdDir, { recursive: true }).catch(() => {});
// Native canvas handles keep the event loop alive, so leave explicitly.
Deno.exit(0);
