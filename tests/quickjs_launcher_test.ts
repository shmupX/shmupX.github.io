// The QuickJS launcher (static/quickjs/): every game it lists is there and
// plays in the sandbox, and the committed engine and page are the ones
// `deno task quickjs:bundle` makes.

import { assert, assertEquals, assertThrows } from "@std/assert";
import { fromFileUrl } from "@std/path";
import {
  BUTTONS,
  type HeadlessGame,
  openGame,
} from "../packages/shmup-harbor/lib/quickjs/headless.ts";
import { ENGINE, PAGE, playerHtml, WASM } from "../scripts/build-quickjs.ts";
import { heldAt, parsePress } from "../scripts/quickjs-run.ts";

const STATIC = new URL("../static/", import.meta.url);

interface Listed {
  id: string;
  title: string;
  sub: string;
  build: string;
}

const { games } = JSON.parse(
  await Deno.readTextFile(new URL("quickjs/games.json", STATIC)),
) as { games: Listed[] };

const folder = (game: Listed) => new URL(`.${game.build}`, STATIC);
const open = (id: string) => {
  const game = games.find((g) => g.id === id);
  assert(game, `games.json has no ${id}`);
  return openGame(fromFileUrl(folder(game)));
};
const texts = (game: HeadlessGame) =>
  game.screen.flatMap((d) => d.kind === "text" ? [d.text] : []);

Deno.test("the launcher lists each game once, and its files are all there", async () => {
  assertEquals(new Set(games.map((g) => g.id)).size, games.length);
  for (const game of games) {
    assert(/^[a-z0-9-]+$/.test(game.id) && game.title && game.sub, game.id);
    assert(/^\/.+\/$/.test(game.build), `${game.id}: build is a folder`);
    const { files } = JSON.parse(
      await Deno.readTextFile(new URL("files.json", folder(game))),
    ) as { files: { path: string; size: number }[] };
    assert(files.some((f) => f.path === "main.js"), `${game.id}: main.js`);
    for (const file of files) {
      assert((await Deno.stat(new URL(file.path, folder(game)))).isFile);
    }
  }
});

Deno.test("SQUAD's PS2 script plays from its title into a stage in QuickJS", async () => {
  const game = await open("squad");
  try {
    let waited = 0;
    while (!texts(game).includes("PRESS START") && waited++ < 900) game.step();
    assert(texts(game).includes("PRESS START"), "the title never came up");
    // START leaves the title, and again skips the story before the stage.
    for (let i = 0; i < 2; i++) {
      game.step(4, BUTTONS.START);
      game.step(300);
    }
    game.step(900);
    assert(game.sounds.includes("se_shoot"), `sounds: ${game.sounds}`);
    assert(game.screen.some((d) => d.kind === "image"));
  } finally {
    game.close();
  }
});

Deno.test("DRIFT starts, ends in a crash and keeps the best time", async () => {
  const game = await open("drift");
  try {
    game.step();
    assert(texts(game).includes("PRESS START"));
    game.step(2, BUTTONS.START);
    // Sat still, a rock finds the ship well inside two minutes.
    let frames = 0;
    while (!texts(game).includes("CRASHED") && frames++ < 7200) game.step();
    assert(texts(game).includes("CRASHED"));
    assert(Number(game.saved.get("drift_best.txt")) > 0);
  } finally {
    game.close();
  }
});

Deno.test("the committed engine and page are the ones the build makes", async () => {
  assertEquals(await Deno.readTextFile(PAGE), playerHtml());
  const [committed, pinned] = await Promise.all([
    Deno.readFile(WASM),
    Deno.readFile(ENGINE),
  ]);
  // Not assertEquals: half a megabyte of diff says nothing.
  assert(
    committed.length === pinned.length &&
      committed.every((byte, i) => byte === pinned[i]),
    "static/quickjs/quickjs.wasm is not the pinned package's: run " +
      "`deno task quickjs:bundle`",
  );
});

Deno.test("--press names buttons and holds them for a few frames", () => {
  const press = parsePress("l1+R1@120");
  assertEquals(press, { mask: BUTTONS.L1 | BUTTONS.R1, frame: 120 });
  assertEquals(
    [119, 120, 125, 126].map((f) => heldAt([press], f) !== 0),
    [false, true, true, false],
  );
  assertThrows(() => parsePress("FIRE@1"), Error, "no button");
  assertThrows(() => parsePress("START"), Error, "BUTTON@FRAME");
});
