// The cloud game kyle: Daniel's emoji messages and the handheld letter
// sequence, built by scripts/kyle/build-level.ts. Emoji are Twemoji rasters,
// bosses are spriteX atlas frames, and the committed
// static/games/kyle/game.json is what the converter writes.

import { assert, assertEquals } from "@std/assert";
import { validateGameJson } from "@shmupx/shmup-engine/game-schema";
import {
  buildLevel,
  LEVEL1_WAVES,
  LEVEL2_WAVES,
} from "../scripts/kyle/build-level.ts";
import { ADVANCE, GOLD_2028, NINTENDO } from "../scripts/kyle/level3.ts";
import { createLevelLoaderPlugin } from "../static/phaser-plugins/level-loader.js";
import { PROJECT_LINKS } from "../lib/project-links.ts";

const build = await buildLevel();
const rec = build.record;

Deno.test("kyle: both stages carry the emoji waves and the year wall", () => {
  assertEquals(LEVEL1_WAVES.length, 18);
  assertEquals(LEVEL2_WAVES.length, 19);
  assertEquals(
    rec.stages.stage0.enemylist.length,
    build.stage0.enemylist.length,
  );
  assertEquals(
    rec.stages.stage1.enemylist.length,
    build.stage1.enemylist.length,
  );
  const enemies = Object.values(rec.enemyData) as { name: string }[];
  const names = new Set(enemies.map((e) => e.name));
  for (const wave of [...LEVEL1_WAVES, ...LEVEL2_WAVES]) {
    for (const emoji of wave.emojis) {
      assert(names.has(emoji), `${emoji} never spawns`);
    }
  }
  assert(names.has("year2027"));
  assert(names.has("year2028"));
  const years = enemies.filter((e) =>
    e.name === "year2027" || e.name === "year2028"
  );
  assertEquals(years.length, 2);
  let wall = 0;
  let hidden = 0;
  for (const row of rec.stages.stage1.enemylist) {
    for (const cell of row) {
      if (cell === "00") continue;
      const letters = cell.slice(0, -1);
      const enemy = rec.enemyData[`enemy${letters}`];
      if (enemy?.name === "year2027") wall++;
      if (enemy?.name === "year2028") hidden++;
    }
  }
  assertEquals(wall, 99);
  assertEquals(hidden, 1);
});

Deno.test("kyle: level 3 spells the handheld sequence in gold and silver", () => {
  assertEquals(GOLD_2028, "#ffd24a");
  assertEquals(rec.meta.gold, "#ffd24a");
  assert(rec.stages.stage2);
  assertEquals(
    rec.stages.stage2.enemylist.length,
    build.stage2.enemylist.length,
  );
  const countTex = (frame: string) => {
    let n = 0;
    for (const row of rec.stages.stage2.enemylist) {
      for (const cell of row) {
        if (cell === "00") continue;
        const enemy = rec.enemyData[`enemy${cell.slice(0, -1)}`];
        if (enemy?.texture?.[0] === frame) n++;
      }
    }
    return n;
  };
  for (const ch of new Set(ADVANCE)) {
    const runs = ADVANCE.filter((c) => c === ch).length;
    assertEquals(countTex(`kyle_l3_g_${ch}`), 7 * runs, ch);
  }
  assertEquals(countTex("kyle_l3_g_S"), 19);
  assertEquals(countTex("kyle_l3_g_P"), 16);
  for (const ch of NINTENDO) {
    const want = ch === "n" ? 20 : 10;
    assertEquals(countTex(`kyle_l3_d_${ch}`), want, ch);
  }
  assertEquals(countTex("kyle_l3_d_D"), 10);
  assertEquals(countTex("kyle_l3_d_S"), 10);
  const banners = Object.values(rec.enemyData) as {
    name: string;
    texture: string[];
  }[];
  assert(banners.some((e) => e.name === "banner"));
  assert(rec.stageBackgrounds.stage2);
  assert(rec.stageBackgrounds.stage3);
  assert(rec.stageBackgrounds.stage4);
});

Deno.test("kyle: Somnus, Rimefire and the level 3 boss close the stages", () => {
  assertEquals(rec.bossData.boss0.name, "Somnus");
  assertEquals(rec.bossData.boss1.name, "Rimefire");
  assertEquals(rec.bossData.boss2.name, "Auric SP");
  assertEquals(rec.bossData.boss2.stage2.hpBelow, 0.66);
  assertEquals(rec.bossData.boss2.stage3.hpBelow, 0.33);
  assertEquals(rec.bossData.boss2.stageBgEnd, "stage_end2");
  assertEquals(rec.bossData.boss2.stage2.stageBgEnd, "stage_end3");
  assertEquals(rec.bossData.boss2.stage3.stageBgEnd, "stage_end4");
  assert(rec.bossData.boss2.anim.entrance.length > 1);
  assert(rec.bossData.boss2.stage3.anim.death.length > 1);
  assert(
    rec.bossData.boss2.projectileDataA.texture.includes("kyle_l3_g_A"),
  );
  assertEquals(rec.bossData.boss0.attackPattern, "boss3");
  assertEquals(rec.bossData.boss0.stage2.attackPattern, "boss0");
  assertEquals(rec.bossData.boss1.attackPattern, "boss4");
  assertEquals(rec.bossData.boss1.stage2.attackPattern, "boss2");
  assert(rec.bossData.boss0.anim.death.length > 1);
  assert(rec.bossData.boss1.anim.death.length > 1);
  assert(rec.bossData.boss0.projectileDataA.texture.includes("kyle_zzz"));
  assert(rec.bossData.boss1.projectileDataA.texture.includes("kyle_fire"));
  assert(
    rec.bossData.boss1.stage2.projectileDataA.texture.includes("kyle_ice"),
  );
  for (
    const frame of [
      ...rec.bossData.boss0.anim.idle,
      ...rec.bossData.boss1.anim.idle,
      "kyle_moon",
    ]
  ) {
    assert(rec.atlasFrames[frame], `${frame} not packed`);
  }
});

Deno.test("kyle: the committed game.json is the converter's", async () => {
  const committed = JSON.parse(
    await Deno.readTextFile(
      new URL("../static/games/kyle/game.json", import.meta.url),
    ),
  );
  delete committed.savedAt;
  assertEquals(committed, JSON.parse(JSON.stringify(rec)));
  const schema = validateGameJson({
    ...rec.stages,
    enemyData: rec.enemyData,
    bossData: rec.bossData,
    playerData: rec.playerData,
    meta: rec.meta,
  });
  assert(schema.ok, schema.errors.join("; "));
});

Deno.test("kyle: a missing cloud record falls back to the committed game", async () => {
  const firebase = {
    apps: [{}],
    database: () => ({
      ref: () => ({
        once: () => Promise.resolve({ val: () => null }),
      }),
    }),
  };
  const Plugin = createLevelLoaderPlugin({
    Plugins: { ScenePlugin: class {} },
  });
  const plugin = new Plugin({}, null, "levelLoader");
  const original = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request) => {
    assertEquals(String(input), "/games/kyle/game.json");
    return Promise.resolve(
      new Response(JSON.stringify({ name: "kyle", enemylist: [["00"]] })),
    );
  }) as typeof fetch;
  try {
    const data = await plugin.fetchLevel("kyle", {
      firebase,
      offlineLevel: null,
    });
    assertEquals(data.name, "kyle");
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("kyle is listed, and BFG and Turbo default on for it", async () => {
  const kyle = PROJECT_LINKS.find((l) =>
    l.name === "kyle" && l.to === "/games/2028-ai?level=kyle"
  );
  assert(kyle);
  assert(
    kyle.formats?.some((f) => f.url === "https://easierbycode.com/kyle.apk"),
  );
  assert(
    kyle.formats?.some((f) =>
      f.url ===
        "https://github.com/shmupX/shmupX.github.io/releases/download/kyle-builds/kyle-web.zip"
    ),
  );
  const main = await Deno.readTextFile(
    new URL("../main.ts", import.meta.url),
  );
  assert(main.includes('listed.includes("kyle")'));
  const bundle = await Deno.readTextFile(
    new URL("../static/games/2028-ai/game.bundle.js", import.meta.url),
  );
  assert(bundle.includes("function kyleCheatsDefault()"));
  assert(bundle.includes("function bossStage3Record("));
  assert(bundle.includes("function applyBossStageBg("));
  assert(
    bundle.includes(
      'cmgSetTurbo(readBooleanSearchParam("turbo", kyleCheatsDefault()));',
    ),
  );
});
