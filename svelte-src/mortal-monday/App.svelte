<script>
  // MORTAL MONDAY's attract mode, a Digi Story: this component is the chrome
  // and the lettering (titles, names, the move list, the score table, pops),
  // scene.js the Phaser canvas behind it, story.js the cards. After the last
  // card it starts again, like a cabinet's attract loop.
  //
  // ?attract=1 is the cabinet's screen on Genius Avenue: no taps, no sound,
  // no buttons, just the loop. Without it the page is the full-size cabinet:
  // tap the right side for the next card, the left side to go back, hold to
  // pause, and the first tap turns the sound on. ?card=<n> opens on a card.
  import { onDestroy, onMount } from "svelte";
  import { FIGHTERS, H, MOVES, SCORES, STORY, TAGLINE, TITLE, W } from "./story.js";
  import { startStory } from "./scene.js";
  import { setMuted, unlock } from "../digi-story/sfx.js";

  const params = new URLSearchParams(location.search);
  const attract = params.get("attract") === "1";
  const start = Math.min(STORY.length - 1, Math.max(0, (Number(params.get("card") ?? 1) | 0) - 1));

  let host = $state(null);
  let index = $state(start);
  let elapsed = $state(0);
  let paused = $state(false);
  let muted = $state(attract);
  let version = $state("");
  let error = $state("");
  let pops = $state([]);
  let fighter = $state("");
  let chosen = $state(false);
  let vs = $state(false);
  let titled = $state(false);

  const card = $derived(STORY[index]);

  let story = null;
  let raf = 0;
  let last = 0;
  let popId = 0;
  let downAt = 0;
  let holdTimer = 0;
  let held = false;

  function go(i) {
    index = (i + STORY.length) % STORY.length;
    elapsed = 0;
    pops = [];
    fighter = "";
    chosen = false;
    vs = false;
    titled = false;
    story?.show(index);
    if (attract) return;
    const url = new URL(location.href);
    if (index) url.searchParams.set("card", String(index + 1));
    else url.searchParams.delete("card");
    history.replaceState(null, "", url);
  }

  function onEvent(e) {
    if (e.type === "pop") {
      const id = ++popId;
      const p = { id, ...e, show: !e.delay };
      pops = [...pops, p];
      if (e.delay) setTimeout(() => (pops = pops.map((x) => (x.id === id ? { ...x, show: true } : x))), e.delay);
      setTimeout(() => (pops = pops.filter((x) => x.id !== id)), (e.delay ?? 0) + (e.ms ?? 900));
    } else if (e.type === "fighter") fighter = e.id;
    else if (e.type === "chosen") chosen = true;
    else if (e.type === "vs") vs = true;
    else if (e.type === "title") titled = true;
  }

  function tick(t) {
    const dt = last ? Math.min(t - last, 100) : 0;
    last = t;
    if (!paused && version) {
      elapsed += dt;
      if (elapsed >= card.ms) go(index + 1);
    }
    raf = requestAnimationFrame(tick);
  }

  function setPaused(p) {
    paused = p;
    if (p) story?.pause();
    else story?.resume();
  }

  function wake() {
    if (attract) return;
    unlock();
  }

  function down(e) {
    if (attract || e.target.closest("button")) return;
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
    if (attract || e.target.closest("button") || !downAt) return;
    clearTimeout(holdTimer);
    downAt = 0;
    if (held) {
      setPaused(false);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX - r.left < r.width / 3) go(index - 1);
    else go(index + 1);
  }

  function cancel() {
    clearTimeout(holdTimer);
    downAt = 0;
    if (held) setPaused(false);
  }

  function key(e) {
    if (attract) return;
    if (e.key === "ArrowRight" || e.key === " " || e.key === "Enter") {
      wake();
      go(index + 1);
      e.preventDefault();
    } else if (e.key === "ArrowLeft") go(index - 1);
  }

  function toggleMute() {
    muted = !muted;
    setMuted(muted);
    wake();
  }

  onMount(() => {
    setMuted(muted);
    story = startStory(host, {
      onReady: (v) => {
        version = v;
        story.show(index);
      },
      onEvent,
      onError: (m) => (error = m),
    });
    globalThis.mortalMonday = {
      get card() {
        return index + 1;
      },
      get scene() {
        return STORY[index].scene;
      },
      get phaser() {
        return version;
      },
      go: (n) => go(n - 1),
    };
    raf = requestAnimationFrame(tick);
    addEventListener("keydown", key);
  });

  onDestroy(() => {
    cancelAnimationFrame(raf);
    removeEventListener("keydown", key);
    story?.destroy();
  });
</script>

<div class="stage" class:attract>
  <div
    class="card"
    style="aspect-ratio: {W} / {H}"
    role="button"
    tabindex={attract ? -1 : 0}
    aria-label={attract
      ? "MORTAL MONDAY attract mode"
      : `MORTAL MONDAY attract mode, card ${index + 1} of ${STORY.length}. Tap the right side for the next card, the left side to go back.`}
    onpointerdown={down}
    onpointerup={up}
    onpointercancel={cancel}
    onpointerleave={cancel}
    oncontextmenu={(e) => e.preventDefault()}
  >
    <div class="canvas" bind:this={host}></div>
    <div class="scan" aria-hidden="true"></div>

    {#if card.scene === "title"}
      <div class="title" class:on={titled}>
        <span class="logo">{TITLE[0]}</span>
        <span class="logo two">{TITLE[1]}</span>
        <span class="tag">{TAGLINE}</span>
      </div>
      <div class="copy">© 2026 CODEMONKEY.GAMES</div>
    {:else if card.head}
      <div class="head">{card.head}</div>
    {/if}

    {#if card.scene === "select" && fighter}
      <div class="plate" class:chosen>
        {#if fighter === "locked"}
          <b>???</b><small>LOCKED UNTIL MONDAY</small>
        {:else}
          <b>{FIGHTERS[fighter].name}</b><small>{FIGHTERS[fighter].ja}</small>
        {/if}
      </div>
    {/if}

    {#if card.scene === "versus"}
      <div class="vs-name left">{FIGHTERS.hazey.name}</div>
      <div class="vs-name right">{FIGHTERS.dan.name}</div>
      {#if vs}<div class="vs">VS</div>{/if}
    {/if}

    {#if card.scene === "fight"}
      <div class="bar-name left">HAZEY</div>
      <div class="bar-name right">DIGI DANIEL</div>
    {/if}

    {#if card.scene === "moves"}
      <ul class="moves">
        <li class="who">{FIGHTERS.hazey.name}</li>
        {#each MOVES as m}
          <li><b>{m.name}</b><span>{m.input}</span></li>
        {/each}
      </ul>
    {/if}

    {#if card.scene === "scores"}
      <ol class="scores">
        {#each SCORES as [who, score], i}
          <li style:--i={i}><i>{i + 1}</i><b>{who}</b><span>{score}</span></li>
        {/each}
      </ol>
    {/if}

    {#each pops as p (p.id)}
      {#if p.show}
        <div class="pop {p.size ?? ''} {p.tone ?? ''}" style:left="{p.x * 100}%" style:top="{p.y * 100}%">
          {p.text}
        </div>
      {/if}
    {/each}

    <div class="coin" aria-hidden="true">
      <span class="blink">{card.scene === "title" ? "PRESS START" : "INSERT COIN"}</span>
      <span>CREDIT 00</span>
    </div>

    {#if !version && !error}<div class="loading">LOADING…</div>{/if}
    {#if error}<div class="loading">{error}</div>{/if}
    {#if paused}<div class="paused">PAUSED</div>{/if}

    {#if !attract}
      <button class="mute" onclick={toggleMute} aria-label={muted ? "Sound on" : "Sound off"}>
        {muted ? "🔇" : "🔊"}
      </button>
    {/if}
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
    width: min(100vw, calc(100dvh * 4 / 3));
    overflow: hidden;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    touch-action: manipulation;
    cursor: pointer;
    container-type: size;
    font-family: var(--font-display, sans-serif);
    color: #fff;
    outline: none;
  }

  .attract .card {
    cursor: default;
    pointer-events: none;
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

  .scan {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: repeating-linear-gradient(0deg, #0000 0 2px, #0000002e 2px 3px);
    z-index: 2;
  }

  /* --- lettering ---------------------------------------------------- */

  .title {
    position: absolute;
    left: 0;
    right: 0;
    top: 6cqh;
    display: flex;
    flex-direction: column;
    align-items: center;
    z-index: 3;
    opacity: 0;
    transform: scale(2.4);
  }

  .title.on {
    animation: slam 420ms cubic-bezier(0.3, 1.4, 0.5, 1) forwards;
  }

  .logo {
    font-size: 15cqh;
    font-weight: 900;
    line-height: 0.92;
    letter-spacing: 0.04em;
    background: linear-gradient(#fff1b8 0%, #ffcf3a 30%, #e8442a 62%, #7a0a12 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    -webkit-text-stroke: 0.4cqh #1a0306;
    filter: drop-shadow(0 0.8cqh 0 #000) drop-shadow(0 0 2cqh #ff3a2a88);
  }

  .logo.two {
    font-size: 17cqh;
    margin-top: -0.5cqh;
  }

  .tag {
    margin-top: 1.4cqh;
    padding: 0.4cqh 2cqw;
    font-size: 4.4cqh;
    font-weight: 900;
    letter-spacing: 0.08em;
    color: #ffe14d;
    background: #0009;
    border: 0.4cqh solid #ffe14d;
    transform: rotate(-3deg);
    text-shadow: 0 0.4cqh 0 #000;
  }

  .copy {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 11cqh;
    text-align: center;
    font-size: 3.2cqh;
    letter-spacing: 0.1em;
    color: #ffffffb0;
    z-index: 3;
  }

  .head {
    position: absolute;
    left: 0;
    right: 0;
    top: 3cqh;
    text-align: center;
    font-size: 7cqh;
    font-weight: 900;
    letter-spacing: 0.06em;
    color: #ffe14d;
    text-shadow: 0 0.5cqh 0 #000, 0 0 2cqh #ff8a2a;
    z-index: 3;
  }

  .plate {
    position: absolute;
    left: 50%;
    top: 47cqh;
    translate: -50% 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0.6cqh 3cqw;
    background: #000c;
    border: 0.4cqh solid #6a3a44;
    z-index: 3;
    white-space: nowrap;
  }

  .plate b {
    font-size: 5.4cqh;
    letter-spacing: 0.06em;
  }

  .plate small {
    font-size: 3cqh;
    color: #ffffffa0;
  }

  .plate.chosen {
    border-color: #ff4fd8;
    animation: pulse 300ms steps(2) 3;
  }

  .plate.chosen b {
    color: #ff4fd8;
  }

  .vs-name,
  .bar-name {
    position: absolute;
    z-index: 3;
    font-weight: 900;
    letter-spacing: 0.05em;
    text-shadow: 0 0.4cqh 0 #000;
  }

  .vs-name {
    bottom: 13cqh;
    font-size: 5.6cqh;
  }

  .vs-name.left {
    left: 4cqw;
    color: #ff8fe6;
  }

  .vs-name.right {
    right: 4cqw;
    color: #8fd2ff;
  }

  .vs {
    position: absolute;
    left: 50%;
    top: 30cqh;
    translate: -50% 0;
    font-size: 26cqh;
    font-weight: 900;
    font-style: italic;
    color: #ffe14d;
    -webkit-text-stroke: 0.6cqh #3a0a00;
    text-shadow: 0 1cqh 0 #000;
    z-index: 3;
    animation: slam 300ms cubic-bezier(0.3, 1.6, 0.5, 1) both;
  }

  .bar-name {
    top: 10cqh;
    font-size: 3.6cqh;
  }

  .bar-name.left {
    left: 4.4cqw;
  }

  .bar-name.right {
    right: 4.4cqw;
  }

  .moves {
    position: absolute;
    right: 4cqw;
    top: 22cqh;
    width: 56cqw;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2.4cqh;
    z-index: 3;
  }

  .moves li {
    display: flex;
    flex-direction: column;
    padding: 1cqh 2cqw;
    background: #000a;
    border-left: 0.8cqw solid #ff4fd8;
  }

  .moves .who {
    border: 0;
    background: none;
    padding: 0;
    color: #ff8fe6;
    font-size: 4.6cqh;
    font-weight: 900;
  }

  .moves b {
    font-size: 4.6cqh;
    color: #ffe14d;
  }

  .moves span {
    font-size: 4cqh;
    letter-spacing: 0.08em;
  }

  .scores {
    position: absolute;
    left: 50%;
    top: 19cqh;
    translate: -50% 0;
    width: 64cqw;
    margin: 0;
    padding: 0;
    list-style: none;
    z-index: 3;
  }

  .scores li {
    display: grid;
    grid-template-columns: 8cqw 14cqw 1fr;
    font-size: 6cqh;
    line-height: 1.5;
    font-weight: 900;
    opacity: 0;
    animation: row 0.25s steps(2) forwards;
    animation-delay: calc(var(--i) * 0.35s);
  }

  .scores li:first-child {
    color: #ffe14d;
  }

  .scores i {
    font-style: normal;
    color: #ff4fd8;
  }

  .scores span {
    text-align: right;
  }

  .pop {
    position: absolute;
    translate: -50% -50%;
    z-index: 4;
    font-size: 5.2cqh;
    font-weight: 900;
    letter-spacing: 0.06em;
    white-space: nowrap;
    text-shadow: 0 0.4cqh 0 #000, 0 0 1.5cqh #000;
    animation: slam 260ms cubic-bezier(0.3, 1.5, 0.5, 1) both;
  }

  .pop.big {
    font-size: 10cqh;
  }

  .pop.huge {
    font-size: 15cqh;
    -webkit-text-stroke: 0.4cqh #1a0306;
  }

  .pop.red {
    color: #ff3a2a;
  }

  .pop.pink {
    color: #ff8fe6;
  }

  .pop.gold {
    color: #ffe14d;
  }

  .pop.blue {
    color: #8fd2ff;
  }

  .coin {
    position: absolute;
    left: 3cqw;
    right: 3cqw;
    bottom: 2.4cqh;
    display: flex;
    justify-content: space-between;
    font-size: 4cqh;
    letter-spacing: 0.1em;
    color: #fff;
    text-shadow: 0 0.3cqh 0 #000;
    z-index: 3;
  }

  .blink {
    color: #ffe14d;
    animation: blink 1s steps(2) infinite;
  }

  .loading,
  .paused {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: 6cqh;
    letter-spacing: 0.14em;
    z-index: 5;
  }

  .mute {
    position: absolute;
    right: 2cqw;
    top: 2cqh;
    z-index: 6;
    border: 0;
    background: #0008;
    border-radius: 99px;
    padding: 0.6cqh 1.6cqw;
    font-size: 5cqh;
    cursor: pointer;
  }

  @keyframes slam {
    from {
      opacity: 0;
      transform: scale(2.4);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @keyframes pulse {
    50% {
      filter: brightness(2);
    }
  }

  @keyframes row {
    to {
      opacity: 1;
    }
  }

  @keyframes blink {
    50% {
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .title.on,
    .vs,
    .pop {
      animation: none;
      opacity: 1;
      transform: none;
    }

    .blink {
      animation: none;
    }
  }
</style>
