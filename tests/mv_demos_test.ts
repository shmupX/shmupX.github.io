// MV Creator ?demo= names (svelte-src/mv/demos.js) and the On My Mind
// project those names open.
import { assertEquals } from "@std/assert";
import { demoKey, whichDemo } from "../svelte-src/mv/demos.js";
import { fromJSON } from "../svelte-src/mv/project.js";
import { gridAnalysis, prepareArcade } from "../svelte-src/mv/arcade.js";
import { stageCues } from "../svelte-src/mv/hits.js";

Deno.test("demoKey folds spaces, plus, hyphens, case and trim", () => {
  for (
    const raw of [
      "on my mind",
      "on%20my%20mind",
      "on+my+mind",
      "On My Mind",
      "  on   my  mind  ",
      "on-my-mind",
      "ON-MY-MIND",
      "on_my_mind",
    ]
  ) {
    const decoded = raw.includes("%")
      ? decodeURIComponent(raw)
      : raw.replaceAll("+", " ");
    assertEquals(demoKey(decoded), "on my mind", raw);
    assertEquals(whichDemo(decoded), "on-my-mind", raw);
  }
  assertEquals(whichDemo("onmymind"), "on-my-mind");
});

Deno.test("whichDemo keeps the existing demo names", () => {
  assertEquals(whichDemo(null, { present: false }), null);
  assertEquals(whichDemo("midas"), "midas");
  assertEquals(whichDemo("track-12"), "midas");
  assertEquals(whichDemo("track12"), "midas");
  assertEquals(whichDemo("c2"), "c2");
  assertEquals(whichDemo("C2"), "c2");
  assertEquals(whichDemo("2002"), "2002");
  assertEquals(whichDemo("cloud"), "2002");
  assertEquals(whichDemo("wordcloud"), "2002");
  assertEquals(whichDemo("1"), "generic");
  assertEquals(whichDemo(""), "generic");
  assertEquals(whichDemo("s0"), "generic");
});

Deno.test("On My Mind JSON opens as a project with full-length subtitles", async () => {
  const json = JSON.parse(
    await Deno.readTextFile(
      new URL("../static/mv/on-my-mind.json", import.meta.url),
    ),
  );
  const p = fromJSON(json);
  assertEquals(p.title, "ON MY MIND · SPRITEX EDITION");
  assertEquals(p.arcade?.on, true);
  assertEquals(p.arcade?.title, "ON MY MIND");
  assertEquals(p.audio?.youtubeId, "M6_MOTW8BCg");
  const subs = p.lanes.find((l: { kind: string }) => l.kind === "subtitle");
  assertEquals(subs.clips[0].text, "ON MY MIND");
  assertEquals(subs.clips[0].len, 4);
  assertEquals(subs.clips[2].len, 6);
  const events = p.lanes.find((l: { kind: string }) => l.kind === "event");
  assertEquals(
    events.clips.find((c: { id: string }) => c.id === "sc-1").len,
    16,
  );
});

Deno.test("arcade: a project with no decoded track still draws from its grid", () => {
  const p = {
    duration: 12,
    bpm: 90,
    offset: 0,
    arcade: {
      on: true,
      title: "ON MY MIND",
      artist: "EDWIN ROBINSON II",
      subtitle: "SPRITEX",
    },
    lanes: [{
      kind: "event",
      clips: [{ start: 4, type: "hit", data: "1" }],
    }],
  };
  const analysis = gridAnalysis(p);
  assertEquals(analysis.duration, 12);
  assertEquals(analysis.bpm, 90);
  const cues = stageCues(p);
  const stubCanvas = (w = 1, h = 1) => {
    const grad = { addColorStop() {} };
    const ctx: Record<string, unknown> = new Proxy({}, {
      get: (t: Record<string, unknown>, k: string) =>
        k in t
          ? t[k]
          : k.startsWith("create")
          ? () => grad
          : k === "measureText"
          ? () => ({ width: 10 })
          : () => {},
      set: (
        t: Record<string, unknown>,
        k: string,
        v: unknown,
      ) => ((t[k] = v), true),
    });
    return { width: w, height: h, getContext: () => ctx };
  };
  const arc = prepareArcade(analysis, {
    title: p.arcade.title,
    artist: p.arcade.artist,
    subtitle: p.arcade.subtitle,
    cues,
    createCanvas: stubCanvas,
  });
  const g = stubCanvas().getContext();
  arc.draw(g, 0);
  arc.draw(g, 4);
});
