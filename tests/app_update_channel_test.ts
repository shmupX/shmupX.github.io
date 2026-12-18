// The installed apps' self-update: the channel a deploy writes
// (scripts/app-update/build-channel.ts) and the app a build stages
// (tools/build-level --update-channel) must agree byte for byte on every file
// they share, or every freshly installed app would download a "new" build of
// the game it already has. And a build players get can turn god mode off
// whatever the level record says.

import { assert, assertEquals } from "@std/assert";
import { createRequire } from "node:module";
import { join } from "@std/path";
import { buildChannel } from "../scripts/app-update/build-channel.ts";

const require = createRequire(import.meta.url);
const ROOT = new URL("..", import.meta.url).pathname;
const TOOL = join(ROOT, "packages/shmup-harbor/tools/build-level/lib");
const { stageWww } = require(join(TOOL, "stage.js"));
const update = require(join(TOOL, "app-update.js"));
const CHANNEL = "https://codemonkey.games/app-updates/2028-ai/manifest.json";

function stage(wwwRoot: string, extra: Record<string, unknown> = {}) {
  const levelData = JSON.parse(
    Deno.readTextFileSync(join(ROOT, "static/games/2028-ai/foo.json")),
  );
  levelData.godMode = true;
  stageWww({
    gameDir: join(ROOT, "static/games/2028-ai"),
    gamepad: join(ROOT, "static/gamepad-compatibility-plugin.js"),
    phaserGlobalShim: join(ROOT, "static/phaser-plugins/phaser-global.js"),
    firebaseConfig: join(ROOT, "static/firebase-config.js"),
    extractPlugin: join(ROOT, "static/phaser-plugins/extract-mode.js"),
    wwwRoot,
    levelName: "foo",
    levelData,
    gameId: "foo-a9f37ed7",
    ...extra,
  });
}

Deno.test("a fresh build and the channel agree on every file they share", async () => {
  const tmp = await Deno.makeTempDir();
  try {
    const channel = await buildChannel(join(tmp, "channel"), { changelog: [] });
    stage(join(tmp, "www"), { updateChannel: CHANNEL, godMode: false });
    const bundled = JSON.parse(
      await Deno.readTextFile(join(tmp, "www/app-update.json")),
    );

    assertEquals(bundled.channel, CHANNEL);
    assertEquals(bundled.shell, channel.shell);
    assert(Object.keys(bundled.files).length > 100);
    for (
      const [p, f] of Object.entries(
        bundled.files as Record<string, { sha256: string }>,
      )
    ) {
      assert(channel.files[p], p + " is missing from the channel");
      assertEquals(channel.files[p].sha256, f.sha256, p);
    }
    // What the build left out is all the channel has besides.
    for (const p of Object.keys(channel.files)) {
      if (bundled.files[p]) continue;
      assert(
        bundled.skip.some((s: string) =>
          s === p || (s.endsWith("/") && p.startsWith(s))
        ),
        p + " is in the channel, not the build, and not skipped",
      );
    }
    // The level and its own music never ride the channel.
    assert(!channel.files["foo.json"]);
    assert(
      !Object.keys(channel.files).some((p) =>
        p.startsWith("assets/custom-bgm/")
      ),
    );
    // The patched bundle the channel serves is the one the app ships.
    assertEquals(
      await Deno.readFile(join(tmp, "channel/game.bundle.js")),
      await Deno.readFile(join(tmp, "www/game.bundle.js")),
    );

    const shell = await Deno.readTextFile(join(tmp, "www/phaser-game.html"));
    assert(shell.includes('<script src="app-updater.js"></script>'));
    assert(shell.includes('"bundledVersion":"' + bundled.version + '"'));
    assert(
      !shell.includes('<script src="game.bundle.js">'),
      "the updater loads the bundle",
    );
    assert(
      !shell.includes("godFlg"),
      "--no-god wins over the record's godMode",
    );
    assert(shell.includes('id="boot-splash"'));
    assert(await Deno.stat(join(tmp, "www/app-updater.js")));
    // The update screen ships in the app and rides the channel, so a fix to
    // it reaches apps that already have it.
    assertEquals(
      await Deno.readFile(join(tmp, "channel/app-update-screen.js")),
      await Deno.readFile(join(tmp, "www/app-update-screen.js")),
    );
    assertEquals(
      channel.files["app-update-screen.js"].url,
      "app-update-screen.js",
    );
    const cfg = JSON.parse(
      shell.match(/window\.__APP_UPDATE__ = (\{.*?\});<\/script>/)![1],
    );
    assertEquals(cfg.channel, CHANNEL);
    assertEquals(cfg.apkFeed, null);
    assertEquals(cfg.builtAt, bundled.builtAt);
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

Deno.test("without a channel the shell is plain tags, and the record's god mode holds", async () => {
  const tmp = await Deno.makeTempDir();
  try {
    stage(join(tmp, "www"));
    const shell = await Deno.readTextFile(join(tmp, "www/phaser-game.html"));
    assert(shell.includes('<script src="lib/phaser.min.js"></script>'));
    assert(shell.includes('<script src="game.bundle.js"></script>'));
    assert(shell.includes("window.__GAME_STATE__ = { godFlg: true };"));
    assert(!shell.includes("app-updater.js"));
    let staged = true;
    try {
      await Deno.stat(join(tmp, "www/app-update.json"));
    } catch {
      staged = false;
    }
    assert(!staged);
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

Deno.test("the channel carries what changed, newest first, without merges", async () => {
  const tmp = await Deno.makeTempDir();
  try {
    const channel = await buildChannel(join(tmp, "channel"), {
      changelog: [
        {
          sha: "a1",
          date: "2026-12-17T10:00:00Z",
          subject: "Older fix",
          body: "",
        },
        {
          sha: "b2",
          date: "2026-12-18T10:00:00Z",
          subject: "Merge pull request #1",
          body: "",
        },
        {
          sha: "c3",
          date: "2026-12-18T11:00:00Z",
          subject: "Newest change",
          body: "Why it matters.",
        },
      ],
    });
    assertEquals(channel.changelog!.map((c) => c.sha), ["c3", "a1"]);
    const written = JSON.parse(
      await Deno.readTextFile(join(tmp, "channel/manifest.json")),
    );
    assertEquals(written.changelog[0].subject, "Newest change");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

Deno.test("--apk-feed builds in the updater and names the feed, with or without a channel", async () => {
  const tmp = await Deno.makeTempDir();
  const FEED =
    "https://github.com/shmupX/shmupX.github.io/releases/download/foo-builds/foo.apk.json";
  try {
    stage(join(tmp, "www"), { apkFeed: FEED, splashTitle: "2028" });
    const shell = await Deno.readTextFile(join(tmp, "www/phaser-game.html"));
    assert(shell.includes('<script src="app-updater.js"></script>'));
    const cfg = JSON.parse(
      shell.match(/window\.__APP_UPDATE__ = (\{.*?\});<\/script>/)![1],
    );
    assertEquals(cfg.apkFeed, FEED);
    assertEquals(cfg.channel, null);
    assertEquals(cfg.appName, "2028");
    assert(await Deno.stat(join(tmp, "www/app-update-screen.js")));
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

Deno.test("what the channel can replace", () => {
  assert(update.isUpdatablePath("game.bundle.js"));
  assert(update.isUpdatablePath("assets/img/title.png"));
  assert(update.isUpdatablePath("lib/phaser.min.js"));
  assert(!update.isUpdatablePath("foo.json"));
  assert(!update.isUpdatablePath("assets/custom-bgm/abc.mp3"));
  assert(!update.isUpdatablePath("phaser-game.html"));
  assert(!update.isUpdatablePath("app-updater.js"));
  assert(update.isUpdatablePath("app-update-screen.js"));
  assert(!update.isUpdatablePath("cordova.js"));
  assertEquals(
    update.sitePathFor("assets/img/a.png"),
    "/games/2028-ai/assets/img/a.png",
  );
});
