// The title's two secret bosses, Burnout and Ugly Sister (README-Technical,
// "Secret bosses on the title"). scripts/eggs/build_egg_bosses.py cuts them
// from their art and writes their frames and records to
// static/games/2028-ai/assets; the runtime's title scene rolls, on each
// visit, whether one comes, when, which, how it shows itself and what sets it
// off, and a challenge opens a fight with it in place of stage 0's boss.
// game.bundle.js is a vendored artifact patched by hand, so these pin the
// data, the roll, Ugly Sister's own show, the fight's take-over and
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

// The stances each routine reads off a record (armBossStances): the
// Pyramid's for "boss0", Fang's for "boss4".
const ROUTINE_STANCES: { [pattern: string]: string[] } = {
  boss0: ["idle", "attack", "shoot", "warp"],
  boss4: ["idle", "wait", "charge", "shoot"],
};
// And the weapon slots each routine fires from.
const ROUTINE_WEAPONS: { [pattern: string]: string[] } = {
  boss0: ["bulletDataA", "bulletDataB"],
  boss4: ["bulletDataA", "bulletDataB", "bulletDataC"],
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

Deno.test("each secret boss's record names only frames the sheet has, for every stance and weapon its routine reads", async () => {
  const data = await eggData();
  assertEquals(Object.keys(data.bosses).sort(), ["burnout", "uglySister"]);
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
    // Every frame is the egg's own: a secret boss merged into any game's
    // atlas must not overwrite one of its frames.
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
  // What each shows on a title is its record's own `egg` block: stances it
  // has, and a colour for its name.
  for (const [id, rec] of Object.entries(data.bosses)) {
    const pose = rec.egg as { [k: string]: string };
    assert(pose, `${id} has no egg block`);
    for (const role of ["idle", "move", "ghost", "challenge"]) {
      assert(
        rec.anim[pose[role]],
        `${id}'s ${role} pose, ${pose[role]}, is not one of its stances`,
      );
    }
    assert(/^#[0-9a-f]{6}$/i.test(pose.color), `${id}'s colour`);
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
      src + "\nreturn eggPlan(EGG_IDS);",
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
  assert(rolled && ["burnout", "uglySister"].includes(rolled.boss));
  assert(rolled.delay >= 7000 && rolled.delay <= 40000, String(rolled.delay));
  // A rolled look gives way to Ugly Sister's own show where a title has one.
  assertEquals(rolled.lookAsked, false);
  // ?egg=0 is never; the Saturn field's title has no room for one.
  assertEquals(plan("?egg=0", 0.1), null);
  assertEquals(plan("?egg=uglySister", 0.1, true), null);
  // A forced visit ignores the chance and keeps what it names.
  assertEquals(
    plan("?egg=uglySister&eggLook=ghost&eggTrigger=tap&eggIn=5", 0.99),
    {
      boss: "uglySister",
      look: "ghost",
      lookAsked: true,
      trigger: "tap",
      delay: 5000,
    },
  );
  // ?egg=1 forces one of either, and unknown looks or triggers are rolled.
  const either = plan("?egg=1&eggLook=nope&eggTrigger=nope&eggIn=0", 0.99);
  assert(either && ["burnout", "uglySister"].includes(either.boss));
  assertEquals(either.look, "flyby");
  assertEquals(either.lookAsked, false);
  assertEquals(either.trigger, "still");
  assertEquals(either.delay, 0);
});

/** eggHerShow and eggShowVisit over a stub title and her stub sprite. */
async function showHarness() {
  const js = await read(BUNDLE);
  const src = ["eggAfter", "eggHerShow", "eggShowVisit"].map((n) =>
    functionSource(js, n)
  ).join("");
  return (trigger: string) => {
    const timers: { ms: number; fn: () => void; gone: boolean }[] = [];
    const challenged: unknown[] = [];
    const her = {
      active: true,
      visible: true,
      alpha: 1,
      tint: null as number | null,
      interactive: false,
      handlers: {} as { [ev: string]: (() => void) | undefined },
      setTint(t: number) {
        this.tint = t;
      },
      clearTint() {
        this.tint = null;
      },
      setInteractive() {
        this.interactive = true;
      },
      removeInteractive() {
        this.interactive = false;
      },
      on(ev: string, fn: () => void) {
        this.handlers[ev] = fn;
      },
      off(ev: string) {
        this.handlers[ev] = undefined;
      },
    };
    const time = {
      delayedCall: (ms: number, fn: () => void) => {
        const t = { ms, fn, gone: false, remove: () => (t.gone = true) };
        timers.push(t);
        return t;
      },
      addEvent: (cfg: { delay: number; callback: () => void }) => {
        const t = {
          ms: cfg.delay,
          fn: cfg.callback,
          gone: false,
          remove: () => (t.gone = true),
        };
        timers.push(t);
        return t;
      },
    };
    const scene = { time, __uglySisterTitle: { her } };
    const egg = {
      boss: "uglySister",
      trigger,
      state: "waiting",
      disturbed: false,
      timers: [] as unknown[],
      leaveNow: null as null | (() => void),
      her: null as unknown,
    };
    const api = new Function(
      "eggPublish",
      "eggChallenge",
      src + "\nreturn { eggHerShow, eggShowVisit };",
    )(() => {}, (_s: unknown, e: unknown) => challenged.push(e));
    // Fire the one-shot timers (her visit's end, a "none" challenge).
    const runTimers = () => {
      for (const t of [...timers]) if (!t.gone && t.ms > 180) t.fn();
    };
    return { api, scene, her, egg, timers, challenged, runTimers };
  };
}

Deno.test("on a title that plays Ugly Sister's descent, her visit is her own show", async () => {
  const make = await showHarness();
  // Her show is found only while her sprite is out and in sight.
  {
    const h = make("tap");
    assert(h.api.eggHerShow(h.scene) === h.her);
    h.her.alpha = 0;
    assertEquals(h.api.eggHerShow(h.scene), null);
    assertEquals(h.api.eggHerShow({}), null);
  }
  // Tap: her own sprite takes the tap while she flickers.
  {
    const h = make("tap");
    h.api.eggShowVisit(h.scene, h.egg, h.her);
    assertEquals(h.egg.state, "visible");
    assert(h.her.interactive, "a tap on her is hers");
    const blink = h.timers.find((t) => t.ms === 180)!;
    blink.fn();
    assert(h.her.tint !== null, "she flickers pink while the window is open");
    h.her.handlers.pointerup!();
    assertEquals(h.challenged, [h.egg]);
  }
  // Still: a player who touches nothing is challenged when her window ends;
  // one who presses anything lets her show go on, left as it was.
  {
    const h = make("still");
    h.api.eggShowVisit(h.scene, h.egg, h.her);
    h.runTimers();
    assertEquals(h.challenged, [h.egg]);
  }
  {
    const h = make("still");
    h.api.eggShowVisit(h.scene, h.egg, h.her);
    h.timers.find((t) => t.ms === 180)!.fn();
    h.egg.disturbed = true;
    h.egg.leaveNow!();
    assertEquals(h.egg.state, "gone");
    assertEquals(h.challenged, []);
    assertEquals(h.her.tint, null);
    assert(h.timers.find((t) => t.ms === 180)!.gone, "the flicker stops");
    assert(h.her.active, "her show is not ours to end");
  }
  // None: she challenges as soon as the window opens.
  {
    const h = make("none");
    h.api.eggShowVisit(h.scene, h.egg, h.her);
    h.timers.find((t) => t.ms === 700)!.fn();
    assertEquals(h.challenged, [h.egg]);
  }
  // eggAppear takes her show for her, unless a look was named outright.
  const appear = functionSource(await read(BUNDLE), "eggAppear");
  assert(
    appear.includes(
      'var her = egg.boss === "uglySister" && !egg.lookAsked ? eggHerShow(scene) : null;',
    ),
  );
});

Deno.test("a tap that came down on the boss is a tap on it, though the title's START took it", async () => {
  const js = await read(BUNDLE);
  const src = functionSource(js, "eggTappedOn") +
    functionSource(js, "eggClaim");
  const make = (
    trigger: string,
    down: { x: number; y: number; at: number },
  ) => {
    const challenged: unknown[] = [];
    const sprite = {
      active: true,
      getBounds: () => ({
        contains: (x: number, y: number) =>
          x >= 50 && x <= 150 && y >= 100 && y <= 300,
      }),
    };
    const egg = {
      trigger,
      state: "visible",
      sprite,
      lastDown: down,
      leaveNow: null,
    };
    const claim = new Function(
      "eggChallenge",
      "Date",
      src + "\nreturn eggClaim;",
    )((_s: unknown, e: unknown) => challenged.push(e), { now: () => 10_000 });
    return { claim: () => claim({ _egg: egg }), challenged, egg };
  };
  // On it, just now: the boss takes START.
  let h = make("tap", { x: 100, y: 290, at: 9_900 });
  assertEquals(h.claim(), true);
  assertEquals(h.challenged, [h.egg]);
  // Off it, or long ago, or under another trigger: START is the game's.
  for (
    const [trigger, down] of [
      ["tap", { x: 20, y: 290, at: 9_900 }],
      ["tap", { x: 100, y: 290, at: 1_000 }],
      ["none", { x: 100, y: 290, at: 9_900 }],
    ] as const
  ) {
    h = make(trigger, down);
    assertEquals(h.claim(), false, `${trigger} ${JSON.stringify(down)}`);
    assertEquals(h.challenged, []);
  }
});

/** eggTakeOver, eggRestore and eggRunCleared over a stub run. */
async function fightHarness() {
  const js = await read(BUNDLE);
  const src = varSource(js, "EGG_IDS") + varSource(js, "EGG_TEXTURE") +
    ["eggOwnBosses", "eggMerge", "eggTakeOver", "eggRestore", "eggRunCleared"]
      .map((n) => functionSource(js, n)).join("");
  const data = await eggData();
  return (secretBosses?: { [id: string]: unknown }) => {
    const started: string[] = [];
    const merged: unknown[] = [];
    const store = new Map<string, string>();
    const gameState: { [k: string]: unknown } = {};
    const recipe: {
      bossData: { [slot: string]: { name: string } };
      stage0: unknown;
      secretBosses?: { [id: string]: unknown };
    } = {
      bossData: {
        boss0: { name: "pyramid" },
        boss1: { name: "barlog" },
        bossExtra: { name: "goki" },
      },
      stage0: {},
    };
    if (secretBosses) recipe.secretBosses = secretBosses;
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

Deno.test("a challenge opens stage 0 on the boss rush with the secret boss as its boss, in a copy of the recipe", async () => {
  const h = (await fightHarness())();
  h.gameState._eggPending = "burnout";
  assert(h.api.eggTakeOver(h.scene));
  assertEquals(h.merged.length, 1, "its frames go into game_asset first");
  const fight = h.gameState._phaserRecipe as typeof h.recipe;
  assert(fight !== h.recipe, "a copy, not the game's recipe");
  assertEquals((fight.bossData.boss0 as { name: string }).name, "Burnout");
  assertEquals(fight.bossData.boss1.name, "barlog");
  assertEquals(
    h.recipe.bossData.boss0.name,
    "pyramid",
    "the game's own recipe is untouched",
  );
  assertEquals(h.gameState.eggRun, "burnout");
  assertEquals(h.gameState.stageId, 0);
  assertEquals(h.gameState.shortFlg, true);
  assertEquals(h.gameState._eggPending, null);
  assertEquals(h.started, ["PhaserGameScene"]);
  // Nothing pending, nothing taken: the title's START goes on as ever.
  assertEquals(h.api.eggTakeOver(h.scene), false);
});

Deno.test("a game whose level names its own secret bosses fights those, from its own atlas", async () => {
  const own = {
    burnout: {
      name: "Burnout",
      attackPattern: "boss0",
      anim: { idle: ["egg_burnout_idle0"] },
    },
  };
  const h = (await fightHarness())(own);
  h.gameState._eggPending = "burnout";
  assert(h.api.eggTakeOver(h.scene));
  assertEquals(h.merged, [], "its art is the level's: nothing is merged");
  const fight = h.gameState._phaserRecipe as typeof h.recipe;
  assertEquals(fight.bossData.boss0, own.burnout);
  assert(fight.bossData.boss0 !== own.burnout, "a copy of the level's record");
  assertEquals(h.started, ["PhaserGameScene"]);
  // An id the level does not name is the runtime pair's, merged as ever.
  const h2 = (await fightHarness())(own);
  h2.gameState._eggPending = "uglySister";
  assert(h2.api.eggTakeOver(h2.scene));
  assertEquals(h2.merged.length, 1);
  assertEquals(
    (h2.gameState._phaserRecipe as typeof h.recipe).bossData.boss0.name,
    "Ugly Sister",
  );
});

Deno.test("a level's secret bosses reach the recipe through both copies of the loader", async () => {
  const lines = [
    'if (levelData.secretBosses && typeof levelData.secretBosses === "object") {',
    "recipe.secretBosses = levelData.secretBosses;",
  ];
  for (
    const path of ["static/phaser-plugins/level-loader.js", BUNDLE]
  ) {
    const js = await read(path);
    for (const l of lines) assert(js.includes(l), `${path}: ${l}`);
  }
  // The title takes them up only when one has an idle stance to show.
  const js = await read(BUNDLE);
  const own = (secretBosses: unknown) =>
    new Function(
      "gameState",
      functionSource(js, "eggOwnBosses") + "\nreturn eggOwnBosses();",
    )({ _phaserRecipe: { secretBosses } });
  assertEquals(own(undefined), null);
  assertEquals(own({ x: { anim: {} } }), null);
  assertEquals(
    Object.keys(own({ x: { anim: {} }, y: { anim: { idle: ["a"] } } })),
    ["y"],
  );
});

Deno.test("beating it goes back to the title with the game's own recipe, marked beaten", async () => {
  const h = (await fightHarness())();
  h.gameState._eggPending = "uglySister";
  h.api.eggTakeOver(h.scene);
  h.started.length = 0;
  assert(h.api.eggRunCleared(h.scene));
  assertEquals(h.started, ["PhaserTitleScene"]);
  assert(h.gameState._phaserRecipe === h.recipe);
  assertEquals(h.gameState.eggRun, null);
  assertEquals(JSON.parse(h.store.get("cmg-egg-bosses-beaten")!), [
    "uglySister",
  ]);
  // An ordinary stage clear is not a secret one.
  assertEquals(h.api.eggRunCleared(h.scene), false);
});

Deno.test("the title hands the recipe back however the fight ended", async () => {
  const h = (await fightHarness())();
  h.gameState._eggPending = "uglySister";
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
    title.indexOf("    titleStart(skipSeen) {"),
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
  // Stage 0's clear is no first course in a secret fight: Mona Lisa's bridge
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
