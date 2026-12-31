// Per-game palette pages: /palettes-<game> and /palettes-<game>.json.
//
// 2028 (and its aliases) reads the curated set in lib/palettes.ts. Any other
// slug is generated on request from that game's files — hex constants in its
// bundle or level JSON, plus the most-used colours in its sprite atlases —
// and cached in memory so a new game does not need a commit.

import { type Bytes, decodePng } from "@shmupx/shmup-harbor/png";
import { dirname, fromFileUrl, join } from "@std/path";
import { palette2028 } from "./palettes.ts";
import { PROJECT_LINKS, SITE } from "./project-links.ts";
import { LEVELS_DB, LEVELS_PATH, subdomainOf } from "./level-subdomain.ts";
import { NAME_RE } from "./short-links.ts";

export interface GamePaletteColor {
  name: string;
  hex: string;
  usage: string;
}

export interface GamePalette {
  game: string;
  title: string;
  play: string;
  source: "curated" | "generated";
  colors: GamePaletteColor[];
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "cache-control": "public, max-age=300",
};

const PAGE_RE =
  /^\/palettes-([a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?)(\.json)?\/?$/;

const CURATED_2028 = new Set(["2028", "2028-ai", "foo", "psyops"]);

const CACHE_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; palette: GamePalette }>();

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_COLORS = 24;
const TEXT_EXT = new Set([".json", ".js", ".css", ".html", ".txt", ".svg"]);

interface Route {
  slug: string;
  json: boolean;
}

export function parseGamePalettePath(pathname: string): Route | null {
  const m = PAGE_RE.exec(pathname);
  if (!m) return null;
  return { slug: m[1], json: Boolean(m[2]) };
}

export function canonicalGameSlug(slug: string): string {
  const key = slug.toLowerCase();
  if (CURATED_2028.has(key)) return "2028";
  return key;
}

export function playPathFor(slug: string): string {
  const key = slug.toLowerCase();
  if (CURATED_2028.has(key) || key === "2028") {
    return "/games/2028-ai?level=foo";
  }
  const link = PROJECT_LINKS.find((l) => l.name === key);
  if (link && !link.to.startsWith("/palettes")) return link.to;
  return `/games/2028-ai?level=${encodeURIComponent(key)}`;
}

function playUrl(slug: string): string {
  return new URL(playPathFor(slug), SITE).href;
}

function titleFor(slug: string): string {
  if (slug === "2028") return "2028.Ai";
  const link = PROJECT_LINKS.find((l) => l.name === slug);
  if (link) return link.title.split(",")[0];
  return slug;
}

function curated2028(): GamePalette {
  return {
    game: "2028",
    title: "2028.Ai",
    play: playUrl("2028"),
    source: "curated",
    colors: palette2028.map((c) => ({
      name: c.name,
      hex: c.hex,
      usage: c.usage,
    })),
  };
}

function hexByte(n: number): string {
  return n.toString(16).padStart(2, "0");
}

function hexOf(r: number, g: number, b: number): string {
  return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
}

function expandHex(raw: string): string | null {
  const h = raw.toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(h)) return h;
  if (/^#[0-9a-f]{3}$/.test(h)) {
    return `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
  }
  return null;
}

function collectHex(text: string, counts: Map<string, number>): void {
  const re = /#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const hex = expandHex(`#${m[1]}`);
    if (!hex) continue;
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
}

function collectDataUrls(text: string, pngs: Uint8Array[]): void {
  const re = /data:image\/png;base64,([A-Za-z0-9+/=]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (pngs.length >= 6) return;
    try {
      const bin = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
      if (bin.byteLength > 0 && bin.byteLength <= MAX_FILE_BYTES) {
        pngs.push(bin);
      }
    } catch {
      // Skip a truncated data URL.
    }
  }
}

async function countRaster(
  bytes: Uint8Array,
  buckets: Map<number, Map<string, number>>,
): Promise<void> {
  let raster;
  try {
    raster = await decodePng(bytes as Bytes);
  } catch {
    return;
  }
  const pixels = raster.width * raster.height;
  const step = pixels > 250_000 ? 3 : pixels > 80_000 ? 2 : 1;
  const data = raster.data;
  for (let i = 0; i < pixels; i += step) {
    const o = i * 4;
    if (data[o + 3] < 128) continue;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const hex = hexOf(r, g, b);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = new Map();
      buckets.set(key, bucket);
    }
    bucket.set(hex, (bucket.get(hex) ?? 0) + 1);
  }
}

function topSpriteColors(
  buckets: Map<number, Map<string, number>>,
  limit: number,
): GamePaletteColor[] {
  const ranked = [...buckets.values()].map((exact) => {
    let best = "#000000", n = 0, total = 0;
    for (const [hex, count] of exact) {
      total += count;
      if (count > n) {
        best = hex;
        n = count;
      }
    }
    return { hex: best, total };
  }).sort((a, b) => b.total - a.total);
  return ranked.slice(0, limit).map((c, i) => ({
    name: `Sprite ${i + 1}`,
    hex: c.hex,
    usage: "Most-used colour in the game's sprites",
  }));
}

async function findStaticRoot(): Promise<string | null> {
  const starts: string[] = [];
  try {
    starts.push(dirname(fromFileUrl(import.meta.url)));
  } catch { /* not a file URL */ }
  starts.push(Deno.cwd());
  for (const start of starts) {
    let dir = start;
    for (let i = 0; i < 6; i++) {
      for (const base of ["static", "client"]) {
        const root = join(dir, base);
        try {
          if ((await Deno.stat(root)).isDirectory) return root;
        } catch { /* keep walking */ }
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

async function readIfFile(path: string): Promise<Uint8Array | null> {
  try {
    const stat = await Deno.stat(path);
    if (!stat.isFile || stat.size > MAX_FILE_BYTES) return null;
    return await Deno.readFile(path);
  } catch {
    return null;
  }
}

async function walkFiles(
  dir: string,
  out: string[],
  depth = 0,
): Promise<void> {
  if (depth > 4 || out.length >= 40) return;
  try {
    for await (const entry of Deno.readDir(dir)) {
      if (out.length >= 40) return;
      const path = join(dir, entry.name);
      if (entry.isDirectory) {
        if (entry.name === "sounds" || entry.name === "emulatorjs") continue;
        await walkFiles(path, out, depth + 1);
      } else if (entry.isFile) {
        out.push(path);
      }
    }
  } catch {
    // Missing folder.
  }
}

async function localGameFiles(slug: string): Promise<string[]> {
  const root = await findStaticRoot();
  if (!root) return [];
  const files: string[] = [];
  await walkFiles(join(root, "games", slug), files);
  if (slug === "foo" || slug === "2028") {
    const foo = join(root, "games", "2028-ai", "foo.json");
    if (!files.includes(foo)) files.push(foo);
  }
  return files;
}

async function cloudLevelJson(slug: string): Promise<string | null> {
  try {
    const url = `${LEVELS_DB}/${LEVELS_PATH}/${encodeURIComponent(slug)}.json`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text === "null") return null;
    return text;
  } catch {
    return null;
  }
}

function mergeColors(
  hexCounts: Map<string, number>,
  sprites: GamePaletteColor[],
): GamePaletteColor[] {
  const colors: GamePaletteColor[] = [];
  const seen = new Set<string>();
  const named = [...hexCounts.entries()].sort((a, b) => b[1] - a[1]);
  for (const [hex, count] of named) {
    if (colors.length >= MAX_COLORS) break;
    seen.add(hex);
    colors.push({
      name: hex,
      hex,
      usage: count === 1
        ? "Hex constant in the game data"
        : `Hex constant in the game data (${count} times)`,
    });
  }
  for (const sprite of sprites) {
    if (colors.length >= MAX_COLORS) break;
    if (seen.has(sprite.hex)) continue;
    seen.add(sprite.hex);
    colors.push(sprite);
  }
  return colors;
}

export async function generateGamePalette(
  slug: string,
  refresh = false,
): Promise<GamePalette | null> {
  const key = canonicalGameSlug(slug);
  if (!NAME_RE.test(key) && key !== "2028") return null;
  if (key === "2028") return curated2028();

  const cached = cache.get(key);
  if (!refresh && cached && Date.now() - cached.at < CACHE_MS) {
    return cached.palette;
  }

  const hexCounts = new Map<string, number>();
  const pngs: Uint8Array[] = [];
  const files = await localGameFiles(key);
  for (const path of files) {
    const lower = path.toLowerCase();
    const bytes = await readIfFile(path);
    if (!bytes) continue;
    if (lower.endsWith(".png")) {
      if (pngs.length < 6) pngs.push(bytes);
      continue;
    }
    const ext = lower.slice(lower.lastIndexOf("."));
    if (!TEXT_EXT.has(ext)) continue;
    const text = new TextDecoder().decode(bytes);
    collectHex(text, hexCounts);
    collectDataUrls(text, pngs);
  }

  if (files.length === 0) {
    const cloud = await cloudLevelJson(key);
    if (!cloud) return null;
    collectHex(cloud, hexCounts);
    collectDataUrls(cloud, pngs);
  }

  const buckets = new Map<number, Map<string, number>>();
  for (const png of pngs) await countRaster(png, buckets);
  const colors = mergeColors(hexCounts, topSpriteColors(buckets, MAX_COLORS));
  if (colors.length === 0) return null;

  const palette: GamePalette = {
    game: key,
    title: titleFor(key),
    play: playUrl(key),
    source: "generated",
    colors,
  };
  cache.set(key, { at: Date.now(), palette });
  return palette;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]!));
}

export function gamePaletteHtml(palette: GamePalette): string {
  const swatches = palette.colors.map((c) => `
      <button type="button" class="swatch" style="--chip:${
    escapeHtml(c.hex)
  }" aria-label="Copy ${escapeHtml(c.hex)}">
        <span class="chip"></span>
        <span class="meta">
          <span class="name">${escapeHtml(c.name)}</span>
          <span class="use">${escapeHtml(c.usage)}</span>
          <span class="hex">${escapeHtml(c.hex)}</span>
        </span>
      </button>`).join("");
  const generate = palette.source === "generated"
    ? `<p class="hint">This palette was generated from the game's files. <a class="btn" href="?generate=1">Generate palette</a></p>`
    : `<p class="hint">These are the curated 2028.Ai colours from <a href="/palettes/"><code>/palettes</code></a>.</p>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <title>Palettes · ${escapeHtml(palette.title)}</title>
  <meta name="description" content="Colour swatches for ${
    escapeHtml(palette.title)
  }.">
  <link rel="stylesheet" href="/fonts/launcher.css">
  <link rel="stylesheet" href="/house-style.css">
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    html, body { margin: 0; background: var(--bg); }
    body { color: var(--ink); font: 15px/1.55 var(--font-mono); }
    a { color: var(--info); }
    .wrap { max-width: 1100px; margin: 0 auto; padding: 28px max(16px, env(safe-area-inset-right, 0px)) 72px max(16px, env(safe-area-inset-left, 0px)); display: grid; gap: 28px; }
    h1, h2 { font-family: var(--font-display); text-transform: uppercase; margin: 0; }
    h1 { font-weight: 900; font-size: clamp(24px, 6vw, 42px); letter-spacing: .12em; color: var(--accent); }
    p { margin: 0; max-width: 72ch; }
    .eyebrow { font-size: 12px; letter-spacing: .22em; text-transform: uppercase; color: var(--ink-dim); }
    .eyebrow a { color: inherit; }
    .hint { font-size: 13px; color: var(--ink-dim); }
    code { font-family: var(--font-mono); color: var(--select); }
    .head { display: grid; gap: 12px; border-bottom: 1px solid var(--line); padding-bottom: 22px; }
    .row { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; }
    .btn { display: inline-flex; align-items: center; min-height: 44px; padding: 8px 14px; font-family: var(--font-display); font-weight: 800; font-size: 12px; letter-spacing: .16em; text-transform: uppercase; background: var(--select); color: var(--select-ink); text-decoration: none; border: 0; cursor: pointer; }
    .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); gap: 10px; }
    .swatch { display: grid; grid-template-rows: minmax(88px, 22vw) auto; gap: 6px; width: 100%; min-height: 148px; padding: 0; border: 1px solid var(--line-hi); background: color-mix(in oklab, var(--surface-hi) 70%, transparent); color: inherit; text-align: left; cursor: pointer; }
    .chip { display: block; min-height: 88px; border-bottom: 1px solid var(--line); background: var(--chip, #111); box-shadow: inset 0 0 0 1px rgba(255,255,255,.18); }
    .meta { display: grid; gap: 2px; padding: 0 8px 8px; }
    .name { font-family: var(--font-display); font-weight: 700; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; }
    .use, .hex { font-size: 12px; }
    .use { color: var(--ink-dim); }
    .toast { position: fixed; left: 50%; bottom: max(18px, env(safe-area-inset-bottom, 0px)); transform: translateX(-50%) translateY(120%); background: var(--select); color: var(--select-ink); font: 13px var(--font-mono); padding: 10px 14px; z-index: 20; }
    .toast.show { transform: translateX(-50%) translateY(0); }
    @media (max-width: 420px) { .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  </style>
</head>
<body>
<div class="wrap">
  <header class="head">
    <div class="eyebrow"><a href="/palettes/">Palettes</a> · <a href="/launcher">codemonkey.games</a></div>
    <h1>${escapeHtml(palette.title)}</h1>
    <p>Tap a swatch to copy its hex. This game is playable at <a href="${
    escapeHtml(palette.play)
  }">${escapeHtml(palette.play)}</a>.</p>
    <div class="row">
      <a class="btn" href="${escapeHtml(palette.play)}">Play ${
    escapeHtml(palette.title)
  }</a>
      <a href="/palettes-${escapeHtml(palette.game)}.json"><code>/palettes-${
    escapeHtml(palette.game)
  }.json</code></a>
    </div>
    ${generate}
  </header>
  <section>
    <div class="cards">${swatches}
    </div>
  </section>
</div>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script>
  const toast = document.getElementById("toast");
  let timer = 0;
  async function copyValue(value) {
    try { await navigator.clipboard.writeText(value); }
    catch {
      const t = document.createElement("textarea");
      t.value = value; t.setAttribute("readonly", "");
      t.style.position = "fixed"; t.style.left = "-9999px";
      document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove();
    }
    toast.textContent = "Copied " + value;
    toast.classList.add("show");
    clearTimeout(timer);
    timer = setTimeout(() => toast.classList.remove("show"), 1400);
  }
  for (const btn of document.querySelectorAll(".swatch")) {
    btn.addEventListener("click", () => copyValue(btn.getAttribute("aria-label").slice(5)));
  }
</script>
</body>
</html>
`;
}

function jsonBody(palette: GamePalette): string {
  return JSON.stringify(palette, null, 2) + "\n";
}

/** HTML or JSON for /palettes-<game>, with CORS on the JSON, or null. */
export async function gamePaletteResponse(
  req: Request,
): Promise<Response | null> {
  if (
    req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS"
  ) {
    return null;
  }
  const url = new URL(req.url);
  const route = parseGamePalettePath(url.pathname);
  if (!route) return null;
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ??
    url.host;
  if (!route.json && subdomainOf(host) === "link") {
    return new Response(null, {
      status: 302,
      headers: {
        location: `${SITE}${url.pathname}${url.search}`,
        "cache-control": "public, max-age=300",
      },
    });
  }
  const refresh = url.searchParams.has("generate");
  const palette = await generateGamePalette(route.slug, refresh);
  if (!palette) {
    return new Response(
      req.method === "HEAD" ? null : "No palette for that game.\n",
      {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      },
    );
  }
  if (route.json) {
    return new Response(req.method === "HEAD" ? null : jsonBody(palette), {
      status: 200,
      headers: { ...CORS, "content-type": "application/json; charset=utf-8" },
    });
  }
  return new Response(req.method === "HEAD" ? null : gamePaletteHtml(palette), {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": palette.source === "generated"
        ? "public, max-age=300"
        : "no-cache",
    },
  });
}

/** Short-link target for palettes-<game>, or null. */
export function gamePaletteLinkTarget(name: string): string | null {
  const m = /^palettes-([a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?)$/.exec(name);
  if (!m) return null;
  return `/palettes-${m[1]}`;
}
