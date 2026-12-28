// A QuickJS game run by Deno alone: no browser, no window.
//
// `openGame(dir)` boots a game folder (athena.ini, main.js, assets/…, the
// shape `deno task build:ps2` writes and /quickjs/ plays) in the same sandbox
// the page uses (./sandbox.ts), over a PS2Host that keeps the last frame's
// rects, sprites and text as data instead of drawing them. A script or a test
// presses buttons, steps frames and reads what was on screen; the clock is the
// caller's, so a run is the same every time and as fast as the machine allows.
//
// `deno task quickjs:run <dir>` (scripts/quickjs-run.ts) is the command line.

import { join, resolve } from "@std/path";
import {
  createRuntime,
  PAD_BUTTONS,
  type PS2Host,
} from "@easierbycode/svelte-ps2";
import { bootScript, isTextPath, parseAthenaIni } from "../ps2/web-files.ts";
import { createNativeGlobals } from "../ps2/web-native.ts";
import { WebPadSource } from "../ps2/web-pads.ts";
import { createWebSound } from "../ps2/web-sound.ts";
import { createSandbox, type Sandbox, type SandboxLimits } from "./sandbox.ts";

export {
  createSandbox,
  GuestError,
  loadQuickJS,
  type Sandbox,
  type SandboxLimits,
  type SandboxOptions,
} from "./sandbox.ts";

/** What one frame put on the screen, in the order it was drawn. */
export type Drawn =
  | { kind: "rect"; x: number; y: number; w: number; h: number }
  | {
    kind: "image";
    path: string;
    x: number;
    y: number;
    w: number;
    h: number;
  }
  | { kind: "text"; text: string; x: number; y: number };

export interface HeadlessOptions {
  limits?: SandboxLimits;
  /** Where the game's console.log goes. */
  log?: (line: string) => void;
  /** Milliseconds a frame adds to the game's clock. Default 1000 / 60. */
  frameMs?: number;
}

export interface HeadlessGame {
  /** Run `frames` frames (default 1) with these buttons held. */
  step(frames?: number, held?: number): void;
  /** What the last frame drew. */
  readonly screen: readonly Drawn[];
  /** Frames run so far. */
  readonly frames: number;
  /** The names of the sounds asked for, oldest first (the last 64). */
  readonly sounds: readonly string[];
  /** What the game wrote with std.open(…, "w"), by path. */
  readonly saved: ReadonlyMap<string, string>;
  readonly sandbox: Sandbox;
  close(): void;
}

/** The buttons `--press` and `step` name: START, CROSS, UP, L1… */
export const BUTTONS: Readonly<Record<string, number>> = PAD_BUTTONS;

/** A PNG's width and height, from its header. */
async function pngSize(
  path: string,
): Promise<{ width: number; height: number }> {
  using file = await Deno.open(path);
  const head = new Uint8Array(24);
  const read = await file.read(head);
  const view = new DataView(head.buffer);
  if (read !== 24 || view.getUint32(0) !== 0x89504e47) {
    throw new Error(`${path} is not a PNG`);
  }
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Every file under `dir`, `/`-separated and relative to it. */
async function listFiles(dir: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for await (const entry of Deno.readDir(join(dir, prefix))) {
    const at = prefix + entry.name;
    if (entry.isDirectory) out.push(...await listFiles(dir, at + "/"));
    else if (entry.isFile) out.push(at);
  }
  return out;
}

/** Boot the game in `dir`, up to its first frame. */
export async function openGame(
  dir: string,
  options: HeadlessOptions = {},
): Promise<HeadlessGame> {
  const root = resolve(dir);
  const paths = await listFiles(root);
  const known = new Set(paths);
  const ini = known.has("athena.ini")
    ? parseAthenaIni(await Deno.readTextFile(join(root, "athena.ini")))
    : {};
  const script = bootScript(ini);
  if (!known.has(script)) throw new Error(`${root} has no ${script}`);

  const texts = new Map<string, string>();
  const sizes = new Map<string, { width: number; height: number }>();
  await Promise.all(paths.map(async (path) => {
    if (isTextPath(path)) {
      texts.set(path, await Deno.readTextFile(join(root, path)));
    } else if (/\.png$/i.test(path)) {
      sizes.set(path, await pngSize(join(root, path)));
    }
  }));

  let drawing: Drawn[] = [];
  let screen: Drawn[] = [];
  const pads = new WebPadSource({
    target: { addEventListener() {}, removeEventListener() {} },
    gamepads: () => [],
  });
  const host: PS2Host = {
    screen: { width: 640, height: 448 },
    beginFrame: () => void (drawing = []),
    endFrame: () => void (screen = drawing),
    drawRect: (x, y, w, h) => drawing.push({ kind: "rect", x, y, w, h }),
    createImage: (path) => {
      const size = sizes.get(path);
      if (!size) throw new Error(`the game has no image ${path}`);
      return { path, ...size };
    },
    drawImage: (image, _sx, _sy, _sw, _sh, x, y, w, h) =>
      drawing.push({
        kind: "image",
        path: (image as unknown as { path: string }).path,
        x,
        y,
        w,
        h,
      }),
    createFont: () => ({}),
    drawText: (_font, x, y, text) => drawing.push({ kind: "text", text, x, y }),
    // AthenaEnv's built-in font, near enough: about 7 x 12 a glyph.
    measureText: (_font, text, scale = 1) => ({
      width: text.length * 7 * scale,
      height: 12 * scale,
    }),
    padHeld: (mask) => pads.held(mask),
    padFresh: (mask) => pads.fresh(mask),
    padAxis: () => 0,
    loadFile: () => null,
    writeFile: () => {},
  };

  let clock = 0;
  let frames = 0;
  const saved = new Map<string, string>();
  const sound = createWebSound({
    context: null,
    load: () => Promise.resolve(null),
  });
  const runtime = createRuntime(host);
  const sandbox = await createSandbox({
    source: await Deno.readTextFile(join(root, script)),
    filename: script,
    globals: createNativeGlobals({
      runtime,
      files: {
        has: (path) => known.has(path),
        text: (path) => texts.get(path) ?? null,
      },
      storage: {
        load: (path) => saved.get(path) ?? null,
        save: (path, data) => void saved.set(path, data),
      },
      now: () => clock,
      sound: sound.module,
    }),
    now: () => clock,
    log: options.log,
    limits: options.limits,
  });
  runtime.Screen.display(() => sandbox.frame());

  return {
    step(count = 1, held = 0) {
      pads.scripted.set(held);
      for (let i = 0; i < count; i++) {
        pads.refresh();
        runtime.tick();
        frames++;
        clock += options.frameMs ?? 1000 / 60;
      }
    },
    get screen() {
      return screen;
    },
    get frames() {
      return frames;
    },
    get sounds() {
      return sound.log.map((event) => event.key);
    },
    saved,
    sandbox,
    close() {
      sandbox.dispose();
      pads.destroy();
    },
  };
}
