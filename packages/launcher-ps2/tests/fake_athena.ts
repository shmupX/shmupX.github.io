// A stand-in AthenaEnv for running the skin under Deno: the globals the skin
// calls, a fake set of devices, and a pad the test presses.

export const BUTTONS = {
  SELECT: 1,
  L3: 2,
  R3: 4,
  START: 8,
  UP: 16,
  RIGHT: 32,
  DOWN: 64,
  LEFT: 128,
  L2: 256,
  R2: 512,
  L1: 1024,
  R1: 2048,
  TRIANGLE: 4096,
  CIRCLE: 8192,
  CROSS: 16384,
  SQUARE: 32768,
} as const;

export type Button = keyof typeof BUTTONS;

export interface FakeConsole {
  globals: Record<string, unknown>;
  files: Map<string, string>;
  launched: string[];
  draws: number;
  printed: string[];
  exited: boolean;
  /** Hold these buttons for the next frame (nothing, to let go). */
  hold(...buttons: Button[]): void;
}

export function fakeConsole(
  bootPath: string,
  files: Record<string, string>,
): FakeConsole {
  const fs = new Map(Object.entries(files));
  let held = 0;
  let previous = 0;
  let next = 0;
  const self: FakeConsole = {
    globals: {},
    files: fs,
    launched: [],
    draws: 0,
    printed: [],
    exited: false,
    hold: (...buttons) => {
      next = buttons.reduce((m, b) => m | BUTTONS[b], 0);
    },
  };
  const norm = (p: string) => p.replace(/\/+$/, "");
  const draw = (...args: unknown[]) => {
    for (const a of args) {
      if (typeof a === "number" && !Number.isFinite(a)) {
        throw new Error(`non-finite draw argument`);
      }
    }
    self.draws++;
  };
  class Font {
    scale = 1;
    color: unknown = null;
    constructor(public path: string) {
      if (
        path !== "default" && !fs.has(norm(bootPath) + "/" + path) &&
        !fs.has(path)
      ) {
        throw new Error(`no font ${path}`);
      }
    }
    print(x: number, y: number, text: string) {
      draw(x, y);
      if (typeof text !== "string") throw new Error("print wants a string");
      self.printed.push(text);
    }
    getTextSize(text: string) {
      return { width: text.length * 12 * this.scale, height: 21 * this.scale };
    }
  }
  class Image {
    width = 96;
    height = 128;
    color: unknown = null;
    constructor(public path: string) {}
    draw(x: number, y: number) {
      draw(x, y, this.width, this.height);
    }
    free() {}
  }
  const color = (r: number, g: number, b: number, a: number) => {
    for (const v of [r, g, b]) {
      if (!(v >= 0 && v <= 255)) throw new Error(`colour channel ${v}`);
    }
    if (!(a >= 0 && a <= 128)) throw new Error(`alpha ${a}`);
    return (r | (g << 8) | (b << 16)) + a * 0x1000000;
  };
  self.globals = {
    Color: { new: color },
    Font,
    Image,
    Draw: {
      rect: draw,
      line: draw,
      circle: draw,
      triangle: draw,
      quad: draw,
      point: draw,
    },
    Screen: {
      DEPTH_TEST_ENABLE: 1,
      clear: () => {},
      flip: () => {
        previous = held;
        held = next;
      },
      getMode: () => ({ width: 640, height: 448 }),
      setParam: () => {},
      setVSync: () => {},
    },
    Pads: {
      ...BUTTONS,
      get: () => ({
        update: () => {},
        pressed: (b: number) => (held & b) !== 0,
        justPressed: (b: number) => (held & b) !== 0 && (previous & b) === 0,
      }),
    },
    System: {
      boot_path: bootPath,
      listDir: (path: string) => {
        const dir = norm(path);
        const names = new Map<string, boolean>();
        for (const f of fs.keys()) {
          const at = dir.endsWith(":") ? dir + "/" : dir + "/";
          const alt = dir.endsWith(":") ? dir : null;
          let rest: string | null = null;
          if (f.startsWith(at)) rest = f.slice(at.length);
          else if (alt && f.startsWith(alt) && !f.startsWith(alt + "/")) {
            rest = f.slice(alt.length);
          }
          if (!rest) continue;
          const [head, ...tail] = rest.split("/");
          names.set(head, tail.length > 0 || names.get(head) === true);
        }
        if (!names.size) throw new Error(`no such folder ${path}`);
        return [...names].map(([name, dir]) => ({ name, size: 0, dir }));
      },
      loadELF: (path: string) => {
        self.launched.push(path);
      },
      exitToBrowser: () => {
        self.exited = true;
      },
      getMemoryStats: () => ({ used: 9_000_000 }),
      getCPUInfo: () => ({ RAMSize: 33_554_432 }),
      getTemperature: () => undefined,
    },
    IOP: { loadModule: () => {} },
    std: {
      exists: (p: string) => fs.has(p),
      loadFile: (p: string) => {
        if (!fs.has(p)) throw new Error(`no file ${p}`);
        return fs.get(p);
      },
      open: (p: string, mode: string) => {
        if (mode !== "w") return null;
        if (p.startsWith("cdfs")) return null;
        let text = "";
        return {
          puts: (s: string) => {
            text += s;
          },
          close: () => {
            fs.set(p, text);
          },
        };
      },
      reload: () => {},
    },
    os: { mkdir: () => 0 },
  };
  return self;
}

export interface SkinHandle {
  frame: () => void;
  boot: () => void;
  state: Record<string, unknown> & {
    screen: string;
    menuSel: number;
    lists: Record<string, number>;
    settings: { theme: string; hue: number; scanlines: boolean };
    games: { id: string; title: string; elf: string }[];
    apps: { title: string; elf: string }[];
    toast: string | null;
    launching: unknown;
  };
}

/** Run the skin's main.js against the fake console, without its loop. */
export function loadSkin(script: string, console: FakeConsole): SkinHandle {
  (globalThis as Record<string, unknown>).__CMG_LAUNCHER_TEST__ = true;
  const names = Object.keys(console.globals);
  const run = new Function(
    ...names,
    `${script}\nreturn { frame: cmgFrame, boot: cmgBoot, state: cmgState };`,
  );
  return run(...names.map((n) => console.globals[n])) as SkinHandle;
}

/** Press one button for a frame, then let go for a frame. */
export function press(
  skin: SkinHandle,
  console: FakeConsole,
  ...buttons: Button[]
) {
  console.hold(...buttons);
  skin.frame();
  skin.frame();
  console.hold();
  skin.frame();
}
