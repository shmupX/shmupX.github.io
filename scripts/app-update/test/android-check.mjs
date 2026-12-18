// deno-lint-ignore-file -- runs under Node (Playwright, adb), with browser globals.
// For .github/workflows/app-update-test.yml, inside a running Android
// emulator: installs build A, offers it build B through the APK feed, and
// walks the update screen and Android's own installer, saving a picture of
// each step.
//
//   node scripts/app-update/test/android-check.mjs <package> <a.apk> <b.apk> <b.apk.json> <shots dir>
//
// Both APKs come from the same runner, so they share its debug key, which is
// what lets B install over A in place. A was built with
//   --apk-feed file:///data/user/0/<package>/files/feed.json
// so the feed and B's APK are files this script puts in the app's own
// storage. A first pass gives the feed a different signer, which must stop
// at "needs a fresh install" without downloading anything.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [pkg, apkA, apkB, feedPath, shots] = process.argv.slice(2);
fs.mkdirSync(shots, { recursive: true });
const FILES = "/data/user/0/" + pkg + "/files";
let failures = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  console.log((ok ? "ok   " : "FAIL ") + what);
  if (!ok) failures++;
}
function adb(...args) {
  return execFileSync("adb", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}
function sh(cmd) {
  return adb("shell", cmd);
}
function shot(name) {
  const png = execFileSync("adb", ["exec-out", "screencap", "-p"], {
    maxBuffer: 64 * 1024 * 1024,
  });
  fs.writeFileSync(path.join(shots, name + ".png"), png);
}
function versionCode() {
  const m = sh("dumpsys package " + pkg).match(/versionCode=(\d+)/);
  return m ? Number(m[1]) : null;
}
// Into the app's own files/ (run-as works on a debug build).
function putFile(local, name) {
  adb("push", local, "/data/local/tmp/" + name);
  sh("run-as " + pkg + " mkdir -p files");
  sh(
    "cat /data/local/tmp/" + name + " | run-as " + pkg +
      " sh -c 'cat > files/" + name + "'",
  );
}

// ---- the page inside the app, over the WebView's DevTools socket -----------
let ws = null;
let nextId = 1;
const waiting = new Map();
async function connect() {
  if (ws && ws.readyState === 1) return;
  for (let i = 0; i < 60; i++) {
    try {
      const pid = sh("pidof " + pkg).trim();
      const unix = sh("cat /proc/net/unix");
      const m = unix.match(
        new RegExp("@(webview_devtools_remote_" + pid + ")\\b"),
      );
      if (pid && m) {
        adb("forward", "tcp:9333", "localabstract:" + m[1]);
        const list = await (await fetch("http://127.0.0.1:9333/json/list"))
          .json();
        const page = list.find((p) => /phaser-game\.html/.test(p.url));
        if (page) {
          ws = new WebSocket(page.webSocketDebuggerUrl);
          await new Promise((res, rej) => {
            ws.onopen = res;
            ws.onerror = rej;
          });
          ws.onmessage = (e) => {
            const msg = JSON.parse(e.data);
            if (msg.id && waiting.has(msg.id)) {
              waiting.get(msg.id)(msg);
              waiting.delete(msg.id);
            }
          };
          return;
        }
      }
    } catch { /* not up yet */ }
    await sleep(1000);
  }
  throw new Error("no DevTools socket for " + pkg);
}
async function js(expr) {
  await connect();
  const id = nextId++;
  const p = new Promise((res) => waiting.set(id, res));
  ws.send(
    JSON.stringify({
      id,
      method: "Runtime.evaluate",
      params: { expression: expr, awaitPromise: true, returnByValue: true },
    }),
  );
  const msg = await p;
  if (msg.result && msg.result.exceptionDetails) {
    throw new Error(JSON.stringify(msg.result.exceptionDetails));
  }
  return msg.result && msg.result.result ? msg.result.result.value : undefined;
}
async function until(expr, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (await js(expr)) return true;
    } catch {
      ws = null;
    }
    await sleep(500);
  }
  console.log("  timed out waiting for " + what);
  return false;
}
const SCREEN =
  "(document.getElementById('app-update-screen')||{}).innerText||''";

// ---- Android's own installer prompt -----------------------------------------------
async function tapSystemButton(labels, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      sh("uiautomator dump /sdcard/ui.xml");
      const xml = sh("cat /sdcard/ui.xml");
      for (const label of labels) {
        const re = new RegExp(
          'text="' + label +
            '"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"',
          "i",
        );
        const m = xml.match(re);
        if (m) {
          const x = (Number(m[1]) + Number(m[3])) >> 1;
          const y = (Number(m[2]) + Number(m[4])) >> 1;
          shot("5-android-prompt");
          sh("input tap " + x + " " + y);
          return label;
        }
      }
    } catch { /* dialog still coming */ }
    await sleep(1000);
  }
  return null;
}

// ---- the run ---------------------------------------------------------------------
const feed = JSON.parse(fs.readFileSync(feedPath, "utf8"));
adb("install", "-r", apkA);
const before = versionCode();
console.log(
  "installed A: versionCode " + before + "; offering B: " + feed.versionCode,
);
check(feed.versionCode > before, "B's versionCode is higher than A's");
sh("appops set " + pkg + " REQUEST_INSTALL_PACKAGES allow");
putFile(apkB, "b.apk");

const local = { ...feed, url: "file://" + FILES + "/b.apk" };
fs.writeFileSync(
  "/tmp/feed-wrong-key.json",
  JSON.stringify({ ...local, signer: "00".repeat(32) }),
);
fs.writeFileSync("/tmp/feed.json", JSON.stringify(local));

// 1. a build signed with another key
putFile("/tmp/feed-wrong-key.json", "feed.json");
sh("monkey -p " + pkg + " -c android.intent.category.LAUNCHER 1");
check(
  await until(
    SCREEN + ".includes('Update available')",
    120000,
    "the update screen",
  ),
  "A offers B on its update screen",
);
await sleep(800);
shot("1-android-available");
await js("document.querySelector('#app-update-screen .install').click()");
check(
  await until(
    SCREEN + ".includes('needs a fresh install')",
    10000,
    "fresh install",
  ),
  "a different signer asks for a fresh install",
);
shot("2-android-different-key");

// 2. the real one
putFile("/tmp/feed.json", "feed.json");
await js(
  "localStorage.removeItem('appUpdate:later'); window.__appUpdateCheckNow()",
);
check(
  await until(
    SCREEN + ".includes('Update available')",
    30000,
    "the offer again",
  ),
  "same signer: offered again",
);
await js("document.querySelector('#app-update-screen .install').click()");
await sleep(300);
shot("3-android-downloading");
check(
  await until(
    SCREEN + ".includes('Installing the update')",
    60000,
    "installing",
  ),
  "downloaded, checked and handed to Android",
);
await sleep(500);
shot("4-android-installing");
const tapped = await tapSystemButton(
  ["Update", "Install", "UPDATE", "INSTALL"],
  60000,
);
check(!!tapped, "Android's update prompt came up (tapped " + tapped + ")");

let after = before;
for (let i = 0; i < 90 && after === before; i++) {
  await sleep(1000);
  after = versionCode();
}
check(
  after === feed.versionCode,
  "B installed in place: versionCode " + before + " -> " + after,
);
shot("6-android-after-install");

// 3. B starts, keeps its data, and has nothing newer to offer
ws = null;
sh("monkey -p " + pkg + " -c android.intent.category.LAUNCHER 1");
await sleep(15000);
let st = null;
try {
  st = await js("JSON.stringify(window.__APP_UPDATE_STATE__)");
} catch { /* */ }
console.log("  B's update state: " + st);
check(
  await until(
    "!!(window.__PHASER_4_GAME__ && window.__PHASER_4_GAME__.isBooted)",
    60000,
    "B's game",
  ),
  "B starts its game",
);
check(
  !(await js(SCREEN + ".includes('Update available')")),
  "B does not offer itself again",
);
shot("7-android-b-running");

console.log(failures ? failures + " check(s) failed" : "all checks passed");
process.exit(failures ? 1 : 0);
