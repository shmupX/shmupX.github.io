import { App, HttpError, staticFiles } from "fresh";
import { define, type State } from "./utils.ts";
import { injectLauncherMarker } from "./lib/launcher-inject.ts";
import { dirIndexRedirect } from "./lib/static-indexes.ts";
import { c2PageHtml, c2VariantResponse, isC2Page } from "./lib/c2-page.ts";
import { handleGamemakers } from "./lib/gamemakers.ts";
import { apexRoot } from "./lib/apex-root.ts";
import { isVisualizerNamePath } from "./lib/visualizer-page.ts";
import { youtubeCaptionsResponse } from "./lib/youtube-captions.ts";
import {
  cloudLevelAliases,
  cloudLevelKeys,
  cloudShelfSlugs,
  subdomainOf,
  subdomainRedirect,
  withBuiltinAliases,
} from "./lib/level-subdomain.ts";
import { dirname, fromFileUrl, join } from "@std/path";
import { serveFile } from "@std/http/file-server";
import { launcherDataDir } from "./lib/desktop-browser.ts";
import {
  applyKept,
  injectKeptStorage,
  KEPT_FILE_NAME,
  KEPT_STORAGE_URL,
  readBody,
  readKept,
} from "./lib/kept-storage.ts";
import { decodedPath, memberLibrary } from "./lib/member-packs.ts";
import {
  MEMBER_DEFAULTS,
  memberPacks,
  packFileName,
  packFor,
} from "./lib/member-content.ts";
import {
  GAME_FAVS_KEY,
  localRunOptions,
  scheduleFavoritesSync,
  SHELF_FAVS_KEY,
} from "./lib/steam-favorites.ts";
import { isStored, serveStored, sweepPartials } from "./lib/offline-store.ts";
import { serveSpriteX } from "./lib/spritex-proxy.ts";
import { shortLinkResponse } from "./lib/short-links.ts";
import { gamePaletteResponse } from "./lib/game-palettes.ts";
import { paletteDataResponse } from "./lib/palettes.ts";
import { projectLinkResponse, siteListResponse } from "./lib/project-links.ts";
import { videosManifestResponse } from "./lib/videos-manifest.ts";
import { playlistResponse } from "./lib/playlists.ts";
import {
  arcadeRecipePath,
  isKeptManifest,
  isLeftOut,
  keepArcadeBoard,
  keepArcadePlayer,
  keptManifest,
  localizeCatalog,
  ROMSET_PATH,
  sourceFor,
} from "./lib/streamed-payloads.ts";

export const app = new App<State>();

// Short links: codemonkey.games/<name> (and link.codemonkey.games/<name>) opens
// a project link fixed in code (lib/project-links.ts) or, failing that,
// wherever the link made at /links/ points (lib/short-links.ts). Outermost on purpose and only on a 404, so
// every page, route, alias and subdomain answers first and a link can never
// shadow one. Fresh throws its 404 rather than returning it, so both are
// caught; anything else passes through untouched. Not in a packaged app,
// whose 404s stay local and instant.
// mv.codemonkey.games/<name>: the C2 page making the music video for
// easierbycode.com/<name>.mp3, when there is one (lib/c2-page.ts). Last of
// the 404 answers, so it never shadows a page or a link.
function c2Variant(req: Request): Promise<Response | null> {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ??
    new URL(req.url).host;
  return c2VariantResponse(req, subdomainOf(host), async () => {
    const file = await findStaticFile("c2", "index.html");
    return file ? await Deno.readTextFile(file) : null;
  });
}
const LINKS_ON = (Deno.build as { standalone?: boolean }).standalone !== true;
app.use(async (ctx) => {
  if (!LINKS_ON) return ctx.next();
  let res: Response;
  try {
    res = await ctx.next();
  } catch (err) {
    if ((err as { status?: number })?.status !== 404) throw err;
    const link = projectLinkResponse(ctx.req) ??
      await shortLinkResponse(ctx.req) ?? await c2Variant(ctx.req);
    if (link) return link;
    throw err;
  }
  if (res.status !== 404) return res;
  return projectLinkResponse(ctx.req) ?? (await shortLinkResponse(ctx.req)) ??
    (await c2Variant(ctx.req)) ?? res;
});

// /directory.txt, /sitemap.xml and /robots.txt (lib/project-links.ts): every
// friendly name on the site and the pages they open, built from the same
// tables that route them, so the lists can't drift from the site.
app.use((ctx) => siteListResponse(ctx.req) ?? ctx.next());

// Palette JSON, the ES module, its types and CSS (lib/palettes.ts). Ahead of
// staticFiles() so /palettes/*.json is data, not a missing file under the page.
app.use((ctx) => paletteDataResponse(ctx.req) ?? ctx.next());

// /videos.json (lib/videos-manifest.ts): the public videos, readable by any
// origin.
app.use((ctx) => videosManifestResponse(ctx.req) ?? ctx.next());

// On link.codemonkey.games a project link answers ahead of a page of the
// same name, so /palettes 302s to the apex legend rather than serving it
// here. Other hosts still let the page win; the 404 handler below catches
// names that are only short links.
app.use((ctx) => {
  if (!LINKS_ON) return ctx.next();
  const host = ctx.req.headers.get("x-forwarded-host") ??
    ctx.req.headers.get("host") ?? new URL(ctx.req.url).host;
  if (subdomainOf(host) !== "link") return ctx.next();
  return projectLinkResponse(ctx.req) ?? ctx.next();
});

// Per-game palettes: /palettes-2028, /palettes-kyle, and their .json
// (lib/game-palettes.ts). After the link-host redirects, ahead of
// staticFiles(), so the apex serves the page and link.codemonkey.games 302s.
app.use(async (ctx) => (await gamePaletteResponse(ctx.req)) ?? ctx.next());

// Playlists (lib/playlists.ts): /<name>.m3u answers with the copy an admin
// saved from /playlists/ when there is one (else staticFiles() serves git's),
// /<Name>.m3u goes to the lowercase name, and /api/playlists lists and saves.
app.use(async (ctx) => (await playlistResponse(ctx.req)) ?? ctx.next());

// /api/youtube-captions?url=<YouTube or Shorts link> (lib/youtube-captions.ts):
// that video's captions as WebVTT for MV Creator, which a page can't read
// from YouTube itself.
app.use(async (ctx) => (await youtubeCaptionsResponse(ctx.req)) ?? ctx.next());

// Stamp the launcher-detection marker (lib/launcher-inject.ts) into every
// game HTML response, wherever it comes from: staticFiles() built-ins or
// per-game Fresh routes. Registered ahead of staticFiles() so it wraps those
// responses too. Gated to /games/* so the dashboard shell and the editor stay
// untouched. The marker script only activates when the page is actually
// embedded (window.parent !== window). Validator headers are dropped along
// with content-length: a 304 against a pre-injection cached copy would
// otherwise keep serving unstamped HTML.
app.use(async (ctx) => {
  const res = await ctx.next();
  if (ctx.req.method !== "GET" || res.status !== 200) return res;
  const path = new URL(ctx.req.url).pathname;
  if (!/^\/games(\/|$)/.test(path)) return res;
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("text/html")) return res;
  const html = injectLauncherMarker(await res.text());
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  headers.delete("etag");
  headers.delete("last-modified");
  return new Response(html, { status: res.status, headers });
});

// Cross-origin isolation for the PS2 and Switch players. Both keep guest RAM
// in a shared WebAssembly.Memory addressed by worker threads, which browsers
// gate on SharedArrayBuffer, which in turn requires the document to arrive
// cross-origin-isolated. Scoped to these two prefixes because a site-wide COEP
// would break every other embedded page's cross-origin subresources.
//
// These players are opted-in downloads, so in practice static/emu-sw.js serves
// them out of Cache Storage and stamps the same pair itself. This covers the
// case where the files are present on the server instead. Keep the list in
// sync with ISOLATED_PLAYERS in vite.config.ts (dev) and emu-sw.js.
const ISOLATED_PLAYERS = ["/ps2/", "/switch/"];
app.use(async (ctx) => {
  const res = await ctx.next();
  const path = new URL(ctx.req.url).pathname;
  if (ISOLATED_PLAYERS.some((p) => path.startsWith(p))) {
    res.headers.set("Cross-Origin-Opener-Policy", "same-origin");
    res.headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  }
  return res;
});

// The installed apps' self-update (scripts/app-update/build-channel.ts): an
// app's page is https://localhost (Cordova), so the manifest and every file it
// lists must be readable cross-origin. All of it is the public game the site
// already serves; GET and HEAD only, and no credentials.
const APP_UPDATE_PATHS = [
  "/app-updates/",
  "/games/2028-ai/assets/",
  "/games/2028-ai/lib/",
  "/phaser-plugins/phaser-global.js",
  "/phaser-plugins/extract-mode.js",
  "/gamepad-compatibility-plugin.js",
  "/firebase-config.js",
];
app.use(async (ctx) => {
  const method = ctx.req.method;
  const path = new URL(ctx.req.url).pathname;
  if (
    !APP_UPDATE_PATHS.some((p) =>
      p.endsWith("/") ? path.startsWith(p) : path === p
    )
  ) {
    return ctx.next();
  }
  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, HEAD",
        "access-control-max-age": "86400",
      },
    });
  }
  const res = await ctx.next();
  if (method !== "GET" && method !== "HEAD") return res;
  try {
    res.headers.set("access-control-allow-origin", "*");
    return res;
  } catch {
    // A response with locked headers: copy it.
    const headers = new Headers(res.headers);
    headers.set("access-control-allow-origin", "*");
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }
});

// Send a static directory index to its trailing-slash form before staticFiles()
// can answer the bare one itself — see lib/static-indexes.ts for what breaks
// otherwise. GET and HEAD only, so a 301's method rewriting never applies to
// anything but a page load. vite.config.ts does the same in dev.
app.use((ctx) => {
  if (ctx.req.method !== "GET" && ctx.req.method !== "HEAD") return ctx.next();
  const url = new URL(ctx.req.url);
  const to = dirIndexRedirect(url.pathname + url.search);
  if (to === null) return ctx.next();
  return new Response(null, { status: 301, headers: { location: to } });
});

// The Friday meeting flyers (lib/gamemakers.ts): gamemakers.codemonkey.games
// and codemonkey.games/gamemakers/ list the weeks, show each week's README.md
// as a house-style page at /<MMDDYY>, and serve it raw at /<MMDDYY>.md. Ahead
// of the level subdomains, so the gamemakers root is never a NEW GAME.
app.use((ctx) => handleGamemakers(ctx.req) ?? ctx.next());

// `<name>.codemonkey.games/` is the level called <name>: its root goes to
// the game with that level, or — when no level has the name but the Dezaemon
// shelf has a game of that slug (elfin.codemonkey.games) — to the editor's
// ?play= hand-off that runs the cart, or — when neither does — to the
// editor's NEW GAME with the name filled in. Only the root; every other path
// on a subdomain serves as the apex does. lib/level-subdomain.ts has the
// matching rules, the cached level listing and the alias index it reads —
// both from shmupX's own subtree (shmupX/levels, shmupX/levelAliases), never
// the root copies cmg keeps — (2019.codemonkey.games is 2019-PS2 by alias),
// and the shelf's slugs from the shared dezaemon/index.
// Ahead of
// staticFiles() and the dashboard route, GET and HEAD only.
app.use(async (ctx) => {
  if (ctx.req.method !== "GET" && ctx.req.method !== "HEAD") return ctx.next();
  if (new URL(ctx.req.url).pathname !== "/") return ctx.next();
  const peek = subdomainRedirect(ctx.req, []);
  if (peek === null) return ctx.next();
  const [listed, aliases, shelf] = await Promise.all([
    cloudLevelKeys(),
    cloudLevelAliases(),
    cloudShelfSlugs(),
  ]);
  // kyle is committed with the site and may not be in the cloud listing yet.
  // A failed listing already sends unknown labels to the game; a successful
  // listing that lacks kyle would otherwise open NEW GAME.
  const keys = listed === null
    ? null
    : listed.includes("kyle")
    ? listed
    : [...listed, "kyle"];
  return subdomainRedirect(
    ctx.req,
    keys,
    withBuiltinAliases(aliases),
    undefined,
    shelf ?? [],
  ) ?? ctx.next();
});

// codemonkey.games/ (and www.) is 2028's STAFF ROLL, the launcher is at
// /launcher (routes/launcher.tsx), and a root URL with a query goes on to the
// launcher with it (lib/apex-root.ts). After the subdomain roots, so those
// keep their redirects; every other host's root, localhost and a packaged
// app's included, is still the launcher. The page is
// static/staffroll/index.html itself; if it can't be found, the launcher
// answers as before rather than a 404.
let staffRollHtml: Promise<string | null> | undefined;
app.use(async (ctx) => {
  const root = apexRoot(ctx.req);
  if (root === null) return ctx.next();
  if (root.kind === "redirect") {
    return new Response(null, {
      status: 302,
      headers: { location: root.location, "cache-control": "no-store" },
    });
  }
  const html = await (staffRollHtml ??= findStaticFile(
    "staffroll",
    "index.html",
  ).then((file) => file ? Deno.readTextFile(file) : null).catch(() => null));
  if (html === null) return ctx.next();
  return new Response(ctx.req.method === "HEAD" ? null : html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-cache",
    },
  });
});

// A packaged app's page keeps nothing past the launch (a fresh CEF profile and
// port every time), so its server keeps what has to last, under the launcher's
// data directory, and answers for it ahead of staticFiles() — whose build
// snapshot still lists what the binary left out, and would 500 opening it:
//
// - What the binary leaves out (lib/streamed-payloads.ts) and the arcade
//   player it never carried are downloaded the first time they are asked for
//   and served from disk after, online or not (lib/offline-store.ts). A
//   romset's first request brings its whole board with it — player, engine
//   recipe, MAME core — so a board installed once plays offline. A kept
//   folder's manifest lists only the tracks the store holds, since the level
//   loader plays silence for a listed track that is not there.
// - The catalogue calls the kept cores `local`, so the dashboard asks this
//   server for them instead of mirroring them through the service worker.
// - The installed-cores set and the arcade shelf are kept on disk too, and put
//   back into every page's localStorage before its scripts run
//   (lib/kept-storage.ts).
//
// - The favorites — the dashboard's starred rows, the shelf's starred games —
//   are kept keys too, and a change to either is passed on to
//   lib/steam-favorites.ts, which gives each favorite its own Steam entry.
// - The Steam build (lib/launcher-flavor.ts) carries no member content and
//   never downloads it: every path a member rule names (lib/member-content.ts)
//   is answered out of the member packs the player has dropped in or imported
//   (lib/member-packs.ts), or with a 404 that names the pack it comes in. A
//   romset from a pack still brings its player and core, from where any
//   packaged app gets them.
// - What no packaged build embeds (lib/streamed-payloads.ts LEFT_OUT_FOLDERS:
//   the Switch's core, keys and cartridges) is a pack's to answer, a default
//   where one is kept (the empty cartridge list), or a 404.
//
// None of it runs outside a packaged app — a checkout and the deploy serve
// static/ as they always have — except the packs: a build that SHMUPX_MEMBERS
// (--members) names a folder to reads packs from it, a checkout under `deno
// task dev` included, and they answer ahead of whatever else that build has.
// That is how a pack is tried before a Steam build is made.
const STANDALONE = (Deno.build as { standalone?: boolean }).standalone === true;
const DATA_DIR = launcherDataDir(
  Deno.build.os === "windows"
    ? "windows"
    : Deno.build.os === "darwin"
    ? "darwin"
    : "linux",
  Deno.env.toObject(),
);
const STORE_ROOT = join(DATA_DIR, "offline");
const KEPT_FILE = join(DATA_DIR, KEPT_FILE_NAME);
const MEMBERS = memberLibrary();
const FAV_KEYS = [GAME_FAVS_KEY, SHELF_FAVS_KEY];
if (STANDALONE) sweepPartials(STORE_ROOT);

/** A MEMBER_DEFAULTS answer for the decoded URL path `path`, or null when it has none. */
function memberDefault(path: string, method: string): Response | null {
  if (!(path in MEMBER_DEFAULTS)) return null;
  return new Response(method === "HEAD" ? null : MEMBER_DEFAULTS[path], {
    headers: {
      "content-type": "application/json; charset=UTF-8",
      "cache-control": "no-store",
    },
  });
}

/**
 * The 404 for a member path no pack here answers: it names the pack, so the
 * eShop's install (static/eshop-library.js) can say where the file comes from.
 */
function memberNotFound(
  pathname: string,
  rule: { id: string; title: string },
): Response {
  return new Response(
    `${pathname} comes in the "${rule.title}" member pack ` +
      `(${packFileName(rule.id)}).`,
    {
      status: 404,
      headers: {
        "content-type": "text/plain; charset=UTF-8",
        "x-shmupx-member-pack": rule.id,
      },
    },
  );
}

// The website carries no third-party content either: .gitignore keeps the
// member packs' files out of git, so Deploy never has them. A member path the
// deploy does have (the Saturn tone bank, the Switch page) is served as any
// file is; one it does not have gets the same named 404 the Steam build gives,
// or its MEMBER_DEFAULTS answer, instead of a bare one.
const WEB_MEMBER_RULES = memberPacks([]);
app.use(async (ctx) => {
  if (STANDALONE || MEMBERS) return ctx.next();
  const { method } = ctx.req;
  if (method !== "GET" && method !== "HEAD") return ctx.next();
  const path = decodedPath(new URL(ctx.req.url).pathname);
  const rule = path ? packFor(path, WEB_MEMBER_RULES) : null;
  if (!path || !rule) return ctx.next();
  // Fresh throws its 404 (HttpError) rather than returning one when nothing
  // further down answers.
  try {
    const res = await ctx.next();
    if (res.status !== 404) return res;
  } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 404) throw err;
  }
  return memberDefault(path, method) ??
    memberNotFound(new URL(ctx.req.url).pathname, rule);
});

app.use(async (ctx) => {
  if (!STANDALONE && !MEMBERS) return ctx.next();
  const { method } = ctx.req;
  const { pathname } = new URL(ctx.req.url);
  if (STANDALONE && pathname === KEPT_STORAGE_URL) {
    if (method !== "PUT") return new Response(null, { status: 405 });
    const body = await readBody(ctx.req);
    const before = body === null ? null : await readKept(KEPT_FILE);
    const status = body === null ? 400 : await applyKept(KEPT_FILE, body);
    if (before && status === 204) {
      const after = await readKept(KEPT_FILE);
      if (FAV_KEYS.some((k) => before.values[k] !== after.values[k])) {
        const origin = new URL(ctx.req.url).origin;
        scheduleFavoritesSync(
          () => localRunOptions(origin),
          async () => (await readKept(KEPT_FILE)).values,
        );
      }
    }
    return new Response(null, { status });
  }
  if (method !== "GET" && method !== "HEAD") return ctx.next();

  if (MEMBERS) {
    const path = decodedPath(pathname);
    const rule = path ? MEMBERS.ruleFor(path) : null;
    if (path && rule) {
      const res = await MEMBERS.serve(ctx.req, path);
      if (res) {
        if (
          ROMSET_PATH.test(pathname) &&
          (res.status === 200 || res.status === 206)
        ) {
          // As keepArcadeBoard does for a download: the first time, the
          // install's probe waits for the player, so installed means
          // playable offline; after that it is topped up in the background.
          const first =
            !(await isStored(STORE_ROOT, arcadeRecipePath(pathname)));
          const player = keepArcadePlayer(pathname, { root: STORE_ROOT })
            .catch((err) =>
              console.warn(`[members] ${pathname}: ${err.message}`)
            );
          if (first) await player;
        }
        return res;
      }
      // The Steam build has nothing else to answer with. Any other build
      // goes on to what it carries or downloads — or, just below, to what
      // it never carries.
      if (MEMBERS.exclusive) {
        return memberDefault(path, method) ?? memberNotFound(pathname, rule);
      }
    }
  }

  if (!STANDALONE) return ctx.next();
  if (isLeftOut(pathname)) {
    const path = decodedPath(pathname);
    return (path ? memberDefault(path, method) : null) ??
      new Response(null, { status: 404 });
  }

  if (pathname === "/emulators.json" && method === "GET") {
    const res = await ctx.next();
    if (!res.ok) return res;
    return Response.json(localizeCatalog(await res.json()), {
      headers: { "cache-control": "no-store" },
    });
  }

  if (isKeptManifest(pathname) && method === "GET") {
    return keptManifest(pathname, { root: STORE_ROOT });
  }
  const source = sourceFor(pathname);
  if (source) {
    if (ROMSET_PATH.test(pathname)) {
      // The install's probe waits for the whole board, so installed means
      // playable offline; later launches top it up in the background.
      const first = !(await isStored(STORE_ROOT, pathname));
      const board = keepArcadeBoard(pathname, { root: STORE_ROOT }).catch(
        (err) => console.warn(`[offline] ${pathname}: ${err.message}`),
      );
      if (first) await board;
    }
    return serveStored(ctx.req, pathname, { root: STORE_ROOT, source });
  }

  const res = await ctx.next();
  const type = res.headers.get("content-type") ?? "";
  if (method !== "GET" || res.status !== 200 || !type.includes("text/html")) {
    return res;
  }
  const html = injectKeptStorage(await res.text(), await readKept(KEPT_FILE));
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  headers.delete("etag");
  headers.delete("last-modified");
  return new Response(html, { status: 200, headers });
});

// codemonkey.games/spriteX/ is spriteX, served from its own deployment with
// shmupX's database root set on its pages, so it lists and packs into
// shmupX/atlases rather than cmg's root catalog (lib/spritex-proxy.ts).
// After the packaged app's middleware, so its pages get the kept storage
// every page gets; ahead of staticFiles(), which has nothing there.
app.use(async (ctx) => (await serveSpriteX(ctx.req)) ?? ctx.next());

// codemonkey.games/commercial's video, codemonkey.games/midas.mp4 (MV
// Creator's Midas demo, filmed), /nora's two Squirrel Nuts ads, /daltonius's
// boss battle video and Short, the shmupX guide video and the press kit,
// served with byte ranges: iOS Safari
// plays a video only from a server that answers Range with 206, and
// staticFiles() answers every request whole (as the deploy does, see
// lib/offline-store.ts). serveFile() does ranges, HEAD and ETags. The file
// is looked for up from this module and from the working directory, since
// the deploy runs the bundled _fresh/server.js, not this file, with static/
// copied to _fresh/client/; if none has it, staticFiles() answers as before.
const RANGED_VIDEOS: Record<string, string[]> = {
  "/commercial/commercial.mp4": ["commercial", "commercial.mp4"],
  "/midas.mp4": ["midas.mp4"],
  "/nora/squirrel-nuts-ad.mp4": ["nora", "squirrel-nuts-ad.mp4"],
  "/nora/squirrel-nuts-short.mp4": ["nora", "squirrel-nuts-short.mp4"],
  // Code Wizard promo + B-roll (static/wizard): 9:16 promo, 16:9 cut, and
  // four vertical B-roll clips.
  "/wizard/code-wizard-promo.mp4": ["wizard", "code-wizard-promo.mp4"],
  "/wizard/code-wizard-promo-wide.mp4": [
    "wizard",
    "code-wizard-promo-wide.mp4",
  ],
  "/wizard/broll-summon.mp4": ["wizard", "broll-summon.mp4"],
  "/wizard/broll-spell.mp4": ["wizard", "broll-spell.mp4"],
  "/wizard/broll-parade.mp4": ["wizard", "broll-parade.mp4"],
  "/wizard/broll-portal.mp4": ["wizard", "broll-portal.mp4"],
  // Daltonius's boss battle to boss.mp3: 1:27 at 1080p and a 0:51 vertical
  // Short (static/daltonius, script beside them).
  "/daltonius/daltonius-boss-battle.mp4": [
    "daltonius",
    "daltonius-boss-battle.mp4",
  ],
  "/daltonius/daltonius-boss-short.mp4": [
    "daltonius",
    "daltonius-boss-short.mp4",
  ],
  // Shout It Into Existence, the README tagline's music video: 1:24 at 1080p
  // and a 0:52 vertical Short (static/shout, script and tracks beside them).
  "/shout/shout-into-existence.mp4": ["shout", "shout-into-existence.mp4"],
  "/shout/shout-into-existence-short.mp4": [
    "shout",
    "shout-into-existence-short.mp4",
  ],
  // The C2 Short at 540x960: the feature on the Digi Story's NOW SHOWING
  // card, and on the city's screens when C2 is the card's ad.
  "/digi-story/c2-short.mp4": ["digi-story", "c2-short.mp4"],
  // The shmupX guide: the /start flipbook's eight pages as a 28 s vertical
  // video with the BGM from easierbycode.com/5.mp3, played on /guide (static/guide).
  "/shmupx-guide.mp4": ["shmupx-guide.mp4"],
  // The press kit (link.codemonkey.games/pr.zip): not a video, but served
  // the same way so a large download can resume.
  "/pr.zip": ["pr.zip"],
};
const rangedVideos = new Map<string, Promise<string | null>>();
/** A file under static/ (or the build's client/ copy of it), or null. */
async function findStaticFile(...parts: string[]): Promise<string | null> {
  const starts: string[] = [];
  try {
    starts.push(dirname(fromFileUrl(import.meta.url)));
  } catch { /* not a file: URL */ }
  starts.push(Deno.cwd());
  for (const start of starts) {
    let dir = start;
    for (let i = 0; i < 6; i++) {
      // static/ in a checkout; client/ is where the build copies it
      // beside _fresh/server.js.
      for (const base of ["static", "client"]) {
        const file = join(dir, base, ...parts);
        try {
          if ((await Deno.stat(file)).isFile) return file;
        } catch { /* keep walking */ }
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}
app.use(async (ctx) => {
  const { method } = ctx.req;
  if (method !== "GET" && method !== "HEAD") return ctx.next();
  const path = new URL(ctx.req.url).pathname;
  const parts = RANGED_VIDEOS[path];
  if (!parts) return ctx.next();
  if (!rangedVideos.has(path)) rangedVideos.set(path, findStaticFile(...parts));
  const file = await rangedVideos.get(path)!;
  if (!file) return ctx.next();
  const res = await serveFile(ctx.req, file);
  return res.status === 404 ? ctx.next() : res;
});

// /visualizer/<name>: same page as /visualizer/, personalised in the browser
// (Happy New Year lower-third). Ahead of staticFiles(), which would 404 the
// bare name segment; assets under /visualizer/ (style.css, sprites/, …) are
// left alone (lib/visualizer-page.ts).
let visualizerIndexFile: Promise<string | null> | undefined;
app.use(async (ctx) => {
  if (ctx.req.method !== "GET" && ctx.req.method !== "HEAD") return ctx.next();
  const path = new URL(ctx.req.url).pathname;
  if (!isVisualizerNamePath(path)) return ctx.next();
  const file = await (visualizerIndexFile ??= findStaticFile(
    "visualizer",
    "index.html",
  ));
  if (!file) return ctx.next();
  const res = await serveFile(ctx.req, file);
  return res.status === 404 ? ctx.next() : res;
});

// codemonkey.games/c2 (and mv.codemonkey.games/c2): the C2 music video page,
// with the message from ?text= put in its title and link preview, so a
// texted link previews with it (lib/c2-page.ts).
app.use(async (ctx) => {
  if (ctx.req.method !== "GET") return ctx.next();
  const url = new URL(ctx.req.url);
  if (!isC2Page(url.pathname) || !url.search) return ctx.next();
  const res = await ctx.next();
  const type = res.headers.get("content-type") ?? "";
  if (res.status !== 200 || !type.includes("text/html")) return res;
  const html = c2PageHtml(await res.text(), url.search);
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  headers.delete("etag");
  headers.delete("last-modified");
  return new Response(html, { status: 200, headers });
});

app.use(staticFiles());

// Pass a shared value from a middleware
app.use(async (ctx) => {
  ctx.state.shared = "hello";
  return await ctx.next();
});

// Per-request access log. Useful in dev but noisy in production, so it's
// gated on SHMUPX_VERBOSE. The env is read per request so the toggle works at
// runtime, not just at build time.
const requestLoggerMiddleware = define.middleware((ctx) => {
  if (Deno.env.get("SHMUPX_VERBOSE")) {
    console.log(`${ctx.req.method} ${ctx.req.url}`);
  }
  return ctx.next();
});
app.use(requestLoggerMiddleware);

// Include file-system based routes here
app.fsRoutes();

// Default export for the @fresh/plugin-vite convention. Note this is NOT a
// valid `deno serve` entry: Fresh's App has no `fetch` property (only
// `handler()`/`listen()`), so auto-serve entries must use the built
// `_fresh/server.js`, which wraps the handler in `{ fetch }`. The
// `deno task start` task (see deno.json) does exactly that.
export default app;
