// MV Creator's PYRAMID SWARM stage: the pyramid hero (spriteX pyramid-hero)
// stands on a golden sun disc in the desert while hordes from the tombs come
// at him from every side, all in step with the track:
//
//   mummies and sand ghouls lurch a step on every beat, cursed pyramids hop
//   on every kick, scarabs spiral in, cobras slither up and rear, and jackal
//   guards march in late. The hero shoots one down on every snare (on kicks
//   too once the crowd gets thick, and on the hats in the run-up to the end),
//   steps round the disc on the kicks, and each big hit (a flash) sends a
//   gold shockwave that blows up everyone near him. The last big hit of the
//   song is the culmination: one ripple that blows up the whole swarm from
//   the middle out, then fireworks on the drums until the song ends.
//
// Like viz.js, every frame is worked out from the time t and the track's
// analysis (triggers.js analyse), with no running state: who comes in when,
// who is shot when and what is left of the crowd are all decided once in
// prepareSwarm, so the stage in the browser, scrubbing, and
// scripts/render-viz.mjs --stage swarm (the MP4 renderer) draw the same frame.
// Drawn small (480x270, or 270x480 for 9:16) and blown up with hard edges.
//
//   const sw = prepareSwarm(analysis, { tall, title, artist });
//   sw.names;                 // the spriteX sheets it wants, by name
//   sw.draw(ctx, t, sheet);   // sheet(name) -> { groups } | null | undefined
//
// Sheets come from spriteX, read in place: pyramid-hero and the egypt-*
// sheets (mummy, zombie, anubis, cobra, scarab, pyramid, boom). A sheet still
// loading draws as a gold block, so the stage is never empty.

export const SWARM_TITLE = "PYRAMID SWARM";
export const SWARM_ARTIST = "TRACK 6";

/** The horde. speed in px a beat; stop: how close they get to the hero. */
export const KINDS = {
  scarab: { sheet: "egypt-scarab", move: "glide", speed: 30, stop: 54, w: 20, h: 20, from: 0 },
  mummy: { sheet: "egypt-mummy", move: "lurch", speed: 13, stop: 52, w: 28, h: 36, from: 0.04 },
  zombie: { sheet: "egypt-zombie", move: "lurch", speed: 15, stop: 50, w: 28, h: 36, from: 0.08 },
  pyramid: { sheet: "egypt-pyramid", move: "hop", speed: 17, stop: 56, w: 28, h: 28, from: 0.16 },
  cobra: { sheet: "egypt-cobra", move: "slither", speed: 17, stop: 76, w: 24, h: 26, from: 0.26 },
  anubis: { sheet: "egypt-anubis", move: "lurch", speed: 10, stop: 64, w: 32, h: 44, from: 0.42 },
};
const KIND_LIST = Object.keys(KINDS);
const HERO = "pyramid-hero";
const BOOM = "egypt-boom";

export function swarmNames() {
  return [HERO, BOOM, ...new Set(KIND_LIST.map((k) => KINDS[k].sheet))];
}

const GOLD = "#ffd34d", INK = "#fff6c9";
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (i, k = 0) => rng(i * 7919 + k * 104729 + 17)();

/** Index of the last item with .t at or before t (-1 if none). */
function lastAt(list, t, key = "t") {
  let lo = 0, hi = list.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid][key] <= t) (ans = mid), (lo = mid + 1);
    else hi = mid - 1;
  }
  return ans;
}

function envelope(list, t, decay) {
  let s = 0;
  for (let i = lastAt(list, t); i >= 0; i--) {
    const dt = t - list[i].t;
    if (dt > decay * 5) break;
    s += (list[i].v ?? 1) * Math.exp(-dt / decay);
  }
  return Math.min(1.3, s);
}

/** Drums on a beat grid, for a project with no decoded track (same shape as hits.js). */
export function swarmGrid(bpm = 95, offset = 0, duration = 60) {
  const beat = 60 / (bpm || 95);
  const kick = [], snare = [], hat = [], flash = [];
  for (let b = 0; offset + b * beat <= duration; b++) {
    const t = offset + b * beat;
    if (b % 4 === 0 || b % 4 === 2) kick.push({ t, v: 0.9 });
    if (b % 4 === 1 || b % 4 === 3) snare.push({ t, v: 0.9 });
    hat.push({ t, v: 0.5 }, { t: t + beat / 2, v: 0.35 });
    if (b % 32 === 16) flash.push({ t, v: 0.85 });
  }
  return { kick, snare, hat, flash };
}

/** The hero's four facings from a direction (y down). */
function facing(dx, dy) {
  if (Math.abs(dx) > Math.abs(dy) * 1.1) return dx > 0 ? "right" : "left";
  return dy > 0 ? "down" : "up";
}

/**
 * Decide the whole fight from the track: who comes in when and where, who is
 * shot when, the shockwaves and the finale.
 * @param {object} A  analysis (triggers.js analyse), or a stand-in with { duration, grid, hits }
 * @param {{ tall?: boolean, title?: string, artist?: string, hits?: object }} opts
 */
export function prepareSwarm(A, opts = {}) {
  const TALL = !!opts.tall;
  const W = TALL ? 270 : 480, H = TALL ? 480 : 270;
  const cx = W / 2, cy = TALL ? H * 0.54 : H * 0.56;
  const ELL = 0.82; // the floor seen at a slant: y is squashed
  const title = String(opts.title || SWARM_TITLE).toUpperCase();
  const artist = String(opts.artist ?? SWARM_ARTIST).toUpperCase();
  const duration = Math.max(1, A?.duration || 60);
  const grid = A?.grid?.bpm ? A.grid : { bpm: A?.bpm || 95, offset: A?.offset || 0 };
  const beat = 60 / (grid.bpm || 95);
  const hits = opts.hits ?? (A?.hits?.kick ? A.hits : swarmGrid(grid.bpm, grid.offset, duration));
  const kick = hits.kick ?? [], snare = hits.snare ?? [], hat = hits.hat ?? [], flash = hits.flash ?? [];

  // --- how loud the song is around t (a 2 s average), against its own loud parts
  const rate = A?.rate || 100;
  const lv = A?.level?.length ? A.level : null;
  const smooth = [];
  if (lv) {
    const win = rate * 2;
    let acc = 0;
    const pre = new Float64Array(lv.length + 1);
    for (let i = 0; i < lv.length; i++) pre[i + 1] = (acc += lv[i] || 0);
    for (let s = 0; s * rate < lv.length; s += 0.5) {
      const i = Math.floor(s * rate), a = Math.max(0, i - win / 2), b = Math.min(lv.length, i + win / 2);
      smooth.push((pre[b] - pre[a]) / Math.max(1, b - a));
    }
  }
  const top = smooth.length ? [...smooth].sort((x, y) => x - y)[Math.floor(smooth.length * 0.9)] || 1 : 1;
  const loud = (t) => (smooth.length ? clamp(smooth[clamp(Math.round(t * 2), 0, smooth.length - 1)] / top) : 0.8);

  // --- the culmination: the last big hit (or the last flash, or 90% of the way)
  const bigs = flash.filter((f) => (f.v ?? 1) >= 0.8 && f.t < duration - 6);
  const peak = (bigs.length ? bigs[bigs.length - 1].t : flash.length ? flash[flash.length - 1].t : duration * 0.9);
  const frenzy = peak - 24 * beat; // the last six bars before it: they rush in, thicker
  const ramp = (t) => 0.35 + 0.65 * Math.pow(clamp(t / peak), 0.8);
  const intensity = (t) => (t >= peak ? 0 : t > frenzy ? 1.6 : clamp(Math.pow(loud(t), 1.4) * ramp(t)));

  // --- where the screen's edge is, out along angle a (in floor space)
  const edge = (a) => {
    const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)) * ELL;
    return Math.min(c > 1e-3 ? (W / 2 + 26) / c : 1e9, s > 1e-3 ? (H / 2 + 40) / s : 1e9);
  };

  // --- the horde: who comes in when, from where
  const foes = [];
  const add = (kind, t0, a) => {
    const n0 = foes.length;
    // each one keeps its own spot in the ring round the hero; the late ones rush
    foes.push({ i: n0, kind, k: KINDS[kind], t0, a, R0: edge(a), stop: KINDS[kind].stop + hash(n0, 21) * 18, pace: t0 > frenzy ? 1.7 : 1, die: Infinity, by: null });
  };
  const pickKind = (t, n) => {
    const p = t / peak;
    const ok = KIND_LIST.filter((k) => p >= KINDS[k].from);
    const wts = ok.map((k) => (k === "scarab" ? (p < 0.1 ? 3 : 1.2) : k === "anubis" ? 0.45 : k === "cobra" ? 0.6 : 1));
    let r = hash(n, 5) * wts.reduce((s, w) => s + w, 0);
    for (let j = 0; j < ok.length; j++) if ((r -= wts[j]) <= 0) return ok[j];
    return ok[ok.length - 1];
  };
  const PER_BEAT = TALL ? 2.4 : 3.2;
  let acc = 0, n = 0;
  for (let b = 0; grid.offset + b * beat < peak; b++) {
    const t = grid.offset + b * beat;
    acc += intensity(t) * PER_BEAT;
    while (acc >= 1) {
      acc -= 1;
      // golden-angle steps: every side gets its turn
      add(pickKind(t, n), t + hash(n, 2) * beat * 0.5, n * 2.39996 + hash(n, 3) * 0.5);
      n++;
    }
  }
  // a ring of one kind closes in from all sides on each big hit
  flash.forEach((f, j) => {
    if (f.t >= peak || f.t < 2) return;
    const kind = pickKind(f.t, 9000 + j);
    const count = Math.round(8 + 8 * (f.v ?? 1));
    for (let q = 0; q < count; q++) add(kind, f.t, (q / count) * Math.PI * 2 + hash(j, q) * 0.1);
  });
  foes.sort((x, y) => x.t0 - y.t0);
  foes.forEach((e, i) => (e.i = i));

  // --- how far along its way a foe is at t, in px from where it came in
  const kicksTo = (t) => lastAt(kick, t);
  function travel(e, t) {
    const dt = t - e.t0;
    if (dt <= 0) return { d: 0, air: 0, step: 0 };
    const b = dt / beat;
    const k = e.k;
    if (k.move === "hop") {
      const c = kicksTo(t) - kicksTo(e.t0);
      if (c <= 0) return { d: 0, air: 0, step: -1 };
      const tk = kick[kicksTo(t)].t;
      const part = clamp((t - tk) / 0.24);
      return { d: k.speed * e.pace * (c - 1 + ease(part)), air: Math.sin(part * Math.PI) * 7, step: part };
    }
    if (k.move === "lurch") {
      const nb = Math.floor(b);
      return { d: k.speed * e.pace * (nb + ease((b - nb) / 0.55)), air: 0, step: b - nb };
    }
    return { d: k.speed * e.pace * b, air: 0, step: b % 1 };
  }
  function where(e, t) {
    const m = travel(e, t);
    const r = Math.max(e.stop, e.R0 - m.d);
    const arrived = e.R0 - m.d <= e.stop;
    let a = e.a;
    if (e.kind === "scarab") a += 1.4 * (1 - r / e.R0); // spiral in
    let x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * ELL;
    if (e.kind === "cobra" && !arrived) {
      const w = Math.sin(m.d * 0.13) * 6;
      x += -Math.sin(a) * w;
      y += Math.cos(a) * w * ELL;
    }
    if (arrived) {
      // at the disc's edge they claw at him, in time
      const bp = (t - grid.offset) / beat;
      const jab = Math.max(0, Math.sin(((bp + e.i * 0.37) % 1) * Math.PI)) * 3;
      x -= Math.cos(a) * jab;
      y -= Math.sin(a) * jab * ELL;
    }
    return { x, y, r, a, air: m.air, step: m.step, arrived };
  }
  const onScreen = (p) => p.x > 6 && p.x < W - 6 && p.y > 10 && p.y < H + 4;

  // --- the fight: shots, shockwaves, the finale (in time order)
  const shots = [];
  const novas = [];
  const BULLET = 430; // px a second
  const evts = [
    ...snare.map((h) => ({ t: h.t, kind: "snare", v: h.v ?? 1 })),
    ...kick.map((h) => ({ t: h.t, kind: "kick", v: h.v ?? 1 })),
    ...hat.map((h) => ({ t: h.t, kind: "hat", v: h.v ?? 1 })),
    ...flash.map((h) => ({ t: h.t, kind: "flash", v: h.v ?? 1 })),
  ].filter((ev) => ev.t < peak).sort((x, y) => x.t - y.t);
  let lo = 0;
  const alive = [];
  for (const ev of evts) {
    while (lo < foes.length && foes[lo].t0 <= ev.t) alive.push(foes[lo++]);
    for (let j = alive.length - 1; j >= 0; j--) if (alive[j].die <= ev.t) alive.splice(j, 1);
    const free = alive.filter((e) => e.die === Infinity);
    if (ev.kind === "flash") {
      // in the run-up to the end a big hit only knocks the front row down
      const R = ev.t > frenzy ? 70 : 80 + 110 * clamp(ev.v);
      novas.push({ t: ev.t, R, v: ev.v });
      for (const e of free) {
        const p = where(e, ev.t);
        if (p.r < R) (e.die = ev.t + p.r / 260), (e.by = "nova");
      }
      continue;
    }
    const crowd = free.length;
    // a snare is always a shot; a kick once the crowd is thick; the hats only
    // when it's about to bury him (and never in the run-up: let it build)
    if (ev.kind === "kick" && crowd < (ev.t > frenzy ? 80 : 14)) continue;
    if (ev.kind === "hat" && (crowd < 45 || ev.t > frenzy)) continue;
    let best = null, bp = null;
    for (const e of free) {
      const p = where(e, ev.t);
      if (!onScreen(p)) continue;
      if (!best || p.r < bp.r) (best = e), (bp = p);
    }
    if (!best) continue;
    const fly = Math.max(0.04, bp.r / BULLET);
    best.die = ev.t + fly;
    best.by = "shot";
    shots.push({ t: ev.t, end: ev.t + fly, foe: best.i, dir: facing(bp.x - cx, bp.y - cy) });
  }
  // the culmination: everybody still standing goes up, from the middle out
  for (const e of foes) {
    if (e.die !== Infinity || e.t0 > peak) continue;
    const p = where(e, peak);
    e.die = peak + 0.08 + p.r / 190;
    e.by = "finale";
  }
  const dead = foes.filter((e) => e.die !== Infinity).map((e) => ({ t: e.die, e, at: where(e, e.die) })).sort((x, y) => x.t - y.t);
  dead.forEach((d, j) => (d.n = j + 1));

  // fireworks on the drums after the finale
  const fireworks = [];
  const drums = [...kick, ...snare].filter((h) => h.t > peak + 1.2 && h.t < duration - 2).sort((x, y) => x.t - y.t);
  drums.forEach((h, j) => {
    const r1 = hash(j, 71), r2 = hash(j, 72);
    fireworks.push({ t: h.t, x: 30 + r1 * (W - 60), y: 26 + r2 * (H * 0.62), v: h.v ?? 1, j });
  });

  // the hero steps round the disc on the kicks
  const STEPS = [[0, 0], [9, 2], [0, 5], [-9, 2], [0, -3], [7, -2], [-7, -2], [0, 3]];
  const steps = kick.filter((h) => h.t > 2 && h.t < peak && intensity(h.t) > 0.25);

  const names = swarmNames();

  function draw(ctx, t, sheet = () => null) {
    const group = (name, g) => sheet(name)?.groups?.find((x) => x.name === g)?.frames ?? null;
    const anyGroup = (name) => sheet(name)?.groups?.[0]?.frames ?? null;
    const frame = (fs, i) => (fs?.length ? fs[((i % fs.length) + fs.length) % fs.length] : null);
    // draw a frame with its feet at (x, y)
    const feet = (f, x, y, w, h, { rot = 0, alpha = 1, scale = 1, flipY = false } = {}) => {
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(Math.round(x), Math.round(y));
      if (!f) {
        ctx.fillStyle = GOLD;
        ctx.fillRect(-3, -8, 6, 6);
        ctx.restore();
        return;
      }
      const fw = f.w * scale, fh = f.h * scale;
      if (rot) {
        ctx.translate(0, -fh / 2);
        ctx.rotate(rot);
        ctx.drawImage(f.img, f.x, f.y, f.w, f.h, -Math.round(fw / 2), -Math.round(fh / 2), fw, fh);
      } else ctx.drawImage(f.img, f.x, f.y, f.w, f.h, -Math.round(fw / 2), -Math.round(fh * 0.95), fw, fh);
      ctx.restore();
    };
    const centred = (f, x, y, s, alpha = 1) => {
      if (!f) return;
      ctx.save();
      ctx.globalAlpha *= alpha;
      const w = f.w * s, h = f.h * s;
      ctx.drawImage(f.img, f.x, f.y, f.w, f.h, Math.round(x - w / 2), Math.round(y - h / 2), Math.round(w), Math.round(h));
      ctx.restore();
    };
    const shadow = (x, y, rx, a = 0.35) => {
      ctx.fillStyle = `rgba(40, 18, 8, ${a})`;
      ctx.beginPath();
      ctx.ellipse(Math.round(x), Math.round(y), rx, Math.max(2, rx * 0.36), 0, 0, Math.PI * 2);
      ctx.fill();
    };

    const bp = (t - grid.offset) / beat;
    const beatN = Math.floor(bp);
    const k = envelope(kick, t, 0.14);
    const fi = lastAt(flash, t);
    const fdt = fi >= 0 ? t - flash[fi].t : 99;
    const pdt = t - peak;
    ctx.imageSmoothingEnabled = false;

    // --- shake: recent blasts nearby, hard kicks, the big hits
    let shake = 0;
    for (let j = lastAt(dead, t); j >= 0 && t - dead[j].t < 0.12; j--) shake += dead[j].e.by === "shot" ? 0.6 : 1.2;
    if (fdt < 0.25) shake += 3 * (1 - fdt / 0.25);
    if (pdt > 0 && pdt < 1.6) shake += 4 * (1 - pdt / 1.6);
    shake = Math.min(5, shake + (k > 0.95 ? 1 : 0));
    const sx = Math.round((hash(Math.floor(t * 30), 1) - 0.5) * shake);
    const sy = Math.round((hash(Math.floor(t * 30), 2) - 0.5) * shake);
    ctx.save();
    ctx.translate(sx, sy);

    // --- the desert floor
    const sand = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(W, H) * 0.75);
    sand.addColorStop(0, "#c98f52");
    sand.addColorStop(0.55, "#9a6034");
    sand.addColorStop(1, "#4a2616");
    ctx.fillStyle = sand;
    ctx.fillRect(-8, -8, W + 16, H + 16);
    // wind ripples in the sand, drifting
    ctx.fillStyle = "rgba(255, 214, 150, 0.16)";
    for (let j = 0; j < 46; j++) {
      const y = Math.floor(hash(j, 1) * (H + 20)) - 10;
      const x = ((hash(j, 2) * (W + 80) + t * 6) % (W + 80)) - 40;
      const len = 10 + hash(j, 3) * 26;
      for (let q = 0; q < len; q += 1) ctx.fillRect(Math.round(x + q), Math.round(y + Math.sin((x + q) * 0.18) * 1.5), 1, 1);
    }
    ctx.fillStyle = "rgba(60, 28, 12, 0.35)";
    for (let j = 0; j < 60; j++) ctx.fillRect(Math.floor(hash(j, 8) * W), Math.floor(hash(j, 9) * H), 1 + (j % 3 === 0), 1);

    // --- the sun disc under the hero: rings and glyph ticks, glowing on the kicks
    const glow = 0.25 + 0.5 * k + (pdt > 0 && pdt < 3 ? 0.5 * (1 - pdt / 3) : 0);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ELL);
    ctx.fillStyle = `rgba(255, 196, 64, ${0.08 + 0.12 * glow})`;
    ctx.beginPath(); ctx.arc(0, 0, 36, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `rgba(255, 220, 110, ${0.45 + 0.4 * glow})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, 27, 0, Math.PI * 2); ctx.stroke();
    const spin = bp * 0.05;
    ctx.fillStyle = `rgba(255, 236, 160, ${0.5 + 0.4 * glow})`;
    for (let q = 0; q < 16; q++) {
      const a = spin + (q / 16) * Math.PI * 2;
      const r = 30.5;
      ctx.fillRect(Math.round(Math.cos(a) * r) - 1, Math.round(Math.sin(a) * r) - 1, q % 4 === 0 ? 3 : 2, q % 4 === 0 ? 3 : 2);
    }
    ctx.restore();

    // --- shockwave rings from the big hits
    const ring = (t0, R, life, col, wid) => {
      const age = (t - t0) / life;
      if (age < 0 || age > 1) return;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ELL);
      ctx.strokeStyle = `rgba(${col}, ${(1 - age) * 0.85})`;
      ctx.lineWidth = wid * (1 - age) + 1;
      ctx.beginPath();
      ctx.arc(0, 0, 20 + age * R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    };
    for (let j = novas.length - 1; j >= 0 && t - novas[j].t < 2; j--) {
      ring(novas[j].t, novas[j].R + 20, 0.7, "255, 226, 120", 5);
      ring(novas[j].t + 0.08, novas[j].R * 0.7, 0.6, "255, 255, 236", 2);
    }
    if (pdt > 0) {
      // the lead ring runs with the blasts (they go up at 190 px a second)
      ring(peak + 0.08, 190 * 2.6, 2.6, "255, 236, 150", 9);
      ring(peak + 0.2, 190 * 2.2, 2.2, "255, 255, 255", 4);
      ring(peak + 0.4, 190 * 2, 2, "255, 170, 60", 6);
    }

    // --- who is on the floor at t
    const drawables = [];
    const hi = lastAt(foes, t, "t0");
    for (let j = 0; j <= hi; j++) {
      const e = foes[j];
      if (t >= e.die) continue;
      const p = where(e, t);
      if (p.x < -40 || p.x > W + 40 || p.y < -50 || p.y > H + 60) continue;
      drawables.push({ y: p.y, fn: () => drawFoe(e, p) });
    }
    // the hero
    const si = lastAt(steps, t);
    const from = si > 0 ? STEPS[(si - 1) % STEPS.length] : [0, 0];
    const to = si >= 0 ? STEPS[si % STEPS.length] : [0, 0];
    const sp = si >= 0 ? ease((t - steps[si].t) / 0.2) : 1;
    let hx = cx + from[0] + (to[0] - from[0]) * sp;
    let hy = cy + (from[1] + (to[1] - from[1]) * sp) * ELL;
    if (pdt > 0) { const back = ease(pdt / 0.6); hx += (cx - hx) * back; hy += (cy - hy) * back; }
    const moving = si >= 0 && t - steps[si].t < 0.3 && pdt < 0;
    const shotI = lastAt(shots, t);
    let dir = "down";
    if (shotI >= 0 && t - shots[shotI].t < 0.6) dir = shots[shotI].dir;
    else if (moving) dir = facing(to[0] - from[0], to[1] - from[1] || 0.1);
    if (pdt > 0 && pdt < 1.4) dir = ["down", "right", "up", "left"][Math.floor(pdt * 10) % 4]; // spins through the blast
    drawables.push({ y: hy, fn: () => drawHero(hx, hy, dir, moving, shotI) });
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.fn();

    function drawFoe(e, p) {
      const kd = e.k;
      const bpe = (t - e.t0) / beat;
      if (e.kind === "scarab") {
        shadow(p.x, p.y, 6, 0.3);
        const vx = -Math.cos(p.a), vy = -Math.sin(p.a);
        const rot = (Math.round(Math.atan2(vy, vx) / (Math.PI / 2)) * Math.PI) / 2 + Math.PI / 2;
        const fs = group(kd.sheet, p.arrived ? "crawl" : "fly") ?? anyGroup(kd.sheet);
        feet(frame(fs, Math.floor(t * 14) + e.i), p.x, p.y - (p.arrived ? 2 : 6), kd.w, kd.h, { rot });
        return;
      }
      if (e.kind === "pyramid") {
        shadow(p.x, p.y, 12 - p.air * 0.6, 0.35);
        const st = p.step;
        const fi2 = st < 0 || st >= 1 ? 0 : st < 0.15 ? 1 : st < 0.75 ? 2 : 3;
        feet(frame(group(kd.sheet, "hop") ?? anyGroup(kd.sheet), fi2), p.x, p.y - p.air, kd.w, kd.h);
        return;
      }
      if (e.kind === "cobra") {
        shadow(p.x, p.y, 9, 0.3);
        feet(frame(group(kd.sheet, "sway") ?? anyGroup(kd.sheet), Math.floor(bpe * 2) + e.i), p.x, p.y, kd.w, kd.h);
        return;
      }
      shadow(p.x, p.y, kd.w * 0.32, 0.35);
      const d = facing(-Math.cos(p.a), -Math.sin(p.a));
      const fs = group(kd.sheet, `${d}_walk`) ?? anyGroup(kd.sheet);
      feet(frame(fs, Math.floor(bpe * 2) + (e.i & 1)), p.x, p.y, kd.w, kd.h);
    }

    function drawHero(x, y, d, mov, si2) {
      shadow(x, y - 1, 17, 0.4);
      const g = mov ? `${d}_walk` : `${d}_idle`;
      const fs = group(HERO, g) ?? anyGroup(HERO);
      const fr = mov ? Math.floor((t - steps[si].t) / 0.075) : beatN;
      // victory hops on the beat after the finale
      const hop = pdt > 1.4 ? Math.max(0, Math.sin(((bp % 1) + 1) * Math.PI)) * 4 * (bp % 2 < 1 ? 1 : 0) : 0;
      feet(frame(fs, fr), x, y - hop, 48, 64);
      // muzzle flash on each shot
      if (si2 >= 0 && t - shots[si2].t < 0.06 && d !== "up") {
        const m = { down: [7, -20], left: [-23, -27], right: [23, -27] }[d];
        ctx.fillStyle = "#fffbe0";
        ctx.fillRect(Math.round(x + m[0]) - 2, Math.round(y + m[1]) - 2, 5, 5);
        ctx.fillStyle = GOLD;
        ctx.fillRect(Math.round(x + m[0]) - 4, Math.round(y + m[1]), 9, 1);
        ctx.fillRect(Math.round(x + m[0]), Math.round(y + m[1]) - 4, 1, 9);
      }
    }

    // --- bolts in flight
    for (let j = shotI; j >= 0 && t - shots[j].t < 0.8; j--) {
      const s = shots[j];
      if (t > s.end) continue;
      const e = foes[s.foe];
      const p = where(e, s.end);
      const m = { down: [7, -20], left: [-23, -27], right: [23, -27], up: [0, -40] }[s.dir];
      const x0 = cx + m[0], y0 = cy + m[1];
      const x1 = p.x, y1 = p.y - e.k.h * 0.45;
      const u = clamp((t - s.t) / (s.end - s.t));
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
      const bx = x0 + (x1 - x0) * u, by = y0 + (y1 - y0) * u;
      ctx.strokeStyle = "rgba(255, 180, 40, 0.8)";
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(bx - ux * 12, by - uy * 12); ctx.lineTo(bx, by); ctx.stroke();
      ctx.strokeStyle = "#fffbe0";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(bx - ux * 7, by - uy * 7); ctx.lineTo(bx, by); ctx.stroke();
    }

    // --- blasts: the boom sheet plus gold sparks thrown out with drag
    const booms = group(BOOM, "boom") ?? anyGroup(BOOM);
    const blast = (x, y, t0, size, seed, sparks, col = GOLD) => {
      const age = t - t0;
      if (age < 0 || age > 1.1) return;
      const fr = Math.floor(age / 0.07);
      if (fr < 6) centred(frame(booms, fr), x, y, size);
      for (let q = 0; q < sparks; q++) {
        const a = hash(seed, q) * Math.PI * 2;
        const v = (60 + hash(seed, q + 50) * 120) * size;
        const dd = (v * (1 - Math.exp(-age * 4))) / 4;
        const life = 0.5 + hash(seed, q + 90) * 0.5;
        if (age > life) continue;
        ctx.fillStyle = q % 3 === 0 ? "#fffbe0" : col;
        ctx.fillRect(Math.round(x + Math.cos(a) * dd), Math.round(y + Math.sin(a) * dd * ELL + age * age * 30), q % 4 === 0 ? 2 : 1, q % 4 === 0 ? 2 : 1);
      }
    };
    for (let j = lastAt(dead, t); j >= 0 && t - dead[j].t < 1.1; j--) {
      const d = dead[j];
      const big = d.e.by === "finale" ? 1.5 : d.e.by === "nova" ? 1.2 : 1;
      blast(d.at.x, d.at.y - d.e.k.h * 0.45, d.t, (d.e.kind === "anubis" ? 1.3 : d.e.kind === "scarab" ? 0.7 : 1) * big, d.e.i, d.e.by === "shot" ? 8 : 14);
    }
    for (let j = fireworks.length - 1; j >= 0; j--) {
      const fw = fireworks[j];
      if (t < fw.t || t - fw.t > 1.6) continue;
      blast(fw.x, fw.y, fw.t, 1.6 + 0.6 * fw.v, 5000 + fw.j, 28, fw.j % 3 === 0 ? "#7fd3ff" : fw.j % 3 === 1 ? GOLD : "#ff9a3c");
    }
    // gold dust drifting down after the finale
    if (pdt > 0.2) {
      const amt = Math.min(1, (pdt - 0.2) / 2) * Math.max(0, Math.min(1, (duration - t) / 3));
      ctx.fillStyle = GOLD;
      for (let q = 0; q < 90 * amt; q++) {
        const x = (hash(q, 3) * W + Math.sin(t * 1.3 + q) * 8) % W;
        const y = (hash(q, 4) * H + (t - peak) * (14 + hash(q, 5) * 18)) % (H + 10);
        ctx.fillRect(Math.round(x), Math.round(y), 1, 1 + (q % 5 === 0));
      }
    }
    ctx.restore();

    // --- flashes: white on the big hits, gold for the finale
    if (fdt < 0.4 && pdt < 0) {
      ctx.fillStyle = `rgba(255, 250, 225, ${0.6 * Math.exp(-fdt / 0.09)})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (pdt > 0 && pdt < 1.2) {
      ctx.fillStyle = `rgba(255, 236, 170, ${0.85 * Math.exp(-pdt / 0.25)})`;
      ctx.fillRect(0, 0, W, H);
    }
    // a dark edge, like a lens
    const vig = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.35, cx, cy, Math.max(W, H) * 0.72);
    vig.addColorStop(0, "rgba(0, 0, 0, 0)");
    vig.addColorStop(1, "rgba(10, 4, 0, 0.55)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    // --- titles and the count
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const font = (px) => `${px}px Athena, "Press Start 2P", monospace`;
    const text = (s, x, y, px, color) => {
      ctx.font = font(px);
      ctx.fillStyle = "#000";
      ctx.fillText(s, x + 1, y + 1);
      ctx.fillStyle = color;
      ctx.fillText(s, x, y);
    };
    const fitPx = (s, maxW, px) => {
      ctx.font = font(px);
      const w = ctx.measureText(s).width || 1;
      return Math.max(6, Math.floor(px * Math.min(1, maxW / w)));
    };
    if (t < 4) {
      ctx.save();
      ctx.globalAlpha = clamp((4 - t) / 0.6);
      ctx.fillStyle = "rgba(20, 8, 0, 0.6)";
      const boxH = TALL ? 60 : 54;
      const y0 = H * 0.3 - boxH / 2;
      ctx.fillRect(0, y0, W, boxH);
      const drop = (1 - clamp(t / 0.5)) * -20;
      text(title, cx, y0 + 20 + drop, fitPx(title, W - 20, TALL ? 22 : 28), GOLD);
      if (artist) text(artist, cx, y0 + 42, fitPx(artist, W - 16, 9), INK);
      ctx.restore();
    } else if (pdt > 2 && t > duration - 6) {
      ctx.save();
      ctx.globalAlpha = clamp((t - (duration - 6)) / 1);
      text(title, cx, H * 0.2, fitPx(title, W - 20, TALL ? 20 : 26), GOLD);
      text("THE SWARM IS DUST", cx, H * 0.2 + 22, fitPx("THE SWARM IS DUST", W - 20, 9), INK);
      ctx.restore();
    } else {
      const topY = TALL ? 36 : 12;
      text(title, cx, topY, fitPx(title, W - 120, TALL ? 13 : 11), GOLD);
    }
    const slain = dead.length ? lastAt(dead, t) + 1 : 0;
    ctx.textAlign = "left";
    text(`SLAIN ${String(slain).padStart(4, "0")}`, 6, H - 9, 8, GOLD);
    ctx.textAlign = "right";
    text(`${Math.round(grid.bpm)} BPM ${(((beatN % 4) + 4) % 4) + 1}/4`, W - 6, H - 9, 7, INK);
    ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
    ctx.fillRect(0, H - 2, W, 2);
    ctx.fillStyle = GOLD;
    ctx.fillRect(0, H - 2, Math.round(W * clamp(t / duration)), 2);
  }

  return {
    w: W, h: H, names, draw, bpm: grid.bpm, duration, peak,
    stats: { foes: foes.length, shots: shots.length, novas: novas.length, fireworks: fireworks.length },
    foes, shots, novas, fireworks,
  };
}
