// Playlists: codemonkey.games/<name>.m3u, and the /playlists/ page that opens
// and edits them (svelte-src/playlists).
//
// A playlist lives in one of two places, and the site answers for both at the
// same address:
//
//   static/<name>.m3u                the copy git carries (dj-fox.m3u started
//                                    empty), served by staticFiles()
//   shmupX/playlists/<name> (RTDB)   the copy an admin saved from the page,
//                                    served here ahead of staticFiles(), so a
//                                    save shows at /<name>.m3u at once
//
// Anyone can open a playlist on the page, change it, play it in the music
// player, keep it on their device, download it or share it as a link. Saving
// to the site itself (the RTDB copy) asks for the admin key: the
// PLAYLISTS_ADMIN_KEY environment variable on the deployment. While that is
// unset, the page has no admin save and every playlist edit stays on the
// device that made it.
//
// The database is world-writable under shmupX/ (database.rules.json's
// $other), as it is for the short links, so the key guards the page and this
// API, not the node itself.
//
// Web APIs only (no Deno.* beyond reading the key), so the page's Svelte
// bundle imports the parsing half as is.

import { RTDB_ROOT } from "./rtdb-root.ts";

/** shmupX/playlists in the shared database. */
export const PLAYLISTS_PATH = `${RTDB_ROOT}/playlists`;

/** The playlists git carries in static/, each at /<name>.m3u. */
export const GIT_PLAYLISTS: readonly { name: string; title: string }[] = [
  { name: "dj-fox", title: "DJ Fox" },
];

/** Lowercase letters, digits and inner hyphens, 1 to 40 long. */
export const PLAYLIST_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const MAX_TRACKS = 500;
const MAX_URL = 2000;
const MAX_TITLE = 200;

export interface Track {
  url: string;
  title: string;
  /** Length in seconds, -1 when unknown (#EXTINF's convention). */
  seconds?: number;
}

export interface Playlist {
  title: string;
  tracks: Track[];
}

/** A friendly file name from anything typed: "DJ Fox!" -> "dj-fox". */
export function slugify(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
    .replace(/-+$/, "");
}

/** The title a track gets from its address when it has none. */
export function titleFromUrl(url: string): string {
  try {
    const last = new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";
    const name = decodeURIComponent(last).replace(/\.[a-z0-9]{2,4}$/i, "")
      .replace(/[_-]+/g, " ").trim();
    return name || url;
  } catch {
    return url;
  }
}

function oneLine(text: string, max: number): string {
  return String(text ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ")
    .trim().slice(0, max);
}

/** An http(s) address, cleaned, or null. */
export function cleanUrl(text: string): string | null {
  const raw = String(text ?? "").trim();
  if (!raw || raw.length > MAX_URL) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.href;
  } catch {
    return null;
  }
}

/**
 * A playlist checked and trimmed to what the site keeps: a title, and up to
 * MAX_TRACKS tracks with an http(s) address each. Tracks that can't be one
 * are dropped. Null when the input isn't a playlist at all.
 */
export function cleanPlaylist(input: unknown): Playlist | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as { title?: unknown; tracks?: unknown };
  if (!Array.isArray(raw.tracks)) return null;
  const tracks: Track[] = [];
  for (const t of raw.tracks.slice(0, MAX_TRACKS)) {
    if (!t || typeof t !== "object") continue;
    const tr = t as { url?: unknown; title?: unknown; seconds?: unknown };
    const url = cleanUrl(String(tr.url ?? ""));
    if (!url) continue;
    const title = oneLine(String(tr.title ?? ""), MAX_TITLE) ||
      titleFromUrl(url);
    const track: Track = { url, title };
    if (typeof tr.seconds === "number" && tr.seconds > 0) {
      track.seconds = Math.round(tr.seconds);
    }
    tracks.push(track);
  }
  return { title: oneLine(String(raw.title ?? ""), MAX_TITLE), tracks };
}

/** Extended M3U text: #EXTM3U, #PLAYLIST, then #EXTINF + address per track. */
export function toM3u(list: Playlist): string {
  const lines = ["#EXTM3U"];
  if (list.title) lines.push(`#PLAYLIST:${oneLine(list.title, MAX_TITLE)}`);
  for (const t of list.tracks) {
    const secs = typeof t.seconds === "number" && t.seconds > 0
      ? Math.round(t.seconds)
      : -1;
    lines.push(`#EXTINF:${secs},${oneLine(t.title, MAX_TITLE)}`);
    lines.push(t.url);
  }
  return lines.join("\n") + "\n";
}

/**
 * Reads M3U or M3U8 text, extended or plain: every line that isn't a comment
 * is a track, #EXTINF names the one after it, #PLAYLIST names the list. A
 * relative address is resolved against `base` when one is given, and dropped
 * otherwise. An empty file is an empty playlist.
 */
export function parseM3u(text: string, base?: string): Playlist {
  let title = "";
  const tracks: Track[] = [];
  let pending: { title: string; seconds?: number } | null = null;
  for (const raw of String(text ?? "").replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      const inf = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)[^,]*,(.*)$/i.exec(line);
      if (inf) {
        const secs = Number(inf[1]);
        pending = { title: inf[2].trim() };
        if (secs > 0) pending.seconds = Math.round(secs);
        continue;
      }
      const pl = /^#PLAYLIST:(.*)$/i.exec(line);
      if (pl) title = pl[1].trim();
      continue;
    }
    let url: string | null = null;
    try {
      url = cleanUrl(base ? new URL(line, base).href : line);
    } catch {
      url = null;
    }
    if (url) {
      const track: Track = { url, title: pending?.title || titleFromUrl(url) };
      if (pending?.seconds) track.seconds = pending.seconds;
      if (tracks.length < MAX_TRACKS) tracks.push(track);
    }
    pending = null;
  }
  return cleanPlaylist({ title, tracks }) ?? { title, tracks: [] };
}

// --- The server half: /<name>.m3u and /api/playlists ---

type Fetch = typeof fetch;

interface StoredPlaylist extends Playlist {
  updated?: number;
}

function dbBase(): string {
  return (globalThis.Deno?.env.get("CHARACTERS_DB") ??
    "https://evil-invaders-default-rtdb.firebaseio.com").replace(/\/+$/, "");
}

function adminKey(): string {
  return globalThis.Deno?.env.get("PLAYLISTS_ADMIN_KEY")?.trim() ?? "";
}

const CACHE_MS = 10_000;
let cache: { at: number; all: Record<string, StoredPlaylist> } | null = null;

/** Every playlist saved to the database, by name. Cached for ten seconds. */
export async function savedPlaylists(
  f: Fetch = fetch,
  db = dbBase(),
  now = Date.now(),
): Promise<Record<string, StoredPlaylist>> {
  if (cache && now - cache.at < CACHE_MS) return cache.all;
  const res = await f(`${db}/${PLAYLISTS_PATH}.json`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`database answered ${res.status}`);
  }
  const body = await res.json() as Record<string, unknown> | null;
  const all: Record<string, StoredPlaylist> = {};
  for (const [name, value] of Object.entries(body ?? {})) {
    if (!PLAYLIST_NAME_RE.test(name)) continue;
    const list = cleanPlaylist(value);
    if (!list) continue;
    const updated = (value as { updated?: unknown }).updated;
    all[name] = {
      ...list,
      updated: typeof updated === "number" ? updated : undefined,
    };
  }
  cache = { at: now, all };
  return all;
}

/** Forget the cached copy (after a save, and in tests). */
export function clearPlaylistCache(): void {
  cache = null;
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
}

/** Does `given` match the deployment's admin key? False while none is set. */
export async function isAdminKey(given: string, key = adminKey()) {
  if (!key || !given) return false;
  const [a, b] = await Promise.all([sha256(given.trim()), sha256(key)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** Same rule as lib/local-guards.ts' crossSiteGuard, without its import. */
function crossSite(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host")?.split(",")[0].trim() ??
    req.headers.get("host") ?? new URL(req.url).host;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

export interface PlaylistDeps {
  fetch?: Fetch;
  db?: string;
  key?: string;
  now?: () => number;
}

/**
 * The response for a playlist request, or null for anything else:
 *
 *   GET  /<Name>.m3u               301 to the lowercase name
 *   GET  /<name>.m3u               the saved copy, when there is one (else
 *                                  null: staticFiles() serves git's)
 *   GET  /api/playlists            { playlists: [...], adminReady, admin }
 *   PUT  /api/playlists/<name>     save (admin key in x-playlist-key)
 *   DELETE /api/playlists/<name>   drop the saved copy (admin key)
 */
export async function playlistResponse(
  req: Request,
  deps: PlaylistDeps = {},
): Promise<Response | null> {
  const url = new URL(req.url);
  const path = url.pathname;
  const f = deps.fetch ?? fetch;
  const db = deps.db ?? dbBase();
  const key = deps.key ?? adminKey();
  const now = deps.now ?? Date.now;

  const m3u = /^\/([^/]+)\.m3u$/i.exec(path);
  if (m3u && (req.method === "GET" || req.method === "HEAD")) {
    let name: string;
    try {
      name = decodeURIComponent(m3u[1]);
    } catch {
      return null;
    }
    const lower = name.toLowerCase();
    if (!PLAYLIST_NAME_RE.test(lower)) return null;
    if (name !== lower || !path.endsWith(".m3u")) {
      return new Response(null, {
        status: 301,
        headers: { location: `/${lower}.m3u${url.search}` },
      });
    }
    let saved: StoredPlaylist | undefined;
    try {
      saved = (await savedPlaylists(f, db, now()))[lower];
    } catch (err) {
      console.warn(`[playlists] read: ${(err as Error).message}`);
      return null;
    }
    if (!saved) return null;
    return new Response(req.method === "HEAD" ? null : toM3u(saved), {
      headers: {
        "content-type": "audio/x-mpegurl; charset=utf-8",
        "cache-control": "no-cache",
        "access-control-allow-origin": "*",
      },
    });
  }

  if (path === "/api/playlists" || path === "/api/playlists/") {
    if (req.method !== "GET") {
      return json({ ok: false, error: "GET only" }, 405);
    }
    let saved: Record<string, StoredPlaylist> = {};
    let dbOk = true;
    try {
      saved = await savedPlaylists(f, db, now());
    } catch (err) {
      dbOk = false;
      console.warn(`[playlists] list: ${(err as Error).message}`);
    }
    const names = new Set([
      ...GIT_PLAYLISTS.map((p) => p.name),
      ...Object.keys(saved),
    ]);
    const playlists = [...names].sort().map((name) => {
      const s = saved[name];
      const git = GIT_PLAYLISTS.find((p) => p.name === name);
      return {
        name,
        title: s?.title || git?.title || name,
        count: s ? s.tracks.length : null,
        updated: s?.updated ?? null,
        saved: !!s,
        file: `/${name}.m3u`,
      };
    });
    return json({
      ok: true,
      playlists,
      database: dbOk,
      adminReady: !!key,
      admin: await isAdminKey(req.headers.get("x-playlist-key") ?? "", key),
    });
  }

  const one = /^\/api\/playlists\/([^/]+)$/.exec(path);
  if (!one) return null;
  if (req.method !== "PUT" && req.method !== "DELETE") {
    return json({ ok: false, error: "PUT or DELETE only" }, 405);
  }
  if (crossSite(req)) {
    return json({ ok: false, error: "cross-site request" }, 403);
  }
  if (!key) {
    return json({
      ok: false,
      error: "saving to the site isn't set up yet (no admin key)",
    }, 503);
  }
  if (!await isAdminKey(req.headers.get("x-playlist-key") ?? "", key)) {
    return json({ ok: false, error: "that admin key isn't right" }, 401);
  }
  let name = "";
  try {
    name = decodeURIComponent(one[1]).toLowerCase();
  } catch { /* falls to the check below */ }
  if (!PLAYLIST_NAME_RE.test(name)) {
    return json({
      ok: false,
      error: "a name is lowercase letters, digits and hyphens",
    }, 400);
  }
  const target = `${db}/${PLAYLISTS_PATH}/${name}.json`;
  if (req.method === "DELETE") {
    const res = await f(target, {
      method: "DELETE",
      signal: AbortSignal.timeout(8000),
    });
    await res.body?.cancel();
    clearPlaylistCache();
    if (!res.ok) {
      return json({ ok: false, error: "couldn't reach the database" }, 502);
    }
    return json({ ok: true, name });
  }
  let list: Playlist | null = null;
  try {
    list = cleanPlaylist(await req.json());
  } catch { /* falls to the check below */ }
  if (!list) {
    return json({ ok: false, error: "send JSON: { title, tracks }" }, 400);
  }
  const stored: StoredPlaylist = { ...list, updated: now() };
  const res = await f(target, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(stored),
    signal: AbortSignal.timeout(8000),
  });
  await res.body?.cancel();
  clearPlaylistCache();
  if (!res.ok) {
    return json({ ok: false, error: "couldn't reach the database" }, 502);
  }
  return json({
    ok: true,
    name,
    file: `/${name}.m3u`,
    count: list.tracks.length,
  });
}
