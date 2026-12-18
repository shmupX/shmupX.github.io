// MV Creator's ARCADE stage (svelte-src/mv/arcade.js): hits and strikes come
// from the track alone, and a frame draws at any time without throwing.
import { assert, assertEquals } from "@std/assert";
import { prepareArcade } from "../svelte-src/mv/arcade.js";

// A made-up track: 120 BPM clicks over a steady level, 40 s long.
function fakeAnalysis() {
  const rate = 100, n = 40 * rate;
  const level = new Array(n).fill(0.5);
  const onset = new Array(n).fill(0.01);
  for (let i = 0; i < n; i += 50) onset[i] = i % 200 === 0 ? 1 : 0.6;
  for (let i = n - 200; i < n; i++) level[i] = 0;
  return { rate, duration: n / rate, level, onset, bpm: 120, offset: 0 };
}

// A 2D context that accepts every call and remembers nothing.
function stubCanvas(w = 1, h = 1) {
  const grad = { addColorStop() {} };
  const ctx: Record<string, unknown> = new Proxy({}, {
    get: (t: Record<string, unknown>, k: string) =>
      k in t ? t[k] : k.startsWith("create") ? () => grad : k === "measureText" ? () => ({ width: 10 }) : () => {},
    set: (t: Record<string, unknown>, k: string, v: unknown) => ((t[k] = v), true),
  });
  return { width: w, height: h, getContext: () => ctx };
}

Deno.test("arcade: strikes alternate and stay off the intro and outro", () => {
  const arc = prepareArcade(fakeAnalysis(), { createCanvas: stubCanvas });
  assert(arc.hits.length > 10);
  assert(arc.punches.length > 3);
  for (let i = 1; i < arc.punches.length; i++) {
    assert(arc.punches[i].t - arc.punches[i - 1].t >= 1.1);
    assertEquals(arc.punches[i].side, arc.punches[i - 1].side ^ 1);
  }
  assert(arc.punches.every((p: { t: number }) => p.t >= 9 && p.t <= arc.end - 6));
});

Deno.test("arcade: wide and tall frames draw at any time", () => {
  for (const tall of [false, true]) {
    const arc = prepareArcade(fakeAnalysis(), { tall, createCanvas: stubCanvas });
    assertEquals([arc.w, arc.h], tall ? [270, 480] : [480, 270]);
    const g = stubCanvas().getContext();
    for (const t of [0, 2, 9.4, 20, 33, 39.9]) arc.draw(g, t);
  }
});
