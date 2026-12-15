<script>
  // The alien story: a tap-through story of pixel frames. This component is
  // the chrome (progress, taps, pause, sound); scene.js is the Phaser canvas
  // that plays each frame of story.js.
  import { onDestroy, onMount } from "svelte";
  import { BGM, FRAMES, H, W } from "./story.js";
  import { startStory } from "./scene.js";
  import { setMuted, unlock } from "../digi-story/sfx.js";

  const start = Math.min(
    FRAMES.length - 1,
    Math.max(0, Number(new URLSearchParams(location.search).get("frame") ?? 1) - 1 | 0),
  );

  let host = $state(null);
  let index = $state(start);
  let typed = $state(false);
  let elapsed = $state(0);
  let paused = $state(false);
  let muted = $state(false);
  let version = $state("");
  let error = $state("");

  const frame = $derived(FRAMES[index]);
  const progress = $derived(!typed ? 0 : frame.ms ? Math.min(1, elapsed / frame.ms) : 1);

  let story = null;
  let music = null;
  let raf = 0;
  let last = 0;
  let downAt = 0;
  let holdTimer = 0;
  let held = false;

  function go(i) {
    if (i < 0 || i >= FRAMES.length) return;
    index = i;
    typed = false;
    elapsed = 0;
    story?.show(i);
    const url = new URL(location.href);
    if (i) url.searchParams.set("frame", String(i + 1));
    else url.searchParams.delete("frame");
    history.replaceState(null, "", url);
  }

  // A tap while the caption types finishes it; the next tap moves on.
  function next() {
    if (!typed && story?.skip()) return;
    go(index + 1);
  }
  const prev = () => go(index - 1);

  function setPaused(p) {
    paused = p;
    if (p) story?.pause();
    else story?.resume();
  }

  function tick(t) {
    const dt = last ? t - last : 0;
    last = t;
    if (!paused && typed && frame.ms) {
      elapsed += dt;
      if (elapsed >= frame.ms) go(index + 1);
    }
    raf = requestAnimationFrame(tick);
  }

  // Sound can only start on a tap or a key, so the first one starts the
  // background music too. It loops under every frame and follows the mute.
  function wake() {
    unlock();
    if (!BGM?.src) return;
    if (!music) {
      music = new Audio(BGM.src);
      music.loop = true;
      music.volume = BGM.volume ?? 0.5;
    }
    music.muted = muted;
    if (music.paused && !document.hidden) music.play().catch(() => {});
  }

  function visibility() {
    if (!music) return;
    if (document.hidden) music.pause();
    else music.play().catch(() => {});
  }

  function down(e) {
    if (e.target.closest("button")) return;
    wake();
    downAt = performance.now();
    held = false;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      held = true;
      setPaused(true);
    }, 260);
  }

  function up(e) {
    if (e.target.closest("button") || !downAt) return;
    clearTimeout(holdTimer);
    downAt = 0;
    if (held) {
      setPaused(false);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX - r.left < r.width / 3) prev();
    else next();
  }

  function cancel() {
    clearTimeout(holdTimer);
    downAt = 0;
    if (held) setPaused(false);
  }

  function key(e) {
    if (e.key === "ArrowRight" || e.key === " ") {
      wake();
      next();
      e.preventDefault();
    } else if (e.key === "ArrowLeft") prev();
  }

  function toggleMute() {
    muted = !muted;
    setMuted(muted);
    wake();
  }

  onMount(() => {
    story = startStory(host, {
      onReady: (v) => {
        version = v;
        story.show(index);
      },
      onEvent: (e) => {
        if (e.type === "typed") typed = true;
      },
      onError: (m) => (error = m),
    });
    globalThis.alienStory = {
      get frame() {
        return index + 1;
      },
      get typed() {
        return typed;
      },
      get phaser() {
        return version;
      },
      go: (n) => go(n - 1),
    };
    raf = requestAnimationFrame(tick);
    addEventListener("keydown", key);
    document.addEventListener("visibilitychange", visibility);
  });

  onDestroy(() => {
    cancelAnimationFrame(raf);
    removeEventListener("keydown", key);
    document.removeEventListener("visibilitychange", visibility);
    music?.pause();
    story?.destroy();
  });
</script>

<div class="stage">
  <div
    class="card"
    style="aspect-ratio: {W} / {H}; --w: {W}; --h: {H}"
    role="button"
    tabindex="0"
    aria-label="Frame {index + 1} of {FRAMES.length}. Tap the right side for the next frame, the left side to go back."
    onpointerdown={down}
    onpointerup={up}
    onpointercancel={cancel}
    onpointerleave={cancel}
    oncontextmenu={(e) => e.preventDefault()}
  >
    <div class="canvas" bind:this={host}></div>

    <div class="bars" aria-hidden="true">
      {#each FRAMES as _, i}
        <span><i style="width: {i < index ? 100 : i === index ? progress * 100 : 0}%"></i></span>
      {/each}
    </div>

    {#if !version && !error}
      <div class="loading">LOADING…</div>
    {/if}
    {#if error}
      <div class="loading">{error}</div>
    {/if}
    {#if paused}<div class="paused">PAUSED</div>{/if}

    <div class="foot">
      <span class="ver">{version ? `PHASER ${version}` : ""}</span>
      <button class="mute" onclick={toggleMute} aria-label={muted ? "Sound on" : "Sound off"}>{muted ? "🔇" : "🔊"}</button>
    </div>
  </div>
</div>

<style>
  .stage {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: #000;
  }
  .card {
    position: relative;
    height: min(100dvh, calc(100vw * var(--h) / var(--w)));
    overflow: hidden;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    touch-action: manipulation;
    cursor: pointer;
    container-type: size;
    font-family: var(--font-mono, monospace);
    outline: none;
  }
  .canvas,
  .canvas :global(canvas) {
    position: absolute;
    inset: 0;
    width: 100% !important;
    height: 100% !important;
    margin: 0 !important;
    image-rendering: pixelated;
  }
  .bars {
    position: absolute;
    top: 0.8cqh;
    left: 3cqw;
    right: 3cqw;
    display: flex;
    gap: 1.2cqw;
    z-index: 3;
  }
  .bars span {
    flex: 1;
    height: 0.5cqh;
    min-height: 3px;
    border-radius: 2px;
    background: rgb(255 255 255 / 0.3);
    overflow: hidden;
  }
  .bars i {
    display: block;
    height: 100%;
    background: #fff;
  }
  .loading {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: #fff;
    font: 700 4cqw var(--font-display, sans-serif);
    letter-spacing: 0.12em;
  }
  .paused {
    position: absolute;
    top: 50%;
    left: 50%;
    translate: -50% -50%;
    padding: 1cqh 4cqw;
    background: rgb(0 0 0 / 0.7);
    color: #fff;
    font: 700 4cqw var(--font-display, sans-serif);
    letter-spacing: 0.16em;
    z-index: 4;
  }
  .foot {
    position: absolute;
    left: 3cqw;
    right: 3cqw;
    bottom: 1.4cqh;
    display: flex;
    align-items: center;
    justify-content: space-between;
    z-index: 3;
  }
  .ver {
    color: rgb(255 255 255 / 0.35);
    font-size: 2.4cqw;
    letter-spacing: 0.1em;
  }
  .mute {
    border: 0;
    background: rgb(0 0 0 / 0.4);
    border-radius: 99px;
    padding: 0.6cqh 2cqw;
    font-size: 4cqw;
    cursor: pointer;
  }
</style>
