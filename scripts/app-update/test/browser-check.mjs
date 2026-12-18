// deno-lint-ignore-file -- runs under Node (Playwright, adb), with browser globals.
// For .github/workflows/app-update-test.yml: plays the staged app in a phone-
// sized Chromium and walks the update screen, saving a picture of each step.
//
//   node scripts/app-update/test/browser-check.mjs <base url> <shots dir>
//
// <base url>/files/phaser-game.html is an app built with --update-channel
// pointing at <base url>/channel/manifest.json (one build newer, made by
// make-channel.ts). <base url>/apk/phaser-game.html is the same app built
// with --apk-feed and no channel; window.AppUpdate is stood in for here, so
// this checks the screen and the steps, not Android's installer (the
// emulator job does that).

import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const [base, shots] = process.argv.slice(2);
fs.mkdirSync(shots, { recursive: true });
const phone = {
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};
const browser = await chromium.launch({
  args: [
    "--use-gl=swiftshader",
    "--enable-unsafe-swiftshader",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
let failures = 0;

function check(ok, what) {
  console.log((ok ? "ok   " : "FAIL ") + what);
  if (!ok) failures++;
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(shots, name + ".png") });
}

async function screenText(page) {
  return page.evaluate(() => {
    const el = document.getElementById("app-update-screen");
    return el ? el.innerText : "";
  });
}

// ---- files: Install --------------------------------------------------------
{
  const ctx = await browser.newContext(phone);
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (/app-update/.test(m.text())) console.log("  [page] " + m.text());
  });
  const cdp = await ctx.newCDPSession(page);
  await page.goto(base + "/files/phaser-game.html");
  await page.waitForSelector("#app-update-screen .install", { timeout: 90000 });
  await page.waitForTimeout(600);
  const text = await screenText(page);
  check(/Update available/.test(text), "files: the screen offers the update");
  check(
    /Boss entrances shimmer on every stage/.test(text),
    "files: newest change is the headline",
  );
  check(
    /fades to the normal shadow/.test(text) && !/Co-Authored-By/.test(text),
    "files: summary without trailers",
  );
  check(
    /Agent Hazey/.test(text) && /older phones/.test(text),
    "files: highlights listed",
  );
  check(
    !/Merge pull request/.test(text) &&
      !/Already in the installed build/.test(text),
    "files: merges and older changes left out",
  );
  check(/3\.\d MB/.test(text), "files: update size shown");
  check(
    await page.evaluate(() =>
      window.__PHASER_4_GAME__ && window.__PHASER_4_GAME__.isPaused === true
    ),
    "files: game paused behind the screen",
  );
  await shot(page, "1-files-available");

  // A slow connection, so the bar has time to move.
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 40,
    downloadThroughput: 600 * 1024,
    uploadThroughput: 100 * 1024,
  });
  await page.click("#app-update-screen .install");
  await page.waitForFunction(() =>
    /Downloading the update/.test(
      document.getElementById("app-update-screen").innerText,
    )
  );
  await page.waitForTimeout(2500);
  const mid = await screenText(page);
  check(
    /\d(\.\d)? MB of 3\.\d MB/.test(mid) || /KB of 3\.\d MB/.test(mid),
    "files: live byte count while downloading",
  );
  await shot(page, "2-files-downloading");
  await page.waitForFunction(
    () =>
      /Installing the update/.test(
        document.getElementById("app-update-screen")?.innerText || "",
      ),
    null,
    { timeout: 60000 },
  );
  await shot(page, "3-files-installing");
  // The page reloads itself; poll across the reload.
  let st = null;
  for (let i = 0; i < 120 && !(st && /^test/.test(st.running || "")); i++) {
    await page.waitForTimeout(500);
    try {
      st = await page.evaluate(() => window.__APP_UPDATE_STATE__ || null);
    } catch {
      st = null;
    }
  }
  st = st || {};
  check(
    /^test/.test(st.running || ""),
    "files: after the restart the app runs the new build (" + st.running + ")",
  );
  await page.waitForTimeout(4000);
  await shot(page, "4-files-restarted");
  await ctx.close();
}

// ---- files: Later ------------------------------------------------------------
{
  const ctx = await browser.newContext(phone);
  const page = await ctx.newPage();
  await page.goto(base + "/files/phaser-game.html");
  await page.waitForSelector("#app-update-screen .later", { timeout: 90000 });
  await page.click("#app-update-screen .later");
  await page.waitForFunction(
    () => !document.getElementById("app-update-screen"),
    null,
    { timeout: 5000 },
  );
  check(
    await page.evaluate(() => window.__PHASER_4_GAME__.isPaused === false),
    "later: the game resumes",
  );
  await page.waitForFunction(
    () => /downloaded/.test(window.__APP_UPDATE_STATE__.lastResult || ""),
    null,
    { timeout: 60000 },
  );
  check(
    true,
    "later: the update still downloads in the background for the next launch",
  );
  await ctx.close();
}

// ---- APK, with window.AppUpdate stood in for ------------------------------
async function apkPage(feedPatch, name) {
  const ctx = await browser.newContext(phone);
  await ctx.addInitScript((patch) => {
    const feed = Object.assign({
      packageName: "com.easierbycode.foo",
      versionCode: 29999999,
      versionName: "1.0.0",
      url: "https://example.invalid/foo.apk",
      releasePage: "https://example.invalid/release",
      size: 47 * 1048576,
      sha256: "",
      signer: "aa11",
      builtAt: new Date(Date.now() + 3600e3).toISOString(),
      changelog: [
        {
          sha: "a",
          date: new Date(Date.now() + 3600e3).toISOString(),
          subject: "Android update screen",
          body:
            "New builds now arrive with a changelog and a live progress bar.",
        },
        {
          sha: "b",
          date: new Date(Date.now() + 1800e3).toISOString(),
          subject: "Sprite Share opens again",
          body: "",
        },
      ],
    }, patch);
    window.__auCalls = [];
    window.cordova = {};
    window.AppUpdate = {
      available: true,
      info: () =>
        Promise.resolve({
          packageName: "com.easierbycode.foo",
          versionCode: 10000,
          versionName: "1.0.0",
          signer: "aa11",
          canInstall: true,
        }),
      fetchText: () => Promise.resolve(JSON.stringify(feed)),
      download: (url, sha, size, onProgress) =>
        new Promise((resolve) => {
          window.__auCalls.push("download");
          let done = 0;
          const t = setInterval(() => {
            done = Math.min(size, done + size / 40);
            onProgress({ done, total: size });
            if (done >= size) {
              clearInterval(t);
              resolve({
                path: "/cache/app-update/update.apk",
                size,
                sha256: "x",
              });
            }
          }, 100);
        }),
      inspect: () =>
        Promise.resolve({
          packageName: feed.packageName,
          versionCode: feed.versionCode,
          signer: feed.signer,
        }),
      install: (p, onStatus) => {
        window.__auCalls.push("install");
        setTimeout(() => onStatus({ status: "pending_user_action" }), 300);
        return Promise.resolve({ session: 1 });
      },
      openInstallSettings: () => Promise.resolve(),
      openUrl: (u) => {
        window.__auCalls.push("open " + u);
        return Promise.resolve();
      },
    };
    setTimeout(() => document.dispatchEvent(new Event("deviceready")), 50);
  }, feedPatch);
  const page = await ctx.newPage();
  await page.goto(base + "/apk/phaser-game.html");
  await page.waitForSelector("#app-update-screen .install", { timeout: 90000 });
  await page.waitForTimeout(600);
  return { ctx, page };
}

{
  const { ctx, page } = await apkPage({}, "apk");
  const text = await screenText(page);
  check(
    /Update available/.test(text) && /Android update screen/.test(text),
    "apk: newer versionCode offers the update with its changelog",
  );
  check(/47\.0 MB/.test(text), "apk: APK size shown");
  await shot(page, "5-apk-available");
  await page.click("#app-update-screen .install");
  await page.waitForTimeout(1500);
  check(
    /Downloading the update/.test(await screenText(page)),
    "apk: download with progress",
  );
  await shot(page, "6-apk-downloading");
  await page.waitForFunction(() => window.__auCalls.includes("install"), null, {
    timeout: 15000,
  });
  await page.waitForTimeout(600);
  const t2 = await screenText(page);
  check(
    /Installing the update/.test(t2) &&
      /close briefly while Android applies the update/.test(t2),
    "apk: hands it to Android with the close-briefly note",
  );
  await shot(page, "7-apk-installing");
  await ctx.close();
}

{
  const { ctx, page } = await apkPage({ signer: "bb22" }, "apk-key");
  await page.click("#app-update-screen .install");
  await page.waitForTimeout(500);
  const text = await screenText(page);
  check(
    /needs a fresh install/.test(text),
    "apk: a different signing key asks for a fresh install",
  );
  check(
    !(await page.evaluate(() => window.__auCalls.includes("download"))),
    "apk: nothing downloads when the key differs",
  );
  await shot(page, "8-apk-different-key");
  await ctx.close();
}

await browser.close();
console.log(failures ? failures + " check(s) failed" : "all checks passed");
process.exit(failures ? 1 : 0);
