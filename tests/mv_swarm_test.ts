// PYRAMID SWARM (svelte-src/mv/swarm.js): the fight is decided from the
// track once, every frame draws from t alone, and the demo name opens it.
import { assert, assertEquals } from "@std/assert";
import { KINDS, prepareSwarm, swarmGrid, swarmNames } from "../svelte-src/mv/swarm.js";
import { whichDemo } from "../svelte-src/mv/demos.js";
import { normalize } from "../svelte-src/mv/project.js";

const stand = (duration = 90) => ({ duration, grid: { bpm: 95, offset: 0 }, hits: swarmGrid(95, 0, duration) });

Deno.test("swarmNames lists the hero, the blast and every kind's sheet once", () => {
  const names = swarmNames();
  assertEquals(new Set(names).size, names.length);
  assert(names.includes("pyramid-hero"));
  assert(names.includes("egypt-boom"));
  for (const k of Object.values(KINDS)) assert(names.includes(k.sheet));
});

Deno.test("every foe that came in before the finale is gone by the end", () => {
  const sw = prepareSwarm(stand());
  assert(sw.foes.length > 50);
  for (const e of sw.foes) {
    assert(e.die < sw.duration, `foe ${e.i} still standing`);
    assert(e.die > e.t0);
  }
  assert(sw.foes.some((e) => e.by === "finale"));
  assert(sw.foes.some((e) => e.by === "nova"));
});

Deno.test("shots land on the snares (or kicks and hats), each one on a different foe", () => {
  const A = stand();
  const sw = prepareSwarm(A);
  const drums = new Set([...A.hits.snare, ...A.hits.kick, ...A.hits.hat].map((h) => h.t));
  assert(sw.shots.length > 20);
  for (const s of sw.shots) assert(drums.has(s.t));
  assertEquals(new Set(sw.shots.map((s) => s.foe)).size, sw.shots.length);
});

Deno.test("the finale is the last big hit, and fireworks only come after it", () => {
  const sw = prepareSwarm(stand());
  const A = stand();
  const bigs = A.hits.flash.filter((f) => f.v >= 0.8 && f.t < A.duration - 6);
  assertEquals(sw.peak, bigs[bigs.length - 1].t);
  for (const f of sw.fireworks) assert(f.t > sw.peak);
});

Deno.test("prepareSwarm draws the same calls for the same t, with no sheets loaded", () => {
  const sw = prepareSwarm(stand(), { tall: true });
  assertEquals([sw.w, sw.h], [270, 480]);
  const record = () => {
    const calls: string[] = [];
    const grad = { addColorStop: () => {} };
    const ctx = new Proxy({}, {
      get: (_t, k) => {
        if (k === "createLinearGradient" || k === "createRadialGradient") return () => grad;
        if (k === "measureText") return () => ({ width: 40 });
        return (...a: unknown[]) => calls.push(`${String(k)}(${a.map((x) => typeof x === "number" ? x.toFixed(2) : "").join(",")})`);
      },
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    sw.draw(ctx, 61.3);
    return calls;
  };
  assertEquals(record(), record());
});

Deno.test("?demo=pyramid opens the swarm, and the project keeps its swarm", () => {
  for (const v of ["pyramid", "Pyramid Swarm", "pyramid-swarm", "swarm", "egypt", "6"]) assertEquals(whichDemo(v), "swarm");
  assertEquals(whichDemo("dough"), "dough");
  const p = normalize({ swarm: { on: 1, title: "X", artist: 7 } });
  assertEquals(p.swarm, { on: true, title: "X", artist: "7" });
  assertEquals(normalize({}).swarm, null);
});
