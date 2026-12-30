// SPRITEX VISUALIZER (svelte-src/mv/viz.js): the stand-in drums, the credit
// lines, the sheet list, and that a frame draws from t alone.
import { assert, assertEquals } from "@std/assert";
import { creditLines, encodeWav, gridHits, prepareViz, standInBeat, themeNames } from "../svelte-src/mv/viz.js";
import { whichDemo } from "../svelte-src/mv/demos.js";
import { normalize } from "../svelte-src/mv/project.js";

Deno.test("gridHits lays a boom-bap bar on the grid", () => {
  const h = gridHits(120, 0, 16.1); // 33 beats at 0.5 s
  assertEquals(h.snare.slice(0, 2).map((x) => x.t), [0.5, 1.5]);
  assertEquals(h.kick.slice(0, 3).map((x) => x.t), [0, 0.75, 1.25]);
  assertEquals(h.hat.length, 66);
  assertEquals(h.flash.map((x) => x.t), [16]); // none on the title card
});

Deno.test("creditLines splits a featured credit", () => {
  assertEquals(creditLines("The Notorious B.I.G. ft. Angela Winbush & Jay-Z"), ["THE NOTORIOUS B.I.G.", "FT. ANGELA WINBUSH & JAY-Z"]);
  assertEquals(creditLines("Team Sleep"), ["TEAM SLEEP"]);
  assertEquals(creditLines(""), []);
});

Deno.test("themeNames lists each sheet once, without held frames", () => {
  const names = themeNames("dough");
  assertEquals(new Set(names).size, names.length);
  assert(names.includes("money"));
  assert(names.includes("bass-guitar-bling"));
  assert(!names.some((n) => n.includes("#")));
});

Deno.test("prepareViz draws the same calls for the same t, with no sheets loaded", () => {
  const A = { rate: 100, duration: 20, bpm: 94, offset: 0, grid: { bpm: 94, offset: 0 } };
  for (const tall of [false, true]) {
    const viz = prepareViz(A, { tall });
    assertEquals([viz.w, viz.h], tall ? [270, 480] : [480, 270]);
    const run = (t: number) => {
      const log: string[] = [];
      const grad = { addColorStop() {} };
      const ctx = new Proxy({}, {
        get: (_o, k) => k === "createLinearGradient" ? () => grad : k === "measureText" ? () => ({ width: 50 }) : (...a: unknown[]) => log.push(`${String(k)}(${a.join(",")})`),
        set: (_o, k, v) => (log.push(`${String(k)}=${v}`), true),
      });
      viz.draw(ctx as unknown as CanvasRenderingContext2D, t, () => null);
      return log.join("\n");
    };
    assertEquals(run(7.25), run(7.25));
    assert(run(7.25) !== run(7.5));
  }
});

Deno.test("?demo=dough opens the visualizer demo, and projects keep viz", () => {
  assertEquals(whichDemo("dough"), "dough");
  assertEquals(whichDemo("I Love The Dough"), "dough");
  const p = normalize({ viz: { on: 1, title: "X" } });
  assertEquals(p.viz, { on: true, theme: "dough", title: "X", artist: "" });
  assertEquals(normalize({}).viz, null);
});

Deno.test("standInBeat is audible, follows the grid, and encodes as a WAV", () => {
  const s = standInBeat(120, 2, 8000);
  assertEquals(s.length, 16000);
  let peak = 0;
  for (const v of s) peak = Math.max(peak, Math.abs(v));
  assert(peak > 0.85 && peak <= 0.9 + 1e-6, `peak ${peak}`);
  // The first kick is at 0, the first snare at 0.5 s: sound starts right away.
  let early = 0;
  for (let i = 0; i < 400; i++) early = Math.max(early, Math.abs(s[i]));
  assert(early > 0.2);
  assertEquals(standInBeat(120, 2, 8000), s);
  const wav = encodeWav(s, 8000);
  assertEquals(new TextDecoder().decode(wav.slice(0, 4)), "RIFF");
  assertEquals(new TextDecoder().decode(wav.slice(8, 12)), "WAVE");
  assertEquals(wav.length, 44 + s.length * 2);
});
