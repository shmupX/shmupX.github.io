"use strict";

// Compiles the staged www/ into an installable Cordova app (android apk / ios
// project). Project scaffolding (hooks, res, icons, plugins) is sourced from the
// tool's vendored scaffold/ dir — see tools/build-level/scaffold — not an
// external checkout.

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { applyAppIcon } = require("./app-icon");

function copyFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}
function copyDir(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}
function run(cmd, args, opts) {
  console.log("$ " + cmd + " " + args.join(" "));
  const r = spawnSync(
    cmd,
    args,
    Object.assign(
      { stdio: "inherit", shell: process.platform === "win32" },
      opts || {},
    ),
  );
  if (r.status !== 0) throw new Error(cmd + " exited " + r.status);
}

// Gradle skips .kt sources without a word when the Kotlin plugin is off, and
// the APK still builds — it just lacks every plugin class, and the one that
// loads at startup (second-screen) takes the app down the moment it opens.
// Fail here, where the reason can be said, instead of on the phone.
function assertKotlinCompiles(androidRoot) {
  function hasKotlin(dir) {
    if (!fs.existsSync(dir)) return false;
    return fs.readdirSync(dir, { withFileTypes: true }).some(function (e) {
      if (e.isDirectory()) return hasKotlin(path.join(dir, e.name));
      return e.isFile() && e.name.endsWith(".kt");
    });
  }
  if (!hasKotlin(path.join(androidRoot, "app", "src", "main", "java"))) return;
  const config = JSON.parse(
    fs.readFileSync(path.join(androidRoot, "cdv-gradle-config.json"), "utf8"),
  );
  if (!config.IS_GRADLE_PLUGIN_KOTLIN_ENABLED) {
    throw new Error(
      "android: the plugins' Kotlin sources would not be compiled — " +
        'config.xml needs <preference name="GradlePluginKotlinEnabled" ' +
        'value="true" /> (see scaffold/config.xml).',
    );
  }
}

// SpriteShareActivity loads file:///android_asset/www/sprite-share/
// sprite-picker.html. Every APK up to RC0.121526 shipped without that folder
// (the plugin put it there as resource-files, and a later `cordova prepare`
// deleted them), so sharing a picture to the app opened the activity and
// stopped at "Failed to load the Sprite Share UI." Nothing in the build
// noticed. Now it does, before Gradle runs.
const SPRITE_SHARE_UI = [
  "sprite-picker.html",
  "sprite-picker.css",
  "sprite-picker-app.js",
  "sprite-detect.js",
];
function assertSpriteShareUi(androidRoot) {
  const pluginJava = path.join(
    androidRoot, "app", "src", "main", "java", "com", "easierbycode", "spriteshare",
  );
  if (!fs.existsSync(pluginJava)) return; // plugin not in this build
  const dir = path.join(androidRoot, "app", "src", "main", "assets", "www", "sprite-share");
  const missing = SPRITE_SHARE_UI.filter(function (f) {
    return !fs.existsSync(path.join(dir, f));
  });
  if (missing.length) {
    throw new Error(
      "android: Sprite Share's picker UI is missing from the APK's assets (" +
        missing.join(", ") + " under " + dir + "); sharing an image to the " +
        "app would show \"Failed to load the Sprite Share UI.\"",
    );
  }
}

// ------------------------------------------------------------------- iOS

// Compile the staged Xcode project and wrap the result as an .ipa.
//
// `cordova prepare ios` is as far as the build used to go, on every host
// including a Mac — so "EXPORT IOS APP" produced a project and nothing else,
// and because nothing was written to dist/ the caller could not tell that from
// a build that had produced an app. On a Mac there is no reason to stop there.
//
// Signing is switched OFF rather than attempted. The alternative is to demand
// an Apple developer account and a provisioning profile before the button does
// anything at all, and the point of this pipeline is that you press one button
// and get a file. An unsigned .ipa is what every sideloading route
// (AltStore, Sideloadly, TrollStore) re-signs anyway, and someone who does have
// a team can open the project and archive it the usual way.
//
// Returns the .ipa path, or null when this host cannot compile one — a missing
// or unusable Xcode is not a build failure, it just means the project is the
// artifact.
function buildIosIpa(iosRoot, buildRoot, outDir, slug) {
  if (process.platform !== "darwin") {
    console.log(
      "iOS: not a Mac, so the build stops at the Xcode project — only " +
        "xcodebuild can compile one.",
    );
    return null;
  }
  // The scheme is named for the app, and cordova writes it into the WORKSPACE
  // (platforms/ios/<App>.xcworkspace/xcshareddata/xcschemes), not the project —
  // so the workspace is what xcodebuild has to be pointed at. Read the name off
  // disk instead of re-deriving it: cordova has already applied its own rules
  // to the level name, and a second guess here would drift from them.
  const workspace = fs.readdirSync(iosRoot).find(function (n) {
    return n.endsWith(".xcworkspace");
  });
  if (!workspace) {
    console.warn("iOS: no .xcworkspace under " + iosRoot + " to build.");
    return null;
  }
  const scheme = workspace.replace(/\.xcworkspace$/, "");
  const derived = path.join(buildRoot, "ios-derived");
  fs.rmSync(derived, { recursive: true, force: true });
  try {
    run("xcodebuild", [
      "-workspace",
      path.join(iosRoot, workspace),
      "-scheme",
      scheme,
      "-configuration",
      "Debug",
      "-sdk",
      "iphoneos",
      "-derivedDataPath",
      derived,
      "CODE_SIGN_IDENTITY=",
      "CODE_SIGNING_REQUIRED=NO",
      "CODE_SIGNING_ALLOWED=NO",
      "CODE_SIGN_ENTITLEMENTS=",
      "build",
    ]);
  } catch (err) {
    // Xcode absent, its licence unaccepted, or the project genuinely does not
    // compile. The project is still on disk and still worth handing back, so
    // say why and fall back rather than failing the export.
    console.warn("iOS: xcodebuild failed (" + err.message + ").");
    return null;
  }
  const products = path.join(derived, "Build", "Products", "Debug-iphoneos");
  const app = fs.existsSync(products) &&
    fs.readdirSync(products).find(function (n) {
      return n.endsWith(".app");
    });
  if (!app) {
    console.warn("iOS: xcodebuild wrote no .app under " + products + ".");
    return null;
  }
  // An .ipa is a zip of a Payload/ directory holding the .app — a bare .app is
  // not installable by anything. `cp -R` rather than a JS copy so the bundle's
  // modes and symlinks survive; both it and `zip` ship with macOS, which is the
  // only place this runs.
  const stage = path.join(buildRoot, "ios-ipa");
  fs.rmSync(stage, { recursive: true, force: true });
  const payload = path.join(stage, "Payload");
  fs.mkdirSync(payload, { recursive: true });
  run("cp", ["-R", path.join(products, app), path.join(payload, app)]);
  const ipa = path.join(outDir, slug + ".ipa");
  fs.rmSync(ipa, { force: true });
  run("zip", ["-qry", ipa, "Payload"], { cwd: stage });
  fs.rmSync(stage, { recursive: true, force: true });
  console.log("iOS: unsigned .ipa at " + ipa);
  return ipa;
}

async function buildCordova(opts) {
  const {
    scaffoldRoot,
    wwwRoot,
    buildRoot,
    levelName,
    packageId,
    slug,
    platform,
    configXml,
    iconDir,
    // Stage the native project and stop before compiling it (--project-only).
    // For a compiler this host does not run: the TestFlight workflow
    // (.github/workflows/ios-publish.yml) takes the Xcode project from here and
    // archives it itself, under a signing identity this tool never holds.
    projectOnly,
    // The APK update screen's native half (--apk-feed):
    // scaffold/plugins/cordova-plugin-app-update.
    appUpdatePlugin,
  } = opts;
  // The page the app opens — and so the one that needs cordova.js.
  const entry = opts.entry || "phaser-game.html";
  if (platform !== "android" && platform !== "ios") {
    throw new Error("Unsupported cordova platform: " + platform);
  }

  const cordovaDir = path.join(buildRoot, "cordova");
  fs.mkdirSync(path.dirname(cordovaDir), { recursive: true });

  if (fs.existsSync(cordovaDir)) {
    fs.rmSync(cordovaDir, { recursive: true, force: true });
  }
  run("cordova", ["create", cordovaDir, packageId, levelName]);

  fs.writeFileSync(path.join(cordovaDir, "config.xml"), configXml);
  copyDir(path.join(scaffoldRoot, "hooks"), path.join(cordovaDir, "hooks"));
  copyDir(path.join(scaffoldRoot, "res"), path.join(cordovaDir, "res"));
  copyDir(path.join(scaffoldRoot, "icons"), path.join(cordovaDir, "icons"));
  // The game's own ship over the scaffold's Duke, when lib/app-icon.js cut one.
  if (applyAppIcon(iconDir, cordovaDir)) {
    console.log("  icon: the game's own ship (" + iconDir + ")");
  }

  const dstWww = path.join(cordovaDir, "www");
  if (fs.existsSync(dstWww)) fs.rmSync(dstWww, { recursive: true, force: true });
  copyDir(wwwRoot, dstWww);

  // Inject cordova.js into the shell so plugins are available. The path is
  // relative to the page, which for a web build may sit in a subdirectory.
  const htmlPath = path.join(dstWww, entry);
  let html = fs.readFileSync(htmlPath, "utf8");
  if (html.indexOf("cordova.js\"") === -1) {
    const depth = entry.split("/").length - 1;
    const src = "../".repeat(depth) + "cordova.js";
    html = html.replace(/<\/head>/, '<script src="' + src + '"></script>\n</head>');
    fs.writeFileSync(htmlPath, html);
  }

  const platformArg = platform === "android" ? "android@14.0.1" : "ios@7.1.1";
  run("cordova", ["platform", "add", platformArg], { cwd: cordovaDir });

  if (platform === "android") {
    // The phone as the controller while the game is on an external display
    // (Pixel Desktop mode, a USB-C monitor): the plugin reads
    // www/second-screen.json, which lib/second-screen.js staged.
    const androidPlugins = ["cordova-plugin-sprite-share", "cordova-plugin-second-screen"];
    // Downloads a newer APK with live progress and hands it to Android's
    // installer (lib/app-updater-client.js drives it from the update screen).
    if (appUpdatePlugin) androidPlugins.push("cordova-plugin-app-update");
    for (const name of androidPlugins) {
      const plug = path.join(scaffoldRoot, "plugins", name);
      if (fs.existsSync(plug)) {
        run("cordova", ["plugin", "add", plug, "--nosave"], { cwd: cordovaDir });
      }
    }
  } else {
    const plug = path.join(scaffoldRoot, "plugins", "cordova-plugin-ios-haptics");
    if (fs.existsSync(plug)) {
      run("cordova", ["plugin", "add", plug, "--nosave"], { cwd: cordovaDir });
    }
  }

  if (projectOnly) {
    // `cordova prepare` is what lays www/, config.xml and the plugins into the
    // native project; `platform add` above already ran one, and a second is
    // cheap insurance that the project reflects everything staged since.
    run("cordova", ["prepare", platform], { cwd: cordovaDir });
    if (platform === "android") {
      assertSpriteShareUi(path.join(cordovaDir, "platforms", "android"));
    }
    const projectRoot = path.join(cordovaDir, "platforms", platform);
    console.log(
      platform + ": --project-only, the native project is at " + projectRoot,
    );
    return { artifacts: [projectRoot] };
  }

  if (platform === "android") {
    assertKotlinCompiles(path.join(cordovaDir, "platforms", "android"));
    assertSpriteShareUi(path.join(cordovaDir, "platforms", "android"));
    run("cordova", ["compile", "android", "--debug", "--packageType=apk"], {
      cwd: cordovaDir,
    });
  } else {
    run("cordova", ["prepare", "ios"], { cwd: cordovaDir });
  }

  const outDir = path.join(buildRoot, "dist");
  fs.mkdirSync(outDir, { recursive: true });
  const artifacts = [];
  if (platform === "android") {
    const apkRoot = path.join(
      cordovaDir,
      "platforms/android/app/build/outputs/apk",
    );
    (function findApks(dir) {
      if (!fs.existsSync(dir)) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        // "._app-debug.apk" ends with .apk like the real thing, so an
        // unfiltered walk copies macOS's 4 KB fork into dist/ and reports it
        // as a built app alongside — or instead of — the APK.
        if (e.name.startsWith("._")) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) findApks(full);
        else if (e.isFile() && full.endsWith(".apk")) {
          const dst = path.join(outDir, slug + "-" + e.name);
          copyFile(full, dst);
          artifacts.push(dst);
        }
      }
    })(apkRoot);
  } else {
    // The .ipa when this host could compile one, the Xcode project when it
    // could not. Either way something real goes back: an empty artifact list
    // is what let a build that stopped at a project be reported as a finished
    // app (see findArtifacts in lib/export-build.ts).
    const iosRoot = path.join(cordovaDir, "platforms/ios");
    const ipa = buildIosIpa(iosRoot, buildRoot, outDir, slug);
    artifacts.push(ipa || iosRoot);
  }
  return { artifacts };
}

module.exports = { buildCordova, assertSpriteShareUi };
