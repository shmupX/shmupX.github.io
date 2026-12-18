// Renders MV Creator's ARCADE stage (svelte-src/mv/arcade.js) to an MP4,
// frame by frame, with the track heard the way MV Creator hears it
// (svelte-src/mv/triggers.js analyse). Frames are drawn small and blown up
// 4x with hard pixel edges; ffmpeg lays scanlines and a vignette over them.
//
//   node scripts/render-arcade.mjs --audio C2.mp3 --out c2.mp4 \
//     [--layout wide|tall] [--intro full|short] [--from 0 --to 192] [--still 30]
//     [--title C2 --artist "TEAM SLEEP" --subtitle "A SEASON IN BETWEEN"]
//
// Needs ffmpeg on PATH and @napi-rs/canvas importable (not one of the repo's
// dependencies: `npm i @napi-rs/canvas` somewhere and point NODE_PATH at it).
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { prepareArcade } from "../svelte-src/mv/arcade.js";
import { analyse } from "../svelte-src/mv/triggers.js";

const { values: a } = parseArgs({
  options: {
    audio: { type: "string" }, out: { type: "string" },
    layout: { type: "string", default: "wide" }, intro: { type: "string" }, fps: { type: "string", default: "30" },
    from: { type: "string" }, to: { type: "string" }, still: { type: "string" }, crf: { type: "string", default: "20" },
    title: { type: "string" }, artist: { type: "string" }, subtitle: { type: "string" },
  },
});
if (!a.audio || !a.out) throw new Error("usage: --audio FILE --out FILE.mp4 [--layout wide|tall] [--intro full|short] [--from S --to S]");

const require = createRequire(process.env.NODE_PATH ? process.env.NODE_PATH + "/" : import.meta.url);
const { createCanvas, GlobalFonts } = require("@napi-rs/canvas");
const font = (p) => fileURLToPath(new URL(p, import.meta.url));
GlobalFonts.registerFromPath(font("../static/editor/assets/fonts/Orbitron-Variable.ttf"), "Orbitron");
GlobalFonts.registerFromPath(font("../static/games/2028-ai/assets/fonts/athenaFont.ttf"), "Athena");

const r = spawnSync("ffmpeg", ["-v", "error", "-i", a.audio, "-map", "0:a", "-f", "f32le", "-ac", "2", "-ar", "44100", "-"], { maxBuffer: 1 << 30 });
if (r.status) throw new Error(String(r.stderr));
const f = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length / 4);
const n = f.length / 2;
const L = new Float32Array(n), R = new Float32Array(n);
for (let i = 0; i < n; i++) (L[i] = f[2 * i]), (R[i] = f[2 * i + 1]);
const analysis = analyse({ sampleRate: 44100, length: n, numberOfChannels: 2, getChannelData: (c) => (c ? R : L) });

const tall = a.layout === "tall";
const intro = a.intro || (tall ? "short" : "full");
const from = Number(a.from || 0);
const to = Math.min(analysis.duration, Number(a.to || analysis.duration));
const arc = prepareArcade(analysis, { tall, intro, from, to, createCanvas, title: a.title, artist: a.artist, subtitle: a.subtitle });
const W = arc.w, H = arc.h, S = 4;
const cv = createCanvas(W, H);
const g = cv.getContext("2d");

if (a.still) {
  const big = createCanvas(W * S, H * S);
  const bg = big.getContext("2d");
  bg.imageSmoothingEnabled = false;
  arc.draw(g, Number(a.still));
  bg.drawImage(cv, 0, 0, W * S, H * S);
  writeFileSync(a.out, big.toBuffer("image/png"));
  process.exit(0);
}

// scanlines and a vignette, laid over the blown-up frames
const scan = createCanvas(W * S, H * S);
{
  const s = scan.getContext("2d");
  s.fillStyle = "rgba(0,0,0,0.32)";
  for (let y = 3; y < H * S; y += 4) s.fillRect(0, y, W * S, 1);
  const v = s.createRadialGradient(W * S / 2, H * S / 2, Math.min(W, H) * S * 0.35, W * S / 2, H * S / 2, Math.hypot(W, H) * S / 2);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.55)");
  s.fillStyle = v;
  s.fillRect(0, 0, W * S, H * S);
}
const scanPath = `${a.out}.scan.png`;
writeFileSync(scanPath, scan.toBuffer("image/png"));

const short = intro === "short";
const len = to - from;
const fps = Number(a.fps);
const ff = spawn("ffmpeg", [
  "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "-",
  "-i", scanPath, "-ss", String(from), "-t", String(len), "-i", a.audio,
  "-filter_complex",
  `[0:v]scale=${W * S}:${H * S}:flags=neighbor[v];[v][1:v]overlay=format=auto,format=yuv420p[o];` +
    `[2:a]afade=t=in:d=${short ? 0.4 : 0.05},afade=t=out:st=${Math.max(0, len - (short ? 1.8 : 1.5))}:d=${short ? 1.8 : 1.5}[aud]`,
  "-map", "[o]", "-map", "[aud]",
  "-c:v", "libx264", "-preset", "medium", "-crf", a.crf, "-r", String(fps), "-movflags", "+faststart",
  "-c:a", "aac", "-b:a", "192k", "-shortest", a.out,
], { stdio: ["pipe", "inherit", "inherit"] });
const frames = Math.round(len * fps);
const heard = analysis.hits ? ["kick", "snare", "hat", "flash"].map((k) => `${analysis.hits[k].length} ${k}`).join(", ") : "no drum hits";
console.error(`grid ${arc.grid.bpm} BPM · heard ${heard} · ${arc.punches.length} strikes · ${frames} frames`);
for (let i = 0; i < frames; i++) {
  arc.draw(g, from + i / fps);
  const data = g.getImageData(0, 0, W, H).data;
  if (!ff.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))) await new Promise((res) => ff.stdin.once("drain", res));
  if (i % (fps * 20) === 0) console.error(`${(from + i / fps).toFixed(0)} s`);
}
ff.stdin.end();
await new Promise((res) => ff.on("close", res));
const { rmSync } = await import("node:fs");
rmSync(scanPath, { force: true });
console.error(`wrote ${a.out}`);
