// The Switch boot script: what nx.js evaluates as romfs:/main.js.
//
// `deno task build:switch` bundles this file, then appends the PS2 build's own
// main.js wrapped in a function (lib/switch/build.ts), so the console's game
// code runs unmodified. This half:
//
//   1. reads the build's file list (romfs:/game/files.json);
//   2. preloads every PNG as an nx.js Image, every TrueType face as a
//      FontFace and every WAV as a Web Audio buffer, drawing progress;
//   3. installs AthenaEnv's globals over the screen's 2D context
//      (./nx-athena.ts) — which shadows nx.js's own `Image`, so that is
//      captured first;
//   4. parks a frame driver on `__PS2_HOST_LOOP__`, which main.js's last
//      statement hands its frame to instead of spinning (runtime-entry.ts),
//      and runs main.js.
//
// The + button exits an nx.js app by default. Here it is START, so the exit
// is held back unless − is held with it.
//
// Nothing here may import anything that needs Deno, Node or a DOM: nx.js is a
// V8 with web APIs and the Switch's own `Switch` namespace, and no `document`.

import {
  athenaPath,
  createAthenaGlobals,
  installAthenaGlobals,
  type NxHost,
  type Picture,
  type SoundBuffer,
  type Surface,
} from "./nx-athena.ts";

// deno-lint-ignore no-explicit-any
const G = globalThis as any;
// nx.js's own Image, before AthenaEnv's takes the name.
const NxImage = G.Image;
const SwitchNs = G.Switch;

const ROMFS = "romfs:/game/";
// Each build saves under its own name (sdmc:/switch/<name>/save/), so a
// rando build and the base game keep separate high scores.
let SAVE_DIR = "sdmc:/switch/shmupX/save/";

const ctx = G.screen.getContext("2d");
const W: number = G.screen.width || 1280;
const H: number = G.screen.height || 720;

const decoder = new TextDecoder();
function readBytes(url: string): ArrayBuffer | null {
  try {
    return SwitchNs.readFileSync(url) ?? null;
  } catch {
    return null;
  }
}
const readTextAt = (url: string) => {
  const bytes = readBytes(url);
  return bytes ? decoder.decode(bytes) : null;
};

function say(lines: string[], color = "#d8ecd2"): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = color;
  ctx.font = "24px system-ui";
  ctx.textBaseline = "top";
  lines.forEach((line, i) => ctx.fillText(line, 48, 48 + i * 34));
}

function fail(error: unknown): void {
  const message = error instanceof Error
    ? `${error.message}\n${error.stack ?? ""}`
    : String(error);
  say(
    [
      "shmupX stopped:",
      ...message.split("\n").slice(0, 14),
      "",
      "Press − and + to exit.",
    ],
    "#ff8a80",
  );
  G.__SHMUPX_FAILED__ = true;
}

function loadPicture(path: string): Promise<Picture> {
  return new Promise((resolve, reject) => {
    const img = new NxImage();
    img.onload = () => resolve(img);
    img.onerror = (e: { message?: string }) =>
      reject(new Error(`could not load ${path}: ${e?.message ?? "error"}`));
    img.src = ROMFS + path;
  });
}

function familyFor(path: string): string {
  return "shmupx-" +
    path.replace(/^.*\//, "").replace(/\.[^.]*$/, "").replace(/[^\w-]/g, "");
}

async function boot(): Promise<void> {
  say(["shmupX", "loading…"]);
  const list = readTextAt(ROMFS + "files.json");
  if (!list) {
    throw new Error(
      "romfs:/game/files.json is missing — rebuild with deno task build:switch",
    );
  }
  // `files`: every path main.js may ask for, as the PS2 build names them.
  // `sounds`: each sound path main.js names -> the WAV the build converted
  // it to (effects are SPU2 ADPCM on a PS2; the Switch plays PCM).
  const manifest: {
    name?: string;
    files: string[];
    sounds: Record<string, string>;
  } = JSON.parse(list);
  if (manifest.name && /^[A-Za-z0-9._-]+$/.test(manifest.name)) {
    SAVE_DIR = `sdmc:/switch/${manifest.name}/save/`;
  }
  const files = manifest.files;
  const carried = new Set(files);

  // Pictures.
  const pictures = new Map<string, Picture>();
  const pngs = files.filter((f) => f.endsWith(".png"));
  let done = 0;
  await Promise.all(pngs.map(async (path) => {
    pictures.set(path, await loadPicture(path));
    say(["shmupX", `loading pictures ${++done}/${pngs.length}`]);
  }));

  // Fonts: the build's TrueType faces, and a monospace stand-in for
  // AthenaEnv's built-in font (the fat runtime carries Geist Mono).
  const families = new Map<string, string>();
  for (const path of files.filter((f) => /\.(ttf|otf)$/i.test(f))) {
    const bytes = readBytes(ROMFS + path);
    if (!bytes) continue;
    const face = new G.FontFace(familyFor(path), bytes);
    await face.load?.();
    G.fonts.add(face);
    families.set(path, familyFor(path));
  }
  let builtin = "system-ui";
  const geist = readBytes("romfs:/GeistMono.ttf");
  if (geist) {
    try {
      const face = new G.FontFace("shmupx-builtin", geist);
      await face.load?.();
      G.fonts.add(face);
      builtin = "shmupx-builtin";
    } catch { /* system-ui it is */ }
  }

  // Sounds. A build with no AudioContext, or one that cannot decode, plays
  // silent: the port's sound layer falls back on its own when `Sound` is not
  // there.
  let audio: NxHost["audio"] = null;
  const wavs = Object.entries(manifest.sounds ?? {});
  if (wavs.length && typeof G.AudioContext === "function") {
    try {
      const context = new G.AudioContext();
      const buffers = new Map<string, SoundBuffer>();
      done = 0;
      for (const [path, wav] of wavs) {
        const bytes = readBytes(ROMFS + wav);
        if (bytes) buffers.set(path, await context.decodeAudioData(bytes));
        say(["shmupX", `loading sounds ${++done}/${wavs.length}`]);
      }
      audio = { context, buffer: (path) => buffers.get(path) ?? null };
    } catch (error) {
      console.log(`sound off: ${(error as Error).message}`);
      audio = null;
    }
  }

  const host: NxHost = {
    ctx,
    screenWidth: W,
    screenHeight: H,
    picture: (path) => pictures.get(path) ?? null,
    surface: (
      w,
      h,
    ) => (typeof G.OffscreenCanvas === "function"
      ? new G.OffscreenCanvas(w, h) as Surface
      : null),
    fontFamily: (path) =>
      path === null ? builtin : `${families.get(path) ?? builtin}, system-ui`,
    gamepads: () => G.navigator.getGamepads(),
    has: (path) => carried.has(path),
    readText: (path) => (carried.has(path) ? readTextAt(ROMFS + path) : null),
    storage: {
      load: (path) => readTextAt(SAVE_DIR + athenaPath(path)),
      save: (path, data) => {
        try {
          SwitchNs.writeFileSync(SAVE_DIR + athenaPath(path), data);
        } catch (error) {
          console.log(`could not save ${path}: ${(error as Error).message}`);
        }
      },
    },
    now: () => G.performance.now(),
    audio,
    boldFaces: G.__PS2_FONT_BOLD__ !== false,
  };

  installAthenaGlobals(createAthenaGlobals(host));

  // main.js hands its frame here instead of spinning forever.
  G.__PS2_HOST_LOOP__ = (frame: () => void) => {
    const step = () => {
      if (G.__SHMUPX_FAILED__) return;
      try {
        frame();
      } catch (error) {
        fail(error);
        return;
      }
      G.requestAnimationFrame(step);
    };
    G.requestAnimationFrame(step);
  };

  const game = G.__SHMUPX_GAME__;
  if (typeof game !== "function") {
    throw new Error("the game script is missing from main.js");
  }
  game();
}

// + is START. Only − and + together leave the app (or + after a crash).
G.addEventListener("beforeunload", (event: Event) => {
  if (G.__SHMUPX_FAILED__) return;
  const pad = G.navigator.getGamepads()[0];
  const minusHeld = !!pad?.buttons?.[8]?.pressed;
  if (!minusHeld) event.preventDefault();
});

// The game script is appended after this bundle, so it is defined by the time
// the first await below resolves.
queueMicrotask(() => boot().catch(fail));
