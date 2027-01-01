// Renders MV Creator's SPRITEX VISUALIZER stage (svelte-src/mv/viz.js), or
// with --stage swarm the PYRAMID SWARM stage (svelte-src/mv/swarm.js), to an
// MP4, frame by frame, with the track heard the way MV Creator hears it
// (svelte-src/mv/triggers.js analyse). Sprites are read in place from
// spriteX's atlases in the Realtime Database, like the stage does. Frames are
// drawn small and blown up 4x with hard pixel edges.
//
//   node scripts/render-viz.mjs --audio "I Love the Dough.mp3" --out dough.mp4 \
//     [--layout wide|tall] [--from 0 --to 312] [--still 30] [--theme dough]
//     [--title "I LOVE THE DOUGH" --artist "THE NOTORIOUS B.I.G."]
//
// With no --audio it draws a silent look preview on a stand-in beat grid:
//   node scripts/render-viz.mjs --out preview.mp4 --bpm 94 --to 24
//
// The pyramid hero's swarm, with 6.mp3:
//   node scripts/render-viz.mjs --stage swarm --audio 6.mp3 --out swarm.mp4 [--layout tall]
// --sheets DIR reads sheets from DIR/<name>.png + DIR/<name>.json first (a
// look at new art before it goes to spriteX). A theme's own sheets (viz.js
// sheetBase, e.g. --theme paintings) are read from static/ without it.
// --hear FILE drums from FILE while --audio is the sound muxed in (a beat bed
// the visualizer follows under a recording that has no steady drums).
//
// Needs ffmpeg on PATH and @napi-rs/canvas importable (not one of the repo's
// dependencies: `npm i @napi-rs/canvas` somewhere and point NODE_PATH at it).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gridHits, prepareViz, sheetBase } from "../svelte-src/mv/viz.js";
import { prepareSwarm, swarmGrid } from "../svelte-src/mv/swarm.js";
import { analyse } from "../svelte-src/mv/triggers.js";

const { values: a } = parseArgs({
  options: {
    audio: { type: "string" }, hear: { type: "string" }, out: { type: "string" },
    layout: { type: "string", default: "wide" }, fps: { type: "string", default: "30" },
    from: { type: "string" }, to: { type: "string" }, still: { type: "string" }, crf: { type: "string", default: "20" },
    theme: { type: "string", default: "dough" }, title: { type: "string" }, artist: { type: "string" },
    bpm: { type: "string", default: "94" },
    stage: { type: "string", default: "viz" }, sheets: { type: "string" },
    db: { type: "string", default: process.env.SHMUPX_DB || "https://evil-invaders-default-rtdb.firebaseio.com" },
  },
});
if (!a.out) throw new Error("usage: [--audio FILE] --out FILE.mp4 [--layout wide|tall] [--from S --to S] [--still S]");

const require = createRequire(process.env.NODE_PATH ? process.env.NODE_PATH + "/" : import.meta.url);
const { createCanvas, loadImage, GlobalFonts } = require("@napi-rs/canvas");
GlobalFonts.registerFromPath(fileURLToPath(new URL("../static/games/2028-ai/assets/fonts/athenaFont.ttf", import.meta.url)), "Athena");

// --- the track (or a stand-in grid)
let analysis;
if (a.audio) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-i", a.hear || a.audio, "-map", "0:a", "-f", "f32le", "-ac", "2", "-ar", "44100", "-"], { maxBuffer: 1 << 30 });
  if (r.status) throw new Error(String(r.stderr));
  const f = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length / 4);
  const n = f.length / 2;
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) (L[i] = f[2 * i]), (R[i] = f[2 * i + 1]);
  analysis = analyse({ sampleRate: 44100, length: n, numberOfChannels: 2, getChannelData: (c) => (c ? R : L) });
} else {
  const duration = Number(a.to || 24);
  const bpm = Number(a.bpm);
  const grid = a.stage === "swarm" ? swarmGrid : gridHits;
  analysis = { rate: 100, duration, bpm, offset: 0, grid: { bpm, offset: 0 }, hits: grid(bpm, 0, duration) };
}

const tall = a.layout === "tall";
const viz = a.stage === "swarm"
  ? prepareSwarm(analysis, { tall, title: a.title, artist: a.artist })
  : prepareViz(analysis, { tall, theme: a.theme, title: a.title, artist: a.artist });
if (viz.stats) console.error(`swarm: ${JSON.stringify(viz.stats)}, finale at ${viz.peak.toFixed(2)} s`);

// --- spriteX sheets, read in place (one image per sheet, frames are rectangles)
const sheets = new Map();
await Promise.all(viz.names.map(async (name) => {
  try {
    const base = a.stage === "swarm" ? null : sheetBase(a.theme, name);
    const dir = a.sheets && existsSync(`${a.sheets}/${name}.png`)
      ? a.sheets
      : base ? fileURLToPath(new URL(`../static${base}`, import.meta.url)) : null;
    const local = dir && existsSync(`${dir}/${name}.png`)
      ? { png: readFileSync(`${dir}/${name}.png`).toString("base64"), json: readFileSync(`${dir}/${name}.json`, "utf8") }
      : null;
    const rec = local ?? await fetch(`${a.db}/atlases/${encodeURIComponent(name)}.json`).then((r) => (r.ok ? r.json() : null));
    if (!rec?.png) return sheets.set(name, null);
    const png = String(rec.png);
    const img = await loadImage(Buffer.from(png.startsWith("data:") ? png.split(",", 2)[1] : png, "base64"));
    let json = rec.json;
    if (typeof json === "string") try { json = JSON.parse(json); } catch { json = null; }
    const raw = json?.frames ?? json?.textures?.[0]?.frames;
    const list = [];
    const take = (key, fr) => fr?.frame && list.push({ key, img, x: fr.frame.x, y: fr.frame.y, w: fr.rotated ? fr.frame.h : fr.frame.w, h: fr.rotated ? fr.frame.w : fr.frame.h, rot: !!fr.rotated });
    if (Array.isArray(raw)) raw.forEach((fr, i) => take(fr.filename ?? String(i), fr));
    else if (raw) for (const [k, fr] of Object.entries(raw)) take(k, fr);
    if (!list.length) list.push({ key: name, img, x: 0, y: 0, w: img.width, h: img.height, rot: false });
    // Group "walk_0", "walk_1"… the way spritex.js does: biggest group first.
    const groups = new Map();
    for (const fr of list) {
      const base = fr.key.replace(/\.(png|gif|jpe?g|webp)$/i, "");
      const m = base.match(/^(.*?)[-_ ]?(\d+)$/);
      const g = m && m[1] ? m[1] : base;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ n: m ? Number(m[2]) : 0, fr });
    }
    sheets.set(name, {
      name,
      groups: [...groups].map(([g, fs]) => ({ name: g, frames: fs.sort((x, y) => x.n - y.n).map((x) => x.fr) }))
        .sort((x, y) => y.frames.length - x.frames.length || x.name.localeCompare(y.name)),
    });
  } catch {
    sheets.set(name, null);
  }
}));
const missing = viz.names.filter((n) => !sheets.get(n));
if (missing.length) console.error(`not in spriteX (drawn as dots): ${missing.join(", ")}`);
const sheet = (name) => sheets.get(name) ?? null;

const W = viz.w, H = viz.h, S = 4;
const cv = createCanvas(W, H);
const g = cv.getContext("2d");

if (a.still) {
  const big = createCanvas(W * S, H * S);
  const bg = big.getContext("2d");
  bg.imageSmoothingEnabled = false;
  viz.draw(g, Number(a.still), sheet);
  bg.drawImage(cv, 0, 0, W * S, H * S);
  writeFileSync(a.out, big.toBuffer("image/png"));
  process.exit(0);
}

const from = Number(a.from || 0);
const to = Math.min(analysis.duration, Number(a.to || analysis.duration));
const len = to - from;
const fps = Number(a.fps);
const input = ["-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "-"];
const video = `[0:v]scale=${W * S}:${H * S}:flags=neighbor,format=yuv420p[o]`;
const args = a.audio
  ? [...input, "-ss", String(from), "-t", String(len), "-i", a.audio,
    "-filter_complex", `${video};[1:a]afade=t=in:d=0.05,afade=t=out:st=${Math.max(0, len - 1.5)}:d=1.5[aud]`,
    "-map", "[o]", "-map", "[aud]", "-c:a", "aac", "-b:a", "192k", "-shortest"]
  : [...input, "-filter_complex", video, "-map", "[o]"];
const ff = spawn("ffmpeg", [...args, "-c:v", "libx264", "-preset", "medium", "-crf", a.crf, "-r", String(fps), "-movflags", "+faststart", a.out], { stdio: ["pipe", "inherit", "inherit"] });
const frames = Math.round(len * fps);
console.error(`${a.audio ? "heard" : "stand-in"} ${Math.round(viz.bpm)} BPM · ${frames} frames · ${W * S}x${H * S}`);
for (let i = 0; i < frames; i++) {
  viz.draw(g, from + i / fps, sheet);
  const data = g.getImageData(0, 0, W, H).data;
  if (!ff.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))) await new Promise((res) => ff.stdin.once("drain", res));
  if (i % (fps * 20) === 0) console.error(`${(from + i / fps).toFixed(0)} s`);
}
ff.stdin.end();
await new Promise((res) => ff.on("close", res));
rmSync(`${a.out}.scan.png`, { force: true });
console.error(`wrote ${a.out}`);
