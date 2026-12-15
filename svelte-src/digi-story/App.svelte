<script>
  // Digi Daniel's 32-bit recap: a tap-through story of animated cards.
  // This component is the card chrome (progress, words, taps); scene.js is the
  // Phaser canvas underneath it, starring the Digi Daniel fighter.
  import { onDestroy, onMount } from "svelte";
  import { STORY } from "./story.js";
  import { startStory } from "./scene.js";
  import { sfx, setMuted, unlock } from "./sfx.js";

  const start = Math.min(
    STORY.length - 1,
    Math.max(0, Number(new URLSearchParams(location.search).get("card") ?? 0) | 0),
  );

  let host = $state(null);
  let index = $state(start);
  let elapsed = $state(0);
  let paused = $state(false);
  let muted = $state(false);
  let version = $state("");
  let error = $state("");
  let pops = $state([]);
  let row = $state(-1);
  let pct = $state(0);
  let scoreShown = $state(false);
  let count = $state(0);
  let rankShown = $state(false);
  let stamped = $state(false);
  let toast = $state("");

  const card = $derived(STORY[index]);
  const progress = $derived(card.ms ? Math.min(1, elapsed / card.ms) : 1);

  let story = null;
  let raf = 0;
  let last = 0;
  let popId = 0;
  let downAt = 0;
  let holdTimer = 0;
  let held = false;

  function onEvent(e) {
    if (e.type === "pop") {
      const id = ++popId;
      pops = [...pops, { id, ...e }];
      setTimeout(() => (pops = pops.filter((p) => p.id !== id)), 1100);
    } else if (e.type === "row") row = e.row;
    else if (e.type === "pct") pct = e.value;
    else if (e.type === "score") scoreShown = true;
    else if (e.type === "count") count = e.value;
    else if (e.type === "rank") rankShown = true;
    else if (e.type === "stamp") stamped = true;
  }

  function go(i) {
    if (i < 0 || i >= STORY.length) return;
    index = i;
    elapsed = 0;
    pops = [];
    row = -1;
    pct = 0;
    scoreShown = false;
    count = 0;
    rankShown = false;
    stamped = false;
    story?.show(i);
    const url = new URL(location.href);
    if (i) url.searchParams.set("card", String(i));
    else url.searchParams.delete("card");
    history.replaceState(null, "", url);
  }

  const next = () => go(index + 1);
  const prev = () => go(index - 1);

  function setPaused(p) {
    paused = p;
    if (p) story?.pause();
    else story?.resume();
  }

  function frame(t) {
    const dt = last ? t - last : 0;
    last = t;
    if (!paused && version && card.ms) {
      elapsed += dt;
      if (elapsed >= card.ms) next();
    }
    raf = requestAnimationFrame(frame);
  }

  function down(e) {
    if (e.target.closest("button")) return;
    unlock();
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
      unlock();
      next();
      e.preventDefault();
    } else if (e.key === "ArrowLeft") prev();
  }

  function toggleMute() {
    unlock();
    muted = !muted;
    setMuted(muted);
  }

  async function share() {
    const data = { title: "Digi Daniel's 32-bit recap", text: "A gaming history lesson. With fists.", url: location.origin + location.pathname };
    try {
      if (navigator.share) await navigator.share(data);
      else {
        await navigator.clipboard.writeText(data.url);
        flash("Link copied");
      }
    } catch {
      /* the share sheet was closed */
    }
  }

  function flash(t) {
    toast = t;
    setTimeout(() => (toast = ""), 1600);
  }

  onMount(() => {
    story = startStory(host, {
      onReady: (v) => {
        version = v;
        story.show(index);
      },
      onEvent,
      onError: (m) => (error = m),
    });
    globalThis.digiStory = {
      get card() {
        return index;
      },
      get phaser() {
        return version;
      },
      go,
    };
    raf = requestAnimationFrame(frame);
    addEventListener("keydown", key);
  });

  onDestroy(() => {
    cancelAnimationFrame(raf);
    removeEventListener("keydown", key);
    story?.destroy();
  });
</script>

<div class="stage">
  <div
    class="card bg-{card.bg}"
    role="button"
    tabindex="0"
    aria-label="Story card {index + 1} of {STORY.length}. Tap the right side for the next card, the left side to go back."
    onpointerdown={down}
    onpointerup={up}
    onpointercancel={cancel}
    onpointerleave={cancel}
    oncontextmenu={(e) => e.preventDefault()}
  >
    <div class="canvas" bind:this={host}></div>

    <div class="bars" aria-hidden="true">
      {#each STORY as _, i}
        <span><i style="width: {i < index ? 100 : i === index ? progress * 100 : 0}%"></i></span>
      {/each}
    </div>

    {#if !version && !error}
      <div class="loading">LOADING DIGI DANIEL…</div>
    {/if}
    {#if error}
      <div class="loading">{error}</div>
    {/if}

    {#key index}
      <div class="words">
        {#if card.bubble}
          <div class="bubble" class:left={card.scene === "eras"}>
            {#each card.bubble as line}<span>{line}</span>{/each}
          </div>
        {/if}
        {#if card.tag}<span class="tag">{card.tag}</span>{/if}
        {#if card.sub}<p class="sub">{card.sub}</p>{/if}
        {#if card.burst}<div class="burst"><span>{card.burst}</span></div>{/if}

        {#if card.title}
          <div class="chapter">
            <span class="kicker">{card.kicker}</span>
            <h1>{card.title}</h1>
          </div>
        {/if}
        {#if card.caption}<p class="caption">{card.caption}</p>{/if}

        {#if card.list}
          <ol class="list">
            {#each card.list as [move, count], i}
              <li class:on={row === i} style="--d: {300 + i * 140}ms">
                <b>{i + 1}</b><span class="dots"></span><span class="move">{move}</span><span class="count">{count}</span>
              </li>
            {/each}
          </ol>
        {/if}

        {#if card.eras}
          <div class="calendar">
            <div class="year"><span>{card.year}</span></div>
            {#each card.eras as [month, label, tone], i}
              <div class="era {tone}" style="--d: {400 + i * 260}ms">
                <b>{month}</b><span>{label}</span>
              </div>
            {/each}
          </div>
        {/if}

        {#if card.era}
          {@const [month, label, tone] = card.era}
          <div class="era-head {tone}">
            <b>{month}</b><span>{label}</span>
          </div>
          {#if card.line}<p class="line">{card.line}</p>{/if}
          {#if card.videos}
          <ul class="videos {tone}">
            {#each card.videos as title, i}
              <li class:on={row === i} style="--d: {500 + i * 300}ms">
                <span class="crt" aria-hidden="true"><i>▶</i></span>
                <span class="vt">{title}</span>
              </li>
            {/each}
          </ul>
          {/if}
          {#if card.dossier}
            <div class="dossier">
              <span class="eyes">TOP SECRET · EYES ONLY</span>
              {#each card.dossier as [k, v], i}
                <div class="drow" style="--d: {500 + i * 220}ms">
                  <span>{k}</span>
                  {#if v === "REDACTED"}<i class="bar" aria-label="redacted"></i>{:else}<b>{v}</b>{/if}
                </div>
              {/each}
              {#if stamped}<span class="stamp">DISCLOSED</span>{/if}
            </div>
          {/if}
        {/if}

        {#if card.fan}
          {#if card.kicker}<span class="bonus">{card.kicker}</span>{/if}
          <div class="receipt">
            <div class="arrows" aria-hidden="true"></div>
            <h2>{card.fan.headline}</h2>
            <div class="seal" class:on={rankShown}><span>{rankShown ? card.fan.rank : "?"}</span></div>
            <h3>{card.fan.channel}</h3>
            <div class="barcode" aria-hidden="true"></div>
            <div class="rank">
              <span class="ticks" aria-hidden="true"></span>
              <span>GLOBAL RANK<br /><b class:on={rankShown}>{rankShown ? card.fan.rank : "#---"}</b></span>
              <span class="ticks" aria-hidden="true"></span>
            </div>
            <div class="watched"><span>VIDEOS WATCHED</span><b>{count}</b></div>
            <div class="arrows" aria-hidden="true"></div>
          </div>
        {/if}

        {#if card.scene === "loading"}
          <div class="pct">{pct}%</div>
          {#if scoreShown}<div class="score">{card.score}</div>{/if}
        {/if}

        {#if card.end}
          <div class="end">
            <button class="btn" onclick={() => go(0)}>WATCH AGAIN</button>
            <button class="btn solid" onclick={share}>SHARE</button>
          </div>
        {/if}
      </div>
    {/key}

    {#each pops as p (p.id)}
      <span class="pop" style="left: {p.x * 100}%; top: {p.y * 100}%; color: {p.color}">{p.text}</span>
    {/each}

    {#if paused}<div class="paused">PAUSED</div>{/if}
    {#if toast}<div class="toast">{toast}</div>{/if}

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
    height: min(100dvh, calc(100vw * 16 / 9));
    aspect-ratio: 9 / 16;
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
  .words {
    position: absolute;
    inset: 0;
    pointer-events: none;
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

  /* Speech-bubble titles, like a sticker on the card. */
  .bubble {
    position: absolute;
    top: 4.5cqh;
    left: 50%;
    translate: -50% 0;
    padding: 2.2cqh 9cqw;
    background: #fff;
    border: 0.9cqw solid #111;
    border-radius: 50%;
    box-shadow: 0 0.6cqh 0 rgb(0 0 0 / 0.25);
    display: flex;
    flex-direction: column;
    align-items: center;
    color: #111;
    font: 900 7.4cqw/1.05 var(--font-display, "Arial Black", sans-serif);
    letter-spacing: 0.02em;
    white-space: nowrap;
    animation: pop-in 520ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .bubble.left {
    left: 6cqw;
    translate: 0 0;
  }
  .sub {
    position: absolute;
    top: 22.5cqh;
    left: 8cqw;
    right: 8cqw;
    margin: 0;
    text-align: center;
    color: #10213a;
    font-size: 4.4cqw;
    font-weight: 700;
    animation: rise 600ms 250ms both;
  }
  .burst {
    position: absolute;
    top: 29cqh;
    right: 3cqw;
    width: 40cqw;
    aspect-ratio: 1.6;
    display: grid;
    place-items: center;
    background: #fff;
    clip-path: polygon(50% 0, 60% 22%, 84% 6%, 76% 32%, 100% 38%, 78% 54%, 96% 78%, 68% 70%, 60% 100%, 48% 76%, 30% 96%, 30% 70%, 2% 76%, 20% 52%, 0 30%, 26% 30%, 18% 4%, 40% 22%);
    filter: drop-shadow(0 0 0 #111);
    rotate: 12deg;
    animation: pop-in 500ms 600ms both, wobble 1.2s ease-in-out infinite alternate;
  }
  .burst span {
    font: 900 3.2cqw/1.05 var(--font-display, sans-serif);
    color: #111;
    text-align: center;
    width: 64%;
  }

  /* Chapter cards */
  .chapter {
    position: absolute;
    top: 6cqh;
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.2cqh;
  }
  .kicker {
    padding: 0.6cqh 3cqw;
    border-radius: 99px;
    background: #111;
    color: #fff;
    font: 700 3.2cqw var(--font-display, sans-serif);
    letter-spacing: 0.16em;
    animation: rise 400ms both;
  }
  .chapter h1 {
    margin: 0;
    color: #fff;
    font: 900 8cqw/1.05 var(--font-display, "Arial Black", sans-serif);
    text-align: center;
    padding: 0 4cqw;
    text-shadow: 0.5cqw 0.5cqw 0 #111, -0.3cqw -0.3cqw 0 #111, 0.3cqw -0.3cqw 0 #111, -0.3cqw 0.3cqw 0 #111;
    animation: slam 600ms 150ms cubic-bezier(0.2, 1.5, 0.4, 1) both;
  }
  .caption {
    position: absolute;
    left: 5cqw;
    right: 5cqw;
    bottom: 7cqh;
    margin: 0;
    padding: 2cqh 4cqw;
    background: #fff;
    border: 0.7cqw solid #111;
    border-radius: 3cqw;
    color: #111;
    font-size: 4.3cqw;
    line-height: 1.3;
    animation: rise 500ms 900ms both;
  }

  /* Top moves */
  .list {
    position: absolute;
    left: 6cqw;
    right: 8cqw;
    top: 54cqh;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2.2cqh;
  }
  .list li {
    display: flex;
    align-items: center;
    gap: 2cqw;
    color: #10213a;
    font: 800 4.4cqw var(--font-display, sans-serif);
    transition: transform 150ms, color 150ms;
    transform-origin: left center;
    animation: rise 400ms var(--d) both;
  }
  .list li.on {
    color: #e0245e;
    transform: translateX(1.5cqw);
  }
  .list b {
    display: grid;
    place-items: center;
    width: 6cqw;
    height: 6cqw;
    border: 0.5cqw solid currentColor;
    border-radius: 50%;
    font-size: 3.4cqw;
  }
  .list .dots {
    flex: 1;
    border-bottom: 0.7cqw dotted currentColor;
    opacity: 0.6;
    order: 2;
  }
  .list .move {
    order: 1;
  }
  .list .count {
    order: 3;
    font-family: var(--font-mono, monospace);
  }

  /* Eras calendar */
  .calendar {
    position: absolute;
    top: 29cqh;
    left: 7cqw;
    right: 7cqw;
    bottom: 5cqh;
    display: flex;
    flex-direction: column;
    filter: drop-shadow(0 1cqh 1.4cqh rgb(0 0 0 / 0.25));
  }
  .year {
    flex: 0 0 23%;
    display: grid;
    place-items: center;
    background: linear-gradient(#ff3d4f, #ff7a86);
    border-top: 1.2cqh dotted #888;
  }
  .year span {
    font: 900 20cqw/1 var(--font-display, "Arial Black", sans-serif);
    color: #eef6ff;
    text-shadow: 0.6cqw 0.6cqw 0 rgb(0 0 0 / 0.2);
    animation: slam 600ms 150ms both;
  }
  .era {
    flex: 1;
    display: flex;
    gap: 6cqw;
    padding: 1.8cqh 4cqw;
    color: #111;
    font: 800 4.2cqw/1.15 var(--font-display, sans-serif);
    clip-path: polygon(0 0, 100% 0, 100% 62%, 84% 100%, 0 100%);
    animation: flip 520ms var(--d) cubic-bezier(0.2, 1.3, 0.4, 1) both;
    transform-origin: top center;
  }
  .era b {
    flex: 0 0 13cqw;
  }
  .era.teal {
    background: linear-gradient(#bff3e6, #f2fffb);
  }
  .era.teal b {
    color: #0b8a73;
  }
  .era.violet {
    background: linear-gradient(#e2d2ff, #faf6ff);
  }
  .era.violet b {
    color: #7a2ee6;
  }
  .era.gold {
    background: linear-gradient(#ffe9a8, #fffaea);
  }
  .era.gold b {
    color: #c78a00;
  }
  .era.red {
    background: linear-gradient(#ffb3b8, #fff0f1);
  }
  .era.red b {
    color: #d1162a;
  }


  /* YouTube recap tag on the eras card */
  .tag {
    position: absolute;
    top: 7.5cqh;
    right: 5cqw;
    padding: 0.7cqh 2.6cqw;
    background: #ff2a2a;
    color: #fff;
    border: 0.6cqw solid #111;
    font: 900 3cqw var(--font-display, sans-serif);
    letter-spacing: 0.1em;
    rotate: 6deg;
    animation: pop-in 480ms 450ms both;
  }

  /* One era and its videos */
  .era-head {
    position: absolute;
    top: 4.5cqh;
    left: 4cqw;
    right: 4cqw;
    display: flex;
    gap: 4cqw;
    align-items: flex-start;
    padding: 1.6cqh 4cqw 2.2cqh;
    border: 0.7cqw solid #111;
    color: #111;
    font: 900 5cqw/1.1 var(--font-display, "Arial Black", sans-serif);
    clip-path: polygon(0 0, 100% 0, 100% 64%, 90% 100%, 0 100%);
    animation: flip 520ms 100ms cubic-bezier(0.2, 1.3, 0.4, 1) both;
    transform-origin: top center;
  }
  .era-head b {
    flex: 0 0 auto;
  }
  .era-head.teal {
    background: linear-gradient(#9ff0dc, #e6fff8);
  }
  .era-head.teal b {
    color: #0b8a73;
  }
  .era-head.violet {
    background: linear-gradient(#d2baff, #f6f0ff);
  }
  .era-head.violet b {
    color: #7a2ee6;
  }
  .era-head.red {
    background: linear-gradient(#ff9aa4, #ffecee);
  }
  .era-head.red b {
    color: #d1162a;
  }
  .videos {
    position: absolute;
    top: 24cqh;
    left: 32cqw;
    right: 5cqw;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2cqh;
  }
  .videos li {
    display: flex;
    flex-direction: column;
    gap: 0.9cqh;
    color: #111;
    font: 700 4.3cqw/1.15 var(--font-display, sans-serif);
    transition: transform 160ms;
    transform-origin: left center;
    animation: rise 450ms var(--d) both;
  }
  .videos li.on {
    transform: scale(1.04);
  }
  .crt {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 16 / 9;
    border: 0.8cqw solid #111;
    border-radius: 2cqw;
    background:
      repeating-linear-gradient(0deg, rgb(0 0 0 / 0.28) 0 2px, transparent 2px 4px),
      radial-gradient(circle at 50% 45%, #3a4b7a, #0c1020 75%);
    box-shadow: 0 0.6cqh 0 rgb(0 0 0 / 0.3);
    overflow: hidden;
  }
  .crt i {
    font-style: normal;
    color: rgb(255 255 255 / 0.7);
    font-size: 9cqw;
    transition: color 160ms, scale 160ms;
  }
  .videos li.on .crt {
    background:
      repeating-linear-gradient(0deg, rgb(0 0 0 / 0.22) 0 2px, transparent 2px 4px),
      radial-gradient(circle at 50% 45%, #ff4f6a, #3a0a18 80%);
  }
  .videos li.on .crt i {
    color: #fff;
    scale: 1.2;
  }
  .videos.teal li.on .crt {
    background:
      repeating-linear-gradient(0deg, rgb(0 0 0 / 0.22) 0 2px, transparent 2px 4px),
      radial-gradient(circle at 50% 45%, #4fffd2, #063a30 80%);
  }
  .videos.violet li.on .crt {
    background:
      repeating-linear-gradient(0deg, rgb(0 0 0 / 0.22) 0 2px, transparent 2px 4px),
      radial-gradient(circle at 50% 45%, #b07cff, #1c0a3a 80%);
  }


  .era-head.gold {
    background: linear-gradient(#ffe08a, #fff8e2);
  }
  .era-head.gold b {
    color: #c78a00;
  }
  .line {
    position: absolute;
    top: 16cqh;
    left: 6cqw;
    right: 6cqw;
    margin: 0;
    color: #111;
    font: 700 3.6cqw/1.3 var(--font-display, sans-serif);
    animation: rise 450ms 350ms both;
  }
  .bg-night .line {
    color: #fff3a0;
  }
  .dossier {
    position: absolute;
    top: 25cqh;
    left: 8cqw;
    right: 8cqw;
    padding: 2cqh 5cqw 2.4cqh;
    background: #e9d3a1;
    border: 0.6cqw solid #6b4a2b;
    box-shadow: 0 1cqh 0 rgb(0 0 0 / 0.35);
    color: #2a1a0c;
    display: flex;
    flex-direction: column;
    gap: 1.3cqh;
    font: 700 3.7cqw var(--font-mono, monospace);
    rotate: -2deg;
    animation: rise 500ms 250ms both;
  }
  .eyes {
    align-self: center;
    padding: 0.4cqh 2cqw;
    border: 0.5cqw solid #b3121f;
    color: #b3121f;
    font: 900 3.2cqw var(--font-display, sans-serif);
    letter-spacing: 0.12em;
  }
  .drow {
    display: flex;
    justify-content: space-between;
    gap: 3cqw;
    animation: rise 350ms var(--d) both;
  }
  .drow .bar {
    flex: 0 0 34cqw;
    height: 2.4cqh;
    background: #111;
  }
  .stamp {
    position: absolute;
    right: 3cqw;
    bottom: 1.5cqh;
    padding: 0.6cqh 2.4cqw;
    border: 0.8cqw solid #b3121f;
    color: #b3121f;
    font: 900 6cqw var(--font-display, "Arial Black", sans-serif);
    rotate: -14deg;
    opacity: 0.85;
    animation: slam 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .bonus {
    position: absolute;
    top: 3.4cqh;
    left: 50%;
    translate: -50% 0;
    z-index: 1;
    padding: 0.6cqh 3cqw;
    border-radius: 99px;
    background: #111;
    color: #ffc83d;
    font: 900 3.4cqw var(--font-display, sans-serif);
    letter-spacing: 0.16em;
    animation: slam 500ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }

  /* Top fan receipt */
  .receipt {
    position: absolute;
    top: 7.5cqh;
    left: 9cqw;
    right: 9cqw;
    padding: 1.6cqh 6cqw;
    background: #fff;
    box-shadow: 0 1cqh 1.6cqh rgb(0 0 0 / 0.25);
    color: #111;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.4cqh;
    font-family: var(--font-display, sans-serif);
    animation: rise 520ms both;
  }
  .receipt .arrows {
    align-self: stretch;
    height: 1.6cqh;
    background: repeating-linear-gradient(90deg, #111 0 2.2cqw, transparent 2.2cqw 3.2cqw);
    clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%);
    mask: repeating-linear-gradient(90deg, #000 0 3.2cqw);
  }
  .receipt h2 {
    margin: 0.6cqh 0 0;
    font: 900 5.6cqw/1.05 var(--font-display, "Arial Black", sans-serif);
    text-align: center;
  }
  .seal {
    display: grid;
    place-items: center;
    width: 30cqw;
    aspect-ratio: 1;
    border-radius: 50%;
    background: #111;
    background-image: radial-gradient(rgb(255 80 100 / 0.35) 1px, transparent 1.5px);
    background-size: 2.4cqw 2.4cqw;
  }
  .seal span {
    color: #ffc83d;
    font: 900 9cqw/1 var(--font-display, "Arial Black", sans-serif);
  }
  .seal.on span {
    animation: slam 500ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .receipt h3 {
    margin: 0;
    font: 900 5cqw var(--font-display, "Arial Black", sans-serif);
    letter-spacing: 0.06em;
  }
  .barcode {
    align-self: stretch;
    height: 3cqh;
    background: repeating-linear-gradient(90deg, #111 0 1px, transparent 1px 3px, #111 3px 5px, transparent 5px 6px);
  }
  .rank {
    align-self: stretch;
    display: flex;
    justify-content: space-between;
    align-items: center;
    text-align: center;
    font: 600 4cqw/1.35 var(--font-display, sans-serif);
  }
  .rank b {
    font-weight: 900;
  }
  .rank b.on {
    display: inline-block;
    animation: slam 500ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .ticks {
    width: 6cqw;
    height: 6cqh;
    background: repeating-linear-gradient(0deg, #111 0 1px, transparent 1px 4px);
  }
  .watched {
    align-self: stretch;
    display: flex;
    justify-content: space-between;
    padding: 1.2cqh 0;
    border-top: 0.4cqw dashed #111;
    border-bottom: 0.4cqw dashed #111;
    font: 900 4.2cqw var(--font-display, sans-serif);
  }
  .watched b {
    font-family: var(--font-mono, monospace);
  }

  /* Final boss */
  .pct {
    position: absolute;
    top: 44.5cqh;
    left: 0;
    right: 0;
    text-align: center;
    color: #4fffd2;
    font: 700 5cqw var(--font-mono, monospace);
  }
  .score {
    position: absolute;
    left: 6cqw;
    right: 6cqw;
    bottom: 9cqh;
    padding: 2cqh 3cqw;
    background: #ffe14d;
    border: 0.8cqw solid #111;
    color: #111;
    text-align: center;
    font: 900 4.8cqw var(--font-display, sans-serif);
    rotate: -3deg;
    animation: slam 500ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }

  /* Outro */
  .end {
    position: absolute;
    left: 6cqw;
    right: 6cqw;
    bottom: 5cqh;
    display: flex;
    gap: 3cqw;
    pointer-events: auto;
    animation: rise 500ms 800ms both;
  }
  .btn {
    flex: 1;
    padding: 2cqh 0;
    border: 0.7cqw solid #111;
    border-radius: 99px;
    background: #fff;
    color: #111;
    font: 800 3.8cqw var(--font-display, sans-serif);
    letter-spacing: 0.08em;
    cursor: pointer;
  }
  .btn.solid {
    background: #111;
    color: #fff;
  }

  .pop {
    position: absolute;
    translate: -50% -50%;
    font: 900 5cqw var(--font-display, "Arial Black", sans-serif);
    white-space: nowrap;
    text-shadow: 0.4cqw 0.4cqw 0 #111, -0.25cqw -0.25cqw 0 #111, 0.25cqw -0.25cqw 0 #111, -0.25cqw 0.25cqw 0 #111;
    pointer-events: none;
    animation: popfly 1.1s ease-out forwards;
    z-index: 2;
  }
  .paused,
  .toast {
    position: absolute;
    top: 6cqh;
    left: 50%;
    translate: -50% 0;
    padding: 0.8cqh 3cqw;
    border-radius: 99px;
    background: rgb(0 0 0 / 0.7);
    color: #fff;
    font: 700 3.2cqw var(--font-display, sans-serif);
    letter-spacing: 0.14em;
    z-index: 4;
  }
  .foot {
    position: absolute;
    left: 3cqw;
    right: 2cqw;
    bottom: 0.6cqh;
    display: flex;
    justify-content: space-between;
    align-items: center;
    z-index: 3;
  }
  .ver {
    color: rgb(255 255 255 / 0.55);
    font-size: 2.4cqw;
    letter-spacing: 0.1em;
    text-shadow: 0 0 2px #000;
  }
  .mute {
    border: 0;
    background: none;
    font-size: 4.5cqw;
    padding: 1cqw;
    cursor: pointer;
    opacity: 0.8;
  }

  @keyframes pop-in {
    from {
      scale: 0.2;
      opacity: 0;
    }
  }
  @keyframes rise {
    from {
      transform: translateY(3cqh);
      opacity: 0;
    }
  }
  @keyframes slam {
    from {
      scale: 2.4;
      opacity: 0;
    }
  }
  @keyframes flip {
    from {
      transform: perspective(60cqw) rotateX(-80deg);
      opacity: 0;
    }
  }
  @keyframes wobble {
    to {
      rotate: 4deg;
    }
  }
  @keyframes popfly {
    0% {
      scale: 0.4;
      opacity: 0;
    }
    15% {
      scale: 1.15;
      opacity: 1;
    }
    30% {
      scale: 1;
    }
    100% {
      transform: translateY(-6cqh);
      opacity: 0;
    }
  }
</style>
