<script>
  // Happy Birthday Baylee: a two-card Digi Story (codemonkey.games/baylee).
  // Mom and Baylee are Saturn (JP) palette sprites: RGB555, one 8bpp colour
  // bank, drawn from Daniel's photo. Built by `deno task baylee:build`. This component is the card
  // chrome (progress, words, taps); scene.js is the pixel canvas underneath.
  import { onDestroy, onMount } from "svelte";
  import { startStory, W, H } from "./scene.js";
  import { sfx, setMuted, unlock } from "./sfx.js";
  import atlas from "./sprites.json";

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let canvas = $state(null);
  let cardEl = $state(null);
  let index = $state(0);
  let blown = $state(false);
  let spelled = $state(false);
  let muted = $state(false);
  let ready = $state(false);
  let story = null;

  function onEvent(e) {
    if (e.type === "launch") sfx.whoosh();
    else if (e.type === "next") {
      sfx.boom();
      go(1);
    } else if (e.type === "spelled") {
      spelled = true;
      sfx.tune();
    }
  }

  function go(i) {
    index = i;
    spelled = false;
    if (i === 0) blown = false;
    story?.show(i);
  }

  function tapAt(clientX, clientY) {
    unlock();
    if (!story) return;
    const r = canvas.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * W;
    const y = ((clientY - r.top) / r.height) * H;
    const did = story.tap(x, y);
    if (did === "blow") {
      blown = true;
      sfx.blow();
    } else if (did === "pop") sfx.pop();
  }

  function onDown(e) {
    if (e.target.closest("button")) return;
    tapAt(e.clientX, e.clientY);
  }

  function onKey(e) {
    if (e.key === " " || e.key === "Enter") {
      if (e.target.closest?.("button")) return;
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      tapAt(r.left + r.width / 2, r.top + r.height * 0.35);
    }
  }

  function toggleMute() {
    muted = !muted;
    setMuted(muted);
  }

  function again() {
    unlock();
    go(0);
  }

  onMount(() => {
    const img = new Image();
    img.onload = () => {
      story = startStory(canvas, img, atlas, onEvent, reduced);
      ready = true;
      cardEl?.focus();
    };
    img.src = "sprites.png";
  });

  onDestroy(() => story?.stop());
</script>

<svelte:window onkeydown={onKey} />

<div class="stage">
  <div
    class="card"
    bind:this={cardEl}
    onpointerdown={onDown}
    role="application"
    aria-label="Happy Birthday Baylee story. Tap to play."
    tabindex="-1"
  >
    <canvas bind:this={canvas} class="canvas" width={W} height={H}></canvas>

    <div class="bars" aria-hidden="true">
      <span><i style:width={index > 0 ? "100%" : blown ? "100%" : "0%"} class={{ slow: blown && index === 0 }}></i></span>
      <span><i style:width={index === 1 && spelled ? "100%" : index === 1 ? "40%" : "0%"} class={{ slow: index === 1 }}></i></span>
    </div>

    <button class="mute" onclick={toggleMute} aria-label={muted ? "Turn sound on" : "Turn sound off"}>
      {muted ? "SOUND OFF" : "SOUND ON"}
    </button>

    {#if !ready}
      <p class="loading">LOADING…</p>
    {:else if index === 0}
      <div class="words">
        {#key index}
          <h1 class="bubble"><span>MAKE A WISH,</span><span class="name">BAYLEE!</span></h1>
        {/key}
        {#if !blown}
          <p class="hint">Tap to blow out the candle</p>
        {/if}
      </div>
    {:else}
      <div class="words">
        <h1 class="sr">Happy Birthday Baylee</h1>
        {#if spelled}
          <p class="hint soft">Every star came out for you. Tap the sky!</p>
          <button class="again" onclick={again}>PLAY AGAIN</button>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  :global(html),
  :global(body) {
    margin: 0;
    height: 100%;
    background: #000;
  }
  .stage {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: #000;
  }
  .card {
    position: relative;
    height: min(100dvh, calc(100vw * 16 / 9));
    aspect-ratio: 9 / 16;
    overflow: hidden;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    touch-action: manipulation;
    cursor: pointer;
    container-type: size;
    outline: none;
    font-family: "Archivo Black", "Arial Black", sans-serif;
  }
  .canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    image-rendering: pixelated;
    image-rendering: crisp-edges;
  }
  .bars {
    position: absolute;
    top: 1.4cqh;
    left: 3cqw;
    right: 3cqw;
    display: flex;
    gap: 1.2cqw;
    z-index: 3;
  }
  .bars span {
    flex: 1;
    height: 0.55cqh;
    min-height: 3px;
    border-radius: 2px;
    background: rgb(255 255 255 / 0.35);
    overflow: hidden;
  }
  .bars i {
    display: block;
    height: 100%;
    background: #fff;
  }
  .bars i.slow {
    transition: width 2.6s linear;
  }
  .mute {
    position: absolute;
    top: 3.2cqh;
    right: 3cqw;
    z-index: 4;
    min-height: 44px;
    padding: 0 3cqw;
    border: 0;
    background: transparent;
    color: rgb(255 255 255 / 0.8);
    font: 700 2.8cqw "Archivo Black", "Arial Black", sans-serif;
    letter-spacing: 0.04em;
    cursor: pointer;
  }
  .mute:focus-visible,
  .again:focus-visible {
    outline: 3px solid #ffe27a;
    outline-offset: 2px;
  }
  .words {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .loading {
    position: absolute;
    inset: 0;
    margin: 0;
    display: grid;
    place-items: center;
    color: #fff;
    font-size: 4cqw;
    letter-spacing: 0.12em;
  }
  .bubble {
    position: absolute;
    top: 9cqh;
    left: 50%;
    translate: -50% 0;
    margin: 0;
    padding: 2.2cqh 9cqw;
    background: #fff;
    border: 0.9cqw solid #111;
    border-radius: 50%;
    box-shadow: 0 0.6cqh 0 rgb(0 0 0 / 0.25);
    display: flex;
    flex-direction: column;
    align-items: center;
    color: #111;
    font: 900 7cqw/1.05 "Archivo Black", "Arial Black", sans-serif;
    white-space: nowrap;
    animation: pop-in 520ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .bubble .name {
    color: #e0245e;
    font-size: 9cqw;
  }
  .hint {
    position: absolute;
    left: 50%;
    bottom: 5cqh;
    translate: -50% 0;
    margin: 0;
    width: max-content;
    max-width: 86cqw;
    padding: 1.4cqh 5cqw;
    background: #fff;
    border: 0.7cqw solid #111;
    border-radius: 99px;
    color: #10213a;
    font: 800 3.8cqw/1.2 "Archivo Black", "Arial Black", sans-serif;
    text-align: center;
    animation: pulse 1.2s ease-in-out infinite;
  }
  .hint.soft {
    bottom: 10.5cqh;
    font-size: 3.4cqw;
    animation: pop-in 520ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .again {
    position: absolute;
    left: 50%;
    bottom: 2.6cqh;
    translate: -50% 0;
    min-height: 44px;
    padding: 1.2cqh 6cqw;
    border: 0.7cqw solid #111;
    border-radius: 99px;
    background: #ffe27a;
    color: #111;
    font: 900 3.8cqw "Archivo Black", "Arial Black", sans-serif;
    pointer-events: auto;
    cursor: pointer;
    animation: pop-in 520ms 400ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  @keyframes pop-in {
    from {
      scale: 0.4;
      opacity: 0;
    }
  }
  @keyframes pulse {
    50% {
      scale: 1.05;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .bubble,
    .hint,
    .again {
      animation: none;
    }
  }
</style>
