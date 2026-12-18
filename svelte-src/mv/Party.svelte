<script>
  // AUDIO PARTY: Daniel's audio-party-vue visualizer (easierbycode.com/
  // audio-party-vue), ported to MV Creator's stage. Same recipe as the
  // original: a 32-point FFT (16 bars) of the playing track drives
  //   bar 10 → the background frames, the stage lights and the lips,
  //   bars 4, 6 and 15 → the tint of the three star layers,
  // and the 16 bars draw along the bottom in rgb(level, 50, 50).
  // Its pictures are read in place from the original site (no copies).
  //
  // MV Creator adds the tempo: while a BPM OVER trigger is past its
  // threshold the bars run hot (gold) and the BPM shows in the corner.
  import { onDestroy } from "svelte";

  // backdrop: false leaves out the background frames, lights and lips and keeps
  // the bars low, for when another layer (SPRITEX WORDS) is the picture and
  // the party plays over it.
  // clock: when set (a recorder stepping the time), draw once per step instead of every animation frame.
  let { analyser = null, active = false, hot = false, bpm = 0, playing = false, backdrop = true, clock = null } = $props();

  const BASE = "https://easierbycode.com/audio-party-vue/img/";
  const FILES = {
    bg: ["bg-1.9e3df79c", "bg-2.cae17fe4", "bg-3.fac916ba", "bg-4.6a2c7f2e", "bg-5.44828314"],
    stars: ["star-bg-0.c108e6f4", "star-bg-1.5f832218"],
    lights: [
      "lights1-yellow-1.17bdf1f0", "lights1-yellow-2.16e6e8d3", "lights1-yellow-3.4bba1018", "lights1-yellow-4.91221c29",
      "lights2-blue-1.6d6ec42a", "lights2-blue-2.e1ba5b0e", "lights2-blue-3.9334f951", "lights2-blue-4.8c5e0cf1",
      "lights3-green-1.51c49e78", "lights3-green-2.90393dd7", "lights3-green-3.4481bd3e", "lights3-green-4.0f1741e9",
      "lights4-purple-1.b96ac5f5", "lights4-purple-2.af776b91", "lights4-purple-3.b573d1d3", "lights4-purple-4.5528f6fa",
    ],
    lips: ["lips.0e25ad2c"], // six 500×270 frames side by side
  };
  // The original's light show: each colour climbs 1-4 and back down.
  const lightFrames = [];
  for (let c = 0; c < 4; c++) for (const f of [0, 1, 2, 3, 2, 1, 0]) lightFrames.push(c * 4 + f);

  /** @type {HTMLCanvasElement} */
  let canvas = $state();
  const img = {};
  const load = (name) => {
    if (img[name]) return img[name];
    const im = new Image();
    im.decoding = "async";
    im.src = BASE + name + ".png";
    img[name] = im;
    return im;
  };
  const ok = (im) => im && im.complete && im.naturalWidth > 0;

  let raf = 0;
  let last = 0;
  let data = new Uint8Array(16);
  const stars = [0, 1, 2].map((i) => ({ key: FILES.stars[i % 2], y: 0, speed: i * 10, flipX: i === 1, flipY: i === 2 }));
  const lips = { x: 0.3, y: 0.4, vx: 0.16, vy: -0.08 };
  let tint = null;

  $effect(() => {
    if (!active) return;
    for (const list of Object.values(FILES)) list.forEach(load);
    last = performance.now();
    if (clock !== null) return;
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  });

  $effect(() => {
    if (clock === null || !active) return;
    void clock;
    void hot;
    paint(performance.now());
  });

  onDestroy(() => cancelAnimationFrame(raf));

  const tintOf = (pct) => "#" + ((0x0a0a0a | Math.floor(pct * 0xffffff)) >>> 0).toString(16).padStart(6, "0").slice(-6);

  function frame(now) {
    raf = requestAnimationFrame(frame);
    paint(now);
  }

  function paint(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!canvas) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const H = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);

    if (analyser && data.length !== analyser.frequencyBinCount) data = new Uint8Array(analyser.frequencyBinCount);
    if (analyser) analyser.getByteFrequencyData(data);
    else data.fill(0);
    const pct = (i) => (data[i] ?? 0) / 255;

    // Stars, three layers drifting down, tinted by bars 15, 4 and 6.
    const tintBars = [14, 3, 5];
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const im = img[s.key];
      if (!ok(im)) continue;
      const h = (W / im.naturalWidth) * im.naturalHeight;
      if (playing) s.y = (s.y + s.speed * dt * (W / 480)) % h;
      tint ??= document.createElement("canvas");
      tint.width = im.naturalWidth;
      tint.height = im.naturalHeight;
      const t = tint.getContext("2d");
      t.globalCompositeOperation = "source-over";
      t.drawImage(im, 0, 0);
      t.globalCompositeOperation = "multiply";
      t.fillStyle = tintOf(pct(tintBars[i]));
      t.fillRect(0, 0, tint.width, tint.height);
      t.globalCompositeOperation = "destination-in";
      t.drawImage(im, 0, 0);
      for (let y = s.y - h; y < H; y += h) {
        ctx.save();
        ctx.translate(s.flipX ? W : 0, 0);
        ctx.scale(s.flipX ? -1 : 1, 1);
        ctx.drawImage(tint, 0, y, W, h);
        ctx.restore();
      }
    }

    const p10 = pct(9);
    // Background frames across the top, chosen by bar 10.
    const bg = img[FILES.bg[Math.min(4, Math.round(p10 * 4))]];
    if (backdrop && ok(bg)) ctx.drawImage(bg, 0, 0, W, (W / bg.naturalWidth) * bg.naturalHeight);

    ctx.globalCompositeOperation = "lighter";
    if (!backdrop) {
      ctx.globalCompositeOperation = "source-over";
      return bars(ctx, W, H, dpr, 0.06);
    }
    // Stage lights, top centre, 55% wide.
    const lt = img[FILES.lights[lightFrames[Math.min(lightFrames.length - 1, Math.round(p10 * (lightFrames.length - 1)))]]];
    if (ok(lt)) {
      const w = W * 0.55;
      const h = (w / lt.naturalWidth) * lt.naturalHeight;
      ctx.drawImage(lt, (W - w) / 2, -10 * dpr, w, h);
    }
    // Lips bouncing off the edges, mouth opened by bar 10.
    const lp = img[FILES.lips[0]];
    if (ok(lp)) {
      const fw = lp.naturalWidth / 6;
      const w = W * 0.36;
      const h = (w / fw) * lp.naturalHeight;
      if (playing) {
        lips.x += lips.vx * dt;
        lips.y += lips.vy * dt;
        if (lips.x < 0 || lips.x + w / W > 1) lips.vx *= -1;
        if (lips.y < 0 || lips.y + h / H > 1) lips.vy *= -1;
        lips.x = Math.max(0, Math.min(1 - w / W, lips.x));
        lips.y = Math.max(0, Math.min(Math.max(0, 1 - h / H), lips.y));
      }
      const f = Math.min(5, Math.round(p10 * 5));
      ctx.drawImage(lp, f * fw, 0, fw, lp.naturalHeight, lips.x * W, lips.y * H, w, h);
    }
    ctx.globalCompositeOperation = "source-over";
    bars(ctx, W, H, dpr, 0.36);
  }

  // The 16 bars along the bottom, up to `max` of the height.
  function bars(ctx, W, H, dpr, max) {
    const n = data.length || 16;
    const bw = W / n;
    for (let i = 0; i < n; i++) {
      const v = data[i] ?? 0;
      const bh = (v / 255) * H * max;
      ctx.fillStyle = hot ? `rgb(255, ${Math.round(140 + v / 3)}, 40)` : `rgb(${v}, 50, 50)`;
      ctx.fillRect(i * bw, H - bh, Math.ceil(bw), bh);
    }

    if (bpm) {
      ctx.font = `${Math.round(11 * dpr)}px monospace`;
      ctx.fillStyle = hot ? "#ffd23c" : "rgba(255,255,255,.7)";
      ctx.fillText(`${Math.round(bpm)} BPM${hot ? " ▲" : ""}`, 8 * dpr, H - 8 * dpr - H * max);
    }
  }
</script>

{#if active}<canvas class="party" bind:this={canvas} aria-hidden="true"></canvas>{/if}

<style>
  .party { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
</style>
