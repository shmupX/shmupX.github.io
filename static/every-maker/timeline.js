// every maker's timeline: a clock that turns a production (subtitles, timed
// events, a tempo map) into ordinary DOM events, so anything on the page can
// listen and react — a Svelte 5 component, a CSS rule, a plain script.
//
// No dependencies and no build step: other pages can import this file as it
// is (`import { Timeline } from "/every-maker/timeline.js"`). The every maker
// app bundles its Svelte UI separately and loads this one copy at runtime.
//
// What fires, on the timeline itself and mirrored onto `document` with an
// "em:" prefix (so `document.addEventListener("em:beat", …)` needs no import):
//
//   time       every frame while playing, and on seek
//              { time, duration, progress, beat, bar, beatInBar, bpm }
//   step       each subdivision of a beat (16ths by default)
//              { step, beat, bar, beatInBar, stepInBeat, time, bpm }
//   beat       each beat              { beat, bar, beatInBar, time, bpm }
//   bar        each downbeat          { bar, beat, time, bpm }
//   tempo      the BPM changed        { bpm, band, previousBand, time }
//   BPM<n>     the BPM entered a 10-BPM band: 124 BPM fires "BPM12"
//   cueenter / cueexit   a subtitle cue started or ended   { cue, time }
//   subtitle   the visible subtitle changed  { text, who, cues, time }
//   <type>     each production event at its time, named by its own `type`
//              ("drop", "flash", …), detail = the event object plus { time }
//   event      the same production events, under one name
//   play / pause / seek / end
//
// Playback fires everything it passes, in order. A seek (or a jump of more
// than a second, as after a backgrounded tab) does not replay one-shot events;
// it fires "seek", then brings subtitle, tempo and time state up to date. So
// state that matters after scrubbing should be worked out from the time (see
// eventsBefore()), and the one-shots kept for flashes and sounds.
//
// The page root also gets CSS custom properties every frame, for styles that
// move with the music without any script:
//   --em-time  --em-beat  --em-beat-phase (0→1 across each beat)
//   --em-bar-phase  --em-bpm   and  data-em-playing="true|false"

export const EVENT_PREFIX = "em:";

/** Width of a BPM band: 120–129.99 BPM is band 12. */
export const BAND_SIZE = 10;

/** Past this many seconds in one frame, a forward move counts as a seek. */
const MAX_FRAME_JUMP = 1;

/**
 * @typedef {{ at: number, bpm: number }} TempoPoint
 * @typedef {{ id?: string, start: number, end: number, text: string, who?: string }} Cue
 * @typedef {{ at: number, type: string, [key: string]: unknown }} TimedEvent
 * @typedef {{
 *   duration?: number,
 *   tempo?: TempoPoint[] | number,
 *   offset?: number,
 *   beatsPerBar?: number,
 *   stepsPerBeat?: number,
 *   cues?: Cue[],
 *   events?: TimedEvent[],
 *   loop?: boolean,
 * }} Production
 */

export class Timeline extends EventTarget {
  /**
   * @param {Production} production
   * @param {{ target?: EventTarget | null, root?: HTMLElement | null, clock?: () => number }} [options]
   *   target: where "em:" copies go (default `document`, null for none).
   *   root: element that gets the CSS properties (default <html>, null for none).
   *   clock: seconds from any steady source (default performance.now()).
   */
  constructor(production = {}, options = {}) {
    super();
    const doc = globalThis.document;
    this.target = options.target !== undefined ? options.target : doc ?? null;
    this.root = options.root !== undefined ? options.root : doc?.documentElement ?? null;
    this._clock = options.clock ?? defaultClock;
    this._raf = null;
    this._playing = false;
    this._media = null;
    this.load(production);
  }

  /** Replace the production and rewind to 0 without firing one-shots. */
  load(production = {}) {
    this.production = production;
    this.offset = production.offset ?? 0;
    this.beatsPerBar = production.beatsPerBar ?? 4;
    this.stepsPerBeat = production.stepsPerBeat ?? 4;
    this.loop = Boolean(production.loop);
    this._segments = buildTempo(production.tempo ?? 120, this.offset);
    this.cues = [...(production.cues ?? [])]
      .map((c, i) => ({ id: c.id ?? `cue${i}`, ...c }))
      .sort((a, b) => a.start - b.start);
    this.events = [...(production.events ?? [])].sort((a, b) => a.at - b.at);
    this.duration = production.duration ??
      Math.max(0, ...this.cues.map((c) => c.end), ...this.events.map((e) => e.at));
    if (this._playing) this.pause();
    this._t = 0;
    this._active = new Set();
    this._band = null;
    this._step = null;
    this._sync(0, { announce: false });
    return this;
  }

  // ------------------------------------------------------------- tempo math

  /** Beats since beat 0 (the time `offset`), fractional; negative before it. */
  beatAt(t) {
    const segs = this._segments;
    let s = segs[0];
    for (const seg of segs) {
      if (seg.at > t) break;
      s = seg;
    }
    return s.beat + (t - s.at) * s.bpm / 60;
  }

  /** The time a (fractional) beat lands on — the inverse of beatAt(). */
  timeAtBeat(beat) {
    const segs = this._segments;
    let s = segs[0];
    for (const seg of segs) {
      if (seg.beat > beat) break;
      s = seg;
    }
    return s.at + (beat - s.beat) * 60 / s.bpm;
  }

  /** The BPM in force at time t. */
  bpmAt(t) {
    let bpm = this._segments[0].bpm;
    for (const seg of this._segments) {
      if (seg.at > t) break;
      bpm = seg.bpm;
    }
    return bpm;
  }

  /** The subdivision step at time t (16ths by default), fractional. */
  stepAt(t) {
    return this.beatAt(t) * this.stepsPerBeat;
  }

  timeAtStep(step) {
    return this.timeAtBeat(step / this.stepsPerBeat);
  }

  /** Cues showing at time t. */
  cuesAt(t) {
    return this.cues.filter((c) => c.start <= t && t < c.end);
  }

  /** Production events at or before t, in order: for rebuilding state after a seek. */
  eventsBefore(t, type) {
    return this.events.filter((e) => e.at <= t && (type === undefined || e.type === type));
  }

  // --------------------------------------------------------------- playback

  get time() {
    if (this._media) return this._media.currentTime;
    if (!this._playing) return this._t;
    return this._base.time + (this._clock() - this._base.clock);
  }

  get playing() {
    return this._playing;
  }

  get progress() {
    return this.duration > 0 ? Math.min(1, this._t / this.duration) : 0;
  }

  play() {
    if (this._playing) return this;
    if (this.duration > 0 && this._t >= this.duration) this.seek(0);
    this._playing = true;
    this._base = { time: this._t, clock: this._clock() };
    if (this._media) this._media.play?.();
    this._emit("play", { time: this._t });
    this._schedule();
    return this;
  }

  pause() {
    if (!this._playing) return this;
    this.advance(this.time);
    this._playing = false;
    if (this._media) this._media.pause?.();
    this._cancel();
    this._emit("pause", { time: this._t });
    this._writeRoot();
    return this;
  }

  toggle() {
    return this._playing ? this.pause() : this.play();
  }

  /** Jump to t. Brings state up to date; does not replay one-shot events. */
  seek(t) {
    const to = clamp(t, 0, this.duration || Infinity);
    const from = this._t;
    if (this._media) this._media.currentTime = to;
    if (this._playing) this._base = { time: to, clock: this._clock() };
    this._emit("seek", { time: to, from });
    this._sync(to, { announce: true });
    return this;
  }

  /**
   * Swap the clock (seconds from any steady source — an AudioContext's
   * currentTime keeps scheduled sound and pictures in step) without a jump.
   */
  setClock(clock) {
    const now = this.time;
    this._clock = clock;
    if (this._playing) this._base = { time: now, clock: this._clock() };
    return this;
  }

  /**
   * Follow an <audio> or <video> element: its currentTime becomes the clock,
   * and play / pause / seek drive it. Pass null to detach.
   */
  attachMedia(media) {
    this._media = media;
    if (media) {
      media.addEventListener("seeked", () => {
        if (Math.abs(media.currentTime - this._t) > 0.05) this._sync(media.currentTime, { announce: true });
      });
      media.addEventListener("ended", () => this._finish());
    }
    return this;
  }

  /**
   * Fire a live event now, through the same channels as the production's own
   * (a tap in the asset library, a performer's cue). Marked `live: true`.
   */
  emit(type, detail = {}) {
    if (RESERVED.has(type)) throw new RangeError(`"${type}" is fired by the timeline itself`);
    this._emit(type, { ...detail, time: this._t, live: true });
    return this;
  }

  /** Listen with the detail as the first argument; returns an unsubscribe. */
  on(type, fn) {
    const name = typeof type === "number" ? `BPM${type}` : type;
    const handler = (e) => fn(e.detail, e);
    this.addEventListener(name, handler);
    return () => this.removeEventListener(name, handler);
  }

  /**
   * Move to time t. Forward by up to a second fires every step, beat, bar,
   * cue and production event passed on the way, in time order; anything else
   * is treated as a seek. The animation loop calls this; tests and offline
   * renderers can call it directly.
   */
  advance(t) {
    const prev = this._t;
    if (t < prev || t - prev > MAX_FRAME_JUMP) {
      this._emit("seek", { time: t, from: prev });
      this._sync(t, { announce: true });
      return this;
    }
    this._t = t;

    // Every boundary crossed in (prev, t], merged into one ordered list so a
    // listener sees "beat" before the "drop" that lands on it.
    const marks = [];
    const firstStep = Math.floor(this.stepAt(prev)) + 1;
    const lastStep = Math.floor(this.stepAt(t));
    for (let s = firstStep; s <= lastStep; s++) {
      if (s < 0) continue;
      marks.push({ at: this.timeAtStep(s), order: 0, step: s });
    }
    for (const e of this.events) {
      if (e.at > prev && e.at <= t) marks.push({ at: e.at, order: 2, event: e });
    }
    for (const c of this.cues) {
      if (c.start > prev && c.start <= t) marks.push({ at: c.start, order: 1, cue: c });
      if (c.end > prev && c.end <= t) marks.push({ at: c.end, order: 1, cue: c });
    }
    for (const seg of this._segments) {
      if (seg.at > prev && seg.at <= t) marks.push({ at: seg.at, order: 0.5, tempo: true });
    }
    marks.sort((a, b) => a.at - b.at || a.order - b.order);

    for (const m of marks) {
      if (m.step !== undefined) this._fireStep(m.step, m.at);
      else if (m.tempo) this._checkTempo(m.at);
      else if (m.cue) this._checkCues(m.at);
      else this._fireEvent(m.event);
    }
    this._checkCues(t);
    this._checkTempo(t);
    this._emitTime(t);

    if (this.duration > 0 && t >= this.duration) this._finish();
    return this;
  }

  // -------------------------------------------------------------- internals

  _finish() {
    if (this.loop && this.duration > 0) {
      this._emit("end", { time: this.duration, loop: true });
      this.seek(0);
      return;
    }
    this._t = this.duration;
    const was = this._playing;
    this._playing = false;
    this._cancel();
    if (was) this._emit("end", { time: this._t });
    this._writeRoot();
  }

  /** Bring state to t: subtitles, tempo, the step counter, the clock face. */
  _sync(t, { announce }) {
    this._t = t;
    this._step = Math.floor(this.stepAt(t));
    if (announce) {
      this._checkCues(t);
      this._checkTempo(t);
      this._emitTime(t);
    } else {
      this._active = new Set(this.cuesAt(t).map((c) => c.id));
      this._band = bandOf(this.bpmAt(t));
      this._writeRoot();
    }
  }

  _fireStep(step, at) {
    this._step = step;
    const bpm = this.bpmAt(at);
    const beat = Math.floor(step / this.stepsPerBeat);
    const stepInBeat = step - beat * this.stepsPerBeat;
    const bar = Math.floor(beat / this.beatsPerBar);
    const beatInBar = beat - bar * this.beatsPerBar;
    this._emit("step", { step, beat, bar, beatInBar, stepInBeat, time: at, bpm });
    if (stepInBeat === 0) {
      this._emit("beat", { beat, bar, beatInBar, time: at, bpm });
      if (beatInBar === 0) this._emit("bar", { bar, beat, time: at, bpm });
    }
  }

  _fireEvent(e) {
    const detail = { ...e, time: e.at };
    this._emit("event", detail);
    if (e.type && !RESERVED.has(e.type)) this._emit(e.type, detail);
  }

  _checkCues(t) {
    const now = this.cuesAt(t);
    const ids = new Set(now.map((c) => c.id));
    let changed = false;
    for (const c of this.cues) {
      if (this._active.has(c.id) && !ids.has(c.id)) {
        this._emit("cueexit", { cue: c, time: t });
        changed = true;
      }
    }
    for (const c of now) {
      if (!this._active.has(c.id)) {
        this._emit("cueenter", { cue: c, time: t });
        changed = true;
      }
    }
    this._active = ids;
    if (changed) {
      const last = now[now.length - 1];
      this._emit("subtitle", {
        text: now.map((c) => c.text).join("\n"),
        who: last?.who ?? "",
        cues: now,
        time: t,
      });
    }
  }

  _checkTempo(t) {
    const bpm = this.bpmAt(t);
    const band = bandOf(bpm);
    if (band === this._band) return;
    const previousBand = this._band;
    this._band = band;
    this._emit("tempo", { bpm, band, previousBand, time: t });
    this._emit(`BPM${band}`, { bpm, band, previousBand, time: t });
  }

  _emitTime(t) {
    const beat = this.beatAt(t);
    const whole = Math.floor(beat);
    const bar = Math.floor(whole / this.beatsPerBar);
    this._emit("time", {
      time: t,
      duration: this.duration,
      progress: this.duration > 0 ? Math.min(1, t / this.duration) : 0,
      beat,
      bar,
      beatInBar: whole - bar * this.beatsPerBar,
      bpm: this.bpmAt(t),
    });
    this._writeRoot();
  }

  _writeRoot() {
    const root = this.root;
    if (!root?.style) return;
    const t = this._t;
    const beat = this.beatAt(t);
    const bars = beat / this.beatsPerBar;
    root.style.setProperty("--em-time", t.toFixed(3));
    root.style.setProperty("--em-beat", beat.toFixed(3));
    root.style.setProperty("--em-beat-phase", fract(beat).toFixed(3));
    root.style.setProperty("--em-bar-phase", fract(bars).toFixed(3));
    root.style.setProperty("--em-bpm", String(this.bpmAt(t)));
    root.dataset.emPlaying = String(this._playing);
  }

  _emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
    this.target?.dispatchEvent(new CustomEvent(EVENT_PREFIX + type, { detail }));
  }

  _schedule() {
    const frame = () => {
      if (!this._playing) return;
      this.advance(this.time);
      if (this._playing) this._raf = requestFrame(frame);
    };
    this._raf = requestFrame(frame);
  }

  _cancel() {
    if (this._raf !== null) cancelFrame(this._raf);
    this._raf = null;
  }
}

/** Event names a production event can't take, so it can't fake playback. */
const RESERVED = new Set([
  "time", "step", "beat", "bar", "tempo", "cueenter", "cueexit", "subtitle",
  "event", "play", "pause", "seek", "end",
]);

/**
 * Parse WebVTT into cues. A cue's first line may name its speaker as
 * `<v NAME>text` (the WebVTT voice tag) or `NAME: text` in capitals.
 * @param {string} text
 * @returns {Cue[]}
 */
export function parseVTT(text) {
  const cues = [];
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.trim() !== "");
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at === -1) continue;
    const [a, b] = lines[at].split("-->").map((s) => s.trim().split(/\s+/)[0]);
    const body = lines.slice(at + 1).join("\n");
    let who = "";
    let words = body;
    const voice = body.match(/^<v(?:\.[^ >]+)?\s+([^>]+)>([\s\S]*)$/);
    const named = body.match(/^([A-Z0-9_ ]{2,24}):\s+([\s\S]*)$/);
    if (voice) [who, words] = [voice[1].trim(), voice[2]];
    else if (named) [who, words] = [named[1].trim(), named[2]];
    cues.push({
      id: at > 0 ? lines[0].trim() : `cue${cues.length}`,
      start: vttTime(a),
      end: vttTime(b),
      text: words.replace(/<\/?v[^>]*>/g, "").trim(),
      who,
    });
  }
  return cues;
}

function vttTime(s) {
  const parts = s.split(":").map(Number);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function buildTempo(tempo, offset) {
  const points = typeof tempo === "number" ? [{ at: offset, bpm: tempo }] : [...tempo];
  if (!points.length) points.push({ at: offset, bpm: 120 });
  points.sort((a, b) => a.at - b.at);
  points[0] = { ...points[0], at: Math.min(points[0].at, offset) };
  // Beat 0 is at `offset`: count the first segment's beats from there.
  const segs = [];
  let beat = (points[0].at - offset) * points[0].bpm / 60;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i > 0) {
      const prev = points[i - 1];
      beat += (p.at - prev.at) * prev.bpm / 60;
    }
    if (!(p.bpm > 0)) throw new RangeError(`tempo point ${i} needs a positive bpm`);
    segs.push({ at: p.at, bpm: p.bpm, beat });
  }
  return segs;
}

function bandOf(bpm) {
  return Math.floor(bpm / BAND_SIZE);
}

function fract(n) {
  return n - Math.floor(n);
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

function defaultClock() {
  return (globalThis.performance?.now() ?? Date.now()) / 1000;
}

function requestFrame(fn) {
  return globalThis.requestAnimationFrame ? requestAnimationFrame(fn) : setTimeout(fn, 16);
}

function cancelFrame(id) {
  if (globalThis.cancelAnimationFrame) cancelAnimationFrame(id);
  else clearTimeout(id);
}
