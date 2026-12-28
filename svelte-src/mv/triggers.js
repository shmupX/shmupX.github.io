// MV Creator triggers: events that place themselves.
//
// A trigger is a rule on the project (project.triggers). Each one is worked
// out into ordinary timeline events, so the stage, any page listening with
// mv.on(...) / em:<name>, and an exported production all see them the same
// way as events placed by hand. Three kinds:
//
//   word  — a word (or several, comma separated) said in a subtitle. Fires
//           where the word falls inside the line, guessed from its place in
//           the text, since a subtitle only knows when the whole line starts
//           and ends.
//   bpm   — the track's tempo going over a BPM. The tempo is measured from
//           the audio in 8-second stretches, so it follows a song that
//           speeds up, but only to within a few BPM and a couple of seconds.
//           With no track, the project's own BPM is the tempo.
//   loud  — the track's loudness going over a level (0-100% of its loudest
//           moment). Fires each time it climbs back over, at most once per
//           `gap` seconds.
//
// analyse(audioBuffer) does the listening once per track, off the stage's
// hot path: a loudness curve, an onset curve, the tempo along the track and
// one BPM and grid start for the whole thing, plus the drums (hits.js: each
// kick, snare, hat and flash) and the beat grid they sit on best.

import { clipSrc, eventName, round, uid } from "./project.js";
import { bestGrid, listenHits } from "./hits.js";

export const TRIGGER_KINDS = ["word", "bpm", "loud"];
export const TRIGGER_LABEL = { word: "WORD", bpm: "BPM OVER", loud: "LOUD OVER" };

// Pictures a trigger can put on the stage without a clip of its own. Each
// reads its frames in place from a sheet the site already has (no copy).
export const PICTURE_PRESETS = {
  "super-finish": {
    name: "SUPER FINISH",
    // The flashing finish background from the 2019 game's knockout
    // (akebonoBg0-2 in game_ui's atlas: three 256x512 frames side by side).
    src: "/games/2028-ai/assets/img/game_ui.png",
    sheet: { w: 2048, h: 2048 },
    crop: { x: 806, y: 0, w: 768, h: 512 },
    frames: 3,
    fps: 17,
    x: 0.5,
    y: 0.5,
    scale: 1,
    fit: "fill", // stretched to the whole screen, as the game shows it
  },
  // Not a picture: Daniel's audio-party-vue visualizer (Party.svelte) takes
  // the stage while the rule holds. Its pictures load in place from
  // easierbycode.com/audio-party-vue.
  party: { name: "AUDIO PARTY", party: true },
};

export function newTrigger(kind) {
  const base = { id: uid("r"), kind, on: true, hold: 2, picture: null };
  if (kind === "word") return { ...base, word: "", type: "word" };
  if (kind === "bpm") return { ...base, over: 140, type: "fast" };
  return { ...base, over: 80, gap: 1, type: "loud" };
}

// ---------------------------------------------------------------- listening

const RATE = 100; // analysis frames per second

/**
 * What MV Creator needs to know about a track. Takes an AudioBuffer (or
 * anything with sampleRate, length and getChannelData).
 */
export function analyse(buf) {
  const sr = buf.sampleRate;
  const hop = Math.max(1, Math.round(sr / RATE));
  const n = Math.floor(buf.length / hop);
  const chans = [];
  for (let c = 0; c < Math.min(2, buf.numberOfChannels || 1); c++) chans.push(buf.getChannelData(c));
  // Loudness (RMS) per 10 ms, both channels mixed.
  const rms = new Float32Array(n);
  let peak = 1e-9;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const a = i * hop;
    for (const ch of chans) for (let j = a; j < a + hop; j += 2) sum += ch[j] * ch[j];
    const v = Math.sqrt(sum / ((hop / 2) * chans.length));
    rms[i] = v;
    if (v > peak) peak = v;
  }
  // Onsets: how much louder each frame is than the one before, on a log
  // scale, so a soft hi-hat counts as well as a loud kick.
  const onset = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const l = Math.log1p(1000 * (rms[i] / peak));
    onset[i] = Math.max(0, l - prev);
    prev = l;
  }
  // Loudness as 0..1 of the loudest moment, smoothed over ~100 ms.
  const level = new Float32Array(n);
  let acc = 0;
  let top = 1e-9;
  for (let i = 0; i < n; i++) {
    acc += rms[i] - (i >= 10 ? rms[i - 10] : 0);
    level[i] = acc / Math.min(i + 1, 10);
    if (level[i] > top) top = level[i];
  }
  for (let i = 0; i < n; i++) level[i] /= top; // 1 = the loudest moment
  const whole = tempoOf(onset, 0, n);
  const bpm = whole.bpm;
  const tempo = tempoCurve(onset, n, bpm);
  // The drums, band by band (hits.js), and the beat grid they sit on best:
  // the whole-track tempo above or the one the drums keep.
  const hits = listenHits(buf);
  const grid = bestGrid(hits, [bpm, hits.bpm]);
  return { rate: RATE, duration: n / RATE, level, onset, bpm, offset: gridStart(onset, bpm), tempo, hits, grid };
}

/**
 * Best BPM for onset[a..b) by autocorrelation, between lo and hi BPM and
 * nudged toward `center` (people dance near 120; a stretch of a song is most
 * likely near the whole song's tempo).
 */
function tempoOf(onset, a, b, lo = 60, hi = 200, center = 120, width = 0.9) {
  const len = b - a;
  if (len < RATE * 3) return { bpm: 0, strength: 0 };
  let mean = 0;
  for (let i = a; i < b; i++) mean += onset[i];
  mean /= len;
  const minLag = Math.floor((60 * RATE) / hi);
  const maxLag = Math.ceil((60 * RATE) / lo);
  const score = new Float32Array(maxLag + 2);
  let best = 0;
  let bestLag = 0;
  let energy = 1e-9;
  for (let i = a; i < b; i++) energy += (onset[i] - mean) ** 2;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = a; i + lag < b; i++) s += (onset[i] - mean) * (onset[i + lag] - mean);
    s /= energy;
    // Prefer tempos people dance to: a wide bell around 120 BPM.
    const bpm = (60 * RATE) / lag;
    const w = Math.exp(-0.5 * (Math.log2(bpm / center) / width) ** 2);
    score[lag] = s * w;
    if (score[lag] > best) {
      best = score[lag];
      bestLag = lag;
    }
  }
  if (!bestLag) return { bpm: 0, strength: 0 };
  // Parabolic fit between neighbouring lags for a finer BPM.
  const l = score[bestLag - 1] ?? 0;
  const r = score[bestLag + 1] ?? 0;
  const den = l - 2 * score[bestLag] + r;
  const shift = den < 0 ? (0.5 * (l - r)) / den : 0;
  return { bpm: round((60 * RATE) / (bestLag + Math.max(-0.5, Math.min(0.5, shift)))), strength: best };
}

/** The tempo along the track: 8 s windows every 2 s, steadied, as changes. */
function tempoCurve(onset, n, whole) {
  const win = 8 * RATE;
  const hop = 2 * RATE;
  const raw = [];
  for (let a = 0; a + win <= n || (a === 0 && n > RATE * 3); a += hop) {
    const b = Math.min(n, a + win);
    // Look within a third either side of the whole song's tempo: a short
    // stretch easily hears a fill or a half-time bar as a new tempo, and a
    // real change in a song is rarely bigger than that.
    const { bpm } = whole ? tempoOf(onset, a, b, whole * 0.8, whole * 1.25, whole, 0.25) : tempoOf(onset, a, b);
    raw.push({ at: a / RATE, bpm: bpm || whole });
    if (b === n) break;
  }
  // Median of five (about 16 s of song), so a fill or an odd window doesn't
  // count as a tempo change; changes under 4 BPM are the same tempo.
  const smooth = raw.map((p, i) => {
    const near = raw.slice(Math.max(0, i - 2), i + 3).map((x) => x.bpm).sort((x, y) => x - y);
    return { at: p.at, bpm: Math.round(near[near.length >> 1]) };
  });
  const out = [];
  for (const p of smooth) {
    const last = out[out.length - 1];
    if (!last || Math.abs(p.bpm - last.bpm) >= 4) out.push({ at: out.length ? p.at : 0, bpm: p.bpm });
  }
  return out;
}

/** Where the first beat falls: the phase whose beats land on most onsets. */
function gridStart(onset, bpm) {
  if (!bpm) return 0;
  const period = (60 * RATE) / bpm;
  let best = 0;
  let bestAt = 0;
  for (let ph = 0; ph < period; ph += 1) {
    let s = 0;
    for (let x = ph; x < onset.length; x += period) s += onset[Math.round(x)] ?? 0;
    if (s > best) {
      best = s;
      bestAt = ph;
    }
  }
  return round(bestAt / RATE);
}

/**
 * Tempo of a live onset curve (100 frames a second, oldest first), for
 * live.js. `around` steadies it near the last reading. phase: seconds from
 * the curve's start to its first beat.
 */
export function liveTempo(onset, around = 0) {
  const n = onset.length;
  const r = around ? tempoOf(onset, 0, n, around * 0.8, around * 1.25, around, 0.35) : tempoOf(onset, 0, n);
  return { bpm: r.bpm, strength: r.strength, phase: r.bpm ? gridStart(onset, r.bpm) : 0 };
}

// ------------------------------------------------------------ rules → events

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The picture a trigger shows: a preset id, or a picture of its own. */
export function triggerPicture(r) {
  const pic = r?.picture;
  if (!pic) return null;
  if (typeof pic === "string") return PICTURE_PRESETS[pic] ?? null;
  return clipSrc(pic.src) ? pic : null;
}

/**
 * The events a project's triggers place, given the track analysis (or null).
 * Each carries `trigger` (the rule's id) and `auto: true`.
 */
export function triggerEvents(p, analysis, duration = Infinity) {
  const out = [];
  for (const r of p.triggers ?? []) {
    if (!r?.on) continue;
    const type = eventName(String(r.type || r.kind).trim() || r.kind);
    const base = { type, trigger: r.id, auto: true, lane: "TRIGGERS" };
    if (r.kind === "word") {
      const words = String(r.word || "").split(",").map((w) => w.trim()).filter(Boolean);
      if (!words.length) continue;
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${words.map(escapeRe).join("|")})(?=$|[^\\p{L}\\p{N}])`, "giu");
      for (const lane of p.lanes) {
        if (lane.kind !== "subtitle" || lane.muted) continue;
        for (const c of lane.clips) {
          const text = String(c.text || "");
          for (const m of text.matchAll(re)) {
            const pos = m.index + m[1].length;
            const at = c.start + Math.max(0, c.len) * (pos / Math.max(1, text.length));
            out.push({ ...base, at: round(at), word: m[2].toLowerCase(), text, who: c.who || "" });
          }
        }
      }
    } else if (r.kind === "bpm") {
      const over = Number(r.over) || 0;
      const curve = analysis?.tempo?.length ? analysis.tempo : [{ at: 0, bpm: p.bpm || 120 }];
      // Each fire holds until the tempo drops back to the threshold (or the end).
      let open = null;
      for (const pt of curve) {
        const now = pt.bpm > over;
        if (now && !open) out.push(open = { ...base, at: round(pt.at), bpm: pt.bpm, over, until: duration });
        else if (!now && open) {
          open.until = round(pt.at);
          open = null;
        }
      }
    } else if (r.kind === "loud" && analysis?.level) {
      const over = Math.max(0.01, Math.min(1, (Number(r.over) || 80) / 100));
      const gap = Math.max(0.05, Number(r.gap) || 1);
      const { level, rate } = analysis;
      let armed = true;
      let last = -Infinity;
      for (let i = 0; i < level.length; i++) {
        const v = level[i];
        if (armed && v >= over && i / rate - last >= gap) {
          last = i / rate;
          out.push({ ...base, at: round(last), level: round(v) });
          armed = false;
        } else if (!armed && v < over * 0.85) armed = true;
      }
    }
  }
  // A trigger with a picture also shows it for `hold` seconds from each fire
  // (a BPM rule: for as long as the tempo stays over).
  const withPics = [];
  for (const e of out) {
    if (e.at > duration) continue;
    const hold = Number.isFinite(e.until) ? round(Math.max(0.1, Math.min(duration, e.until) - e.at)) : holdOf(p, e.trigger);
    delete e.until;
    withPics.push({ ...e, for: hold });
    const r = (p.triggers ?? []).find((x) => x.id === e.trigger);
    const shown = pictureEvent(r, e.at, hold, `${e.trigger}@${e.at}#${withPics.length}`);
    if (shown) withPics.push(shown);
  }
  return withPics.sort((a, b) => a.at - b.at);
}

/**
 * What a rule puts on the stage for `hold` seconds from `at`: an image event,
 * an AUDIO PARTY span, or null. Shared with live firing (App.svelte).
 */
export function pictureEvent(r, at, hold, id) {
  const pic = triggerPicture(r);
  if (pic?.party) return { at, type: "party", show: "party", trigger: r.id, auto: true, lane: "TRIGGERS", id, for: hold };
  if (!pic) return null;
  const { name = "", src, x = 0.5, y = 0.5, scale = 1, frames = 1, fps = 8, crop, sheet, fit } = pic;
  return {
    at, type: "image", trigger: r.id, auto: true, lane: "TRIGGERS", id,
    src, name, for: hold, x, y, scale, frames, fps, ...(crop ? { crop, sheet } : {}), ...(fit ? { fit } : {}),
  };
}

/** How long a rule's picture holds after a fire. */
export function ruleHold(p, id) {
  return holdOf(p, id);
}

function holdOf(p, id) {
  const r = (p.triggers ?? []).find((x) => x.id === id);
  return Math.max(0.1, Number(r?.hold) || 2);
}

/** Trigger pictures on stage at time t, as clip-like objects for the stage. */
export function triggerImagesAt(events, t) {
  return events.filter((e) => e.type === "image" && e.auto && clipSrc(e.src) && t >= e.at && t < e.at + e.for)
    .map((e) => ({ ...e, start: e.at, len: e.for }));
}

/** Is a rule's AUDIO PARTY on the stage at time t? */
export function partyAt(events, t) {
  return events.some((e) => e.show === "party" && t >= e.at && t < e.at + e.for);
}

/** The measured tempo at time t (0 with no analysis). */
export function tempoAt(analysis, t) {
  const curve = analysis?.tempo;
  if (!curve?.length) return analysis?.bpm || 0;
  let bpm = curve[0].bpm;
  for (const pt of curve) {
    if (pt.at > t) break;
    bpm = pt.bpm;
  }
  return bpm;
}

/** Whisper's chunks → subtitle clips (drops "[Music]" and the like). */
export function chunksToClips(chunks, duration) {
  const clips = [];
  const list = (chunks ?? []).filter((c) => Array.isArray(c.timestamp));
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    // Squash a stuck run ("AAAAAA…") and cap a runaway line.
    const text = String(c.text || "").replace(/(.)\1{5,}/gu, "$1$1$1").replace(/\s+/g, " ").trim().slice(0, 160);
    if (!text || /^[[(♪*].*[\])♪*]$/.test(text) || /^[♪\s.]+$/.test(text)) continue;
    const start = Math.max(0, Number(c.timestamp[0]) || 0);
    let end = Number(c.timestamp[1]);
    if (!Number.isFinite(end) || end <= start) end = Math.min(list[i + 1]?.timestamp?.[0] ?? start + 3, start + 6);
    if (Number.isFinite(duration)) end = Math.min(end, duration);
    clips.push({ id: uid(), start: round(start), len: round(Math.max(0.2, end - start)), text, who: "" });
  }
  return clips;
}

/** Timed lyrics (.lrc: "[01:02.30] words") → subtitle clips. */
export function parseLRC(text, duration = Infinity) {
  const lines = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!stamps.length) continue;
    const words = raw.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of stamps) lines.push({ at: Number(m[1]) * 60 + Number(m[2].replace(":", ".")), text: words });
  }
  lines.sort((a, b) => a.at - b.at);
  const clips = [];
  for (let i = 0; i < lines.length; i++) {
    const { at, text: words } = lines[i];
    if (!words) continue;
    const next = lines[i + 1]?.at ?? Math.min(at + 4, duration);
    clips.push({ id: uid(), start: round(at), len: round(Math.max(0.2, Math.min(next, at + 8) - at)), text: words, who: "" });
  }
  return clips;
}
