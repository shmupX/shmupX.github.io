// The console, as a game inside the QuickJS sandbox sees it.
//
// This text is evaluated in the guest before the game's main.js. It defines
// AthenaEnv's globals (Screen, Draw, Color, Image, Font, Pads, Timer, std,
// Sound) out of plain guest objects, and reaches the page only through the
// `__host` object ./sandbox.ts installs, which it takes for itself and removes
// from the global object first. So a game holds no reference to anything of
// the page's: not the DOM, not fetch, not storage beyond `std.open(…, "w")`.
//
// Drawing does not cross into the host call by call. A frame's rects, sprites
// and text go into one Float64Array and cross once, when the frame returns
// (`flush`); a crossing costs far more than a draw. The rows are decoded by
// ./sandbox.ts, and the two agree on OP and STRIDE below.
//
// A string rather than a module because it never runs in the realm that
// imports it, and a bundler that minified it as code would rename its halves
// apart.

/** What a row of the frame's draw list is. Its first number. */
export const OP = { CLEAR: 1, RECT: 2, IMAGE: 3, TEXT: 4 } as const;

/** Numbers to a row. Every row is as long as the longest, an image's. */
export const STRIDE = 12;

export const GUEST_PRELUDE = String.raw`(() => {
  "use strict";
  const host = globalThis.__host;
  delete globalThis.__host;
  const STRIDE = ${STRIDE};

  // ── The frame's draw list ────────────────────────────────────────────────
  let rows = new Float64Array(STRIDE * 512);
  let count = 0;
  let strings = [];
  const row = () => {
    const at = count++ * STRIDE;
    if (at + STRIDE > rows.length) {
      const more = new Float64Array(rows.length * 2);
      more.set(rows);
      rows = more;
    }
    return at;
  };

  // ── Color ────────────────────────────────────────────────────────────────
  const byte = (v) => Math.min(255, Math.max(0, Math.round(v))) & 255;
  const Color = {
    new: (r, g, b, a = 128) =>
      ((byte(a) << 24) | (byte(b) << 16) | (byte(g) << 8) | byte(r)) >>> 0,
    getR: (c) => c & 255,
    getG: (c) => (c >>> 8) & 255,
    getB: (c) => (c >>> 16) & 255,
    getA: (c) => (c >>> 24) & 255,
    setR: (c, v) => ((c & 0xffffff00) | byte(v)) >>> 0,
    setG: (c, v) => ((c & 0xffff00ff) | (byte(v) << 8)) >>> 0,
    setB: (c, v) => ((c & 0xff00ffff) | (byte(v) << 16)) >>> 0,
    setA: (c, v) => ((c & 0x00ffffff) | (byte(v) << 24)) >>> 0,
  };
  const NEUTRAL = Color.new(128, 128, 128, 128);
  const BLACK = Color.new(0, 0, 0, 128);

  // ── Screen and Draw ──────────────────────────────────────────────────────
  const [WIDTH, HEIGHT, NEAREST, LINEAR] = JSON.parse(host.mode());
  let frame = null;
  const setFrame = (fn) => {
    if (typeof fn !== "function") throw new TypeError("the frame must be a function");
    frame = fn;
  };
  const Screen = {
    getMode: () => ({ width: WIDTH, height: HEIGHT }),
    setVSync: () => {},
    clear: (color = BLACK) => {
      const at = row();
      rows[at] = ${OP.CLEAR};
      rows[at + 1] = color;
    },
    flip: () => {},
    display: setFrame,
  };
  const Draw = {
    rect: (x, y, w, h, color) => {
      const at = row();
      rows[at] = ${OP.RECT};
      rows[at + 1] = x;
      rows[at + 2] = y;
      rows[at + 3] = w;
      rows[at + 4] = h;
      rows[at + 5] = color;
    },
  };

  // ── Image and Font ───────────────────────────────────────────────────────
  class Image {
    #id;
    constructor(path) {
      const [id, width, height] = JSON.parse(host.image(String(path)));
      this.#id = id;
      this.width = this.endx = width;
      this.height = this.endy = height;
      this.startx = 0;
      this.starty = 0;
      this.filter = LINEAR;
      this.color = NEUTRAL;
    }
    draw(x, y) {
      const at = row();
      rows[at] = ${OP.IMAGE};
      rows[at + 1] = this.#id;
      rows[at + 2] = x;
      rows[at + 3] = y;
      rows[at + 4] = this.width;
      rows[at + 5] = this.height;
      rows[at + 6] = this.startx;
      rows[at + 7] = this.starty;
      rows[at + 8] = this.endx;
      rows[at + 9] = this.endy;
      rows[at + 10] = this.filter;
      rows[at + 11] = this.color;
    }
  }
  class Font {
    #id;
    constructor(path) {
      this.#id = path === undefined ? host.font() : host.font(String(path));
      this.scale = 1;
      this.color = NEUTRAL;
    }
    print(x, y, text) {
      const at = row();
      rows[at] = ${OP.TEXT};
      rows[at + 1] = this.#id;
      rows[at + 2] = x;
      rows[at + 3] = y;
      rows[at + 4] = this.scale;
      rows[at + 5] = this.color;
      rows[at + 6] = strings.push(String(text)) - 1;
    }
    getTextSize(text) {
      const [width, height] = JSON.parse(
        host.measure(this.#id, Number(this.scale), String(text)),
      );
      return { width, height };
    }
  }

  // ── Pads: one snapshot a frame, port 0 ───────────────────────────────────
  const BUTTONS = JSON.parse(host.buttons());
  let mask = 0;
  let was = 0;
  const axes = { lx: 0, ly: 0, rx: 0, ry: 0 };
  class Pad {
    #port;
    // An axis the game assigns sticks until its next update().
    #set = {};
    btns = 0;
    old_btns = 0;
    constructor(port) {
      this.#port = port;
    }
    #axis(name) {
      return this.#set[name] ?? (this.#port === 0 ? axes[name] : 0);
    }
    get lx() { return this.#axis("lx"); }
    set lx(v) { this.#set.lx = v; }
    get ly() { return this.#axis("ly"); }
    set ly(v) { this.#set.ly = v; }
    get rx() { return this.#axis("rx"); }
    set rx(v) { this.#set.rx = v; }
    get ry() { return this.#axis("ry"); }
    set ry(v) { this.#set.ry = v; }
    update() {
      this.old_btns = this.btns;
      this.btns = this.#port === 0 ? mask : 0;
      this.#set = {};
    }
    pressed(m) {
      return this.#port === 0 && (mask & m) !== 0;
    }
    justPressed(m) {
      return this.#port === 0 && (mask & m) !== 0 && (was & m) === 0;
    }
  }
  const Pads = {
    ...BUTTONS,
    get: (port = 0) => new Pad(port),
    getConnected: () => [0],
    getConnectedCount: () => 1,
    isActive: (port) => port === 0,
  };

  // ── Timer: microseconds of the host's clock ──────────────────────────────
  const current = (t) => t.pausedAt ?? host.now();
  const Timer = {
    new: () => ({ base: host.now(), pausedAt: null }),
    getTime: (t) => Math.round((current(t) - t.base) * 1000),
    setTime: (t, us) => {
      t.base = current(t) - us / 1000;
    },
    pause: (t) => {
      if (t.pausedAt === null) t.pausedAt = host.now();
    },
    resume: (t) => {
      if (t.pausedAt === null) return;
      t.base += host.now() - t.pausedAt;
      t.pausedAt = null;
    },
    reset: (t) => {
      t.base = host.now();
      t.pausedAt = null;
    },
    destroy: () => {},
  };

  // ── std: the build's files, and what the game writes ─────────────────────
  const std = {
    loadFile: (path) => host.load(String(path)),
    open: (path, mode = "r") => {
      const name = String(path);
      if (/[wa+]/.test(mode)) {
        let buffer = /a/.test(mode) ? host.load(name) ?? "" : "";
        const puts = (data) => {
          buffer += String(data);
        };
        return {
          puts,
          write: puts,
          getline: () => null,
          readAsString: () => buffer,
          close: () => host.save(name, buffer),
        };
      }
      if (!host.exists(name)) return null;
      const text = host.load(name) ?? "";
      const lines = text.split("\n");
      let line = 0;
      return {
        puts: () => {},
        getline: () => (line < lines.length ? lines[line++] : null),
        readAsString: () => text,
        close: () => {},
      };
    },
  };

  // ── Sound: objects here, voices in the host ──────────────────────────────
  const Sound = {
    setVolume: (volume) => host.sound("setVolume", 0, Number(volume)),
    findChannel: () => host.sound("findChannel", 0, 0),
    Sfx: (path) => {
      const id = host.sound("Sfx", 0, String(path));
      return {
        volume: 100,
        pan: 0,
        pitch: 0,
        play(channel = -1) {
          host.sound("volume", id, Number(this.volume));
          host.sound("pan", id, Number(this.pan));
          host.sound("pitch", id, Number(this.pitch));
          return host.sound("play", id, Number(channel));
        },
        playing: (channel = -1) => host.sound("playing", id, Number(channel)),
        free: () => host.sound("free", id, 0),
      };
    },
    Stream: (path) => {
      const id = host.sound("Stream", 0, String(path));
      return {
        get volume() { return host.sound("getVolume", id, 0); },
        set volume(v) { host.sound("volume", id, Number(v)); },
        get loop() { return host.sound("getLoop", id, 0); },
        set loop(on) { host.sound("loop", id, on ? 1 : 0); },
        get position() { return host.sound("getPosition", id, 0); },
        get length() { return host.sound("getLength", id, 0); },
        play: () => host.sound("play", id, -1),
        pause: () => host.sound("pause", id, 0),
        playing: () => host.sound("playing", id, -1),
        rewind: () => host.sound("rewind", id, 0),
        free: () => host.sound("free", id, 0),
      };
    },
  };

  const say = (...args) => {
    host.log(args.map((a) => {
      if (typeof a === "string") return a;
      if (a instanceof Error) return a.stack ? a.message + "\n" + a.stack : a.message;
      try {
        return JSON.stringify(a) ?? String(a);
      } catch {
        return String(a);
      }
    }).join(" "));
  };

  Object.assign(globalThis, {
    Screen, Draw, Color, Image, Font, Pads, Timer, std, Sound, NEAREST, LINEAR,
    console: { log: say, info: say, warn: say, error: say, debug: say },
    print: say,
    __PS2_HOST_LOOP__: setFrame,
  });

  // The script's completion value: what the sandbox calls once a frame. It
  // answers whether the game has handed a frame over at all.
  return (held, lx, ly, rx, ry) => {
    if (frame === null) return false;
    was = mask;
    mask = held;
    axes.lx = lx;
    axes.ly = ly;
    axes.rx = rx;
    axes.ry = ry;
    count = 0;
    strings = [];
    frame();
    host.flush(rows.buffer, count, strings.length ? JSON.stringify(strings) : "");
    return true;
  };
})()`;
