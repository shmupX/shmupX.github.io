// ONE-CLICK PLAY and the quieter cannon (the 2028 GDD's RC0 list).
// game.bundle.js is a vendored artifact patched by hand, so these pin the
// story-seen record, the title's PLAY button, the story scene's step-over
// and the stock ship's shot volume.

import { assert, assertEquals } from "@std/assert";

const BUNDLE = "static/games/2028-ai/game.bundle.js";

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

/** The story-seen helpers, run against a fake localStorage and gameState. */
async function seenHarness(gameId: string | null) {
  const js = await read(BUNDLE);
  const src = [
    'var STORY_SEEN_KEY = "cmg-story-seen";',
    functionSource(js, "storySeenList"),
    functionSource(js, "storySeen"),
    functionSource(js, "markStorySeen"),
    functionSource(js, "advStoryKey"),
    "return { storySeen, markStorySeen, advStoryKey };",
  ].join("\n");
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => store.has(k) ? store.get(k)! : null,
    setItem: (k: string, v: string) => store.set(k, String(v)),
  };
  const gameState = { gameId };
  const api = new Function("localStorage", "gameState", src)(
    localStorage,
    gameState,
  );
  return { api, store, gameState };
}

Deno.test("a story read to its end is noted per game, once", async () => {
  const h = await seenHarness("foo-a9f37ed7");
  assertEquals(h.api.storySeen("stage0"), false);
  h.api.markStorySeen("stage0");
  h.api.markStorySeen("stage0");
  assertEquals(h.api.storySeen("stage0"), true);
  assertEquals(h.api.storySeen("stage1"), false);
  assertEquals(
    JSON.parse(h.store.get("cmg-story-seen")!),
    { "foo-a9f37ed7": ["stage0"] },
  );
  // Another game has read nothing.
  h.gameState.gameId = "rando";
  assertEquals(h.api.storySeen("stage0"), false);
});

Deno.test("a broken record reads as nothing read", async () => {
  const h = await seenHarness(null);
  h.store.set("cmg-story-seen", "not json");
  assertEquals(h.api.storySeen("stage0"), false);
  h.api.markStorySeen("stage0");
  assertEquals(h.api.storySeen("stage0"), true);
});

Deno.test("the story key is the stage's, else the stories in turn", async () => {
  const h = await seenHarness("g");
  const two = { stage0: {}, stage1: {}, customImages: {} };
  assertEquals(h.api.advStoryKey(two, 0), "stage0");
  assertEquals(h.api.advStoryKey(two, 1), "stage1");
  assertEquals(h.api.advStoryKey(two, 2), "stage0");
  assertEquals(h.api.advStoryKey(two, 3), "stage1");
});

Deno.test("the title offers PLAY only once the opening story is read", async () => {
  const js = await read(BUNDLE);
  const offers = functionSource(js, "titleOffersPlay");
  assert(offers.includes("if (storyOff(recipe)) return false;"));
  assert(
    offers.includes("return storySeen(advStoryKey(advScenarioOf(recipe), 0));"),
  );
  const title = js.slice(
    js.indexOf("  var PhaserTitleScene = class"),
    js.indexOf("  var PhaserAdvScene = class"),
  );
  // Made after the tap zone, so a press on it is its own.
  assert(
    title.indexOf("this.tapZone = this.add.zone(") <
      title.indexOf("if (!this.dezaTitle && titleOffersPlay(recipe)) {"),
  );
  assert(title.includes("self.titleStart(true);"));
  const start = title.slice(
    title.indexOf("    titleStart(skipSeen) {"),
    title.indexOf("    launchLevelEditor() {"),
  );
  // Set on every start, so TAP TO START after a PLAY run plays the stories.
  assert(start.includes("gameState.skipSeenStory = skipSeen === true;"));
  assert(
    start.includes("if (this.playBtn) this.playBtn.disableInteractive();"),
  );
  // A scene script's title passes the press through.
  const scripted = js.slice(js.indexOf("  var ScriptedTitleScene = class"));
  assert(scripted.includes("super.titleStart(skipSeen);"));
});

Deno.test("the story scene steps over a read story on PLAY, and notes one read", async () => {
  const js = await read(BUNDLE);
  const adv = js.slice(
    js.indexOf("  var PhaserAdvScene = class"),
    js.indexOf("  var PhaserGameScene = class"),
  );
  const create = adv.slice(adv.indexOf("    create() {"));
  assert(
    create.includes(
      "this.stageKey = advStoryKey(this.scenario, gameState.stageId);",
    ),
  );
  assert(
    create.indexOf(
      "if (gameState.skipSeenStory && storySeen(this.stageKey)) {",
    ) <
      create.indexOf(
        "this.partText = this.scenario[this.stageKey].part[this.partNum].text;",
      ),
  );
  const next = adv.slice(adv.indexOf("    goToNextScene() {"));
  assert(
    next.indexOf("markStorySeen(this.stageKey);") <
      next.indexOf("sceneAfterStory(this)"),
  );
});

Deno.test("the cannon's shot is 20% quieter than it was", async () => {
  const js = await read(BUNDLE);
  assert(js.includes('scene.playSound("se_shoot", 0.24);'));
  assert(!js.includes('scene.playSound("se_shoot", 0.3);'));
});
