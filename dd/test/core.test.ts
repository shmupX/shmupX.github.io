import { describe, expect, test } from "bun:test";
import { clickTrack, CORE_VERSION, loadCore } from "../src/shared/core";

const core = await loadCore(
  await Bun.file(new URL("../src/shared/dd-core.wasm", import.meta.url)).arrayBuffer(),
);

describe("dd-core", () => {
  test("reports its version", () => {
    expect(core.version).toBe(CORE_VERSION);
  });

  test("motion grid counts changed pixels per cell", () => {
    const w = 64, h = 48;
    const a = new Uint8Array(w * h * 4).fill(40);
    const b = a.slice();
    // A bright 8×8 square in the top-right cell of an 8×6 grid.
    for (let y = 0; y < 8; y++) {
      for (let x = 56; x < 64; x++) b.fill(240, (y * w + x) * 4, (y * w + x) * 4 + 3);
    }
    const { cells, total } = core.motionGrid(a, b, w, h, { cols: 8, rows: 6, threshold: 24 });
    expect(total).toBe(64);
    expect(cells[7]).toBe(64);
    expect(cells.reduce((s, n) => s + n, 0)).toBe(64);
  });

  test("still frames have no motion", () => {
    const f = new Uint8Array(32 * 32 * 4).fill(99);
    expect(core.motionGrid(f, f, 32, 32).total).toBe(0);
  });

  for (const bpm of [90, 120, 128, 150, 174]) {
    test(`hears ${bpm} BPM in a click track`, () => {
      const rate = 44100;
      const hits = core.onsets(clickTrack(bpm, 12, rate), rate);
      const beats = Math.floor((12 * bpm) / 60);
      expect(Math.abs(hits.length - beats)).toBeLessThanOrEqual(2);
      expect(Math.abs(core.tempo(hits, rate) - bpm)).toBeLessThanOrEqual(0.5);
    });
  }

  test("silence has no hits and no tempo", () => {
    const hits = core.onsets(new Float32Array(44100 * 4), 44100);
    expect(hits.length).toBe(0);
    expect(core.tempo(hits, 44100)).toBe(0);
  });

  test("large frames grow memory", () => {
    const w = 1280, h = 720;
    const a = new Uint8Array(w * h * 4), b = new Uint8Array(w * h * 4).fill(255);
    expect(core.motionGrid(a, b, w, h).total).toBe(w * h);
  });
});

test("the Bun-side embedded core matches dd-core.wasm", async () => {
  const { DD_CORE_WASM } = await import("../src/shared/dd-core-bytes");
  const file = await Bun.file(new URL("../src/shared/dd-core.wasm", import.meta.url)).bytes();
  expect(Buffer.compare(Buffer.from(DD_CORE_WASM), Buffer.from(file))).toBe(0);
});
