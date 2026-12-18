"use strict";

// The installed app's self-update, build side. An app built with
// --update-channel <url> keeps playing the game it was built with, offline,
// and in the background asks <url> (a small manifest that `deno task build`
// writes on every deploy, scripts/app-update/build-channel.ts) whether the
// game code or its stock assets have changed since. What has changed is
// downloaded once, checked, kept on the device, and played from the NEXT
// launch; anything that goes wrong leaves the app on the files it shipped
// with. lib/app-updater-client.js is the half that runs in the app.
//
// Only the base game moves this way: game.bundle.js, Phaser, the shared
// plugins and assets/. The level the app was built from (foo.json) and its
// own music (assets/custom-bgm/) stay as built, because those come from the
// level record at build time, not from a push to main. Everything native —
// the Cordova shell, its plugins, config.xml, phaser-game.html itself —
// still needs a new APK.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Bumped when the shell gains something a newer channel relies on. A channel
// that names a higher number than the app's is skipped until the app is
// reinstalled.
const UPDATER_SHELL_VERSION = 1;

// The files the channel can replace, by their path inside www/, and where the
// deployed site serves the same file. game.bundle.js is the one exception:
// the app's copy is the site's patched for offline hosting (stage.js
// patchBundleForOffline), so the channel serves its own patched copy. The
// update screen (app-update-screen.js, built from svelte-src/app-update by
// `deno task app-update:screen`) is the other: the site has no use for it,
// so the channel serves it too, and a fix to the screen reaches every app
// that already has it without a new APK.
const CHANNEL_FILES = {
  "game.bundle.js": null,
  "app-update-screen.js": null,
  "lib/phaser.min.js": "/games/2028-ai/lib/phaser.min.js",
  "phaser-global.js": "/phaser-plugins/phaser-global.js",
  "extract-mode.js": "/phaser-plugins/extract-mode.js",
  "gamepad-compatibility-plugin.js": "/gamepad-compatibility-plugin.js",
  "firebase-config.js": "/firebase-config.js",
};
const ASSETS_PREFIX = "assets/";
// The level's own music: built from the level record, never the channel's.
const LEVEL_ONLY_PREFIXES = ["assets/custom-bgm/"];

function isUpdatablePath(p) {
  if (Object.prototype.hasOwnProperty.call(CHANNEL_FILES, p)) return true;
  if (!p.startsWith(ASSETS_PREFIX)) return false;
  if (LEVEL_ONLY_PREFIXES.some((pre) => p.startsWith(pre))) return false;
  // Finder's sidecars never ship (stage.js copyDir skips them too).
  return !path.posix.basename(p).startsWith("._") &&
    path.posix.basename(p) !== ".DS_Store";
}

// Where the deployed site serves a www path, or null for game.bundle.js.
function sitePathFor(p) {
  if (Object.prototype.hasOwnProperty.call(CHANNEL_FILES, p)) return CHANNEL_FILES[p];
  if (p.startsWith(ASSETS_PREFIX)) return "/games/2028-ai/" + p;
  return null;
}

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

// Every file under root, as posix paths relative to it.
function listFiles(root, rel, out) {
  out = out || [];
  rel = rel || "";
  const dir = path.join(root, rel);
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + "/" + e.name : e.name;
    if (e.isDirectory()) listFiles(root, r, out);
    else if (e.isFile()) out.push(r);
  }
  return out;
}

// One line per file, sorted, hashed: the same files give the same version on
// both sides (this tool's www/, the deploy's channel).
function versionOf(files) {
  const lines = Object.keys(files).sort().map((p) => p + " " + files[p].sha256);
  return sha256(Buffer.from(lines.join("\n"))).slice(0, 12);
}

// { path: { sha256, size } } for the updatable files of a staged www/.
function hashUpdatable(wwwRoot) {
  const files = {};
  for (const p of listFiles(wwwRoot).sort()) {
    if (!isUpdatablePath(p)) continue;
    const buf = fs.readFileSync(path.join(wwwRoot, p));
    files[p] = { sha256: sha256(buf), size: buf.length };
  }
  return files;
}

// What the app knows about the files it ships with: written to
// www/app-update.json. `skip` is what this build deliberately left out —
// tone-bank/ when the level plays no Dezaemon soundtrack, the boss themes no
// stage plays — so the app never fetches what it chose not to carry, and
// `trimBgm` the bundle entries stage.js trimStageBgm removed, which the app
// removes again from a new bundle before it plays it.
function bundledManifest(opts) {
  const files = hashUpdatable(opts.wwwRoot);
  return {
    shell: UPDATER_SHELL_VERSION,
    channel: opts.channel,
    version: versionOf(files),
    builtAt: new Date().toISOString(),
    skip: (opts.skip || []).slice().sort(),
    trimBgm: (opts.trimBgm || []).slice().sort(),
    files,
  };
}

module.exports = {
  UPDATER_SHELL_VERSION,
  CHANNEL_FILES,
  isUpdatablePath,
  sitePathFor,
  sha256,
  listFiles,
  versionOf,
  hashUpdatable,
  bundledManifest,
};
