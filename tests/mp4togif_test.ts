// static/plugins/mp4togif.js, the MP4 to GIF plugin (codemonkey.games/gif).
// mp4ToGif() needs a <video>, so these drive its encoder, framesToGif(), with
// frames drawn here, and read the GIF back with a small decoder of our own:
// the frames, their timing, the loop and every pixel's color.

import { assert, assertEquals } from "@std/assert";
import { DEFAULTS, framesToGif, gifName } from "../static/plugins/mp4togif.js";

const W = 37, H = 23; // odd sizes, so no row lines up with the dither tile

// A gradient with a square that moves 3 px a frame and a still corner.
function frame(i: number): Uint8ClampedArray {
  const p = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const inBox = x >= i * 3 && x < i * 3 + 6 && y >= 5 && y < 11;
      p[o] = inBox ? 250 : x * 6;
      p[o + 1] = inBox ? 30 : y * 10;
      p[o + 2] = inBox ? 40 : 128;
      p[o + 3] = 255;
    }
  }
  return p;
}

interface Decoded {
  width: number;
  height: number;
  loop: number | null;
  delays: number[];
  frames: Uint8Array[]; // RGB of the whole picture after each frame
}

function decodeGif(b: Uint8Array): Decoded {
  let p = 0;
  const u8 = () => b[p++];
  const u16 = () => b[p++] | (b[p++] << 8);
  assertEquals(new TextDecoder().decode(b.subarray(0, 6)), "GIF89a");
  p = 6;
  const width = u16(), height = u16();
  const packed = u8();
  u8();
  u8();
  assert(packed & 0x80, "has a global color table");
  const size = 1 << ((packed & 7) + 1);
  const table = b.slice(p, p + size * 3);
  p += size * 3;
  const screen = new Uint8Array(width * height * 3);
  const out: Decoded = { width, height, loop: null, delays: [], frames: [] };
  let transparent = -1, delay = 0;
  for (;;) {
    const tag = u8();
    if (tag === 0x3b) break;
    if (tag === 0x21) {
      const label = u8();
      const blocks: number[] = [];
      for (let n = u8(); n; n = u8()) {
        for (let i = 0; i < n; i++) blocks.push(u8());
      }
      if (label === 0xf9) {
        transparent = blocks[0] & 1 ? blocks[3] : -1;
        delay = blocks[1] | (blocks[2] << 8);
      } else if (label === 0xff) {
        out.loop = blocks[12] | (blocks[13] << 8);
      }
      continue;
    }
    assertEquals(tag, 0x2c);
    const x0 = u16(), y0 = u16(), w = u16(), h = u16();
    assertEquals(u8() & 0x80, 0, "no local color table");
    const minCode = u8();
    const data: number[] = [];
    for (let n = u8(); n; n = u8()) {
      for (let i = 0; i < n; i++) data.push(u8());
    }
    const idx = lzwDecode(data, minCode, w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = idx[y * w + x];
        if (k === transparent) continue;
        const o = ((y0 + y) * width + x0 + x) * 3;
        screen[o] = table[k * 3];
        screen[o + 1] = table[k * 3 + 1];
        screen[o + 2] = table[k * 3 + 2];
      }
    }
    out.delays.push(delay);
    out.frames.push(screen.slice());
  }
  return out;
}

function lzwDecode(data: number[], minCode: number, n: number): Uint8Array {
  const clear = 1 << minCode, eoi = clear + 1;
  const out = new Uint8Array(n);
  let o = 0, size = minCode + 1, pos = 0;
  let dict: number[][] = [];
  const reset = () => {
    dict = [];
    for (let i = 0; i < clear; i++) dict.push([i]);
    dict.push([], []);
    size = minCode + 1;
  };
  reset();
  let prev: number[] | null = null;
  for (;;) {
    let code = 0;
    for (let i = 0; i < size; i++, pos++) {
      code |= ((data[pos >> 3] >> (pos & 7)) & 1) << i;
    }
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === eoi) break;
    let entry: number[];
    if (code < dict.length) entry = dict[code];
    else entry = [...prev!, prev![0]];
    for (const v of entry) out[o++] = v;
    if (prev) dict.push([...prev, entry[0]]);
    if (dict.length === (1 << size) && size < 12) size++;
    prev = entry;
  }
  assertEquals(o, n, "frame holds every pixel");
  return out;
}

Deno.test("gifName follows the script: gameplay.mp4 -> gameplay.gif", () => {
  assertEquals(gifName({ name: "gameplay.mp4" }), "gameplay.gif");
  assertEquals(
    gifName("https://x.test/a/Screen%20Rec.mp4?x=1"),
    "Screen Rec.gif",
  );
  assertEquals(gifName({ name: "" }), "video.gif");
});

Deno.test("defaults match mp4togif.sh", () => {
  assertEquals(DEFAULTS.width, 640);
  assertEquals(DEFAULTS.fps, 12);
  assertEquals(DEFAULTS.loop, 0);
  assertEquals(DEFAULTS.statsMode, "diff");
  assertEquals(DEFAULTS.dither, "bayer");
  assertEquals(DEFAULTS.bayerScale, 5);
});

Deno.test("framesToGif writes a looping GIF whose every frame reads back", async () => {
  const count = 10;
  let calls = 0;
  const progress: number[] = [];
  const blob = await framesToGif({
    width: W,
    height: H,
    fps: 12,
    count,
    getFrame: (i: number) => {
      calls++;
      // The last two frames repeat the one before: no new picture.
      return frame(Math.min(i, 7));
    },
    onProgress: (p: { percent: number }) => progress.push(p.percent),
  });
  assertEquals(blob.type, "image/gif");
  assertEquals(calls, count * 2, "two passes: palette, then frames");
  assertEquals(progress.at(-1), 100);
  const gif = decodeGif(new Uint8Array(await blob.arrayBuffer()));
  assertEquals([gif.width, gif.height], [W, H]);
  assertEquals(gif.loop, 0);
  // Frames 8 and 9 changed nothing, so frame 7 shows for three frames.
  assertEquals(gif.frames.length, 8);
  const total = gif.delays.reduce((a, b) => a + b, 0);
  assertEquals(
    total,
    Math.round((count / 12) * 100),
    "lasts 10 frames at 12 fps",
  );
  assertEquals(gif.delays.at(-1), 25);
  // Every pixel close to the source (a light dither, a reduced palette).
  for (let f = 0; f < gif.frames.length; f++) {
    const src = frame(f);
    let worst = 0;
    for (let i = 0; i < W * H; i++) {
      for (let c = 0; c < 3; c++) {
        worst = Math.max(
          worst,
          Math.abs(gif.frames[f][i * 3 + c] - src[i * 4 + c]),
        );
      }
    }
    assert(worst <= 24, `frame ${f} off by ${worst}`);
  }
});

Deno.test("loop -1 plays once (no loop block); few colors stay exact", async () => {
  const flat = (v: number) => {
    const p = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) p.set([v, 255 - v, 9, 255], i * 4);
    return p;
  };
  const blob = await framesToGif({
    width: W,
    height: H,
    fps: 10,
    count: 3,
    loop: -1,
    dither: "none",
    getFrame: (i: number) => flat(i * 100),
  });
  const gif = decodeGif(new Uint8Array(await blob.arrayBuffer()));
  assertEquals(gif.loop, null);
  assertEquals(gif.delays, [10, 10, 10]);
  for (let f = 0; f < 3; f++) {
    assertEquals([...gif.frames[f].subarray(0, 3)], [
      f * 100,
      255 - f * 100,
      9,
    ]);
  }
});

Deno.test("a long frame crosses many LZW table resets intact", async () => {
  const w = 400, h = 300;
  const noise = (seed: number) => {
    const p = new Uint8ClampedArray(w * h * 4);
    let s = seed;
    for (let i = 0; i < w * h; i++) {
      s = (s * 1103515245 + 12345) >>> 0;
      p.set([(s >> 8) & 0xe0, (s >> 16) & 0xe0, (s >> 24) & 0xc0, 255], i * 4);
    }
    return p;
  };
  const blob = await framesToGif({
    width: w,
    height: h,
    fps: 12,
    count: 2,
    dither: "none",
    getFrame: (i: number) => noise(i + 1),
  });
  const gif = decodeGif(new Uint8Array(await blob.arrayBuffer()));
  assertEquals(gif.frames.length, 2);
  // 8x8x4 = 256 source colors: the palette holds 255, so all but one or two
  // pixels per color come back exact.
  const src = noise(2);
  let off = 0;
  for (let i = 0; i < w * h; i++) {
    if (
      gif.frames[1][i * 3] !== src[i * 4] ||
      gif.frames[1][i * 3 + 1] !== src[i * 4 + 1]
    ) off++;
  }
  assert(off < w * h * 0.02, `${off} pixels off`);
});
