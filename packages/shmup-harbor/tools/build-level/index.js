#!/usr/bin/env node
"use strict";

// Build a standalone Cordova (android/ios) or `deno desktop` (linux/windows/mac)
// app from a single Firebase level, using cmg's OWN in-repo game
// (static/games/2028-ai) as the source — no external 2019-es7 checkout, no
// CMG_ES7_REPO. The desktop half used to be Electron, vendored from 2019-es7
// along with the rest of the scaffold; lib/run-deno-desktop.js says what
// replaced it and why. Invoked by
// routes/api/build-apk.ts (the level editor's "Export to APK" button) and by
// `deno task build:windows <levelName>` / `build:linux` / `build:mac`.
//
// Usage:
//   node tools/build-level <levelName> <android|ios|linux|windows|mac|desktop|all> [flags]
//
// "desktop" resolves to the desktop app this host builds natively: windows on
// Windows, mac on macOS, linux everywhere else.
//
// Flags:
//   --stage-only      Stage www/ and stop (no native compile). Verifiable
//                     without cordova/Android SDK/electron-builder.
//   --project-only    android / ios: stage the native Cordova project (platform
//                     added, plugins in, `cordova prepare` run) and stop before
//                     compiling it. The artifact is the project directory. This
//                     is how .github/workflows/ios-publish.yml gets an Xcode
//                     project to archive and sign on a GitHub Mac.
//   --build-number <n> ios-CFBundleVersion (and android-versionCode when it is
//                     a plain integer) for config.xml — what App Store Connect
//                     tells two uploads of the same version apart by.
//   --out <dir>       Override build root (default: <cmg>/build/<slug>)
//   --package-id <id> Override package id (default: com.easierbycode.<slug>)
//   --title <label>   What the phone's launcher calls the app, over the
//                     record's title and the level name. With --package-id it
//                     makes a second app of one level (2028-PS2 from foo)
//                     that installs beside the first; the level, its
//                     leaderboard and the slug stay the level's.
//   --skip-bgm        Skip custom BGM downloads
//   --win-target <t>  Windows electron-builder target: portable (default,
//                     one self-contained .exe), nsis, zip or dir.
//   --win-arch <a>    Windows CPU architecture: x64 (default), arm64 or ia32.
//   --linux-arch <a>  Linux CPU architecture: x64, arm64 or armv7l. Defaults
//                     to this host's when building ON Linux, to x64 when
//                     cross-building (where the host arch says nothing about
//                     where the AppImage will run).
//   --level-file <p>  Read the level record from a local JSON file instead of
//                     Firebase (offline staging / tests).
//   --web-dir <dir>   Wrap a browser game that is already a build (an eShop
//                     "web" entry, unpacked by scripts/build-desktop.ts)
//                     instead of staging a level: <dir> becomes www/ as-is.
//                     android / ios only.
//   --entry <path>    With --web-dir: the page the app opens, relative to
//                     <dir> (default index.html).
//   --no-god / --god  Bake god mode off / on whatever the level record says
//                     (default: the record's godMode, the editor's toggle).
//                     A build players get should say --no-god: a god run
//                     never reaches the leaderboard.
//   --update-channel <url>
//                     Build in the self-update (lib/app-update.js): the app
//                     keeps playing from the device and, in the background,
//                     fetches only the changed game files from the manifest
//                     at <url>, for its next launch. scripts/app-update/
//                     build-channel.ts writes the manifest on every deploy:
//                     https://codemonkey.games/app-updates/2028-ai/manifest.json
//   --apk-feed <url>  Android: build in the APK update screen
//                     (scaffold/plugins/cordova-plugin-app-update). The app
//                     reads the small JSON at <url> (level-release.yml writes
//                     <name>.apk.json beside the APK on its GitHub release),
//                     and when it names a higher versionCode shows what
//                     changed, downloads the APK with live progress and hands
//                     it to Android's installer. Android only installs it over
//                     an app signed with the same key. Pair with
//                     --build-number so each build's versionCode goes up.
//   --pad <layout>    The touch controller the phone shows when the game
//                     goes to an external display: twin (two sticks) or
//                     classic (stick + ABXY, the default). See
//                     scaffold/plugins/cordova-plugin-second-screen.
//
// Pipeline:
//   1. Fetch the level record (Firebase REST — shmupX/levels/<name> or the
//      key shmupX/levelAliases names, never the root copy — or --level-file).
//      kyle falls back to static/games/kyle/game.json when the cloud has none.
//   2. Stage www/: cmg assets + patched game.bundle.js + foo.json + shell.
//      (The custom atlas is merged at runtime by the level-loader plugin.)
//   3. Download custom BGM into www/assets/custom-bgm/.
//   4. Rebrand config.xml / electron package.json / manifest.json.
//   5. cordova compile / electron-builder → build/<slug>/dist/.

const fs = require("fs");
const path = require("path");

const { slugify, packageIdFor } = require("./lib/slug");
const { resolveLevel, FIREBASE_DB_URL } = require("./lib/fetch-level");
const { RTDB_ROOT } = require("./lib/rtdb-root");
const { downloadBgmForLevel } = require("./lib/download-bgm");
const { stageWww } = require("./lib/stage");
const { stageWebDir, stageSecondScreen } = require("./lib/second-screen");
const { writeAppIcon } = require("./lib/app-icon");
const { gameIdForLevel } = require("./lib/game-id");
const {
  appTitleFor,
  rebrandConfigXml,
  rebrandManifestJson,
} = require("./lib/rebrand");
const { buildCordova } = require("./lib/run-cordova");
const { buildDenoDesktop } = require("./lib/run-deno-desktop");
const { downloadFile } = require("./lib/download-bgm");
const { FIREBASE_SDK_BASE, FIREBASE_SDK_FILES } = require(
  "./lib/shell-template",
);

// The checkout this tool builds out of. It used to be __dirname/../.. — true
// while the tool sat at tools/build-level in the repo root, and wrong once the
// port layer moved into packages/shmup-harbor. It is not a fixed distance
// either way: the packaged desktop app stages this tool and the game side by
// side in a temp dir (lib/export-build.ts stageEmbeddedRuntime), where the
// depth is two again. So walk up for the base game the way lib/repo-root.ts
// does on the Deno side, and let $SHMUPX_ROOT override both.
const CMG_ROOT = cmgRoot();

function cmgRoot() {
  if (process.env.SHMUPX_ROOT) return path.resolve(process.env.SHMUPX_ROOT);
  const marker = path.join("static", "games", "2028-ai", "game.bundle.js");
  let dir = __dirname;
  for (let i = 0; i < 8; i++) {
    try {
      if (fs.statSync(path.join(dir, marker)).isFile()) return dir;
    } catch { /* keep walking */ }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  // Nothing above us holds the game. Fall back to where a checkout keeps it:
  // packages/shmup-harbor/tools/build-level, four levels down — not the two
  // this said while the tool lived at the root, which now names the package
  // itself and is guaranteed wrong.
  return path.resolve(__dirname, "..", "..", "..", "..");
}
const GAME_DIR = process.env.CMG_GAME_DIR ||
  path.join(CMG_ROOT, "static", "games", "2028-ai");
const GAMEPAD_PLUGIN = path.join(
  CMG_ROOT,
  "static",
  "gamepad-compatibility-plugin.js",
);
// Shim the offline shell's import map points "phaser" at, so inline scene
// scripts resolve a bare `import Phaser from "phaser"` with no network.
const PHASER_GLOBAL_SHIM = path.join(
  CMG_ROOT,
  "static",
  "phaser-plugins",
  "phaser-global.js",
);
// Leaderboard credentials, shared verbatim with the hosted player so an
// exported app scores to the same database.
const FIREBASE_CONFIG_SCRIPT = path.join(
  CMG_ROOT,
  "static",
  "firebase-config.js",
);
// EXTRACT MODE plugin — lets the exported app publish sprites to the shared
// character library from its PAUSE panel.
const EXTRACT_MODE_PLUGIN = path.join(
  CMG_ROOT,
  "static",
  "phaser-plugins",
  "extract-mode.js",
);
const SCAFFOLD_ROOT = path.join(__dirname, "scaffold");

function parseArgs(argv) {
  const out = { _: [], flags: {} };
  const takesValue = new Set([
    "out",
    "package-id",
    "build-number",
    "level-file",
    "win-target",
    "win-arch",
    "linux-arch",
    "mac-target",
    "mac-arch",
    "editor-origin",
    "web-dir",
    "entry",
    "pad",
    "update-channel",
    "apk-feed",
    "title",
  ]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      if (takesValue.has(key) && argv[i + 1] && !argv[i + 1].startsWith("--")) {
        out.flags[key] = argv[++i];
      } else {
        out.flags[key] = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const levelName = args._[0];
  let platformArg = (args._[1] || "android").toLowerCase();
  if (!levelName) {
    console.error(
      "Usage: node tools/build-level <levelName> " +
        "<android|ios|linux|windows|mac|desktop|all> " +
        "[--stage-only] [--project-only] [--out DIR] [--package-id ID] " +
        "[--title LABEL] [--build-number N] [--skip-bgm] " +
        "[--win-target portable|nsis|zip|dir] [--win-arch x64|arm64|ia32] " +
        "[--mac-target dmg|zip|dir] [--mac-arch x64|arm64|universal] " +
        "[--linux-arch x64|arm64|armv7l] [--level-file PATH]",
    );
    process.exit(2);
  }
  // Whichever desktop app this machine can actually build natively.
  if (platformArg === "desktop") {
    platformArg = process.platform === "win32"
      ? "windows"
      : process.platform === "darwin"
      ? "mac"
      : "linux";
    console.log("Platform 'desktop' resolved to " + platformArg + ".");
  }
  const winTarget = args.flags["win-target"] || "portable";
  if (!["portable", "nsis", "zip", "dir"].includes(winTarget)) {
    console.error("Unknown --win-target: " + winTarget);
    process.exit(2);
  }
  const winArch = args.flags["win-arch"] || "x64";
  if (!["x64", "arm64", "ia32"].includes(winArch)) {
    console.error("Unknown --win-arch: " + winArch);
    process.exit(2);
  }
  // A .dmg is to the Mac what the portable .exe and the AppImage are to the
  // other two: the one file you hand someone.
  const macTarget = args.flags["mac-target"] || "dmg";
  if (!["dmg", "zip", "dir"].includes(macTarget)) {
    console.error("Unknown --mac-target: " + macTarget);
    process.exit(2);
  }
  // Unlike Windows, a Mac build only ever happens on a Mac, so this host's own
  // arch is the useful default.
  const macArch = args.flags["mac-arch"] ||
    (process.arch === "arm64" ? "arm64" : "x64");
  if (!["x64", "arm64", "universal"].includes(macArch)) {
    console.error("Unknown --mac-arch: " + macArch);
    process.exit(2);
  }
  // Left undefined when not passed: run-electron.js is the one place that knows
  // the default is host-dependent, and a second copy of that rule here would be
  // one more thing to keep in sync.
  const linuxArch = args.flags["linux-arch"];
  if (linuxArch && !["x64", "arm64", "armv7l"].includes(linuxArch)) {
    console.error("Unknown --linux-arch: " + linuxArch);
    process.exit(2);
  }
  // "all" now includes the desktop three. It used to mean linux/android/ios
  // because electron-builder made the other two host-dependent — a Windows
  // target needed wine off Windows, and a Mac app needed a Mac — but
  // `deno desktop` cross-compiles all three from any host, so the only
  // remaining host gates are Cordova's (the Android SDK, and Xcode for ios).
  const platforms = platformArg === "all"
    ? ["linux", "windows", "mac", "android", "ios"]
    : [platformArg];
  for (const p of platforms) {
    if (!["ios", "android", "linux", "windows", "mac"].includes(p)) {
      console.error("Unknown platform: " + p);
      process.exit(2);
    }
  }
  // A native project to hand to another compiler is a Cordova idea: the deno
  // desktop targets have no project stage, they go straight to an app.
  const projectOnly = !!args.flags["project-only"];
  if (projectOnly) {
    for (const p of platforms) {
      if (p !== "android" && p !== "ios") {
        console.error(
          "--project-only stages a Cordova project, so it builds only android " +
            "and ios; " + p + " has no project to stop at.",
        );
        process.exit(2);
      }
    }
  }

  const webDir = args.flags["web-dir"]
    ? path.resolve(args.flags["web-dir"])
    : null;
  const padLayout = args.flags.pad === "twin" ? "twin" : "classic";
  if (args.flags.pad && !["twin", "classic"].includes(args.flags.pad)) {
    console.error("Unknown --pad: " + args.flags.pad + " (twin or classic)");
    process.exit(2);
  }
  if (webDir) {
    for (const p of platforms) {
      if (p !== "android" && p !== "ios") {
        console.error(
          "--web-dir builds only android and ios: a web build already plays " +
            "in a browser, and the Cordova shell is what can serve it as-is.",
        );
        process.exit(2);
      }
    }
    return await buildWebApp({
      levelName,
      webDir,
      entry: args.flags.entry || "index.html",
      padLayout,
      platforms,
      args,
    });
  }

  // Sanity-check the game source is present before doing any work.
  const bundle = path.join(GAME_DIR, "game.bundle.js");
  if (!fs.existsSync(bundle)) {
    console.error(
      "game source not found: " + bundle +
        "\nExpected cmg's 2028-ai game at " + GAME_DIR +
        " (set CMG_GAME_DIR to override).",
    );
    process.exit(4);
  }

  const slug = slugify(levelName);
  const packageId = args.flags["package-id"] || packageIdFor(levelName);
  const buildRoot = path.resolve(
    args.flags.out || path.join(CMG_ROOT, "build", slug),
  );
  const wwwRoot = path.join(buildRoot, "www");

  console.log("Level    : " + levelName);
  console.log("Slug     : " + slug);
  console.log("Package  : " + packageId);
  console.log("Game src : " + GAME_DIR);
  console.log("Build    : " + buildRoot);
  console.log("Platforms: " + platforms.join(", "));

  // 1. Level record
  console.log("\n[1/4] Loading level record…");
  let levelData;
  if (args.flags["level-file"]) {
    levelData = JSON.parse(fs.readFileSync(args.flags["level-file"], "utf8"));
    console.log("  from file: " + args.flags["level-file"]);
  } else {
    try {
      // shmupX/levels/<name>, else the key shmupX/levelAliases names. The
      // app keeps the name it was asked for (the slug, the package id and
      // the launcher title above all come from it); only the record is the
      // aliased one's.
      const hit = await resolveLevel(levelName);
      levelData = hit.data;
      console.log(
        "  from the cloud: " + RTDB_ROOT + "/levels/" + hit.key +
          (hit.alias ? ' ("' + hit.alias + '" is an alias of it)' : ""),
      );
    } catch (err) {
      // kyle is committed with the site and plays from /games/kyle/game.json
      // when the cloud has no record. A build by name has to package that
      // same file, or the APK never sees stages 0 through 2.
      const committed = path.join(
        CMG_ROOT,
        "static",
        "games",
        String(levelName).toLowerCase(),
        "game.json",
      );
      if (
        err.code === "LEVEL_NOT_FOUND" &&
        String(levelName).toLowerCase() === "kyle" &&
        fs.existsSync(committed)
      ) {
        levelData = JSON.parse(fs.readFileSync(committed, "utf8"));
        console.log("  from the committed game: " + committed);
      } else {
        console.error("ERROR: " + err.message);
        process.exit(err.code === "LEVEL_NOT_FOUND" ? 3 : 1);
      }
    }
  }

  // What the phone's launcher calls the app. The slug and package id above
  // stay the build name's whatever the record's title says.
  const appTitle = appTitleFor(levelName, levelData, args.flags.title);
  if (appTitle !== levelName) console.log("  app title: " + appTitle);

  // 2. Stage www
  console.log("\n[2/4] Staging offline www/ from cmg's 2028-ai game…");
  // The level's leaderboard identity. The editor mints it onto the record the
  // first time the level is saved (and Export to APK saves first), so this is
  // normally just a read; a record predating gameId falls back to a stable id
  // derived from its name, which is what the hosted player derives too.
  const gameId = gameIdForLevel(levelData);
  console.log(
    "  leaderboard: " + (gameId ? gameId : "(none — level has no name)"),
  );

  // The leaderboard's Firebase SDK, kept in the app rather than fetched from
  // gstatic at every launch. Best-effort: without it the shell loads the SDK
  // from gstatic as before.
  let firebaseSdkDir = null;
  if (gameId) {
    const dir = path.join(buildRoot, "firebase-sdk");
    try {
      fs.mkdirSync(dir, { recursive: true });
      for (const f of FIREBASE_SDK_FILES) {
        const dest = path.join(dir, f);
        if (!fs.existsSync(dest) || fs.statSync(dest).size === 0) {
          // Bounded: an export on a machine with no route out must not hang.
          await Promise.race([
            downloadFile(FIREBASE_SDK_BASE + f, dest),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error("timed out")), 20000).unref()
            ),
          ]).catch((err) => {
            try {
              fs.rmSync(dest, { force: true });
            } catch (_e) { /* best-effort */ }
            throw err;
          });
        }
      }
      firebaseSdkDir = dir;
      console.log("  firebase sdk: bundled in the app");
    } catch (err) {
      console.warn(
        "  firebase sdk: " + err.message + "; the app loads it from gstatic.",
      );
    }
  }

  const godFlag = args.flags["no-god"]
    ? false
    : args.flags.god
    ? true
    : undefined;
  if (godFlag !== undefined) {
    console.log(
      "  god mode: " + (godFlag ? "on" : "off") + " (from the command line)",
    );
  }
  const updateChannel = typeof args.flags["update-channel"] === "string"
    ? args.flags["update-channel"]
    : null;
  const apkFeed = typeof args.flags["apk-feed"] === "string"
    ? args.flags["apk-feed"]
    : null;

  stageWww({
    godMode: godFlag,
    firebaseSdkDir,
    updateChannel,
    apkFeed,
    splashTitle: appTitle,
    gameDir: GAME_DIR,
    gamepad: GAMEPAD_PLUGIN,
    phaserGlobalShim: PHASER_GLOBAL_SHIM,
    firebaseConfig: FIREBASE_CONFIG_SCRIPT,
    extractPlugin: EXTRACT_MODE_PLUGIN,
    editorOrigin: args.flags["editor-origin"] ||
      process.env.SHMUPX_EDITOR_ORIGIN ||
      null,
    // The tree the app's EXTRACT MODE publishes characters and atlases into,
    // baked into the shell (lib/shell-template.js says why it cannot ride
    // firebase-config.js alone).
    databaseURL: FIREBASE_DB_URL,
    rtdbRoot: RTDB_ROOT,
    wwwRoot,
    levelName,
    levelData,
    gameId,
  });

  // The phone as the controller while the game is on an external display.
  stageSecondScreen({
    cmgRoot: CMG_ROOT,
    wwwRoot,
    layout: padLayout,
    entry: "phaser-game.html",
    title: appTitle,
  });

  // The launcher icon: the game's own ship when it flies one, else the
  // scaffold's Duke (lib/app-icon.js). Best-effort — a frame this cannot read
  // is a worse icon, not a failed build.
  let appIcon = null;
  try {
    appIcon = writeAppIcon({
      levelData,
      gameDir: GAME_DIR,
      outDir: path.join(buildRoot, "app-icon"),
    });
  } catch (err) {
    console.warn("  icon: " + err.message + "; Duke stays.");
  }

  // 3. Custom BGM
  if (args.flags["skip-bgm"]) {
    console.log("\n[3/4] Skipping BGM download (--skip-bgm).");
  } else {
    console.log("\n[3/4] Downloading custom BGM…");
    try {
      const r = await downloadBgmForLevel(
        levelData,
        path.join(wwwRoot, "assets", "custom-bgm"),
        path.join(GAME_DIR, "assets", "custom-bgm"),
      );
      console.log("  bgm files: " + r.downloaded);
    } catch (err) {
      console.warn("  BGM download failed (non-fatal): " + err.message);
    }
  }

  if (args.flags["stage-only"]) {
    console.log("\n--stage-only: www staged at " + wwwRoot);
    return;
  }

  // 4. Platform builds
  console.log("\n[4/4] Platform builds…");
  const results = {};
  const rebrandedConfig = rebrandConfigXml(
    path.join(SCAFFOLD_ROOT, "config.xml"),
    appTitle,
    packageId,
    undefined,
    args.flags["build-number"],
  );
  for (const p of platforms) {
    console.log("\n--- " + p.toUpperCase() + " ---");
    try {
      if (p === "linux" || p === "windows" || p === "mac") {
        results[p] = await buildDenoDesktop({
          scaffoldRoot: SCAFFOLD_ROOT,
          wwwRoot,
          buildRoot,
          slug: slug,
          packageId: packageId,
          platform: p,
          winArch: winArch,
          macArch: macArch,
          linuxArch: linuxArch,
          iconDir: appIcon ? appIcon.dir : null,
        });
      } else {
        results[p] = await buildCordova({
          scaffoldRoot: SCAFFOLD_ROOT,
          wwwRoot,
          buildRoot,
          levelName,
          packageId,
          slug,
          platform: p,
          configXml: rebrandedConfig,
          iconDir: appIcon ? appIcon.dir : null,
          projectOnly,
          appUpdatePlugin: !!apkFeed,
        });
      }
    } catch (err) {
      console.error(p + " build failed: " + err.message);
      process.exitCode = 1;
    }
  }

  // Rebranded manifest for reference (shell links ./phaser-game.html).
  try {
    const m = rebrandManifestJson(
      path.join(SCAFFOLD_ROOT, "manifest.json"),
      appTitle,
    );
    fs.writeFileSync(
      path.join(wwwRoot, "manifest.json"),
      JSON.stringify(m, null, 2),
    );
  } catch (_e) { /* manifest optional */ }

  // What this run produced, per platform, where the caller can read it.
  //
  // The Deno half (lib/export-build.ts) used to re-derive this by scanning
  // build/<slug>/dist for one hard-coded extension per platform, which broke in
  // both directions. It found NOTHING whenever the builder renamed its output —
  // windows became .msi, mac became a .app directory, ios has no .ipa off a Mac
  // — and reported a finished build as having produced nothing. Widen the scan
  // to "anything in dist" and it finds TOO MUCH instead, because dist is shared
  // by every target for a game: an iOS build would hand back the .exe a Windows
  // build left there last week.
  //
  // Only this process knows which files belong to which target, so write it
  // down. Merged with what is already on disk so building android today does
  // not erase what an ios build recorded yesterday, and the whole thing is
  // best-effort — the scan is still there as a fallback.
  const manifestPath = path.join(buildRoot, "artifacts.json");
  try {
    let manifest = {};
    if (fs.existsSync(manifestPath)) {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) || {};
    }
    for (const p of Object.keys(results)) {
      manifest[p] = results[p].artifacts || [];
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  } catch (err) {
    console.warn("Could not record artifacts.json: " + err.message);
  }

  console.log("\nDone. Artifacts:");
  for (const p of Object.keys(results)) {
    for (const a of (results[p].artifacts || [])) {
      console.log("  " + p + "  " + a);
    }
  }
}

// A browser game that is already a build (an eShop "web" entry): no level, no
// atlas, no BGM — www/ is the build itself, opened at its own entry page, plus
// the controller page the phone shows while the game is on a monitor.
async function buildWebApp(o) {
  const slug = slugify(o.levelName);
  const packageId = o.args.flags["package-id"] || packageIdFor(o.levelName);
  const buildRoot = path.resolve(
    o.args.flags.out || path.join(CMG_ROOT, "build", slug),
  );
  const wwwRoot = path.join(buildRoot, "www");
  console.log("Web build: " + o.levelName);
  console.log("Slug     : " + slug);
  console.log("Package  : " + packageId);
  console.log("Source   : " + o.webDir);
  console.log("Entry    : " + o.entry);
  console.log("Pad      : " + o.padLayout);
  console.log("Build    : " + buildRoot);

  console.log("\n[1/2] Staging www/ from the web build…");
  stageWebDir({ srcDir: o.webDir, wwwRoot, entry: o.entry });
  stageSecondScreen({
    cmgRoot: CMG_ROOT,
    wwwRoot,
    layout: o.padLayout,
    entry: o.entry,
    title: o.levelName,
  });
  if (o.args.flags["stage-only"]) {
    console.log("\n--stage-only: www staged at " + wwwRoot);
    return;
  }

  console.log("\n[2/2] Platform builds…");
  const results = {};
  const configXml = rebrandConfigXml(
    path.join(SCAFFOLD_ROOT, "config.xml"),
    o.levelName,
    packageId,
    o.entry,
    o.args.flags["build-number"],
  );
  for (const p of o.platforms) {
    console.log("\n--- " + p.toUpperCase() + " ---");
    try {
      results[p] = await buildCordova({
        scaffoldRoot: SCAFFOLD_ROOT,
        wwwRoot,
        buildRoot,
        levelName: o.levelName,
        packageId,
        slug,
        platform: p,
        configXml,
        iconDir: null,
        entry: o.entry,
        projectOnly: !!o.args.flags["project-only"],
      });
    } catch (err) {
      console.error(p + " build failed: " + err.message);
      process.exitCode = 1;
    }
  }
  writeArtifacts(buildRoot, results);
}

function writeArtifacts(buildRoot, results) {
  const manifestPath = path.join(buildRoot, "artifacts.json");
  try {
    let manifest = {};
    if (fs.existsSync(manifestPath)) {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) || {};
    }
    for (const p of Object.keys(results)) {
      manifest[p] = results[p].artifacts || [];
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  } catch (err) {
    console.warn("Could not record artifacts.json: " + err.message);
  }
  console.log("\nDone. Artifacts:");
  for (const p of Object.keys(results)) {
    for (const a of (results[p].artifacts || [])) {
      console.log("  " + p + "  " + a);
    }
  }
}

main().catch(function (err) {
  console.error("FATAL:", (err && err.stack) || err);
  process.exit(1);
});
