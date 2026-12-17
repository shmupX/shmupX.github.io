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
  var CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
  var FIRST_CHECK_DELAY_MS = 20 * 1000;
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
  function afterBoot() {
    if (!cfg.channel) return;
    setTimeout(function () {
      var go = function () { checkForUpdate().catch(function (e) { state.lastResult = "failed: " + (e && e.message || e); log(state.lastResult); }); };
      if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 10000 });
      else go();
    }, FIRST_CHECK_DELAY_MS);
    // A clean launch leaves nothing older than what it runs and what waits.
    setTimeout(function () { collectGarbage().catch(function () {}); }, FIRST_CHECK_DELAY_MS * 2);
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

  var checking = false;
  function checkForUpdate() {
    if (checking) return Promise.resolve();
    var conn = navigator.connection || {};
    if (navigator.onLine === false) { state.lastResult = "offline"; return Promise.resolve(); }
    if (conn.saveData) { state.lastResult = "data saver on"; return Promise.resolve(); }
    var last = Number(lsGet("checkedAt")) || 0;
    if (Date.now() - last < CHECK_EVERY_MS) { state.lastResult = "checked recently"; return Promise.resolve(); }
    checking = true;
    lsSet("checkedAt", Date.now());
    state.lastCheck = new Date().toISOString();
    var channel, bundled, current;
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
            var base = lsGet("pending") || lsGet("applied");
            return base ? idbGet(RECORDS, base).catch(function () { return null; }) : null;
          })
          .then(function (rec) {
            current = (rec && rec.bundledVersion === state.bundled && rec.files) || {};
            return download();
          });
      })
      .then(function (result) {
        state.lastResult = result;
        log(result);
      })
      .then(function () { checking = false; }, function (e) { checking = false; throw e; });

    function download() {
      var skip = bundled.skip || [];
      var trim = bundled.trimBgm || [];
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
        if (bytes > CELLULAR_LIMIT_BYTES && conn.type === "cellular") {
          lsSet("checkedAt", null); // look again on the next launch
          return "waiting for Wi-Fi for " + Math.round(bytes / 1048576) + " MB";
        }
        var i2 = 0;
        function next() {
          if (i2 >= need.length) return Promise.resolve();
          var p = need[i2++];
          var entry = channel.files[p];
          var url = new URL(entry.url, cfg.channel).href;
          return fetchWithTimeout(url, 120000, { cache: "no-cache" })
            .then(function (r) { return r.arrayBuffer(); })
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
          var rec = { version: channel.version, bundledVersion: state.bundled, files: target, savedAt: Date.now() };
          return idbPut(RECORDS, channel.version, rec).then(function () {
            lsSet("pending", channel.version);
            state.pending = channel.version;
            return "downloaded " + channel.version + " (" + need.length + " files, " +
              Math.round(bytes / 1024) + " KB); it plays from the next launch";
          });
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
