// MV Creator hits: the drums of a track, found by ear, as events.
//
// listenHits(audioBuffer) splits the track into three bands and finds where
// each one starts something new (spectral flux, 10 ms steps):
//
//   kick  — the lows (40-170 Hz): the kick drum, a bass hit.
//   snare — the upper mids (1.2-5 kHz) when they jump together with the
//           body (150-400 Hz) or on their own hard: the snare's crack, a clap.
//   hat   — the highs (7-16 kHz) on their own: hi-hats, shakers, ride.
//   flash — the strongest moments of all: a crash, a drop, a big downbeat.
//
// Each hit is { t, v }: the time in seconds where the sound starts, and how
// hard it is (0..1 against the track's own hardest). hitsToClips() turns them
// into EVENTS lane clips named kick / snare / hat / flash, so they fire like
// any event (mv.on("snare", …), em:snare) and can be moved or deleted by hand.
// The ARCADE stage lands a punch on each snare, a stomp on each kick and a
// white flash on each flash, at the exact time of the clip.
//
// Plain data, no Svelte: triggers.js analyse() calls listenHits, and so does
// scripts/render-arcade.mjs through it.

const RATE = 100; // hits are found in 10 ms steps
const N = 1024; // FFT size (23 ms at 44.1 kHz)

// The bands, in Hz.
const BANDS = {
  low: [35, 120],
  body: [150, 400],
  crack: [1200, 5000],
  high: [7000, 16000],
};

// The least time between two hits of one kind, in seconds.
// A crack with the lows jumping this much harder is a kick's beater click.
const KICK_OVER = 1;

const GAP = { kick: 0.11, snare: 0.13, hat: 0.07, flash: 1.2 };

export const HIT_TYPES = ["kick", "snare", "hat", "flash"];
export const HIT_LABEL = { kick: "KICK", snare: "SNARE", hat: "HATS", flash: "FLASH" };

/** In-place radix-2 FFT of re/im (length a power of two). */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/**
 * Onset strength per band, one value per 10 ms. A frame's value is how much
 * louder the band got than the frame before (log scale, rises only), so a
 * hat counts as well as a kick against its own band.
 */
export function bandFlux(buf) {
  const sr = buf.sampleRate;
  const hop = sr / RATE;
  const chans = [];
  for (let c = 0; c < Math.min(2, buf.numberOfChannels || 1); c++) chans.push(buf.getChannelData(c));
  const len = buf.length;
  const n = Math.floor(len / hop);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const bin = (hz) => Math.max(1, Math.min(N / 2 - 1, Math.round((hz * N) / sr)));
  const ranges = Object.fromEntries(Object.entries(BANDS).map(([k, [a, b]]) => [k, [bin(a), bin(b)]]));
  const flux = Object.fromEntries(Object.keys(BANDS).map((k) => [k, new Float32Array(n)]));
  const energy = Object.fromEntries(Object.keys(BANDS).map((k) => [k, new Float32Array(n)]));
  const power = Object.fromEntries(Object.keys(BANDS).map((k) => [k, new Float32Array(n)]));
  const re = new Float32Array(N), im = new Float32Array(N);
  let prev = new Float32Array(N / 2), cur = new Float32Array(N / 2);
  const mag = new Float32Array(N / 2);
  for (let f = 0; f < n; f++) {
    // The window ends at this frame's time, so a sound that starts here
    // shows in this frame and not before it.
    const end = Math.round(f * hop) + Math.round(N * 0.25);
    const start = end - N;
    for (let i = 0; i < N; i++) {
      const j = start + i;
      let s = 0;
      if (j >= 0 && j < len) for (const ch of chans) s += ch[j];
      re[i] = (s / chans.length) * win[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 1; k < N / 2; k++) mag[k] = re[k] * re[k] + im[k] * im[k];
    for (let k = 1; k < N / 2; k++) cur[k] = Math.log1p(100 * Math.sqrt(mag[k]));
    for (const [band, [a, b]] of Object.entries(ranges)) {
      let s = 0, e = 0, p = 0;
      for (let k = a; k <= b; k++) {
        s += Math.max(0, cur[k] - prev[k]);
        e += cur[k];
        p += mag[k];
      }
      power[band][f] = p;
      flux[band][f] = s / (b - a + 1);
      energy[band][f] = e / (b - a + 1);
    }
    [prev, cur] = [cur, prev];
  }
  return { rate: RATE, n, flux, energy, power };
}

/** The value below which `q` of a curve's values fall. */
function quantile(arr, q) {
  const s = Float32Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.floor(s.length * q))] || 1e-9;
}

/**
 * Peaks of a curve over its own running level: a frame that is the highest
 * within ±40 ms and clears the mean of the second around it by `lift`
 * (in units of the curve's 99th percentile).
 */
function peaks(curve, rate, { lift = 0.25, gap = 0.1, floor = 0.15 } = {}) {
  const n = curve.length;
  const top = quantile(curve, 0.99);
  const v = Float32Array.from(curve, (x) => x / top);
  // running mean over ±0.5 s
  const half = Math.round(rate * 0.5);
  const mean = new Float32Array(n);
  let acc = 0;
  for (let i = 0; i < Math.min(n, half); i++) acc += v[i];
  for (let i = 0; i < n; i++) {
    if (i + half < n) acc += v[i + half];
    if (i - half - 1 >= 0) acc -= v[i - half - 1];
    mean[i] = acc / (Math.min(n - 1, i + half) - Math.max(0, i - half) + 1);
  }
  const w = 4;
  const out = [];
  for (let i = 1; i < n - 1; i++) {
    const x = v[i];
    if (x < floor || x < mean[i] + lift) continue;
    let best = true;
    for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) if (v[j] > x || (v[j] === x && j < i)) { best = false; break; }
    if (!best) continue;
    // the start of the rise, not its top: walk back while still climbing
    let s = i;
    while (s > 0 && i - s < 3 && v[s - 1] < v[s] && v[s - 1] > x * 0.45) s--;
    const t = s / rate;
    if (out.length && t - out[out.length - 1].t < gap) {
      if (x > out[out.length - 1].v) out[out.length - 1] = { t, v: x };
      continue;
    }
    out.push({ t, v: x });
  }
  for (const h of out) h.v = Math.min(1, Math.round(h.v * 100) / 100);
  return out;
}

const round2 = (x) => Math.round(x * 100) / 100;

/** Keep the harder of two hits closer than `gap` seconds (in place). */
function thin(list, gap) {
  for (let i = 1; i < list.length; i++) {
    if (list[i].t - list[i - 1].t >= gap) continue;
    if (list[i].v > list[i - 1].v) list.splice(i - 1, 1);
    else list.splice(i, 1);
    i--;
  }
}

/** Is there a peak in `list` within `tol` seconds of t? */
function near(list, t, tol) {
  let lo = 0, hi = list.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (list[m].t < t - tol) lo = m + 1;
    else if (list[m].t > t + tol) hi = m - 1;
    else return list[m];
  }
  return null;
}

/**
 * The drums of a track: { rate, kick, snare, hat, flash }, each a list of
 * { t, v } in time order. Takes an AudioBuffer (or anything with
 * sampleRate, length, numberOfChannels and getChannelData).
 */
export function listenHits(buf) {
  const { rate, flux, energy, power } = bandFlux(buf);
  const n = flux.low.length;
  // How much a band's power jumps at frame i: the most it reaches in the
  // next 40 ms over what it averaged in the 100 ms before, against the
  // track's own big jumps in that band (its 99th percentile).
  const jumpAt = (P, i) => {
    let after = 0, before = 0, c = 0;
    for (let j = i; j <= Math.min(n - 1, i + 4); j++) after = Math.max(after, P[j]);
    for (let j = Math.max(0, i - 12); j <= i - 2; j++) (before += P[j]), c++;
    return Math.max(0, after - (c ? before / c : 0));
  };
  const scale = {};
  for (const b of ["low", "body", "crack", "high"]) {
    const js = new Float32Array(Math.ceil(n / 2));
    for (let i = 0; i < n; i += 2) js[i >> 1] = jumpAt(power[b], i);
    scale[b] = quantile(js, 0.99);
  }
  const jump = (b, t) => jumpAt(power[b], Math.round(t * rate)) / scale[b];
  // Where something starts: peaks of each band's flux, merged within 25 ms.
  const starts = [
    ...peaks(flux.low, rate, { lift: 0.25, gap: GAP.kick, floor: 0.25 }),
    ...peaks(flux.body, rate, { lift: 0.2, gap: GAP.snare, floor: 0.2 }),
    ...peaks(flux.crack, rate, { lift: 0.2, gap: GAP.snare, floor: 0.2 }),
  ].sort((a, b) => a.t - b.t);
  const onsets = [];
  for (const s of starts) {
    const last = onsets[onsets.length - 1];
    if (last && s.t - last.t < 0.025) {
      last.t = Math.min(last.t, s.t);
      continue;
    }
    onsets.push({ t: s.t });
  }
  const kick = [], snare = [];
  for (const o of onsets) {
    const L = jump("low", o.t), B = jump("body", o.t), C = jump("crack", o.t);
    o.L = L; o.B = B; o.C = C;
    if (L >= 0.2 && L >= C * KICK_OVER) kick.push({ t: o.t, v: Math.min(1, round2(L)) });
    if (C >= 0.2 && (B >= 0.12 || C >= 0.6) && C > L * 0.5) snare.push({ t: o.t, v: Math.min(1, round2(C)) });
  }
  thin(kick, GAP.kick);
  thin(snare, GAP.snare);
  const high = peaks(flux.high, rate, { lift: 0.18, gap: GAP.hat, floor: 0.2 });
  // A hat: the highs with no snare or kick under them.
  const hat = high.filter((h) => !near(snare, h.t, 0.03) && !near(kick, h.t, 0.02));
  // A flash: a drum hit where the whole sound gets louder and stays louder
  // (a crash, a drop, the band coming in), the hardest few in the track.
  const tops = Object.fromEntries(Object.keys(flux).map((k) => [k, quantile(flux[k], 0.99)]));
  const span = (curve, a, b) => {
    let s = 0, c = 0;
    for (let i = Math.max(0, a); i < Math.min(n, b); i++) (s += curve[i]), c++;
    return c ? s / c : 0;
  };
  const lift = (i) => {
    let s = 0;
    for (const k of ["low", "crack", "high"]) s += Math.max(0, span(energy[k], i + 3, i + 40) - span(energy[k], i - 100, i - 3));
    return s;
  };
  const cands = [...kick, ...snare].map((h) => {
    const i = Math.round(h.t * rate);
    let hitNow = 0;
    for (const k of Object.keys(flux)) hitNow += flux[k][i] / tops[k];
    return { t: h.t, score: hitNow * 0.25 + lift(i) * 4 };
  }).sort((a, b) => b.score - a.score);
  const want = Math.max(1, Math.round(n / rate / 8)); // about one per 8 seconds at most
  const th = quantile(cands.map((c) => c.score), 0.9);
  const flash = [];
  for (const c of cands) {
    if (flash.length >= want || c.score < th) break;
    if (flash.some((f) => Math.abs(f.t - c.t) < GAP.flash)) continue;
    flash.push(c);
  }
  const best = flash[0]?.score || 1;
  const tempo = hitTempo([...kick, ...snare]);
  return {
    rate, ...tempo, kick, snare, hat,
    flash: flash.map((f) => ({ t: f.t, v: Math.max(0.3, Math.round((f.score / best) * 100) / 100) })).sort((a, b) => a.t - b.t),
  };
}

/**
 * The beat the drums keep: { bpm, offset }. From how far apart the hits are
 * (every pair within 2.5 s), the period whose multiples line up the most
 * pairs, folded into 60-180 BPM; the offset is where the hardest hits sit on
 * that beat. A band that drifts (a live drummer) keeps its hits where they
 * are: this is only the grid the editor draws and snaps to.
 */
export function hitTempo(list) {
  const ts = list.slice().sort((a, b) => a.t - b.t);
  const hist = new Float32Array(260); // 10 ms bins up to 2.6 s
  for (let i = 0; i < ts.length; i++) {
    for (let j = i + 1; j < ts.length && ts[j].t - ts[i].t < 2.55; j++) {
      const b = Math.round((ts[j].t - ts[i].t) * 100);
      hist[b] += ts[i].v * ts[j].v;
    }
  }
  const at = (sec) => {
    const b = sec * 100, i = Math.floor(b), f = b - i;
    const v = (k) => (k >= 0 && k < hist.length ? hist[k - 1 >= 0 ? k - 1 : 0] * 0.25 + hist[k] * 0.5 + (hist[k + 1] || 0) * 0.25 : 0);
    return v(i) * (1 - f) + v(i + 1) * f;
  };
  let best = { score: 0, P: 0.5 };
  for (let P = 0.3; P <= 1.0; P += 0.0025) {
    let s = 0;
    for (let k = 1; k * P < 2.5; k++) s += at(k * P);
    s /= Math.sqrt(Math.floor(2.5 / P)); // don't favour short periods for having more multiples
    if (s > best.score) best = { score: s, P };
  }
  let bpm = 60 / best.P;
  while (bpm < 60) bpm *= 2;
  while (bpm > 180) bpm /= 2;
  return { bpm: Math.round(bpm * 10) / 10, offset: gridFit(list, bpm).offset };
}

/**
 * How well hits sit on a beat grid of `bpm`: { score, offset }. score is
 * the share of hits within 25 ms of a beat over the share chance would put
 * there (1 = no better than chance); offset is where beat 0 falls.
 */
export function gridFit(list, bpm) {
  const P = 60 / bpm;
  if (!list.length || !(P > 0)) return { score: 0, offset: 0 };
  let ph = 0, top = -1;
  for (let o = 0; o < P; o += 0.003) {
    let c = 0;
    for (const h of list) {
      const d = (((h.t - o) % P) + P) % P;
      if (Math.min(d, P - d) < 0.025) c++;
    }
    if (c > top) (top = c), (ph = o);
  }
  // settle the offset on the middle of the hits it caught
  let sum = 0, k = 0;
  for (const h of list) {
    let d = (((h.t - ph) % P) + P) % P;
    if (d > P / 2) d -= P;
    if (Math.abs(d) < 0.025) (sum += d), k++;
  }
  const offset = ((((ph + (k ? sum / k : 0)) % P) + P) % P);
  return { score: Math.round(((top / list.length) / Math.min(1, 0.05 / P)) * 100) / 100, offset: Math.round(offset * 1000) / 1000 };
}

/**
 * Of a few BPMs (the hits' own, the whole-track listen's), the one the
 * drums sit on best: { bpm, offset, score }.
 */
export function bestGrid(hits, bpms) {
  const list = [...(hits?.kick ?? []), ...(hits?.snare ?? [])];
  let best = null;
  for (const b of bpms) {
    if (!(b > 0)) continue;
    const bpm = Math.round(b * 10) / 10;
    const fit = gridFit(list, bpm);
    if (!best || fit.score > best.score) best = { bpm, ...fit };
  }
  return best ?? { bpm: 120, offset: 0, score: 0 };
}

/**
 * EVENTS lane clips for the hits of the chosen kinds. `id` makes clip ids;
 * each clip is { id, start, len: 0, type, data } with data the strength.
 */
export function hitsToClips(hits, kinds = ["kick", "snare", "flash"], id = (i) => `h${i}`) {
  const out = [];
  for (const kind of kinds) {
    for (const h of hits?.[kind] ?? []) out.push({ start: Math.round(h.t * 1000) / 1000, len: 0, type: kind, data: String(h.v) });
  }
  out.sort((a, b) => a.start - b.start);
  return out.map((c, i) => ({ id: id(i), ...c }));
}

// What the ARCADE stage does with an event, by its name. A word rule that
// FIRES one of these names drives the fighters too.
export const MOVES = {
  snare: "punch", punch: "punch", hit: "punch", clap: "punch",
  kick: "stomp", stomp: "stomp", bass: "stomp",
  hat: "flicker", hats: "flicker",
  flash: "special", special: "special", drop: "special", crash: "special", ko: "special",
};

/**
 * The cues the ARCADE stage plays: every event on an EVENTS lane that isn't
 * muted, plus the events the triggers place, with a name it knows. Each is
 * { t, move, v }, in time order.
 */
export function stageCues(project, autoEvents = []) {
  const out = [];
  for (const lane of project?.lanes ?? []) {
    if (lane.kind !== "event" || lane.muted) continue;
    for (const c of lane.clips) {
      const move = MOVES[String(c.type || "").toLowerCase()];
      if (move) out.push({ t: Number(c.start) || 0, move, v: Math.max(0.2, Math.min(1, Number(c.data) || 0.8)) });
    }
  }
  for (const e of autoEvents) {
    const move = MOVES[String(e.type || "").toLowerCase()];
    if (move) out.push({ t: Number(e.at) || 0, move, v: 1, word: e.word });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Cues straight from the track's hits, for a stage with no HITS lane. */
export function hitCues(hits) {
  return stageCues({ lanes: [{ kind: "event", clips: hitsToClips(hits, HIT_TYPES) }] });
}
