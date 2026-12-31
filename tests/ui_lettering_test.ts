// foo's card lettering in Evil Invaders' gold.
//
// A level record's `uiLettering: "gold"` repaints the stage-card lettering of
// game_ui (ROUND 1-3, FINAL ROUND, FIGHT, STAGE CLEAR, K.O., GAME OVER) in
// place, in the gold of Evil Invaders' ROUND 1 card over its blue shadow
// (GOLD_LETTERING, applyUiLettering). Two copies must agree: the loader and
// the bundle's inlined copy of it. foo sets it in the baked foo.json, and the
// editor keeps it through a cloud load and SAVE.

import { assert, assertEquals } from "@std/assert";
import { decodePng } from "@shmupx/shmup-harbor/png";

const read = (p: string) =>
  Deno.readTextFile(new URL(`../${p}`, import.meta.url));

type Paint = (
  ctx: unknown,
  x: number,
  y: number,
  w: number,
  h: number,
) => boolean;

function goldOf(js: string): { paint: Paint; G: { frames: string[] } } {
  const a = js.indexOf("const GOLD_LETTERING = {");
  const b = js.indexOf("function readEditorAtlasBridge");
  assert(a > 0 && b > a, "no GOLD_LETTERING before readEditorAtlasBridge");
  return new Function(
    js.slice(a, b) +
      "\nreturn { paint: goldLetteringRect, G: GOLD_LETTERING };",
  )();
}

const PATHS = [
  "static/phaser-plugins/level-loader.js",
  "static/games/2028-ai/game.bundle.js",
];

Deno.test("both loaders paint the card lettering gold, last, after the level's UI frames", async () => {
  for (const path of PATHS) {
    const js = await read(path);
    assert(js.includes("applyUiLettering(levelData, atlasKey) {"), path);
    assert(js.includes('levelData.uiLettering !== "gold"'), path);
    assert(
      js.includes("this.applyUiLettering(levelData);\n") ||
        js.includes("this.applyUiLettering(levelData);\r\n"),
      path + ": applyUiAtlases does not paint the lettering",
    );
  }
});

Deno.test("the gold goes on every card frame of the stock atlas, outlines kept", async () => {
  const atlas = JSON.parse(
    await read("static/games/2028-ai/assets/game_ui.json"),
  );
  const list = Array.isArray(atlas.frames)
    ? atlas.frames
    : Object.entries(atlas.frames).map(([filename, f]) =>
      Object.assign({ filename }, f as object)
    );
  const byName: Record<string, { x: number; y: number; w: number; h: number }> =
    {};
  for (const f of list) byName[f.filename] = f.frame;
  const png = await decodePng(
    await Deno.readFile(
      new URL(
        "../static/games/2028-ai/assets/img/game_ui.png",
        import.meta.url,
      ),
    ),
  );
  const prints: string[] = [];
  for (const path of PATHS) {
    const { paint, G } = goldOf(await read(path));
    let print = "";
    for (const name of G.frames) {
      const f = byName[name];
      assert(f, name + " is not in game_ui");
      const data = new Uint8ClampedArray(f.w * f.h * 4);
      for (let y = 0; y < f.h; y++) {
        for (let x = 0; x < f.w; x++) {
          const s = ((f.y + y) * png.width + f.x + x) * 4;
          data.set(png.data.subarray(s, s + 4), (y * f.w + x) * 4);
        }
      }
      const before = data.slice();
      const ctx = {
        getImageData: () => ({ data }),
        putImageData: () => {},
      };
      assert(paint(ctx, 0, 0, f.w, f.h), name + ": nothing painted");
      let warm = 0, gold = 0, white = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (!data[i + 3]) continue;
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        // No orange or red is left in the letters...
        if (r >= 150 && r > g + 40 && b < r * 0.6) warm++;
        if (b === 0x33 && r >= 0x80 && r <= 0xc0 && g < r) gold++;
        // ...and a white outline stays white.
        if (before[i] === 255 && before[i + 1] === 255 && before[i + 2] === 255) {
          assertEquals([r, g, b], [255, 255, 255], name + ": outline recoloured");
          white++;
        }
        // Alpha is never touched.
        assertEquals(data[i + 3], before[i + 3]);
      }
      assertEquals(warm, 0, name + ": orange left");
      assert(gold > 50, name + ": no gold");
      print += name + ":" + gold + ":" + white + ";";
    }
    prints.push(print);
  }
  assertEquals(prints[0], prints[1], "the two copies paint differently");
});

Deno.test("foo wears the gold, and the editor keeps it", async () => {
  const foo = JSON.parse(await read("static/games/2028-ai/foo.json"));
  assertEquals(foo.uiLettering, "gold");
  const editor = await read("static/editor/index.html");
  assert(
    editor.includes(
      "payload.uiLettering = uiLetteringFor(name);",
    ),
    "the cloud save drops uiLettering",
  );
  assert(
    editor.includes("const UI_LETTERING_BY_NAME = { foo: 'gold' };") &&
      editor.includes("if (lettering) r.uiLettering = lettering;"),
    "PLAY from an editor copy without uiLettering leaves foo orange",
  );
  assert(
    editor.includes(
      "if (d.uiLettering) gameData.uiLettering = d.uiLettering;",
    ),
    "a cloud load drops uiLettering",
  );
});

Deno.test("editor PLAY of foo is gold even from an older recipe", async () => {
  for (const path of PATHS) {
    const js = await read(path);
    assert(
      js.includes('const EDITOR_UI_LETTERING = { foo: "gold" };'),
      `${path}: no EDITOR_UI_LETTERING`,
    );
    const at = js.indexOf("const editorName = recipe.meta && recipe.meta.editorLevelName;");
    const fill = js.indexOf("recipe.uiLettering = EDITOR_UI_LETTERING[letteringKey]", at);
    const ui = js.indexOf("this.applyUiAtlases(recipe)", at);
    assert(at > 0 && fill > at && ui > fill, `${path}: the editor recipe gets no lettering before its UI`);
  }
});

Deno.test("editor PLAY with an empty name box (any import) asks for no lettering and does not throw", async () => {
  const html = await read("static/editor/index.html");
  const a = html.indexOf("const UI_LETTERING_BY_NAME = {");
  const b = html.indexOf("function buildRuntimeRecipe()");
  assert(a > 0 && b > a, "no uiLetteringFor before buildRuntimeRecipe");
  const loader = await read("static/phaser-plugins/level-loader.js");
  const s = loader.indexOf("export function sanitizeLevelName(name) {");
  const e = loader.indexOf("}", s) + 1;
  const sanitize = loader.slice(s, e).replace("export ", "");
  const uiLetteringFor = new Function(
    "gameData",
    sanitize + "\n" + html.slice(a, b) + "\nreturn uiLetteringFor;",
  );
  const forGame = (g: unknown) => uiLetteringFor(g) as (n: unknown) => unknown;
  assertEquals(forGame(null)(""), null);
  assertEquals(forGame({})(""), null);
  assertEquals(forGame({})(undefined), null);
  assertEquals(forGame({})("   "), null);
  assertEquals(forGame({})("foo"), "gold");
  assertEquals(forGame({})("FOO"), "gold");
  assertEquals(forGame({ uiLettering: "gold" })(""), "gold");
  assertEquals(forGame({})("elfin"), null);
});
