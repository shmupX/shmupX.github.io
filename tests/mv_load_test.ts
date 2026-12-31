// MV Creator asset loading: empty picture src, string-form audio, and the
// Baraka BLOOD demo shape (kinetic, no subtitles, missing track file).
import { assertEquals } from "@std/assert";
import {
  clipSrc,
  fromJSON,
  imagesAt,
  normalize,
  normalizeAudio,
} from "../svelte-src/mv/project.js";
import { shareableProject } from "../svelte-src/mv/remote.js";
import { triggerPicture } from "../svelte-src/mv/triggers.js";

Deno.test("clipSrc treats empty, missing, and object addresses", () => {
  assertEquals(clipSrc(""), "");
  assertEquals(clipSrc("   "), "");
  assertEquals(clipSrc(null), "");
  assertEquals(clipSrc(undefined), "");
  assertEquals(
    clipSrc("/every-maker/art/pink-bear.png"),
    "/every-maker/art/pink-bear.png",
  );
  assertEquals(
    clipSrc({ url: "https://example.com/a.png" }),
    "https://example.com/a.png",
  );
  assertEquals(clipSrc({ src: "" }), "");
  assertEquals(clipSrc({ name: "BLOOD" }), "BLOOD");
});

Deno.test("normalizeAudio accepts a bare filename or an object with url/name", () => {
  assertEquals(normalizeAudio(null), null);
  assertEquals(normalizeAudio(""), null);
  assertEquals(normalizeAudio("baraka.mp3"), {
    name: "baraka.mp3",
    url: "",
    duration: 0,
  });
  assertEquals(normalizeAudio("https://easierbycode.com/midas.mp3"), {
    name: "midas.mp3",
    url: "https://easierbycode.com/midas.mp3",
    duration: 0,
  });
  const obj = normalizeAudio({ name: "baraka.mp3", url: "" });
  assertEquals(obj?.name, "baraka.mp3");
  assertEquals(obj?.url, "");
  const named = normalizeAudio({ url: "https://example.com/track.mp3" });
  assertEquals(named?.url, "https://example.com/track.mp3");
  assertEquals(named?.name, "track.mp3");
  const fromSrc = normalizeAudio({ name: "x", src: "/mv/x.mp3" });
  assertEquals(fromSrc?.url, "/mv/x.mp3");
});

Deno.test("normalize keeps an empty BLOOD src and string audio", () => {
  const p = normalize({
    title: "BARAKA · MK2 4.1 BLOOD (DEMO)",
    kinetic: true,
    audio: "baraka.mp3",
    lanes: [
      { kind: "subtitle", clips: [] },
      {
        kind: "image",
        clips: [{ start: 0, len: 30, src: "", name: "BLOOD" }],
      },
      { kind: "event", clips: [] },
    ],
  });
  assertEquals(p.audio, { name: "baraka.mp3", url: "", duration: 0 });
  const img = p.lanes.find((l: { kind: string }) => l.kind === "image");
  assertEquals(img.clips[0].src, "");
  assertEquals(img.clips[0].name, "BLOOD");
  assertEquals(imagesAt(p, 0), []);
});

Deno.test("fromJSON keeps an empty-src image event as a picture clip", () => {
  const p = fromJSON({
    title: "BARAKA MK2 4.1 BLOOD DEMO",
    duration: 30,
    audio: "baraka.mp3",
    kinetic: true,
    events: [{
      at: 0,
      type: "image",
      name: "BLOOD",
      src: "",
      for: 30,
    }],
  });
  assertEquals(p.audio?.name, "baraka.mp3");
  assertEquals(p.kinetic, true);
  const img = p.lanes.find((l: { kind: string }) => l.kind === "image");
  assertEquals(img.clips.length, 1);
  assertEquals(img.clips[0].name, "BLOOD");
  assertEquals(img.clips[0].src, "");
});

Deno.test("fromJSON reads an export whose mv.audio is a bare string", () => {
  const p = fromJSON({
    title: "BARAKA · MK2 4.1 BLOOD (DEMO)",
    audio: "baraka.mp3",
    events: [{ at: 0, type: "image", name: "BLOOD", src: "" }],
    mv: {
      title: "BARAKA · MK2 4.1 BLOOD (DEMO)",
      kinetic: true,
      audio: "baraka.mp3",
      lanes: [
        { kind: "subtitle", name: "SUBTITLES", clips: [] },
        {
          kind: "image",
          name: "IMAGES",
          clips: [{ start: 0, len: 30, src: "", name: "BLOOD" }],
        },
        { kind: "event", name: "EVENTS", clips: [] },
      ],
    },
  });
  assertEquals(p.audio, { name: "baraka.mp3", url: "", duration: 0 });
  const img = p.lanes.find((l: { kind: string }) => l.kind === "image");
  assertEquals(img.clips[0].src, "");
});

Deno.test("shareableProject accepts string audio without reading .url on a string-as-object miss", () => {
  const { project } = shareableProject({
    lanes: [{
      kind: "image",
      clips: [{ src: "idb:pic", name: "BLOOD" }],
    }],
    audio: "baraka.mp3",
  });
  assertEquals(project.audio, { name: "baraka.mp3", url: "", duration: 0 });
  assertEquals(project.lanes[0].clips[0].src, "");
});

Deno.test("triggerPicture skips a picture whose src is empty", () => {
  assertEquals(triggerPicture({ picture: { src: "", name: "BLOOD" } }), null);
  assertEquals(triggerPicture({ picture: { name: "BLOOD" } }), null);
});
