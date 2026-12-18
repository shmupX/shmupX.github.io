// A stage a game keeps out of its runs until the URL asks for it.
//
// `hiddenStages` on a level record names stages ("stageN") and the URL
// parameter that brings each out. rando's is { stage4: "emma" }: SquirrelNuts
// plays only with ?emma=1, and a plain run goes from stage 3 straight to the
// smart plug's stage 5. The runtime (game.bundle.js, a vendored artifact
// patched by hand — README) does it in playableStageId, called where a stage
// starts (GameScene.create) and where its story would (PhaserAdvScene).

import { assert, assertEquals } from "@std/assert";

const BUNDLE = "static/games/2028-ai/game.bundle.js";
const LOADER = "static/phaser-plugins/level-loader.js";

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

// deno-lint-ignore no-explicit-any
type Json = any;

async function hiddenFns(search: string) {
  const js = await read(BUNDLE);
  return new Function(
    "search",
    "var globalThis = { location: { search: search } };\n" +
      "var MAX_STAGE_ID = 9;\n" +
      "function secretSpan() { return null; }\n" +
      functionSource(js, "recipeStageIds") +
      functionSource(js, "lastStageId") +
      functionSource(js, "hiddenStageParam") +
      functionSource(js, "hiddenStageOpen") +
      functionSource(js, "stageIsHidden") +
      functionSource(js, "playableStageId") +
      "\nreturn { playableStageId, stageIsHidden };",
  )(search) as {
    playableStageId: (recipe: Json, id: number) => number;
    stageIsHidden: (recipe: Json, id: number) => boolean;
  };
}

const rando = {
  stage0: {}, stage1: {}, stage2: {}, stage3: {}, stage4: {}, stage5: {},
  hiddenStages: { stage4: "emma" },
};

Deno.test("a hidden stage is stepped over without its parameter", async () => {
  const { playableStageId, stageIsHidden } = await hiddenFns("?level=rando");
  assert(stageIsHidden(rando, 4));
  assertEquals(playableStageId(rando, 4), 5);
  assertEquals(playableStageId(rando, 3), 3);
  assertEquals(playableStageId(rando, 5), 5);
});

Deno.test("its parameter brings it out", async () => {
  const { playableStageId, stageIsHidden } = await hiddenFns("?level=rando&emma=1");
  assert(!stageIsHidden(rando, 4));
  assertEquals(playableStageId(rando, 4), 4);
});

Deno.test("the last stage is never stepped over, nor a game without the field", async () => {
  const { playableStageId } = await hiddenFns("");
  const lastHidden = { stage0: {}, stage1: {}, hiddenStages: { stage1: "x" } };
  assertEquals(playableStageId(lastHidden, 1), 1);
  assertEquals(playableStageId({ stage0: {}, stage1: {} }, 1), 1);
  assertEquals(playableStageId(null, 3), 3);
  // A name that is not a plain parameter name hides nothing.
  assertEquals(playableStageId({ ...rando, hiddenStages: { stage4: "a b" } }, 4), 4);
});

Deno.test("both loaders carry hiddenStages onto the recipe; every stage start asks", async () => {
  for (const p of [BUNDLE, LOADER]) {
    assert((await read(p)).includes("recipe.hiddenStages = levelData.hiddenStages"), p);
  }
  const js = await read(BUNDLE);
  assert(js.includes("gameState.stageId = playableStageId(recipeData(), gameState.stageId || 0);"));
  assert(js.includes("gameState.stageId = playableStageId(recipe, gameState.stageId);"));
});
