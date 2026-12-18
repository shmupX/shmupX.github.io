// Renders MV Creator's WORD CLOUD to an MP4, frame by frame, with the same
// drawing code the stage uses (svelte-src/mv/wordcloud.js) and the same
// listening (svelte-src/mv/triggers.js analyse) for the beat grid.
//
//   node scripts/render-cloud.mjs --list static/mv/demos/2002-top10.txt \
//     --audio midas.mp3 --out 2002.mp4 [--size 1920x1080] [--fps 30] [--from 0 --to 30]
//
// Needs ffmpeg on PATH and @napi-rs/canvas importable (it is not one of the
// repo's dependencies: `npm i @napi-rs/canvas` somewhere and point NODE_PATH
// at it, or run from that folder's node_modules). Draws with Orbitron, the
// house display font, from static/editor/assets/fonts.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { analyse } from "../svelte-src/mv/triggers.js";
import { drawCloud, prepareCloud } from "../svelte-src/mv/wordcloud.js";

const { values: a } = parseArgs({
  options: {
    list: { type: "string" }, audio: { type: "string" }, out: { type: "string" },
    size: { type: "string", default: "1920x1080" }, fps: { type: "string", default: "30" },
    crf: { type: "string" }, from: { type: "string" }, to: { type: "string" }, still: { type: "string" },
  },
});
if (!a.list || !a.out) throw new Error("usage: --list FILE --out FILE.mp4 [--audio FILE] [--size WxH] [--fps N]");

const require = createRequire(process.env.NODE_PATH ? process.env.NODE_PATH + "/" : import.meta.url);
const { createCanvas, GlobalFonts } = require("@napi-rs/canvas");
GlobalFonts.registerFromPath(fileURLToPath(new URL("../static/editor/assets/fonts/Orbitron-Variable.ttf", import.meta.url)), "Orbitron");

const [W, H] = a.size.split("x").map(Number);
const fps = Number(a.fps);

// The track, heard the way MV Creator hears it.
let analysis = null;
let duration = 60;
if (a.audio) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-i", a.audio, "-f", "f32le", "-ac", "2", "-ar", "44100", "-"], { maxBuffer: 1 << 30 });
  if (r.status) throw new Error(String(r.stderr));
  const f = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length / 4);
  const n = f.length / 2;
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) (L[i] = f[2 * i]), (R[i] = f[2 * i + 1]);
  analysis = analyse({ sampleRate: 44100, length: n, numberOfChannels: 2, getChannelData: (c) => (c ? R : L) });
  duration = analysis.duration;
}
const level = (t) => {
  const lv = analysis?.level;
  return lv ? lv[Math.max(0, Math.min(lv.length - 1, Math.floor(t * analysis.rate)))] || 0 : 0;
};

const canvas = createCanvas(W, H);
const ctx = canvas.getContext("2d");
const prep = prepareCloud(readFileSync(a.list, "utf8"), {
  w: W, h: H, font: "Orbitron", measureCtx: ctx,
  bpm: analysis?.bpm || 120, offset: analysis?.offset || 0, duration,
});
console.error(`bpm ${analysis?.bpm} · ${prep.phrases.length} phrases · ${prep.words.length} words · ${prep.score.slots.length} slots of ${prep.score.slots[0]?.len.toFixed(2)} s · words at ${prep.score.wordsAt.toFixed(1)} s`);

if (a.still) {
  drawCloud(ctx, prep, Number(a.still), level);
  const { writeFileSync } = await import("node:fs");
  writeFileSync(a.out, canvas.toBuffer("image/png"));
  process.exit(0);
}

const from = Number(a.from || 0);
const to = Math.min(duration, Number(a.to || duration));
const ff = spawn("ffmpeg", [
  "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "-",
  ...(a.audio ? ["-ss", String(from), "-t", String(to - from), "-i", a.audio] : []),
  "-c:v", "libx264", "-preset", "slow", "-tune", "animation", "-crf", a.crf || "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
  ...(a.audio ? ["-c:a", "aac", "-b:a", "192k", "-shortest"] : []),
  a.out,
], { stdio: ["pipe", "inherit", "inherit"] });
const frames = Math.round((to - from) * fps);
for (let i = 0; i < frames; i++) {
  drawCloud(ctx, prep, from + i / fps, level);
  const data = ctx.getImageData(0, 0, W, H).data;
  if (!ff.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))) await new Promise((r) => ff.stdin.once("drain", r));
  if (i % (fps * 10) === 0) console.error(`${(from + i / fps).toFixed(0)} s / ${to.toFixed(0)} s`);
}
ff.stdin.end();
await new Promise((r) => ff.on("close", r));
console.error(`wrote ${a.out}`);
