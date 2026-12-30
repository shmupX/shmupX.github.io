<script>
  // KINETIC WORDS: every word of the subtitles, one at a time, each with its
  // own spriteX sprite. Words first take a sprite whose name they say (a word
  // "money" finds a sheet called money), the rest walk through every other
  // sprite in a shuffled order, so a full song shows the whole of spriteX.
  // Gaps between lines march the sprites no word took, and the outro fills a
  // wall with every sprite there is.
  //
  // Everything on the canvas is worked out from the time t (no running state),
  // so scrubbing, pausing and frame-by-frame rendering all draw the same frame.
  // Sprites are read in place from spriteX's sheets (see spritex.js).
  import { onDestroy, onMount } from "svelte";
  import { drawFrame, groupFor, listSprites, loadSprite, nameTokens, peekSprite } from "./spritex.js";

  let { t = 0, project, analysis = null, duration = 0, hot = false } = $props();

  let canvas = $state(null);
  let sprites = $state.raw([]);
  let listed = $state(false); // sprite catalogue arrived, failed, or timed out
  let tick = $state(0); // bumps when a sheet arrives, so a paused stage redraws
  let size = $state({ w: 0, h: 0 });
  let font = "monospace";
  const LIST_TIMEOUT_MS = 8000;

  // ------------------------------------------------------------ the words
  const words = $derived.by(() => {
    const cues = project.lanes
      .filter((l) => l.kind === "subtitle")
      .flatMap((l) => l.clips)
      .filter((c) => c.text)
      .sort((a, b) => a.start - b.start);
    const out = [];
    cues.forEach((c, ci) => {
      const raw = String(c.text).split(/\s+/).filter(Boolean);
      const total = raw.reduce((s, w) => s + w.length + 1, 0) || 1;
      const span = c.len * 0.92;
      let acc = 0;
      raw.forEach((w) => {
        const text = w.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, "") || w;
        out.push({ text: text.toUpperCase(), key: text.toLowerCase().replace(/[^a-z]/g, ""), start: c.start + (span * acc) / total, cue: ci, cueStart: c.start, cueEnd: c.start + c.len });
        acc += w.length + 1;
      });
    });
    for (let i = 0; i < out.length; i++) out[i].end = Math.min(out[i + 1]?.start ?? Infinity, out[i].cueEnd);
    return out;
  });

  // A small seeded random, so the same song always picks the same sprites.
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

  // Which sprite each word gets, and the ones no word took.
  const plan = $derived.by(() => {
    const n = sprites.length;
    if (!n) return { pick: [], extras: [], order: [] };
    const byToken = new Map();
    sprites.forEach((s, i) => {
      for (const tok of nameTokens(s.name)) {
        if (!byToken.has(tok)) byToken.set(tok, []);
        byToken.get(tok).push(i);
      }
    });
    const r = rng(0x4d1da5);
    const order = sprites.map((_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const used = new Uint8Array(n);
    let next = 0;
    const pick = words.map((w) => {
      const hits = w.key.length >= 3 ? (byToken.get(w.key) ?? []) : [];
      const fresh = hits.find((i) => !used[i]);
      if (fresh !== undefined) return (used[fresh] = 1), fresh;
      if (hits.length) return hits[0]; // say it again, show it again
      for (let k = 0; k < n; k++) {
        const i = order[(next + k) % n];
        if (!used[i]) {
          next = (next + k + 1) % n;
          used[i] = 1;
          return i;
        }
      }
      return order[next++ % n]; // more words than sprites: go round again
    });
    const extras = order.filter((i) => !used[i]);
    return { pick, extras: extras.length ? extras : order, order };
  });

  const firstStart = $derived(words[0]?.start ?? 0);
  const outroAt = $derived(words.length ? words[words.length - 1].cueEnd + 0.4 : Infinity);

  function wordAt(time) {
    let lo = 0;
    let hi = words.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (words[mid].start <= time) (found = mid), (lo = mid + 1);
      else hi = mid - 1;
    }
    if (found < 0) return -1;
    return time < words[found].cueEnd + 0.25 ? found : -1;
  }

  // ------------------------------------------------------------ loading
  let lastWant = -1;
  function want(i, urgent) {
    const s = sprites[i];
    if (!s || peekSprite(s) !== undefined) return;
    loadSprite(s, urgent).then(() => tick++);
  }
  $effect(() => {
    // The next dozen words' sheets jump the queue.
    const i = Math.max(0, wordAt(t));
    if (!plan.pick.length || i === lastWant) return;
    lastWant = i;
    for (let k = 0; k < 12 && i + k < plan.pick.length; k++) want(plan.pick[i + k], true);
  });

  let alive = true;
  onMount(async () => {
    font = getComputedStyle(canvas).getPropertyValue("--font-display").trim() || "monospace";
    const ro = new ResizeObserver(() => (size = { w: canvas.clientWidth, h: canvas.clientHeight }));
    ro.observe(canvas);
    stopResize = () => ro.disconnect();
    // The overlay must clear even when the catalogue hangs, fails, or the
    // project has no subtitle words (plan.pick stays empty in that case).
    let list = [];
    try {
      list = await Promise.race([
        listSprites(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("sprite list timed out")), LIST_TIMEOUT_MS)),
      ]);
    } catch {
      list = [];
    }
    if (!alive) return;
    sprites = Array.isArray(list) ? list : [];
    listed = true;
    tick++;
    globalThis.__kinetic = { total: sprites.length, loaded: 0, words: words.length };
    // Then everything, in the order the song shows it, so the outro wall is full.
    const seen = new Set();
    const all = [...plan.pick, ...plan.extras, ...plan.order].filter((i) => !seen.has(i) && seen.add(i));
    for (const i of all) {
      loadSprite(sprites[i]).then(() => {
        tick++;
        if (globalThis.__kinetic) globalThis.__kinetic.loaded++;
      }).catch(() => {});
    }
  });
  let stopResize = () => {};
  onDestroy(() => {
    alive = false;
    stopResize();
  });

  // ------------------------------------------------------------ drawing
  $effect(() => {
    void tick;
    void size;
    void listed;
    draw(t);
  });

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const easeBack = (k) => {
    const c = 1.9;
    return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2);
  };

  function levelAt(time) {
    const lv = analysis?.level;
    if (!lv?.length) return 0;
    return lv[clamp(Math.floor(time * (analysis.rate || 100)), 0, lv.length - 1)] || 0;
  }

  function spriteOf(i) {
    const s = sprites[i];
    return s ? peekSprite(s) : null;
  }

  function frameOf(sprite, word, seed, time, fps = 10) {
    const g = groupFor(sprite, word, seed);
    if (!g) return null;
    return g.frames[Math.floor(Math.max(0, time) * fps) % g.frames.length];
  }

  function draw(time) {
    if (!canvas) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const H = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const u = Math.min(W, H * 0.75) / 100;

    // The track's own tempo when it's been heard, else the project's grid.
    const bl = 60 / (analysis?.bpm || project.bpm || 120);
    const beat = (time - (analysis?.bpm ? analysis.offset || 0 : project.offset || 0)) / bl;
    const phase = beat >= 0 ? beat - Math.floor(beat) : 0;
    const down = beat >= 0 && Math.floor(beat) % (project.beatsPerBar || 4) === 0;
    const lvl = levelAt(time);
    const kick = clamp((lvl - levelAt(time - 0.06)) * 5);

    const idx = wordAt(time);
    const w = idx >= 0 ? words[idx] : null;
    // Past a BPM OVER rule the whole thing runs gold.
    const hue = hot ? 42 + ((idx * 7) % 18) : w ? (w.cue * 53 + idx * 9) % 360 : (time * 12) % 360;

    // Background: a deep two-tone wash that turns with every line.
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, `hsl(${hue} 70% ${10 + lvl * 8}%)`);
    g.addColorStop(1, `hsl(${(hue + 70) % 360} 80% 4%)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    if (!listed) {
      label(ctx, "LOADING SPRITEX…", W / 2, H / 2, 5 * u, "#fff");
      return;
    }

    if (time >= outroAt && plan.order.length) return outro(ctx, time, W, H, u, phase, lvl);

    if (w) {
      // Wallpaper: the line's first sprite, tiled small and scrolling.
      const first = words.findIndex((x) => x.cue === w.cue);
      const wp = spriteOf(plan.pick[first]);
      const wf = wp && frameOf(wp, words[first].key, first, time, 4);
      if (wf) {
        ctx.globalAlpha = 0.13;
        const step = 16 * u;
        const off = (time * 9 * u) % step;
        for (let y = -step + off; y < H + step; y += step)
          for (let x = -step + off * 0.6, k = 0; x < W + step; x += step, k++) drawFrame(ctx, wf, x + ((Math.floor(y / step) & 1) * step) / 2, y, step * 0.7, step * 0.7);
        ctx.globalAlpha = 1;
      }

      ring(ctx, W / 2, H * 0.4, u, lvl, hue, time);

      // The line so far: earlier words' sprites drift up around the hero.
      for (let k = first; k < idx; k++) {
        const s = spriteOf(plan.pick[k]);
        const f = s && frameOf(s, words[k].key, k, time - words[k].start, 8);
        if (!f) continue;
        const age = time - words[k].start;
        const x = (0.12 + 0.76 * hash(k, 1)) * W;
        const y = (0.18 + 0.62 * hash(k, 2)) * H - age * 5 * u;
        ctx.globalAlpha = clamp(age * 4) * 0.75;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.sin(age * 2 + k) * 0.15);
        drawFrame(ctx, f, 0, 0, 20 * u, 20 * u);
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      // The word's own sprite: big, sharp, animating, bouncing on the beat.
      const hero = spriteOf(plan.pick[idx]);
      const age = time - w.start;
      const pop = easeBack(clamp(age / 0.16));
      const bounce = 1 + 0.07 * Math.pow(1 - phase, 3) + lvl * 0.1;
      const hf = hero && frameOf(hero, w.key, idx, age, 10);
      if (hf) {
        const sx = (hash(idx, 3) - 0.5) * kick * 3 * u;
        drawFrame(ctx, hf, W / 2 + sx, H * 0.4 - Math.pow(1 - phase, 2) * 2 * u, 64 * u * pop * bounce, 52 * u * pop * bounce);
      }

      // The word.
      const tilt = (hash(idx, 4) - 0.5) * 0.16;
      ctx.save();
      ctx.translate(W / 2, H * 0.7);
      ctx.rotate(tilt);
      const sc = clamp(age / 0.1) * (1 + 0.5 * (1 - clamp(age / 0.14)));
      ctx.scale(sc, sc);
      fitWord(ctx, w.text, 90 * u, 20 * u, `hsl(${hue} 100% 62%)`, u);
      ctx.restore();

      karaoke(ctx, w.cue, idx, W, H, u, hue);

      // Which sprite this is, and how far through spriteX the song is.
      const name = sprites[plan.pick[idx]]?.name ?? "";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.font = `${3 * u}px ${font}`;
      ctx.fillStyle = "rgba(255,255,255,.75)";
      ctx.fillText(`SPRITEX · ${name}`, 3 * u, 3 * u);
      ctx.fillStyle = "rgba(255,255,255,.45)";
      ctx.fillText(`WORD ${idx + 1}/${words.length}`, 3 * u, 7 * u);
    } else {
      parade(ctx, time, W, H, u, phase);
      if (time < firstStart) {
        const k = clamp(time / 1.2);
        label(ctx, "MIDAS", W / 2, H * 0.48, 22 * u * easeBack(k), `hsl(${hue} 100% 62%)`, true);
        label(ctx, `${words.length} WORDS × ${sprites.length} SPRITES`, W / 2, H * 0.56, 4 * u, "#fff");
        label(ctx, "EVERY SPRITE FROM SPRITEX", W / 2, H * 0.6, 3.2 * u, "rgba(255,255,255,.6)");
      }
    }

    // Down-beat flash.
    if (down) {
      ctx.fillStyle = `rgba(255,255,255,${0.16 * Math.pow(1 - phase, 6)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // The whole line along the bottom: sung words lit, this one in colour, the rest dim.
  function karaoke(ctx, cue, idx, W, H, u, hue) {
    const px = 4.4 * u;
    ctx.font = `${Math.round(px)}px ${font}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const line = [];
    for (let k = 0; k < words.length; k++) if (words[k].cue === cue) line.push(k);
    const space = ctx.measureText(" ").width;
    const rows = [[]];
    let rowW = 0;
    for (const k of line) {
      const ww = ctx.measureText(words[k].text).width;
      if (rows[rows.length - 1].length && rowW + space + ww > W * 0.9) rows.push([]), (rowW = 0);
      rows[rows.length - 1].push({ k, ww });
      rowW += (rowW ? space : 0) + ww;
    }
    const lh = px * 1.35;
    const top = H * 0.93 - rows.length * lh;
    ctx.fillStyle = "rgba(0,0,0,.55)";
    ctx.fillRect(0, top - lh * 0.35, W, rows.length * lh + lh * 0.5);
    rows.forEach((row, r) => {
      const total = row.reduce((s, x) => s + x.ww, 0) + space * (row.length - 1);
      let x = (W - total) / 2;
      for (const { k, ww } of row) {
        ctx.fillStyle = k === idx ? `hsl(${hue} 100% 66%)` : k < idx ? "#fff" : "rgba(255,255,255,.4)";
        ctx.fillText(words[k].text, x, top + r * lh + lh / 2);
        x += ww + space;
      }
    });
  }

  function ring(ctx, cx, cy, u, lvl, hue, time) {
    const r = 30 * u * (0.85 + lvl * 0.45);
    ctx.strokeStyle = `hsla(${(hue + 180) % 360} 100% 60% / .55)`;
    ctx.lineWidth = 1.2 * u;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    const n = 32;
    const f = Math.floor(time * 15);
    ctx.fillStyle = `hsla(${(hue + 180) % 360} 100% 65% / .5)`;
    for (let i = 0; i < n; i++) {
      const len = (2 + 12 * lvl * (0.4 + 0.6 * hash(i, f))) * u;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((i / n) * Math.PI * 2 + time * 0.3);
      ctx.fillRect(r + u, -0.8 * u, len, 1.6 * u);
      ctx.restore();
    }
  }

  // Sprites no word took, marching across in two rows.
  function parade(ctx, time, W, H, u, phase) {
    const list = plan.extras;
    if (!list.length) return;
    const spacing = 24 * u;
    for (const [row, y, dir, off] of [
      [0, 0.32, 1, 0],
      [1, 0.72, -1, 7],
    ]) {
      const pos = time * 14 * u;
      const first = Math.floor(pos / spacing);
      for (let j = -1; j <= Math.ceil(W / spacing) + 1; j++) {
        const gi = first + j;
        let x = gi * spacing - pos;
        if (dir < 0) x = W - x;
        const id = list[(((gi + off + row * 3) % list.length) + list.length) % list.length];
        const s = spriteOf(id);
        const f = s && frameOf(s, "", id, time, 8);
        if (!f) continue;
        const hop = Math.abs(Math.sin((phase + j * 0.25) * Math.PI)) * 3 * u;
        drawFrame(ctx, f, x, y * H - hop, 18 * u, 18 * u);
      }
    }
  }

  // The wall: every sprite in spriteX, filling in tile by tile.
  function outro(ctx, time, W, H, u, phase, lvl) {
    const N = plan.order.length;
    const cols = Math.ceil(Math.sqrt((N * W) / H));
    const rows = Math.ceil(N / cols);
    const cell = Math.min(W / cols, H / rows);
    const ox = (W - cols * cell) / 2;
    const oy = (H - rows * cell) / 2;
    const span = Math.max(4, (duration || outroAt + 20) - outroAt) * 0.7;
    const shown = Math.floor(N * clamp((time - outroAt) / span));
    for (let k = 0; k < shown; k++) {
      const id = plan.order[k];
      const s = spriteOf(id);
      const f = s && frameOf(s, "", id, time, 6);
      const c = k % cols;
      const r = Math.floor(k / cols);
      ctx.fillStyle = "rgba(255,255,255,.05)";
      ctx.fillRect(ox + c * cell + 1, oy + r * cell + 1, cell - 2, cell - 2);
      if (!f) continue;
      const fresh = clamp((time - outroAt - (k / N) * span) / 0.25);
      drawFrame(ctx, f, ox + (c + 0.5) * cell, oy + (r + 0.5) * cell, cell * 0.9 * fresh, cell * 0.9 * fresh);
    }
    const end = clamp((time - outroAt - span) / 1.5);
    if (end > 0) {
      ctx.fillStyle = `rgba(0,0,0,${0.6 * end})`;
      ctx.fillRect(0, H * 0.38, W, H * 0.24);
      ctx.globalAlpha = end;
      label(ctx, "EVERY WORD", W / 2, H * 0.46, 9 * u, "#fff", true);
      label(ctx, "EVERY SPRITE", W / 2, H * 0.53, 9 * u, "#ffd23c", true);
      label(ctx, `SPRITEX · ${N} SPRITES · MV CREATOR`, W / 2, H * 0.585, 3 * u, "rgba(255,255,255,.8)");
      ctx.globalAlpha = 1;
    }
    if (Math.floor(phase * 2) === 0 && lvl > 0.6) {
      ctx.fillStyle = `rgba(255,255,255,${0.08 * (1 - phase * 2)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function label(ctx, text, x, y, px, color, outline = false) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${Math.round(px)}px ${font}`;
    if (outline) {
      ctx.lineJoin = "round";
      ctx.lineWidth = px * 0.14;
      ctx.strokeStyle = "#000";
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function fitWord(ctx, text, maxW, px, color, u) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${px}px ${font}`;
    const m = ctx.measureText(text).width;
    if (m > maxW) px = Math.max(5 * u, (px * maxW) / m);
    ctx.font = `${Math.round(px)}px ${font}`;
    ctx.lineJoin = "round";
    ctx.lineWidth = px * 0.18;
    ctx.strokeStyle = "#000";
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.save();
    ctx.beginPath();
    ctx.rect(-maxW, -px * 0.6, maxW * 2, px * 0.52);
    ctx.clip();
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
</script>

<canvas class="kinetic" bind:this={canvas} aria-hidden="true"></canvas>

<style>
  .kinetic { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; image-rendering: pixelated; }
</style>
