// AthenaEnv's globals over a Canvas 2D context: the console surface a
// `deno task build:ps2` main.js expects, rebuilt for the Nintendo Switch's
// nx.js runtime (and, in tests, for any canvas that speaks Canvas 2D).
//
// main.js never touches Phaser, the DOM or Firebase. It reads eight globals —
// Screen, Draw, Image, Font, Pads, std, Timer, Sound — through svelte-ps2's
// native adapter, exactly as AthenaEnv's QuickJS hands them over on a PS2.
// lib/ps2/web-native.ts rebuilds them over svelte-ps2's Phaser host for the
// browser; this file rebuilds them over a bare Canvas 2D context, which is
// what nx.js gives a homebrew app on the Switch (`screen.getContext('2d')`,
// Skia underneath). Nothing here imports anything, so the same code runs
// under nx.js, under Deno with a stub host, and under Node with a real canvas
// (scripts/switch-preview.ts renders frames this way to check the port).
//
// The PS2's conventions this has to honour:
//
//   * The screen is 640x448. The Switch's is 1280x720, so every frame is
//     drawn through one uniform scale (720/448), centred, black either side.
//   * Draw.rect and Screen.clear colours are Color.new words straight from the
//     port: RGB 0-255, alpha 0-128 where 128 is opaque.
//   * Image and Font colours are GS words: 128 is untinted on every channel
//     (the native adapter has already rescaled them). Below 128 is a
//     multiply tint; alpha below 128 fades.
//   * `new Image(path)` and `new Font(path)` are synchronous. A canvas image
//     loads asynchronously, so the host preloads every PNG before main.js runs
//     and Image only looks them up.
//   * Pads.get(port).update() re-reads the hardware; pressed / justPressed
//     test a mask against that read and the one before it.
//   * std.loadFile / std.open read the build's files and the save file.
//   * Sound.Sfx / Sound.Stream are audsrv's: per-channel effects and one
//     music stream, volumes 0-100.

/** The PS2 screen the port lays itself out for. */
export const PS2_MODE = { width: 640, height: 448 } as const;

/** AthenaEnv's filter constants. svelte-ps2's adapter reads them back. */
export const NEAREST = 0;
export const LINEAR = 1;

/** svelte-ps2's PAD_BUTTONS, which AthenaEnv's Pads constants equal. */
export const PAD = {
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

/**
 * nx.js Gamepad button index -> PS2 mask, laid out the Nintendo way: A (the
 * right face button) is CROSS, the port's confirm and fire, and B (the bottom
 * one) is CIRCLE, its back. nx.js numbers the buttons by position, as the
 * web's standard mapping does — 0 is the bottom face button, which on a
 * Switch is B (@nx.js/constants Button).
 */
export const SWITCH_BUTTONS: readonly (number | undefined)[] = [
  PAD.CIRCLE, //   0  B
  PAD.CROSS, //    1  A
  PAD.SQUARE, //   2  Y
  PAD.TRIANGLE, // 3  X
  PAD.L1, //       4  L
  PAD.R1, //       5  R
  PAD.L2, //       6  ZL
  PAD.R2, //       7  ZR
  PAD.SELECT, //   8  Minus
  PAD.START, //    9  Plus
  PAD.L3, //      10  left stick click
  PAD.R3, //      11  right stick click
  PAD.UP, //      12
  PAD.DOWN, //    13
  PAD.LEFT, //    14
  PAD.RIGHT, //   15
];

// ---------------------------------------------------------------- the host

/** Just enough of a CanvasRenderingContext2D. */
export interface Ctx2D {
  fillStyle: unknown;
  font: string;
  textBaseline: string;
  globalAlpha: number;
  globalCompositeOperation: string;
  imageSmoothingEnabled: boolean;
  save(): void;
  restore(): void;
  setTransform(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  drawImage(image: unknown, ...args: number[]): void;
}

/** A decoded picture the context can draw: an nx.js Image, a canvas, … */
export interface Picture {
  readonly width: number;
  readonly height: number;
}

/** An offscreen surface, for tinting. */
export interface Surface extends Picture {
  getContext(kind: "2d"): Ctx2D | null;
}

/** Just enough of a Gamepad. */
export interface PadState {
  connected?: boolean;
  buttons: readonly { pressed: boolean }[];
  axes: readonly number[];
}

/** Just enough of Web Audio. */
export interface AudioLike {
  readonly currentTime: number;
  readonly destination: unknown;
  createGain(): {
    gain: { value: number };
    connect(to: unknown): void;
    disconnect(): void;
  };
  createBufferSource(): {
    buffer: unknown;
    loop: boolean;
    onended: (() => void) | null;
    connect(to: unknown): void;
    disconnect(): void;
    start(when?: number, offset?: number): void;
    stop(when?: number): void;
  };
}

/** A decoded sound: a Web Audio AudioBuffer. */
export interface SoundBuffer {
  readonly duration: number;
}

export interface NxHost {
  /** The screen's context. */
  ctx: Ctx2D;
  /** The screen's real size, in pixels. */
  screenWidth: number;
  screenHeight: number;
  /** A preloaded picture, by its build path (`assets/game_ui.png`). */
  picture(path: string): Picture | null;
  /** A new offscreen surface. Null when the host has none (no tinting). */
  surface?(width: number, height: number): Surface | null;
  /** The CSS family a font path was registered under. */
  fontFamily(path: string | null): string;
  /** The gamepads, as navigator.getGamepads() lists them. */
  gamepads(): readonly (PadState | null)[];
  /** Does the build carry this file? */
  has(path: string): boolean;
  /** A text file the build carries. */
  readText(path: string): string | null;
  /** Where the game's own writes (its high score) go. */
  storage: {
    load(path: string): string | null;
    save(path: string, data: string): void;
  };
  /** The clock, in milliseconds. */
  now(): number;
  /** Web Audio and the preloaded sounds, or null for a silent build. */
  audio?:
    | { context: AudioLike; buffer(path: string): SoundBuffer | null }
    | null;
  /** Font weight for TrueType faces (`__PS2_FONT_BOLD__`). */
  boldFaces?: boolean;
}

// ---------------------------------------------------------------- helpers

/** A console path as the build's file list names it. Same as web-native.ts. */
export function athenaPath(path: string): string {
  return String(path)
    .replace(/\\/g, "/")
    .replace(/^[a-z][a-z0-9]*:\/*/i, "")
    .replace(/;\d+$/, "")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "");
}

const byte = (word: number, shift: number) => (word >>> shift) & 0xff;

/** A Color.new word (alpha 128 = opaque) as a CSS colour. */
export function rectStyle(color: number): string {
  const a = Math.min(1, byte(color, 24) / 128);
  return `rgba(${byte(color, 0)},${byte(color, 8)},${byte(color, 16)},${a})`;
}

/** A GS word's tint (128 = untinted) and alpha, both as 0..1. */
export function gsTint(
  color: number,
): { r: number; g: number; b: number; a: number } {
  const ch = (shift: number) => Math.min(1, byte(color, shift) / 128);
  return { r: ch(0), g: ch(8), b: ch(16), a: ch(24) };
}

/** AthenaEnv's microsecond Timer over a millisecond clock. */
export function createTimer(now: () => number) {
  type T = { base: number; pausedAt: number | null };
  const current = (t: T) => t.pausedAt ?? now();
  return {
    new: (): T => ({ base: now(), pausedAt: null }),
    getTime: (t: T) => Math.round((current(t) - t.base) * 1000),
    setTime: (t: T, us: number) => {
      t.base = current(t) - us / 1000;
    },
    pause: (t: T) => {
      if (t.pausedAt === null) t.pausedAt = now();
    },
    resume: (t: T) => {
      if (t.pausedAt !== null) {
        t.base += now() - t.pausedAt;
        t.pausedAt = null;
      }
    },
    reset: (t: T) => {
      t.base = now();
      t.pausedAt = null;
    },
    destroy: (_t: T) => {},
  };
}

// ---------------------------------------------------------------- globals

/** Everything main.js reads off the global object, keyed by name. */
export function createAthenaGlobals(host: NxHost): Record<string, unknown> {
  const { ctx } = host;
  const scale = Math.min(
    host.screenWidth / PS2_MODE.width,
    host.screenHeight / PS2_MODE.height,
  );
  const offsetX = (host.screenWidth - PS2_MODE.width * scale) / 2;
  const offsetY = (host.screenHeight - PS2_MODE.height * scale) / 2;
  const toScreen = () => ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);

  // ---- Screen and Draw

  const Screen = {
    DEPTH_TEST_ENABLE: 0,
    setParam: (_param: number, _value: number) => {},
    setVSync: (_on: boolean) => {},
    setFrameCounter: (_on: boolean) => {},
    getMode: () => ({ ...PS2_MODE }),
    // AthenaEnv clears the whole screen. The margins outside the 640x448
    // picture stay black, and the picture takes the clear colour.
    clear(color?: number) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, host.screenWidth, host.screenHeight);
      toScreen();
      if (color !== undefined) {
        ctx.fillStyle = rectStyle((color | 0xff000000) >>> 0);
        ctx.fillRect(0, 0, PS2_MODE.width, PS2_MODE.height);
      }
    },
    // nx.js presents the screen when the animation-frame callback returns.
    flip() {},
  };

  const Draw = {
    rect(x: number, y: number, w: number, h: number, color: number) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = rectStyle(color);
      ctx.fillRect(x, y, w, h);
    },
  };

  // ---- Image

  // Multiply-tinted copies of whole pictures, made once per colour. The port
  // tints a handful of things (hit flashes, fades to a colour), so this stays
  // small; the cap is only a guard against a colour that animates.
  const tinted = new Map<string, Surface>();
  const TINT_CAP = 96;

  function tintOf(
    path: string,
    pic: Picture,
    r: number,
    g: number,
    b: number,
  ): Picture {
    if (!host.surface) return pic;
    const key = `${path}|${r.toFixed(3)},${g.toFixed(3)},${b.toFixed(3)}`;
    const hit = tinted.get(key);
    if (hit) return hit;
    const surface = host.surface(pic.width, pic.height);
    const sctx = surface?.getContext("2d");
    if (!surface || !sctx) return pic;
    sctx.drawImage(pic, 0, 0);
    sctx.globalCompositeOperation = "multiply";
    sctx.fillStyle = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${
      Math.round(b * 255)
    })`;
    sctx.fillRect(0, 0, pic.width, pic.height);
    // Multiply paints the transparent pixels too; cut back to the picture.
    sctx.globalCompositeOperation = "destination-in";
    sctx.drawImage(pic, 0, 0);
    sctx.globalCompositeOperation = "source-over";
    if (tinted.size >= TINT_CAP) tinted.delete(tinted.keys().next().value!);
    tinted.set(key, surface);
    return surface;
  }

  class Image {
    width: number;
    height: number;
    startx = 0;
    starty = 0;
    endx: number;
    endy: number;
    filter: number = LINEAR;
    color = 0x80808080;
    #path: string;
    #pic: Picture;

    constructor(path: string) {
      this.#path = athenaPath(path);
      const pic = host.picture(this.#path);
      if (!pic) throw new Error(`Image: ${this.#path} is not in the build`);
      this.#pic = pic;
      this.width = this.endx = pic.width;
      this.height = this.endy = pic.height;
    }

    draw(x: number, y: number): void {
      const { r, g, b, a } = gsTint(this.color);
      if (a <= 0 || this.width === 0 || this.height === 0) return;
      const sx = Math.min(this.startx, this.endx);
      const sy = Math.min(this.starty, this.endy);
      const sw = Math.abs(this.endx - this.startx);
      const sh = Math.abs(this.endy - this.starty);
      if (sw === 0 || sh === 0) return;
      // A crop given back to front, or a negative size, mirrors the picture.
      const flipX = (this.endx < this.startx) !== (this.width < 0);
      const flipY = (this.endy < this.starty) !== (this.height < 0);
      const dw = Math.abs(this.width);
      const dh = Math.abs(this.height);
      const pic = r < 1 || g < 1 || b < 1
        ? tintOf(this.#path, this.#pic, r, g, b)
        : this.#pic;

      ctx.globalAlpha = a;
      ctx.imageSmoothingEnabled = this.filter !== NEAREST;
      if (flipX || flipY) {
        ctx.save();
        ctx.translate(x + (flipX ? dw : 0), y + (flipY ? dh : 0));
        ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
        ctx.drawImage(pic, sx, sy, sw, sh, 0, 0, dw, dh);
        ctx.restore();
      } else {
        ctx.drawImage(pic, sx, sy, sw, sh, x, y, dw, dh);
      }
      ctx.globalAlpha = 1;
    }
  }

  // ---- Font

  // AthenaEnv's built-in font lays the HUD out for glyphs about seven pixels
  // wide (12px monospace in the browser build); a TrueType face is drawn at
  // about 21px to the em before the port's scale (web-host.ts measured both).
  const BUILTIN_PX = 12;
  const TRUETYPE_PX = 21;

  class Font {
    scale = 1;
    color = 0x80808080;
    #family: string;
    #px: number;
    #weight: string;

    constructor(path?: string) {
      const at = path === undefined ? null : athenaPath(path);
      this.#family = host.fontFamily(at);
      this.#px = at === null ? BUILTIN_PX : TRUETYPE_PX;
      this.#weight = at !== null && host.boldFaces ? "bold " : "";
    }

    #apply(): number {
      const px = Math.max(1, this.#px * this.scale);
      ctx.font = `${this.#weight}${px}px ${this.#family}`;
      ctx.textBaseline = "top";
      return px;
    }

    print(x: number, y: number, text: string): void {
      const { r, g, b, a } = gsTint(this.color);
      if (a <= 0) return;
      this.#apply();
      ctx.globalAlpha = a;
      ctx.fillStyle = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${
        Math.round(b * 255)
      })`;
      ctx.fillText(String(text), x, y);
      ctx.globalAlpha = 1;
    }

    getTextSize(text: string): { width: number; height: number } {
      const px = this.#apply();
      return { width: ctx.measureText(String(text)).width, height: px };
    }
  }

  // ---- Pads

  const axis = (v: number | undefined) =>
    Math.max(-128, Math.min(127, Math.round((v ?? 0) * 128)));

  function readPad(port: number): { mask: number; axes: number[] } {
    const pads = host.gamepads();
    // nx.js keeps slot 0 for "the first controller, or handheld mode"; a
    // second player is the next connected slot.
    const live = pads.filter((p): p is PadState =>
      !!p && p.connected !== false
    );
    const pad = port === 0 ? (pads[0] ?? live[0]) : live[port];
    if (!pad) return { mask: 0, axes: [0, 0, 0, 0] };
    let mask = 0;
    for (let i = 0; i < pad.buttons.length && i < SWITCH_BUTTONS.length; i++) {
      if (pad.buttons[i]?.pressed) mask |= SWITCH_BUTTONS[i] ?? 0;
    }
    return { mask, axes: [0, 1, 2, 3].map((i) => axis(pad.axes[i])) };
  }

  class Pad {
    btns = 0;
    old_btns = 0;
    lx = 0;
    ly = 0;
    rx = 0;
    ry = 0;
    constructor(readonly port: number) {}
    update(): void {
      const { mask, axes } = readPad(this.port);
      this.old_btns = this.btns;
      this.btns = mask;
      [this.lx, this.ly, this.rx, this.ry] = axes;
    }
    pressed(mask: number): boolean {
      return (this.btns & mask) !== 0;
    }
    justPressed(mask: number): boolean {
      return (this.btns & mask) !== 0 && (this.old_btns & mask) === 0;
    }
  }

  const ports = new Map<number, Pad>();
  const Pads = {
    ...PAD,
    get(port = 0): Pad {
      let pad = ports.get(port);
      if (!pad) ports.set(port, pad = new Pad(port));
      return pad;
    },
    getConnected(): number[] {
      const n =
        host.gamepads().filter((p) => !!p && p.connected !== false).length;
      return Array.from({ length: Math.max(1, n) }, (_, i) => i);
    },
    getConnectedCount(): number {
      return Math.max(
        1,
        host.gamepads().filter((p) => !!p && p.connected !== false).length,
      );
    },
    isActive(port: number): boolean {
      return port < Pads.getConnectedCount();
    },
  };

  // ---- std

  const readable = (path: string) =>
    host.storage.load(path) ?? host.readText(path);

  const std = {
    loadFile: (path: string): string | null => readable(athenaPath(path)),
    open(path: string, mode = "r") {
      const at = athenaPath(path);
      if (/[wa+]/.test(mode)) {
        let buffer = /a/.test(mode) ? host.storage.load(at) ?? "" : "";
        return {
          puts: (data: string) => void (buffer += String(data)),
          write: (data: string) => void (buffer += String(data)),
          getline: () => null,
          readAsString: () => buffer,
          close: () => host.storage.save(at, buffer),
        };
      }
      // A read opens anything the build carries without reading it: the
      // sound layer probes every effect and track with `open(path, "rb")`
      // just to see it is there, and those are megabytes of audio.
      const saved = host.storage.load(at);
      if (saved === null && !host.has(at)) return null;
      let body: string | null = saved;
      const text = () => body ?? (body = readable(at) ?? "");
      let lines: string[] | null = null;
      let line = 0;
      return {
        puts: () => {},
        getline: () => {
          lines ??= text().split("\n");
          return line < lines.length ? lines[line++] : null;
        },
        readAsString: text,
        close: () => {},
      };
    },
  };

  const globals: Record<string, unknown> = {
    Screen,
    Draw,
    Image,
    Font,
    Pads,
    std,
    Timer: createTimer(host.now),
    NEAREST,
    LINEAR,
  };
  const sound = host.audio ? createSound(host.audio) : null;
  if (sound) globals.Sound = sound;
  return globals;
}

// ---------------------------------------------------------------- Sound

/** audsrv's 24 voices. */
const CHANNELS = 24;

/** audsrv's Sound module over Web Audio. Every sound is preloaded. */
export function createSound(audio: NonNullable<NxHost["audio"]>) {
  const ac = audio.context;
  const master = ac.createGain();
  master.connect(ac.destination);
  type Voice = {
    node: ReturnType<AudioLike["createBufferSource"]>;
    gain: ReturnType<AudioLike["createGain"]>;
  };
  const voices: (Voice | null)[] = new Array(CHANNELS).fill(null);
  let nextChannel = 0;

  const stopVoice = (ch: number) => {
    const v = voices[ch];
    if (!v) return;
    voices[ch] = null;
    try {
      v.node.onended = null;
      v.node.stop();
    } catch { /* already stopped */ }
    v.node.disconnect();
    v.gain.disconnect();
  };

  const need = (path: string) => {
    const buffer = audio.buffer(athenaPath(path));
    if (!buffer) {
      throw new Error(`Sound: ${athenaPath(path)} was not preloaded`);
    }
    return buffer;
  };

  return {
    setVolume(volume: number) {
      master.gain.value = Math.max(0, Math.min(100, volume)) / 100;
    },
    findChannel(): number {
      for (let i = 0; i < CHANNELS; i++) {
        const ch = (nextChannel + i) % CHANNELS;
        if (!voices[ch]) {
          nextChannel = (ch + 1) % CHANNELS;
          return ch;
        }
      }
      // All busy: steal the next in turn, as audsrv's round-robin would.
      const ch = nextChannel;
      nextChannel = (ch + 1) % CHANNELS;
      stopVoice(ch);
      return ch;
    },
    Sfx(path: string) {
      const buffer = need(path);
      const sfx = {
        volume: 100,
        play(channel = 0) {
          const ch = ((channel | 0) % CHANNELS + CHANNELS) % CHANNELS;
          stopVoice(ch);
          const gain = ac.createGain();
          gain.gain.value = sfx.volume / 100;
          gain.connect(master);
          const node = ac.createBufferSource();
          node.buffer = buffer;
          node.connect(gain);
          const voice = { node, gain };
          node.onended = () => {
            if (voices[ch] === voice) voices[ch] = null;
          };
          voices[ch] = voice;
          node.start();
        },
        playing(channel: number): boolean {
          return voices[channel] !== null && voices[channel] !== undefined;
        },
      };
      return sfx;
    },
    Stream(path: string) {
      const buffer = need(path);
      let node: ReturnType<AudioLike["createBufferSource"]> | null = null;
      let startedAt = 0;
      let offset = 0;
      let running = false;
      const gain = ac.createGain();
      gain.connect(master);
      const halt = () => {
        if (!node) return;
        node.onended = null;
        try {
          node.stop();
        } catch { /* already stopped */ }
        node.disconnect();
        node = null;
      };
      const stream = {
        get volume() {
          return Math.round(gain.gain.value * 100);
        },
        set volume(v: number) {
          gain.gain.value = Math.max(0, Math.min(100, v)) / 100;
        },
        play() {
          if (running) return;
          halt();
          node = ac.createBufferSource();
          node.buffer = buffer;
          node.connect(gain);
          node.onended = () => {
            running = false;
            offset = 0;
            node = null;
          };
          startedAt = ac.currentTime - offset;
          node.start(0, offset);
          running = true;
        },
        pause() {
          if (!running) return;
          offset = Math.min(buffer.duration, ac.currentTime - startedAt);
          running = false;
          halt();
        },
        rewind() {
          const was = running;
          halt();
          running = false;
          offset = 0;
          if (was) stream.play();
        },
        playing: () => running,
        free() {
          halt();
          running = false;
          gain.disconnect();
        },
      };
      return stream;
    },
  };
}

/** Put the globals on `target`, as AthenaEnv has them before main.js runs. */
export function installAthenaGlobals(
  globals: Record<string, unknown>,
  target: Record<string, unknown> = globalThis as unknown as Record<
    string,
    unknown
  >,
): void {
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(target, name, {
      value,
      writable: true,
      configurable: true,
    });
  }
}
