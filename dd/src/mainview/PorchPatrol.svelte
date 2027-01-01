<script lang="ts">
  // Porch Patrol: the camera-feed shmup prototype from the DD plan. Your own
  // webcam (or a demo feed) is the stage; dd-core's motion grid turns movement
  // in the feed into enemy spawns; the camera-style clock is the score clock.
  // Frames stay in this view's memory: nothing is recorded, saved or sent.
  import { onDestroy } from "svelte";
  import { core } from "./lib/dd";

  const W = 360, H = 640; // stage, portrait like the 2028 screen
  const SW = 64, SH = 48; // motion sample size
  const COLS = 8, ROWS = 6;

  let canvas: HTMLCanvasElement;
  let video: HTMLVideoElement;
  let source = $state<"off" | "camera" | "demo">("off");
  let score = $state(0);
  let hot = $state(0);
  let note = $state("");

  type Foe = { x: number; y: number; vy: number };
  let foes: Foe[] = [];
  let shots: { x: number; y: number }[] = [];
  let shipX = W / 2;
  let started = 0;
  let raf = 0;
  let stream: MediaStream | null = null;
  const sample = document.createElement("canvas");
  sample.width = SW;
  sample.height = SH;
  const sctx = sample.getContext("2d", { willReadFrequently: true })!;
  let prev: Uint8ClampedArray | null = null;
  const cooldown = new Float64Array(COLS * ROWS);

  // A stand-in feed for machines with no camera: two blobs crossing a porch.
  const demo = document.createElement("canvas");
  demo.width = SW;
  demo.height = SH;
  const dctx = demo.getContext("2d")!;
  function drawDemo(t: number) {
    dctx.fillStyle = "#5a4636";
    dctx.fillRect(0, 0, SW, SH);
    dctx.fillStyle = "#7d6350";
    for (let y = 30; y < SH; y += 6) dctx.fillRect(0, y, SW, 3);
    dctx.fillStyle = "#e8d9c4";
    dctx.fillRect(((t / 40) % (SW + 20)) - 10, 18, 10, 22);
    dctx.fillRect(SW - (((t / 65) % (SW + 20)) - 10), 24, 8, 16);
  }

  async function start(kind: "camera" | "demo") {
    stop();
    note = "";
    if (kind === "camera") {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
        video.srcObject = stream;
        await video.play();
      } catch (e) {
        note = `No camera (${(e as Error).name}). Try the demo feed.`;
        return;
      }
    }
    source = kind;
    score = 0;
    foes = [];
    shots = [];
    prev = null;
    started = performance.now();
    const c = await core();
    const ctx = canvas.getContext("2d")!;
    let lastShot = 0;

    const frame = (now: number) => {
      // 1. Sample the feed small and ask the core what moved.
      if (source === "demo") drawDemo(now);
      const feed: CanvasImageSource = source === "demo" ? demo : video;
      sctx.drawImage(feed, 0, 0, SW, SH);
      const cur = sctx.getImageData(0, 0, SW, SH).data;
      if (prev) {
        const { cells } = c.motionGrid(prev, cur, SW, SH, { cols: COLS, rows: ROWS, threshold: 28 });
        const per = (SW / COLS) * (SH / ROWS);
        hot = 0;
        cells.forEach((n, i) => {
          if (n < per * 0.15) return;
          hot++;
          if (now < cooldown[i]) return;
          cooldown[i] = now + 900;
          const col = i % COLS, row = Math.floor(i / COLS);
          foes.push({ x: ((col + 0.5) / COLS) * W, y: ((row + 0.5) / ROWS) * H * 0.5, vy: 1.2 + row * 0.2 });
        });
      }
      prev = new Uint8ClampedArray(cur);

      // 2. Play: the ship fires on its own; shots clear foes; foes that reach
      //    the bottom cost points.
      if (now - lastShot > 160) {
        shots.push({ x: shipX, y: H - 70 });
        lastShot = now;
      }
      shots = shots.map((s) => ({ ...s, y: s.y - 9 })).filter((s) => s.y > -10);
      foes.forEach((f) => (f.y += f.vy));
      foes = foes.filter((f) => {
        const hit = shots.findIndex((s) => Math.abs(s.x - f.x) < 16 && Math.abs(s.y - f.y) < 16);
        if (hit >= 0) {
          shots.splice(hit, 1);
          score += 100;
          return false;
        }
        if (f.y > H) {
          score = Math.max(0, score - 50);
          return false;
        }
        return true;
      });

      // 3. Draw: the feed as the stage, dimmed, then the game on top.
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, H);
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = 0.55;
      ctx.drawImage(feed, 0, 0, W, H * 0.75);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ff3d7f";
      foes.forEach((f) => ctx.fillRect(f.x - 10, f.y - 10, 20, 20));
      ctx.fillStyle = "#39f3bb";
      shots.forEach((s) => ctx.fillRect(s.x - 2, s.y - 8, 4, 12));
      ctx.beginPath();
      ctx.moveTo(shipX, H - 90);
      ctx.lineTo(shipX - 16, H - 60);
      ctx.lineTo(shipX + 16, H - 60);
      ctx.fill();
      // The camera-style clock: wall time, plus time on patrol as the score clock.
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      const up = Math.floor((now - started) / 1000);
      ctx.font = "14px ui-monospace, monospace";
      ctx.fillStyle = "#fff";
      ctx.fillText(stamp, 10, 22);
      ctx.fillText(`PATROL ${pad(Math.floor(up / 60))}:${pad(up % 60)}  SCORE ${score}`, 10, 42);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    source = "off";
  }

  function move(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    shipX = ((e.clientX - r.left) / r.width) * W;
  }

  onDestroy(stop);
</script>

<h2>PORCH PATROL · CAMERA-FEED SHMUP PROTOTYPE</h2>
<p class="dim">
  Movement in the feed spawns invaders. The feed stays on this computer: nothing is recorded, saved or sent.
</p>
<div class="row">
  <button class={{ on: source === "camera" }} onclick={() => start("camera")}>Use my camera</button>
  <button class={{ on: source === "demo" }} onclick={() => start("demo")}>Demo feed</button>
  <button onclick={stop} disabled={source === "off"}>Stop</button>
  <span class="dim">moving cells: {hot}</span>
</div>
{#if note}<p class="err">{note}</p>{/if}
<canvas bind:this={canvas} width={W} height={H} onpointermove={move}></canvas>
<!-- svelte-ignore a11y_media_has_caption -->
<video bind:this={video} playsinline muted hidden></video>

<style>
  .row { display: flex; gap: 8px; align-items: center; margin-bottom: 12px; }
  .dim { color: var(--dim); }
  .err { color: var(--hot); }
  canvas {
    display: block;
    width: 360px;
    height: 640px;
    border: 1px solid var(--line);
    border-radius: 8px;
    touch-action: none;
    cursor: crosshair;
  }
</style>
