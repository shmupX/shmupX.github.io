// MV Creator's WORD CLOUD: a ranked list turned into a word cloud that builds
// itself to the music.
//
// The list is plain text, one item per line, grouped under "# NAME" headers,
// first line = #1:
//
//   = 2002                      the cloud's title (its centre word)
//   # MUSIC
//   How You Remind Me | Nickelback
//   Dilemma | Nelly feat. Kelly Rowland
//   # GAMES
//   Grand Theft Auto: Vice City
//   // a comment
//
// Two clouds come out of it. PHRASES: every title, weighted by its rank, and
// every name after the "|", weighted by the ranks of everything it is on.
// WORDS: every word of those, stop words left out, a word said twice counting
// twice ("GRAND THEFT AUTO" is on two games, so it is the biggest).
//
// The video counts each group down (#10 to #1), one item every few bars, each
// shown big and then flown to its place in the cloud; the whole cloud then
// pulses on the beat, breaks into its WORDS cloud, and ends on a credits card.
//
// Like the rest of the stage, every frame is worked out from the time t alone
// (no running state), so scrubbing, pausing and frame-by-frame rendering all
// draw the same frame. Nothing here touches the DOM: drawCloud takes any 2D
// context, so the browser stage (WordCloud.svelte) and the MP4 renderer
// (scripts/render-cloud.mjs) draw with the same code.

export const STOP = new Set(
  ("a an and the of in on at to for from by with feat featuring ft vs x it its is are was be you your me my i " +
    "we us our he she they them his her what whats got get u o oh yeah").split(" "),
);

const PALETTE = [
  ["#ff4fd8", "#ff8ae6", "#c86bff", "#ff6b9a"],
  ["#4ff0ff", "#7dff6a", "#3cc8ff", "#b6ff4f"],
  ["#ffa630", "#ffd23c", "#ff7a3c", "#fff06b"],
];
const NAME_COLOR = "#ffd23c";
const TITLE_COLOR = "#ffffff";

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (v) => (v = clamp(v), v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
const pop = (v) => {
  v = clamp(v);
  const c = 1.70158 * 1.4;
  return 1 + (c + 1) * Math.pow(v - 1, 3) + c * Math.pow(v - 1, 2);
};

/** A small seeded random, so the same list always lays out the same way. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function hashText(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Reads the list text.
 * @returns {{ title: string, groups: { name: string, items: { rank: number, title: string, by: string[] }[] }[] }}
 */
export function parseList(text) {
  const out = { title: "", groups: [] };
  let group = null;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("//")) continue;
    if (line.startsWith("=")) {
      out.title = line.slice(1).trim();
      continue;
    }
    if (line.startsWith("#")) {
      group = { name: line.replace(/^#+/, "").trim() || `LIST ${out.groups.length + 1}`, items: [] };
      out.groups.push(group);
      continue;
    }
    if (!group) out.groups.push((group = { name: "TOP", items: [] }));
    const [title, by = ""] = line.split("|").map((s) => s.trim());
    if (!title) continue;
    const names = by
      ? by.split(/\s+(?:feat\.?|featuring|ft\.?|with|&|x)\s+|\s*,\s*/i).map((s) => s.trim()).filter(Boolean)
      : [];
    group.items.push({ rank: group.items.length + 1, title, by: names });
  }
  return out;
}

/**
 * The cloud's entries. mode "phrases": titles and names. mode "words": every
 * word of them, stop words left out.
 * @returns {{ id: string, text: string, weight: number, group: number, kind: "title" | "item" | "name" | "word", rank: number, first: string }[]}
 */
export function cloudEntries(list, mode = "phrases") {
  const out = [];
  const total = (g) => g.items.length;
  if (mode === "words") {
    const words = new Map();
    list.groups.forEach((g, gi) => {
      for (const it of g.items) {
        const w = total(g) + 1 - it.rank;
        const said = `${it.title} ${it.by.join(" ")}`.toUpperCase().split(/[^\p{L}\p{N}']+/u);
        for (let tok of said) {
          tok = tok.replace(/^'+|'+$/g, "");
          const key = tok.toLowerCase().replace(/'s$/, "").replace(/'/g, "");
          if (!key || STOP.has(key) || (key.length < 2 && !/\d/.test(key))) continue;
          const e = words.get(key) ?? { id: "w:" + key, text: tok, weight: 0, group: gi, kind: "word", rank: 99, first: "", best: 0 };
          e.weight += w;
          if (w > e.best) (e.best = w), (e.group = gi), (e.first = `${gi}:${it.rank}`);
          e.rank = Math.min(e.rank, it.rank);
          words.set(key, e);
        }
      }
    });
    for (const e of words.values()) delete e.best, out.push(e);
  } else {
    const names = new Map();
    list.groups.forEach((g, gi) => {
      for (const it of g.items) {
        const w = total(g) + 1 - it.rank;
        out.push({ id: `i:${gi}:${it.rank}`, text: it.title.toUpperCase(), weight: w, group: gi, kind: "item", rank: it.rank, first: `${gi}:${it.rank}` });
        it.by.forEach((name, ni) => {
          const key = name.toLowerCase();
          const e = names.get(key) ?? { id: "n:" + key, text: name.toUpperCase(), weight: 0, group: gi, kind: "name", rank: 99, first: "" };
          e.weight += w * (ni === 0 ? 0.7 : 0.4); // a featured name counts for less
          e.rank = Math.min(e.rank, it.rank);
          names.set(key, e);
        });
      }
    });
    out.push(...names.values());
    if (list.title) {
      const top = Math.max(1, ...out.map((e) => e.weight));
      out.push({ id: "t:title", text: list.title.toUpperCase(), weight: top * 1.6, group: -1, kind: "title", rank: 0, first: "" });
    }
  }
  return out.sort((a, b) => b.weight - a.weight || a.text.localeCompare(b.text));
}

/**
 * Places the entries on a w×h stage: biggest first, each walking out along a
 * spiral from the middle until it fits without touching another. Shrinks the
 * whole cloud and tries again until everything fits.
 * measure(text, px) gives a line's width at a font size.
 */
export function layoutCloud(entries, { w, h, measure, seed = 2002, rotate = false, fill = 0.9 }) {
  if (!entries.length || w < 10 || h < 10) return [];
  const top = entries[0].weight || 1;
  const widths = entries.map((e) => measure(e.text, 100) / 100); // width per px of font
  const margin = Math.min(w, h) * 0.04;
  let maxPx = h * (rotate ? 0.2 : 0.16);
  for (let attempt = 0; attempt < 40; attempt++, maxPx *= 0.92) {
    const minPx = Math.max(8, maxPx * 0.22);
    const r = rng(seed);
    const placed = [];
    const boxes = [];
    let ok = true;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      let px = minPx + (maxPx - minPx) * Math.pow(e.weight / top, 0.75);
      // Never wider than the stage.
      px = Math.min(px, (w - 2 * margin) / Math.max(0.1, widths[i]));
      const rot = rotate && i > 2 && r() < 0.3 ? -Math.PI / 2 : 0;
      const tw = widths[i] * px;
      const th = px * 0.92;
      const bw = rot ? th : tw;
      const bh = rot ? tw : th;
      const pad = px * 0.12;
      const start = r() * Math.PI * 2;
      const step = Math.max(2, Math.min(w, h) * 0.006);
      let spot = null;
      for (let k = 0; k < 6000 && !spot; k++) {
        const a = start + k * 0.17;
        const rad = step * k * 0.17;
        if (rad > Math.max(w, h)) break;
        const x = w / 2 + Math.cos(a) * rad * (w / h) * 0.9;
        const y = h / 2 + Math.sin(a) * rad;
        const x0 = x - bw / 2;
        const y0 = y - bh / 2;
        if (x0 < margin || y0 < margin || x0 + bw > w - margin || y0 + bh > h - margin) continue;
        let hit = false;
        for (const b of boxes) {
          if (x0 < b.x1 + pad && x0 + bw > b.x0 - pad && y0 < b.y1 + pad && y0 + bh > b.y0 - pad) {
            hit = true;
            break;
          }
        }
        if (!hit) spot = { x, y };
      }
      if (!spot) {
        ok = false;
        break;
      }
      boxes.push({ x0: spot.x - bw / 2, y0: spot.y - bh / 2, x1: spot.x + bw / 2, y1: spot.y + bh / 2 });
      placed.push({ ...e, x: spot.x, y: spot.y, px, rot, tw });
    }
    if (ok) {
      // Fill the stage: scale the whole cloud about the middle.
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const b of boxes) (x0 = Math.min(x0, b.x0)), (y0 = Math.min(y0, b.y0)), (x1 = Math.max(x1, b.x1)), (y1 = Math.max(y1, b.y1));
      const k = Math.min(1.6, (w * fill) / (x1 - x0), (h * fill) / (y1 - y0));
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      if (k > 1.02) for (const p of placed) (p.x = w / 2 + (p.x - cx) * k), (p.y = h / 2 + (p.y - cy) * k), (p.px *= k), (p.tw *= k);
      return placed;
    }
  }
  return [];
}

/**
 * When everything happens, from the track's beat grid. A slot is one item of
 * the countdown: shown big, then flown into the cloud.
 */
export function cloudScore(list, { duration, bpm = 120, offset = 0, beatsPerBar = 4 }) {
  const beat = 60 / (bpm || 120);
  const bar = beat * beatsPerBar;
  const D = Math.max(10, duration || 60);
  const onBar = (s) => offset + Math.max(0, Math.round((s - offset) / bar)) * bar;
  const order = [];
  list.groups.forEach((g, gi) => [...g.items].reverse().forEach((it) => order.push({ gi, ...it, key: `${gi}:${it.rank}` })));
  const introEnd = onBar(Math.max(3, offset + 2 * bar));
  const countStart = introEnd + bar; // the title flies into the middle first
  const outroAt = D - Math.max(8, 4 * bar);
  const n = Math.max(1, order.length);
  const bars = Math.max(1, Math.round((D * 0.68 - countStart) / (n * bar)));
  const len = bars * bar;
  const slots = order.map((it, i) => ({ ...it, start: countStart + i * len, len }));
  const countEnd = countStart + n * len;
  const wordsAt = Math.min(outroAt - 4 * bar, countEnd + 4 * bar);
  return { beat, bar, offset, duration: D, introEnd, countStart, slots, countEnd, wordsAt, outroAt, beatsPerBar };
}

/** Everything drawCloud needs that does not change from frame to frame. */
export function prepareCloud(text, { w, h, font, measureCtx, bpm, offset, duration, beatsPerBar }) {
  const list = parseList(text);
  const measure = (s, px) => {
    measureCtx.font = `700 ${px}px ${font}`;
    return measureCtx.measureText(s).width * 1.04 + px * 0.2;
  };
  const phrases = layoutCloud(cloudEntries(list, "phrases"), { w, h, measure, seed: hashText(text) || 2002 });
  const words = layoutCloud(cloudEntries(list, "words"), { w, h, measure, seed: (hashText(text) ^ 0x2002) >>> 0, rotate: true, fill: 0.94 });
  const score = cloudScore(list, { duration, bpm, offset, beatsPerBar });
  const slotOf = new Map(score.slots.map((s) => [s.key, s]));
  // Each phrase arrives in the first slot that names it.
  for (const p of phrases) {
    if (p.kind === "title") p.at = score.introEnd;
    else if (p.kind === "item") p.at = slotOf.get(p.first)?.start ?? score.introEnd;
    else {
      const firsts = score.slots.filter((s) => s.by.some((n) => n.toUpperCase() === p.text));
      p.at = firsts.length ? firsts[0].start : score.introEnd;
    }
  }
  phrases.forEach((p, i) => (p.color = colorOf(p, i)));
  // The camera: while the cloud is still small it is zoomed in on what has
  // arrived so far, and pulls back a little with every item.
  const fit = (until) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of phrases) {
      if (p.at > until) continue;
      x0 = Math.min(x0, p.x - p.tw / 2), x1 = Math.max(x1, p.x + p.tw / 2);
      y0 = Math.min(y0, p.y - p.px * 0.5), y1 = Math.max(y1, p.y + p.px * 0.5);
    }
    if (x0 === Infinity) return { z: 1, cx: w / 2, cy: h / 2 };
    return { z: Math.max(1, Math.min(1.8, (w * 0.86) / (x1 - x0), (h * 0.8) / (y1 - y0))), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  };
  const cams = [fit(score.introEnd), ...score.slots.map((sl) => fit(sl.start))];
  words.forEach((p, i) => {
    p.color = colorOf(p, i);
    p.order = i;
  });
  return { list, phrases, words, score, w, h, font, cams };
}

function colorOf(p, i) {
  if (p.kind === "title") return TITLE_COLOR;
  if (p.kind === "name") return NAME_COLOR;
  const pal = PALETTE[(p.group < 0 ? 0 : p.group) % PALETTE.length];
  return p.rank === 1 ? "#ffffff" : pal[i % pal.length];
}

/**
 * Draws one frame of the word cloud video at time t.
 * level(t) gives the track's loudness 0..1 (or 0 without a track).
 */
export function drawCloud(ctx, prep, t, level = () => 0) {
  const { w: W, h: H, score, phrases, words, font, list } = prep;
  const u = Math.min(W, H) / 100;
  const beatN = (t - score.offset) / score.beat;
  const phase = beatN >= 0 ? beatN - Math.floor(beatN) : 0;
  const bump = beatN >= 0 ? Math.pow(1 - phase, 3) : 0;
  const lvl = level(t);
  const slot = score.slots.find((s) => t >= s.start && t < s.start + s.len) ?? null;
  const group = slot ? slot.gi : t < score.countStart ? -1 : 2;

  background(ctx, W, H, t, group, bump, lvl, u, score);

  // ------------------------------------------------ the phrases cloud
  const wordsT = clamp((t - score.wordsAt) / (score.bar * 2));
  const heroK = slot ? heroAmount(t, slot) : 0;
  const introK = t < score.introEnd ? 1 : 0;
  if (wordsT < 1) {
    const dim = 1 - 0.7 * Math.max(heroK, introK);
    const cam = camAt(prep, t, slot);
    for (const p of phrases) {
      if (t < p.at) continue;
      const fly = p.at === (slot?.start ?? -1) || (p.kind === "title" && t < score.introEnd + score.bar);
      let x = W / 2 + (p.x - cam.cx) * cam.z, y = H / 2 + (p.y - cam.cy) * cam.z, px = p.px * cam.z, alpha = dim, rot = p.rot;
      const to = { x, y, px };
      if (fly) {
        const f = p.kind === "title" ? flyAmountTitle(t, score) : flyAmount(t, slot);
        if (f <= 0) continue; // still on the hero card
        const hero = heroSpot(p, W, H, u, measureW(ctx, font, p.text));
        x = hero.x + (to.x - hero.x) * ease(f);
        y = hero.y + (to.y - hero.y) * ease(f);
        px = hero.px + (to.px - hero.px) * ease(f);
        alpha = 1;
      }
      // After the countdown: a spotlight walks the #1s and the names, one a beat.
      let glow = 0;
      if (t >= score.countEnd && beatN >= 0) {
        const tops = phrases.filter((q) => q.kind !== "title" && (q.rank === 1 || q.kind === "name"));
        if (tops[Math.floor(beatN) % tops.length] === p) glow = bump;
      }
      const s = 1 + 0.05 * bump * (0.4 + lvl) + 0.12 * glow;
      if (wordsT > 0) {
        // Breaking up: every phrase falls back to the middle and goes.
        const k = ease(wordsT);
        x += (W / 2 - x) * k;
        y += (H / 2 - y) * k;
        px *= 1 - 0.7 * k;
        alpha *= 1 - k;
      }
      text(ctx, p.text, x, y, px * s, p.color, font, alpha, rot, glow);
    }
  }

  // ------------------------------------------------ the words cloud
  if (t >= score.wordsAt + score.bar) {
    const spread = score.bar * 3;
    const n = Math.max(1, words.length);
    const tops = words.slice(0, Math.min(12, n));
    for (const p of words) {
      const at = score.wordsAt + score.bar + (p.order / n) * spread;
      const k = clamp((t - at) / (score.beat * 1.5));
      if (k <= 0) continue;
      const pk = pop(k);
      const x = W / 2 + (p.x - W / 2) * ease(k);
      const y = H / 2 + (p.y - H / 2) * ease(k);
      let glow = 0;
      if (t > score.wordsAt + score.bar + spread && beatN >= 0 && tops[Math.floor(beatN) % tops.length] === p) glow = bump;
      const s = pk * (1 + 0.06 * bump * (0.4 + lvl) + 0.15 * glow);
      const out = t > score.outroAt ? 1 - 0.65 * clamp((t - score.outroAt) / 1.2) : 1;
      text(ctx, p.text, x, y, p.px * s, p.color, font, clamp(k * 3) * out, p.rot, glow);
    }
  }

  // ------------------------------------------------ the cards on top
  if (introK) introCard(ctx, t, W, H, u, font, list, score, bump);
  if (slot && heroK > 0) heroCard(ctx, t, slot, W, H, u, font, list, bump, heroK);
  if (t >= score.wordsAt && t < score.wordsAt + score.bar * 1.5) {
    const k = clamp((t - score.wordsAt) / (score.bar * 0.4)) * (1 - clamp((t - score.wordsAt - score.bar) / (score.bar * 0.5)));
    label(ctx, "EVERY WORD", W / 2, H / 2, 11 * u * pop(clamp((t - score.wordsAt) / 0.5)), "#ffffff", font, k, true);
  }
  if (t >= score.outroAt) outroCard(ctx, t, W, H, u, font, list, score);
}

// ------------------------------------------------------------ timing bits

/** The camera at t: between two slots' framings while an item flies in. */
function camAt(prep, t, slot) {
  const { cams, score } = prep;
  if (t < score.countStart) return cams[0];
  if (!slot) return cams[cams.length - 1];
  const i = score.slots.indexOf(slot);
  const a = cams[i];
  const b = cams[i + 1];
  const k = ease(flyAmount(t, slot));
  return { z: a.z + (b.z - a.z) * k, cx: a.cx + (b.cx - a.cx) * k, cy: a.cy + (b.cy - a.cy) * k };
}

/** How much of the hero card shows in a slot (1 = all of it). */
function heroAmount(t, slot) {
  const k = (t - slot.start) / slot.len;
  if (k < 0.5) return 1;
  return 1 - clamp((k - 0.5) / 0.12);
}
/** How far a slot's item has flown from the hero card to the cloud. */
function flyAmount(t, slot) {
  return slot ? clamp(((t - slot.start) / slot.len - 0.5) / 0.28) : 1;
}
function flyAmountTitle(t, score) {
  return clamp((t - score.introEnd) / (score.bar * 0.9));
}

function measureW(ctx, font, s) {
  ctx.font = `700 100px ${font}`;
  return ctx.measureText(s).width / 100;
}

/** Where a phrase sits on the hero card, so it can fly from there. */
function heroSpot(p, W, H, u, per) {
  if (p.kind === "title") return { x: W / 2, y: H * 0.42, px: Math.min(34 * u, (W * 0.8) / per) };
  if (p.kind === "name") return { x: W / 2, y: H * 0.64, px: Math.min(7 * u, (W * 0.86) / per) };
  return { x: W / 2, y: H * 0.5, px: Math.min(12 * u, (W * 0.88) / per) };
}

// ------------------------------------------------------------ drawing bits

function background(ctx, W, H, t, group, bump, lvl, u, score) {
  const tint = group === 0 ? ["#1d0030", "#05000b"] : group === 1 ? ["#00222a", "#00070a"] : group === 2 ? ["#241000", "#0a0300"] : ["#0b0b2a", "#000000"];
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, tint[0]);
  g.addColorStop(1, tint[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Stars, twinkling on their own clocks.
  const r = rng(2002);
  for (let i = 0; i < 140; i++) {
    const x = r() * W;
    const y = r() * H * 0.62;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * (0.6 + r() * 2) + r() * 6.28));
    ctx.fillStyle = `rgba(255,255,255,${0.5 * tw})`;
    const s = (r() < 0.12 ? 2.2 : 1.2) * u * 0.18;
    ctx.fillRect(x, y, s, s);
  }
  // A floor grid scrolling toward the viewer, one line a beat.
  const hz = H * 0.66;
  ctx.save();
  ctx.globalAlpha = 0.5 + 0.3 * bump;
  ctx.strokeStyle = group === 1 ? "#24e0ff" : group === 2 ? "#ffa630" : "#ff4fd8";
  ctx.lineWidth = Math.max(1, u * 0.2);
  const beatN = Math.max(0, (t - score.offset) / score.beat);
  const f = beatN - Math.floor(beatN);
  for (let i = 0; i < 12; i++) {
    const z = (i + 1 - f) / 12;
    const y = hz + (H - hz) * z * z;
    ctx.globalAlpha = (0.15 + 0.6 * z) * (0.6 + 0.4 * bump);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  for (let i = -12; i <= 12; i++) {
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.moveTo(W / 2 + i * W * 0.02, hz);
    ctx.lineTo(W / 2 + i * W * 0.16, H);
    ctx.stroke();
  }
  ctx.restore();
  // A downbeat on a loud bar lifts the whole stage a touch.
  const beatsPerBar = score.beatsPerBar || 4;
  if (beatN > 0 && Math.floor(beatN) % beatsPerBar === 0 && lvl > 0.55) {
    ctx.fillStyle = `rgba(255,255,255,${0.07 * bump})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function text(ctx, s, x, y, px, color, font, alpha = 1, rot = 0, glow = 0) {
  if (alpha <= 0.01 || px < 1) return;
  ctx.save();
  ctx.globalAlpha = clamp(alpha);
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.round(px)}px ${font}`;
  if (glow > 0.05) {
    ctx.shadowColor = "#ffd23c";
    ctx.shadowBlur = px * 0.5 * glow;
  }
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, px * 0.13);
  ctx.strokeStyle = "#000";
  ctx.strokeText(s, 0, 0);
  ctx.shadowBlur = 0;
  ctx.fillStyle = glow > 0.5 ? "#ffd23c" : color;
  ctx.fillText(s, 0, 0);
  ctx.restore();
}

function label(ctx, s, x, y, px, color, font, alpha = 1, outline = true, maxW = 0) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.font = `700 ${Math.round(px)}px ${font}`;
  if (maxW) {
    const m = ctx.measureText(s).width;
    if (m > maxW) ctx.font = `700 ${Math.round((px * maxW) / m)}px ${font}`;
  }
  ctx.globalAlpha = clamp(alpha);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (outline) {
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(2, px * 0.14);
    ctx.strokeStyle = "#000";
    ctx.strokeText(s, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
  ctx.restore();
}

function introCard(ctx, t, W, H, u, font, list, score, bump) {
  const k = clamp(t / 0.8);
  const out = 1 - clamp((t - (score.introEnd - 0.6)) / 0.6);
  const names = list.groups.map((g) => g.name.toUpperCase()).join(" + ");
  const n = Math.max(0, ...list.groups.map((g) => g.items.length));
  // The title itself is drawn as the cloud's centre word when it flies in.
  label(ctx, (list.title || "TOP").toUpperCase(), W / 2, H * 0.42, Math.min(34 * u, W * 0.3) * pop(k) * (1 + 0.04 * bump), "#ffffff", font, 1);
  label(ctx, `TOP ${n} / ${names}`, W / 2, H * 0.6, 6 * u, "#ffd23c", font, k * out, true, W * 0.9);
  label(ctx, "WORD CLOUD / MV CREATOR", W / 2, H * 0.68, 3.4 * u, "rgba(255,255,255,.85)", font, clamp((t - 0.6) / 0.8) * out);
}

function heroCard(ctx, t, slot, W, H, u, font, list, bump, heroK) {
  const k = clamp((t - slot.start) / 0.35);
  const g = list.groups[slot.gi];
  const pal = PALETTE[slot.gi % PALETTE.length];
  // A band behind the card.
  ctx.fillStyle = `rgba(0,0,0,${0.55 * heroK})`;
  ctx.fillRect(0, H * 0.3, W, H * 0.42);
  label(ctx, `${(g?.name || "").toUpperCase()} #${slot.rank}`, W / 2, H * 0.36, 6.5 * u * pop(k), pal[0], font, heroK);
  // The title and the names are drawn here only until they start to fly.
  const fly = flyAmount(t, slot);
  if (fly <= 0) {
    const per = measureW(ctx, font, slot.title.toUpperCase());
    const px = Math.min(12 * u, (W * 0.88) / per) * pop(clamp((t - slot.start - 0.1) / 0.35)) * (1 + 0.04 * bump);
    label(ctx, slot.title.toUpperCase(), W / 2, H * 0.5, px, slot.rank === 1 ? "#ffffff" : pal[(slot.rank + 1) % pal.length], font, 1);
    if (slot.by.length) {
      const by = slot.by.map((s) => s.toUpperCase()).join(" / ");
      label(ctx, by, W / 2, H * 0.64, 7 * u * pop(clamp((t - slot.start - 0.3) / 0.35)), NAME_COLOR, font, 1, true, W * 0.86);
    }
  }
}

function outroCard(ctx, t, W, H, u, font, list, score) {
  const k = clamp((t - score.outroAt) / 1.2);
  ctx.fillStyle = `rgba(0,0,0,${0.55 * k})`;
  ctx.fillRect(0, H * 0.3, W, H * 0.4);
  const names = list.groups.map((g) => g.name.toUpperCase()).join(" + ");
  label(ctx, (list.title || "").toUpperCase(), W / 2, H * 0.42, 22 * u * pop(k), "#ffffff", font, k);
  label(ctx, `TOP ${Math.max(0, ...list.groups.map((g) => g.items.length))} / ${names}`, W / 2, H * 0.55, 6 * u, "#ffd23c", font, clamp((t - score.outroAt - 0.4) / 1), true, W * 0.9);
  label(ctx, "WORD CLOUD / MV CREATOR / CODEMONKEY.GAMES", W / 2, H * 0.63, 3.2 * u, "rgba(255,255,255,.85)", font, clamp((t - score.outroAt - 0.9) / 1), true, W * 0.9);
  const end = clamp((t - (score.duration - 1.5)) / 1.5);
  if (end > 0) {
    ctx.fillStyle = `rgba(0,0,0,${end})`;
    ctx.fillRect(0, 0, W, H);
  }
}
