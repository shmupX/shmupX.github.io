// S0's soundtrack: a four-voice chip loop synthesised with Web Audio, so the
// page ships no audio file and the music can't drift from the pictures.
//
// The timeline runs on this AudioContext's clock while sound is on
// (timeline.setClock), so a step's song time maps onto audio time exactly and
// notes are scheduled a little ahead instead of fired late from a frame.
// A future production with a real track would attach an <audio> element to
// the timeline instead (timeline.attachMedia) and skip this.

const LOOKAHEAD = 0.15;

// Am F C G, one chord a bar.
const ROOTS = [45, 41, 48, 43];
const CHORDS = [
  [57, 60, 64],
  [53, 57, 60],
  [60, 64, 67],
  [55, 59, 62],
];

export class Chip {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.next = null;
  }

  get on() {
    return this.ctx?.state === "running";
  }

  /** Create or resume the context. Call from a tap: browsers need a gesture. */
  async start() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      this.noise = makeNoise(this.ctx);
    }
    if (this.ctx.state !== "running") await this.ctx.resume();
    this.next = null;
    return this.on;
  }

  async stop() {
    this.next = null;
    if (this.ctx?.state === "running") await this.ctx.suspend();
  }

  /** Forget the step cursor: after a seek or a pause. */
  reset() {
    this.next = null;
  }

  /** Queue every step due in the next LOOKAHEAD seconds. Call each frame. */
  schedule(tl) {
    if (!this.on || !tl.playing) return;
    const t = tl.time;
    if (this.next === null) this.next = Math.ceil(tl.stepAt(t) - 1e-6);
    for (;;) {
      const at = tl.timeAtStep(this.next);
      if (at > t + LOOKAHEAD || at > tl.duration) break;
      if (at >= t - 0.02) this.step(this.next, this.ctx.currentTime + Math.max(0, at - t), at, tl);
      this.next++;
    }
  }

  step(step, when, songTime, tl) {
    const perBar = tl.stepsPerBeat * tl.beatsPerBar;
    const s = ((step % perBar) + perBar) % perBar;
    const bar = Math.floor(step / perBar);
    const chord = ((bar % 4) + 4) % 4;
    const beatLen = 60 / tl.bpmAt(songTime);
    const t = songTime;

    if (t < 2) return;
    const hats8 = s % 2 === 0;
    if (t < 4) {
      if (hats8) this.hat(when, 0.08);
      return;
    }
    if (t >= 37.7) {
      // Credits: bass and a soft hat, thinning out.
      if (s % 4 === 0) this.bass(ROOTS[chord], when, beatLen * 0.9, 0.14);
      if (s % 4 === 2) this.hat(when, 0.06);
      return;
    }
    if (t >= 34.28) {
      // Title card: four on the floor and a held chord.
      if (s % 4 === 0) this.kick(when);
      if (s === 0) this.stab(CHORDS[chord], when, beatLen * 3.5);
      if (s % 4 === 2) this.hat(when, 0.12);
      return;
    }
    if (t >= 24) {
      // Turbo: everything, plus a 16th-note arpeggio.
      if (s % 4 === 0) this.kick(when);
      if (s === 4 || s === 12) this.snare(when);
      this.hat(when, s % 2 ? 0.06 : 0.1);
      if (s % 2 === 1) this.bass(ROOTS[chord] + 12 * (s % 4 === 3 ? 1 : 0), when, beatLen * 0.4, 0.16);
      const notes = CHORDS[chord];
      this.lead(notes[s % 3] + 12, when, beatLen * 0.22);
      return;
    }
    if (s === 0 || s === 8 || (t >= 12 && s === 10)) this.kick(when);
    if (t >= 12 && (s === 4 || s === 12)) this.snare(when);
    if (hats8) this.hat(when, 0.09);
    if (s % 2 === 0) this.bass(ROOTS[chord], when, beatLen * 0.45, 0.15);
  }

  // ------------------------------------------------------------- one-shots

  blip(up = true) {
    if (!this.on) return;
    const o = this.osc("square", up ? 660 : 990);
    const g = this.env(this.ctx.currentTime, 0.09, 0.12);
    o.frequency.exponentialRampToValueAtTime(up ? 1320 : 440, this.ctx.currentTime + 0.08);
    o.connect(g);
    o.start();
    o.stop(this.ctx.currentTime + 0.14);
  }

  sweep() {
    if (!this.on) return;
    const now = this.ctx.currentTime;
    const o = this.osc("sawtooth", 110);
    o.frequency.exponentialRampToValueAtTime(880, now + 0.5);
    const g = this.env(now, 0.08, 0.6);
    o.connect(g);
    o.start(now);
    o.stop(now + 0.65);
  }

  crunch() {
    if (!this.on) return;
    const now = this.ctx.currentTime;
    const n = this.noiseSource();
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 600;
    const g = this.env(now, 0.25, 0.3);
    n.connect(f).connect(g);
    n.start(now);
    n.stop(now + 0.32);
  }

  // ---------------------------------------------------------------- voices

  kick(when) {
    const o = this.osc("sine", 150);
    o.frequency.setValueAtTime(150, when);
    o.frequency.exponentialRampToValueAtTime(42, when + 0.12);
    const g = this.env(when, 0.9, 0.22);
    o.connect(g);
    o.start(when);
    o.stop(when + 0.25);
  }

  snare(when) {
    const n = this.noiseSource();
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 1800;
    const g = this.env(when, 0.42, 0.14);
    n.connect(f).connect(g);
    n.start(when);
    n.stop(when + 0.16);
    const o = this.osc("triangle", 190);
    const g2 = this.env(when, 0.25, 0.07);
    o.connect(g2);
    o.start(when);
    o.stop(when + 0.08);
  }

  hat(when, level) {
    const n = this.noiseSource();
    const f = this.ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = 7000;
    const g = this.env(when, level, 0.04);
    n.connect(f).connect(g);
    n.start(when);
    n.stop(when + 0.06);
  }

  bass(midi, when, len, level) {
    const o = this.osc("square", freq(midi));
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 900;
    const g = this.env(when, level, len);
    o.connect(f).connect(g);
    o.start(when);
    o.stop(when + len + 0.02);
  }

  lead(midi, when, len) {
    const o = this.osc("square", freq(midi));
    const g = this.env(when, 0.06, len);
    o.connect(g);
    o.start(when);
    o.stop(when + len + 0.02);
  }

  stab(notes, when, len) {
    for (const m of notes) {
      const o = this.osc("sawtooth", freq(m));
      const f = this.ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(2400, when);
      f.frequency.exponentialRampToValueAtTime(500, when + len);
      const g = this.env(when, 0.07, len);
      o.connect(f).connect(g);
      o.start(when);
      o.stop(when + len + 0.02);
    }
  }

  // --------------------------------------------------------------- helpers

  osc(type, hz) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    return o;
  }

  noiseSource() {
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    return n;
  }

  /** A gain node wired to master: instant attack, exponential decay. */
  env(when, level, decay) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    g.connect(this.master);
    return g;
  }
}

function freq(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

function makeNoise(ctx) {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
