// The title's two secret bosses, Mainframe and Firewall (README-Technical,
// "Secret bosses on the title"). scripts/eggs/draw_egg_bosses.py draws them
// and writes their frames and records to static/games/2028-ai/assets; the
// runtime's title scene rolls, on each visit, whether one comes, when, which,
// how he shows himself and what sets him off, and a challenge opens a fight
// with him in place of stage 0's boss. game.bundle.js is a vendored artifact
// patched by hand, so these pin the data, the roll, the fight's take-over and
// hand-back, and the hooks that wire it into the title, the run and the
// boards.

import { assert, assertEquals } from "@std/assert";

const BUNDLE = "static/games/2028-ai/game.bundle.js";
const ASSETS = "static/games/2028-ai/assets/";

const read = async (p: string) =>
  (await Deno.readTextFile(new URL(`../${p}`, import.meta.url)))
    .replaceAll("\r\n", "\n");

/** One top-level function of the bundle's IIFE, by name, as source text. */
function functionSource(js: string, name: string): string {
  const start = js.indexOf(`\n  function ${name}(`);
  assert(start >= 0, `no ${name} in ${BUNDLE}`);
  const end = js.indexOf("\n  }\n", start);
  assert(end > start, `${name} does not close`);
  return js.slice(start, end + 4);
}

/** A top-level `var NAME = …;` of the bundle, as source text. */
function varSource(js: string, name: string): string {
  const m = js.match(new RegExp(`\\n  var ${name} = [^\\n]*;\\n`));
  assert(m, `no var ${name} in ${BUNDLE}`);
  return m[0];
}

type Rect = { x: number; y: number; w: number; h: number };
type Record = {
  name: string;
  attackPattern: string;
  anim: { [stance: string]: string[] };
  dangerBalloon?: { frames: string[] };
  [k: string]: unknown;
};
type EggData = {
  frames: { [name: string]: { frame: Rect } };
  meta: { image: string; size: { w: number; h: number } };
  bosses: { [id: string]: Record };
};

async function eggData(): Promise<EggData> {
  return JSON.parse(await read(ASSETS + "egg_bosses.json"));
}

/** A PNG's width and height, from its IHDR chunk. */
async function pngSize(p: string): Promise<{ w: number; h: number }> {
  const b = await Deno.readFile(new URL(`../${p}`, import.meta.url));
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: v.getUint32(16), h: v.getUint32(20) };
}

// The stances each routine reads off a record (armBossStances): Fang's for
// "boss4", Akuma's for "bossExtra".
const ROUTINE_STANCES: { [pattern: string]: string[] } = {
  boss4: ["idle", "wait", "charge", "shoot"],
  bossExtra: [
    "idle",
    "shootA",
    "shootB",
    "syngoku",
    "syngokuFinish",
    "syngokuFinishTen",
  ],
};
// And the weapon slots each routine fires from.
const ROUTINE_WEAPONS: { [pattern: string]: string[] } = {
  boss4: ["bulletDataA", "bulletDataB", "bulletDataC"],
  bossExtra: ["bulletDataA", "bulletDataB"],
};

Deno.test("the egg sheet is the image its frame map describes", async () => {
  const data = await eggData();
  const size = await pngSize(ASSETS + data.meta.image);
  assertEquals(size, data.meta.size);
  for (const [name, { frame }] of Object.entries(data.frames)) {
    assert(frame.x >= 0 && frame.y >= 0, name);
    assert(
      frame.x + frame.w <= size.w && frame.y + frame.h <= size.h,
      `${name} runs off the sheet`,
    );
  }
});

Deno.test("each secret boss's record names only frames the sheet has, for every stance and weapon his routine reads", async () => {
  const data = await eggData();
  assertEquals(Object.keys(data.bosses).sort(), ["firewall", "mainframe"]);
  for (const [id, rec] of Object.entries(data.bosses)) {
    const stances = ROUTINE_STANCES[rec.attackPattern];
    assert(stances, `${id}: no routine for ${rec.attackPattern}`);
    for (const stance of stances) {
      const list = rec.anim[stance];
      assert(
        Array.isArray(list) && list.length,
        `${id} has no ${stance} stance`,
      );
      for (const f of list) {
        assert(data.frames[f], `${id}.${stance}: no frame ${f}`);
      }
    }
    for (const slot of ROUTINE_WEAPONS[rec.attackPattern]) {
      const weapon = rec[slot] as { texture?: string[] } | undefined;
      assert(
        weapon && weapon.texture && weapon.texture.length,
        `${id} has no ${slot}`,
      );
      for (const f of weapon.texture!) {
        assert(data.frames[f], `${id}.${slot}: no frame ${f}`);
      }
    }
    for (const f of rec.dangerBalloon?.frames ?? []) {
      assert(data.frames[f], `${id}'s balloon: no frame ${f}`);
    }
    // Never mistaken for the hidden Akuma (isGokiRecord goes by the name).
    assert(rec.name.toLowerCase() !== "goki", id);
    // Every frame is his own: a secret boss merged into any game's atlas
    // must not overwrite one of its frames.
    for (const f of Object.keys(data.frames)) assert(f.startsWith("egg_"), f);
  }
});

Deno.test("the bundle loads the egg sheet and records from where the generator writes them", async () => {
  const js = await read(BUNDLE);
  const data = await eggData();
  assert(js.includes(`var EGG_IMAGE_URL = "assets/${data.meta.image}";`));
  assert(js.includes(`var EGG_DATA_URL = "assets/egg_bosses.json";`));
  const ids = new Function(varSource(js, "EGG_IDS") + "return EGG_IDS;")();
  assertEquals([...ids].sort(), Object.keys(data.bosses).sort());
  // EGG_POSES spans lines; read it whole.
  const at = js.indexOf("\n  var EGG_POSES = {");
  assert(at >= 0, "no EGG_POSES");
  const posesSrc = js.slice(at, js.indexOf("\n  };\n", at) + 5);
  const table = new Function(posesSrc + "return EGG_POSES;")();
  for (
    const [id, pose] of Object.entries(table) as [
      string,
      { [k: string]: string },
    ][]
  ) {
    const rec = data.bosses[id];
    for (const role of ["idle", "move", "ghost", "challenge"]) {
      assert(
        rec.anim[pose[role]],
        `${id}'s ${role} pose, ${pose[role]}, is not one of his stances`,
      );
    }
  }
});

/** eggPlan over a stub window and a fixed Math.random. */
async function planner() {
  const js = await read(BUNDLE);
  const src =
    ["EGG_CHANCE", "EGG_DELAY_MS", "EGG_IDS", "EGG_LOOKS", "EGG_TRIGGERS"].map((
      n,
    ) => varSource(js, n)).join("") +
    functionSource(js, "eggParam") + functionSource(js, "eggPick") +
    functionSource(js, "eggPlan");
  return (search: string, random = 0.5, dezaField = false) => {
    const math = Object.create(Math);
    math.random = () => random;
    return new Function(
      "window",
      "Math",
      "DEZA_FIELD",
      src + "\nreturn eggPlan();",
    )(
      { location: { search } },
      math,
      dezaField,
    );
  };
}

Deno.test("a title visit rolls whether a secret boss comes, and a forced one always comes as asked", async () => {
  const plan = await planner();
  // Above EGG_CHANCE (0.6) nobody comes; below it someone does.
  assertEquals(plan("", 0.9), null);
  const rolled = plan("", 0.1);
  assert(rolled && ["mainframe", "firewall"].includes(rolled.boss));
  assert(rolled.delay >= 7000 && rolled.delay <= 40000, String(rolled.delay));
  // ?egg=0 is never; the Saturn field's title has no room for him.
  assertEquals(plan("?egg=0", 0.1), null);
  assertEquals(plan("?egg=firewall", 0.1, true), null);
  // A forced visit ignores the chance and keeps what it names.
  assertEquals(
    plan("?egg=firewall&eggLook=ghost&eggTrigger=tap&eggIn=5", 0.99),
    {
      boss: "firewall",
      look: "ghost",
      trigger: "tap",
      delay: 5000,
    },
  );
  // ?egg=1 forces one of either, and unknown looks or triggers are rolled.
  const either = plan("?egg=1&eggLook=nope&eggTrigger=nope&eggIn=0", 0.99);
  assert(either && ["mainframe", "firewall"].includes(either.boss));
  assertEquals(either.look, "flyby");
  assertEquals(either.trigger, "still");
  assertEquals(either.delay, 0);
});

/** eggTakeOver, eggRestore and eggRunCleared over a stub run. */
async function fightHarness() {
  const js = await read(BUNDLE);
  const src = varSource(js, "EGG_IDS") + varSource(js, "EGG_TEXTURE") +
    ["eggMerge", "eggTakeOver", "eggRestore", "eggRunCleared"].map((n) =>
      functionSource(js, n)
    ).join("");
  const data = await eggData();
  return () => {
    const started: string[] = [];
    const merged: unknown[] = [];
    const store = new Map<string, string>();
    const gameState: { [k: string]: unknown } = {};
    const recipe = {
      bossData: {
        boss0: { name: "pyramid" },
        boss1: { name: "barlog" },
        bossExtra: { name: "goki" },
      },
      stage0: {},
    };
    gameState._phaserRecipe = recipe;
    let hasFrame = false;
    const textures = {
      get: () => ({ has: () => hasFrame }),
      exists: () => true,
    };
    const game = {
      scene: { stop: () => {}, start: (k: string) => started.push(k) },
    };
    const scene = { game, textures, stopAllSounds: () => {} };
    const api = new Function(
      "gameState",
      "eggData",
      "mergeAtlasIntoGameAsset",
      "setTimeout",
      "localStorage",
      src + "\nreturn { eggTakeOver, eggRestore, eggRunCleared };",
    )(
      gameState,
      data,
      (_s: unknown, _img: unknown, frames: unknown) => {
        merged.push(frames);
        hasFrame = true;
        return true;
      },
      (fn: () => void) => fn(),
      {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    );
    // The sheet is drawn from EGG_TEXTURE's source image.
    (textures as { get: unknown }).get = (key: string) =>
      key === "game_asset"
        ? { has: () => hasFrame }
        : { getSourceImage: () => "sheet" };
    return { api, gameState, recipe, started, merged, store, scene, data };
  };
}

Deno.test("a challenge opens stage 0 on the boss rush with him as its boss, in a copy of the recipe", async () => {
  const h = (await fightHarness())();
  h.gameState._eggPending = "mainframe";
  assert(h.api.eggTakeOver(h.scene));
  assertEquals(h.merged.length, 1, "his frames go into game_asset first");
  const fight = h.gameState._phaserRecipe as typeof h.recipe;
  assert(fight !== h.recipe, "a copy, not the game's recipe");
  assertEquals((fight.bossData.boss0 as { name: string }).name, "Mainframe");
  assertEquals(fight.bossData.boss1.name, "barlog");
  assertEquals(
    h.recipe.bossData.boss0.name,
    "pyramid",
    "the game's own recipe is untouched",
  );
  assertEquals(h.gameState.eggRun, "mainframe");
  assertEquals(h.gameState.stageId, 0);
  assertEquals(h.gameState.shortFlg, true);
  assertEquals(h.gameState._eggPending, null);
  assertEquals(h.started, ["PhaserGameScene"]);
  // Nothing pending, nothing taken: the title's START goes on as ever.
  assertEquals(h.api.eggTakeOver(h.scene), false);
});

Deno.test("beating him goes back to the title with the game's own recipe, marked beaten", async () => {
  const h = (await fightHarness())();
  h.gameState._eggPending = "firewall";
  h.api.eggTakeOver(h.scene);
  h.started.length = 0;
  assert(h.api.eggRunCleared(h.scene));
  assertEquals(h.started, ["PhaserTitleScene"]);
  assert(h.gameState._phaserRecipe === h.recipe);
  assertEquals(h.gameState.eggRun, null);
  assertEquals(JSON.parse(h.store.get("cmg-egg-bosses-beaten")!), ["firewall"]);
  // An ordinary stage clear is not his.
  assertEquals(h.api.eggRunCleared(h.scene), false);
});

Deno.test("the title hands the recipe back however the fight ended", async () => {
  const h = (await fightHarness())();
  h.gameState._eggPending = "firewall";
  h.api.eggTakeOver(h.scene);
  // A game over, the continue screen, GO TO TITLE: the title's create().
  h.api.eggRestore();
  assert(h.gameState._phaserRecipe === h.recipe);
  assertEquals(h.gameState.eggRun, null);
  assertEquals(h.gameState._eggSavedRecipe, null);
});

Deno.test("the egg is wired into the title, the run and the boards", async () => {
  const js = await read(BUNDLE);
  const title = js.slice(
    js.indexOf("  var PhaserTitleScene = class"),
    js.indexOf("// ../2019-es7/src/phaser/AdvScene.js"),
  );
  const create = title.slice(
    title.indexOf("    create() {"),
    title.indexOf("    startIntroAnimation() {"),
  );
  // Restored before create() reads the recipe for its own art.
  assert(
    create.indexOf("eggRestore();") <
      create.indexOf("var recipe = gameState._phaserRecipe;"),
  );
  assert(create.includes("eggArm(this);"));
  const start = title.slice(
    title.indexOf("    titleStart() {"),
    title.indexOf("    launchLevelEditor() {"),
  );
  assert(
    start.indexOf("if (eggClaim(this)) return;") <
      start.indexOf("this.transitioning = true;"),
  );
  const adv = title.slice(title.indexOf("    goToAdvScene() {"));
  assert(
    adv.indexOf("cmgApplyCheatStart(recipe);") <
      adv.indexOf("if (eggTakeOver(this)) return;"),
  );
  const clear = js.slice(
    js.indexOf("    stageClear() {"),
    js.indexOf("    timeoverComplete() {"),
  );
  assert(
    clear.indexOf("if (eggRunCleared(self)) return;") <
      clear.indexOf("gameState.stageId++;"),
  );
  // Stage 0's clear is no first course when it is his: Mona Lisa's bridge
  // (static/phaser-plugins/mona-lisa-boss.js) holds the run only for a real
  // one.
  const mona = await read("static/phaser-plugins/mona-lisa-boss.js");
  assert(mona.includes("if (secretFight()) return;"));
  assert(mona.includes("state && state.eggRun"));
  // No board for a secret fight.
  assert(
    functionSource(js, "scoreCountsAsRecord").includes(
      "if (state.eggRun) return false;",
    ),
  );
  assert(
    functionSource(js, "submitHighScore").includes("if (gameState.eggRun) {"),
  );
});
