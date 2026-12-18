// Level subdomains: `<name>.codemonkey.games` is the level called <name>.
//
// A visit to the ROOT of a subdomain is routed by its label (main.ts, ahead
// of the dashboard route):
//
//   2019-ps2.codemonkey.games/   -> /games/2028-ai?level=2019-PS2   (a level
//                                   that exists: the game, straight in)
//   elfin.codemonkey.games/      -> /editor/?game=2028-ai&play=elfin  (no such
//                                   level, but a SHELF game of that slug: the
//                                   cart, run straight away)
//   anything-else.codemonkey.games/ -> /editor/?new=anything-else  (neither:
//                                   NEW GAME, named for the label)
//   sfex2.codemonkey.games/      -> cmg's arcade player, ?rom=sfex2 with its
//                                   BIOS sets  (an ARCADE_SUBDOMAINS label,
//                                   asked first)
//   psiop.codemonkey.games/      -> /games/2028-ai?level=foo  (a BUILTIN_ALIASES
//                                   alias; 2028 is another)
//   music.codemonkey.games/      -> /editor/?music=1  (an EDITOR_SUBDOMAINS
//                                   label: the editor opens straight into
//                                   one of its tools, MUSIC, on the stock
//                                   game, with the level chrome put away)
//   pixel.codemonkey.games/      -> /pixel-editor/  (a PAGE_SUBDOMAINS label:
//                                   a standalone tool page, the Pixel Editor;
//                                   painter is another; digi-daniel,
//                                   digi-dan, dan-digi, dj-digi and
//                                   digi-dj open the Digi Story; mv opens
//                                   MV Creator; ga and genius-avenue open
//                                   Genius Avenue; third-party-licenses and
//                                   opensource open the Third Party Notices;
//                                   link and go open Short links; live
//                                   opens 2028.Ai with online play on;
//                                   staffroll, staff-roll and credits open
//                                   2028's STAFF ROLL page; start, welcome
//                                   open the new-player flipbook, guide its video)
//
// Only the root is redirected. Every other path on a subdomain serves as the
// apex does, which is what lets the redirect be relative: the game page and
// its bundle load from the same host the visitor typed.
//
// The level is looked up by name in the cloud (RTDB `shmupX/levels/*`, the
// same keys the level loader reads with ?level=). Only shmupX's own games are
// there: the database is shared with cmg, whose catalog is the root-level
// `levels/*`, and a label naming one of cmg's games and none of ours is a NEW
// GAME here, not cmg's game (lib/rtdb-root.ts). Hostnames are
// case-insensitive and RTDB keys are not — the level is stored as `2019-PS2`
// — so the label is matched exactly first, then lowercased, then against
// every key's lowercase (sorted, so a tie such as `ramsie`/`Ramsie` resolves
// the same way every time). A key the DNS could never spell (a space, an
// underscore, a dot) is reached by its slug: every run of such characters
// becomes one hyphen, so master-arena-mod.codemonkey.games is the level stored
// as `Master Arena Mod` (levelSlug). The slug is the level's own name, so it
// ranks above an alias.
//
// A game can also answer to ALIASES: other labels that name the same level,
// so 2019.codemonkey.games and streetfighter.codemonkey.games both open
// 2019-PS2. They live in one small index beside the levels, RTDB
// `shmupX/levelAliases/<alias>` = the level's key, written by
// `deno task level:alias` (scripts/level-alias.ts). An alias is a lowercase
// DNS label and never wins over a level's own key: a level called `2019`
// would answer to 2019 first. The level loader reads the same index for
// ?level=<alias>.
//
// The SHELF is the community Dezaemon 2 library (RTDB `dezaemon/index/<slug>`,
// published by `deno task deza:upload`; the slug is the title lowercased with
// runs of anything but a-z0-9 made one hyphen, so `Elfin` is `elfin`). It is
// asked after the levels and the aliases, so a level, or an alias, always keeps
// a name it already answers to, and before NEW GAME, so a name that is
// someone's cart is never offered as a blank slate. The editor's own `?play=`
// hand-off (static/editor/index.html playDezaemonLibrarySlug, the one the
// launcher's coverflow sends) resolves the slug and runs the cart. Carts that
// live only in one browser (eShop installs, a visitor's own exports) are not in
// the database, so no host can name them.
//
// The key list comes from one shallow REST read, cached for a minute the way
// /characters caches its listing. When the database cannot be read at all the
// label is sent to the GAME, not the editor: a shared link to a real level is
// the common case, and the loader's own "no such level" screen is a better
// failure than a stranger's editor opening over a name that exists. The shelf
// listing is read the same way, but an unreadable one (with levels readable) is
// an empty shelf: opening a cart's player over a name nobody has claimed would
// cost the NEW GAME a stranger came for.

import { rtdbPath } from "./rtdb-root.ts";

export const DEFAULT_SITE_HOSTS = ["codemonkey.games", "localhost"];

/** Labels that are the apex under another name, never a level. */
export const RESERVED_SUBDOMAINS = new Set(["www"]);

// The DATABASE, not the subtree: CHARACTERS_DB names the base the way it
// always has (a deployment that set it to the bare database URL still works),
// and the shmupX root goes on the paths below.
export const LEVELS_DB = Deno.env.get("CHARACTERS_DB") ??
  "https://evil-invaders-default-rtdb.firebaseio.com";
export const LEVELS_PATH = rtdbPath("levels");
export const ALIASES_PATH = rtdbPath("levelAliases");
// The Dezaemon library is a shared store, not a game catalog, so it stays at
// the database root (lib/rtdb-root.ts): rtdbPath leaves it alone.
export const SHELF_PATH = rtdbPath("dezaemon/index");
export const KEYS_CACHE_MS = 60_000;

export const GAME_URL = "/games/2028-ai";
export const NEW_GAME_URL = "/editor/";
// What the launcher's coverflow sends for a shelf game too
// (svelte-src/Dashboard.svelte): /editor/?game=2028-ai&play=<slug>.
export const SHELF_PLAY_URL = "/editor/";
export const SHELF_GAME_ID = "2028-ai";

// The arcade player that boots a MAME romset by name (`?rom=<romset>`). It is
// cmg's page: the launcher mirrors it under this origin through
// static/emu-sw.js, but only in a browser that has installed the Arcade core,
// so a cold visit to a subdomain is sent to cmg's own copy, which always
// answers. Keep the origin in step with CORE_ORIGIN (lib/streamed-payloads.ts).
export const ARCADE_PLAYER_URL =
  "https://cmg.easierbycode.deno.net/arcade/play.html";

/**
 * Labels that open an arcade board rather than a level: label -> the romset
 * the player boots and the BIOS sets it mounts beside it (the player's
 * `?bios=`, the same list the dashboard's tile passes). sfex2.codemonkey.games
 * is Street Fighter EX2, a ZN-2 board: without coh3002c and qsound_hle MAME
 * stops at "Loading Machine" and the game never starts. Fixed here, not in the
 * database, and asked first: a level or an alias never takes one of these
 * names.
 */
export const ARCADE_SUBDOMAINS: Readonly<
  Record<string, { rom: string; bios: readonly string[] }>
> = {
  sfex2: { rom: "sfex2", bios: ["coh3002c", "qsound_hle"] },
};

/**
 * Labels that open one of the editor's own tools, full screen, rather than a
 * level: label -> the editor query that does it. music.codemonkey.games is
 * MUSIC (static/editor/music-maker.js, 音まろ) on the stock game, the public
 * way in to the music maker: the editor's ?music=1 opens it the moment the
 * game is loaded and hides the level chrome around it (body.music-solo).
 * A visitor's own query rides along (withQuery), so
 * music.codemonkey.games/?level=foo is MUSIC on foo's soundtrack. Fixed here
 * like ARCADE_SUBDOMAINS, asked right after them: a level, an alias or a shelf
 * game never takes one of these names.
 */
export const EDITOR_SUBDOMAINS: Readonly<
  Record<string, ReadonlyArray<readonly [string, string]>>
> = {
  music: [["music", "1"]],
};

/**
 * Labels that open one of the site's standalone tool pages: label -> its
 * path. pixel.codemonkey.games and painter.codemonkey.games are the Pixel
 * Editor (static/pixel-editor/, the CG-cell painter with live rooms), the
 * public way in to the pixel painter: the page opens on an empty sprite in a
 * fresh room, so a visitor is drawing on the first screen, and the address
 * it settles on (?room=) is the share link on the host they typed. A
 * visitor's own query rides along (withQuery), so
 * pixel.codemonkey.games/?sprite=x opens that cloud sprite. Asked with
 * EDITOR_SUBDOMAINS, before any level, alias or shelf game.
 */
export const PAGE_SUBDOMAINS: Readonly<Record<string, string>> = {
  pixel: "/pixel-editor/",
  painter: "/pixel-editor/",
  // Digi Daniel's digital stories (static/digi-story/): the channel's own name
  // as an address, with digi-dan, dan-digi, dj-digi, digi-dj and daniel-digi
  // beside it.
  // codemonkey.games/digi-daniel (and the other four) is the same page by path
  // (lib/static-indexes.ts PATH_ALIASES).
  "digi-daniel": "/digi-story/",
  "digi-dan": "/digi-story/",
  "dan-digi": "/digi-story/",
  "dj-digi": "/digi-story/",
  "digi-dj": "/digi-story/",
  "daniel-digi": "/digi-story/",
  // MV Creator (static/mv/): the music video timeline sequencer, every
  // maker's timeline with an editor on it. codemonkey.games/mv is the same
  // page by path (lib/static-indexes.ts STATIC_INDEXES).
  mv: "/mv/",
  // Genius Avenue (static/genius/): the CSS-3D street with Dreamweaver Studio
  // and Codemonkey Games on it. codemonkey.games/genius is the page;
  // /ga and /genius-avenue are the same page by path (lib/static-indexes.ts).
  ga: "/genius/",
  "genius-avenue": "/genius/",
  // Third Party Notices (static/license/): the licences of the software shmupX
  // ships. codemonkey.games/license is the page; /third-party-licenses and
  // /opensource are the same page by path (lib/static-indexes.ts).
  "third-party-licenses": "/license/",
  opensource: "/license/",
  // Short links (static/links/): link.codemonkey.games opens the page that
  // makes them, and link.codemonkey.games/<name> opens a link the way
  // codemonkey.games/<name> does (main.ts), since every other path on a
  // subdomain serves as the apex does. go is wired the same, but on Dec 17,
  // 2026 go.codemonkey.games did not reach the site at all (every other label
  // did), so link is the one in use.
  link: "/links/",
  go: "/links/",
  // Online live runs: live.codemonkey.games opens 2028.Ai (the level foo, as
  // 2028. and psiop. do) with online two-player on (?online=1), so a visitor's
  // run streams live and the title screen lists everyone else's runs to watch
  // or join (static/phaser-plugins/netplay-lobby.js, README-Technical.md
  // "Online"). The path's own query is a default: a visitor's ?level= opens
  // another game online, and ?online=0 turns it off (pageTarget).
  live: "/games/2028-ai?level=foo&online=1",
  // 2028's STAFF ROLL on a page of its own (static/staffroll/), read from the
  // game's bundle. /staff-roll and /credits are the same page by path
  // (lib/static-indexes.ts).
  staffroll: "/staffroll/",
  "staff-roll": "/staffroll/",
  credits: "/staffroll/",
  // The new-player flipbook (static/start/): shmupX in eight pictures, for
  // someone who has never seen it. codemonkey.games/start is the page;
  // /welcome is the same page by path (lib/static-indexes.ts). guide opens
  // its video (static/guide), as codemonkey.games/guide and
  // link.codemonkey.games/guide do.
  start: "/start/",
  welcome: "/start/",
  guide: "/guide/",
  // 2028's commercial (static/commercial/): the 27 s vertical spot and the
  // print ad. codemonkey.games/commercial is the same page by path
  // (lib/static-indexes.ts STATIC_INDEXES).
  commercial: "/commercial/",
};

/**
 * Aliases that ship with the site, beside the cloud index: alias -> level key.
 * psiop.codemonkey.games and 2028.codemonkey.games are the 2028.Ai game, saved
 * as the level `foo`. They count only while that level exists and no level
 * owns the name, exactly like an alias in `shmupX/levelAliases`, and an entry
 * in the cloud index for the same name wins (withBuiltinAliases).
 */
export const BUILTIN_ALIASES: Readonly<Record<string, string>> = {
  psiop: "foo",
  "2028": "foo",
};

/** The cloud alias index with BUILTIN_ALIASES under it: the cloud wins a name. */
export function withBuiltinAliases(
  aliases: LevelAliases | null | undefined,
): Record<string, string> {
  return { ...BUILTIN_ALIASES, ...(aliases ?? {}) };
}

/** The player's query for a board: its romset, then its BIOS sets if any. */
function arcadeQuery(
  board: { rom: string; bios: readonly string[] },
): Array<[string, string]> {
  const query: Array<[string, string]> = [["rom", board.rom]];
  if (board.bios.length) query.push(["bios", board.bios.join(",")]);
  return query;
}

// One DNS label: letters, digits and inner hyphens, 63 chars at most.
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** The hostname a Host (or X-Forwarded-Host) value names: no port, lowercased. */
export function hostnameOf(hostHeader: string | null | undefined): string {
  if (!hostHeader) return "";
  const first = hostHeader.split(",")[0].trim().toLowerCase();
  if (first.startsWith("[")) return first.slice(1, first.indexOf("]"));
  const colon = first.lastIndexOf(":");
  return colon > 0 && !first.slice(colon + 1).includes(":")
    ? first.slice(0, colon)
    : first;
}

/**
 * The level label a host names, or null: the apex itself, `www`, a host that
 * is not one of ours (a LAN address, the app's own deno.net URL), or a label
 * that is nested (`a.b.codemonkey.games`) all answer null.
 */
export function subdomainOf(
  hostHeader: string | null | undefined,
  siteHosts: readonly string[] = DEFAULT_SITE_HOSTS,
): string | null {
  const host = hostnameOf(hostHeader);
  for (const site of siteHosts) {
    if (host === site || !host.endsWith("." + site)) continue;
    const label = host.slice(0, -(site.length + 1));
    if (
      label.includes(".") || RESERVED_SUBDOMAINS.has(label) ||
      !LABEL_RE.test(label)
    ) return null;
    return label;
  }
  return null;
}

/** Alias name -> the level key it stands for. */
export type LevelAliases = Readonly<Record<string, string>>;

/** An alias is spelled the way a subdomain label is: one lowercase DNS label. */
export function isAliasName(name: string): boolean {
  return LABEL_RE.test(name) && !RESERVED_SUBDOMAINS.has(name);
}

/**
 * How a key is spelled as a DNS label: lowercase, every run of characters a
 * hostname cannot hold (a space, an underscore, a dot...) one hyphen, none at
 * the ends. `Master Arena Mod` is `master-arena-mod`. "" when nothing is left.
 */
export function levelSlug(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * The stored key a label stands for: exact, then by case, then by slug (the
 * key as a label, levelSlug), then an alias whose level still exists, else
 * null. A level's own name, however it is spelled, beats an alias.
 */
export function matchLevelKey(
  label: string,
  keys: readonly string[],
  aliases: LevelAliases = {},
): string | null {
  if (keys.includes(label)) return label;
  const wanted = label.toLowerCase();
  const candidates = keys.filter((k) => k.toLowerCase() === wanted).sort();
  if (candidates.length) return candidates[0];
  const slugged = wanted
    ? keys.filter((k) => levelSlug(k) === wanted).sort()
    : [];
  if (slugged.length) return slugged[0];
  const aliased = Object.hasOwn(aliases, wanted) ? aliases[wanted] : undefined;
  return typeof aliased === "string" && keys.includes(aliased) ? aliased : null;
}

/**
 * What making `wanted` aliases of `level` would write to the index, or why it
 * cannot: the level must exist (found the way a subdomain finds it), each
 * alias must be a label, a label no level owns (the level would always win
 * it) and not one another level already answers to (taken back explicitly,
 * with --remove, never silently). An alias the level already has is skipped.
 */
export function planAliases(
  level: string,
  wanted: readonly string[],
  keys: readonly string[],
  aliases: LevelAliases,
): { key: string | null; set: Record<string, string>; errors: string[] } {
  const key = matchLevelKey(level, keys);
  const set: Record<string, string> = {};
  const errors: string[] = [];
  if (key === null) {
    return { key, set, errors: [`no level is called "${level}"`] };
  }
  for (const raw of wanted) {
    const name = raw.trim().toLowerCase();
    if (!isAliasName(name)) {
      errors.push(
        `"${raw}" is not an alias: letters, digits and inner hyphens, as in a subdomain`,
      );
    } else if (Object.hasOwn(ARCADE_SUBDOMAINS, name)) {
      errors.push(`"${name}" opens an arcade board (ARCADE_SUBDOMAINS)`);
    } else if (Object.hasOwn(EDITOR_SUBDOMAINS, name)) {
      errors.push(`"${name}" opens an editor tool (EDITOR_SUBDOMAINS)`);
    } else if (Object.hasOwn(PAGE_SUBDOMAINS, name)) {
      errors.push(`"${name}" opens a tool page (PAGE_SUBDOMAINS)`);
    } else if (
      keys.some((k) => k.toLowerCase() === name || levelSlug(k) === name)
    ) {
      errors.push(`"${name}" is already a level's own name`);
    } else if (Object.hasOwn(aliases, name) && aliases[name] !== key) {
      errors.push(`"${name}" already names "${aliases[name]}"`);
    } else if (aliases[name] !== key) {
      set[name] = key;
    }
  }
  return { key, set, errors };
}

/**
 * `path?name=value…`, then every parameter of the visitor's own query that the
 * label has not already decided: squad.codemonkey.games/?god=1 is the game with
 * god mode on, the way /games/2028-ai?level=gs&god=1 is. The label decides the
 * level, so a `level` (or `new`, or for a shelf game `game` and `play`) the
 * visitor typed as well is the one thing not carried.
 */
function withQuery(
  path: string,
  decided: ReadonlyArray<readonly [string, string]>,
  search: string,
): string {
  const params = new URLSearchParams();
  for (const [name, value] of decided) params.set(name, value);
  const names = new Set(decided.map(([name]) => name));
  for (const [k, v] of new URLSearchParams(search)) {
    if (!names.has(k)) params.append(k, v);
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/**
 * A tool page's address with the visitor's query on it. A page path may carry
 * a query of its own (live's ?level=foo&online=1): those are defaults, and a
 * name the visitor also gives takes the visitor's value.
 */
export function pageTarget(page: string, search: string): string {
  const at = page.indexOf("?");
  if (at === -1) return withQuery(page, [], search);
  const params = new URLSearchParams(page.slice(at + 1));
  const visitor = new URLSearchParams(search);
  for (const k of new Set(visitor.keys())) params.delete(k);
  for (const [k, v] of visitor) params.append(k, v);
  const query = params.toString();
  return query ? `${page.slice(0, at)}?${query}` : page.slice(0, at);
}

/**
 * The shelf slug a label names, or null. Slugs are lowercase by construction
 * (see the header) and a hostname label is lowercased before it gets here, so
 * the match is exact.
 */
export function matchShelfSlug(
  label: string,
  slugs: readonly string[],
): string | null {
  return slugs.includes(label) ? label : null;
}

/**
 * Where a subdomain's root goes. `keys` null means the database was
 * unreachable. `search` is the visitor's own query, carried along (withQuery).
 * `shelf` is the Dezaemon library's slugs: asked after every level and alias,
 * before NEW GAME, and not at all when the levels could not be read. An
 * arcade label (ARCADE_SUBDOMAINS), then an editor tool's (EDITOR_SUBDOMAINS)
 * or a tool page's (PAGE_SUBDOMAINS), is asked before all of them, and needs
 * no listing at all.
 */
export function subdomainTarget(
  label: string,
  keys: readonly string[] | null,
  aliases: LevelAliases = {},
  search = "",
  shelf: readonly string[] = [],
): string {
  if (Object.hasOwn(ARCADE_SUBDOMAINS, label)) {
    return withQuery(
      ARCADE_PLAYER_URL,
      arcadeQuery(ARCADE_SUBDOMAINS[label]),
      search,
    );
  }
  if (Object.hasOwn(EDITOR_SUBDOMAINS, label)) {
    return withQuery(NEW_GAME_URL, EDITOR_SUBDOMAINS[label], search);
  }
  if (Object.hasOwn(PAGE_SUBDOMAINS, label)) {
    return pageTarget(PAGE_SUBDOMAINS[label], search);
  }
  if (keys === null) {
    const aliased = Object.hasOwn(aliases, label) ? aliases[label] : label;
    return withQuery(GAME_URL, [["level", aliased]], search);
  }
  const key = matchLevelKey(label, keys, aliases);
  if (key !== null) return withQuery(GAME_URL, [["level", key]], search);
  const slug = matchShelfSlug(label, shelf);
  if (slug !== null) {
    return withQuery(
      SHELF_PLAY_URL,
      [["game", SHELF_GAME_ID], ["play", slug]],
      search,
    );
  }
  return withQuery(NEW_GAME_URL, [["new", label]], search);
}

/**
 * The redirect a request earns, or null when it is not a subdomain root. The
 * browser's own host wins over the one a tunnel proxy rewrote (X-Forwarded-Host
 * carries it, as lib/local-guards.ts reads it), so a level link through the
 * dev tunnel still routes. GET and HEAD only: a 302's method rewriting must
 * never land on a form post.
 */
export function subdomainRedirect(
  req: Request,
  keys: readonly string[] | null,
  aliases: LevelAliases = {},
  siteHosts: readonly string[] = DEFAULT_SITE_HOSTS,
  shelf: readonly string[] = [],
): Response | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const url = new URL(req.url);
  if (url.pathname !== "/" && url.pathname !== "/index.html") return null;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ??
    url.host;
  const label = subdomainOf(host, siteHosts);
  if (label === null) return null;
  return new Response(null, {
    status: 302,
    headers: {
      location: subdomainTarget(label, keys, aliases, url.search, shelf),
      "cache-control": "no-store",
    },
  });
}

let keysCache: { at: number; keys: string[] } | null = null;

/**
 * Every level's key, from a shallow read of the database, cached for a
 * minute; null when the read fails and nothing is cached yet. `fetcher` and
 * `now` are injectable for tests.
 */
export async function cloudLevelKeys(
  db: string = LEVELS_DB,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<string[] | null> {
  if (keysCache && now() - keysCache.at < KEYS_CACHE_MS) return keysCache.keys;
  try {
    const res = await fetcher(`${db}/${LEVELS_PATH}.json?shallow=true`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error(`${LEVELS_PATH}.json ${res.status}`);
    const body = await res.json() as Record<string, unknown> | null;
    const keys = body && typeof body === "object" ? Object.keys(body) : [];
    keysCache = { at: now(), keys };
    return keys;
  } catch (err) {
    console.warn(
      "level subdomains: could not list levels:",
      (err as Error).message ?? err,
    );
    return keysCache ? keysCache.keys : null;
  }
}

let aliasesCache: { at: number; aliases: Record<string, string> } | null = null;

/**
 * The alias index, `shmupX/levelAliases/*`, read whole (a few short strings)
 * and cached for a minute like the key listing; {} when there is none, null
 * when the read fails and nothing is cached yet. A value that is not a string
 * or a name that is not an alias is dropped rather than trusted.
 */
export async function cloudLevelAliases(
  db: string = LEVELS_DB,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<Record<string, string> | null> {
  if (aliasesCache && now() - aliasesCache.at < KEYS_CACHE_MS) {
    return aliasesCache.aliases;
  }
  try {
    const res = await fetcher(`${db}/${ALIASES_PATH}.json`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error(`${ALIASES_PATH}.json ${res.status}`);
    const body = await res.json() as Record<string, unknown> | null;
    const aliases: Record<string, string> = {};
    if (body && typeof body === "object") {
      for (const [name, key] of Object.entries(body)) {
        if (isAliasName(name) && typeof key === "string" && key) {
          aliases[name] = key;
        }
      }
    }
    aliasesCache = { at: now(), aliases };
    return aliases;
  } catch (err) {
    console.warn(
      "level subdomains: could not read aliases:",
      (err as Error).message ?? err,
    );
    return aliasesCache ? aliasesCache.aliases : null;
  }
}

let shelfCache: { at: number; slugs: string[] } | null = null;

/**
 * Every Dezaemon shelf game's slug, from a shallow read of the library's index
 * (a few hundred short keys; the saves themselves are never touched), cached
 * for a minute like the level listing; null when the read fails and nothing is
 * cached yet. `fetcher` and `now` are injectable for tests.
 */
export async function cloudShelfSlugs(
  db: string = LEVELS_DB,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<string[] | null> {
  if (shelfCache && now() - shelfCache.at < KEYS_CACHE_MS) {
    return shelfCache.slugs;
  }
  try {
    const res = await fetcher(`${db}/${SHELF_PATH}.json?shallow=true`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error(`${SHELF_PATH}.json ${res.status}`);
    const body = await res.json() as Record<string, unknown> | null;
    const slugs = body && typeof body === "object" ? Object.keys(body) : [];
    shelfCache = { at: now(), slugs };
    return slugs;
  } catch (err) {
    console.warn(
      "level subdomains: could not list shelf games:",
      (err as Error).message ?? err,
    );
    return shelfCache ? shelfCache.slugs : null;
  }
}

/** Forget the cached listings (tests). */
export function resetLevelKeysCache(): void {
  keysCache = null;
  aliasesCache = null;
  shelfCache = null;
}
