// MV Creator's ARCADE stage: an early-90s arcade street-fight scene (a
// rooftop by night, a crowd behind a chain-link fence, two brawlers, a HUD)
// that moves to the track. Everything is worked out from the time and the
// track's analysis (triggers.js analyse), so the stage in the browser,
// scrubbing, and scripts/render-arcade.mjs (the MP4 renderer) all draw the
// same frame. Drawn small (480x270, or 270x480 for 9:16) and meant to be
// blown up with hard pixel edges.
//
//   const arc = prepareArcade(analysis, { tall, intro, from, to, createCanvas });
//   arc.draw(ctx, t); // ctx is arc.w x arc.h
//
// Fonts: "Orbitron" and "Athena" (the 2028 game's pixel font) by those names.
// Titles come from opts.title / opts.artist / opts.subtitle.
//
// What the fighters do comes from cues (hits.js stageCues): { t, move, v }
// with move "punch" (a snare), "stomp" (a kick), "flicker" (a hat) or
// "special" (a flash: a flying kick and a white flash). A strike lands at the
// cue's exact time: the wind-up comes before it, the fist is all the way out
// on the frame nearest it, and the spark and shake start there. With no
// opts.cues, the track's own hits (analysis.hits) are the cues; an analysis
// from before hits.js falls back to its loudest onsets.

import { hitCues } from "./hits.js";

/**
 * A stand-in analysis from the project's own grid, for an ARCADE stage that
 * has cues (or a BPM) but no decoded track — a YouTube-only project, say.
 * prepareArcade needs level[] and duration; the fighters still follow cues.
 */
export function gridAnalysis(project) {
  const duration = Math.max(1, Number(project?.duration) || 30);
  const rate = 100;
  const n = Math.max(1, Math.ceil(duration * rate));
  const bpm = Number(project?.bpm) || 120;
  const offset = Number(project?.offset) || 0;
  const beat = 60 / bpm;
  const level = new Array(n);
  const onset = new Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const phase = ((((t - offset) / beat) % 1) + 1) % 1;
    const pulse = Math.exp(-phase * 5);
    const fade = t > duration - 8 ? Math.max(0, (duration - t) / 8) : 1;
    level[i] = (0.28 + 0.35 * pulse) * fade;
    onset[i] = phase < 0.015 ? 0.9 : 0.02;
  }
  return { rate, duration, level, onset, bpm, offset, grid: { bpm, offset } };
}

export function prepareArcade(A, opts = {}) {
  const createCanvas = opts.createCanvas ?? ((w, h) => {
    const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  });
  const TALL = !!opts.tall;
  const W = TALL ? 270 : 480, H = TALL ? 480 : 270;
  const a = { intro: opts.intro ?? "full" };
  const TITLE = opts.title ?? "C2", ARTIST = opts.artist ?? "TEAM SLEEP", SUB = opts.subtitle ?? "A SEASON IN BETWEEN";
  const GRID = A.grid ?? { bpm: A.bpm || 120, offset: A.offset || 0 };
  const BEAT = 60 / (GRID.bpm || 120);
  const DUR = A.duration;
  const segFrom = Number(opts.from || 0);
  const segTo = Math.min(DUR, Number(opts.to || DUR));
  const END = (() => { // where the song has really ended (level stays tiny)
    for (let i = A.level.length - 1; i > 0; i--) if (A.level[i] > 0.12) return i / A.rate;
    return DUR;
  })();

  // ------------------------------------------------------------ listening
  const lvl = (t) => A.level[Math.max(0, Math.min(A.level.length - 1, Math.floor(t * A.rate)))] || 0;
  const beatAt = (t) => (t - (GRID.offset || 0)) / BEAT;
  const pulse = (t, every = 1) => {
    const b = beatAt(t) / every;
    if (b < 0) return 0;
    return Math.exp(-(b - Math.floor(b)) * 5);
  };
  // ------------------------------------------------------------ cues
  // Strike timing, in seconds from the cue: the wind-up starts WIND before
  // it, the fist (or foot) stays all the way out from HOLD0 to HOLD1 (so the
  // frame nearest the cue shows it at 30 fps), then comes back by BACK.
  const WIND = 0.09, HOLD0 = -0.017, HOLD1 = 0.04, BACK = 0.2;
  const STRIKE_GAP = WIND + BACK + 0.01; // two strikes never overlap
  const cues = (() => {
    if (Array.isArray(opts.cues)) return opts.cues.slice().sort((x, y) => x.t - y.t);
    if (A.hits) return hitCues(A.hits);
    return legacyCues();
  })();
  // the hits the screen reacts to (a shake, the crowd's arms): every cue
  const hits = cues.filter((c) => c.move !== "flicker").map((c) => ({ t: c.t, v: c.v, move: c.move }));
  const kicks = cues.filter((c) => c.move === "stomp");
  const hats = cues.filter((c) => c.move === "flicker");
  const flashes = cues.filter((c) => c.move === "special");
  const quiet = (t) => (a.intro === "full" && t - segFrom < 5) || t > END - 9.5;
  // strikes: every special, and the punches that leave room for each other
  // (the harder one wins when two crowd in), fighters taking turns
  const punches = (() => {
    const want = cues.filter((c) => (c.move === "punch" || c.move === "special") && !quiet(c.t));
    const kept = [];
    for (const c of want) {
      const last = kept[kept.length - 1];
      if (last && c.t - last.t < STRIKE_GAP) {
        const better = (c.move === "special" && last.move !== "special") || (c.move === last.move && c.v > last.v);
        if (better) kept[kept.length - 1] = c;
        continue;
      }
      kept.push(c);
    }
    let side = 0;
    return kept.map((c) => ({ t: c.t, v: c.v, side: (side ^= 1) ^ 1, kind: c.move === "special" ? "kick" : "punch", word: c.word }));
  })();
  // An old analysis (no hits): its loudest onsets, a strike at most every
  // 1.1 s, a flying kick every third.
  function legacyCues() {
    const o = A.onset;
    const sorted = [...o].sort((x, y) => x - y);
    const th = sorted[Math.floor(sorted.length * 0.965)];
    const peaks = [];
    for (let i = 2; i < o.length - 2; i++) {
      if (o[i] >= th && o[i] >= o[i - 1] && o[i] >= o[i + 1] && o[i] >= o[i - 2] && o[i] >= o[i + 2]) {
        const t = i / A.rate;
        if (!peaks.length || t - peaks[peaks.length - 1].t > 0.22) peaks.push({ t, v: o[i] });
      }
    }
    const vs = peaks.map((h) => h.v).sort((x, y) => x - y);
    const th2 = vs[Math.floor(vs.length * 0.5)];
    const out = [];
    let lastT = -9, n = 0;
    for (const h of peaks) {
      if (h.v < th2 || h.t < 9 || h.t > END - 6 || h.t - lastT < 1.1) continue;
      out.push({ t: h.t, v: 1, move: n++ % 3 === 2 ? "special" : "punch" });
      lastT = h.t;
    }
    return out;
  }
  const lastBefore = (list, t) => {
    let lo = 0, hi = list.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].t <= t) { r = m; lo = m + 1; } else hi = m - 1; }
    return r < 0 ? null : list[r];
  };
  // The strike under way at t: which one, how far from its cue (below 0
  // while winding up) and how far out the fist is, 0 to 1.
  function strikeAt(t) {
    const pu = lastBefore(punches, t + WIND);
    const pAge = pu ? t - pu.t : 9;
    const strike = pAge < -WIND || pAge > BACK ? 0
      : pAge < HOLD0 ? ((pAge + WIND) / (WIND + HOLD0)) ** 2 // speeding into the hit
      : pAge <= HOLD1 ? 1
      : 1 - ease((pAge - HOLD1) / (BACK - HOLD1));
    return { pu, pAge, strike };
  }

  // How long ago the last cue of a list landed (counted from HOLD0 before it,
  // so the frame nearest a cue already shows it); 9 when none.
  const since = (list, t) => {
    const c = lastBefore(list, t - HOLD0);
    return c ? Math.max(0, t - c.t - HOLD0) : 9;
  };
  // A kick's thump, 1 at the kick and gone in about a quarter second; the
  // beat grid's pulse when the track has no kicks.
  const thump = (t) => (kicks.length ? Math.exp(-since(kicks, t) * 9) : pulse(t));
  // rounds on bar lines (4 beats)
  const bar = (sec) => (GRID.offset || 0) + Math.round((sec - (GRID.offset || 0)) / (BEAT * 4)) * BEAT * 4;
  const ROUNDS = [
    { t: bar(6.5), text: "ROUND 1" },
    { t: bar(DUR * 0.34), text: "ROUND 2" },
    { t: bar(DUR * 0.66), text: "FINAL ROUND" },
  ];

  // ------------------------------------------------------------ helpers
  function rng(seed) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }
  const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
  const ease = (x) => 1 - (1 - clamp(x)) ** 3;
  const PAL = {
    sky0: "#0b0620", sky1: "#2a0f3a", haze: "#c2431f", brick: "#4a1e18", brick2: "#5c2a1f", mortar: "#22100c",
    floor: "#1b1a22", floor2: "#25232e", neon: "#ff2a6d", neon2: "#05d9e8", gold: "#ffd23f",
  };

  // ------------------------------------------------------------ the set (drawn once)
  const SETW = W + 40;
  const FLOOR_Y = Math.round(H * (TALL ? 0.66 : 0.7));
  const set = createCanvas(SETW, H);
  {
    const g = set.getContext("2d");
    const r = rng(7);
    const sky = g.createLinearGradient(0, 0, 0, FLOOR_Y);
    sky.addColorStop(0, PAL.sky0); sky.addColorStop(0.55, PAL.sky1); sky.addColorStop(1, PAL.haze);
    g.fillStyle = sky; g.fillRect(0, 0, SETW, FLOOR_Y);
    // skyline
    const skyTop = Math.round(FLOOR_Y * 0.32);
    let x = 0;
    while (x < SETW) {
      const bw = 14 + Math.floor(r() * 26), bh = Math.floor(FLOOR_Y * (0.25 + r() * 0.5));
      g.fillStyle = "#120a1c"; g.fillRect(x, FLOOR_Y - bh, bw, bh);
      for (let wy = FLOOR_Y - bh + 4; wy < FLOOR_Y - 6; wy += 5)
        for (let wx = x + 2; wx < x + bw - 2; wx += 4)
          if (r() < 0.22) { g.fillStyle = r() < 0.7 ? "#e8b04a" : "#7fd0e0"; g.fillRect(wx, wy, 2, 2); }
      x += bw + 1;
    }
    // brick wall band
    const wallTop = Math.round(FLOOR_Y - H * (TALL ? 0.16 : 0.24));
    g.fillStyle = PAL.mortar; g.fillRect(0, wallTop, SETW, FLOOR_Y - wallTop);
    for (let y = wallTop, row = 0; y < FLOOR_Y; y += 5, row++)
      for (let bx = row % 2 ? -5 : 0; bx < SETW; bx += 11) {
        g.fillStyle = r() < 0.5 ? PAL.brick : PAL.brick2; g.fillRect(bx, y, 10, 4);
      }
    // wall shading
    const ws = g.createLinearGradient(0, wallTop, 0, FLOOR_Y);
    ws.addColorStop(0, "rgba(0,0,0,0.55)"); ws.addColorStop(1, "rgba(0,0,0,0.1)");
    g.fillStyle = ws; g.fillRect(0, wallTop, SETW, FLOOR_Y - wallTop);
    // floor
    g.fillStyle = PAL.floor; g.fillRect(0, FLOOR_Y, SETW, H - FLOOR_Y);
    g.strokeStyle = PAL.floor2; g.lineWidth = 1;
    const vx = SETW / 2;
    for (let i = -12; i <= 12; i++) { g.beginPath(); g.moveTo(vx + i * 6, FLOOR_Y); g.lineTo(vx + i * 60, H); g.stroke(); }
    for (let k = 1; k < 8; k++) { const y = FLOOR_Y + (H - FLOOR_Y) * (k / 8) ** 1.6; g.beginPath(); g.moveTo(0, y); g.lineTo(SETW, y); g.stroke(); }
    // grit
    for (let i = 0; i < SETW * H * 0.02; i++) {
      g.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.35)" : "rgba(255,255,255,0.05)";
      g.fillRect(Math.floor(r() * SETW), Math.floor(r() * H), 1, 1);
    }
    set.wallTop = wallTop; set.skyTop = skyTop;
  }
  // chain-link fence (in front of crowd)
  const fence = createCanvas(SETW, H);
  {
    const g = fence.getContext("2d");
    const top = Math.round(set.wallTop - H * 0.02), bot = FLOOR_Y;
    g.strokeStyle = "rgba(170,170,190,0.33)"; g.lineWidth = 1;
    for (let x = -bot; x < SETW + bot; x += 6) {
      g.beginPath(); g.moveTo(x, top); g.lineTo(x + (bot - top), bot); g.stroke();
      g.beginPath(); g.moveTo(x, bot); g.lineTo(x + (bot - top), top); g.stroke();
    }
    g.fillStyle = "#6d6d7a";
    for (let x = 4; x < SETW; x += 60) g.fillRect(x, top - 4, 2, bot - top + 4);
    g.fillRect(0, top - 4, SETW, 2);
  }
  // crowd
  const crowd = (() => {
    const r = rng(21), out = [];
    const n = Math.round(SETW / 13);
    for (let i = 0; i < n; i++) out.push({
      x: i * 13 + r() * 8, h: 22 + r() * 14, w: 9 + r() * 5, ph: r() * 6.28, arms: r() < 0.45,
      shirt: ["#2b1d3a", "#3a1d24", "#1d2b3a", "#2a2a2a", "#3a321d"][Math.floor(r() * 5)], rim: r() < 0.5 ? PAL.neon : PAL.neon2,
    });
    return out;
  })();

  // ------------------------------------------------------------ fighters
  const FIGHTERS = [
    { skin: "#c98b5e", top: "#b3202a", pants: "#20263a", hair: "#1a1110", belt: "#e8c040", face: 1 },
    { skin: "#8a5a3c", top: "#2b5fb3", pants: "#2a2a2a", hair: "#0d0d0d", belt: "#c0c0c0", face: -1 },
  ];
  function limb(g, x1, y1, x2, y2, w, col) {
    g.strokeStyle = "#0a0608"; g.lineWidth = w + 2; g.lineCap = "round";
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    g.strokeStyle = col; g.lineWidth = w;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }
  // a digitized-photo-ish brawler: flat shapes, dark outline, a light rim
  function drawFighter(g, f, x, y, sc, t, act, react) {
    const d = f.face; // 1 faces right
    const bob = thump(t) * 2 * sc;
    const k = act; // 0..1 strike extension
    const lean = react * -4 * d * sc;
    const hipY = y - 30 * sc + bob * 0.5, shY = y - 54 * sc + bob;
    const bx = x + lean;
    // legs
    const stance = 9 * sc;
    if (f.kick > 0) {
      limb(g, bx - 3 * sc * d, hipY, bx - stance * d, y, 6 * sc, f.pants);
      limb(g, bx, hipY, bx + (10 + 22 * f.kick) * d * sc, hipY - 6 * sc * f.kick, 6 * sc, f.pants);
    } else {
      const ky = (hipY + y) / 2 + bob * 0.3;
      limb(g, bx - 3 * sc * d, hipY, bx - (stance + 3 * sc) * d, ky, 6 * sc, f.pants);
      limb(g, bx - (stance + 3 * sc) * d, ky, bx - stance * d, y, 6 * sc, f.pants);
      limb(g, bx + 3 * sc * d, hipY, bx + (stance + 2 * sc) * d, ky, 6 * sc, f.pants);
      limb(g, bx + (stance + 2 * sc) * d, ky, bx + (stance + 1 * sc) * d, y, 6 * sc, f.pants);
    }
    // torso
    g.fillStyle = "#0a0608";
    g.beginPath();
    g.moveTo(bx - 9 * sc - 1, shY - 1); g.lineTo(bx + 9 * sc + 1, shY - 1); g.lineTo(bx + 6 * sc + 1, hipY + 1); g.lineTo(bx - 6 * sc - 1, hipY + 1); g.closePath(); g.fill();
    g.fillStyle = f.top;
    g.beginPath();
    g.moveTo(bx - 9 * sc, shY); g.lineTo(bx + 9 * sc, shY); g.lineTo(bx + 6 * sc, hipY); g.lineTo(bx - 6 * sc, hipY); g.closePath(); g.fill();
    g.fillStyle = f.belt; g.fillRect(bx - 6 * sc, hipY - 2 * sc, 12 * sc, 2 * sc);
    // rim light from the neon
    g.fillStyle = d > 0 ? "rgba(5,217,232,0.45)" : "rgba(255,42,109,0.45)";
    g.fillRect(bx - 9 * sc * d - (d > 0 ? 0 : 1), shY, 1.5, hipY - shY);
    // arms: back arm guards, front arm strikes
    const shF = { x: bx + 7 * sc * d, y: shY + 2 * sc }, shB = { x: bx - 5 * sc * d, y: shY + 2 * sc };
    const guard = { x: shF.x + 6 * sc * d, y: shY - 4 * sc };
    const jab = { x: shF.x + (8 + 26 * k) * d * sc, y: shY + 1 * sc };
    const fist = { x: guard.x + (jab.x - guard.x) * k, y: guard.y + (jab.y - guard.y) * k };
    const elbowF = { x: (shF.x + fist.x) / 2 + 2 * d * sc * (1 - k), y: (shF.y + fist.y) / 2 + 6 * sc * (1 - k) };
    limb(g, shB.x, shB.y, shB.x + 6 * sc * d, shB.y + 9 * sc, 4.5 * sc, f.skin);
    limb(g, shB.x + 6 * sc * d, shB.y + 9 * sc, bx + 3 * sc * d, shY - 5 * sc, 4.5 * sc, f.skin);
    limb(g, shF.x, shF.y, elbowF.x, elbowF.y, 4.5 * sc, f.skin);
    limb(g, elbowF.x, elbowF.y, fist.x, fist.y, 4.5 * sc, f.skin);
    g.fillStyle = "#0a0608"; g.fillRect(fist.x - 3 * sc, fist.y - 3 * sc, 6 * sc, 6 * sc);
    g.fillStyle = "#d02a2a"; g.fillRect(fist.x - 2.5 * sc, fist.y - 2.5 * sc, 5 * sc, 5 * sc);
    // head
    const hx = bx + 2 * sc * d, hy = shY - 8 * sc;
    g.fillStyle = "#0a0608"; g.beginPath(); g.arc(hx, hy, 6 * sc + 1, 0, 6.29); g.fill();
    g.fillStyle = f.skin; g.beginPath(); g.arc(hx, hy, 6 * sc, 0, 6.29); g.fill();
    g.fillStyle = f.hair; g.beginPath(); g.arc(hx - 1 * sc * d, hy - 2 * sc, 6 * sc, Math.PI * 1.05, Math.PI * 1.95); g.fill();
    g.fillStyle = "#0a0608"; g.fillRect(hx + 3 * sc * d - 0.5, hy - 1 * sc, 1.5, 1.5);
    // shadow
    g.fillStyle = "rgba(0,0,0,0.45)"; g.beginPath(); g.ellipse(bx, y + 1, 16 * sc, 3 * sc, 0, 0, 6.29); g.fill();
    return fist;
  }

  // ------------------------------------------------------------ text
  function chrome(g, text, cx, cy, size, { font = "Orbitron", weight = 900, top = "#fff6c8", mid = PAL.gold, bot = "#b3202a", outline = "#120610", glow = null, maxW = W - 12 } = {}) {
    g.font = `${weight} ${size}px ${font}`;
    let w = g.measureText(text).width;
    if (w > maxW) { size = Math.floor(size * maxW / w); g.font = `${weight} ${size}px ${font}`; w = g.measureText(text).width; }
    g.textAlign = "center"; g.textBaseline = "middle";
    if (glow) { g.shadowColor = glow; g.shadowBlur = 6; }
    g.lineJoin = "round";
    g.strokeStyle = outline; g.lineWidth = Math.max(2, size / 7);
    g.strokeText(text, cx, cy + 1);
    g.shadowBlur = 0;
    const gr = g.createLinearGradient(0, cy - size / 2, 0, cy + size / 2);
    gr.addColorStop(0, top); gr.addColorStop(0.48, mid); gr.addColorStop(0.52, bot); gr.addColorStop(1, "#ffd0a0");
    g.fillStyle = gr; g.fillText(text, cx, cy);
    return size;
  }
  function pix(g, text, x, y, size, col, align = "left") {
    g.font = `${size}px Athena`; g.textAlign = align; g.textBaseline = "top";
    g.fillStyle = "#000"; g.fillText(text, x + 1, y + 1);
    g.fillStyle = col; g.fillText(text, x, y);
  }

  // ------------------------------------------------------------ one frame
  let g = null;
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  function frame(t) {
    const local = t - segFrom;
    const L = lvl(t);
    const p1 = thump(t), p2 = Math.max(p1 * 0.8, pulse(t, 2) * 0.5), p4 = pulse(t, 4);
    const hit = lastBefore(hits, t - HOLD0);
    const hitAge = since(hits, t);
    // the screen shakes from the frame a hit lands: hardest for a flash
    const SHAKE = { special: [3, 0.16], punch: [1.6, 0.1], stomp: [1, 0.06] }[hit?.move] ?? [0, 1];
    const shake = hitAge < SHAKE[1] ? (1 - hitAge / SHAKE[1]) * SHAKE[0] * (0.6 + 0.4 * (hit?.v ?? 1)) : 0;
    const sx = hit?.move === "stomp" ? 0 : Math.round(Math.sin(t * 91) * shake), sy = Math.round(Math.cos(t * 77) * shake);
    const hatGlow = Math.exp(-since(hats, t) * 18);
    const pan = Math.round(20 + Math.sin(t * 0.21) * 16);
    g.setTransform(1, 0, 0, 1, sx, sy);
    g.drawImage(set, -pan, 0);
    // neon sign on the wall
    const signY = set.wallTop + (FLOOR_Y - set.wallTop) * 0.32;
    const flick = (Math.sin(t * 37) > 0.97) ? 0.3 : 1;
    g.save();
    g.globalAlpha = (0.55 + 0.45 * p1) * flick;
    g.font = `900 ${TALL ? 16 : 18}px Orbitron`; g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = PAL.neon; g.shadowBlur = 8 + 8 * p1;
    g.fillStyle = PAL.neon; g.fillText(TITLE, W * 0.5 - pan + 20 + (TALL ? -W * 0.28 : -W * 0.3), signY);
    g.shadowColor = PAL.neon2; g.fillStyle = PAL.neon2;
    g.font = `700 ${TALL ? 7 : 8}px Orbitron`;
    g.fillText(ARTIST, W * 0.5 - pan + 20 + (TALL ? W * 0.26 : W * 0.3), signY);
    g.restore();
    // crowd
    for (const c of crowd) {
      const x = c.x - pan;
      if (x < -20 || x > W + 20) continue;
      const hop = (0.5 + 0.5 * Math.sin(c.ph * 3 + t * 0.7)) * (1.5 + 3 * L) * (0.25 + p1);
      const top = FLOOR_Y - c.h - hop;
      g.fillStyle = c.shirt; g.fillRect(x - c.w / 2, top + 6, c.w, c.h);
      g.fillStyle = "#140c14"; g.beginPath(); g.arc(x, top + 3, 3.6, 0, 6.29); g.fill();
      if (c.arms && (L > 0.5 || hitAge < 0.4)) {
        g.strokeStyle = c.shirt; g.lineWidth = 2;
        g.beginPath(); g.moveTo(x - c.w / 2, top + 8); g.lineTo(x - c.w / 2 - 2, top - 4 - p1 * 3); g.stroke();
        g.beginPath(); g.moveTo(x + c.w / 2, top + 8); g.lineTo(x + c.w / 2 + 2, top - 4 - p1 * 3); g.stroke();
      }
      g.fillStyle = c.rim; g.globalAlpha = 0.35 + 0.4 * p1; g.fillRect(x - c.w / 2, top + 6, 1, c.h); g.globalAlpha = 1;
    }
    g.drawImage(fence, -pan, 0);
    // stage lights sweeping
    g.save();
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 2; i++) {
      const ang = Math.sin(t * 0.7 + i * 2.1) * 0.5;
      const ox = i ? W * 0.85 : W * 0.15;
      const gr = g.createLinearGradient(ox, 0, ox + Math.sin(ang) * H, H);
      const col = i ? "rgba(5,217,232," : "rgba(255,42,109,";
      gr.addColorStop(0, col + (0.16 + 0.18 * p2 + 0.22 * hatGlow) + ")"); gr.addColorStop(1, col + "0)");
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(ox - 4, 0); g.lineTo(ox + 4, 0); g.lineTo(ox + Math.sin(ang) * H + 50, H); g.lineTo(ox + Math.sin(ang) * H - 50, H); g.closePath(); g.fill();
    }
    g.restore();
    // fighters
    const fy = TALL ? Math.round(H * 0.8) : Math.round(H * 0.9);
    const sc = TALL ? 1.6 : 1.45;
    const gap = TALL ? 35 : 39;
    const { pu, pAge, strike } = strikeAt(t);
    const fists = [];
    for (let s = 0; s < 2; s++) {
      const f = FIGHTERS[s];
      const attacking = pu && pu.side === s && strike > 0;
      const reacting = pu && pu.side !== s && pAge >= HOLD0 && pAge < 0.32;
      f.kick = attacking && pu.kind === "kick" ? strike : 0;
      const act = attacking && pu.kind === "punch" ? strike : 0;
      const drift = Math.sin(t * 0.9 + s * 3) * 4;
      const x = W / 2 + (s ? gap : -gap) / 2 * 1 + (s ? 1 : -1) * (gap / 2) + drift * (s ? -1 : 1);
      fists[s] = drawFighter(g, f, x, fy, sc, t, act, reacting ? Math.sin(Math.min(1, (pAge - HOLD0) / 0.32) * Math.PI) * (0.6 + 0.4 * pu.v) : 0);
    }
    // hit spark
    if (pu && pAge >= HOLD0 && pAge < 0.17) {
      const fx = pu.kind === "kick" ? W / 2 + (pu.side ? -8 : 8) : fists[pu.side].x;
      const fyy = pu.kind === "kick" ? fy - 34 * sc : fists[pu.side].y;
      const k = (pAge - HOLD0) / (0.17 - HOLD0);
      g.save(); g.globalCompositeOperation = "lighter";
      for (let i = 0; i < 10; i++) {
        const ang = i * 0.628 + pu.t;
        const r1 = 3 + k * 6, r2 = 6 + k * 16;
        g.strokeStyle = i % 2 ? "#fff3a0" : "#ff8a3d"; g.lineWidth = 2 - k;
        g.beginPath(); g.moveTo(fx + Math.cos(ang) * r1, fyy + Math.sin(ang) * r1); g.lineTo(fx + Math.cos(ang) * r2, fyy + Math.sin(ang) * r2); g.stroke();
      }
      g.fillStyle = `rgba(255,255,220,${1 - k})`; g.beginPath(); g.arc(fx, fyy, 5 * (1 - k) + 1, 0, 6.29); g.fill();
      g.restore();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);

    // the Short has sky to spare: the song's name hangs there, on the beat
    if (TALL) {
      const busy = (a.intro === "short" && (local < 3.2 || t > segTo - 3)) || (a.intro === "full" && local < 5.5);
      if (!busy) {
        const z = 1 + p1 * 0.06;
        g.save(); g.translate(W / 2, H * 0.2); g.scale(z, z);
        chrome(g, TITLE, 0, 0, 58, { glow: "#ff2a6d" });
        pix(g, ARTIST, 0, 34, 8, PAL.neon2, "center");
        g.restore();
      }
    }
    // HUD: two bars that follow the track's loudness, a song clock in the middle
    const barW = TALL ? 100 : 170, barH = 7, by = 12;
    const lv2 = lvl(t - 0.05);
    const meter = [clamp(0.15 + lv2 * 0.9 + p1 * 0.08), clamp(0.15 + L * 0.9 + p2 * 0.08)];
    const names = [ARTIST, TITLE];
    for (let s = 0; s < 2; s++) {
      const x0 = s ? W - 8 - barW : 8;
      g.fillStyle = "#000"; g.fillRect(x0 - 1, by - 1, barW + 2, barH + 2);
      g.fillStyle = "#5a0d12"; g.fillRect(x0, by, barW, barH);
      const fill = Math.round(barW * meter[s]);
      const gr = g.createLinearGradient(0, by, 0, by + barH);
      gr.addColorStop(0, "#fff38a"); gr.addColorStop(0.5, PAL.gold); gr.addColorStop(1, "#d88a10");
      g.fillStyle = gr;
      if (s) g.fillRect(x0 + barW - fill, by, fill, barH); else g.fillRect(x0, by, fill, barH);
      pix(g, names[s], s ? W - 8 : 8, by + barH + 3, 8, s ? PAL.neon2 : PAL.neon, s ? "right" : "left");
    }
    const left = a.intro === "short" ? Math.max(0, segTo - t) : Math.max(0, END - t);
    g.font = `900 ${TALL ? 13 : 15}px Orbitron`; g.textAlign = "center"; g.textBaseline = "top";
    g.fillStyle = "#000"; g.fillText(fmt(left), W / 2 + 1, by - 3);
    g.fillStyle = "#fff"; g.fillText(fmt(left), W / 2, by - 4);

    // titles
    if (a.intro === "full") {
      if (local < 5.5) titleCard(local, 5.5, 1);
    } else if (a.intro === "short") {
      if (local < 3.2) titleCard(local, 3.2, 0.9);
    }
    for (const r of ROUNDS) {
      const k = t - r.t;
      if (k >= 0 && k < 2.4 && (a.intro !== "full" || r.t > 5.5)) {
        const zoom = 0.6 + 0.4 * ease(k / 0.25);
        const alpha = k > 2 ? 1 - (k - 2) / 0.4 : 1;
        g.save(); g.globalAlpha = alpha;
        g.translate(W / 2, H * 0.42); g.scale(zoom, zoom);
        chrome(g, r.text, 0, 0, TALL ? 30 : 38, { glow: "#ff6a00" });
        g.restore();
      }
    }
    // the end: the arcade's continue clock over the fade
    if (t > END - 9.5 && a.intro !== "short") {
      const k = t - (END - 9.5);
      g.fillStyle = `rgba(0,0,0,${clamp(k / 2) * 0.55})`; g.fillRect(0, 0, W, H);
      if (k > 1) {
        const n = Math.max(0, 9 - Math.floor(k - 1));
        chrome(g, "CONTINUE?", W / 2, H * 0.36, TALL ? 26 : 32, { glow: "#ff2a6d" });
        chrome(g, String(n), W / 2, H * 0.36 + (TALL ? 42 : 46), TALL ? 40 : 48, { top: "#ffffff", mid: "#9ff3ff", bot: "#1d6fd1" });
      }
    }
    if (t > END - 0.5 && a.intro !== "short") {
      const k = clamp((t - END + 0.5) / 1.5);
      g.fillStyle = `rgba(0,0,0,${k})`; g.fillRect(0, 0, W, H);
      if (t > END + 0.6) {
        chrome(g, "CODEMONKEY.GAMES", W / 2, H * 0.5, TALL ? 20 : 26, { top: "#ffffff", mid: "#9ff3ff", bot: "#1d6fd1" });
      }
    }
    if (a.intro === "short" && t > segTo - 3) {
      const k = t - (segTo - 3);
      g.fillStyle = `rgba(0,0,0,${clamp(k / 1.2) * 0.75})`; g.fillRect(0, 0, W, H);
      if (k > 0.6) {
        chrome(g, TITLE, W / 2, H * 0.42, 54, { glow: "#ff2a6d" });
        pix(g, ARTIST, W / 2, H * 0.42 + 34, 8, PAL.neon2, "center");
        pix(g, "CODEMONKEY.GAMES", W / 2, H * 0.42 + 50, 8, "#ffffff", "center");
      }
    }
    // footer
    if (Math.floor(t * 1.6) % 2 === 0 && t < END - 9.5) pix(g, "INSERT COIN", W / 2, H - 14, 8, "#ffffff", "center");
    // hit flash, kept gentle
    // flashes: white for a flash cue, a faint one for a punch landing
    const fAge = since(flashes, t);
    if (fAge < 0.14) { g.fillStyle = `rgba(255,250,235,${0.55 * (1 - fAge / 0.14)})`; g.fillRect(0, 0, W, H); }
    else if (pu && pAge >= HOLD0 && pAge < 0.06) { g.fillStyle = `rgba(255,240,220,${0.14 * pu.v * (1 - (pAge - HOLD0) / (0.06 - HOLD0))})`; g.fillRect(0, 0, W, H); }
  }
  function titleCard(k, len, s) {
    const fade = k > len - 0.6 ? 1 - (k - (len - 0.6)) / 0.6 : 1;
    g.save(); g.globalAlpha = clamp(fade);
    g.fillStyle = `rgba(0,0,0,${0.5})`; g.fillRect(0, 0, W, H);
    const y = H * (TALL ? 0.38 : 0.42);
    const z = 0.4 + 0.6 * ease(k / 0.5);
    g.translate(W / 2, y); g.scale(z, z);
    if (k > 0.15) pix(g, ARTIST, 0, -(TALL ? 44 : 46), 8 * s >= 8 ? 8 : 8, PAL.neon2, "center");
    chrome(g, TITLE, 0, 0, (TALL ? 70 : 76) * s, { glow: "#ff2a6d" });
    if (k > 0.8) pix(g, SUB, 0, TALL ? 40 : 44, 8, "#ffffff", "center");
    g.restore();
  }


  return {
    w: W, h: H, end: END, hits, punches, cues, grid: GRID,
    reach: (t) => strikeAt(t).strike,
    draw(ctx, t) { g = ctx; g.imageSmoothingEnabled = false; g.setTransform(1, 0, 0, 1, 0, 0); frame(t); },
  };
}
