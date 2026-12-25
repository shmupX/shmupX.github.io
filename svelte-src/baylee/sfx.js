// Web Audio blips, nothing to load (the same idea as Digi Story's sfx.js).
// Audio starts on the first tap, as browsers ask.
let ctx = null;
let muted = false;

export function unlock() {
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
}

export function setMuted(m) {
  muted = m;
}

function tone(freq, endFreq, ms, type = "square", gain = 0.1, at = 0) {
  if (!ctx || muted || ctx.state !== "running") return;
  const t = ctx.currentTime + at;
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

function noise(ms, gain = 0.12) {
  if (!ctx || muted || ctx.state !== "running") return;
  const len = Math.floor((ctx.sampleRate * ms) / 1000);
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

// The birthday tune (public domain), as [note, beats].
const N = { G4: 392, A4: 440, B4: 494, C5: 523, D5: 587, E5: 659, F5: 698, G5: 784 };
const TUNE = [
  ["G4", 0.75], ["G4", 0.25], ["A4", 1], ["G4", 1], ["C5", 1], ["B4", 2],
  ["G4", 0.75], ["G4", 0.25], ["A4", 1], ["G4", 1], ["D5", 1], ["C5", 2],
  ["G4", 0.75], ["G4", 0.25], ["G5", 1], ["E5", 1], ["C5", 1], ["B4", 1], ["A4", 2],
  ["F5", 0.75], ["F5", 0.25], ["E5", 1], ["C5", 1], ["D5", 1], ["C5", 3],
];

export const sfx = {
  blow: () => noise(500, 0.08),
  whoosh: () => {
    tone(200, 1600, 900, "triangle", 0.08);
    noise(400, 0.05);
  },
  boom: () => {
    noise(380, 0.18);
    tone(160, 40, 500, "sine", 0.3);
  },
  pop: () => {
    noise(120, 0.1);
    tone(900 + Math.random() * 600, 200, 160, "square", 0.05);
  },
  tune: () => {
    let at = 0;
    const beat = 0.36;
    for (const [n, b] of TUNE) {
      tone(N[n], N[n], b * beat * 900, "square", 0.05, at);
      tone(N[n] / 2, N[n] / 2, b * beat * 900, "triangle", 0.06, at);
      at += b * beat;
    }
  },
};
