// MV Creator EXPORT: the .mv.json has to open again as the same project,
// including a demo stage such as PYRAMID SWARM and the length that was playing.
import { assertEquals } from "@std/assert";
import { fromJSON, normalize, toProduction } from "../svelte-src/mv/project.js";

Deno.test("an exported pyramid swarm project opens again with its stage and length", () => {
  const p = normalize({
    id: "demo-pyramid-swarm",
    title: "PYRAMID SWARM · 6 (DEMO)",
    duration: 255.36,
    aspect: "9:16",
    audio: {
      name: "6.mp3",
      duration: 255.36,
      url: "https://easierbycode.com/6.mp3",
    },
    swarm: { on: true, title: "PYRAMID SWARM", artist: "TRACK 6" },
  });
  const prod = toProduction(p);
  const exported = { ...prod, audio: p.audio?.name ?? null, mv: p };

  const opened = fromJSON(exported);
  assertEquals(opened.title, "PYRAMID SWARM · 6 (DEMO)");
  assertEquals(opened.swarm, {
    on: true,
    title: "PYRAMID SWARM",
    artist: "TRACK 6",
  });
  assertEquals(opened.duration, 255.36);
  assertEquals(opened.audio, {
    name: "6.mp3",
    duration: 255.36,
    url: "https://easierbycode.com/6.mp3",
  });
  assertEquals(opened.aspect, "9:16");
});
