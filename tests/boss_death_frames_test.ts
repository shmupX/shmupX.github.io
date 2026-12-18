// A boss record's own death pose.
//
// `anim.death` on a boss record is the pose it dies in: bossDie cycles its
// frames through the death shake, explosions and fade, from the stage being
// fought (a stage2 block's own `anim.death` once the boss has turned). A
// record without one dies in the pose it was hit in. rando's sixth boss, the
// infected smart plug, shorts out this way. The runtime (game.bundle.js, a
// vendored artifact patched by hand — README) does it in bossDeathFrames and
// playBossDeath.

import { assert, assertEquals } from "@std/assert";

const BUNDLE = "static/games/2028-ai/game.bundle.js";

const read = async (p: string) =>
  (await Deno.readTextFile(new URL(`../${p}`, import.meta.url)))
    .replaceAll("\r\n", "\n");

function functionSource(js: string, name: string): string {
  const start = js.indexOf(`\n  function ${name}(`);
  assert(start >= 0, `no ${name} in ${BUNDLE}`);
  const end = js.indexOf("\n  }\n", start);
  assert(end > start, `${name} does not close`);
  return js.slice(start, end + 4);
}

function varSource(js: string, name: string): string {
  const start = js.indexOf(`\n  var ${name} = `);
  assert(start >= 0, `no ${name} in ${BUNDLE}`);
  return js.slice(start, js.indexOf(";\n", start) + 2);
}

// deno-lint-ignore no-explicit-any
type Json = any;

async function deathFns(atlas: string[]) {
  const js = await read(BUNDLE);
  return new Function(
    "atlas",
    "var resolveFrame = function(scene, key, f) { return f; };\n" +
      varSource(js, "BOSS_DEATH_FRAME_MS") +
      varSource(js, "BOSS_DEATH_MS") +
      functionSource(js, "bulletFramesInAtlas") +
      functionSource(js, "bossDeathFrames") +
      functionSource(js, "playBossDeath") +
      "\nreturn { bossDeathFrames, playBossDeath, BOSS_DEATH_FRAME_MS };",
  )(atlas) as {
    bossDeathFrames: (scene: Json) => string[];
    playBossDeath: (scene: Json, boss: Json, frames: string[]) => void;
    BOSS_DEATH_FRAME_MS: number;
  };
}

function sceneWith(atlas: string[], record: Json, stage2: Json = null) {
  const calls: Array<[number, () => void]> = [];
  return {
    calls,
    bossRecord: record,
    bossStage2: stage2,
    bossStage2Done: !!stage2,
    textures: { get: () => ({ has: (f: string) => atlas.includes(f) }) },
    time: { delayedCall: (ms: number, fn: () => void) => calls.push([ms, fn]) },
  };
}

const ATLAS = ["plug_idle0.png", "plug_death0.png", "plug_death1.png", "plug_core0.png", "plug_coredeath0.png"];

Deno.test("a record's anim.death is the pose it dies in, from the stage being fought", async () => {
  const { bossDeathFrames } = await deathFns(ATLAS);
  const rec = { anim: { idle: ["plug_idle0.png"], death: ["plug_death0.png", "plug_death1.png", "missing.png"] } };
  assertEquals(bossDeathFrames(sceneWith(ATLAS, rec)), ["plug_death0.png", "plug_death1.png"]);
  const s2 = { anim: { idle: ["plug_core0.png"], death: ["plug_coredeath0.png"] } };
  assertEquals(bossDeathFrames(sceneWith(ATLAS, rec, s2)), ["plug_coredeath0.png"]);
});

Deno.test("a record with no anim.death, or none of its art, keeps the pose it was hit in", async () => {
  const { bossDeathFrames, playBossDeath } = await deathFns(ATLAS);
  assertEquals(bossDeathFrames(sceneWith(ATLAS, { anim: { idle: ["plug_idle0.png"] } })), []);
  assertEquals(bossDeathFrames(sceneWith(ATLAS, { anim: { death: ["gone.png"] } })), []);
  assertEquals(bossDeathFrames(sceneWith(ATLAS, { hp: 10 })), []);
  const scene = sceneWith(ATLAS, {});
  let set = 0;
  playBossDeath(scene, { active: true, setFrame: () => set++, getData: () => null }, []);
  assertEquals([set, scene.calls.length], [0, 0]);
});

Deno.test("the death frames cycle on the boss and its shadow until the boss is gone", async () => {
  const { playBossDeath, BOSS_DEATH_FRAME_MS } = await deathFns(ATLAS);
  const scene = sceneWith(ATLAS, {});
  const seen: string[] = [];
  const shadowSeen: string[] = [];
  const shadow = { active: true, setFrame: (f: string) => shadowSeen.push(f) };
  const boss = { active: true, setFrame: (f: string) => seen.push(f), getData: () => shadow };
  playBossDeath(scene, boss, ["a", "b", "c"]);
  assertEquals(seen, ["a"]);
  for (const [, fn] of scene.calls.slice(0, 4)) fn();
  assertEquals(seen, ["a", "b", "c", "a", "b"]);
  assertEquals(shadowSeen, seen);
  assertEquals(scene.calls[1][0], BOSS_DEATH_FRAME_MS * 2);
  boss.active = false;
  scene.calls[4][1]();
  assertEquals(seen.length, 5);
});
