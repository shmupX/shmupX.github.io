// SpriteX music visualizer — pixel-art grid driven by Web Audio AnalyserNode.
// Sprites are a curated pack vendored from SpriteX / Firebase RTDB under ./sprites/.

const PACK_URL = "/visualizer/sprites/pack.json";
const DEFAULT_TRACK =
  "https://easierbycode.com/mv/baraka-vs-liu-kang-remix/mk2-remix.mp4";
const RTDB = "https://evil-invaders-default-rtdb.firebaseio.com";

const PANEL_COLORS = [
  "#1a1a4a",
  "#0c1838",
  "#143018",
  "#3a1018",
  "#101018",
  "#2a3010",
  "#201028",
  "#082028",
  "#281808",
];

const INTERLUDE_COLOR = "#3a4018";

const canvas = document.getElementById("viz");
const ctx = canvas.getContext("2d", { alpha: false });
const gate = document.getElementById("gate");
const hud = document.getElementById("hud");
const statusEl = document.getElementById("status");
const btnStart = document.getElementById("btn-start");
const btnMicGate = document.getElementById("btn-mic-gate");
const btnMic = document.getElementById("btn-mic");
const btnFile = document.getElementById("btn-file");
const btnFs = document.getElementById("btn-fs");
const fileInput = document.getElementById("file-input");
const nyeRoot = document.getElementById("nye");
const nyeNameEl = document.getElementById("nye-name");
const nyeFx = document.getElementById("nye-fx");
const nyeFxCtx = nyeFx ? nyeFx.getContext("2d", { alpha: true }) : null;

ctx.imageSmoothingEnabled = false;
if (nyeFxCtx) nyeFxCtx.imageSmoothingEnabled = false;

const NYE_NAME_MAX = 24;
const NYE_COLORS = [
  "#d7f06a",
  "#ff6b6b",
  "#7ad0ff",
  "#ffd166",
  "#f2f4ef",
  "#c77dff",
  "#90ee90",
];

/** @type {string} */
let nyeName = "";
/** @type {Array<{x:number,y:number,vx:number,vy:number,life:number,max:number,color:string,size:number,kind:string}>} */
let nyeParticles = [];
let nyePulseUntil = 0;
let nyeFxDpr = 1;

/** @type {{ atlases: Record<string, any>, sprites: Record<string, any> }} */
let pack = { atlases: {}, sprites: {} };
/** @type {Map<string, HTMLImageElement>} */
const images = new Map();
/** @type {Array<{kind:'atlas'|'sprite', name:string, frames:string[], image:HTMLImageElement, frameRects:any}>} */
let spritePool = [];

let panels = [];
let interludeIndex = 0;
let started = false;
let raf = 0;
let dpr = 1;
let lastTs = 0;

let audioCtx = null;
let analyser = null;
let freqData = null;
let audioSource = null;
let mediaElement = null;
let mediaElementSource = null;
let objectUrl = null;
let micStream = null;
let usingMic = false;

let bassSmooth = 0;
let beatHold = 0;
let flipUntil = 0;
let shuffleSeed = 1;

function setStatus(text) {
  if (statusEl) statusEl.textContent = text || "";
}

/** Decode / clean a Happy New Year name (mirrors lib/visualizer-page.ts). */
function parseVisualizerName(raw) {
  let text = String(raw ?? "");
  try {
    text = decodeURIComponent(text.replace(/\+/g, "%20"));
  } catch (_) {
    /* keep raw */
  }
  text = text
    .replace(/[-_]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...text];
  if (chars.length > NYE_NAME_MAX) {
    const cut = chars.slice(0, NYE_NAME_MAX).join("");
    const space = cut.lastIndexOf(" ");
    text = (space > NYE_NAME_MAX / 2 ? cut.slice(0, space) : cut).trimEnd();
  }
  return text;
}

function visualizerNameFromLocation() {
  const path = location.pathname || "";
  const m = /^\/visualizer\/([^/]+)\/?$/.exec(path);
  if (m) {
    const seg = m[1];
    if (
      seg &&
      !seg.includes(".") &&
      seg !== "sprites" &&
      seg !== "index.html" &&
      seg !== "style.css" &&
      seg !== "visualizer.js"
    ) {
      const name = parseVisualizerName(seg);
      if (name) return name;
    }
  }
  const q = new URLSearchParams(location.search).get("name");
  return q ? parseVisualizerName(q) : "";
}

function initNyeBanner() {
  nyeName = visualizerNameFromLocation();
  if (!nyeName || !nyeRoot || !nyeNameEl) return;
  nyeNameEl.textContent = nyeName.toUpperCase();
  nyeRoot.hidden = false;
  // Slide in after first paint so the transition runs.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => nyeRoot.classList.add("is-on"));
  });
  const titleName = nyeName.toUpperCase();
  document.title = `Happy New Year ${titleName} · SpriteX`;
  const og = document.querySelector('meta[property="og:title"]');
  if (og) og.setAttribute("content", `Happy New Year ${titleName}`);
  resizeNyeFx();
  // A small idle burst so the lower-third feels alive before audio.
  burstNye(0.55);
}

function resizeNyeFx() {
  if (!nyeFx || !nyeFxCtx || !nyeRoot || nyeRoot.hidden) return;
  nyeFxDpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.floor(nyeRoot.clientWidth));
  const h = Math.max(1, Math.floor(nyeRoot.clientHeight));
  nyeFx.style.width = w + "px";
  nyeFx.style.height = h + "px";
  nyeFx.width = Math.floor(w * nyeFxDpr);
  nyeFx.height = Math.floor(h * nyeFxDpr);
  nyeFxCtx.setTransform(nyeFxDpr, 0, 0, nyeFxDpr, 0, 0);
  nyeFxCtx.imageSmoothingEnabled = false;
}

function burstNye(strength) {
  if (!nyeFx || nyeRoot.hidden) return;
  const w = nyeFx.clientWidth;
  const h = nyeFx.clientHeight;
  const count = Math.floor(14 + strength * 28);
  const cx = w * (0.2 + Math.random() * 0.6);
  const cy = h * (0.25 + Math.random() * 0.35);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const speed = (40 + Math.random() * 140) * (0.55 + strength);
    const kind = Math.random() < 0.35 ? "spark" : "pixel";
    nyeParticles.push({
      x: cx + (Math.random() - 0.5) * 12,
      y: cy + (Math.random() - 0.5) * 8,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed - 30,
      life: 0,
      max: 0.45 + Math.random() * 0.55,
      color: NYE_COLORS[(Math.random() * NYE_COLORS.length) | 0],
      size: kind === "spark" ? 2 : 3 + ((Math.random() * 3) | 0),
      kind,
    });
  }
  // Secondary side pops for confetti feel
  if (strength > 0.7) {
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? w * 0.12 : w * 0.88;
      const sy = h * 0.7;
      for (let i = 0; i < 8; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.4;
        const speed = 50 + Math.random() * 90;
        nyeParticles.push({
          x: sx,
          y: sy,
          vx: Math.cos(a) * speed * (side === 0 ? 1 : -1) * 0.35 +
            Math.cos(a) * speed * 0.65,
          vy: Math.sin(a) * speed,
          life: 0,
          max: 0.5 + Math.random() * 0.4,
          color: NYE_COLORS[(Math.random() * NYE_COLORS.length) | 0],
          size: 2 + ((Math.random() * 2) | 0),
          kind: "pixel",
        });
      }
    }
  }
  if (nyeParticles.length > 420) {
    nyeParticles.splice(0, nyeParticles.length - 420);
  }
}

function updateNye(dt, bass, beat, beatPulse, time) {
  if (!nyeRoot || nyeRoot.hidden || !nyeFxCtx || !nyeFx) return;

  if (beat) {
    burstNye(0.65 + bass * 0.55);
    nyePulseUntil = time + 0.22;
    nyeRoot.classList.remove("is-pulse");
    // Retrigger CSS animation
    void nyeRoot.offsetWidth;
    nyeRoot.classList.add("is-pulse");
  } else if (time > nyePulseUntil) {
    nyeRoot.classList.remove("is-pulse");
  }

  const w = nyeFx.clientWidth;
  const h = nyeFx.clientHeight;
  nyeFxCtx.clearRect(0, 0, w, h);

  // Soft floor glow under the bar, reactive to bass
  const glow = 0.08 + bass * 0.22 + beatPulse * 0.12;
  const grad = nyeFxCtx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(0.45, "rgba(0,0,0,0)");
  grad.addColorStop(1, `rgba(215, 240, 106, ${glow * 0.35})`);
  nyeFxCtx.fillStyle = grad;
  nyeFxCtx.fillRect(0, 0, w, h);

  for (let i = nyeParticles.length - 1; i >= 0; i--) {
    const p = nyeParticles[i];
    p.life += dt;
    if (p.life >= p.max) {
      nyeParticles.splice(i, 1);
      continue;
    }
    p.vy += 180 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.985;
    const t = p.life / p.max;
    const alpha = 1 - t;
    nyeFxCtx.globalAlpha = alpha;
    nyeFxCtx.fillStyle = p.color;
    if (p.kind === "spark") {
      nyeFxCtx.fillRect(Math.round(p.x), Math.round(p.y), 1, p.size + 1);
      nyeFxCtx.fillRect(Math.round(p.x - 1), Math.round(p.y + 1), p.size + 1, 1);
    } else {
      const s = p.size;
      nyeFxCtx.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
    }
  }
  nyeFxCtx.globalAlpha = 1;

  // Idle ambience: occasional tiny sparkles when audio is quiet
  if (!analyser && Math.random() < 0.02) burstNye(0.25);
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load " + src));
    img.src = src;
  });
}

function frameKeys(frames) {
  return Object.keys(frames || {}).sort((a, b) => {
    const na = a.match(/(\d+)(?!.*\d)/);
    const nb = b.match(/(\d+)(?!.*\d)/);
    if (na && nb) return Number(na[1]) - Number(nb[1]);
    return a.localeCompare(b);
  });
}

async function loadPack() {
  setStatus("Loading sprites…");
  const res = await fetch(PACK_URL);
  if (!res.ok) throw new Error("pack.json " + res.status);
  pack = await res.json();

  const jobs = [];
  for (const [name, entry] of Object.entries(pack.atlases || {})) {
    jobs.push(
      loadImage("/visualizer/sprites/" + entry.image).then((img) => {
        images.set("atlas:" + name, img);
      }),
    );
  }
  for (const [name, entry] of Object.entries(pack.sprites || {})) {
    jobs.push(
      loadImage("/visualizer/sprites/" + entry.image).then((img) => {
        images.set("sprite:" + name, img);
      }),
    );
  }
  await Promise.all(jobs);

  spritePool = [];
  for (const [name, entry] of Object.entries(pack.atlases || {})) {
    const img = images.get("atlas:" + name);
    if (!img) continue;
    const keys = frameKeys(entry.frames);
    if (!keys.length) continue;
    spritePool.push({
      kind: "atlas",
      name,
      frames: keys,
      image: img,
      frameRects: entry.frames,
    });
  }
  for (const [name] of Object.entries(pack.sprites || {})) {
    const img = images.get("sprite:" + name);
    if (!img) continue;
    spritePool.push({
      kind: "sprite",
      name,
      frames: [name],
      image: img,
      frameRects: {
        [name]: { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight },
      },
    });
  }

  // Optional live RTDB enrichment (non-fatal): more fireball / orb frames.
  try {
    await enrichFromRtdb(["purpleOrb", "energy-orb", "fireball"]);
  } catch (_) {
    /* offline / CORS outside codemonkey.games — pack is enough */
  }

  if (!spritePool.length) throw new Error("No sprites loaded");
  setStatus(spritePool.length + " sprite sets ready");
}

async function enrichFromRtdb(names) {
  await Promise.all(
    names.map(async (name) => {
      if (pack.atlases[name]) return;
      const res = await fetch(
        `${RTDB}/atlases/${encodeURIComponent(name)}.json`,
      );
      if (!res.ok) return;
      const data = await res.json();
      let atlasJson = data.json;
      if (typeof atlasJson === "string") atlasJson = JSON.parse(atlasJson);
      const png = data.png;
      if (!atlasJson || !png) return;
      const img = await loadImage(
        png.startsWith("data:") ? png : "data:image/png;base64," + png,
      );
      const frames = {};
      for (const [k, v] of Object.entries(atlasJson.frames || {})) {
        frames[k] = v.frame;
      }
      images.set("atlas:" + name, img);
      pack.atlases[name] = { image: "(rtdb)", frames };
      spritePool.push({
        kind: "atlas",
        name,
        frames: frameKeys(frames),
        image: img,
        frameRects: frames,
      });
    }),
  );
}

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickSprites(count, seed) {
  const rnd = mulberry32(seed >>> 0);
  const out = [];
  if (!spritePool.length) return out;
  for (let i = 0; i < count; i++) {
    const entry = spritePool[Math.floor(rnd() * spritePool.length)];
    out.push({
      entry,
      phase: rnd() * Math.PI * 2,
      speed: 0.7 + rnd() * 1.4,
      scaleBias: 0.85 + rnd() * 0.35,
      flashBias: rnd(),
    });
  }
  return out;
}

function layoutPanels() {
  const w = canvas.clientWidth;
  // When Happy New Year mode is on, keep the grid in the top ~2/3 so the
  // broadcast lower-third owns the bottom third without covering panels.
  const fullH = canvas.clientHeight;
  const h = nyeName ? Math.floor(fullH * 0.67) : fullH;
  const portrait = fullH >= w * 0.95;
  const cols = 3;
  const rows = portrait ? (fullH / w > 1.55 ? 4 : 3) : 3;
  const gap = Math.max(4, Math.round(Math.min(w, h) * 0.01));
  const pad = Math.max(8, Math.round(Math.min(w, h) * 0.02));
  const cellW = (w - pad * 2 - gap * (cols - 1)) / cols;
  const cellH = (h - pad * 2 - gap * (rows - 1)) / rows;

  const next = [];
  interludeIndex = Math.floor(rows / 2) * cols + Math.floor(cols / 2);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const isInterlude = i === interludeIndex;
      const prev = panels[i];
      const bandStart = Math.floor((i / (cols * rows)) * 0.85 * 64);
      const bandEnd = Math.min(64, bandStart + 8);
      const color = isInterlude
        ? INTERLUDE_COLOR
        : PANEL_COLORS[i % PANEL_COLORS.length];
      // Dense rows like the SpriteX reference: ~2×5 or 2×6 per panel.
      const spriteCount = isInterlude ? 0 : portrait ? 12 : 14;
      const keepSprites =
        prev &&
        prev.sprites &&
        !isInterlude &&
        prev.sprites.length === spriteCount &&
        prev.w > 0;
      next.push({
        x: pad + c * (cellW + gap),
        y: pad + r * (cellH + gap),
        w: cellW,
        h: cellH,
        color,
        isInterlude,
        bandStart,
        bandEnd,
        energy: prev ? prev.energy : 0,
        flip: prev ? prev.flip : 0,
        sprites: keepSprites
          ? prev.sprites
          : isInterlude
          ? []
          : pickSprites(spriteCount, shuffleSeed * 97 + i * 131),
      });
    }
  }
  panels = next;
}

function ensureAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
  }
  if (!analyser) {
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.72;
    freqData = new Uint8Array(analyser.frequencyBinCount);
  }
  if (audioCtx.state === "suspended") return audioCtx.resume();
  return Promise.resolve();
}

function disconnectSource() {
  try {
    audioSource && audioSource.disconnect();
  } catch (_) {
    /* already disconnected */
  }
  audioSource = null;
  if (mediaElement) {
    try {
      mediaElement.pause();
    } catch (_) {
      /* ignore */
    }
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  usingMic = false;
}

function connectNode(node) {
  disconnectSource();
  audioSource = node;
  node.connect(analyser);
  analyser.connect(audioCtx.destination);
}

function hookMediaElement() {
  if (!mediaElement) {
    mediaElement = document.createElement("video");
    mediaElement.loop = true;
    mediaElement.playsInline = true;
    mediaElement.preload = "auto";
    mediaElement.setAttribute("playsinline", "");
    mediaElement.setAttribute("webkit-playsinline", "");
    mediaElement.style.display = "none";
    document.body.appendChild(mediaElement);
  }
  if (!mediaElementSource) {
    mediaElementSource = audioCtx.createMediaElementSource(mediaElement);
  }
  try {
    mediaElementSource.disconnect();
  } catch (_) {
    /* first connect */
  }
  try {
    analyser.disconnect();
  } catch (_) {
    /* first connect */
  }
  mediaElementSource.connect(analyser);
  analyser.connect(audioCtx.destination);
  audioSource = mediaElementSource;
}

async function playDefaultTrack() {
  await ensureAudio();
  disconnectSource();
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  hookMediaElement();
  mediaElement.crossOrigin = "anonymous";
  mediaElement.src = DEFAULT_TRACK;
  mediaElement.muted = false;
  const playPromise = mediaElement.play();
  if (playPromise) await playPromise;
  usingMic = false;
}

async function playFile(file) {
  await ensureAudio();
  disconnectSource();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(file);
  hookMediaElement();
  mediaElement.removeAttribute("crossorigin");
  mediaElement.crossOrigin = null;
  mediaElement.src = objectUrl;
  const playPromise = mediaElement.play();
  if (playPromise) await playPromise;
  usingMic = false;
}

async function playMic() {
  await ensureAudio();
  disconnectSource();
  micStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
    video: false,
  });
  const node = audioCtx.createMediaStreamSource(micStream);
  // Mic: analyse only — do not route to speakers (feedback).
  node.connect(analyser);
  audioSource = node;
  usingMic = true;
}

function bandEnergy(start, end) {
  if (!freqData) return 0;
  let sum = 0;
  let n = 0;
  const last = Math.min(end, freqData.length);
  for (let i = start; i < last; i++) {
    sum += freqData[i];
    n++;
  }
  return n ? sum / n / 255 : 0;
}

function detectBeat(bass, dt) {
  const rise = bass - bassSmooth;
  bassSmooth += (bass - bassSmooth) * Math.min(1, dt * 6);
  beatHold = Math.max(0, beatHold - dt);
  if (rise > 0.12 && bass > 0.42 && beatHold <= 0) {
    beatHold = 0.18;
    return true;
  }
  return false;
}

function drawSprite(item, cx, cy, size, energy, time) {
  const { entry, phase, speed, scaleBias, flashBias } = item;
  const frameCount = entry.frames.length;
  const frameIdx = Math.floor(time * (6 + speed * 8) + phase * 3) % frameCount;
  const key = entry.frames[Math.abs(frameIdx) % frameCount];
  const rect = entry.frameRects[key];
  if (!rect) return;

  const bounce = Math.sin(time * (4 + speed * 5) + phase) * energy * 10;
  const scale = size * scaleBias * (1 + energy * 0.55);
  const flash = 0.55 + energy * 0.55 + Math.sin(time * 20 + flashBias) * energy * 0.15;

  const aspect = rect.w / Math.max(1, rect.h);
  let dw = scale;
  let dh = scale;
  if (aspect >= 1) dh = scale / aspect;
  else dw = scale * aspect;

  ctx.save();
  ctx.globalAlpha = Math.min(1, flash);
  if (energy > 0.55) ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(
    entry.image,
    rect.x,
    rect.y,
    rect.w,
    rect.h,
    Math.round(cx - dw / 2),
    Math.round(cy - dh / 2 - bounce),
    Math.round(dw),
    Math.round(dh),
  );
  ctx.restore();
}

function drawInterlude(panel, energy, time, beatPulse) {
  const { x, y, w, h } = panel;
  const cx = x + w / 2;
  const cy = y + h * 0.42;
  const pulse = 1 + energy * 0.45 + beatPulse * 0.25;
  const radius = Math.min(w, h) * 0.18 * pulse;

  // Soft vignette
  const g = ctx.createRadialGradient(cx, cy, radius * 0.2, cx, cy, radius * 2.4);
  g.addColorStop(0, "rgba(220, 255, 160, 0.22)");
  g.addColorStop(0.45, "rgba(120, 180, 60, 0.08)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);

  // Outer pin ring
  const pins = 28;
  for (let i = 0; i < pins; i++) {
    const a = (i / pins) * Math.PI * 2 + time * 0.4;
    const rr = radius * (1.55 + Math.sin(time * 6 + i) * 0.04 * energy);
    const px = cx + Math.cos(a) * rr;
    const py = cy + Math.sin(a) * rr;
    ctx.fillStyle = `rgba(230, 255, 120, ${0.35 + energy * 0.5})`;
    ctx.fillRect(Math.round(px - 1), Math.round(py - 1), 2, 2);
  }

  // Jagged energy ring
  ctx.beginPath();
  const jagged = 48;
  for (let i = 0; i <= jagged; i++) {
    const t = i / jagged;
    const a = t * Math.PI * 2;
    const jag = 1 + Math.sin(a * 9 + time * 8) * 0.12 * (0.4 + energy);
    const rr = radius * (1.15 + beatPulse * 0.08) * jag;
    const px = cx + Math.cos(a) * rr;
    const py = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.strokeStyle = `rgba(190, 255, 80, ${0.55 + energy * 0.4})`;
  ctx.lineWidth = 2 + energy * 2;
  ctx.stroke();

  // Core orb
  const core = ctx.createRadialGradient(
    cx - radius * 0.15,
    cy - radius * 0.2,
    radius * 0.05,
    cx,
    cy,
    radius,
  );
  core.addColorStop(0, "#ffffff");
  core.addColorStop(0.25, "#d8ffe0");
  core.addColorStop(0.55, "#7ad0ff");
  core.addColorStop(1, "rgba(20, 40, 80, 0.1)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // Draw a couple of energy-orb / fireGlobe frames around the core if available
  const accent = spritePool.find((s) => s.name === "energy-orb") ||
    spritePool.find((s) => s.name === "fireGlobe") ||
    spritePool.find((s) => s.name === "purpleOrb");
  if (accent) {
    const item = {
      entry: accent,
      phase: 0,
      speed: 1,
      scaleBias: 1,
      flashBias: 0,
    };
    drawSprite(item, cx, cy, radius * 0.9, energy, time);
  }

  // INTERLUDE label
  const labelSize = Math.max(10, Math.min(22, w * 0.11));
  ctx.save();
  ctx.font = `${labelSize}px athenaFont, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = `rgba(220, 255, 120, ${0.75 + energy * 0.25})`;
  ctx.shadowColor = "rgba(180, 255, 80, 0.55)";
  ctx.shadowBlur = 8 + energy * 12;
  ctx.fillText("INTERLUDE", cx, y + h * 0.78);
  ctx.shadowBlur = 0;
  ctx.font = `${Math.max(8, labelSize * 0.45)}px athenaFont, monospace`;
  ctx.fillStyle = "rgba(180, 200, 140, 0.55)";
  ctx.fillText("SPRITEX", cx, y + h * 0.78 + labelSize * 0.85);
  ctx.restore();
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.floor(window.innerWidth));
  const h = Math.max(1, Math.floor(window.innerHeight));
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  layoutPanels();
  resizeNyeFx();
}

function frame(ts) {
  raf = requestAnimationFrame(frame);
  const time = ts * 0.001;
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) * 0.001) : 0.016;
  lastTs = ts;

  if (analyser && freqData) analyser.getByteFrequencyData(freqData);

  const bass = bandEnergy(0, 6);
  const mid = bandEnergy(8, 24);
  const beat = detectBeat(bass, dt);
  const beatPulse = beatHold / 0.18;

  if (beat) {
    shuffleSeed = (shuffleSeed * 1103515245 + 12345) >>> 0;
    flipUntil = time + 0.22;
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i];
      if (p.isInterlude) continue;
      if (i % 2 === shuffleSeed % 2) {
        p.sprites = pickSprites(p.sprites.length || 8, shuffleSeed + i * 17);
        p.flip = 1;
      }
    }
  }

  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  ctx.fillStyle = "#050508";
  ctx.fillRect(0, 0, w, h);

  // subtle scan atmosphere
  ctx.fillStyle = "rgba(40, 60, 20, 0.08)";
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 1);
  }

  for (const panel of panels) {
    const energy = analyser
      ? bandEnergy(panel.bandStart, panel.bandEnd)
      : 0.15 + 0.1 * Math.sin(time * 2 + panel.x);
    panel.energy += (energy - panel.energy) * Math.min(1, dt * 10);
    if (panel.flip > 0) panel.flip = Math.max(0, panel.flip - dt * 4);

    const flash = panel.energy;
    const lit = shade(panel.color, 1 + flash * 0.35);
    ctx.fillStyle = lit;
    ctx.fillRect(
      Math.round(panel.x),
      Math.round(panel.y),
      Math.round(panel.w),
      Math.round(panel.h),
    );

    // Inner edge
    ctx.strokeStyle = `rgba(255,255,255,${0.04 + flash * 0.08})`;
    ctx.strokeRect(
      Math.round(panel.x) + 0.5,
      Math.round(panel.y) + 0.5,
      Math.round(panel.w) - 1,
      Math.round(panel.h) - 1,
    );

    if (panel.isInterlude) {
      drawInterlude(panel, Math.max(panel.energy, bass), time, beatPulse);
      continue;
    }

    const cols = panel.sprites.length >= 12 ? 6 : panel.sprites.length > 8 ? 5 : 4;
    const rows = Math.ceil(panel.sprites.length / cols);
    const padX = panel.w * 0.08;
    const padY = panel.h * 0.18;
    const cellW = (panel.w - padX * 2) / cols;
    const cellH = (panel.h - padY * 2) / rows;
    const spriteSize = Math.min(cellW, cellH) * (0.78 + panel.energy * 0.12);

    // Flip wipe on beat reshuffle
    if (panel.flip > 0) {
      ctx.save();
      ctx.beginPath();
      const wipe = panel.w * (1 - panel.flip);
      ctx.rect(panel.x, panel.y, wipe, panel.h);
      ctx.clip();
    }

    for (let i = 0; i < panel.sprites.length; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const cx = panel.x + padX + cellW * (c + 0.5);
      const cy = panel.y + padY + cellH * (r + 0.5);
      drawSprite(panel.sprites[i], cx, cy, spriteSize, panel.energy, time);
    }

    if (panel.flip > 0) ctx.restore();

    // Frequency bar footer
    const barH = Math.max(2, panel.h * 0.035 * (0.2 + panel.energy));
    ctx.fillStyle = `rgba(220, 255, 120, ${0.15 + panel.energy * 0.5})`;
    ctx.fillRect(
      panel.x,
      panel.y + panel.h - barH,
      panel.w * (0.2 + panel.energy * 0.8),
      barH,
    );
  }

  // Corner meter — nudge up when the NYE lower-third is on so it stays readable
  if (analyser) {
    const meterBase = nyeName ? h * 0.67 - 10 : h - 10;
    ctx.fillStyle = "rgba(215, 240, 106, 0.35)";
    ctx.fillRect(10, meterBase - mid * 40, 4, mid * 40);
    ctx.fillStyle = "rgba(120, 200, 255, 0.45)";
    ctx.fillRect(16, meterBase - bass * 48, 4, bass * 48);
  }

  updateNye(dt, bass, beat, beatPulse, time);

  void flipUntil;
}

function shade(hex, factor) {
  const n = hex.replace("#", "");
  const r = Math.min(255, Math.round(parseInt(n.slice(0, 2), 16) * factor));
  const g = Math.min(255, Math.round(parseInt(n.slice(2, 4), 16) * factor));
  const b = Math.min(255, Math.round(parseInt(n.slice(4, 6), 16) * factor));
  return `rgb(${r},${g},${b})`;
}

async function enterSession(mode, file) {
  if (!spritePool.length) {
    setStatus("Sprites still loading…");
    return;
  }
  btnStart.disabled = true;
  setStatus(mode === "mic" ? "Opening microphone…" : "Starting audio…");
  // Reveal the visualizer immediately so autoplay stalls don't blank the UI.
  started = true;
  gate.hidden = true;
  hud.hidden = false;
  if (!raf) raf = requestAnimationFrame(frame);
  try {
    if (mode === "mic") await playMic();
    else if (mode === "file" && file) await playFile(file);
    else await playDefaultTrack();
    setStatus("");
  } catch (err) {
    console.error(err);
    setStatus(String(err && err.message ? err.message : err));
    // Keep the grid running; user can retry via File / Mic.
    btnStart.disabled = false;
  }
}

function onFiles(files) {
  const file = files && files[0];
  if (!file) return;
  enterSession("file", file);
}

btnStart.addEventListener("click", () => enterSession("default"));
btnMicGate.addEventListener("click", () => enterSession("mic"));
btnMic.addEventListener("click", () => enterSession("mic"));
btnFile.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => onFiles(fileInput.files));

btnFs.addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) {
      await (document.documentElement.requestFullscreen?.() ||
        canvas.requestFullscreen?.());
    } else {
      await document.exitFullscreen?.();
    }
  } catch (err) {
    console.warn(err);
  }
});

window.addEventListener("dragenter", (e) => {
  e.preventDefault();
  document.body.classList.add("dragging");
});
window.addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("dragging");
});
window.addEventListener("dragleave", () => {
  document.body.classList.remove("dragging");
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  onFiles(e.dataTransfer && e.dataTransfer.files);
});

window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 120));

// Idle preview animation before start (no audio).
function idlePreview() {
  if (started) return;
  if (!raf) raf = requestAnimationFrame(frame);
}

initNyeBanner();
resize();
loadPack()
  .then(() => {
    layoutPanels();
    idlePreview();
    btnStart.disabled = false;
  })
  .catch((err) => {
    console.error(err);
    setStatus("Sprite load failed: " + (err.message || err));
  });
