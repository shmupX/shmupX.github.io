// MV Creator's words-to-video builder (svelte-src/mv/words.js): a shared
// note, a text file, a PDF's text or a photo of a page after OCR becomes a
// project that plays by itself.
import { assert, assertEquals } from "@std/assert";
import {
  cleanLines,
  keywords,
  parseTimed,
  titleFrom,
  wordCount,
  wordsToProject,
} from "../svelte-src/mv/words.js";

Deno.test("words: a note becomes short clean lines", () => {
  const lines = cleanLines(
    "# Road trip\n- [ ] pack the **neon** jacket\n* see https://example.com now\n\n" +
      "We drive all night under the city lights and never look back at all. Done!",
  );
  assertEquals(lines, [
    "Road trip",
    "pack the neon jacket",
    "see now",
    "We drive all night under the city",
    "lights and never look back at all.",
    "Done!",
  ]);
  assertEquals(cleanLines("1234\n---\n"), []);
  assertEquals(wordCount("I am a b neon-lit city"), 3);
});

Deno.test("words: lyrics with times keep them (SRT, VTT, LRC)", () => {
  const srt =
    "1\n00:00:01,000 --> 00:00:03,500\nHello <i>night</i>\n\n2\n00:00:04,000 --> 00:00:06,000\nGoodbye";
  assertEquals(parseTimed(srt), [
    { start: 1, end: 3.5, text: "Hello night" },
    { start: 4, end: 6, text: "Goodbye" },
  ]);
  const vtt = "WEBVTT\n\n00:02.000 --> 00:04.000\nFirst line";
  assertEquals(parseTimed(vtt), [{ start: 2, end: 4, text: "First line" }]);
  const lrc = "[ti:Song]\n[00:01.00]Ride the light\n[00:05.50]Into the night\n";
  assertEquals(parseTimed(lrc), [
    { start: 1, end: 5.5, text: "Ride the light" },
    { start: 5.5, end: 8.5, text: "Into the night" },
  ]);
  assertEquals(parseTimed("just a note"), null);
});

Deno.test("words: the words said most pick the rules, titles fit", () => {
  assertEquals(
    keywords(["Neon city, neon light", "the city never sleeps", "neon"]),
    ["neon", "city"],
  );
  assertEquals(titleFrom(["my song"], "midnight_drive.txt"), "MIDNIGHT DRIVE");
  assertEquals(titleFrom(["1234"]), "NOTE MV");
  assert(titleFrom(["a".repeat(10) + " " + "b".repeat(30)]).length <= 32);
});

// deno-lint-ignore no-explicit-any
type Loose = any;

Deno.test("words: wordsToProject builds a phone-shaped kinetic video", () => {
  assertEquals(wordsToProject("   \n1 2 3"), null);
  const p = wordsToProject(
    "Neon city lights\nwe ride the neon line until the morning comes\ncity",
    { title: "" },
  ) as Loose;
  assertEquals(p.title, "NEON CITY LIGHTS");
  assertEquals(p.aspect, "9:16");
  assertEquals(p.kinetic, true);
  const words = p.lanes.find((l: { kind: string }) => l.kind === "subtitle");
  assertEquals(words.name, "WORDS");
  // A bar of count-in (2 s at 120 BPM), then one bar per short line and two
  // for a long one.
  assertEquals(
    words.clips.map((c: { start: number; len: number }) => [c.start, c.len]),
    [[2, 2], [4, 4], [8, 2], [10, 2]],
  );
  assertEquals(p.duration, 14);
  assertEquals(
    p.triggers.map((
      r: { word: string; picture: string },
    ) => [r.word, r.picture]),
    [
      ["neon", "super-finish"],
      ["city", "party"],
    ],
  );
  assert(p.lanes.some((l: { kind: string }) => l.kind === "image"));

  const timed = wordsToProject("[00:03.00]Hello there\n[00:07.00]Bye now", {
    title: "song.lrc",
  }) as Loose;
  assertEquals(timed.title, "SONG");
  const lane = timed.lanes.find((l: { kind: string }) => l.kind === "subtitle");
  assertEquals(lane.clips[0].start, 3);
  assertEquals(timed.duration, 12);
});
