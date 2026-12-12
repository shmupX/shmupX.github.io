// The Stadia cue: on Android, the launcher holds a game (or app) ready and
// starts it the moment a Google Stadia controller shows up.
//
// Desktop Chrome is sent straight in: `<name>.codemonkey.games/` redirects to
// the game before any page loads (lib/level-subdomain.ts). Chrome on Android
// and the Android app get the launcher instead, at `/?cue=<the same target>`,
// and the launcher starts the target when it sees a Stadia:
//
//   foodbaby.codemonkey.games/  (desktop) -> /games/2028-ai?level=foodbaby
//   foodbaby.codemonkey.games/  (Android) -> /?cue=%2Fgames%2F2028-ai%3Flevel%3Dfoodbaby
//                                            … then, on a Stadia, that game
//   spritex.codemonkey.games/   (Android) -> /?cue=%2FspriteX%2F  … spriteX
//   codemonkey.games/           (Android) -> no cue passed: DEFAULT_CUE, the
//                                            base editor of the base game (2019)
//
// Every parameter has a default: with no ?cue= on Android the launcher still
// holds DEFAULT_CUE, quietly (no banner) since nobody asked for a game. A cue
// that was passed shows a banner naming the game, which a tap also starts, so
// a visitor with no Stadia is never stuck.
//
// The Stadia is found by its gamepad id, which every transport it has left
// still carries: wired USB ("Stadia Controller rev. A", vendor 18d1, product
// 9400) and Bluetooth (named "Stadia…"). Desktop Chrome spells it
// "Stadia Controller rev. A (STANDARD GAMEPAD Vendor: 18d1 Product: 9400)",
// Chrome on Android and the Android app's WebView give just the device name,
// Firefox "18d1-9400-Stadia Controller rev. A". Its Wi-Fi mode only ever
// spoke to Stadia's servers, which are gone, so a page cannot see it that
// way. A browser exposes a pad only from its first button press, so "shows
// up" means the first press on it.
//
// Chrome versus Chrome on Android versus the Android app matters to pads
// (which ids carry the vendor and product, what a WebView passes through), so
// platformKind() names the three and code that cares asks it.

/** The launcher's query parameter that holds a cued game's URL. */
export const CUE_PARAM = "cue";

/**
 * What the launcher holds when no cue is passed: the base editor of the base
 * game, the launcher's own shmupX row (svelte-src/Dashboard.svelte GAMES).
 */
export const DEFAULT_CUE = "/editor/?game=2028-ai";

/**
 * The one other origin a cue may name: cmg's arcade player, where an arcade
 * subdomain (sfex2) boots its board. Keep in step with ARCADE_PLAYER_URL in
 * lib/level-subdomain.ts.
 */
export const CUE_ORIGINS = ["https://cmg.easierbycode.deno.net"];

/** Same as STADIA_PAD_RE in static/gamepad-support.js. */
export const STADIA_PAD_RE = /Stadia|18d1.{0,8}9400/i;

/**
 * Where the launcher is running:
 *   'android-app'    the Android app (a Cordova WebView: window.cordova, or a
 *                    WebView user agent, which says "; wv)")
 *   'android-chrome' Chrome, or another browser, on Android
 *   'ios'            an iPhone or iPad (an iPad asks for the desktop site and
 *                    says "Macintosh", but has a touchscreen)
 *   'desktop'        everything else: desktop Chrome, Firefox, Safari, Edge
 *
 * @param {{ userAgent?: string, userAgentData?: { platform?: string }, maxTouchPoints?: number }} [nav]
 * @param {{ cordova?: unknown }} [win]
 * @returns {'android-app' | 'android-chrome' | 'ios' | 'desktop'}
 */
export function platformKind(
  nav = globalThis.navigator,
  win = globalThis,
) {
  const ua = String(nav?.userAgent || "");
  const uaPlatform = String(nav?.userAgentData?.platform || "");
  const android = /android/i.test(uaPlatform) || /\bAndroid\b/i.test(ua);
  if (android) {
    return win?.cordova || /;\s*wv\)/.test(ua) ? "android-app" : "android-chrome";
  }
  if (
    /\b(iPhone|iPad|iPod)\b/.test(ua) ||
    (/\bMacintosh\b/.test(ua) && (nav?.maxTouchPoints || 0) > 1)
  ) return "ios";
  return "desktop";
}

/** Chrome on Android and the Android app: the two that wait for a Stadia. */
export function waitsForStadia(kind) {
  return kind === "android-chrome" || kind === "android-app";
}

/**
 * A cue URL the launcher may open, or null: a path on this origin, or a page
 * on one of CUE_ORIGINS. Never a protocol-relative "//host" or a backslash
 * trick, so a crafted link cannot load another site into the launcher.
 */
export function safeCueUrl(raw, origin = globalThis.location?.origin) {
  if (typeof raw !== "string" || !raw) return null;
  if (raw.startsWith("/")) {
    if (raw.startsWith("//") || raw.includes("\\")) return null;
    try {
      const base = origin || "https://codemonkey.games";
      return new URL(raw, base).origin === new URL(base).origin ? raw : null;
    } catch {
      return null;
    }
  }
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && CUE_ORIGINS.includes(u.origin) ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * The launcher's cue, or null when it should hold none: not on Android, or a
 * cue that is not safeCueUrl. `explicit` is whether the URL passed one (a
 * subdomain's redirect, or ?cue= typed by hand) — only then is there a banner.
 */
export function readCue(search, kind, origin = globalThis.location?.origin) {
  if (!waitsForStadia(kind)) return null;
  const params = new URLSearchParams(search || "");
  if (!params.has(CUE_PARAM)) return { url: DEFAULT_CUE, explicit: false };
  const url = safeCueUrl(params.get(CUE_PARAM), origin);
  return url ? { url, explicit: true } : null;
}

/**
 * What the banner calls a cue: the subdomain's own label when the launcher is
 * on one ("foodbaby", "spritex"), else what the URL names.
 */
export function cueName(url, hostname = globalThis.location?.hostname || "") {
  const host = String(hostname).toLowerCase();
  for (const site of ["codemonkey.games", "localhost"]) {
    if (host.endsWith("." + site)) {
      const label = host.slice(0, -(site.length + 1));
      if (label && !label.includes(".") && label !== "www") return label;
    }
  }
  try {
    const u = new URL(url, "https://codemonkey.games");
    const q = u.searchParams;
    if (u.pathname.startsWith("/spriteX/")) return "spriteX";
    return q.get("level") || q.get("play") || q.get("new") || q.get("rom") ||
      (u.pathname.startsWith("/editor/") ? "Editor" : u.pathname);
  } catch {
    return "game";
  }
}

/** Whether a Stadia is among the connected pads. */
export function hasStadia(pads) {
  for (const p of pads || []) {
    if (p && p.connected !== false && STADIA_PAD_RE.test(p.id || "")) return true;
  }
  return false;
}
