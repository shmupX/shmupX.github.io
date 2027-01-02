// Short links: codemonkey.games/<name> -> anywhere. Made at /links/ (a
// paste-and-go page for sharing test links, cheats and all, with trusted
// testers) and kept in the shared Realtime Database under shmupX/links.
//
// Each link keeps three things: its friendly name (the path), where it goes,
// and how many times it was opened. The database is world-readable, so a link
// is never stored under its name or with its destination in the clear: its key
// is a hash of the name, and its destination is AES-GCM sealed with a key that
// is also derived from the name. Reading the whole node tells nobody what the
// links are or where they go; knowing a name tells you where it goes, which is
// what opening the link does anyway. There is no list of links anywhere on the
// site: the /links/ page remembers the ones made on that device.
//
// A link can also be a PICTURE (made at /pic/, the share target behind
// link.codemonkey.games/pic/): its destination is IMAGE_PREFIX and the
// picture's type, and the picture itself is kept beside it under
// shmupX/linkImages/<same key>, sealed with the same key. Opening such a link
// shows the picture at the short address itself instead of redirecting.
//
// A short link only answers when nothing else does: main.ts asks for one only
// after the rest of the app has answered 404, so a link can never shadow a
// page, a route or an alias, and the create endpoint refuses a name that the
// site already answers for.

import { LEVELS_DB } from "./level-subdomain.ts";
import { RTDB_ROOT } from "./rtdb-root.ts";

/** shmupX/links in the shared database. */
export const LINKS_PATH = `${RTDB_ROOT}/links`;

/** shmupX/linkImages: the pictures of picture links, by the same key. */
export const IMAGES_PATH = `${RTDB_ROOT}/linkImages`;

/** A picture link's destination: this, then the picture's MIME type. */
export const IMAGE_PREFIX = "cmg-image:";

/** The picture types a link may hold (no SVG: it can carry script). */
export const IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
]);

/** The biggest picture a link may hold, in bytes. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** Lowercase letters, digits and inner hyphens, 1 to 40 long. */
export const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/**
 * Names a link may never take: the site's own top-level folders. Most of
 * them answer 404 at the bare path (/games, /api) while the paths under them
 * are pages, so the create endpoint's "does the site answer this?" check
 * would let a link take the name. tests/short_links_test.ts fails when a
 * directory under static/ or routes/ is missing here.
 */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([
  // routes/
  "api",
  "characters",
  "games",
  // static/
  "alien-story",
  "android",
  "app-icons",
  "backups",
  "baylee",
  "c2",
  "champion",
  // claim, contest and redeem: the shelved 2026 contest's pages
  // (archive/contest-2026/), held so no link takes them before the rerun.
  "claim",
  "commercial",
  "contest",
  "daltonius",
  "daniel",
  "desktop",
  "drops",
  "deza-load",
  "digi-story",
  "editor",
  "engine",
  "every-maker",
  "extension",
  "fonts",
  "gamemakers",
  "genius",
  "guide",
  "gif",
  "icons",
  "license",
  "links",
  "magazine",
  "mona-lisa",
  "mortal-monday",
  "music-player",
  "mv",
  "n64dd",
  "netplay",
  "nintendoswitch",
  "nearby",
  "nora",
  "palettes",
  "phaser-plugins",
  "pixel-composer",
  "pixel-editor",
  "plugins",
  "playlists",
  "quickjs",
  "pic",
  "redeem",
  "share",
  "shout",
  "snes",
  "staffroll",
  "start",
  "suminpoint",
  "style-guide",
  "switch",
  "thrembo",
  "tilemap-editor",
  "ui",
  "virtual-pad",
  "visualizer",
  "wifi",
  "wiki",
  // a page under another name (lib/static-indexes.ts PATH_ALIASES)
  "100",
  "2026-contest",
  "2026-tournament",
  "buck",
  "challenge",
  "tournament",
  "ad",
  "apk",
  // served from elsewhere or by the build
  "spritex",
  "eshop",
  "_fresh",
  "assets",
  "static",
]);

/** The longest destination a link may hold. */
export const MAX_URL = 2048;

/** Letters for a random name: no 0/o, 1/l/i, so it reads aloud cleanly. */
const RANDOM_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const RANDOM_LENGTH = 5;

/** Preview fetchers that open links to draw a card, not people. */
const BOT_UA =
  /bot|crawler|spider|preview|facebookexternalhit|slurp|embedly|whatsapp|telegram|discord|skype|vkshare|quora link|pinterest|bitlybot|google-?(read|inspection)|headless/i;

const enc = new TextEncoder();
const dec = new TextDecoder();

/** A name as the path gave it, normalised, or null when it can't be one. */
export function normalizeName(raw: string): string | null {
  const name = raw.trim().toLowerCase();
  return NAME_RE.test(name) ? name : null;
}

/** The pathname /<name> as a name, or null. */
export function nameFromPath(pathname: string): string | null {
  const m = /^\/([^/]+)\/?$/.exec(pathname);
  if (!m) return null;
  let seg: string;
  try {
    seg = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  return normalizeName(seg);
}

/** A destination the link may hold: an absolute http(s) URL, or null. */
export function normalizeDestination(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > MAX_URL) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
  return url.href;
}

export function randomName(
  random: (n: number) => Uint8Array = (n) =>
    crypto.getRandomValues(new Uint8Array(n)),
): string {
  const bytes = random(RANDOM_LENGTH);
  let out = "";
  for (const b of bytes) out += RANDOM_ALPHABET[b % RANDOM_ALPHABET.length];
  return out;
}

export function isBot(userAgent: string | null): boolean {
  return !userAgent || BOT_UA.test(userAgent);
}

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function unb64url(text: string): Uint8Array {
  const s = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** The database key a name is kept under. */
export async function linkKey(name: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    enc.encode(`codemonkey.games link id v1:${name}`),
  );
  return hex(digest).slice(0, 40);
}

async function sealKey(name: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest(
    "SHA-256",
    enc.encode(`codemonkey.games link key v1:${name}`),
  );
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

async function sealBytes(
  name: string,
  data: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await sealKey(name),
    data,
  );
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv);
  out.set(new Uint8Array(ct), 12);
  return b64url(out);
}

async function openBytes(
  name: string,
  sealed: string,
): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const bytes = unb64url(sealed);
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12) },
      await sealKey(name),
      bytes.slice(12),
    );
    return new Uint8Array(pt);
  } catch {
    return null;
  }
}

export function sealDestination(name: string, url: string): Promise<string> {
  return sealBytes(name, enc.encode(url));
}

export async function openDestination(
  name: string,
  sealed: string,
): Promise<string | null> {
  const bytes = await openBytes(name, sealed);
  return bytes ? dec.decode(bytes) : null;
}

/** The picture type a picture link's destination names, or null. */
export function imageTypeOf(url: string): string | null {
  if (!url.startsWith(IMAGE_PREFIX)) return null;
  const type = url.slice(IMAGE_PREFIX.length);
  return IMAGE_TYPES.has(type) ? type : null;
}

/** What the database keeps for one link. */
export interface StoredLink {
  /** The destination, sealed (sealDestination). */
  d: string;
  /** Times opened. */
  views?: number;
  /** When it was made, ms since the epoch. */
  created?: number;
}

/** One link, opened. */
export interface Link {
  name: string;
  url: string;
  views: number;
  created: number | null;
}

/** How the module reaches the database; tests swap it. */
export type Fetch = typeof fetch;

function entryUrl(key: string, db = LEVELS_DB): string {
  return `${db}/${LINKS_PATH}/${key}.json`;
}

function imageUrl(key: string, db = LEVELS_DB): string {
  return `${db}/${IMAGES_PATH}/${key}.json`;
}

/** The link called `name`, null when there is none. Throws when the database can't be read. */
export async function getLink(
  name: string,
  f: Fetch = fetch,
  db = LEVELS_DB,
): Promise<Link | null> {
  const res = await f(entryUrl(await linkKey(name), db), {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`database answered ${res.status}`);
  const stored = await res.json() as StoredLink | null;
  if (!stored || typeof stored.d !== "string") return null;
  const url = await openDestination(name, stored.d);
  if (!url) return null;
  return {
    name,
    url,
    views: typeof stored.views === "number" ? stored.views : 0,
    created: typeof stored.created === "number" ? stored.created : null,
  };
}

/** Add one to a link's views. Best effort: a failure is logged, never thrown. */
export async function countView(
  name: string,
  f: Fetch = fetch,
  db = LEVELS_DB,
): Promise<void> {
  try {
    const res = await f(entryUrl(await linkKey(name), db), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ views: { ".sv": { increment: 1 } } }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.warn(`[links] count ${name}: ${res.status}`);
    await res.body?.cancel();
  } catch (err) {
    console.warn(`[links] count ${name}: ${(err as Error).message}`);
  }
}

/**
 * Keep a new link. Resolves "taken" when a link of that name already exists
 * (the write is create-only, so two people racing for a name can't overwrite
 * each other). Throws when the database can't be written.
 */
export async function createLink(
  name: string,
  url: string,
  f: Fetch = fetch,
  db = LEVELS_DB,
  now = Date.now(),
): Promise<"created" | "taken"> {
  const stored: StoredLink = {
    d: await sealDestination(name, url),
    views: 0,
    created: now,
  };
  const res = await f(entryUrl(await linkKey(name), db), {
    method: "PUT",
    headers: { "content-type": "application/json", "if-match": "null_etag" },
    body: JSON.stringify(stored),
    signal: AbortSignal.timeout(8000),
  });
  await res.body?.cancel();
  if (res.status === 412) return "taken";
  if (!res.ok) throw new Error(`database answered ${res.status}`);
  return "created";
}

/**
 * Keep a new picture link: the link first (create-only, so the name is
 * claimed), then its picture. If the picture can't be written the link is
 * taken back, so a name never points at a missing picture. Resolves "taken"
 * like createLink.
 */
export async function createImageLink(
  name: string,
  bytes: Uint8Array<ArrayBuffer>,
  type: string,
  f: Fetch = fetch,
  db = LEVELS_DB,
  now = Date.now(),
): Promise<"created" | "taken"> {
  if (!IMAGE_TYPES.has(type)) throw new Error(`not a picture type: ${type}`);
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error("picture too big");
  const made = await createLink(name, IMAGE_PREFIX + type, f, db, now);
  if (made === "taken") return made;
  const key = await linkKey(name);
  try {
    const res = await f(imageUrl(key, db), {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ d: await sealBytes(name, bytes) }),
      signal: AbortSignal.timeout(30000),
    });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`database answered ${res.status}`);
  } catch (err) {
    const undo = await f(entryUrl(key, db), {
      method: "DELETE",
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    await undo?.body?.cancel();
    throw err;
  }
  return "created";
}

/** A picture link's picture, or null when it has none. Throws when the database can't be read. */
export async function getImage(
  name: string,
  f: Fetch = fetch,
  db = LEVELS_DB,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const res = await f(imageUrl(await linkKey(name), db), {
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`database answered ${res.status}`);
  const stored = await res.json() as { d?: unknown } | null;
  if (!stored || typeof stored.d !== "string") return null;
  return await openBytes(name, stored.d);
}

/**
 * The redirect for a GET or HEAD of /<name> that the rest of the app had no
 * answer for, or null when there is no such link (the caller keeps its 404).
 */
/** True when `to` is the very address `req` asked for (host and path). */
export function pointsAtItself(req: Request, to: string): boolean {
  let dest: URL;
  try {
    dest = new URL(to);
  } catch {
    return false;
  }
  const url = new URL(req.url);
  const host =
    (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ??
      url.host).split(",")[0].trim().toLowerCase();
  const strip = (p: string) => p.replace(/\/+$/, "") || "/";
  return dest.host.toLowerCase() === host &&
    strip(dest.pathname) === strip(url.pathname);
}

export async function shortLinkResponse(
  req: Request,
  f: Fetch = fetch,
  db = LEVELS_DB,
): Promise<Response | null> {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const name = nameFromPath(new URL(req.url).pathname);
  if (!name) return null;
  let link: Link | null;
  try {
    link = await getLink(name, f, db);
  } catch (err) {
    console.warn(`[links] ${name}: ${(err as Error).message}`);
    return null;
  }
  if (!link) return null;
  const type = imageTypeOf(link.url);
  if (type) return await imageResponse(req, name, type, f, db);
  // A link to its own address would send the browser round in circles
  // (mv.codemonkey.games/c2-v2 kept as a link to itself): let the rest of
  // the site answer instead.
  if (pointsAtItself(req, link.url)) return null;
  if (req.method === "GET" && !isBot(req.headers.get("user-agent"))) {
    await countView(name, f, db);
  }
  return new Response(null, {
    status: 302,
    headers: {
      location: link.url,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
}

/** A picture link opened: the picture itself, at the short address. */
async function imageResponse(
  req: Request,
  name: string,
  type: string,
  f: Fetch,
  db: string,
): Promise<Response | null> {
  let bytes: Uint8Array<ArrayBuffer> | null;
  try {
    bytes = await getImage(name, f, db);
  } catch (err) {
    console.warn(`[links] picture ${name}: ${(err as Error).message}`);
    return null;
  }
  if (!bytes) return null;
  if (req.method === "GET" && !isBot(req.headers.get("user-agent"))) {
    await countView(name, f, db);
  }
  const ext = type.slice("image/".length).replace("jpeg", "jpg");
  return new Response(req.method === "HEAD" ? null : bytes, {
    status: 200,
    headers: {
      "content-type": type,
      "content-length": String(bytes.byteLength),
      "content-disposition": `inline; filename="${name}.${ext}"`,
      "cache-control": "private, no-cache",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
    },
  });
}

/**
 * Does the site already answer /<name> with something other than a 404? A
 * short link only answers where the site has nothing (main.ts), so a name
 * the site uses would never open the link.
 */
export async function siteUses(req: Request, name: string): Promise<boolean> {
  const res = await fetch(new URL(`/${name}`, req.url), {
    method: "HEAD",
    redirect: "manual",
    headers: { "user-agent": "codemonkey-links-check (bot)" },
    signal: AbortSignal.timeout(8000),
  });
  await res.body?.cancel();
  return res.status !== 404;
}
