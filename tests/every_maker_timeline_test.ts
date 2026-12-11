// every maker's timeline (static/every-maker/timeline.js) and its S0
// production. The timeline is the part other pages and the coming music-video
// editor build on, so these pin what fires, in what order, and what a seek
// does and doesn't replay.

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  BAND_SIZE,
  EVENT_PREFIX,
  parseVTT,
  Timeline,
} from "../static/every-maker/timeline.js";

const PAGE = new URL("../static/every-maker/", import.meta.url);

type Fired = { type: string; detail: Record<string, unknown> };

/** A timeline with no document, recording every event fired on `target`. */
function rig(production: Record<string, unknown>) {
  const target = new EventTarget();
  const fired: Fired[] = [];
  const types = [
    "time",
    "step",
    "beat",
    "bar",
    "tempo",
    "cueenter",
    "cueexit",
    "subtitle",
    "event",
    "seek",
    "end",
    "drop",
    "flash",
    "BPM12",
    "BPM14",
  ];
  for (const type of types) {
    target.addEventListener(EVENT_PREFIX + type, (e) => {
      fired.push({ type, detail: (e as CustomEvent).detail });
    });
  }
  const tl = new Timeline(production, { target, root: null });
  return {
    tl,
    fired,
    of: (type: string) => fired.filter((f) => f.type === type),
  };
}

Deno.test("beats follow a tempo map in both directions", () => {
  const { tl } = rig({
    duration: 40,
    tempo: [{ at: 0, bpm: 120 }, { at: 24, bpm: 140 }],
  });
  assertEquals(tl.beatAt(0), 0);
  assertEquals(tl.beatAt(24), 48);
  assertAlmostEquals(tl.beatAt(24 + 60 / 140), 49);
  assertAlmostEquals(tl.timeAtBeat(49), 24 + 60 / 140);
  assertEquals(tl.bpmAt(23.9), 120);
  assertEquals(tl.bpmAt(24), 140);
  for (const t of [0, 3.3, 23.99, 24, 31.7]) {
    assertAlmostEquals(tl.timeAtBeat(tl.beatAt(t)), t);
  }
});

Deno.test("an offset puts beat 0 later and counts the pickup as negative", () => {
  const { tl } = rig({ duration: 10, tempo: 120, offset: 1 });
  assertEquals(tl.beatAt(1), 0);
  assertEquals(tl.beatAt(0), -2);
  assertEquals(tl.timeAtBeat(4), 3);
});

Deno.test("playback fires steps, beats, bars and events in time order", () => {
  const { tl, fired, of } = rig({
    duration: 10,
    tempo: 120,
    events: [{ at: 2, type: "drop", sprite: "codeMonkey_0" }],
  });
  for (let t = 0.1; t <= 2.05; t += 0.1) tl.advance(t);

  // 120 BPM, 4 steps a beat: a step every 0.125 s, 16 of them by t = 2.
  assertEquals(of("step").length, 16);
  assertEquals(of("beat").map((f) => f.detail.beat), [1, 2, 3, 4]);
  assertEquals(of("bar").map((f) => f.detail.bar), [1]);
  assertEquals(of("drop").length, 1);
  assertEquals(of("drop")[0].detail.sprite, "codeMonkey_0");

  // The bar at t = 2 comes before the drop that lands on it.
  const order = fired.map((f) => f.type).filter((t) =>
    t === "bar" || t === "drop"
  );
  assertEquals(order, ["bar", "drop"]);
});

Deno.test("crossing a tempo change fires tempo and its BPM band once", () => {
  const { tl, of } = rig({
    duration: 40,
    tempo: [{ at: 0, bpm: 124 }, { at: 24, bpm: 140 }],
  });
  for (let t = 23.5; t <= 24.5; t += 0.1) tl.advance(t);
  assertEquals(of("tempo").length, 1);
  assertEquals(of("tempo")[0].detail.bpm, 140);
  assertEquals(of("tempo")[0].detail.previousBand, 12);
  assertEquals(of("BPM14").length, 1);
  assertEquals(Math.floor(124 / BAND_SIZE), 12);
});

Deno.test("subtitles follow cues, and a seek updates them without replaying events", () => {
  const { tl, of } = rig({
    duration: 20,
    tempo: 120,
    cues: [{ start: 1, end: 3, who: "EMMA", text: "Stage zero." }],
    events: [{ at: 2, type: "flash" }],
  });
  for (let t = 0.1; t <= 3.5; t += 0.1) tl.advance(t);
  const subs = of("subtitle").map((f) => f.detail.text);
  assertEquals(subs, ["Stage zero.", ""]);
  assertEquals(of("subtitle")[0].detail.who, "EMMA");
  assertEquals(of("flash").length, 1);

  tl.seek(1.5);
  assertEquals(of("seek").length, 1);
  assertEquals(of("subtitle").at(-1)!.detail.text, "Stage zero.");
  // Playing on from 1.5 passes t = 2 again: playback fires it, the seek didn't.
  assertEquals(of("flash").length, 1);
  tl.advance(2.1);
  assertEquals(of("flash").length, 2);

  // Backwards is a seek, too.
  tl.advance(0.5);
  assertEquals(of("seek").length, 2);
  assertEquals(of("subtitle").at(-1)!.detail.text, "");
});

Deno.test("a forward jump past a second counts as a seek", () => {
  const { tl, of } = rig({
    duration: 20,
    tempo: 120,
    events: [{ at: 5, type: "flash" }],
  });
  tl.advance(0.1);
  tl.advance(9);
  assertEquals(of("seek").length, 1);
  assertEquals(of("flash").length, 0);
  assertEquals(tl.eventsBefore(9).map((e) => e.type), ["flash"]);
});

Deno.test("live events go through the same channels, and can't fake playback", () => {
  const { tl, of } = rig({ duration: 5, tempo: 120 });
  tl.emit("drop", { sprite: "pinkBear_0" });
  assertEquals(of("drop")[0].detail.live, true);
  let threw = false;
  try {
    tl.emit("beat");
  } catch {
    threw = true;
  }
  assert(threw, "emit('beat') should be refused");
});

Deno.test("parseVTT reads times and speakers", () => {
  const cues = parseVTT(
    "WEBVTT\n\nintro\n00:00.600 --> 00:03.600\n<v BOOT>toastr::webKit\n\n" +
      "00:00:04.200 --> 00:00:07.600 align:center\nEMMA: Stage zero.\n",
  );
  assertEquals(cues.length, 2);
  assertEquals(cues[0], {
    id: "intro",
    start: 0.6,
    end: 3.6,
    text: "toastr::webKit",
    who: "BOOT",
  });
  assertEquals(cues[1].who, "EMMA");
  assertEquals(cues[1].text, "Stage zero.");
  assertAlmostEquals(cues[1].start, 4.2);
});

/** A PNG's width and height, from its IHDR chunk. */
function pngSize(bytes: Uint8Array): { w: number; h: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { w: view.getUint32(16), h: view.getUint32(20) };
}

Deno.test("S0 holds together: cues in order and in time, art the size the cast says", async () => {
  const s0 = JSON.parse(
    await Deno.readTextFile(new URL("productions/s0.json", PAGE)),
  );
  const tl = new Timeline(s0, { target: null, root: null });
  assertEquals(tl.duration, s0.duration);

  for (let i = 0; i < s0.cues.length; i++) {
    const c = s0.cues[i];
    assert(
      c.start < c.end && c.end <= s0.duration,
      `cue ${i} runs out of order or past the end`,
    );
    if (i > 0) {
      assert(
        c.start >= s0.cues[i - 1].end,
        `cue ${i} overlaps the one before it`,
      );
    }
  }
  for (const e of s0.events) {
    assert(
      e.at > 0 && e.at <= s0.duration,
      `${e.type} at ${e.at} is outside S0`,
    );
  }
  for (const type of ["spawn", "roster", "title", "credits"]) {
    assertEquals(
      s0.events.filter((e: { type: string }) => e.type === type).length,
      1,
      type,
    );
  }

  for (
    const [name, cast] of Object.entries(s0.cast) as [
      string,
      Record<string, number | string>,
    ][]
  ) {
    const bytes = await Deno.readFile(new URL(String(cast.art), PAGE));
    const { w, h } = pngSize(bytes);
    assertEquals(
      w,
      Number(cast.frameW) * Number(cast.frames),
      `${name}: strip width`,
    );
    assertEquals(h, Number(cast.frameH), `${name}: strip height`);
  }
});

Deno.test("the built app imports the shared timeline instead of bundling a copy", async () => {
  const app = await Deno.readTextFile(new URL("app.js", PAGE));
  assert(
    /from\s*"\.\/timeline\.js"/.test(app),
    "app.js should import ./timeline.js",
  );
  assert(
    !app.includes("is fired by the timeline itself"),
    "app.js has a bundled copy of timeline.js",
  );
});
