// MV Creator live sources: play from what the device is hearing, not only a
// file.
//
// A browser page can't read another app's sound by itself. What it can do:
//
//   DEVICE AUDIO  getDisplayMedia({ audio }): the browser asks which tab,
//                 window or screen to share and offers "share audio". Chrome
//                 and Edge on a computer share a tab's sound everywhere, and
//                 the whole computer's sound when sharing the entire screen
//                 on Windows and ChromeOS (and recent macOS). Phones and
//                 Safari don't offer it, and Firefox shares no sound.
//   INPUT         getUserMedia({ audio: { deviceId } }): a microphone, or any
//                 input the computer lists. A loopback input (Stereo Mix on
//                 Windows, BlackHole or Loopback on a Mac, a USB mixer) is
//                 the device's own output, so this is how to take it where
//                 DEVICE AUDIO isn't offered. On a phone it is the mic.
//
// LiveEar listens to a live stream as it plays: loudness, onsets, a tempo
// from the last 8 seconds, and kick / snare / hat hits, so the triggers and
// the AUDIO PARTY run on live sound the way they run on a loaded track.

import { liveTempo } from "./triggers.js";

const RATE = 100; // frames a second, as triggers.js analyse() uses

/** What this browser can do, for the panel's labels. */
export function liveSupport() {
  const md = globalThis.navigator?.mediaDevices;
  const ua = globalThis.navigator?.userAgent ?? "";
  const phone = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
  const el = globalThis.HTMLMediaElement?.prototype;
  return {
    display: !!md?.getDisplayMedia && !phone,
    input: !!md?.getUserMedia,
    phone,
    firefox: /Firefox\//.test(ua),
    safari: /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua),
    sink: !!(el && "setSinkId" in el) || !!md?.selectAudioOutput,
    pickSink: !!md?.selectAudioOutput,
  };
}

/** The computer's sound (a tab, window or screen, with its audio). */
export async function captureDeviceAudio() {
  const md = navigator.mediaDevices;
  if (!md?.getDisplayMedia) throw new Error("This browser can't share its sound with a page. Use INPUT, or Chrome or Edge on a computer.");
  // Chrome asks for video with it; the picture is dropped straight away.
  const stream = await md.getDisplayMedia({
    video: true,
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    systemAudio: "include",
    selfBrowserSurface: "exclude",
    preferCurrentTab: false,
  });
  const tracks = stream.getAudioTracks();
  stream.getVideoTracks().forEach((v) => {
    v.stop();
    stream.removeTrack(v);
  });
  if (!tracks.length) {
    throw new Error("No sound came with that. Share again and turn on \"Share tab audio\" (or \"Share system audio\").");
  }
  return { stream, kind: "device", label: tracks[0].label || "Device audio" };
}

/** An input: a microphone or a loopback device (deviceId "" for the default). */
export async function captureInput(deviceId = "") {
  const md = navigator.mediaDevices;
  if (!md?.getUserMedia) throw new Error("This browser can't open an audio input.");
  const stream = await md.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      // Music, not a call: keep the sound as it is.
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  const track = stream.getAudioTracks()[0];
  return { stream, kind: "input", label: track?.label || "Microphone", deviceId: track?.getSettings?.().deviceId || deviceId };
}

/** Audio inputs and outputs. Names show once the page has opened one input. */
export async function listDevices() {
  const md = navigator.mediaDevices;
  if (!md?.enumerateDevices) return { inputs: [], outputs: [] };
  const all = await md.enumerateDevices().catch(() => []);
  const name = (d, i, what) => d.label || (d.deviceId === "default" ? `Default ${what}` : `${what} ${i + 1}`);
  const inputs = all.filter((d) => d.kind === "audioinput").map((d, i) => ({ id: d.deviceId, label: name(d, i, "input"), loopback: isLoopback(d.label) }));
  const outputs = all.filter((d) => d.kind === "audiooutput").map((d, i) => ({ id: d.deviceId, label: name(d, i, "output") }));
  return { inputs, outputs };
}

/** Inputs that carry the computer's own sound back in. */
export function isLoopback(label = "") {
  return /stereo mix|what u hear|wave out|loopback|blackhole|soundflower|vb-?audio|cable output|voicemeeter|monitor of/i.test(label);
}

/**
 * Send what the page plays to another output. Takes the <audio> element and
 * the AudioContext (sound routed through the context needs both). Returns
 * the device id used.
 */
export async function setOutput(audio, ctx, deviceId) {
  const md = navigator.mediaDevices;
  let id = deviceId;
  if (id === "pick" && md?.selectAudioOutput) id = (await md.selectAudioOutput()).deviceId;
  if (audio?.setSinkId) await audio.setSinkId(id || "");
  if (ctx?.setSinkId) await ctx.setSinkId(id || "").catch(() => {});
  return id || "";
}

export function stopStream(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}

/**
 * Listens to a live MediaStream through ctx. Call tick(time) once a frame.
 * Holds no sound output: what's being captured is already heard where it
 * plays, and playing it back would echo.
 */
export class LiveEar {
  /**
   * @param {AudioContext} ctx
   * @param {MediaStream} stream
   * @param {{ onHit?: (type: string, v: number) => void, onTempo?: (t: {bpm: number, offset: number}) => void }} hooks
   */
  constructor(ctx, stream, hooks = {}) {
    this.ctx = ctx;
    this.hooks = hooks;
    this.source = ctx.createMediaStreamSource(stream);
    // Wide analyser for loudness and the drums.
    this.ana = ctx.createAnalyser();
    this.ana.fftSize = 2048;
    this.ana.smoothingTimeConstant = 0;
    this.source.connect(this.ana);
    // The AUDIO PARTY's 16 bars, as audio-party-vue reads them.
    this.party = ctx.createAnalyser();
    this.party.fftSize = 32;
    this.source.connect(this.party);
    // Browsers only run an analyser that leads somewhere: a silent gain.
    this.mute = ctx.createGain();
    this.mute.gain.value = 0;
    this.ana.connect(this.mute).connect(ctx.destination);

    this.wave = new Float32Array(this.ana.fftSize);
    this.freq = new Uint8Array(this.ana.frequencyBinCount);
    this.prevBands = new Float32Array(3);
    this.hist = { kick: [], snare: [], hat: [] };
    this.lastHit = { kick: -1, snare: -1, hat: -1 };
    this.onset = new Float32Array(8 * RATE);
    this.onsetAt = 0; // frames written in all
    this.prevLog = 0;
    this.peak = 1e-4;
    this.level = 0; // 0..1 of the loudest recent moment
    this.bpm = 0;
    this.offset = 0; // a beat falls here (session seconds)
    this.lastFrame = -1;
    this.lastTempo = 0;
  }

  /** Bring the ear up to session time t (seconds). */
  tick(t) {
    const frame = Math.floor(t * RATE);
    if (frame <= this.lastFrame) return;
    const frames = Math.min(8, frame - this.lastFrame);
    this.lastFrame = frame;

    this.ana.getFloatTimeDomainData(this.wave);
    let sum = 0;
    for (let i = 0; i < this.wave.length; i++) sum += this.wave[i] * this.wave[i];
    const rms = Math.sqrt(sum / this.wave.length);
    // The loudest moment fades over ~20 s, so a quiet intro still moves.
    this.peak = Math.max(rms, this.peak * Math.pow(0.9997, frames), 1e-4);
    const target = rms / this.peak;
    this.level += (target - this.level) * 0.35;

    const l = Math.log1p(1000 * (rms / this.peak));
    const o = Math.max(0, l - this.prevLog);
    this.prevLog = l;
    for (let k = 0; k < frames; k++) {
      this.onset[this.onsetAt % this.onset.length] = k === frames - 1 ? o : 0;
      this.onsetAt++;
    }

    this._hits(t);
    if (t - this.lastTempo >= 2 && this.onsetAt >= 4 * RATE) {
      this.lastTempo = t;
      this._tempo(t);
    }
  }

  _hits(t) {
    this.ana.getByteFrequencyData(this.freq);
    const hz = this.ctx.sampleRate / this.ana.fftSize;
    const band = (lo, hi) => {
      let s = 0;
      const a = Math.max(1, Math.floor(lo / hz));
      const b = Math.min(this.freq.length - 1, Math.ceil(hi / hz));
      for (let i = a; i <= b; i++) s += this.freq[i];
      return s / Math.max(1, b - a + 1) / 255;
    };
    const now = [band(40, 140), band(1500, 5000), band(7000, 14000)];
    const names = ["kick", "snare", "hat"];
    const gap = { kick: 0.18, snare: 0.15, hat: 0.09 };
    for (let i = 0; i < 3; i++) {
      const flux = Math.max(0, now[i] - this.prevBands[i]);
      this.prevBands[i] = now[i];
      const h = this.hist[names[i]];
      h.push(flux);
      if (h.length > 60) h.shift();
      const mean = h.reduce((x, y) => x + y, 0) / h.length;
      const sd = Math.sqrt(h.reduce((x, y) => x + (y - mean) ** 2, 0) / h.length);
      const name = names[i];
      if (h.length > 20 && flux > mean + 2.2 * sd && flux > 0.04 && t - this.lastHit[name] > gap[name]) {
        this.lastHit[name] = t;
        this.hooks.onHit?.(name, Math.min(1, flux * 4));
      }
    }
  }

  _tempo(t) {
    const n = Math.min(this.onsetAt, this.onset.length);
    const curve = new Float32Array(n);
    const start = this.onsetAt - n; // frame number of curve[0]
    for (let i = 0; i < n; i++) curve[i] = this.onset[(start + i) % this.onset.length];
    const got = liveTempo(curve, this.bpm);
    if (!got.bpm || got.strength < 0.05) return;
    // Steady it: small wobbles keep the old tempo.
    this.bpm = this.bpm && Math.abs(got.bpm - this.bpm) < 3 ? this.bpm : got.bpm;
    this.offset = start / RATE + got.phase;
    this.hooks.onTempo?.({ bpm: this.bpm, offset: this.offset, at: t });
  }

  close() {
    try {
      this.source.disconnect();
      this.ana.disconnect();
      this.party.disconnect();
      this.mute.disconnect();
    } catch { /* already gone */ }
  }
}
