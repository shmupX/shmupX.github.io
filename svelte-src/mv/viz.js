// MV Creator's SPRITEX VISUALIZER stage: a music visualizer built only from
// spriteX sprites. A hero sprite in the middle pumps on every kick, stacks of
// spinning coins rise like a spectrum (lows on the left follow the kicks,
// mids the snares, highs the hats), sprites orbit the hero once a bar, more
// sprites rain down on every snare, a car rolls past every eight bars, and
// the track's biggest hits flash white and burst confetti. A theme can name a
// boss hero (the paintings theme's lighter boss): while it's on stage it
// throws a fan of fireballs on every snare and licks of flame on every kick.
//
// Everything is worked out from the time t and the track's analysis
// (triggers.js analyse), with no running state, so the stage in the browser,
// scrubbing, and scripts/render-viz.mjs (the MP4 renderer) all draw the same
// frame. Drawn small (480x270, or 270x480 for 9:16) and meant to be blown up
// with hard pixel edges, like the ARCADE stage.
//
//   const viz = prepareViz(analysis, { tall, theme: "dough", title, artist });
//   viz.names;                 // the spriteX sheets it wants, by name
//   viz.draw(ctx, t, sheet);   // sheet(name) -> { groups } | null | undefined
//
// Sheets come from spriteX (spritex.js loadSprite in the browser; the
// renderer reads the same atlases). A sheet still loading draws as a gold
// dot, so the stage is never blank. No pixels are copied anywhere.
//
// With no decoded track (no analysis.hits), the drums come from the beat
// grid (gridHits): kick on 1 and the "and" of 2, snare on 2 and 4, hats on
// every eighth, a flash every eight bars after the first.
// standInBeat() makes that same pattern as sound, so a demo with no song
// loaded still plays something you can hear (MV Creator plays it as the track).

/**
 * Themes: which sprites play which part. Only sprites drawn for codemonkey
 * games and spriteX, no outside franchise characters.
 */
export const THEMES = {
  // "I Love the Dough": money, gold and shine.
  dough: {
    label: "DOUGH",
    // "name#n" holds one frame of a sheet still (the guitar sheet also carries sparkles).
    hero: ["money", "bass-guitar-bling#0", "coinWobble#0", "money", "game-screen-bling", "deathGuitar"],
    bars: "coinWobble",
    cap: "sparkle",
    orbit: ["cd", "digispark", "rainbowStar", "twinkle", "sparkler", "coin"],
    rain: ["money", "coinWobble", "coin", "money"],
    burst: ["confetti", "sparkle", "digispark"],
    ride: "car",
    dancer: "danceBot",
    sky: ["#04140b", "#0b3a1e"],
    gold: "#ffd34d",
    ink: "#fff6c9",
    ray: "255, 211, 77",
  },
  // Three canvas paintings and an original lighter boss with flame attacks.
  paintings: {
    label: "PAINTINGS",
    // Sheets served from static/mv/sprites/paintings/ (not in spriteX);
    // spriteX's own sparkle, confetti, twinkle and rainbowStar still come from spriteX.
    local: "/mv/sprites/paintings/",
    localSheets: ["paintMushroom", "paintCreature", "paintShip", "paintShipRide", "paintFlower", "paintDab",
      "lighterBoss", "lighterBossRage", "lighterMinion", "fireball", "flameLick"],
    hero: ["paintMushroom", "lighterBoss", "paintCreature", "lighterBoss", "paintShip", "lighterBoss"],
    heroBeats: 8,
    boss: "lighterBoss",
    bossRage: "lighterBossRage",
    attack: "fireball",
    lick: "flameLick",
    bars: "paintDab",
    cap: "sparkle",
    orbit: ["paintFlower", "rainbowStar", "fireball", "paintFlower", "twinkle", "flameLick"],
    rain: ["paintFlower", "fireball", "paintFlower", "paintDab"],
    burst: ["confetti", "flameLick", "sparkle", "paintFlower"],
    ride: "paintShipRide",
    dancer: "lighterMinion",
    sky: ["#14062b", "#6e1a63"],
    gold: "#ffe23a",
    ink: "#fff6c9",
    ray: "255, 120, 200",
  },
};

export const DOUGH_TITLE = "I LOVE THE DOUGH";
export const DOUGH_ARTIST = "THE NOTORIOUS B.I.G. FT. ANGELA WINBUSH & JAY-Z";

/** An artist credit as lines: "A FT. B" splits before the FT. */
export function creditLines(artist) {
  const s = String(artist || "").toUpperCase().trim();
  const m = s.match(/^(.*?)\s+((?:FT|FEAT)\.?\s.*)$/);
  return m ? [m[1], m[2]] : s ? [s] : [];
}

export const LIGHTER_TITLE = "LIGHTER BOSS";
export const LIGHTER_ARTIST = "A SPRITEX VISUALIZER";

/** Where a theme's sheet is served from when it isn't in spriteX ("/mv/sprites/…/"), else null. */
export function sheetBase(theme, name) {
  const th = THEMES[theme] ?? THEMES.dough;
  return th.local && th.localSheets?.includes(name) ? th.local : null;
}

/** Every sheet name a theme uses, once each. */
export function themeNames(theme) {
  const th = THEMES[theme] ?? THEMES.dough;
  const all = [...th.hero, th.bars, th.cap, ...th.orbit, ...th.rain, ...th.burst, th.ride, th.dancer, th.bossRage, th.attack, th.lick].filter(Boolean);
  return [...new Set(all.map((n) => n.split("#")[0]))];
}

/**
 * Drums from a beat grid, for a project with no decoded track: a laid-back
 * boom-bap pattern. Same shape as hits.js listenHits ({ kick, snare, hat,
 * flash } of { t, v }).
 */
export function gridHits(bpm = 94, offset = 0, duration = 30) {
  const beat = 60 / (bpm || 94);
  const kick = [], snare = [], hat = [], flash = [];
  for (let b = 0; offset + b * beat <= duration; b++) {
    const t = offset + b * beat;
    const inBar = b % 4;
    if (inBar === 0) kick.push({ t, v: 1 });
    if (inBar === 1) kick.push({ t: t + beat / 2, v: 0.7 });
    if (inBar === 2) kick.push({ t: t + beat / 2, v: 0.6 });
    if (inBar === 1 || inBar === 3) snare.push({ t, v: 0.9 });
    hat.push({ t, v: 0.5 }, { t: t + beat / 2, v: 0.35 });
    if (b % 32 === 0 && b > 0) flash.push({ t, v: 1 });
  }
  const order = (a, b) => a.t - b.t;
  return { kick: kick.sort(order), snare, hat, flash };
}

// ---------------------------------------------------------------- helpers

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

/** Index of the last hit at or before t (-1 if none). */
function lastAt(list, t) {
  let lo = 0, hi = list.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t <= t) (ans = mid), (lo = mid + 1);
    else hi = mid - 1;
  }
  return ans;
}

/** How hard a kind of hit is ringing at t: recent hits, each fading over `decay` s. */
function envelope(list, t, decay) {
  let s = 0;
  for (let i = lastAt(list, t); i >= 0; i--) {
    const dt = t - list[i].t;
    if (dt > decay * 5) break;
    s += (list[i].v ?? 1) * Math.exp(-dt / decay);
  }
  return Math.min(1.3, s);
}

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- the stage

/**
 * @param {object} A  analysis (triggers.js analyse) or a stand-in (arcade.js gridAnalysis)
 * @param {{ tall?: boolean, theme?: string, title?: string, artist?: string, hits?: object }} opts
 */
export function prepareViz(A, opts = {}) {
  const TALL = !!opts.tall;
  const W = TALL ? 270 : 480, H = TALL ? 480 : 270;
  const th = THEMES[opts.theme] ?? THEMES.dough;
  const title = String(opts.title ?? DOUGH_TITLE).toUpperCase();
  const credit = creditLines(opts.artist ?? DOUGH_ARTIST);
  const duration = Math.max(1, A?.duration || 30);
  const grid = A?.grid?.bpm ? A.grid : { bpm: A?.bpm || 94, offset: A?.offset || 0 };
  const beat = 60 / (grid.bpm || 94);
  const hits = opts.hits ?? (A?.hits?.kick ? A.hits : gridHits(grid.bpm, grid.offset, duration));
  const kick = hits.kick ?? [], snare = hits.snare ?? [], hat = hits.hat ?? [], flash = hits.flash ?? [];
  const rate = A?.rate || 100;
  const levelAt = (t) => {
    const lv = A?.level;
    if (!lv?.length) return 0.45;
    return lv[clamp(Math.floor(t * rate), 0, lv.length - 1)] || 0;
  };
  const COLS = TALL ? 10 : 16;
  const names = themeNames(opts.theme);

  // Column energy at t: lows follow kicks, mids snares, highs hats.
  function energy(c, t) {
    const x = c / (COLS - 1);
    const k = envelope(kick, t, 0.16), s = envelope(snare, t, 0.14), h = envelope(hat, t, 0.07);
    const lv = levelAt(t);
    const wob = 0.06 * Math.sin(t * 7.3 + c * 1.7) + 0.04 * Math.sin(t * 3.1 + c * 0.9);
    return clamp(0.18 * lv + (1 - x) ** 2 * 0.85 * k + 4 * x * (1 - x) * 0.7 * s + x * x * 0.75 * h + 0.12 * lv + wob, 0.04, 1);
  }

  function draw(ctx, t, sheet = () => null) {
    const frameOf = (spec, i = 0, groupPick = 0) => {
      const [name, held] = String(spec).split("#");
      if (held !== undefined) i = Number(held) || 0;
      const s = sheet(name);
      const groups = s?.groups;
      if (!groups?.length) return null;
      const g = groups[groupPick % groups.length];
      const fs = g.frames;
      return fs[((i % fs.length) + fs.length) % fs.length];
    };
    // Fit a frame into a box centred on (cx, cy); a gold dot while loading.
    const put = (f, cx, cy, bw, bh, rot = 0, alpha = 1) => {
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(Math.round(cx), Math.round(cy));
      if (rot) ctx.rotate(rot);
      if (!f) {
        ctx.fillStyle = th.gold;
        const r = Math.max(1, Math.min(bw, bh) * 0.18);
        ctx.fillRect(-r, -r, r * 2, r * 2);
        ctx.restore();
        return;
      }
      const fw = f.rot ? f.h : f.w, fh = f.rot ? f.w : f.h;
      const s = Math.min(bw / fw, bh / fh);
      const w = fw * s, h = fh * s;
      if (f.rot) {
        ctx.rotate(-Math.PI / 2);
        ctx.drawImage(f.img, f.x, f.y, f.w, f.h, -h / 2, -w / 2, h, w);
      } else ctx.drawImage(f.img, f.x, f.y, f.w, f.h, -w / 2, -h / 2, w, h);
      ctx.restore();
    };

    const bp = (t - grid.offset) / beat; // beats since the grid start
    const beatN = Math.floor(bp);
    const phase = bp - beatN;
    const k = envelope(kick, t, 0.16);
    const s = envelope(snare, t, 0.14);
    const lv = levelAt(t);
    const fi = lastAt(flash, t);
    const fdt = fi >= 0 ? t - flash[fi].t : 99;

    ctx.imageSmoothingEnabled = false;
    ctx.save();
    // Shake a pixel or two on the hardest kicks.
    const shake = k > 0.9 ? Math.round((hash(beatN, 3) - 0.5) * 3) : 0;
    ctx.translate(shake, 0);

    // --- sky and rays
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, th.sky[0]);
    sky.addColorStop(1, th.sky[1]);
    ctx.fillStyle = sky;
    ctx.fillRect(-4, -4, W + 8, H + 8);
    const cx = W / 2, cy = TALL ? H * 0.4 : H * 0.44;
    const rays = 12, spin = bp * 0.06;
    ctx.fillStyle = `rgba(${th.ray}, ${0.05 + 0.1 * k})`;
    for (let i = 0; i < rays; i += 2) {
      const a0 = spin + (i / rays) * Math.PI * 2, a1 = spin + ((i + 1) / rays) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * 900, cy + Math.sin(a0) * 900);
      ctx.lineTo(cx + Math.cos(a1) * 900, cy + Math.sin(a1) * 900);
      ctx.closePath();
      ctx.fill();
    }
    // speaker rings out from the hero on each kick
    for (let j = lastAt(kick, t); j >= 0 && t - kick[j].t < 0.9; j--) {
      const age = (t - kick[j].t) / 0.9;
      ctx.strokeStyle = `rgba(${th.ray}, ${(1 - age) * 0.5 * (kick[j].v ?? 1)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 20 + age * (TALL ? 150 : 170), 0, Math.PI * 2);
      ctx.stroke();
    }

    // --- the ride: a car rolls past behind the stacks every eight bars
    const cycle = 32, rideBeats = 6;
    const inCycle = ((bp % cycle) + cycle) % cycle;
    const roadY = TALL ? H * 0.72 : H * 0.7;
    if (inCycle >= 16 && inCycle < 16 + rideBeats) {
      const p = (inCycle - 16) / rideBeats;
      const cw = TALL ? 110 : 140;
      const x = -cw / 2 + p * (W + cw);
      put(frameOf(th.ride, Math.floor(bp * 2)), x, roadY - 14 - (k > 0.5 ? 1 : 0), cw, cw * 0.3);
    }

    // --- orbit: six sprites round the hero, once a bar; behind it first
    const R = (TALL ? 92 : 118) * (1 + 0.12 * lv);
    const orbit = th.orbit.map((name, i) => {
      const a = (bp / 4) * Math.PI * 2 + (i / th.orbit.length) * Math.PI * 2;
      return { name, i, a, z: Math.sin(a) };
    });
    const drawOrbit = (front) => {
      for (const o of orbit) {
        if (front !== o.z > 0) continue;
        const sz = (TALL ? 26 : 30) * (0.75 + 0.35 * (o.z + 1) / 2) * (1 + 0.2 * s);
        put(frameOf(o.name, Math.floor(t * 10) + o.i), cx + Math.cos(o.a) * R, cy + Math.sin(o.a) * R * 0.42, sz, sz, 0, 0.6 + 0.4 * (o.z + 1) / 2);
      }
    };
    drawOrbit(false);

    // --- dancers either side, a step on every beat
    const dW = TALL ? 54 : 64;
    const dY = TALL ? cy + 4 : cy + 6;
    const step = beatN;
    const hop = Math.max(0, 1 - phase * 3) * 4;
    put(frameOf(th.dancer, step), TALL ? 40 : 70, dY - hop, dW, dW * 1.1);
    put(frameOf(th.dancer, step + 1), TALL ? W - 40 : W - 70, dY - hop, dW, dW * 1.1);

    // --- the hero: pumps on kicks, tilts on snares, a new one every four bars
    const HB = th.heroBeats || 16;
    const heroN = Math.floor(bp / HB);
    const heroName = th.hero[((heroN % th.hero.length) + th.hero.length) % th.hero.length];
    const intoHero = bp - heroN * HB; // beats since this hero arrived
    const isBoss = !!th.boss && heroName === th.boss;
    const pop = intoHero < 0.5 ? 0.4 + 1.2 * intoHero : 1;
    const base = TALL ? 120 : 132;
    const hs = base * pop * (1 + 0.2 * k);
    const tilt = Math.sin(bp * Math.PI) * 0.05 + (s > 0.4 ? (beatN % 2 ? 0.06 : -0.06) * s : 0);
    const heroSpec = isBoss && th.bossRage && s > 0.35 ? th.bossRage : heroName;
    put(frameOf(heroSpec, Math.floor(t * 8)), cx, cy, hs, hs * (isBoss ? 1.05 : 0.8), tilt);
    drawOrbit(true);
    // --- the boss's flame attacks: a fan of fireballs on every snare, licks of flame on kicks
    if (isBoss) {
      const since = grid.offset + heroN * HB * beat;
      for (let j = lastAt(snare, t); j >= 0 && t - snare[j].t < 1.8; j--) {
        if (snare[j].t < since) break;
        const dt = t - snare[j].t;
        const n = 5;
        for (let q = 0; q < n; q++) {
          const a = Math.PI * (0.08 + 0.84 * q / (n - 1)) + (hash(j, q) - 0.5) * 0.2 + (j % 2 ? 0.12 : -0.12);
          const v = (TALL ? 120 : 150) * (0.85 + hash(j, q + 5) * 0.3);
          const x = cx + Math.cos(a) * v * dt, y = cy + 8 + Math.sin(a) * v * dt;
          put(frameOf(th.attack, Math.floor(t * 12) + q), x, y, 14 + dt * 8, 14 + dt * 8, dt * 6, clamp(1.8 - dt));
        }
      }
      for (let j = lastAt(kick, t); j >= 0 && t - kick[j].t < 0.5; j--) {
        if (kick[j].t < since) break;
        const dt = t - kick[j].t;
        for (const side of [-1, 1]) put(frameOf(th.lick, Math.floor(t * 14)), cx + side * (hs * 0.42 + dt * 60), cy - hs * 0.1 - dt * 30, 12, 16, side * 0.5, clamp(1 - dt * 2));
      }
    }

    // --- coin stacks: the spectrum along the bottom
    const floor = TALL ? H - 44 : H - 26;
    const colW = W / COLS;
    const tile = Math.min(colW - 2, TALL ? 22 : 18);
    const gap = tile * 0.34; // coins sit on each other
    const maxTiles = TALL ? 16 : 12;
    for (let c = 0; c < COLS; c++) {
      const x = colW * (c + 0.5);
      const e = energy(c, t);
      const n = Math.max(1, Math.round(e * maxTiles));
      for (let r = 0; r < n; r++) {
        put(frameOf(th.bars, Math.floor(t * 14) + c * 2), x, floor - r * gap, tile, tile * 0.9);
      }
      // peak cap: the column's highest in the last 0.5 s, held
      let peak = 0;
      for (let q = 0; q <= 10; q++) peak = Math.max(peak, energy(c, t - q * 0.05));
      const pn = Math.max(1, Math.round(peak * maxTiles));
      put(frameOf(th.cap, Math.floor(t * 12) + c), x, floor - pn * gap - tile * 0.6, tile * 0.7, tile * 0.7);
    }

    // --- rain: sprites fall on every snare
    for (let j = lastAt(snare, t); j >= 0 && t - snare[j].t < 2.4; j--) {
      const dt = t - snare[j].t;
      for (let q = 0; q < 3; q++) {
        const r1 = hash(j, q), r2 = hash(j, q + 7), r3 = hash(j, q + 13);
        const x = 12 + r1 * (W - 24) + Math.sin(dt * 3 + q) * 6;
        const y = -16 + (30 + r2 * 40) * dt + 0.5 * 140 * dt * dt;
        if (y > H + 20) continue;
        const sz = (TALL ? 22 : 20) * (0.7 + r3 * 0.6);
        put(frameOf(th.rain[(j + q) % th.rain.length], Math.floor(t * 10) + q), x, y, sz, sz, (r2 - 0.5) * dt * 4, 0.9);
      }
    }

    // --- burst: the biggest hits flash white and throw confetti
    if (fdt < 1.4) {
      for (let q = 0; q < 18; q++) {
        const a = (q / 18) * Math.PI * 2 + hash(fi, q) * 0.4;
        const v = 90 + hash(fi, q + 40) * 90;
        const x = cx + Math.cos(a) * v * fdt;
        const y = cy + Math.sin(a) * v * fdt + 60 * fdt * fdt;
        put(frameOf(th.burst[q % th.burst.length], Math.floor(t * 12) + q), x, y, 18, 18, 0, clamp(1.4 - fdt));
      }
    }
    ctx.restore();
    if (fdt < 0.5) {
      ctx.fillStyle = `rgba(255, 255, 255, ${0.7 * Math.exp(-fdt / 0.1)})`;
      ctx.fillRect(0, 0, W, H);
    }

    // --- titles: a big card for the first four seconds, then a banner
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const font = (px) => `${px}px Athena, "Press Start 2P", monospace`;
    const shadowText = (text, x, y, px, color) => {
      ctx.font = font(px);
      ctx.fillStyle = "#000";
      ctx.fillText(text, x + 1, y + 1);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    };
    const fitPx = (text, maxW, px) => {
      ctx.font = font(px);
      const w = ctx.measureText(text).width || 1;
      return Math.max(6, Math.floor(px * Math.min(1, maxW / w)));
    };
    if (t < 4) {
      const a = clamp((4 - t) / 0.6);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
      const lines = credit.length;
      const boxH = (TALL ? 40 : 38) + lines * 13;
      const y0 = H * 0.5 - boxH / 2;
      ctx.fillRect(0, y0, W, boxH);
      const drop = (1 - clamp(t / 0.5)) * -20;
      shadowText(title, cx, y0 + 18 + drop, fitPx(title, W - 20, TALL ? 22 : 26), th.gold);
      credit.forEach((line, i) => shadowText(line, cx, y0 + 40 + i * 13, fitPx(line, W - 16, 9), th.ink));
      ctx.restore();
    } else {
      const top = TALL ? 36 : 13; // below the editor's bar.beat counter
      shadowText(title, cx, top, fitPx(title, W - 16, TALL ? 14 : 12), th.gold);
      if (TALL) credit.forEach((line, i) => shadowText(line, cx, top + 15 + i * 10, fitPx(line, W - 16, 7), th.ink));
    }
    if (isBoss && intoHero < 3 && t >= 4 && Math.floor(t * 6) % 2 === 0) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
      ctx.fillRect(0, (TALL ? H * 0.62 : H * 0.78) - 9, W, 18);
      shadowText("WARNING! BOSS APPROACHING", cx, TALL ? H * 0.62 : H * 0.78, fitPx("WARNING! BOSS APPROACHING", W - 16, 10), "#ff3b3b");
    }
    // the beat counter and progress line
    ctx.textAlign = "left";
    shadowText(`${Math.round(grid.bpm)} BPM`, 6, H - 8, 7, th.ink);
    ctx.textAlign = "right";
    shadowText(`${(((beatN % 4) + 4) % 4) + 1}/4`, W - 6, H - 8, 7, th.gold);
    ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
    ctx.fillRect(0, H - 2, W, 2);
    ctx.fillStyle = th.gold;
    ctx.fillRect(0, H - 2, Math.round(W * clamp(t / duration)), 2);
  }

  return { w: W, h: H, names, draw, bpm: grid.bpm, duration };
}

// ---------------------------------------------------------------- the stand-in beat

/**
 * The stand-in beat, as sound: the same boom-bap pattern gridHits draws (a
 * low kick, a snare, hats, a crash on each flash, and a bass note on each
 * bar's first kick), synthesized as mono samples. MV Creator plays it as the
 * track until you load the song itself, so pressing play is never silent and
 * the visualizer hears the drums it draws. Deterministic: the same BPM and
 * length always make the same samples.
 * @returns {Float32Array}
 */
export function standInBeat(bpm = 94, duration = 30, rate = 22050) {
  const n = Math.max(1, Math.ceil(duration * rate));
  const out = new Float32Array(n);
  const hits = gridHits(bpm, 0, duration);
  const noise = rng(0x5eed);
  const add = (t0, len, fn) => {
    const a = Math.floor(t0 * rate);
    const b = Math.min(n, a + Math.floor(len * rate));
    for (let i = Math.max(0, a); i < b; i++) out[i] += fn((i - a) / rate);
  };
  const beat = 60 / (bpm || 94);
  for (const k of hits.kick) {
    let ph = 0;
    add(k.t, 0.4, (t) => {
      ph += (2 * Math.PI * (45 + 95 * Math.exp(-t / 0.035))) / rate;
      return Math.sin(ph) * Math.exp(-t / 0.16) * 0.9 * k.v;
    });
    // A bass note under each bar's downbeat: two bars on A, two on F.
    const bar = Math.round(k.t / beat / 4 * 1000) / 1000;
    if (Number.isInteger(bar)) {
      const f = Math.floor(bar / 2) % 2 ? 43.65 : 55;
      add(k.t, beat * 3.5, (t) => Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.9) * 0.35 * Math.min(1, t / 0.01));
    }
  }
  for (const s of hits.snare) {
    let prev = 0;
    add(s.t, 0.3, (t) => {
      const w = noise() * 2 - 1;
      const hp = w - prev;
      prev = w;
      return (hp * 0.35 * Math.exp(-t / 0.09) + Math.sin(2 * Math.PI * 185 * t) * 0.3 * Math.exp(-t / 0.05)) * s.v;
    });
  }
  for (const h of hits.hat) {
    let p1 = 0, p2 = 0;
    add(h.t, 0.08, (t) => {
      const w = noise() * 2 - 1;
      const d1 = w - p1, d2 = d1 - p2;
      p1 = w;
      p2 = d1;
      return d2 * 0.1 * Math.exp(-t / 0.018) * h.v;
    });
  }
  for (const f of hits.flash) {
    let prev = 0;
    add(f.t, 2, (t) => {
      const w = noise() * 2 - 1;
      const hp = w - prev;
      prev = w;
      return hp * 0.16 * Math.exp(-t / 0.7);
    });
  }
  let peak = 1e-9;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const g = 0.9 / peak;
  for (let i = 0; i < n; i++) out[i] *= g;
  return out;
}

/** Mono samples (-1..1) as a 16-bit PCM WAV file. */
export function encodeWav(samples, rate = 22050) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(bytes.buffer);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return bytes;
}
