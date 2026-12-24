// The default 2028.Ai title plays Ugly Sister's descent from the repo
// script, even though Firebase foo still carries the old collage overlay.
import { assert, assertEquals } from "@std/assert";
import {
  FOO_TITLE_SCRIPT_PATH,
  resolveSceneScriptEntries,
  shippedFooTitleEntry,
} from "../static/phaser-plugins/scene-script.js";

const ROOT = new URL("../", import.meta.url);

Deno.test("foo title script and its four frames ship with the game", async () => {
  const script = await Deno.readTextFile(
    new URL("static/games/2028-ai/title/ugly-sister.js", ROOT),
  );
  assert(script.includes("export default"));
  assert(script.includes("uglySister0"));
  assert(script.includes("uglySister3"));
  for (let i = 0; i < 4; i++) {
    const png = await Deno.stat(
      new URL(
        `static/games/2028-ai/assets/img/ugly-sister/uglySister${i}.png`,
        ROOT,
      ),
    );
    assert(png.isFile && png.size > 1000, `frame ${i} is missing`);
  }
});

Deno.test("a plain foo visit uses the shipped Ugly Sister title, not the cloud overlay", () => {
  const overlay = {
    mode: "hook",
    sourceType: "inline",
    lang: "js",
    code:
      "const OVERLAY_KEY = 'foo_title_overlay'; export default { onStart() {} };",
  };
  const entries = resolveSceneScriptEntries({
    levelName: "foo",
    recipe: { name: "foo", sceneScripts: { title: overlay } },
  });
  const title = entries.title as { sourceType?: string; url?: string } | null;
  assertEquals(title?.sourceType, "url");
  assert(String(title?.url).endsWith(FOO_TITLE_SCRIPT_PATH));
});

Deno.test("another cloud game keeps its own title script", () => {
  const own = {
    mode: "hook",
    sourceType: "inline",
    lang: "js",
    code: "export default { onStart() {} };",
  };
  const entries = resolveSceneScriptEntries({
    levelName: "gs",
    recipe: { name: "gs", sceneScripts: { title: own } },
  });
  assertEquals(entries.title, own);
  assertEquals(shippedFooTitleEntry({ levelName: "gs" }), null);
});

Deno.test("the runtime bundle resolves the same foo title script", async () => {
  const bundle = await Deno.readTextFile(
    new URL("static/games/2028-ai/game.bundle.js", ROOT),
  );
  assert(
    bundle.includes(
      'FOO_TITLE_SCRIPT_PATH = "/games/2028-ai/title/ugly-sister.js"',
    ),
  );
  assert(bundle.includes("levelName: result.levelName"));
  assert(bundle.includes("shippedFooTitleEntry"));
});
