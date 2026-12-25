// The canvas under the card: a 180x320 pixel stage, scaled up crisp.
// Every colour goes through q(), which snaps it to RGB555, the Saturn's
// 5 bits a channel. Card 0 is the wish, card 1 is the sky that answers it.

export const W = 180;
export const H = 320;

const q = (r, g, b) => {
  const f = (v) => Math.round(((Math.max(0, Math.min(255, v)) >> 3) * 255) / 31);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
};
const hex = (s) => q(parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16));

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// A tiny seeded random, so the stars land in the same places every visit.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// 5x7 letters for the message.
const FONT = {
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
};

const LINES = [
  { text: "HAPPY", cell: 3, y: 46, hue: "white" },
  { text: "BIRTHDAY", cell: 3, y: 72, hue: "white" },
  { text: "BAYLEE", cell: 4, y: 100, hue: "gold" },
];

function starTargets() {
  const out = [];
  for (const line of LINES) {
    const cols = line.text.length * 6 - 1;
    const x0 = Math.round((W - cols * line.cell) / 2);
    [...line.text].forEach((ch, ci) => {
      FONT[ch].forEach((row, ry) => {
        [...row].forEach((bit, rx) => {
          if (bit === "1") {
            out.push({
              x: x0 + (ci * 6 + rx) * line.cell + (line.cell >> 1),
              y: line.y + ry * line.cell + (line.cell >> 1),
              hue: line.hue,
              big: line.cell > 3,
              order: ci * 7 + rx + ry * 0.3 + (line.y - 46) * 0.9,
            });
          }
        });
      });
    });
  }
  return out;
}

// Dithered sky: bands blended with a 4x4 Bayer pattern, like a Saturn
// background layer short on colours.
function skyLayer(stops, seed, starCount) {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  const img = g.createImageData(W, H);
  const snap = (v) => Math.round(((v >> 3) * 255) / 31);
  for (let y = 0; y < H; y++) {
    const t = (y / (H - 1)) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(t));
    const f = t - i;
    for (let x = 0; x < W; x++) {
      const th = BAYER[(y & 3) * 4 + (x & 3)] / 16;
      const col = f > th ? stops[i + 1] : stops[i];
      const p = (y * W + x) * 4;
      img.data[p] = snap(col[0]);
      img.data[p + 1] = snap(col[1]);
      img.data[p + 2] = snap(col[2]);
      img.data[p + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const r = rng(seed);
  for (let i = 0; i < starCount; i++) {
    const x = (r() * W) | 0;
    const y = (r() * H * 0.62) | 0;
    const b = r();
    g.fillStyle = b > 0.85 ? hex("#ffffff") : b > 0.5 ? hex("#b8c8ff") : hex("#7080c8");
    g.fillRect(x, y, 1, 1);
  }
  return c;
}

function desertLayer() {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  // far mesas
  g.fillStyle = hex("#3a2a6a");
  const mesa = [[0, 236], [18, 236], [24, 222], [56, 222], [62, 236], [104, 236], [110, 228], [132, 228], [138, 236], [180, 236], [180, 260], [0, 260]];
  g.beginPath();
  mesa.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.fill();
  // near ridge
  g.fillStyle = hex("#241a4a");
  for (let x = 0; x < W; x++) {
    const y = 250 + Math.round(Math.sin(x * 0.045) * 4 + Math.sin(x * 0.13) * 2);
    g.fillRect(x, y, 1, H - y);
  }
  // saguaros, because this is Arizona
  const cactus = (x, y, h, s) => {
    g.fillStyle = hex("#1a3a3a");
    g.fillRect(x, y - h, 3 * s, h);
    g.fillRect(x - 4 * s, y - h * 0.6, 2 * s, h * 0.3);
    g.fillRect(x - 4 * s, y - h * 0.4, 4 * s, 2 * s);
    g.fillRect(x + 4 * s, y - h * 0.75, 2 * s, h * 0.35);
    g.fillRect(x + 3 * s, y - h * 0.45, 3 * s, 2 * s);
    g.fillStyle = hex("#2e5a52");
    g.fillRect(x, y - h, 1, h);
  };
  cactus(14, 252, 26, 1);
  cactus(160, 254, 34, 1);
  cactus(124, 250, 14, 1);
  // the hill they stand on
  g.fillStyle = hex("#2a1e3e");
  for (let x = 0; x < W; x++) {
    const y = 268 + Math.round(Math.pow((x - 84) / 90, 2) * 18);
    g.fillRect(x, y, 1, H - y);
  }
  g.fillStyle = hex("#4a3660");
  for (let x = 0; x < W; x++) {
    const y = 268 + Math.round(Math.pow((x - 84) / 90, 2) * 18);
    g.fillRect(x, y, 1, 1);
  }
  return c;
}

const BALLOONS = ["#ff5a7a", "#ffd24a", "#5ad0ff", "#a07aff", "#6ae08a", "#ff9a4a"].map(hex);

export function startStory(canvas, sheet, atlas, onEvent, reduced) {
  const g = canvas.getContext("2d");
  canvas.width = W;
  canvas.height = H;
  g.imageSmoothingEnabled = false;

  const skyWish = skyLayer([[12, 8, 40], [40, 24, 96], [120, 60, 140], [230, 120, 120]], 7, 90);
  const skyParty = skyLayer([[6, 6, 30], [24, 20, 80], [70, 40, 130], [150, 70, 150]], 11, 160);
  const land = desertLayer();
  const targets = starTargets();
  const maxOrder = Math.max(...targets.map((s) => s.order));

  let card = 0;
  let t0 = performance.now();
  let now = t0;
  let phase = "wish"; // wish -> blow -> launch -> party
  let phaseAt = t0;
  let particles = [];
  let comet = null;
  let flash = 0;
  let spelled = false;
  let raf = 0;
  const flies = Array.from({ length: 14 }, (_, i) => ({ x: (i * 47) % W, y: 150 + ((i * 31) % 100), p: i * 0.7 }));
  const confetti = [];

  function spr(name, x, y) {
    const f = atlas[name];
    g.drawImage(sheet, f.x, f.y, f.w, f.h, Math.round(x), Math.round(y), f.w, f.h);
  }

  function burst(x, y, n, colors, speed = 1.4) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.3 + Math.random()) * speed;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 40 + Math.random() * 40, c: colors[(Math.random() * colors.length) | 0] });
    }
  }

  // ------------------------------------------------------------------ cake
  const CAKE_X = 90;
  function cakeY() {
    return 160 + Math.round(Math.sin(now / 520) * 3);
  }
  function drawCake() {
    const cx = CAKE_X;
    const cy = cakeY();
    // glow, dithered rings
    for (let r = 34; r > 0; r -= 6) {
      g.fillStyle = r > 24 ? hex("#5a3a8a") : r > 14 ? hex("#8a5aa8") : hex("#c08ac0");
      for (let y = -r; y <= r; y++) {
        for (let x = -r; x <= r; x++) {
          if (x * x + y * y <= r * r && (x + y + (r >> 1)) % 3 === 0) g.fillRect(cx + x, cy + 8 + y, 1, 1);
        }
      }
    }
    const tier = (w, h, y, body, top, drip) => {
      g.fillStyle = hex("#1c1026");
      g.fillRect(cx - (w >> 1) - 1, y - 1, w + 2, h + 2);
      g.fillStyle = body;
      g.fillRect(cx - (w >> 1), y, w, h);
      g.fillStyle = top;
      g.fillRect(cx - (w >> 1), y, w, 3);
      for (let x = -(w >> 1) + 1; x < w >> 1; x += 3) g.fillRect(cx + x, y + 3, 1, 1 + ((x * 7) & 3) % 3);
      g.fillStyle = drip;
      for (let x = -(w >> 1) + 2; x < (w >> 1) - 1; x += 5) g.fillRect(cx + x, y + h - 3, 2, 1);
    };
    tier(40, 12, cy + 18, hex("#ff8fb0"), hex("#fff0f6"), hex("#ffd24a"));
    tier(30, 10, cy + 8, hex("#a07aff"), hex("#fff0f6"), hex("#5ad0ff"));
    tier(20, 8, cy, hex("#ff8fb0"), hex("#fff0f6"), hex("#6ae08a"));
    // plate
    g.fillStyle = hex("#e8e0ff");
    g.fillRect(cx - 24, cy + 30, 48, 2);
    // the one big candle
    g.fillStyle = hex("#1c1026");
    g.fillRect(cx - 2, cy - 13, 5, 14);
    g.fillStyle = hex("#fff0f6");
    g.fillRect(cx - 1, cy - 12, 3, 12);
    g.fillStyle = hex("#ff5a7a");
    for (let y = -11; y < 0; y += 3) g.fillRect(cx - 1, cy + y, 3, 1);
    if (phase === "wish" || phase === "blow") {
      const fl = Math.sin(now / 70) > 0 ? 1 : 0;
      const lean = phase === "blow" ? 1 + (((now - phaseAt) / 60) | 0) % 2 : 0;
      drawStar(cx + lean, cy - 17 - fl, 3, hex("#ffe27a"), hex("#ff9a4a"));
    }
  }

  function drawStar(x, y, r, c, rim) {
    g.fillStyle = rim;
    g.fillRect(x - r, y, r * 2 + 1, 1);
    g.fillRect(x, y - r, 1, r * 2 + 1);
    g.fillRect(x - 1, y - 1, 3, 3);
    g.fillStyle = c;
    g.fillRect(x - r + 1, y, r * 2 - 1, 1);
    g.fillRect(x, y - r + 1, 1, r * 2 - 1);
    g.fillStyle = hex("#ffffff");
    g.fillRect(x, y, 1, 1);
  }

  function drawFlies() {
    for (const f of flies) {
      f.x += Math.sin(now / 900 + f.p) * 0.15;
      f.y += Math.cos(now / 1100 + f.p * 2) * 0.12;
      if (Math.sin(now / 300 + f.p * 3) > -0.2) {
        g.fillStyle = hex("#d8ff7a");
        g.fillRect(Math.round(f.x), Math.round(f.y), 1, 1);
        if (Math.sin(now / 300 + f.p * 3) > 0.7) {
          g.fillStyle = hex("#6a8a3a");
          g.fillRect(Math.round(f.x) - 1, Math.round(f.y), 3, 1);
          g.fillStyle = hex("#d8ff7a");
          g.fillRect(Math.round(f.x), Math.round(f.y), 1, 1);
        }
      }
    }
  }

  // ------------------------------------------------------------------ balloons
  function drawBalloons(hx1, hy1, hx2, hy2, bob) {
    const spots = [[-20, -44], [-6, -54], [8, -46], [22, -54], [-12, -32], [14, -34]];
    const ax = (hx1 + hx2) / 2;
    const ay = Math.min(hy1, hy2);
    spots.forEach(([dx, dy], i) => {
      const bx = Math.round(ax + dx + Math.sin(now / 700 + i) * 1.5);
      const by = Math.round(ay + dy + bob + Math.cos(now / 800 + i) * 1.2);
      // string
      g.fillStyle = hex("#e8e0ff");
      const hx = i % 2 ? hx2 : hx1;
      const hy = i % 2 ? hy2 : hy1;
      const steps = 24;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        g.fillRect(Math.round(bx + (hx - bx) * t + Math.sin(t * 6 + now / 400) * 0.8), Math.round(by + 6 + (hy - by - 6) * t), 1, 1);
      }
      // balloon
      g.fillStyle = hex("#1c1026");
      for (let y = -7; y <= 7; y++) for (let x = -6; x <= 6; x++) if ((x * x) / 36 + (y * y) / 49 <= 1.15) g.fillRect(bx + x, by + y, 1, 1);
      g.fillStyle = BALLOONS[i];
      for (let y = -6; y <= 6; y++) for (let x = -5; x <= 5; x++) if ((x * x) / 25 + (y * y) / 36 <= 1) g.fillRect(bx + x, by + y, 1, 1);
      g.fillStyle = hex("#ffffff");
      g.fillRect(bx - 3, by - 4, 2, 2);
      g.fillStyle = BALLOONS[i];
      g.fillRect(bx - 1, by + 7, 3, 1);
    });
  }

  // ------------------------------------------------------------------ frames
  function drawWish() {
    g.drawImage(skyWish, 0, 0);
    // moon
    g.fillStyle = hex("#fff4c8");
    for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) if (x * x + y * y <= 81 && (x - 4) * (x - 4) + (y + 2) * (y + 2) > 49) g.fillRect(146 + x, 44 + y, 1, 1);
    g.drawImage(land, 0, 0);
    drawFlies();
    drawCake();
    const bob = Math.round(Math.sin(now / 400) * 1);
    spr("mom_idle", 46, 222 + bob);
    const blowing = phase === "blow";
    spr(blowing ? "kid_blow" : "kid_idle", 76, 238);
    if (blowing) {
      // little puffs of breath toward the candle
      const k = (now - phaseAt) / 600;
      for (let i = 0; i < 4; i++) {
        const t = (k + i * 0.25) % 1;
        g.fillStyle = hex("#e8f4ff");
        g.fillRect(Math.round(88 + t * 2), Math.round(250 - t * 90), 2, 1);
      }
    }
    if (phase === "wish" && Math.sin(now / 260) > 0) {
      // a blinking pointer at the candle
      const y = cakeY() - 32;
      g.fillStyle = hex("#ffffff");
      g.fillRect(CAKE_X - 2, y, 5, 1);
      g.fillRect(CAKE_X - 1, y + 1, 3, 1);
      g.fillRect(CAKE_X, y + 2, 1, 1);
    }
    if (comet) {
      comet.y -= comet.v;
      comet.v += 0.12;
      comet.trail.push([comet.x + Math.sin(comet.y / 9) * 2, comet.y]);
      if (comet.trail.length > 24) comet.trail.shift();
      comet.trail.forEach(([x, y], i) => {
        g.fillStyle = i > 18 ? hex("#ffffff") : i > 10 ? hex("#ffe27a") : hex("#ff9a4a");
        g.fillRect(Math.round(x), Math.round(y), 1 + (i > 16), 2);
      });
      drawStar(Math.round(comet.x), Math.round(comet.y), 4, hex("#ffe27a"), hex("#ff9a4a"));
      if (comet.y < 40) {
        burst(comet.x, comet.y, 160, ["#ffffff", "#ffe27a", "#ff8fb0", "#5ad0ff", "#a07aff"].map(hex), 2.2);
        comet = null;
        flash = reduced ? 0 : 1;
        onEvent({ type: "next" });
      }
    }
  }

  function drawParty() {
    g.drawImage(skyParty, 0, 0);
    const t = now - phaseAt;
    // aurora ribbons
    for (let x = 0; x < W; x++) {
      const y = 158 + Math.round(Math.sin(x / 22 + now / 1300) * 8 + Math.sin(x / 9 + now / 700) * 2);
      for (let d = 0; d < 10; d++) {
        if ((x + d) % 2 === 0) {
          g.fillStyle = d < 4 ? hex("#4affb8") : hex("#2a8a9a");
          g.fillRect(x, y + d, 1, 1);
        }
      }
    }
    // stars fly in and spell the message
    let landed = 0;
    for (const s of targets) {
      const delay = (s.order / maxOrder) * 2400;
      const k = Math.max(0, Math.min(1, (t - delay) / 900));
      if (k <= 0) continue;
      const e = 1 - Math.pow(1 - k, 3);
      const sx = 90 + Math.cos(s.order) * 10;
      const sy = 40;
      const x = Math.round(sx + (s.x - sx) * e);
      const y = Math.round(sy + (s.y - sy) * e - Math.sin(k * Math.PI) * 18);
      if (k >= 1) landed++;
      const tw = Math.sin(now / 240 + s.order * 1.7);
      const c = s.hue === "gold" ? (tw > 0.3 ? hex("#ffe27a") : hex("#ff8fb0")) : tw > 0.5 ? hex("#ffffff") : hex("#b8c8ff");
      g.fillStyle = c;
      if (s.big && k >= 1) {
        g.fillRect(x - 1, y, 3, 1);
        g.fillRect(x, y - 1, 1, 3);
      } else {
        g.fillRect(x, y, 2, 2);
        if (tw > 0.85) {
          g.fillRect(x - 1, y, 3, 1);
          g.fillRect(x, y - 1, 1, 3);
        }
      }
    }
    if (!spelled && landed === targets.length) {
      spelled = true;
      onEvent({ type: "spelled" });
      for (let i = 0; i < 70; i++) confetti.push(newConfetti(true));
    }
    // the two of them float up under the balloons
    const rise = Math.min(1, t / 2600);
    const e = 1 - Math.pow(1 - rise, 3);
    const bob = Math.round(Math.sin(now / 600) * 3);
    const baseY = Math.round(360 - e * 156) + bob;
    const momX = 58;
    const kidX = 96;
    drawBalloons(momX + 20, baseY + 3, kidX + 3, baseY + 24, 0);
    spr("mom_up", momX, baseY);
    spr("kid_up", kidX, baseY + 16);
    // confetti
    if (spelled && confetti.length < 90 && Math.random() < 0.3) confetti.push(newConfetti(false));
    for (const c of confetti) {
      c.y += c.v;
      c.x += Math.sin(now / 300 + c.p) * 0.3;
      g.fillStyle = c.c;
      g.fillRect(Math.round(c.x), Math.round(c.y), Math.sin(now / 150 + c.p) > 0 ? 2 : 1, 1);
    }
    for (let i = confetti.length - 1; i >= 0; i--) if (confetti[i].y > H) confetti.splice(i, 1);
  }

  function newConfetti(anywhere) {
    return { x: Math.random() * W, y: anywhere ? -Math.random() * 120 : -4, v: 0.5 + Math.random() * 0.8, p: Math.random() * 9, c: BALLOONS[(Math.random() * BALLOONS.length) | 0] };
  }

  function drawParticles() {
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.025;
      p.vx *= 0.985;
      p.life--;
      if (p.life > 0 && (p.life > 12 || p.life % 2)) {
        g.fillStyle = p.c;
        g.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
      }
    }
    particles = particles.filter((p) => p.life > 0);
  }

  function frame(ts) {
    now = ts;
    if (phase === "blow" && now - phaseAt > 650) {
      phase = "launch";
      phaseAt = now;
      comet = { x: CAKE_X, y: cakeY() - 17, v: 0.6, trail: [] };
      onEvent({ type: "launch" });
    }
    if (card === 0) drawWish();
    else drawParty();
    drawParticles();
    if (flash > 0) {
      g.fillStyle = `rgba(255,255,255,${flash})`;
      g.fillRect(0, 0, W, H);
      flash = Math.max(0, flash - 0.05);
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    show(i) {
      card = i;
      phaseAt = performance.now();
      if (i === 0) {
        phase = "wish";
        comet = null;
        spelled = false;
        confetti.length = 0;
        particles = [];
      } else {
        phase = "party";
        spelled = false;
      }
    },
    // Taps arrive in stage pixels. Returns what the tap did.
    tap(x, y) {
      if (card === 0) {
        if (phase !== "wish") return "busy";
        phase = "blow";
        phaseAt = performance.now();
        return "blow";
      }
      burst(x, y, 60, BALLOONS.concat([hex("#ffffff")]), 1.6);
      return "pop";
    },
    stop() {
      cancelAnimationFrame(raf);
    },
  };
}
