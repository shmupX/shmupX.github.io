<script>
  // Two fighting-game cabinets out on the sidewalk in front of Codemonkey
  // Games, standing side by side, a step nearer the street than the arcade
  // row:
  //
  //   MORTAL MONDAY   Agent Hazey's attract mode, a Digi Story
  //                   (svelte-src/mortal-monday). Its screen is that page,
  //                   live and shrunk, with ?attract=1 (no taps, no sound);
  //                   tapping the cabinet opens it full size.
  //   MONKEY KOMBAT   a live, shrunken frame of easierbycode.com/monkey-kombat,
  //                   opened full size on a tap.
  //
  // Like the Dreamweaver cabinet, the screens are real pages in iframes,
  // loaded a moment after the street so the street draws first. Tapping one
  // hands it to App.svelte (onplay), which flies the camera to it.
  import { onMount } from "svelte";
  import Box from "./Box.svelte";
  import { site } from "./site.js";

  let { guard = () => true, onplay = () => {}, onhover = () => {} } = $props();

  // On the far sidewalk (y 262..306), in front of Codemonkey Games
  // (x 570..860), left of its doors.
  const SPOT = { x: 582, y: 280 };
  const W = 40;
  const D = 20;
  const H = 72;
  const GAP = 8;
  // The screen: 4:3, the frame drawn at FRAME_W and shrunk to fit.
  const SCREEN_W = 34;
  const FRAME_W = 640;

  const CABS = [
    {
      id: "mortal-monday",
      title: "MORTAL MONDAY",
      sub: "codemonkey.games/mortal-monday",
      verb: "tap to watch the attract mode",
      url: site("/mortal-monday/"),
      screen: site("/mortal-monday/?attract=1"),
      tone: "#ff3a2a",
      body: "#3a0d14",
      wide: true,
      view: "fight",
      x: SPOT.x,
    },
    {
      id: "monkey-kombat",
      title: "MONKEY KOMBAT",
      sub: "easierbycode.com/monkey-kombat",
      url: "https://easierbycode.com/monkey-kombat",
      screen: "https://easierbycode.com/monkey-kombat",
      tone: "#ffb02e",
      body: "#3a2408",
      wide: true,
      view: "fight",
      x: SPOT.x + W + GAP,
    },
  ];

  let live = $state(false);

  onMount(() => {
    const t = setTimeout(() => (live = true), 1500);
    return () => clearTimeout(t);
  });

  function play(c) {
    if (!guard()) return;
    onplay(c, { fx: c.x + W / 2, fy: SPOT.y + 10, h: H });
  }
</script>

<div class="fight-layer">
  {#each CABS as c (c.id)}
    <button class="cab" aria-label="{c.title} cabinet: {c.verb ?? `play ${c.title}`}"
      onpointerenter={() => onhover(c)} onpointerleave={() => onhover(null)}
      onclick={() => play(c)}>
      <Box x={c.x} y={SPOT.y} w={W} d={D} h={H} color={c.body} top="#0b0608">
        {#snippet front()}
          <div class="face" style:--tone={c.tone}>
            <div class="marquee"><span>{c.title}</span></div>
            <div class="screen" style:--k={SCREEN_W / FRAME_W}>
              {#if live}
                <iframe
                  src={c.screen}
                  title="{c.title} attract screen"
                  tabindex="-1"
                  loading="eager"
                  referrerpolicy="strict-origin-when-cross-origin"
                ></iframe>
              {/if}
              <span class="glare"></span>
            </div>
            <div class="deck">
              <span class="side"><i class="stick"></i><i></i><i></i><i></i></span>
              <span class="side"><i class="stick"></i><i></i><i></i><i></i></span>
            </div>
            <div class="coin"><span>25¢</span><span>25¢</span></div>
          </div>
        {/snippet}
        {#snippet side()}
          {#if c.id === "mortal-monday"}
            <div class="side-art">
              <b>MORTAL</b><b>MONDAY</b><small>DESPAIR SIDE-SCROLLING!</small>
            </div>
          {:else}
            <div class="side-art mk"><b>MONKEY</b><b>KOMBAT</b></div>
          {/if}
        {/snippet}
      </Box>
    </button>
  {/each}
</div>

<style>
  .fight-layer {
    position: absolute;
    left: 0;
    top: 0;
    transform-style: preserve-3d;
  }

  .cab {
    all: unset;
    position: absolute;
    left: 0;
    top: 0;
    transform-style: preserve-3d;
    cursor: pointer;
  }

  .face {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 2px 3px 0;
    background: linear-gradient(#2a1418, #0b0608);
    border-left: 1px solid var(--tone);
    border-right: 1px solid var(--tone);
    font-family: var(--font-display);
  }

  .cab:hover .face,
  .cab:focus-visible .face {
    box-shadow: 0 0 14px var(--tone);
  }

  .marquee {
    height: 10px;
    display: grid;
    place-items: center;
    border-radius: 1px;
    background:
      radial-gradient(circle at 50% 120%, #ffe14d55, transparent 70%),
      linear-gradient(#1a0a0d, #3a0d14);
    border: 0.5px solid var(--tone);
    box-shadow: 0 0 6px var(--tone);
    overflow: hidden;
  }

  .marquee span {
    font-size: 4.6px;
    font-weight: 900;
    letter-spacing: 0.02em;
    white-space: nowrap;
    background: linear-gradient(#fff1b8, #ffcf3a 40%, var(--tone) 75%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: glow 2.4s steps(1) infinite;
  }

  .screen {
    position: relative;
    height: calc(34px * 3 / 4);
    overflow: hidden;
    border-radius: 2px;
    background: #030204;
    box-shadow: inset 0 0 0 1px #000, 0 0 5px color-mix(in oklab, var(--tone) 60%, transparent);
  }

  .screen iframe {
    position: absolute;
    left: 0;
    top: 0;
    width: 640px;
    height: 480px;
    border: 0;
    transform: scale(var(--k));
    transform-origin: 0 0;
    pointer-events: none;
    background: #000;
  }

  .glare {
    position: absolute;
    inset: 0;
    background:
      repeating-linear-gradient(0deg, #0000 0 1px, #0003 1px 2px),
      linear-gradient(135deg, #fff2 0 18%, transparent 40%);
    pointer-events: none;
  }

  .deck {
    height: 7px;
    margin: 0 -3px;
    display: flex;
    align-items: center;
    justify-content: space-around;
    background: color-mix(in oklab, var(--tone) 25%, #0b0608);
    border-top: 1px solid var(--tone);
  }

  .deck .side {
    display: flex;
    gap: 1.5px;
    align-items: center;
  }

  .deck i {
    width: 2px;
    height: 2px;
    border-radius: 50%;
    background: #ff4f4f;
  }

  .deck i:nth-child(3) {
    background: #ffe14d;
  }

  .deck i:nth-child(4) {
    background: #4fb3ff;
  }

  .deck i.stick {
    width: 2px;
    height: 3px;
    border-radius: 1px 1px 0 0;
    background: #ff3a2a;
    margin-right: 1px;
  }

  .coin {
    flex: 1;
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 3px;
  }

  .coin span {
    font-size: 2.2px;
    padding: 1px 1.5px;
    border: 0.5px solid #ffe14d88;
    color: #ffe14d;
    animation: blink 1.4s steps(2) infinite;
  }

  .side-art {
    position: absolute;
    inset: 4px 2px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    font-family: var(--font-display);
    background: linear-gradient(#0000, #ff3a2a22 40%, #0000);
  }

  .side-art b {
    writing-mode: vertical-rl;
    font-size: 7px;
    font-weight: 900;
    line-height: 1;
    background: linear-gradient(#fff1b8, #ffcf3a 40%, #e8442a 75%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }

  .side-art small {
    writing-mode: vertical-rl;
    font-size: 3px;
    font-weight: 900;
    color: #ffe14d;
  }

  .side-art.mk b {
    background: linear-gradient(#fff1b8, #ffb02e 60%, #8a4a08);
    -webkit-background-clip: text;
    background-clip: text;
  }

  @keyframes glow {
    50% {
      filter: brightness(1.5);
    }
  }

  @keyframes blink {
    50% {
      opacity: 0.3;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .marquee span,
    .coin span {
      animation: none;
    }
  }
</style>
