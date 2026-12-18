// mp4togif.js: an MP4 (or any video the browser plays) to an animated GIF, in
// the browser, with no server and no dependencies. codemonkey.games' plugin
// version of Daniel's Termux script mp4togif.sh, which runs
//
//   ffmpeg -i "$INPUT" -vf "fps=$FPS,scale=$WIDTH:-1:flags=lanczos,split[s0][s1];
//     [s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5"
//     -loop 0 -y "$OUTPUT"
//
// with the same defaults: 640 px wide, 12 fps, one palette for the whole GIF
// built from the pixels that move (stats_mode=diff), a light 8x8 Bayer dither
// (bayer_scale=5) and looping forever. Like ffmpeg's GIF muxer, each frame
// after the first stores only the rectangle that changed, with the pixels that
// stayed the same left transparent, which keeps a screen recording small.
//
//   import { mp4ToGif, gifName } from "https://codemonkey.games/plugins/mp4togif.js";
//   const gif = await mp4ToGif(file, { onProgress: (p) => console.log(p.percent) });
//   // gif is a Blob (image/gif); save it as gifName(file), e.g. gameplay.gif
//
// Options (all optional): width 640, fps 12, loop 0 (forever; -1 plays once),
// statsMode "diff" | "full", dither "bayer" | "none", bayerScale 5 (0-5, 5 the
// lightest), maxColors 256, start 0 and end (seconds, to trim), onProgress,
// signal (an AbortSignal).
//
// framesToGif() is the encoder alone, for frames you draw yourself (a canvas
// game's own recording): give it the size, a frame count and a function that
// returns frame i's RGBA pixels. It asks for every frame twice, once to build
// the palette and once to write it, so nothing is held in memory but the GIF.
//
// The video is read by seeking a <video> element frame by frame, so this runs
// on the page's main thread and needs a DOM (not a Worker). The file is read
// from disk as it plays; it is never loaded whole into memory.

export const DEFAULTS = Object.freeze({
  width: 640,
  fps: 12,
  loop: 0,
  statsMode: "diff",
  dither: "bayer",
  bayerScale: 5,
  maxColors: 256,
  start: 0,
  end: undefined,
});

/** "gameplay.mp4" -> "gameplay.gif" (the script's OUTPUT for its INPUT). */
export function gifName(input) {
  const name = typeof input === "string"
    ? decodeURIComponent(input.split(/[?#]/)[0].split("/").pop() || "")
    : input?.name || "";
  const stem = name.replace(/\.[^.]*$/, "") || "video";
  return `${stem}.gif`;
}

/** A video's length and size: { duration, width, height }, in seconds and px. */
export async function probeVideo(input) {
  const { video, release } = await openVideo(input);
  try {
    return {
      duration: video.duration,
      width: video.videoWidth,
      height: video.videoHeight,
    };
  } finally {
    release();
  }
}

/**
 * Converts a video to an animated GIF.
 * @param {Blob | File | string} input a File from <input type=file>, any
 *   Blob, or a URL (another site's video needs CORS).
 * @returns {Promise<Blob>} the GIF, type image/gif.
 */
export async function mp4ToGif(input, options = {}) {
  const opts = { ...DEFAULTS, ...clean(options) };
  const fps = Number(opts.fps);
  if (!(fps > 0 && fps <= 100)) throw new RangeError("fps must be 1 to 100");
  const { video, release } = await openVideo(input);
  try {
    const duration = video.duration;
    const start = clamp(Number(opts.start) || 0, 0, duration);
    const end = clamp(opts.end == null ? duration : Number(opts.end), start, duration);
    const count = Math.max(1, Math.round((end - start) * fps));
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) throw new Error("The browser can't show this video's picture.");
    const width = Math.max(1, Math.round(Number(opts.width) || vw));
    // scale=W:-1 keeps the shape: 1080x2424 at 640 wide is 640x1436.
    const height = Math.max(1, Math.round((vh * width) / vw));
    if (width > 65535 || height > 65535) throw new RangeError("Too large for a GIF");

    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    // The fps filter keeps the frame on screen at each 1/fps step.
    const last = Math.max(0, duration - 0.001);
    const getFrame = async (i) => {
      await seek(video, Math.min(start + i / fps, last), opts.signal);
      ctx.drawImage(video, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height).data;
    };
    return await framesToGif({ ...opts, width, height, fps, count, getFrame });
  } finally {
    release();
  }
}

/**
 * The encoder alone. getFrame(i) returns (or resolves to) frame i's pixels as
 * RGBA bytes, width * height * 4 long; it is called twice for each frame.
 * @returns {Promise<Blob>}
 */
export async function framesToGif(options) {
  const opts = { ...DEFAULTS, ...clean(options) };
  const { width, height, count, getFrame, onProgress, signal } = opts;
  const fps = Number(opts.fps);
  if (!(count >= 1)) throw new RangeError("count must be at least 1");
  const px = width * height;
  const report = (phase, frame, fraction) => {
    if (typeof onProgress !== "function") return;
    onProgress({
      phase,
      frame,
      frames: count,
      fraction,
      percent: Math.round(fraction * 100),
    });
  };

  // Pass 1, palettegen: count colors, all of frame 0's and then (diff) only
  // the pixels that changed from the frame before.
  const hist = new Histogram();
  let prev = null;
  for (let i = 0; i < count; i++) {
    throwIfAborted(signal);
    const rgba = await getFrame(i);
    checkFrame(rgba, px);
    if (opts.statsMode === "diff" && prev) hist.addChanged(rgba, prev);
    else hist.addAll(rgba);
    prev = prev ?? new Uint8ClampedArray(px * 4);
    prev.set(rgba);
    report("palette", i + 1, ((i + 1) / count) * 0.5);
  }
  prev = null;
  // Index 255 (or the last) is kept for "unchanged" (transparent), as
  // palettegen's reserve_transparent does.
  const maxColors = clamp(Math.floor(opts.maxColors) || 256, 2, 256) - 1;
  const palette = hist.medianCut(maxColors);
  const colors = palette.length / 3;
  const transparent = colors;
  let tableBits = 1;
  while ((1 << tableBits) < colors + 1) tableBits++;
  const table = new Uint8Array((1 << tableBits) * 3);
  table.set(palette);

  // Pass 2, paletteuse: dither, map to the palette and write each frame.
  const mapper = new Mapper(palette, opts.dither === "none" ? null : bayer(opts.bayerScale));
  const out = new ByteOut();
  out.ascii("GIF89a");
  out.u16(width);
  out.u16(height);
  out.u8(0x80 | ((tableBits - 1) << 4) | (tableBits - 1));
  out.u8(0);
  out.u8(0);
  out.bytes(table);
  if (Number(opts.loop) >= 0) {
    out.bytes([0x21, 0xff, 0x0b]);
    out.ascii("NETSCAPE2.0");
    out.bytes([0x03, 0x01]);
    out.u16(Math.min(65535, Math.floor(Number(opts.loop))));
    out.u8(0);
  }

  const shown = new Uint8Array(px); // what the GIF shows after each frame
  const cur = new Uint8Array(px);
  const lzw = new Lzw();
  const minCode = Math.max(2, tableBits);
  let pending = null; // a frame waits for the next to know how long it shows
  let pendingStart = 0;
  const centis = (i) => Math.round((i / fps) * 100);
  const flush = (endFrame) => {
    const delay = Math.max(1, centis(endFrame) - centis(pendingStart));
    writeFrame(out, pending, delay, transparent, minCode);
    pending = null;
  };
  for (let i = 0; i < count; i++) {
    throwIfAborted(signal);
    const rgba = await getFrame(i);
    checkFrame(rgba, px);
    mapper.map(rgba, width, height, cur);
    let rect;
    if (i === 0) {
      rect = { x: 0, y: 0, w: width, h: height, useTransparent: false };
    } else {
      rect = changedRect(cur, shown, width, height);
    }
    if (rect) {
      if (pending) flush(i);
      pending = { ...rect, data: lzw.encode(crop(cur, shown, width, rect, transparent), minCode) };
      pendingStart = i;
      shown.set(cur);
    }
    // No change: the frame before just stays up longer.
    report("encode", i + 1, 0.5 + ((i + 1) / count) * 0.5);
    if (i % 4 === 3) await idle();
  }
  flush(count);
  out.u8(0x3b);
  return new Blob(out.chunks(), { type: "image/gif" });
}

// ---------------------------------------------------------------- the video

async function openVideo(input) {
  if (typeof document === "undefined") {
    throw new Error("mp4ToGif needs a page (a <video> element), not a Worker.");
  }
  const video = document.createElement("video");
  let url = null;
  if (typeof input === "string") {
    video.crossOrigin = "anonymous";
    video.src = input;
  } else if (input instanceof Blob) {
    url = URL.createObjectURL(input);
    video.src = url;
  } else {
    throw new TypeError("Give mp4ToGif a File, a Blob or a URL.");
  }
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const release = () => {
    video.removeAttribute("src");
    video.load();
    if (url) URL.revokeObjectURL(url);
  };
  try {
    await once(video, "loadeddata", 30000);
    if (!Number.isFinite(video.duration)) {
      // Some recordings only learn their length once read to the end.
      video.currentTime = 1e9;
      await once(video, "seeked", 30000);
    }
    if (!(video.duration > 0)) throw new Error("This video has no length.");
    return { video, release };
  } catch (err) {
    release();
    throw err;
  }
}

function once(video, type, ms, signal) {
  return new Promise((resolve, reject) => {
    const done = (fn, v) => {
      clearTimeout(timer);
      video.removeEventListener(type, ok);
      video.removeEventListener("error", bad);
      signal?.removeEventListener("abort", stop);
      fn(v);
    };
    const ok = () => done(resolve);
    const bad = () =>
      done(reject, new Error(
        video.error?.code === 4
          ? "This browser can't play this video's format."
          : "The video couldn't be read.",
      ));
    const stop = () => done(reject, abortError());
    const timer = setTimeout(
      () => done(reject, new Error("The video stopped answering.")),
      ms,
    );
    video.addEventListener(type, ok);
    video.addEventListener("error", bad);
    signal?.addEventListener("abort", stop);
  });
}

async function seek(video, t, signal) {
  throwIfAborted(signal);
  if (video.currentTime === t && video.readyState >= 2 && !video.seeking) return;
  const seeked = once(video, "seeked", 20000, signal);
  video.currentTime = t;
  await seeked;
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

// ---------------------------------------------------------------- palettegen

// Colors are counted at 6 bits a channel (262,144 boxes), with each box's
// exact average kept, so the palette is the true mean of what fell in it.
class Histogram {
  constructor() {
    this.count = new Uint32Array(1 << 18);
    this.sum = new Float64Array((1 << 18) * 3);
  }
  add(r, g, b) {
    const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    this.count[k]++;
    this.sum[k * 3] += r;
    this.sum[k * 3 + 1] += g;
    this.sum[k * 3 + 2] += b;
  }
  addAll(p) {
    for (let i = 0; i < p.length; i += 4) this.add(p[i], p[i + 1], p[i + 2]);
  }
  addChanged(p, q) {
    for (let i = 0; i < p.length; i += 4) {
      if (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2]) {
        this.add(p[i], p[i + 1], p[i + 2]);
      }
    }
  }
  /** Median cut to at most n colors; returns [r, g, b, ...]. */
  medianCut(n) {
    const keys = [];
    for (let k = 0; k < this.count.length; k++) if (this.count[k]) keys.push(k);
    if (!keys.length) return new Uint8Array(3);
    const m = keys.length;
    const rgb = new Float64Array(m * 3);
    const w = new Float64Array(m);
    keys.forEach((k, j) => {
      const c = this.count[k];
      w[j] = c;
      rgb[j * 3] = this.sum[k * 3] / c;
      rgb[j * 3 + 1] = this.sum[k * 3 + 1] / c;
      rgb[j * 3 + 2] = this.sum[k * 3 + 2] / c;
    });
    let order = Array.from({ length: m }, (_, j) => j);
    const boxes = [makeBox(order, 0, m, rgb, w)];
    while (boxes.length < n) {
      // Split the box whose colors spread the most (weighted variance).
      let best = -1;
      for (let b = 0; b < boxes.length; b++) {
        if (boxes[b].hi - boxes[b].lo < 2) continue;
        if (best < 0 || boxes[b].score > boxes[best].score) best = b;
      }
      if (best < 0 || boxes[best].score <= 0) break;
      const box = boxes[best];
      const axis = box.axis;
      const part = order.slice(box.lo, box.hi).sort((a, b) =>
        rgb[a * 3 + axis] - rgb[b * 3 + axis]
      );
      for (let j = 0; j < part.length; j++) order[box.lo + j] = part[j];
      // Cut at the weighted median.
      const half = box.weight / 2;
      let acc = 0, cut = box.lo + 1;
      for (let j = box.lo; j < box.hi - 1; j++) {
        acc += w[order[j]];
        cut = j + 1;
        if (acc >= half) break;
      }
      boxes.splice(best, 1, makeBox(order, box.lo, cut, rgb, w), makeBox(order, cut, box.hi, rgb, w));
    }
    const out = new Uint8Array(boxes.length * 3);
    boxes.forEach((b, i) => {
      out[i * 3] = Math.round(b.mean[0]);
      out[i * 3 + 1] = Math.round(b.mean[1]);
      out[i * 3 + 2] = Math.round(b.mean[2]);
    });
    order = null;
    return out;
  }
}

function makeBox(order, lo, hi, rgb, w) {
  let weight = 0;
  const s = [0, 0, 0], s2 = [0, 0, 0], min = [255, 255, 255], max = [0, 0, 0];
  for (let j = lo; j < hi; j++) {
    const c = order[j], cw = w[c];
    weight += cw;
    for (let a = 0; a < 3; a++) {
      const v = rgb[c * 3 + a];
      s[a] += v * cw;
      s2[a] += v * v * cw;
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
  }
  const mean = s.map((v) => v / weight);
  const variance = s2.map((v, a) => v - mean[a] * s[a]);
  const range = max.map((v, a) => v - min[a]);
  const axis = range[0] >= range[1] && range[0] >= range[2] ? 0 : range[1] >= range[2] ? 1 : 2;
  return {
    lo,
    hi,
    weight,
    mean,
    axis,
    score: variance[0] + variance[1] + variance[2],
  };
}

// ---------------------------------------------------------------- paletteuse

// ffmpeg's ordered dither: an 8x8 Bayer matrix, softened by bayer_scale.
function bayer(scale) {
  const s = clamp(Math.floor(Number(scale)), 0, 5);
  const delta = 1 << (5 - s);
  const m = new Int8Array(64);
  for (let i = 0; i < 64; i++) {
    const q = i ^ (i >> 3);
    const v = ((i & 4) >> 2) | ((q & 4) >> 1) | ((i & 2) << 1) |
      ((q & 2) << 2) | ((i & 1) << 4) | ((q & 1) << 5);
    m[i] = (v >> s) - delta;
  }
  return m;
}

// Nearest palette color, remembered for every 24-bit color seen.
class Mapper {
  constructor(palette, dither) {
    this.p = palette;
    this.n = palette.length / 3;
    this.dither = dither;
    this.memo = new Uint8Array(1 << 24);
    this.known = new Uint8Array(1 << 21);
  }
  nearest(r, g, b) {
    const key = (r << 16) | (g << 8) | b;
    if (this.known[key >> 3] & (1 << (key & 7))) return this.memo[key];
    const p = this.p;
    let best = 0, bestD = Infinity;
    for (let i = 0, j = 0; i < this.n; i++, j += 3) {
      const dr = p[j] - r, dg = p[j + 1] - g, db = p[j + 2] - b;
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) {
        bestD = d;
        best = i;
        if (d === 0) break;
      }
    }
    this.memo[key] = best;
    this.known[key >> 3] |= 1 << (key & 7);
    return best;
  }
  map(rgba, width, height, out) {
    const d = this.dither;
    for (let y = 0, i = 0; y < height; y++) {
      const row = (y & 7) << 3;
      for (let x = 0; x < width; x++, i++) {
        const o = i * 4;
        let r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
        if (d) {
          const k = d[row + (x & 7)];
          r = r + k < 0 ? 0 : r + k > 255 ? 255 : r + k;
          g = g + k < 0 ? 0 : g + k > 255 ? 255 : g + k;
          b = b + k < 0 ? 0 : b + k > 255 ? 255 : b + k;
        }
        out[i] = this.nearest(r, g, b);
      }
    }
  }
}

// The smallest rectangle holding every pixel that differs from what is shown.
function changedRect(cur, shown, width, height) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (cur[i] !== shown[i]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, useTransparent: true };
}

function crop(cur, shown, width, rect, transparent) {
  const out = new Uint8Array(rect.w * rect.h);
  for (let y = 0, o = 0; y < rect.h; y++) {
    let i = (rect.y + y) * width + rect.x;
    for (let x = 0; x < rect.w; x++, i++, o++) {
      out[o] = rect.useTransparent && cur[i] === shown[i] ? transparent : cur[i];
    }
  }
  return out;
}

// ---------------------------------------------------------------- GIF file

function writeFrame(out, f, delay, transparent, minCode) {
  // Graphic Control Extension: keep the frame below (disposal 1), delay, and
  // the transparent index for frames that only patch what changed.
  out.bytes([0x21, 0xf9, 0x04, (1 << 2) | (f.useTransparent ? 1 : 0)]);
  out.u16(Math.min(65535, delay));
  out.u8(f.useTransparent ? transparent : 0);
  out.u8(0);
  out.u8(0x2c);
  out.u16(f.x);
  out.u16(f.y);
  out.u16(f.w);
  out.u16(f.h);
  out.u8(0);
  out.u8(minCode);
  const d = f.data;
  for (let i = 0; i < d.length; i += 255) {
    const n = Math.min(255, d.length - i);
    out.u8(n);
    out.bytes(d.subarray(i, i + n));
  }
  out.u8(0);
}

// GIF's LZW, the variable-width code stream with a clear code when the
// 4096-entry table fills. The table is a direct lookup on prefix<<8|index,
// stamped with a generation number so a clear costs nothing.
class Lzw {
  constructor() {
    this.stamp = new Int32Array(1 << 20);
    this.code = new Int16Array(1 << 20);
    this.gen = 0;
  }
  encode(indices, minCode) {
    const clear = 1 << minCode, eoi = clear + 1;
    const stamp = this.stamp, table = this.code;
    let buf = new Uint8Array(Math.max(1024, indices.length >> 1));
    let p = 0, cur = 0, shift = 0;
    let size = minCode + 1, next = eoi + 1;
    let gen = ++this.gen;
    const emit = (c) => {
      cur |= c << shift;
      shift += size;
      while (shift >= 8) {
        if (p >= buf.length) {
          const b = new Uint8Array(buf.length * 2);
          b.set(buf);
          buf = b;
        }
        buf[p++] = cur & 0xff;
        cur >>>= 8;
        shift -= 8;
      }
    };
    emit(clear);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      if (stamp[key] === gen) {
        prefix = table[key];
        continue;
      }
      emit(prefix);
      if (next === 4096) {
        emit(clear);
        next = eoi + 1;
        size = minCode + 1;
        gen = ++this.gen;
      } else {
        if (next >= (1 << size)) size++;
        stamp[key] = gen;
        table[key] = next++;
      }
      prefix = k;
    }
    emit(prefix);
    emit(eoi);
    if (shift > 0) {
      if (p >= buf.length) {
        const b = new Uint8Array(buf.length + 1);
        b.set(buf);
        buf = b;
      }
      buf[p++] = cur & 0xff;
    }
    if (this.gen > 0x7ffffff0) {
      this.stamp.fill(0);
      this.gen = 0;
    }
    return buf.subarray(0, p);
  }
}

class ByteOut {
  constructor() {
    this.list = [];
    this.buf = new Uint8Array(1 << 16);
    this.p = 0;
  }
  u8(v) {
    if (this.p >= this.buf.length) this.spill();
    this.buf[this.p++] = v;
  }
  u16(v) {
    this.u8(v & 0xff);
    this.u8((v >> 8) & 0xff);
  }
  ascii(s) {
    for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i));
  }
  bytes(a) {
    if (a.length > 4096) {
      this.spill();
      this.list.push(a instanceof Uint8Array ? a.slice() : Uint8Array.from(a));
      return;
    }
    for (let i = 0; i < a.length; i++) this.u8(a[i]);
  }
  spill() {
    if (this.p) this.list.push(this.buf.slice(0, this.p));
    this.p = 0;
  }
  chunks() {
    this.spill();
    return this.list;
  }
}

// ---------------------------------------------------------------- helpers

function clean(o) {
  const out = {};
  for (const [k, v] of Object.entries(o || {})) if (v !== undefined) out[k] = v;
  return out;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function checkFrame(rgba, px) {
  if (!rgba || rgba.length !== px * 4) {
    throw new RangeError(`Frame has ${rgba?.length} bytes, expected ${px * 4}`);
  }
}

function abortError() {
  return typeof DOMException === "function"
    ? new DOMException("Stopped", "AbortError")
    : Object.assign(new Error("Stopped"), { name: "AbortError" });
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError();
}

// Let the page draw between frames.
function idle() {
  return new Promise((r) => setTimeout(r, 0));
}
