// kyle is committed at static/games/kyle/game.json and is not in Firebase.
// A build by name has to package that file, including all three stages and
// their bosses, the same record the site plays.

import { assert, assertEquals } from "@std/assert";
import { repoRoot } from "../lib/repo-root.ts";

const root = repoRoot();

Deno.test("build-level packages kyle's three stages from the committed game", async () => {
  const out = await Deno.makeTempDir({ prefix: "kyle-build-" });
  const cmd = new Deno.Command("node", {
    args: [
      "packages/shmup-harbor/tools/build-level",
      "kyle",
      "linux",
      "--stage-only",
      "--skip-bgm",
      "--no-god",
      "--out",
      out,
    ],
    cwd: root,
    stdout: "piped",
    stderr: "piped",
  });
  const result = await cmd.output();
  const log = new TextDecoder().decode(result.stdout) +
    new TextDecoder().decode(result.stderr);
  assert(result.success, log);
  assert(log.includes("from the committed game"), log);

  const staged = JSON.parse(
    await Deno.readTextFile(`${out}/www/foo.json`),
  );
  assertEquals(Object.keys(staged.stages).sort(), [
    "stage0",
    "stage1",
    "stage2",
  ]);
  assertEquals(staged.bossData.boss0.name, "Somnus");
  assertEquals(staged.bossData.boss1.name, "Rimefire");
  assertEquals(staged.bossData.boss2.name, "Auric SP");
  assertEquals(staged.meta.gold, "#ffd24a");
  assert(staged.stages.stage2.enemylist.length > 0);

  const bundle = await Deno.readTextFile(`${out}/www/game.bundle.js`);
  assert(bundle.includes("function kyleCheatsDefault()"));
  assert(
    bundle.includes('readBooleanSearchParam("turbo", kyleCheatsDefault())'),
  );
});
