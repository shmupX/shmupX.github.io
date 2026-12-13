// Tiny Web Audio blips for hits, so nothing to load. The context starts on the
// first tap (browsers keep audio off until a person touches the page).

let ctx = null;
let muted = false;

export function unlock() {
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  }
  if (ctx.state === "suspended") ctx.resume();
}

export function setMuted(m) {
  muted = m;
}

function tone(freq, endFreq, ms, type = "square", gain = 0.12) {
  if (!ctx || muted || ctx.state !== "running") return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 1), t + ms / 1000);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + ms / 1000 + 0.02);
}

function noise(ms, gain = 0.15) {
  if (!ctx || muted || ctx.state !== "running") return;
  const len = Math.floor(ctx.sampleRate * ms / 1000);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = ctx.createBufferSource();
  const g = ctx.createGain();
  g.gain.value = gain;
  s.buffer = buf;
  s.connect(g).connect(ctx.destination);
  s.start();
}

export const sfx = {
  hit: () => {
    noise(90);
    tone(220, 60, 120);
  },
  whiff: () => tone(900, 300, 70, "triangle", 0.06),
  block: () => tone(520, 480, 60, "square", 0.08),
  ko: () => {
    noise(260, 0.2);
    tone(300, 40, 600, "sawtooth", 0.14);
  },
  win: () => {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, f, 140, "square", 0.08), i * 120));
  },
  tick: () => tone(1200, 1100, 25, "square", 0.03),
  // A kick drum and a hi-hat, for the alien story's drop.
  thump: () => tone(140, 40, 220, "sine", 0.4),
  hat: () => noise(30, 0.05),
};
