// MV Creator's drum listener (svelte-src/mv/hits.js): kicks, snares, hats and
// big hits come out of the audio at the right times, and the ARCADE stage
// lands each strike on its hit.
import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { bestGrid, hitsToClips, listenHits, stageCues } from "../svelte-src/mv/hits.js";
import { prepareArcade } from "../svelte-src/mv/arcade.js";

// A made-up 150 BPM drum loop, 30 s: kicks on 1, 3 and the "and" of 3,
// snares on 2 and 4, hi-hats on the eighths and a crash every 8 bars.
function drumLoop() {
  const sr = 44100, dur = 30, n = sr * dur, x = new Float32Array(n);
  let seed = 1;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  const beat = 60 / 150, off = 0.5;
  const truth: Record<string, number[]> = { kick: [], snare: [], hat: [], flash: [] };
  const add = (t: number, fn: (s: number) => number, len: number) => {
    const a = Math.round(t * sr);
    for (let i = 0; i < len * sr && a + i < n; i++) x[a + i] += fn(i / sr);
  };
  for (let i = 0; i < n; i++) x[i] += 0.03 * Math.sin(2 * Math.PI * 220 * i / sr) + 0.02 * Math.sin(2 * Math.PI * 330 * i / sr);
  const kick = (amp: number) => (s: number) => amp * Math.exp(-s * 18) * Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-s * 40)) * s);
  for (let b = 0; off + b * beat < dur - 1; b++) {
    const t = off + b * beat, inBar = b % 4;
    if (inBar === 0 || inBar === 2) (truth.kick.push(t), add(t, kick(0.8), 0.3));
    if (inBar === 2) (truth.kick.push(t + beat / 2), add(t + beat / 2, kick(0.6), 0.3));
    if (inBar === 1 || inBar === 3) {
      truth.snare.push(t);
      add(t, (s) => Math.exp(-s * 22) * (0.5 * rnd() + 0.35 * Math.sin(2 * Math.PI * 190 * s)), 0.25);
    }
    for (const h of [0, 0.5]) {
      const th = t + h * beat;
      if (!(h === 0 && (inBar === 1 || inBar === 3))) truth.hat.push(th);
      let p1 = 0, p2 = 0; // second difference: a rough high-pass, so the hat hisses
      add(th, (s) => { const w = rnd(), y = w - 2 * p1 + p2; p2 = p1; p1 = w; return 0.12 * Math.exp(-s * 90) * y; }, 0.06);
    }
    if (b % 32 === 0) (truth.flash.push(t), add(t, (s) => 0.6 * Math.exp(-s * 3) * rnd(), 1.5));
  }
  return { buf: { sampleRate: sr, length: n, numberOfChannels: 1, getChannelData: () => x }, truth };
}

const { buf, truth } = drumLoop();
const hits = listenHits(buf);

function score(kind: "kick" | "snare" | "hat" | "flash") {
  const errs: number[] = [];
  for (const t of truth[kind]) {
    const g = hits[kind].find((g: { t: number }) => Math.abs(g.t - t) < 0.05);
    if (g) errs.push(g.t - t);
  }
  const wrong = hits[kind].filter((g: { t: number }) => !truth[kind].some((t) => Math.abs(g.t - t) < 0.05)).length;
  return { found: errs.length / truth[kind].length, wrong, worst: Math.max(...errs.map(Math.abs)) };
}

Deno.test("hits: kicks and snares land within 15 ms, sorted by sound", () => {
  const k = score("kick"), s = score("snare");
  assert(k.found >= 0.9, `kicks found ${k.found}`);
  assert(s.found >= 0.95, `snares found ${s.found}`);
  assert(k.wrong <= 2 && s.wrong <= 4, `wrong kicks ${k.wrong}, snares ${s.wrong}`);
  assert(k.worst <= 0.015 && s.worst <= 0.015, `worst ${k.worst} ${s.worst}`);
});

Deno.test("hits: hats and the crashes show up", () => {
  // a hat on a kick or snare counts as that drum, so only the lone ones are expected
  const lone = truth.hat.filter((t) => !truth.kick.some((k) => Math.abs(k - t) < 0.02));
  const found = lone.filter((t) => hits.hat.some((g: { t: number }) => Math.abs(g.t - t) < 0.05)).length;
  assert(found / lone.length >= 0.7, `lone hats found ${found}/${lone.length}`);
  assert(score("hat").wrong <= 2);
  assert(score("flash").found >= 0.6);
});

Deno.test("hits: the beat comes from the drums", () => {
  assertAlmostEquals(hits.bpm, 150, 1);
  const g = bestGrid(hits, [100, hits.bpm]);
  assertAlmostEquals(g.bpm, 150, 1);
});

Deno.test("hits: event clips and stage cues", () => {
  const clips = hitsToClips(hits, ["kick", "snare"]);
  assertEquals(clips.length, hits.kick.length + hits.snare.length);
  for (let i = 1; i < clips.length; i++) assert(clips[i].start >= clips[i - 1].start);
  const project = {
    lanes: [
      { kind: "event", clips: [{ start: 3, type: "SNARE", data: "0.5" }, { start: 1, type: "kick", data: "" }, { start: 2, type: "wave" }] },
      { kind: "event", muted: true, clips: [{ start: 4, type: "snare" }] },
    ],
  };
  const cues = stageCues(project, [{ at: 5, type: "drop", word: "boom" }]);
  assertEquals(cues.map((c: { t: number; move: string }) => `${c.t}${c.move}`), ["1stomp", "3punch", "5special"]);
  assertEquals(cues[1].v, 0.5);
});

Deno.test("arcade: each strike is fully out on its cue", () => {
  const stub = () => {
    const grad = { addColorStop() {} };
    const ctx = new Proxy({}, {
      get: (t: Record<string, unknown>, k: string) =>
        k in t ? t[k] : k.startsWith("create") ? () => grad : k === "measureText" ? () => ({ width: 10 }) : () => {},
      set: (t: Record<string, unknown>, k: string, v: unknown) => ((t[k] = v), true),
    });
    return { width: 1, height: 1, getContext: () => ctx };
  };
  const analysis = { rate: 100, duration: 40, level: new Array(4000).fill(0.5), onset: new Array(4000).fill(0), bpm: 120, offset: 0 };
  const cues = [12, 12.1, 13.5, 15.25, 20].map((t, i) => ({ t, move: i === 3 ? "special" : "punch", v: 1 }));
  const arc = prepareArcade(analysis, { cues, createCanvas: stub });
  // 12.1 is too close to 12, so it's dropped; the rest land where they were cued
  assertEquals(arc.punches.map((p: { t: number }) => p.t), [12, 13.5, 15.25, 20]);
  assertEquals(arc.punches[2].kind, "kick");
  for (const p of arc.punches) {
    assertEquals(arc.reach(p.t), 1);
    // the frame a 30 fps video shows nearest the cue is fully out too
    assertEquals(arc.reach(Math.round(p.t * 30) / 30), 1);
    assert(arc.reach(p.t - 0.2) === 0);
  }
});
