// The one copy of the Evil Invaders Firebase config that game pages use.
//
// Loaded by the hosted player (routes/games/2028-ai.tsx) and staged into every
// exported app by tools/build-level, so a level's leaderboard works the same in
// both. These are public client credentials — the same values the level editor
// already ships inline — and the database is guarded by its own RTDB rules, not
// by hiding this file.
//
// firebaseScores.js reads __FIREBASE_CONFIG__; level-loader.js accepts either
// this or the older `firebaseConfig` spelling, so both are set.
//
// The database is shared with cmg. shmupX's own games (levels/, levelAliases/)
// and its character library (characters/, atlases/) live under the shmupX/
// subtree of it (lib/rtdb-root.ts); every other node, the leaderboards
// included, stays at the root, and the root-level copies of those four are
// cmg's. So databaseURL stays the root, and the root goes on the PATH: the
// Firebase SDK refuses a databaseURL with a path in it, so SDK readers spell
// __RTDB_ROOT__ into their ref() paths. The characters library module
// (easierbycode.com/2019-es7/characters, and its <character-editor>) reads
// characters/<n> and atlases/<key> over REST from __CHARACTERS_DB__, which is
// therefore the database URL with the root on it.
window.__FIREBASE_CONFIG__ = {
  apiKey: "AIzaSyAHY_agipyNEXvY2J4jDgnlk9kLeM6O37Y",
  authDomain: "evil-invaders.firebaseapp.com",
  databaseURL: "https://evil-invaders-default-rtdb.firebaseio.com",
  projectId: "evil-invaders",
  storageBucket: "evil-invaders.firebasestorage.app",
  messagingSenderId: "149257705855",
  appId: "1:149257705855:web:3f048481dfc66cef61224a",
};
window.firebaseConfig = window.firebaseConfig || window.__FIREBASE_CONFIG__;
window.__RTDB_ROOT__ = "shmupX";
window.__CHARACTERS_DB__ = window.__FIREBASE_CONFIG__.databaseURL + "/" + window.__RTDB_ROOT__;

// Who is writing. A page that also loads firebase-auth-compat.js signs each
// visitor in anonymously as soon as the deferred SDK has run: no login screen,
// just an invisible per-browser account, so database rules can tell a real
// page from a bare script (database.rules.json; README-Technical.md, Locking
// down the shared database). A page without the auth SDK — an exported app,
// an older shell — skips this and writes exactly as before, and a sign-in that
// fails (the provider switched off in the console, no network) costs nothing:
// the rules in force today do not require it. __FIREBASE_SESSION__ resolves
// to the signed-in user, or null, for code that wants to wait for it.
//
// App Check rides the same hook. With a reCAPTCHA Enterprise site key in
// __FIREBASE_APPCHECK_SITE_KEY__ the page loads the App Check SDK and attests
// itself; without one (the default) nothing is loaded. Keep App Check in the
// console's monitoring mode: enforcing it would also refuse the REST writers
// that have no page to attest (the MCP server, the desktop export worker, the
// scripts, the watch bridge).
window.__FIREBASE_APPCHECK_SITE_KEY__ = window.__FIREBASE_APPCHECK_SITE_KEY__ || "";
window.__FIREBASE_SESSION__ = window.__FIREBASE_SESSION__ || new Promise(function (resolve) {
  function start() {
    var fb = window.firebase;
    if (!fb || typeof fb.initializeApp !== "function") return resolve(null);
    try {
      if (!fb.apps || fb.apps.length === 0) fb.initializeApp(window.__FIREBASE_CONFIG__);
    } catch (_) {
      return resolve(null);
    }
    var siteKey = window.__FIREBASE_APPCHECK_SITE_KEY__;
    if (siteKey) {
      var s = document.createElement("script");
      s.src = "https://www.gstatic.com/firebasejs/10.12.5/firebase-app-check-compat.js";
      s.onload = function () {
        try {
          fb.appCheck().activate(new fb.appCheck.ReCaptchaEnterpriseProvider(siteKey), true);
        } catch (e) {
          console.warn("[firebase] App Check did not start:", e && e.message);
        }
      };
      document.head.appendChild(s);
    }
    if (typeof fb.auth !== "function") return resolve(null);
    var auth = fb.auth();
    if (auth.currentUser) return resolve(auth.currentUser);
    var stop = auth.onAuthStateChanged(function (user) {
      if (!user) return;
      stop();
      resolve(user);
    });
    auth.signInAnonymously().catch(function (e) {
      stop();
      console.info("[firebase] anonymous sign-in unavailable:", e && e.code);
      resolve(null);
    });
  }
  // Deferred scripts (the compat SDK) have all run by DOMContentLoaded.
  if (typeof document === "undefined") return resolve(null);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
});
