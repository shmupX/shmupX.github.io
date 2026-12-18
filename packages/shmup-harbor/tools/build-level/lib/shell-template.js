"use strict";

// Renders the offline `phaser-game.html` shell that becomes the exported app's
// entry document. It is a static port of the cmg host page routes/games/
// 2028-ai.tsx: same 256x480 canvas fit + portrait-lock behaviour, but with
// relative script srcs (no launcher, no OSD, no cross-origin bridge) so it runs
// self-contained inside a Cordova (https://localhost) or Electron (app://)
// WebView. The name is deliberately `phaser-game.html` so both the Cordova
// `<content src>` default and electron/main.js's hard-coded loadURL find it.

const { RTDB_ROOT } = require("./rtdb-root");
const { FIREBASE_DB_URL } = require("./fetch-level");

// Audio-unlock: route every AudioContext through a resume-on-input wrapper so
// BGM starts after the first tap/key (mobile autoplay policy). Verbatim from the
// host page.
const AUDIO_UNLOCK = `
(function () {
  var ctxs = [];
  var OrigAC = window.AudioContext || window.webkitAudioContext;
  if (!OrigAC) return;
  function Patched() { var c = new OrigAC(); ctxs.push(c); return c; }
  Patched.prototype = OrigAC.prototype;
  if (window.AudioContext) window.AudioContext = Patched;
  if (window.webkitAudioContext) window.webkitAudioContext = Patched;
  function resume(ctx) {
    if (ctx && (ctx.state === "suspended" || ctx.state === "interrupted")) ctx.resume().catch(function () {});
  }
  function unlock() {
    for (var i = 0; i < ctxs.length; i++) resume(ctxs[i]);
    var game = window.__PHASER_4_GAME__;
    if (game && game.sound) {
      var c = game.sound.context || game.sound.audioContext;
      if (c) resume(c);
      try { if (typeof game.sound.unlock === "function") game.sound.unlock(); } catch (e) {}
      if (game.sound.locked) game.sound.locked = false;
    }
  }
  ["pointerdown", "touchstart", "mousedown", "keydown"].forEach(function (ev) {
    window.addEventListener(ev, unlock, { passive: true });
  });
})();
`;

// Screen-fit + portrait, ported from routes/games/2028-ai.tsx (itself ported
// from 2019-es7/phaser-game.html). CSS-scales the fixed 256x480 canvas to fill
// the viewport preserving aspect, rotates the page -90deg on landscape screens,
// and keeps Phaser's pointer->game coordinate mapping correct under that scale/
// rotation.
const FIT_PORTRAIT = `
(function () {
  // The screen the game draws: 256x480, or the Saturn's under ?field=saturn
  // (game.bundle.js, DEZA_FIELD — read here as well because the page is
  // laid out before the bundle runs): 320x224 for a vertical cart, and
  // 224x320 — that screen laid across a horizontal cart's transposed world —
  // under ?field=saturn-h, which the bundle opens itself for such a cart.
  // Neither is turned: html.field-saturn opts out of the rotation below
  // and the canvas is fitted as it stands.
  var FIELD = null;
  try { FIELD = new URLSearchParams(window.location.search).get("field"); } catch (e) {}
  var FIELD_SATURN = FIELD === "saturn" || FIELD === "saturn-h";
  var GW = FIELD === "saturn-h" ? 224 : FIELD_SATURN ? 320 : 256;
  var GH = FIELD === "saturn-h" ? 320 : FIELD_SATURN ? 224 : 480;
  if (FIELD_SATURN) document.documentElement.classList.add("field-saturn");

  function isRotated() {
    var t = window.getComputedStyle(document.documentElement).transform;
    return !!t && t !== "none";
  }

  function fitCanvas() {
    var pc = document.querySelector("#phaser-canvas canvas");
    if (!pc) return;
    var vw = window.innerWidth, vh = window.innerHeight;
    var cssRotated = isRotated();
    if (cssRotated && vw > vh) { var tmp = vw; vw = vh; vh = tmp; }
    var scale = Math.min(vw / GW, vh / GH);
    pc.style.width = Math.floor(GW * scale) + "px";
    pc.style.height = Math.floor(GH * scale) + "px";
    var g = window.__PHASER_4_GAME__;
    if (!g || !g.scale) return;
    if (!cssRotated && typeof g.scale.refresh === "function") g.scale.refresh();
    else if (cssRotated && typeof g.scale.updateBounds === "function") g.scale.updateBounds();
  }
  window.__fitCanvas = fitCanvas;
  window.addEventListener("resize", fitCanvas);
  window.addEventListener("orientationchange", function () { setTimeout(fitCanvas, 50); });

  function fixPhaserTransform() {
    var g = window.__PHASER_4_GAME__;
    if (!g || !g.scale) return;
    g.scale.transformX = function (pageX) { var cb = this.canvasBounds; return (pageX - cb.x) * (GW / cb.width); };
    g.scale.transformY = function (pageY) { var cb = this.canvasBounds; return (pageY - cb.y) * (GH / cb.height); };
  }
  window.__fixPhaserTransform = fixPhaserTransform;

  // rotate(-90deg) about left/top with the page at top:100% maps local (x, y)
  // to screen (y, innerHeight - x); invert that for the canvas bounds and for
  // every mouse/touch coordinate so Phaser's hit-testing lines up with what
  // the player sees. Live rotation checks so mid-game orientation flips
  // engage/disengage the mapping.
  function patchCanvasInputForRotation(canvas) {
    var origBCR = HTMLElement.prototype.getBoundingClientRect;
    canvas.getBoundingClientRect = function () {
      var r = origBCR.call(canvas);
      if (!isRotated()) return r;
      var vh = window.innerHeight;
      return {
        left: vh - r.bottom, top: r.left,
        right: vh - r.top, bottom: r.right,
        width: r.height, height: r.width,
        x: vh - r.bottom, y: r.left,
      };
    };
    function toLocal(p) {
      var cx = p.clientX, cy = p.clientY;
      var vh = window.innerHeight;
      Object.defineProperty(p, "clientX", { value: vh - cy, configurable: true });
      Object.defineProperty(p, "clientY", { value: cx, configurable: true });
      Object.defineProperty(p, "pageX", { value: vh - cy, configurable: true });
      Object.defineProperty(p, "pageY", { value: cx, configurable: true });
    }
    function swap(e) {
      if (!isRotated()) return;
      if (e.changedTouches) {
        for (var i = 0; i < e.changedTouches.length; i++) toLocal(e.changedTouches[i]);
      } else {
        toLocal(e);
      }
    }
    // Window capture so the rewrite always runs before Phaser's own listeners.
    ["pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "mousemove",
      "touchstart", "touchend", "touchmove", "touchcancel"].forEach(function (ev) {
      window.addEventListener(ev, swap, true);
    });
  }

  function lockPortrait() {
    try {
      if (window.screen && window.screen.orientation && window.screen.orientation.lock) {
        window.screen.orientation.lock("portrait").catch(function () {});
      }
    } catch (e) {}
  }
  window.addEventListener("pointerdown", lockPortrait, { once: true });

  // Bounds/event rewrite first so fitCanvas's updateBounds call already reads
  // the virtual (un-rotated) rect.
  function onCanvas(canvas) {
    patchCanvasInputForRotation(canvas);
    fixPhaserTransform();
    fitCanvas();
    hideSplash();
  }

  // The page's own first screen (#boot-splash) stays up until the game's
  // canvas exists and has had two frames to draw into.
  function hideSplash() {
    var el = document.getElementById("boot-splash");
    if (!el) return;
    var raf = window.requestAnimationFrame || function (f) { return setTimeout(f, 16); };
    raf(function () {
      raf(function () {
        el.classList.add("gone");
        setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 200);
      });
    });
  }

  function arm() {
    var container = document.getElementById("phaser-canvas");
    if (!container) return false;
    var existing = container.querySelector("canvas");
    if (existing) { onCanvas(existing); return true; }
    var obs = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        for (var j = 0; j < muts[i].addedNodes.length; j++) {
          if (muts[i].addedNodes[j].tagName === "CANVAS") {
            onCanvas(muts[i].addedNodes[j]);
            obs.disconnect();
            return;
          }
        }
      }
    });
    obs.observe(container, { childList: true });
    return true;
  }
  if (!arm()) document.addEventListener("DOMContentLoaded", arm);
})();
`;

// The runtime's text over gameplay (Dezaemon title prompt, STAFF ROLL card,
// PAUSE panel) is set in athenaFont, Dezaemon 2's own 8x8 game font as
// TrueType (the file is staged with the wholesale assets/ copy). Canvas usage
// alone never fetches a CSS font, so FONT_PRELOAD starts the load explicitly.
const STYLE = `
@font-face {
  font-family: 'athenaFont';
  src: url('assets/fonts/athenaFont.ttf') format('truetype');
  font-display: swap;
}
html, body { margin: 0; padding: 0; width: 100%; height: 100%; height: 100dvh; background: #000; overflow: hidden; overscroll-behavior: none; touch-action: none; }
#phaser-canvas { width: 100%; height: 100%; height: 100dvh; display: flex; align-items: center; justify-content: center; box-sizing: border-box; padding-top: env(safe-area-inset-top, 0px); padding-bottom: env(safe-area-inset-bottom, 0px); padding-left: env(safe-area-inset-left, 0px); padding-right: env(safe-area-inset-right, 0px); }
#phaser-canvas canvas { image-rendering: pixelated; image-rendering: crisp-edges; touch-action: none; }
#boot-splash { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; background: #000; color: #fff; font-family: 'athenaFont', monospace; text-align: center; pointer-events: none; z-index: 1; transition: opacity 150ms linear; }
#boot-splash .t { font-size: 22px; letter-spacing: 2px; padding: 0 16px; }
#boot-splash .l { font-size: 11px; color: #f8c838; animation: boot-blink 1s steps(2, start) infinite; }
#boot-splash.gone { opacity: 0; }
@keyframes boot-blink { to { visibility: hidden; } }
@media screen and (orientation: landscape) {
  html:not(.field-saturn) { transform: rotate(-90deg); transform-origin: left top; width: 100vh; height: 100vw; overflow: hidden; position: absolute; top: 100%; left: 0; }
  html:not(.field-saturn) body { height: 100%; }
  html:not(.field-saturn) #phaser-canvas { height: 100%; }
}
`;

const FONT_PRELOAD = `
if (document.fonts && document.fonts.load) {
  document.fonts.load("8px athenaFont").catch(function () {});
}
`;

function htmlEscape(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Build the shell. `hasGamepad` includes the controller-compat shim when it was
// staged. The three runtime scripts sit at the end of <body> (in order) so they
// run after #phaser-canvas exists — the fit observer attaches to it, and Phaser
// is defined before game.bundle.js boots.
//
// `godMode` bakes the level editor's GOD MODE toggle into the app: the toggle
// rides the level record as `godMode`, and pre-seeding __GAME_STATE__ before
// the bundle evaluates makes it the default the runtime's ?god= param sync
// keeps (an exported app launches with no query string). The exported-app
// marker itself is unconditional — the runtime hides the TWEET buttons and the
// in-app BUILD APK forge when it sees it, so an export can't re-export itself.
//
// `gameId` is this level's leaderboard identity (see 2019-es7 gameIdentity.js).
// It is baked in rather than read back off foo.json so the app keeps its board
// through any later change to the level record's shape. The Firebase compat SDK
// it needs is loaded DEFERRED: an offline app has to boot at full speed and
// fall back to its local high-score cache, so those scripts must never block
// the bundle. firebaseScores.js waits a bounded time for the namespace.
//
// `rtdbRoot` / `databaseURL` say which tree of the shared database is this
// app's: shmupX's games, characters and atlases live under `shmupX/` beside
// cmg's root-level copies (lib/rtdb-root.js). They are baked as
// window.__RTDB_ROOT__ and window.__CHARACTERS_DB__ — the same two globals
// static/firebase-config.js sets on the hosted pages — and baked
// UNCONDITIONALLY, unlike the leaderboard: firebase-config.js is staged only
// when the level has a gameId, and EXTRACT MODE runs in every export, so an
// app whose root rode that file alone would publish its sprites into cmg's
// root-level library. Defined in the first <script>, before
// firebase-config.js, game.bundle.js and extract-mode.js all load, so every
// one of them sees the same root. Absent options mean this tool's own
// constants, which is every build.
const FIREBASE_SDK_VERSION = "10.12.5";
const FIREBASE_SDK_BASE = "https://www.gstatic.com/firebasejs/" + FIREBASE_SDK_VERSION + "/";
const FIREBASE_SDK_FILES = ["firebase-app-compat.js", "firebase-database-compat.js"];
// Where stage.js puts a copy of the SDK when the build could download one
// (opts.firebaseSdkLocal): then a launch fetches nothing from gstatic, and the
// network is touched only when the scores themselves are read or sent.
const FIREBASE_SDK_LOCAL = "lib/firebase/";

// Safe to inline in a <script>: the only sequence that could close the element
// early is "</", and JSON has no other markup-significant output.
function jsonLiteral(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function renderShell(opts) {
  const levelName = htmlEscape(opts.levelName || "2028.Ai");
  const rtdbRoot = typeof opts.rtdbRoot === "string" ? opts.rtdbRoot : RTDB_ROOT;
  const databaseURL = String(opts.databaseURL || FIREBASE_DB_URL).replace(/\/+$/, "");
  const charactersDb = rtdbRoot ? databaseURL + "/" + rtdbRoot : databaseURL;
  const flagsTag = "window.__EXPORTED_LEVEL_APP__ = true;" +
    (opts.godMode ? " window.__GAME_STATE__ = { godFlg: true };" : "") +
    (opts.gameId ? " window.__GAME_ID__ = " + jsonLiteral(String(opts.gameId)) + ";" : "") +
    " window.__RTDB_ROOT__ = " + jsonLiteral(rtdbRoot) + ";" +
    " window.__CHARACTERS_DB__ = " + jsonLiteral(charactersDb) + ";" +
    // An export has no /editor/ route of its own; without a host origin the
    // extract plugin hides its "open library editor" deep link.
    (opts.editorOrigin
      ? " window.__SHMUP_EDITOR_ORIGIN__ = " + jsonLiteral(String(opts.editorOrigin)) + ";"
      : "");
  // No gameId means no board to reach, so the SDK would only be dead weight.
  const sdkBase = opts.firebaseSdkLocal ? FIREBASE_SDK_LOCAL : FIREBASE_SDK_BASE;
  const leaderboardTags = opts.gameId
    ? '\n    <script src="firebase-config.js"></script>' +
      FIREBASE_SDK_FILES.map((f) => '\n    <script defer src="' + sdkBase + f + '"></script>').join("")
    : "";
  // The game's own scripts, in order. With an update channel they are loaded
  // by app-updater.js (lib/app-updater-client.js), which can point each at a
  // newer copy kept on the device; without one, as plain tags.
  const gameScripts = (opts.hasGamepad ? ["gamepad-compatibility-plugin.js"] : [])
    .concat(["lib/phaser.min.js", "game.bundle.js"])
    .concat(opts.hasExtract ? ["extract-mode.js"] : []);
  const update = opts.appUpdate && (opts.appUpdate.channel || opts.appUpdate.apkFeed)
    ? opts.appUpdate
    : null;
  const scriptTags = update
    ? "\n    <script>window.__APP_UPDATE__ = " + jsonLiteral({
      channel: update.channel ? String(update.channel) : null,
      apkFeed: update.apkFeed ? String(update.apkFeed) : null,
      appName: update.appName ? String(update.appName) : null,
      builtAt: update.builtAt ? String(update.builtAt) : null,
      bundledVersion: String(update.bundledVersion || ""),
      bundledManifest: "app-update.json",
      scripts: gameScripts,
    }) + ";</script>" +
      '\n    <script src="app-updater.js"></script>'
    : gameScripts.map((src) => '\n    <script src="' + src + '"></script>').join("");
  const splashTitle = htmlEscape(opts.splashTitle || opts.levelName || "2028.Ai");
  return `<!doctype html>
<html>
<head>
    <meta charset="utf-8">
    <title>${levelName}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
    <meta name="theme-color" content="#000000">
    <!-- Lets an inline scene script resolve a bare \`import Phaser from "phaser"\`
         offline: Phaser ships here as a UMD global, so the specifier maps to a
         shim re-exporting globalThis.Phaser (staged next to this file). Without
         it, exported builds would silently drop scene scripts that work on the
         web. Must precede any module script. -->
    <script type="importmap">{"imports":{"phaser":"./phaser-global.js"}}</script>
    <script>${flagsTag}</script>${leaderboardTags}
    <style>${STYLE}</style>
</head>
<body>
    <!-- Read by the level-loader plugin's custom-BGM path; "./" so it does not
         double the (now document-relative) asset prefix. -->
    <div id="baseUrl" hidden>./</div>
    <div id="phaser-canvas"></div>
    <!-- Painted with the page, before any script: something on screen at
         once while Phaser and the game are parsed. Removed when the game's
         canvas has drawn (FIT_PORTRAIT hideSplash). -->
    <div id="boot-splash"><div class="t">${splashTitle}</div><div class="l">LOADING</div></div>

    <script>${AUDIO_UNLOCK}</script>
    <script>${FONT_PRELOAD}</script>
    <script>${FIT_PORTRAIT}</script>${scriptTags}
</body>
</html>
`;
}

module.exports = {
  renderShell,
  FIREBASE_SDK_BASE,
  FIREBASE_SDK_FILES,
  FIREBASE_SDK_LOCAL,
};
