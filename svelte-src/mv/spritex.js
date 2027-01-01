// spriteX's sprites, read in place for MV Creator's kinetic words.
//
// Two stores in the same Realtime Database:
//   atlases/<name> = { json, png }  a packed sheet and its frame list
//                                   (Phaser JSON hash, array or multiatlas)
//   sprites/<name>_<n>              one PNG per frame (the shared library)
// Nothing here copies a pixel: each sheet becomes one <img> and every frame
// is a source rectangle on it, drawn with drawImage. Frames that belong to
// one animation ("walk_0", "walk_1", …) are grouped so they can play.

import { dbURL, listAssets, spriteURL } from "../every-maker/library.js";

/**
 * Every sprite spriteX has, atlases first, sorted by name.
 * @returns {Promise<{ id: string, name: string, kind: "atlas" | "store", keys?: string[] }[]>}
 */
export async function listSprites() {
  const [atlases, store] = await Promise.all([
    fetch(`${dbURL()}/atlases.json?shallow=true`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})),
    listAssets().catch(() => []),
  ]);
  const out = Object.keys(atlases ?? {})
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ id: `atlas:${name}`, name, kind: "atlas" }));
  for (const a of [...store].sort((x, y) => x.name.localeCompare(y.name))) {
    if (!a.frames?.length) continue;
    out.push({ id: `store:${a.name}`, name: a.name, kind: "store", keys: a.frames });
  }
  return out;
}

/** Lower-case words in a sprite's name: "liuKangDragon_2" → liu, kang, dragon. */
export function nameTokens(name) {
  return String(name)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 2);
}

const loaded = new Map();
let active = 0;
const queue = [];

/** Run at most four sheet downloads at once, so the next word's sheet isn't stuck behind fifty. */
function limit(job, urgent) {
  return new Promise((resolve, reject) => {
    const run = () => {
      active++;
      job().then(resolve, reject).finally(() => {
        active--;
        queue.shift()?.();
      });
    };
    if (active < 4) run();
    else if (urgent) queue.unshift(run);
    else queue.push(run);
  });
}

/**
 * One sprite, ready to draw: its sheet(s) and its frames grouped into animations,
 * the biggest group first. Null when it can't be read. Cached.
 * @returns {Promise<{ name: string, groups: { name: string, frames: Frame[] }[] } | null>}
 * @typedef {{ img: HTMLImageElement, x: number, y: number, w: number, h: number, rot: boolean }} Frame
 */
export function loadSprite(entry, urgent = false) {
  if (!loaded.has(entry.id)) {
    const job = entry.kind === "store" ? loadStore : entry.kind === "static" ? loadStatic : loadAtlas;
    loaded.set(
      entry.id,
      limit(() => job(entry), urgent)
        .catch(() => null)
        .then((s) => (ready.set(entry.id, s), s)),
    );
  }
  return loaded.get(entry.id);
}

const ready = new Map();

/** A sprite already loaded (null if it couldn't be read), or undefined while it loads. Never waits. */
export const peekSprite = (entry) => ready.get(entry.id);

function image(src) {
  return new Promise((resolve, reject) => {
    if (!src) return reject(new Error("image didn't load"));
    const im = new Image();
    im.decoding = "async";
    const timer = setTimeout(() => reject(new Error("image didn't load")), 12000);
    im.onload = () => (clearTimeout(timer), resolve(im));
    im.onerror = () => (clearTimeout(timer), reject(new Error("image didn't load")));
    im.src = src;
  });
}

const asDataURL = (png) => (typeof png === "string" && png.startsWith("data:") ? png : `data:image/png;base64,${png}`);

async function loadAtlas(entry) {
  const res = await fetch(`${dbURL()}/atlases/${encodeURIComponent(entry.name)}.json`);
  if (!res.ok) return null;
  const rec = await res.json();
  if (!rec?.png) return null;
  const img = await image(asDataURL(rec.png));
  return fromSheet(entry, img, rec.json);
}

/** A sheet served with the site: `${entry.base}${entry.name}.png` + `.json` (Phaser hash or array). */
async function loadStatic(entry) {
  const res = await fetch(`${entry.base}${encodeURIComponent(entry.name)}.json`);
  if (!res.ok) return null;
  const json = await res.json();
  const img = await image(`${entry.base}${encodeURIComponent(entry.name)}.png`);
  return fromSheet(entry, img, json);
}

function fromSheet(entry, img, json) {
  if (typeof json === "string") {
    try {
      json = JSON.parse(json);
    } catch {
      json = null; // a RetroFont config, not a frame list: the whole sheet is the sprite
    }
  }
  const raw = [];
  const take = (key, f) => f?.frame && raw.push({ key, ...f.frame, rot: !!f.rotated });
  const frames = json?.frames ?? json?.textures?.[0]?.frames;
  if (Array.isArray(frames)) frames.forEach((f, i) => take(f.filename ?? String(i), f));
  else if (frames && typeof frames === "object") for (const [k, f] of Object.entries(frames)) take(k, f);
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const list = raw
    .map((f) => {
      const w = f.rot ? f.h : f.w;
      const h = f.rot ? f.w : f.h;
      const x = Math.max(0, f.x);
      const y = Math.max(0, f.y);
      return { key: f.key, img, x, y, w: Math.min(w, W - x), h: Math.min(h, H - y), rot: f.rot };
    })
    .filter((f) => f.w > 0 && f.h > 0);
  if (!list.length) list.push({ key: entry.name, img, x: 0, y: 0, w: W, h: H, rot: false });
  return { name: entry.name, groups: group(list) };
}

async function loadStore(entry) {
  const keys = entry.keys.slice(0, 12);
  const urls = await Promise.all(keys.map((k) => spriteURL(k)));
  const imgs = await Promise.all(urls.map((u) => (u ? image(u).catch(() => null) : null)));
  const frames = imgs
    .map((img, i) => img && { key: keys[i], img, x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight, rot: false })
    .filter((f) => f && f.w > 0 && f.h > 0);
  if (!frames.length) return null;
  return { name: entry.name, groups: [{ name: entry.name, frames }] };
}

/** "walk_0.png", "walk_1.png" → one group "walk", in number order; biggest group first. */
function group(list) {
  const groups = new Map();
  for (const f of list) {
    const base = f.key.replace(/\.(png|gif|jpe?g|webp)$/i, "");
    const m = base.match(/^(.*?)[-_ ]?(\d+)$/);
    const name = m && m[1] ? m[1] : base;
    const n = m ? Number(m[2]) : 0;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push({ n, f });
  }
  return [...groups]
    .map(([name, fs]) => ({ name, frames: fs.sort((a, b) => a.n - b.n).map((x) => x.f) }))
    .sort((a, b) => b.frames.length - a.frames.length || a.name.localeCompare(b.name));
}

/** The group that fits a word best: one named after it, else the longest animation. */
export function groupFor(sprite, word, seed = 0) {
  if (!sprite?.groups?.length) return null;
  const w = String(word).toLowerCase().replace(/[^a-z]/g, "");
  if (w.length >= 3) {
    const hit = sprite.groups.find((g) => nameTokens(g.name).includes(w));
    if (hit) return hit;
  }
  const animated = sprite.groups.filter((g) => g.frames.length > 1);
  const pool = animated.length ? animated.slice(0, 6) : sprite.groups.slice(0, 12);
  return pool[seed % pool.length];
}

/** Draw a frame fitted into a box (cx, cy centre; bw × bh), pixels kept square and sharp. */
export function drawFrame(ctx, f, cx, cy, bw, bh) {
  if (!f) return 0;
  const fw = f.rot ? f.h : f.w;
  const fh = f.rot ? f.w : f.h;
  const s = Math.min(bw / fw, bh / fh);
  const w = fw * s;
  const h = fh * s;
  if (f.rot) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(f.img, f.x, f.y, f.w, f.h, -h / 2, -w / 2, h, w);
    ctx.restore();
  } else {
    ctx.drawImage(f.img, f.x, f.y, f.w, f.h, cx - w / 2, cy - h / 2, w, h);
  }
  return s;
}
