// The one loader for dd-core.wasm, used by the Bun process and by the views.
// Give it the module's bytes; it hands back typed wrappers that copy inputs
// into the core's memory, call it, and copy results out.

export const CORE_VERSION = 1;

interface Exports {
  memory: WebAssembly.Memory;
  dd_version(): number;
  dd_reset(): void;
  dd_alloc(len: number): number;
  dd_motion_grid(
    prev: number,
    cur: number,
    w: number,
    h: number,
    cols: number,
    rows: number,
    threshold: number,
    out: number,
  ): number;
  dd_onsets(
    samples: number,
    n: number,
    rate: number,
    sensitivity: number,
    out: number,
    max: number,
  ): number;
  dd_tempo(onsets: number, count: number, rate: number): number;
}

export interface MotionGrid {
  /** Changed pixels per cell, row by row. */
  cells: Uint32Array;
  /** Changed pixels in the whole frame. */
  total: number;
}

export interface DdCore {
  version: number;
  motionGrid(
    prev: Uint8ClampedArray | Uint8Array,
    cur: Uint8ClampedArray | Uint8Array,
    width: number,
    height: number,
    opts?: { cols?: number; rows?: number; threshold?: number },
  ): MotionGrid;
  /** Sample offsets of drum hits in mono PCM. */
  onsets(samples: Float32Array, rate: number, sensitivity?: number): Uint32Array;
  /** Tempo in BPM implied by hit offsets (0 when there are too few). */
  tempo(onsets: Uint32Array, rate: number): number;
}

export async function loadCore(bytes: BufferSource): Promise<DdCore> {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const x = instance.exports as unknown as Exports;
  const alloc = (len: number) => {
    const p = x.dd_alloc(len);
    if (p === 0) throw new Error("dd-core: out of memory");
    return p;
  };
  // Views over memory go stale when it grows, so make them after every alloc.
  const u8 = () => new Uint8Array(x.memory.buffer);

  return {
    version: x.dd_version(),

    motionGrid(prev, cur, width, height, opts = {}) {
      const cols = opts.cols ?? 8, rows = opts.rows ?? 8;
      const threshold = opts.threshold ?? 24;
      const bytes = width * height * 4;
      if (prev.length < bytes || cur.length < bytes) {
        throw new Error("dd-core: frame smaller than width × height × 4");
      }
      x.dd_reset();
      const a = alloc(bytes), b = alloc(bytes), out = alloc(cols * rows * 4);
      const mem = u8();
      mem.set(prev.subarray(0, bytes), a);
      mem.set(cur.subarray(0, bytes), b);
      const total = x.dd_motion_grid(a, b, width, height, cols, rows, threshold, out);
      const cells = new Uint32Array(x.memory.buffer, out, cols * rows).slice();
      return { cells, total };
    },

    onsets(samples, rate, sensitivity = 1.8) {
      const max = 4096;
      x.dd_reset();
      const s = alloc(samples.length * 4), out = alloc(max * 4);
      new Float32Array(x.memory.buffer, s, samples.length).set(samples);
      const n = x.dd_onsets(s, samples.length, rate, sensitivity, out, max);
      return new Uint32Array(x.memory.buffer, out, n).slice();
    },

    tempo(onsets, rate) {
      x.dd_reset();
      const p = alloc(Math.max(4, onsets.length * 4));
      new Uint32Array(x.memory.buffer, p, onsets.length).set(onsets);
      return x.dd_tempo(p, onsets.length, rate);
    },
  };
}

/** A click track: a short noise burst every beat, for tests and the demo. */
export function clickTrack(bpm: number, seconds: number, rate = 44100): Float32Array {
  const out = new Float32Array(Math.floor(seconds * rate));
  const beat = (60 / bpm) * rate;
  let seed = 7;
  for (let t = 0; t < out.length; t += beat) {
    const start = Math.floor(t);
    for (let i = 0; i < 600 && start + i < out.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      out[start + i] = ((seed / 0x7fffffff) * 2 - 1) * (1 - i / 600) * 0.8;
    }
  }
  return out;
}
