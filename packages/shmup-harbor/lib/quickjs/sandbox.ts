// A game's main.js, run by QuickJS compiled to WebAssembly.
//
// A PS2 build's main.js is written for the QuickJS inside athena.elf
// (../ps2/runtime-entry.ts). The web build (../ps2/web-host.ts) runs it in the
// page's own engine, with the page's own globals in reach; this runs it in the
// engine it was written for, inside a WebAssembly heap that holds nothing of
// the page's. The game gets AthenaEnv's globals (./guest-prelude.ts), a memory
// limit and a time limit, and nothing else.
//
// The host half of those globals is the one the web build already has:
// `createNativeGlobals()` (../ps2/web-native.ts) over any PS2Host. So the same
// sandbox runs in a browser over Phaser (./player.ts) and in Deno over a host
// that only counts (./headless.ts). Nothing here touches the DOM or Deno.

import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSSyncVariant,
  type QuickJSWASMModule,
} from "quickjs-emscripten-core";
import releaseSync from "@jitl/quickjs-wasmfile-release-sync";
import { PAD_BUTTONS } from "@easierbycode/svelte-ps2";
import type { WebSfx, WebSoundModule, WebStream } from "../ps2/web-sound.ts";
import { GUEST_PRELUDE, OP, STRIDE } from "./guest-prelude.ts";

export interface SandboxLimits {
  /** The guest's heap, in bytes. A PS2 has 32 MB in all. Default 64 MB. */
  memory?: number;
  /** The guest's stack, in bytes. Default 512 KB. */
  stack?: number;
  /** How long main.js may take to start, in ms. Default 15 s. */
  boot?: number;
  /** How long one frame may take, in ms. Default 2 s. */
  frame?: number;
  /** Rows one frame may draw. Default 20,000. */
  draws?: number;
  /** Characters one `std.open(…, "w")` may write. Default 256 K. */
  write?: number;
}

export interface SandboxOptions {
  /** main.js, as text. */
  source: string;
  /** What a stack trace calls it. Default "main.js". */
  filename?: string;
  /** `createNativeGlobals(…)`: what the guest's globals are answered by. */
  globals: Record<string, unknown>;
  /** The clock `Timer` reads, in milliseconds. */
  now: () => number;
  /** Where the game's console.log goes. Default: nowhere. */
  log?: (line: string) => void;
  limits?: SandboxLimits;
  /** An already-loaded engine. Default: `loadQuickJS()`. */
  quickjs?: QuickJSWASMModule;
}

export interface Sandbox {
  /** Run one frame of the game and draw it. Throws what the game threw. */
  frame(): void;
  /** Bytes the guest's heap holds now. */
  memoryUsed(): number;
  /** Rows the last frame drew. */
  readonly draws: number;
  dispose(): void;
}

/**
 * The engine this repo pins. Cast because the package's one .d.ts describes
 * its CommonJS half, where the variant is `.default`; what is imported is the
 * ES module, whose default export is the variant.
 */
export const RELEASE_SYNC = releaseSync as unknown as QuickJSSyncVariant;

/** What createNativeGlobals puts under each name, as much as is used here. */
interface HostGlobals {
  Screen: {
    getMode(): { width: number; height: number };
    clear(color?: number): void;
  };
  Draw: {
    rect(x: number, y: number, w: number, h: number, color: number): void;
  };
  Image: new (path: string) => {
    width: number;
    height: number;
    startx: number;
    starty: number;
    endx: number;
    endy: number;
    filter: number;
    color: number;
    draw(x: number, y: number): void;
  };
  Font: new (path?: string) => {
    scale: number;
    color: number;
    print(x: number, y: number, text: string): void;
    getTextSize(text: string): { width: number; height: number };
  };
  Pads: {
    get(port?: number): {
      pressed(mask: number): boolean;
      lx: number;
      ly: number;
      rx: number;
      ry: number;
    };
  };
  std: {
    loadFile(path: string): string | null;
    open(path: string, mode?: string): {
      puts(data: string): void;
      close(): void;
    } | null;
  };
  Sound: WebSoundModule;
  NEAREST: number;
  LINEAR: number;
}

const DEFAULTS: Required<SandboxLimits> = {
  memory: 64 * 1024 * 1024,
  stack: 512 * 1024,
  boot: 15_000,
  frame: 2_000,
  draws: 20_000,
  write: 256 * 1024,
};

/** Sounds a game may hold at once; one that never frees them stops here. */
const MAX_SOUNDS = 4096;

let engine: Promise<QuickJSWASMModule> | null = null;

/**
 * The QuickJS engine, compiled once per page or process. `variant` names
 * where the .wasm is when it is not beside the package (./player.ts).
 */
export function loadQuickJS(
  variant: QuickJSSyncVariant = RELEASE_SYNC,
): Promise<QuickJSWASMModule> {
  engine ??= newQuickJSWASMModuleFromVariant(variant).catch((error) => {
    engine = null; // a failed download can be tried again
    throw error;
  });
  return engine;
}

/** An error the game threw, with the guest's own stack in `stack`. */
export class GuestError extends Error {
  constructor(message: string, stack?: string) {
    super(message);
    this.name = "GuestError";
    if (stack) this.stack = `${message}\n${stack}`;
  }
}

/** Evaluate main.js in a fresh guest, up to the frame it hands over. */
export async function createSandbox(options: SandboxOptions): Promise<Sandbox> {
  const quickjs = options.quickjs ?? await loadQuickJS();
  const limits = { ...DEFAULTS, ...options.limits };
  const host = options.globals as unknown as HostGlobals;

  const runtime = quickjs.newRuntime();
  runtime.setMemoryLimit(limits.memory);
  runtime.setMaxStackSize(limits.stack);
  let deadline = Infinity;
  let overran = false;
  runtime.setInterruptHandler(() => (overran = performance.now() > deadline));
  const vm = runtime.newContext();

  const disposables: { dispose(): void }[] = [];
  let disposed = false;
  let drawn = 0;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    silence();
    for (const handle of disposables.reverse()) handle.dispose();
    vm.dispose();
    runtime.dispose();
  };

  // ── What the guest can call ──────────────────────────────────────────────

  const byPath = <T>(make: (path: string | undefined) => T) => {
    const ids = new Map<string | undefined, number>();
    const items: T[] = [];
    return {
      items,
      id(path: string | undefined): number {
        let id = ids.get(path);
        if (id === undefined) {
          id = items.push(make(path)) - 1;
          ids.set(path, id);
        }
        return id;
      },
    };
  };
  // One host object per file however many the guest makes: every setting a
  // draw reads travels with the draw.
  const images = byPath((path) => {
    const image = new host.Image(path ?? "");
    return { image, width: image.width, height: image.height };
  });
  const fonts = byPath((path) => new host.Font(path));

  const sounds = new Map<number, WebSfx | WebStream>();
  let nextSound = 1;
  const silence = () => {
    for (const sound of sounds.values()) sound.free();
    sounds.clear();
  };
  const addSound = (sound: WebSfx | WebStream): number => {
    if (sounds.size >= MAX_SOUNDS) {
      sound.free();
      throw new Error(`the game holds more than ${MAX_SOUNDS} sounds`);
    }
    sounds.set(nextSound, sound);
    return nextSound++;
  };
  const soundCall = (
    op: string,
    id: number,
    arg: number | string,
  ): number | boolean | undefined => {
    switch (op) {
      case "setVolume":
        return host.Sound.setVolume(Number(arg)), undefined;
      case "findChannel":
        return host.Sound.findChannel();
      case "Sfx":
        return addSound(host.Sound.Sfx(String(arg)));
      case "Stream":
        return addSound(host.Sound.Stream(String(arg)));
    }
    // A freed sound answers nothing, as a method on it would on a console.
    const sound = sounds.get(id);
    if (!sound) return undefined;
    const value = Number(arg);
    if (op === "volume") return void (sound.volume = value);
    if (op === "free") {
      sound.free();
      return void sounds.delete(id);
    }
    if ("pan" in sound) {
      if (op === "pan") sound.pan = value;
      else if (op === "pitch") sound.pitch = value;
      else if (op === "play") return sound.play(value);
      else if (op === "playing") {
        return sound.playing(value < 0 ? undefined : value);
      }
      return undefined;
    }
    switch (op) {
      case "play":
        return void sound.play();
      case "playing":
        return sound.playing();
      case "pause":
        return void sound.pause();
      case "rewind":
        return void sound.rewind();
      case "loop":
        return void (sound.loop = value !== 0);
      case "getLoop":
        return sound.loop;
      case "getVolume":
        return sound.volume;
      case "getPosition":
        return sound.position;
      case "getLength":
        return sound.length;
    }
    return undefined;
  };

  const drawRows = (rows: Float64Array, strings: string[]) => {
    for (let at = 0; at < rows.length; at += STRIDE) {
      const id = rows[at + 1];
      switch (rows[at]) {
        case OP.CLEAR:
          host.Screen.clear(rows[at + 1]);
          break;
        case OP.RECT:
          host.Draw.rect(
            rows[at + 1],
            rows[at + 2],
            rows[at + 3],
            rows[at + 4],
            rows[at + 5],
          );
          break;
        case OP.IMAGE: {
          const image = images.items[id]?.image;
          if (!image) break;
          image.width = rows[at + 4];
          image.height = rows[at + 5];
          image.startx = rows[at + 6];
          image.starty = rows[at + 7];
          image.endx = rows[at + 8];
          image.endy = rows[at + 9];
          image.filter = rows[at + 10];
          image.color = rows[at + 11];
          image.draw(rows[at + 2], rows[at + 3]);
          break;
        }
        case OP.TEXT: {
          const font = fonts.items[id];
          if (!font) break;
          font.scale = rows[at + 4];
          font.color = rows[at + 5];
          font.print(rows[at + 2], rows[at + 3], strings[rows[at + 6]] ?? "");
          break;
        }
      }
    }
  };

  const num = (handle: QuickJSHandle) => vm.getNumber(handle);
  const str = (handle: QuickJSHandle) => vm.getString(handle);
  const toGuest = (value: unknown): QuickJSHandle => {
    if (typeof value === "number") return vm.newNumber(value);
    if (typeof value === "string") return vm.newString(value);
    if (typeof value === "boolean") return value ? vm.true : vm.false;
    return value === null ? vm.null : vm.undefined;
  };

  const calls: Record<string, (...args: QuickJSHandle[]) => unknown> = {
    mode: () => {
      const { width, height } = host.Screen.getMode();
      return JSON.stringify([width, height, host.NEAREST, host.LINEAR]);
    },
    buttons: () => JSON.stringify(PAD_BUTTONS),
    now: () => options.now(),
    log: (line) => options.log?.(str(line)),
    load: (path) => host.std.loadFile(str(path)),
    exists: (path) => {
      const file = host.std.open(str(path), "rb");
      file?.close();
      return file !== null;
    },
    save: (path, data) => {
      const text = str(data);
      if (text.length > limits.write) {
        throw new Error(`a file is limited to ${limits.write} characters`);
      }
      const file = host.std.open(str(path), "w");
      file?.puts(text);
      file?.close();
    },
    image: (path) => {
      const id = images.id(str(path));
      const { width, height } = images.items[id];
      return JSON.stringify([id, width, height]);
    },
    font: (path) => fonts.id(path === undefined ? undefined : str(path)),
    measure: (id, scale, text) => {
      const font = fonts.items[num(id)];
      font.scale = num(scale);
      const { width, height } = font.getTextSize(str(text));
      return JSON.stringify([width, height]);
    },
    sound: (op, id, arg) =>
      soundCall(
        str(op),
        num(id),
        vm.typeof(arg) === "string" ? str(arg) : num(arg),
      ),
    flush: (buffer, count, strings) => {
      const rows = num(count);
      if (rows > limits.draws) {
        throw new Error(
          `a frame drew ${rows} things; the limit is ${limits.draws}`,
        );
      }
      drawn = rows;
      const memory = vm.getArrayBuffer(buffer);
      // Copied out: the view is onto the WebAssembly heap, which moves when it
      // grows, and its offset need not suit a Float64Array.
      const bytes = memory.value.slice(0, rows * STRIDE * 8);
      memory.dispose();
      const json = str(strings);
      drawRows(new Float64Array(bytes.buffer), json ? JSON.parse(json) : []);
    },
  };

  const within = <T>(ms: number, what: string, run: () => T): T => {
    overran = false;
    deadline = performance.now() + ms;
    try {
      return run();
    } catch (error) {
      if (overran) {
        throw new GuestError(
          `${what} took longer than ${ms / 1000} s and was stopped`,
        );
      }
      throw error;
    } finally {
      deadline = Infinity;
    }
  };

  try {
    const bridge = vm.newObject();
    for (const [name, call] of Object.entries(calls)) {
      vm.newFunction(name, (...args) => toGuest(call(...args)))
        .consume((fn) => vm.setProp(bridge, name, fn));
    }
    vm.setProp(vm.global, "__host", bridge);
    bridge.dispose();

    const tick = unwrap(vm, vm.evalCode(GUEST_PRELUDE, "athena.js"));
    disposables.push(tick);

    within(limits.boot, "main.js", () => {
      const main = unwrap(
        vm,
        vm.evalCode(options.source, options.filename ?? "main.js", {
          type: "module",
        }),
      );
      disposables.push(main);
      runJobs(vm);
      settled(vm, main);
    });

    const pad = host.Pads.get(0);
    const masks = Object.values(PAD_BUTTONS);
    const frame = () => {
      if (disposed) throw new Error("the sandbox is disposed");
      let held = 0;
      for (const mask of masks) if (pad.pressed(mask)) held |= mask;
      const args = [held, pad.lx, pad.ly, pad.rx, pad.ry]
        .map((value) => vm.newNumber(value));
      try {
        within(limits.frame, "a frame", () => {
          const ran = unwrap(vm, vm.callFunction(tick, vm.undefined, ...args))
            .consume((result) => vm.dump(result));
          if (!ran) {
            throw new GuestError(
              "main.js finished without handing over its frame: call " +
                "Screen.display(frame)",
            );
          }
          runJobs(vm);
        });
      } finally {
        for (const arg of args) arg.dispose();
      }
    };

    return {
      frame,
      memoryUsed: () =>
        runtime.computeMemoryUsage().consume((usage) =>
          Number(vm.dump(usage).memory_used_size)
        ),
      get draws() {
        return drawn;
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** A result's value, or its error thrown as a GuestError. */
function unwrap(
  vm: QuickJSContext,
  result: ReturnType<QuickJSContext["evalCode"]>,
): QuickJSHandle {
  if (result.error) throw guestError(vm, result.error);
  return result.value;
}

function guestError(vm: QuickJSContext, handle: QuickJSHandle): GuestError {
  const error = handle.consume((h) => vm.dump(h));
  if (error && typeof error === "object" && "message" in error) {
    const { name, message, stack } = error as Record<string, unknown>;
    return new GuestError(
      `${name ?? "Error"}: ${message}`,
      typeof stack === "string" ? stack.trimEnd() : undefined,
    );
  }
  return new GuestError(String(error));
}

/** Run the promise jobs the guest has queued. */
function runJobs(vm: QuickJSContext): void {
  const result = vm.runtime.executePendingJobs();
  if (result.error) throw guestError(vm, result.error);
  result.dispose();
}

/** A module's evaluation can be a promise: throw what it was rejected with. */
function settled(vm: QuickJSContext, main: QuickJSHandle): void {
  const state = vm.getPromiseState(main);
  if (state.type === "rejected") throw guestError(vm, state.error);
  if (state.type === "pending") {
    throw new GuestError("main.js awaits something that never settles");
  }
  if (!state.notAPromise) state.value.dispose();
}
