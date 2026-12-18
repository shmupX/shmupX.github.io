#!/usr/bin/env node
"use strict";

// Writes the APK feed an app built with --apk-feed reads: a small JSON beside
// the APK on its GitHub release (.github/workflows/level-release.yml runs
// this after the build).
//
//   node packages/shmup-harbor/tools/build-level/apk-feed.js <apk> \
//     --url <where the APK downloads from> \
//     [--release-page <the release's page>] [--out <apk>.json]
//
// The app (lib/app-updater-client.js) compares versionCode with its own,
// shows the changelog on the update screen, downloads `url`, checks `size`
// and `sha256`, and compares `signer` with its own signing certificate:
// Android installs an update only over an app signed by the same key, so a
// different signer means a fresh install and the screen says so before
// anything downloads.
//
// Reads the APK with the Android SDK's own tools (aapt2, apksigner from the
// newest build-tools under $ANDROID_HOME) and the changelog from git log.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync, spawnSync } = require("child_process");

// What the game in an APK is made of, for the changelog.
const GAME_PATHS = [
  "static/games/2028-ai",
  "packages/shmup-harbor/tools/build-level",
];

function parse(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) out.flags[a.slice(2)] = argv[++i];
    else out._.push(a);
  }
  return out;
}

function buildTool(name) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error("ANDROID_HOME is not set");
  const dir = path.join(sdk, "build-tools");
  const versions = fs.readdirSync(dir).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  for (const v of versions.reverse()) {
    const p = path.join(dir, v, name);
    if (fs.existsSync(p)) return p;
  }
  throw new Error(name + " not found under " + dir);
}

function badging(apk) {
  const text = execFileSync(buildTool("aapt2"), ["dump", "badging", apk], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const line = text.split("\n").find((l) => l.startsWith("package:")) || "";
  const get = (k) => {
    const m = line.match(new RegExp(k + "='([^']*)'"));
    return m ? m[1] : null;
  };
  const label = (text.match(/^application-label:'([^']*)'/m) || [])[1] || null;
  return {
    packageName: get("name"),
    versionCode: Number(get("versionCode")),
    versionName: get("versionName"),
    label,
  };
}

function signer(apk) {
  // apksigner labels the line "Signer #1 …" or, for v3.1 key rotation,
  // "Signer (minSdkVersion=…) …", so match on the digest itself.
  const res = spawnSync(buildTool("apksigner"), ["verify", "--print-certs", apk], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const text = (res.stdout || "") + "\n" + (res.stderr || "");
  const m = text.match(/certificate SHA-256 digest:\s*([0-9a-f]{64})/i);
  if (m) return m[1].toLowerCase();
  console.error(
    "apk-feed: could not read the signing certificate (apksigner exit " + res.status + "):\n" +
      text.trim().split("\n").slice(0, 8).join("\n"),
  );
  return null;
}

function changelog() {
  try {
    const raw = execFileSync(
      "git",
      ["log", "-n", "30", "--format=%h%x1f%cI%x1f%B%x1e", "--", ...GAME_PATHS],
      { encoding: "utf8" },
    );
    return raw.split("\x1e").map((r) => r.trim()).filter(Boolean).map((r) => {
      const [sha, date, message = ""] = r.split("\x1f");
      const [subject, ...rest] = message.split("\n");
      const body = rest
        .filter((l) => !/^(Co-Authored-By|Signed-off-by):/i.test(l.trim()))
        .join("\n")
        .trim();
      return { sha, date, subject: subject.trim(), body };
    }).filter((c) => c.subject && !/^(Merge |Revert ")/.test(c.subject)).slice(0, 20);
  } catch (err) {
    console.warn("apk-feed: no changelog: " + err.message);
    return [];
  }
}

function main() {
  const args = parse(process.argv.slice(2));
  const apk = args._[0];
  if (!apk || !args.flags.url) {
    console.error("Usage: node apk-feed.js <apk> --url <download url> [--release-page <url>] [--out <file>]");
    process.exit(2);
  }
  const bytes = fs.readFileSync(apk);
  const info = badging(apk);
  if (!info.packageName || !info.versionCode) throw new Error("could not read the APK's package and versionCode");
  const feed = {
    packageName: info.packageName,
    versionCode: info.versionCode,
    versionName: info.versionName,
    label: info.label,
    url: args.flags.url,
    releasePage: args.flags["release-page"] || null,
    size: bytes.length,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    signer: signer(apk),
    builtAt: new Date().toISOString(),
    commit: process.env.GITHUB_SHA || null,
    changelog: changelog(),
  };
  const out = args.flags.out || apk + ".json";
  fs.writeFileSync(out, JSON.stringify(feed, null, 2) + "\n");
  console.log("apk-feed: " + out + ": " + feed.packageName + " " + feed.versionCode +
    ", " + (feed.size / 1048576).toFixed(1) + " MB, signer " + (feed.signer || "?").slice(0, 16) +
    "…, " + feed.changelog.length + " changes");
}

main();
