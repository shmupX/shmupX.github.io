<script>
  // Digi Daniel on Genius Avenue: the Digi Story's 2026 highlights, laid out
  // along the near sidewalk as spinning tokens. Tap one and Digi Daniel walks
  // over, fights it open and the highlight pops up above it, with a link into
  // that card of the story.
  //
  // Nothing here copies the story's art or words. The sprite is the story's
  // own sheet (/digi-story/art/digidaniel.png), cut by its own atlas and timed
  // by its own animation file, both read at run time and turned into CSS
  // @keyframes, one per move. The highlights are read straight out of the
  // story's cards (svelte-src/digi-story/story.js), so an edit there shows up
  // here on the next build. Every movement is CSS: the walk is a transition,
  // the moves are the generated keyframes, and the tokens, hits and pop-ups
  // are keyframes below. Script only decides what plays next.
  import { onMount } from "svelte";
  import { STORY } from "../digi-story/story.js";
  import { sfx, unlock } from "../digi-story/sfx.js";
  // The story's own atlas and anim timings, bundled so the page also works
  // off codemonkey.games (a cross-origin fetch of them would be refused).
  import ATLAS from "../../static/digi-story/art/digidaniel.json";
  import ANIMS from "../../static/digi-story/art/digidaniel_anims.json";
  import { site } from "./site.js";

  let { guard = () => true, onfocus = () => {}, found = $bindable(0) } = $props();

  const ART = site("/digi-story/art/");
  const S = 1.5; // sprite scale: 16×32 frames drawn 24×48
  const WALK_Y = 468; // the line he walks, mid near-sidewalk
  const SPEED = 110; // ground px per second
  const START_X = 480;

  const cardOf = (scene) => STORY.findIndex((c) => c.scene === scene);
  const story = (scene) => STORY[cardOf(scene)] ?? {};

  // One token per highlight. x keeps clear of the lamps, the sign and the
  // trees in front of the sidewalk.
  const eras = story("eras");
  const fan = story("topFan").fan ?? {};
  const pick = story("steamSelect");
  const combo = story("steamCombo");
  const voice = story("discordVoice");
  const squad = story("discordSquad");

  const HIGHLIGHTS = [
    {
      id: "eras",
      x: 70,
      coin: "ERAS",
      tone: "#4fffd2",
      moves: ["uppercut"],
      kicker: eras.tag,
      title: `YOUR ${eras.year} ERAS`,
      lines: (eras.eras ?? []).map(([m, name]) => `${m} · ${name}`),
      card: cardOf("eras"),
    },
    {
      id: "fan",
      x: 175,
      coin: "0.1%",
      tone: "#ffe14d",
      moves: ["punch"],
      kicker: story("topFan").kicker,
      title: fan.headline,
      lines: [`${fan.channel} · GLOBAL RANK ${fan.rank}`, `${fan.watched} VIDEOS WATCHED`],
      card: cardOf("topFan"),
    },
    {
      id: "select",
      x: 280,
      coin: "P1",
      tone: "#7c8cff",
      moves: ["kick"],
      kicker: pick.kicker,
      title: pick.title,
      lines: (pick.roster ?? []).slice(0, 2).map((r) => `${r.name} · ${r.share}`),
      card: cardOf("steamSelect"),
    },
    {
      id: "combo",
      x: 420,
      coin: "8 HIT",
      tone: "#ff4fd8",
      // Eight hits for an 8-day streak.
      moves: ["punch", "punch", "kick", "punch", "punch", "kick", "punch", "uppercut"],
      kicker: combo.kicker,
      title: combo.title,
      lines: combo.combo
        ? [`${combo.combo.from} → ${combo.combo.to}`, `STEAM MEDIAN: ${combo.combo.median} DAYS`]
        : [],
      card: cardOf("steamCombo"),
    },
    {
      id: "voice",
      x: 690,
      coin: String(voice.voice?.minutes ?? ""),
      tone: "#4fb3ff",
      moves: ["uppercut"],
      kicker: voice.kicker,
      title: voice.title,
      lines: [voice.voice?.long ?? "", voice.voice?.label ?? ""],
      card: cardOf("discordVoice"),
    },
    {
      id: "squad",
      x: 800,
      coin: "TAG",
      tone: "#ff7a2f",
      moves: ["kick"],
      kicker: squad.kicker,
      title: squad.title,
      lines: [(squad.squad ?? []).map(([n]) => n).join(" · "), squad.sidekick?.line ?? ""],
      card: cardOf("discordSquad"),
    },
  ].filter((h) => h.card >= 0);

  // ---- the sprite, from the story's own atlas ------------------------------
  let ready = $state(false);
  let animMs = {}; // move -> one play's length in ms
  let styleEl = null;

  async function loadSprite() {
    const atlas = ATLAS;
    const anims = ANIMS;
    const size = atlas.meta?.size ?? { w: 80, h: 160 };
    let css = `.dd-sprite{background-image:url(${ART}digidaniel.png);` +
      `background-size:${size.w * S}px ${size.h * S}px;}`;
    for (const a of anims.anims ?? []) {
      const move = a.key.replace(/^digidaniel_/, "");
      const frames = a.frames.map((f) => atlas.frames[f.frame]?.frame).filter(Boolean);
      if (!frames.length) continue;
      const pos = (f) => `background-position:${-f.x * S}px ${-f.y * S}px`;
      const n = frames.length;
      const stops = frames.map((f, i) => `${((i / n) * 100).toFixed(3)}%{${pos(f)}}`);
      stops.push(`100%{${pos(frames[n - 1])}}`);
      css += `@keyframes dd-${move}{${stops.join("")}}`;
      const ms = (n / (a.frameRate || 10)) * 1000;
      animMs[move] = ms;
      css += `.dd-sprite.m-${move}{animation:dd-${move} ${ms}ms step-end ` +
        `${a.repeat === -1 ? "infinite" : "1 forwards"};}`;
    }
    styleEl = document.createElement("style");
    styleEl.textContent = css;
    document.head.append(styleEl);
    ready = true;
  }

  onMount(() => {
    loadSprite().catch(() => {});
    return () => {
      styleEl?.remove();
      clearTimeout(timer);
    };
  });

  // ---- what plays next -----------------------------------------------------
  let x = $state(START_X);
  let walkMs = $state(0);
  let face = $state(1); // 1 right, -1 left
  let move = $state("idle");
  let seq = $state(0); // bumps to restart a one-shot move
  let busy = $state(false);
  let hitIdx = $state(-1); // which token is being hit right now
  let hits = $state(0); // hits landed on it so far (the combo counter)
  let opened = $state(null); // the highlight whose pop-up is up
  let done = $state(new Set());
  let timer = 0;

  const wait = (ms) => new Promise((r) => (timer = setTimeout(r, ms)));
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  async function go(h) {
    if (!guard() || busy) return;
    unlock();
    onfocus();
    busy = true;
    opened = null;
    const target = h.x + (x <= h.x ? -24 : 24);
    face = h.x >= x ? 1 : -1;
    const ms = reduced() ? 0 : (Math.abs(target - x) / SPEED) * 1000;
    walkMs = ms;
    if (ms > 30) {
      move = "walk";
      x = target;
      await wait(ms);
    } else x = target;
    hitIdx = HIGHLIGHTS.indexOf(h);
    hits = 0;
    for (const m of h.moves) {
      move = m;
      seq++;
      await wait(Math.max(160, (animMs[m] ?? 250) * 0.75));
      hits++;
      sfx.hit();
    }
    done = new Set([...done, h.id]);
    found = done.size;
    opened = h;
    hitIdx = -1;
    if (done.size === HIGHLIGHTS.length) {
      move = "win";
      sfx.win();
    } else {
      await wait(animMs[h.moves.at(-1)] ? 120 : 0);
      move = "idle";
    }
    busy = false;
  }

  const allDone = $derived(done.size === HIGHLIGHTS.length);
</script>

<div class="digi-layer">
  <!-- The tokens -->
  {#each HIGHLIGHTS as h, i}
    {@const isDone = done.has(h.id)}
    <button
      class="token bb"
      class:done={isDone}
      class:hit={hitIdx === i}
      style:--tone={h.tone}
      style:--i={i}
      style:transform="translate3d({h.x - 22}px, {WALK_Y + 2 - 56}px, 0)
      rotateX(-90deg) rotateY(calc(var(--cam-ry) * -1))"
      aria-label="{h.title}: Digi Daniel's 2026 highlight"
      onclick={() => (isDone ? (opened = opened === h ? null : h) : go(h))}
    >
      <span class="coin"><span class="coin-face">{h.coin}</span></span>
      {#if hitIdx === i}
        {#key hits}
          {#if hits > 0}
            <span class="spark"></span>
            {#if h.moves.length > 1}
              <span class="counter"><b>{hits}</b> HIT{hits > 1 ? "S" : ""}</span>
            {/if}
          {/if}
        {/key}
      {/if}
      {#if isDone}
        {#each Array(8) as _, k}
          <span class="shard" style:--a="{k * 45}deg"></span>
        {/each}
      {/if}
      <span class="shadow"></span>
    </button>
  {/each}

  <!-- Digi Daniel -->
  {#if ready}
    <div
      class="dan-pos"
      style:transform="translate3d({x - 12}px, {WALK_Y - 48}px, 0)"
      style:transition-duration="{walkMs}ms"
    >
      <div class="dan bb">
        {#key seq}
          <span class="dd-sprite m-{move}" style:--face={face}></span>
        {/key}
        <span class="dan-shadow"></span>
      </div>
    </div>
  {/if}

  <!-- The highlight that was just opened -->
  {#if opened}
    {#key opened.id}
      <div
        class="pop bb"
        style:--tone={opened.tone}
        style:transform="translate3d({opened.x - 95}px, {WALK_Y + 6}px, 64px)
        translateY(-100%) rotateX(-90deg) rotateY(calc(var(--cam-ry) * -1))"
      >
        <div class="pop-card">
          <button class="pop-x" aria-label="Close" onclick={() => (opened = null)}>×</button>
          {#if opened.kicker}<span class="pop-kicker">{opened.kicker}</span>{/if}
          <b class="pop-title">{opened.title}</b>
          {#each opened.lines.filter(Boolean) as line, k}
            <span class="pop-line" style:--k={k}>{line}</span>
          {/each}
          <a class="pop-link" href={site(`/digi-story/?card=${opened.card}`)}>Open in the Digi Story ›</a>
        </div>
      </div>
    {/key}
  {/if}

  {#if allDone}
    <div
      class="clear bb"
      style:transform="translate3d({x - 80}px, {WALK_Y}px, 60px)
      translateY(-100%) rotateX(-90deg) rotateY(calc(var(--cam-ry) * -1))"
    >
      <span>2026</span><span>CLEAR!</span>
    </div>
  {/if}
</div>

<style>
  .digi-layer {
    position: absolute;
    left: 0;
    top: 0;
    transform-style: preserve-3d;
  }

  .digi-layer > :global(*) {
    position: absolute;
    left: 0;
    top: 0;
    transform-style: preserve-3d;
    transform-origin: 50% 100%;
  }

  /* ----------------------------------------------------------- tokens -- */

  .token {
    all: unset;
    position: absolute;
    left: 0;
    top: 0;
    width: 44px;
    height: 56px;
    cursor: pointer;
    transform-origin: 50% 100%;
    transform-style: preserve-3d;
  }

  .coin {
    position: absolute;
    left: 4px;
    top: 0;
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    animation: bob 1.8s ease-in-out infinite;
    animation-delay: calc(var(--i) * -0.3s);
  }

  .coin-face {
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 900;
    letter-spacing: 0.02em;
    color: #05060f;
    background:
      radial-gradient(circle at 35% 30%, #ffffffcc 0 18%, transparent 40%),
      var(--tone);
    border: 2px solid #fff;
    box-shadow: 0 0 14px var(--tone), inset 0 -4px 0 #0004;
    animation: spin 2.4s linear infinite;
    backface-visibility: visible;
  }

  .token:hover .coin-face,
  .token:focus-visible .coin-face {
    animation-duration: 0.6s;
    box-shadow: 0 0 26px var(--tone), inset 0 -4px 0 #0004;
  }

  .token.hit .coin-face {
    animation: shake 0.12s steps(2) infinite;
  }

  .token.done .coin {
    animation: burst 0.5s cubic-bezier(0.2, 0.9, 0.3, 1.4) forwards;
  }

  .token.done {
    pointer-events: auto;
  }

  .shadow {
    position: absolute;
    left: 10px;
    bottom: 0;
    width: 24px;
    height: 6px;
    border-radius: 50%;
    background: #0008;
  }

  .token.done .shadow {
    opacity: 0;
    transition: opacity 0.4s;
  }

  .shard {
    position: absolute;
    left: 19px;
    top: 15px;
    width: 6px;
    height: 6px;
    background: var(--tone);
    box-shadow: 0 0 6px var(--tone);
    animation: shard 0.7s ease-out forwards;
  }

  .spark {
    position: absolute;
    left: 0;
    top: -6px;
    width: 44px;
    height: 44px;
    background: radial-gradient(circle, #fff 0 12%, #fff7 22%, transparent 50%),
      conic-gradient(from 0deg, transparent 0 10%, #fff 10% 12%, transparent 12% 35%,
      #fff 35% 37%, transparent 37% 60%, #fff 60% 62%, transparent 62% 85%,
      #fff 85% 87%, transparent 87%);
    border-radius: 50%;
    animation: spark 0.25s ease-out forwards;
    pointer-events: none;
  }

  .counter {
    position: absolute;
    left: 50%;
    top: -30px;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: 10px;
    font-weight: 900;
    color: #fff;
    text-shadow: 0 0 6px var(--tone), 0 2px 0 #000;
    animation: counter 0.3s cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }

  .counter b {
    font-size: 18px;
    color: #f6ff4a;
  }

  /* ----------------------------------------------------- Digi Daniel -- */

  .dan-pos {
    transition-property: transform;
    transition-timing-function: linear;
  }

  .dan {
    position: absolute;
    left: 0;
    top: 0;
    width: 24px;
    height: 48px;
    transform: rotateX(-90deg) rotateY(calc(var(--cam-ry) * -1));
    transform-origin: 50% 100%;
    transform-style: preserve-3d;
    pointer-events: none;
  }

  .dd-sprite {
    position: absolute;
    left: 0;
    top: 0;
    width: 24px;
    height: 48px;
    background-repeat: no-repeat;
    image-rendering: pixelated;
    transform: scaleX(var(--face));
    filter: drop-shadow(0 0 4px #4fffd277);
  }

  .dan-shadow {
    position: absolute;
    left: 2px;
    bottom: -2px;
    width: 20px;
    height: 5px;
    border-radius: 50%;
    background: #000a;
    z-index: -1;
  }

  /* ------------------------------------------------------------ pop-up -- */

  .pop {
    width: 190px;
    pointer-events: none;
  }

  .pop-card {
    pointer-events: auto;
    position: relative;
    box-sizing: border-box;
    width: 190px;
    padding: 9px 10px 8px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    border: 2px solid var(--tone);
    border-radius: 6px;
    background: linear-gradient(160deg, #0b0d22f0, #1b1240f0);
    box-shadow: 0 0 20px var(--tone), inset 0 0 14px #0008;
    font-family: var(--font-display);
    color: #fff;
    transform-origin: 50% 100%;
    animation: pop 0.45s cubic-bezier(0.2, 1.5, 0.4, 1) both;
  }

  .pop-x {
    all: unset;
    position: absolute;
    right: 6px;
    top: 3px;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    color: #fff9;
  }

  .pop-kicker {
    font-size: 7px;
    letter-spacing: 0.16em;
    color: var(--tone);
  }

  .pop-title {
    font-size: 13px;
    font-weight: 900;
    letter-spacing: 0.04em;
    padding-right: 12px;
  }

  .pop-line {
    font-family: var(--font-mono, monospace);
    font-size: 8px;
    line-height: 1.3;
    color: #e6e8ff;
    animation: line-in 0.35s ease-out both;
    animation-delay: calc(0.25s + var(--k) * 0.12s);
  }

  .pop-link {
    margin-top: 3px;
    align-self: flex-start;
    font-size: 8px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: #05060f;
    background: var(--tone);
    padding: 3px 6px;
    border-radius: 3px;
    text-decoration: none;
    animation: line-in 0.35s ease-out both;
    animation-delay: 0.6s;
  }

  .clear {
    width: 160px;
    display: flex;
    flex-direction: column;
    align-items: center;
    font-family: var(--font-display);
    font-weight: 900;
    line-height: 0.95;
    color: #f6ff4a;
    text-shadow: 0 0 10px #ff4fd8, 0 3px 0 #2a1060;
    pointer-events: none;
    animation: clear-in 0.6s cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }

  .clear span:first-child {
    font-size: 16px;
    letter-spacing: 0.4em;
  }

  .clear span:last-child {
    font-size: 30px;
    animation: neon-blink 0.9s steps(2) infinite;
  }

  /* --------------------------------------------------------- keyframes -- */

  @keyframes bob {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-7px); }
  }

  @keyframes spin {
    to { transform: rotateY(360deg); }
  }

  @keyframes shake {
    0% { transform: translate(-2px, 1px); }
    100% { transform: translate(2px, -1px); }
  }

  @keyframes burst {
    0% { transform: scale(1); opacity: 1; }
    40% { transform: scale(1.6); opacity: 1; }
    100% { transform: scale(0.2) translateY(-30px); opacity: 0; }
  }

  @keyframes shard {
    from { transform: rotate(var(--a)) translateY(0) scale(1); opacity: 1; }
    to { transform: rotate(var(--a)) translateY(-46px) scale(0.3); opacity: 0; }
  }

  @keyframes spark {
    from { transform: scale(0.3) rotate(0deg); opacity: 1; }
    to { transform: scale(1.4) rotate(40deg); opacity: 0; }
  }

  @keyframes counter {
    from { transform: translateX(-50%) scale(2.2); opacity: 0; }
    to { transform: translateX(-50%) scale(1); opacity: 1; }
  }

  @keyframes pop {
    from { transform: scale(0.15) translateY(40px); opacity: 0; }
    to { transform: none; opacity: 1; }
  }

  @keyframes line-in {
    from { transform: translateX(-10px); opacity: 0; }
    to { transform: none; opacity: 1; }
  }

  @keyframes clear-in {
    from { transform: scale(3); opacity: 0; }
    to { transform: none; opacity: 1; }
  }

  @keyframes neon-blink {
    50% { color: #fff; }
  }

  @media (prefers-reduced-motion: reduce) {
    .coin,
    .coin-face,
    .pop-card,
    .pop-line,
    .pop-link,
    .clear,
    .clear span {
      animation: none;
    }
  }
</style>
