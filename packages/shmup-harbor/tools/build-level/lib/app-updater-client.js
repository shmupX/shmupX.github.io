// The installed app's self-update, app side. Staged as www/app-updater.js by
// tools/build-level when the app is built with --update-channel; lib/
// app-update.js is the build half and says what the channel carries.
//
// The rules it keeps, in order of importance:
//
//  1. The game always starts from what is on the device. Nothing here waits
//     on the network: a launch reads one localStorage key, and only when an
//     update has been downloaded before does it read that update's files out
//     of IndexedDB (local storage, no network) before the game's scripts run.
//  2. The check for a newer build happens in the background, once the game
//     has been running a while, at most every six hours, never when the
//     phone is offline or asks for data saving, and a download bigger than a
//     few MB waits for a connection that is not cellular. It fetches one
//     small manifest and then only the files whose contents changed.
//  3. A downloaded update is checked (size and SHA-256 per file) and only
//     takes effect on the NEXT launch. If that launch fails to bring the
//     game up, the app goes back to the files it shipped with and never
//     tries that update again.
//
// Loaded by phaser-game.html with window.__APP_UPDATE__ set before it:
//   { channel, bundledVersion, bundledManifest, scripts: [...] }
(function () {
  "use strict";

  var SHELL_VERSION = 1;
  var CHECK_EVERY_MS = 60 * 60 * 1000;
  var FIRST_CHECK_DELAY_MS = 5 * 1000;
  var CELLULAR_LIMIT_BYTES = 5 * 1024 * 1024;
  var BOOT_TIMEOUT_MS = 30 * 1000;
  var IDB_TIMEOUT_MS = 3000;
  var DB_NAME = "app-update";
  var BLOBS = "blobs"; // sha256 -> Blob
  var RECORDS = "records"; // version -> { version, bundledVersion, files: { path: sha256 } }
  var KEY = "appUpdate:";

  var cfg = window.__APP_UPDATE__ || {};
  var scripts = cfg.scripts || [];
  var state = {
    bundled: cfg.bundledVersion || null,
    running: cfg.bundledVersion || null,
    applied: null,
    pending: null,
    lastCheck: null,
    lastResult: null,
  };
  window.__APP_UPDATE_STATE__ = state;

  function log() {
    try {
      var a = Array.prototype.slice.call(arguments);
      a.unshift("[app-update]");
      console.log.apply(console, a);
    } catch (_e) { /* no console */ }
  }

  // ---- localStorage --------------------------------------------------------
  function lsGet(k) {
    try { return window.localStorage.getItem(KEY + k); } catch (_e) { return null; }
  }
  function lsSet(k, v) {
    try {
      if (v === null || v === undefined) window.localStorage.removeItem(KEY + k);
      else window.localStorage.setItem(KEY + k, String(v));
    } catch (_e) { /* storage off: the app just never updates */ }
  }

  // ---- IndexedDB -----------------------------------------------------------
  var dbPromise = null;
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var idb = window.indexedDB;
      if (!idb) { reject(new Error("no IndexedDB")); return; }
      var req = idb.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS);
        if (!db.objectStoreNames.contains(RECORDS)) db.createObjectStore(RECORDS);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error("IndexedDB open failed")); };
      req.onblocked = function () { reject(new Error("IndexedDB blocked")); };
    });
    dbPromise.catch(function () { dbPromise = null; });
    return dbPromise;
  }
  function tx(store, mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(store, mode);
        var os = t.objectStore(store);
        var out;
        Promise.resolve(fn(os, function (v) { out = v; })).catch(reject);
        t.oncomplete = function () { resolve(out); };
        t.onerror = function () { reject(t.error || new Error("IndexedDB failed")); };
        t.onabort = function () { reject(t.error || new Error("IndexedDB aborted")); };
      });
    });
  }
  function idbGet(store, key) {
    return tx(store, "readonly", function (os, set) {
      var r = os.get(key);
      r.onsuccess = function () { set(r.result); };
    });
  }
  function idbPut(store, key, value) {
    return tx(store, "readwrite", function (os) { os.put(value, key); });
  }
  function idbKeys(store) {
    return tx(store, "readonly", function (os, set) {
      var r = os.getAllKeys();
      r.onsuccess = function () { set(r.result || []); };
    });
  }
  function idbDelete(store, keys) {
    if (!keys.length) return Promise.resolve();
    return tx(store, "readwrite", function (os) {
      for (var i = 0; i < keys.length; i++) os.delete(keys[i]);
    });
  }
  function withTimeout(p, ms, what) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error(what + " timed out")); }, ms);
      p.then(function (v) { clearTimeout(t); resolve(v); }, function (e) {
        clearTimeout(t);
        reject(e);
      });
    });
  }

  // ---- URL overrides -------------------------------------------------------
  // path inside www/ -> blob: URL, for the files the applied update replaces.
  var overrides = null;

  function docDir() {
    try { return new URL(".", document.baseURI).pathname; } catch (_e) { return "/"; }
  }
  function overrideFor(url) {
    if (!overrides) return null;
    var s;
    if (typeof url === "string") s = url;
    else if (url && typeof url.href === "string") s = url.href;
    else return null;
    if (s.indexOf("blob:") === 0 || s.indexOf("data:") === 0) return null;
    var u;
    try { u = new URL(s, document.baseURI); } catch (_e) { return null; }
    if (u.origin !== window.location.origin) return null;
    var dir = docDir();
    if (u.pathname.indexOf(dir) !== 0) return null;
    var rel;
    try { rel = decodeURIComponent(u.pathname.slice(dir.length)); } catch (_e) { return null; }
    return Object.prototype.hasOwnProperty.call(overrides, rel) ? overrides[rel] : null;
  }

  // Everything the game loads goes through one of these: Phaser's loader is
  // XHR (images as blobs, audio as array buffers, JSON as text), the level
  // file is fetch(), and a few spots set an <img>'s or <audio>'s src.
  function installOverrides(map) {
    overrides = map;
    var XHR = window.XMLHttpRequest;
    if (XHR && XHR.prototype && !XHR.prototype.__appUpdateOpen) {
      var open = XHR.prototype.open;
      XHR.prototype.__appUpdateOpen = open;
      XHR.prototype.open = function (method, url) {
        var o = overrideFor(url);
        if (o && String(method).toUpperCase() === "GET") {
          var args = Array.prototype.slice.call(arguments);
          args[1] = o;
          return open.apply(this, args);
        }
        return open.apply(this, arguments);
      };
    }
    if (typeof window.fetch === "function" && !window.fetch.__appUpdate) {
      var fetch0 = window.fetch;
      var patched = function (input, init) {
        var method = (init && init.method) || (input && input.method) || "GET";
        if (String(method).toUpperCase() === "GET") {
          var o = overrideFor(typeof input === "string" || (input && !input.method) ? input : input.url);
          if (o) return fetch0.call(this, o, init && { signal: init.signal });
        }
        return fetch0.apply(this, arguments);
      };
      patched.__appUpdate = true;
      window.fetch = patched;
    }
    function patchSrc(proto) {
      if (!proto) return;
      var d = Object.getOwnPropertyDescriptor(proto, "src");
      if (!d || !d.set || d.set.__appUpdate) return;
      var set = function (v) {
        var o = overrideFor(v);
        return d.set.call(this, o || v);
      };
      set.__appUpdate = true;
      Object.defineProperty(proto, "src", {
        configurable: true,
        enumerable: d.enumerable,
        get: d.get,
        set: set,
      });
    }
    patchSrc(window.HTMLImageElement && window.HTMLImageElement.prototype);
    patchSrc(window.HTMLMediaElement && window.HTMLMediaElement.prototype);
  }

  // ---- launching -----------------------------------------------------------
  function loadScripts(list, i, onFail) {
    if (i >= list.length) return;
    var path = list[i];
    var el = document.createElement("script");
    var o = overrideFor(path);
    el.src = o || path;
    el.async = false;
    el.onload = function () { loadScripts(list, i + 1, onFail); };
    el.onerror = function () {
      if (o && onFail) { onFail("script " + path + " failed to load"); return; }
      loadScripts(list, i + 1, onFail);
    };
    document.body.appendChild(el);
  }

  // `broken` marks the update itself as the problem, so it is never fetched
  // again; anything else (storage hiccup, a reinstall) only sets it aside.
  function giveUp(version, why, broken) {
    log("leaving update " + version + ": " + why);
    if (broken) lsSet("bad", version);
    lsSet("applied", null);
    lsSet("boots", null);
    state.applied = null;
    state.running = state.bundled;
    state.lastResult = "rolled back: " + why;
  }

  // The bundled build after a reinstall makes any update downloaded for an
  // older install meaningless: the record names the build it sits on.
  function readApplied(version) {
    return withTimeout(idbGet(RECORDS, version), IDB_TIMEOUT_MS, "update record").then(function (rec) {
      if (!rec || !rec.files) throw new Error("no record for " + version);
      if (rec.bundledVersion !== state.bundled) throw new Error("made for another install");
      var paths = Object.keys(rec.files);
      return withTimeout(
        Promise.all(paths.map(function (p) { return idbGet(BLOBS, rec.files[p]); })),
        IDB_TIMEOUT_MS,
        "update files",
      ).then(function (blobs) {
        var map = {};
        for (var i = 0; i < paths.length; i++) {
          if (!blobs[i]) throw new Error("missing " + paths[i]);
          map[paths[i]] = URL.createObjectURL(blobs[i]);
        }
        return map;
      });
    });
  }

  function watchBoot(version) {
    var started = Date.now();
    var healthy = 0;
    var timer = setInterval(function () {
      var g = window.__PHASER_4_GAME__;
      var ok = false;
      try { ok = !!(g && g.isBooted && g.scene && g.scene.getScenes(true).length); } catch (_e) { ok = false; }
      healthy = ok ? healthy + 1 : 0;
      if (healthy >= 3) {
        clearInterval(timer);
        if (version) {
          lsSet("boots", null);
          log("running update " + version);
        }
        afterBoot();
        return;
      }
      if (version && Date.now() - started > BOOT_TIMEOUT_MS) {
        clearInterval(timer);
        giveUp(version, "the game did not start", true);
        window.location.reload();
      }
    }, 1000);
  }

  function launchBundled() {
    loadScripts(scripts, 0, null);
    watchBoot(null);
  }

  function launch() {
    var pending = lsGet("pending");
    if (pending) {
      lsSet("applied", pending);
      lsSet("pending", null);
      lsSet("boots", null);
    }
    var applied = lsGet("applied");
    if (!applied || !cfg.channel) { launchBundled(); return; }
    var boots = Number(lsGet("boots")) || 0;
    if (boots >= 2) {
      giveUp(applied, "it did not start twice", true);
      launchBundled();
      return;
    }
    lsSet("boots", boots + 1);
    readApplied(applied).then(function (map) {
      installOverrides(map);
      state.applied = applied;
      state.running = applied;
      loadScripts(scripts, 0, function (why) {
        giveUp(applied, why, true);
        window.location.reload();
      });
      watchBoot(applied);
    }, function (err) {
      giveUp(applied, err && err.message || String(err), false);
      launchBundled();
    });
  }

  // ---- the background check ------------------------------------------------
  //
  // Two kinds of update, newest first:
  //
  //  * a new APK (cfg.apkFeed, a small JSON beside the APK on its GitHub
  //    release, which the level-release workflow writes), when the app was
  //    built with the AppUpdate plugin. It carries everything, native shell
  //    included, so it wins over the files below. Android's own installer
  //    puts it in, and only over an app signed with the same key.
  //  * new game files on the channel (cfg.channel), downloaded into
  //    IndexedDB and played from the next launch.
  //
  // Either way the player sees the update screen (app-update-screen.js,
  // svelte-src/app-update): what changed, how big it is, a live progress bar,
  // and an Install button. "Later" keeps the old quiet behaviour: a files
  // update still downloads in the background and plays from the next launch.
  function afterBoot() {
    if (!cfg.channel && !cfg.apkFeed) return;
    setTimeout(function () {
      var go = function () { checkForUpdate().catch(function (e) { state.lastResult = "failed: " + (e && e.message || e); log(state.lastResult); }); };
      if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 10000 });
      else go();
    }, FIRST_CHECK_DELAY_MS);
    // A clean launch leaves nothing older than what it runs and what waits.
    setTimeout(function () { collectGarbage().catch(function () {}); }, FIRST_CHECK_DELAY_MS * 4);
  }

  function hex(buf) {
    var b = new Uint8Array(buf);
    var s = "";
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }
  function digest(buf) {
    return window.crypto.subtle.digest("SHA-256", buf).then(hex);
  }
  function fetchWithTimeout(url, ms, init) {
    var ctl = window.AbortController ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, ms) : null;
    var opts = Object.assign({ credentials: "omit" }, init || {});
    if (ctl) opts.signal = ctl.signal;
    return window.fetch(url, opts).then(function (r) {
      if (t) clearTimeout(t);
      if (!r.ok) throw new Error("HTTP " + r.status + " for " + url);
      return r;
    }, function (e) {
      if (t) clearTimeout(t);
      throw e;
    });
  }
  // The body as an ArrayBuffer, reporting bytes as they arrive.
  function readWithProgress(r, onBytes) {
    if (!onBytes || !r.body || !r.body.getReader) {
      return r.arrayBuffer().then(function (buf) { if (onBytes) onBytes(buf.byteLength); return buf; });
    }
    var reader = r.body.getReader();
    var chunks = [];
    var got = 0;
    function pump() {
      return reader.read().then(function (res) {
        if (res.done) {
          var out = new Uint8Array(got);
          var at = 0;
          for (var i = 0; i < chunks.length; i++) { out.set(chunks[i], at); at += chunks[i].length; }
          return out.buffer;
        }
        chunks.push(res.value);
        got += res.value.length;
        onBytes(res.value.length);
        return pump();
      });
    }
    return pump();
  }
  function skipped(p, skip) {
    for (var i = 0; i < skip.length; i++) {
      var s = skip[i];
      if (s === p) return true;
      if (s.charAt(s.length - 1) === "/" && p.indexOf(s) === 0) return true;
    }
    return false;
  }
  // The boss themes this build left out stay out of a new bundle too, or its
  // BootScene would try to preload them (stage.js trimStageBgm).
  function trimBundle(text, keys) {
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var re = new RegExp("\\r?\\n[ \\t]*" + k + ': "assets/sounds/' + k + '\\.mp3",');
      text = text.replace(re, "");
    }
    return text;
  }

  // ---- what the screen says ------------------------------------------------
  function appName() { return cfg.appName || document.title || "The game"; }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function isoDate(iso) {
    var d = new Date(iso || Date.now());
    if (isNaN(d.getTime())) d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  // A version a person can read: the build's date and time, which only ever
  // goes up, in place of the content hash the channel keys on.
  function versionLabel(iso) {
    var d = new Date(iso || Date.now());
    if (isNaN(d.getTime())) return "";
    return d.getUTCFullYear() + "." + pad2(d.getUTCMonth() + 1) + "." + pad2(d.getUTCDate()) + "." +
      pad2(d.getUTCHours()) + pad2(d.getUTCMinutes());
  }
  function sizeLabel(bytes) {
    if (!bytes) return "0 KB";
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
    return (bytes / 1048576).toFixed(1) + " MB";
  }
  // Commit messages since the build the app runs, as a headline, a short
  // summary and highlights. Merges, reverts and trailers are left out.
  function changelogFrom(entries, sinceIso) {
    var since = sinceIso ? Date.parse(sinceIso) : 0;
    var list = (entries || []).filter(function (e) {
      if (!e || !e.subject) return false;
      if (/^(Merge |Revert )/.test(e.subject)) return false;
      var t = Date.parse(e.date || "");
      return !since || !t || t > since;
    });
    if (!list.length) return { headline: "Fixes and improvements", summary: "", highlights: [] };
    var first = list[0];
    var body = String(first.body || "").split(/\r?\n\r?\n/)[0].replace(/\s+/g, " ").trim();
    if (/^[\w-]+(-[\w-]+)*: /.test(body) && /Co-Authored-By|Signed-off-by/i.test(body)) body = "";
    if (body.length > 240) {
      var cut = body.slice(0, 240);
      var dot = cut.lastIndexOf(". ");
      body = dot > 80 ? cut.slice(0, dot + 1) : cut.replace(/\s+\S*$/, "") + "…";
    }
    return {
      headline: first.subject,
      summary: body,
      highlights: list.slice(1, 9).map(function (e) { return e.subject; }),
    };
  }

  // ---- the screen and the game behind it ------------------------------------
  var screenPromise = null;
  function loadScreen() {
    if (window.__appUpdateScreen) return Promise.resolve(window.__appUpdateScreen);
    if (screenPromise) return screenPromise;
    screenPromise = new Promise(function (resolve, reject) {
      var el = document.createElement("script");
      var o = overrideFor("app-update-screen.js");
      el.src = o || "app-update-screen.js";
      el.onload = function () {
        if (window.__appUpdateScreen) resolve(window.__appUpdateScreen);
        else reject(new Error("update screen did not start"));
      };
      el.onerror = function () { reject(new Error("no update screen in this build")); };
      document.body.appendChild(el);
    });
    screenPromise.catch(function () { screenPromise = null; });
    return withTimeout(screenPromise, 8000, "update screen");
  }

  var paused = false;
  function pauseGame() {
    var g = window.__PHASER_4_GAME__;
    if (!g || paused) return;
    paused = true;
    try { if (g.sound && g.sound.pauseAll) g.sound.pauseAll(); } catch (_e) { /* no sound */ }
    try { if (g.pause) g.pause(); } catch (_e) { /* keeps running */ }
  }
  function resumeGame() {
    var g = window.__PHASER_4_GAME__;
    if (!g || !paused) return;
    paused = false;
    try { if (g.resume) g.resume(); } catch (_e) { /* was not paused */ }
    try { if (g.sound && g.sound.resumeAll) g.sound.resumeAll(); } catch (_e) { /* no sound */ }
  }
  function closeScreen() {
    try { if (window.__appUpdateScreen) window.__appUpdateScreen.hide(); } catch (_e) { /* gone */ }
    resumeGame();
  }

  // A "Later" holds that one update back from the screen for a while; the
  // next launch or a newer build asks again.
  var LATER_MS = 12 * 60 * 60 * 1000;
  function heldBack(id) {
    var v = lsGet("later");
    if (!v) return false;
    var parts = v.split("|");
    return parts[0] === String(id) && Date.now() - Number(parts[1] || 0) < LATER_MS;
  }
  function holdBack(id) { lsSet("later", String(id) + "|" + Date.now()); }

  // ---- the native half (cordova-plugin-app-update) -------------------------
  function nativeUpdater() {
    return new Promise(function (resolve) {
      if (!window.cordova) { resolve(null); return; }
      if (window.AppUpdate && window.AppUpdate.available) { resolve(window.AppUpdate); return; }
      var done = false;
      var finish = function () {
        if (done) return;
        done = true;
        resolve(window.AppUpdate && window.AppUpdate.available ? window.AppUpdate : null);
      };
      // deviceready is sticky: a listener added after it fired runs at once.
      document.addEventListener("deviceready", finish, false);
      setTimeout(finish, 10000);
    });
  }

  var checking = false;
  var lastCheckDone = Promise.resolve();
  function checkForUpdate() {
    if (checking) return lastCheckDone;
    var conn = navigator.connection || {};
    if (navigator.onLine === false) { state.lastResult = "offline"; return Promise.resolve(); }
    if (conn.saveData) { state.lastResult = "data saver on"; return Promise.resolve(); }
    var last = Number(lsGet("checkedAt")) || 0;
    if (Date.now() - last < CHECK_EVERY_MS) { state.lastResult = "checked recently"; return Promise.resolve(); }
    checking = true;
    lsSet("checkedAt", Date.now());
    state.lastCheck = new Date().toISOString();
    lastCheckDone = checkApk()
      .catch(function (e) {
        log("apk check: " + (e && e.message || e));
        return null;
      })
      .then(function (apkResult) {
        if (apkResult) return apkResult;
        return cfg.channel ? checkFiles(conn) : "no channel";
      })
      .then(function (result) {
        state.lastResult = result;
        log(result);
      })
      .then(function () { checking = false; }, function (e) { checking = false; throw e; });
    return lastCheckDone;
  }

  // ---- a new APK -------------------------------------------------------------
  // Resolves a short result when the APK path took over (an update was shown
  // or is held back), or null to go on to the files.
  function checkApk() {
    if (!cfg.apkFeed) return Promise.resolve(null);
    return nativeUpdater().then(function (au) {
      if (!au) return null;
      return au.info().then(function (info) {
        var sep = cfg.apkFeed.indexOf("?") < 0 ? "?" : "&";
        return au.fetchText(cfg.apkFeed + sep + "t=" + Date.now()).then(function (text) {
          var feed = JSON.parse(text);
          if (!feed || feed.packageName !== info.packageName) return null;
          if (!(Number(feed.versionCode) > Number(info.versionCode))) return null;
          state.apk = { installed: info.versionCode, offered: feed.versionCode };
          if (heldBack("apk" + feed.versionCode)) return "apk " + feed.versionCode + " held back";
          return loadScreen().then(function (screen) {
            showApk(au, info, feed, screen);
            return "apk " + feed.versionCode + " offered (installed " + info.versionCode + ")";
          }, function () { return null; });
        });
      });
    });
  }

  function showApk(au, info, feed, screen) {
    var name = appName();
    var since = cfg.builtAt || null;
    var base = {
      appName: name,
      version: feed.versionLabel || versionLabel(feed.builtAt),
      size: sizeLabel(feed.size),
      date: isoDate(feed.builtAt),
      changelog: changelogFrom(feed.changelog, since),
      secondary: { label: "Later", run: later },
      tone: "",
      progress: null,
    };
    function later() {
      holdBack("apk" + feed.versionCode);
      closeScreen();
    }
    function fail(message) {
      screen.set(Object.assign({}, base, {
        title: "The update didn't finish",
        note: message,
        tone: "warn",
        showProgress: false,
        primary: { label: "Try again", run: start },
      }));
    }
    // Android updates an app only with an APK signed by the same key. A
    // build signed with another one can only go on after the old app is
    // removed, which also removes what it kept on this phone.
    function needsReinstall() {
      screen.set(Object.assign({}, base, {
        title: "This update needs a fresh install",
        note: "Android only updates an app with a build signed by the same key, and this one was signed " +
          "with a different key. To get it, uninstall " + name + " and install the new version. " +
          "Uninstalling clears the scores and settings it saved on this phone.",
        tone: "warn",
        showProgress: false,
        primary: feed.releasePage || feed.url
          ? { label: "Get the new version", run: function () { au.openUrl(feed.releasePage || feed.url); } }
          : null,
      }));
    }
    function needPermission() {
      screen.set(Object.assign({}, base, {
        title: "Allow updates from " + name,
        note: "Android asks once before an app can install its own updates. Turn on " +
          "\"Allow from this source\" for " + name + ", then come back here.",
        tone: "",
        showProgress: false,
        primary: {
          label: "Open settings",
          run: function () {
            document.addEventListener("resume", function onResume() {
              document.removeEventListener("resume", onResume, false);
              au.info().then(function (i) { if (i.canInstall) start(); });
            }, false);
            au.openInstallSettings();
          },
        },
      }));
    }
    function start() {
      if (feed.signer && info.signer && feed.signer.toLowerCase() !== info.signer.toLowerCase()) {
        needsReinstall();
        return;
      }
      au.info().then(function (now) {
        if (!now.canInstall) { needPermission(); return; }
        download();
      }, function (e) { fail(String(e && e.message || e)); });
    }
    function download() {
      var total = Number(feed.size) || 0;
      screen.set(Object.assign({}, base, {
        title: "Downloading the update",
        note: "0 of " + sizeLabel(total),
        showProgress: true,
        progress: total ? 0 : null,
        primary: { label: "Install", disabled: true },
        secondary: null,
      }));
      au.download(feed.url, feed.sha256 || "", total, function (p) {
        var t = p.total || total;
        screen.set({
          progress: t ? p.done / t : null,
          note: sizeLabel(p.done) + " of " + sizeLabel(t),
        });
      }).then(function (file) {
        return au.inspect(file.path).then(function (apk) {
          if (apk.packageName !== info.packageName) throw new Error("The download is a different app.");
          if (Number(apk.versionCode) <= Number(info.versionCode)) throw new Error("The download is not newer than this version.");
          if (info.signer && apk.signer && apk.signer.toLowerCase() !== info.signer.toLowerCase()) {
            needsReinstall();
            return;
          }
          install(file.path);
        });
      }).catch(function (e) { fail(String(e && e.message || e)); });
    }
    function install(path) {
      screen.set(Object.assign({}, base, {
        title: "Installing the update",
        note: "Confirm the system update prompt if shown. " + name +
          " will close briefly while Android applies the update.",
        showProgress: true,
        progress: null,
        primary: { label: "Install", disabled: true },
        secondary: null,
      }));
      au.install(path, function (s) {
        if (s.status === "pending_user_action") {
          // The prompt is up. If the player backs out of it, the button
          // brings it back.
          screen.set({
            primary: { label: "Install", run: function () { install(path); } },
            secondary: base.secondary,
          });
        } else if (s.status === "success") {
          screen.set({ title: "Updated", note: name + " is restarting.", progress: 1, primary: null });
        } else if (s.status === "failure") {
          if (s.code === "conflict" || s.code === "incompatible") needsReinstall();
          else if (s.code === "aborted") {
            // Backed out of Android's prompt: the download is still here.
            screen.set(Object.assign({}, base, {
              title: "Update ready to install",
              note: "The update is downloaded. Install it whenever you're ready.",
              showProgress: false,
              primary: { label: "Install", run: function () { install(path); } },
            }));
          } else fail(s.message || "Android did not install the update.");
        }
      }).catch(function (e) { fail(String(e && e.message || e)); });
    }

    pauseGame();
    screen.show(Object.assign({}, base, {
      title: "Update available",
      note: "A new version of " + name + " is ready to install.",
      showProgress: false,
      primary: { label: "Install", run: start },
    }));
  }

  // ---- new game files ----------------------------------------------------------
  function checkFiles(conn) {
    var channel, bundled, current, base, baseRec;
    return fetchWithTimeout(cfg.channel, 15000, { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (c) {
        channel = c;
        if (!channel || !channel.version || !channel.files) throw new Error("bad manifest");
        if ((channel.shell || 1) > SHELL_VERSION) throw new Error("needs a newer app install");
        var newest = lsGet("pending") || lsGet("applied") || state.bundled;
        if (channel.version === newest) return "up to date";
        if (channel.version === lsGet("bad")) return "skipped a build that failed here";
        return fetchWithTimeout(cfg.bundledManifest || "app-update.json", 5000)
          .then(function (r) { return r.json(); })
          .then(function (b) {
            bundled = b;
            base = lsGet("pending") || lsGet("applied");
            return base ? idbGet(RECORDS, base).catch(function () { return null; }) : null;
          })
          .then(function (rec) {
            baseRec = rec && rec.bundledVersion === state.bundled ? rec : null;
            current = (baseRec && baseRec.files) || {};
            return plan();
          });
      });

    function plan() {
      var skip = bundled.skip || [];
      var target = {}; // path -> sha the new build plays, where it is not the bundled file
      var need = [];
      Object.keys(channel.files).forEach(function (p) {
        if (skipped(p, skip)) return;
        var want = channel.files[p];
        var shipped = bundled.files[p] && bundled.files[p].sha256;
        if (want.sha256 === shipped) return;
        target[p] = want.sha256;
        if (current[p] !== want.sha256) need.push(p);
      });
      return idbKeys(BLOBS).then(function (have) {
        var haveSet = {};
        for (var i = 0; i < have.length; i++) haveSet[have[i]] = true;
        need = need.filter(function (p) { return !haveSet[channel.files[p].sha256]; });
        var bytes = need.reduce(function (n, p) { return n + (channel.files[p].size || 0); }, 0);
        var job = { need: need, bytes: bytes, target: target };
        if (!need.length || heldBack(channel.version)) return quietly(job);
        return loadScreen().then(function (screen) {
          return showFiles(screen, job);
        }, function () {
          return quietly(job);
        });
      });
    }

    // The update as it always went: in the background, for the next launch,
    // and a big one only off cellular.
    function quietly(job) {
      if (job.bytes > CELLULAR_LIMIT_BYTES && conn.type === "cellular") {
        lsSet("checkedAt", null); // look again on the next launch
        return "waiting for Wi-Fi for " + Math.round(job.bytes / 1048576) + " MB";
      }
      return fetchAll(job, null).then(function () {
        return "downloaded " + channel.version + " (" + job.need.length + " files, " +
          Math.round(job.bytes / 1024) + " KB); it plays from the next launch";
      });
    }

    function showFiles(screen, job) {
      var name = appName();
      var base = {
        appName: name,
        version: versionLabel(channel.builtAt),
        size: sizeLabel(job.bytes),
        date: isoDate(channel.builtAt),
        changelog: changelogFrom(channel.changelog, (baseRec && baseRec.builtAt) || bundled.builtAt),
        tone: "",
      };
      var running = false;
      return new Promise(function (resolve) {
        function later() {
          if (running) return;
          holdBack(channel.version);
          closeScreen();
          quietly(job).then(resolve, function (e) { resolve("failed: " + (e && e.message || e)); });
        }
        function start() {
          if (running) return;
          running = true;
          var done = 0;
          screen.set(Object.assign({}, base, {
            title: "Downloading the update",
            note: "0 of " + sizeLabel(job.bytes),
            showProgress: true,
            progress: job.bytes ? 0 : null,
            primary: { label: "Install", disabled: true },
            secondary: null,
          }));
          fetchAll(job, function (n) {
            done += n;
            screen.set({
              progress: job.bytes ? Math.min(1, done / job.bytes) : null,
              note: sizeLabel(done) + " of " + sizeLabel(job.bytes),
            });
          }).then(function () {
            screen.set({
              title: "Installing the update",
              note: name + " will close briefly and start again on the new version.",
              progress: null,
            });
            resolve("installed " + channel.version + "; restarting");
            setTimeout(function () { window.location.reload(); }, 1600);
          }, function (e) {
            running = false;
            screen.set(Object.assign({}, base, {
              title: "The update didn't finish",
              note: "Check the connection and try again. (" + (e && e.message || e) + ")",
              tone: "warn",
              showProgress: false,
              primary: { label: "Try again", run: start },
              secondary: { label: "Later", run: later },
            }));
          });
        }
        pauseGame();
        screen.show(Object.assign({}, base, {
          title: "Update available",
          note: "New game files for " + name + " are ready. Installing restarts the game.",
          showProgress: false,
          primary: { label: "Install", run: start },
          secondary: { label: "Later", run: later },
        }));
      });
    }

    // Downloads what the job needs (each file checked), then records the
    // build so the next launch plays it.
    function fetchAll(job, onBytes) {
      var trim = bundled.trimBgm || [];
      var i2 = 0;
      function next() {
        if (i2 >= job.need.length) return Promise.resolve();
        var p = job.need[i2++];
        var entry = channel.files[p];
        var url = new URL(entry.url, cfg.channel).href;
        return fetchWithTimeout(url, 120000, { cache: "no-cache" })
          .then(function (r) { return readWithProgress(r, onBytes); })
          .then(function (buf) {
            if (entry.size && buf.byteLength !== entry.size) throw new Error("size mismatch for " + p);
            return digest(buf).then(function (sha) {
              if (sha !== entry.sha256) throw new Error("checksum mismatch for " + p);
              var blob;
              if (p === "game.bundle.js") {
                var text = new TextDecoder().decode(buf);
                blob = new Blob([trim.length ? trimBundle(text, trim) : text], { type: "text/javascript" });
              } else {
                blob = new Blob([buf]);
              }
              return idbPut(BLOBS, entry.sha256, blob);
            });
          })
          .then(next);
      }
      return next().then(function () {
        var rec = {
          version: channel.version,
          bundledVersion: state.bundled,
          builtAt: channel.builtAt || null,
          files: job.target,
          savedAt: Date.now(),
        };
        return idbPut(RECORDS, channel.version, rec).then(function () {
          lsSet("pending", channel.version);
          state.pending = channel.version;
        });
      });
    }
  }
  function collectGarbage() {
    var keep = {};
    var keepRecs = [lsGet("applied"), lsGet("pending")].filter(Boolean);
    return Promise.all(keepRecs.map(function (v) { return idbGet(RECORDS, v).catch(function () { return null; }); }))
      .then(function (recs) {
        recs.forEach(function (r) {
          if (!r || !r.files) return;
          Object.keys(r.files).forEach(function (p) { keep[r.files[p]] = true; });
        });
        return Promise.all([idbKeys(RECORDS), idbKeys(BLOBS)]);
      })
      .then(function (keys) {
        var oldRecs = keys[0].filter(function (k) { return keepRecs.indexOf(k) < 0; });
        // Never while a download is under way: its files are not in a
        // record yet.
        return idbDelete(RECORDS, oldRecs).then(function () {
          if (checking) return;
          return idbDelete(BLOBS, keys[1].filter(function (k) { return !keep[k]; }));
        });
      });
  }

  window.__appUpdateCheckNow = function () {
    lsSet("checkedAt", null);
    return checkForUpdate().then(function () { return state.lastResult; });
  };

  launch();
})();
