// 2028.Ai's boss music and voices are a member pack (lib/member-content.ts's
// 2028-ai-street-fighter), so the website answers them with a 404. BootScene
// still queues every stock sound, so a checkout or Steam build with the pack
// restored plays them; a missing one must go quiet instead of putting up the
// red ERR panel over the title (game.bundle.js MEMBER_PACK_SOUND). This pins
// the bundle's pattern to the pack's rule, stock path by stock path.

import { assert, assertEquals } from "@std/assert";
import { memberPacks } from "../lib/member-content.ts";

const BUNDLE = await Deno.readTextFile(
  new URL("../static/games/2028-ai/game.bundle.js", import.meta.url),
);

function bundlePattern(): RegExp {
  const m = /var MEMBER_PACK_SOUND = \/(.+)\/;\n/.exec(BUNDLE);
  assert(m, "game.bundle.js has no MEMBER_PACK_SOUND");
  return new RegExp(m[1]);
}

function stockSoundPaths(): string[] {
  const block = /var RESOURCE_PATHS = \{([\s\S]*?)\n  \};/.exec(BUNDLE);
  assert(block, "game.bundle.js has no RESOURCE_PATHS");
  return [...block[1].matchAll(/"(assets\/sounds\/[^"]+\.mp3)"/g)].map((m) => m[1]);
}

Deno.test("the bundle goes quiet for exactly the stock sounds the member pack takes", () => {
  const pack = memberPacks([]).find((p) => p.id === "2028-ai-street-fighter");
  assert(pack, "no 2028-ai-street-fighter pack");
  const quiet = bundlePattern();
  const paths = stockSoundPaths();
  assert(paths.some((p) => p.includes("/boss_")), "no boss sounds among the stock paths");
  assert(paths.some((p) => !p.includes("/boss_")), "no other sounds among the stock paths");
  for (const path of paths) {
    const inPack = pack.match("/games/2028-ai/" + path);
    assertEquals(quiet.test(path), inPack, path);
    assertEquals(quiet.test("https://codemonkey.games/games/2028-ai/" + path), inPack, path);
  }
});
