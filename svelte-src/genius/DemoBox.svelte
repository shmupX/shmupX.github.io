<script>
  // The Demo Box: a two-player multi-game cabinet standing in Codemonkey
  // Games' doorway, the way an arcade puts its multi-cab by the door. Its
  // attract screen runs the game select; tapping it hands it to App.svelte
  // (onplay), which opens the full game select (GameSelect.svelte) in a bezel.
  // The games are the ones embedded on easierbycode.com (ebc-games.js).
  import { onMount } from "svelte";
  import Box from "./Box.svelte";
  import { fallbackGames, loadEbcGames } from "./ebc-games.js";

  let { guard = () => true, onplay = () => {}, onhover = () => {} } = $props();

  // In the doorway of Codemonkey Games (doors centred on x 715, front wall at
  // y 250), a little proud of the wall so it takes taps.
  const W = 42;
  const D = 22;
  const H = 66;
  const X = 715 - W / 2;
  const Y = 256;

  let games = $state(fallbackGames());

  onMount(() => {
    loadEbcGames().then((g) => (games = g)).catch(() => {});
  });

  const box = $derived({
    id: "demobox",
    multi: true,
    wide: true,
    title: `DEMO BOX · ${games.length} IN 1`,
    sub: "every game on easierbycode.com",
    verb: "tap to choose a game",
    tone: "oklch(0.8 0.2 320)",
    url: "https://easierbycode.com/",
    games,
  });

  // The attract screen shows six rows at a time.
  const shown = $derived(games.slice(0, 6));

  function play() {
    if (!guard()) return;
    onplay(box, { fx: 715, fy: Y + 10, h: H });
  }
</script>

<button class="demobox" aria-label="Demo Box: {games.length} games from easierbycode.com"
  onpointerenter={() => onhover(box)} onpointerleave={() => onhover(null)}
  onclick={play}>
  <Box x={X} y={Y} w={W} d={D} h={H} color="#2a1446" top="#170a28">
    {#snippet front()}
      <div class="face" style:--rows={shown.length}>
        <div class="marquee"><b>DEMO BOX</b><small>{games.length} IN 1</small></div>
        <div class="screen">
          <div class="menu">
            <span class="head">SELECT GAME</span>
            {#each shown as g, i (g.id)}
              <span class="row" style:--tone={g.tone}>
                <i>{String(g.n).padStart(2, "0")}</i>{g.title}
              </span>
            {/each}
            <span class="bar"></span>
          </div>
          <span class="glare"></span>
        </div>
        <div class="deck">
          <span class="side"><i class="stick"></i><i></i><i></i><i></i></span>
          <span class="start">1P · 2P</span>
          <span class="side"><i class="stick"></i><i></i><i></i><i></i></span>
        </div>
        <div class="coin"><span></span><span></span></div>
      </div>
    {/snippet}
  </Box>
</button>

<style>
  .demobox {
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
    padding: 2px 2px 0;
    background: linear-gradient(#2c1650, #0d0718);
    border: 1px solid transparent;
    border-image: linear-gradient(#ff5bd6, #8f7bff 45%, #39d7ff) 1;
    font-family: var(--font-display);
  }

  .demobox:hover .face,
  .demobox:focus-visible .face {
    box-shadow: 0 0 14px #ff5bd6;
  }

  .marquee {
    height: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    border-radius: 1px;
    background: linear-gradient(90deg, #ff5bd6, #ffe14d 30%, #5bff9b 55%, #39d7ff 80%, #8f7bff);
    background-size: 200% 100%;
    animation: rainbow 4s linear infinite;
    color: #0b0614;
    box-shadow: 0 0 8px #ff5bd6aa;
  }

  .marquee b {
    font-size: 5px;
    font-weight: 900;
    letter-spacing: 0.08em;
  }

  .marquee small {
    font-size: 3px;
    font-weight: 900;
  }

  .screen {
    position: relative;
    height: 26px;
    overflow: hidden;
    border-radius: 2px;
    background: linear-gradient(160deg, #10082a, #04030b);
    box-shadow: inset 0 0 0 1px #000, 0 0 5px #8f7bff88;
  }

  .menu {
    position: absolute;
    inset: 1px 2px;
    display: flex;
    flex-direction: column;
    font-family: var(--font-mono);
    font-size: 2.6px;
    line-height: 3.4px;
    color: #fff;
    white-space: nowrap;
    overflow: hidden;
  }

  .head {
    font-family: var(--font-display);
    font-size: 2.4px;
    color: #ffe14d;
    letter-spacing: 0.1em;
    margin-bottom: 0.6px;
  }

  .row {
    position: relative;
    z-index: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    color: color-mix(in oklab, var(--tone) 70%, white);
  }

  .row i {
    font-style: normal;
    color: #ffffff80;
    margin-right: 1px;
  }

  /* The highlight steps down the list, as if someone were choosing. */
  .bar {
    position: absolute;
    left: -1px;
    right: -1px;
    top: 3.6px;
    height: 3.4px;
    background: linear-gradient(90deg, #ff5bd6cc, #8f7bff88);
    box-shadow: 0 0 3px #ff5bd6;
    animation: choose calc(var(--rows) * 0.9s) steps(var(--rows)) infinite;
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
    margin: 0 -2px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 3px;
    background: linear-gradient(#3d2266, #1c0f33);
    border-top: 1px solid #ff5bd6;
  }

  .side {
    display: flex;
    align-items: center;
    gap: 1.4px;
  }

  .side i {
    width: 2px;
    height: 2px;
    border-radius: 50%;
    background: #ff4f7a;
  }

  .side i:nth-child(3) { background: #4fb3ff; }
  .side i:nth-child(4) { background: #ffe14d; }

  .side i.stick {
    height: 3px;
    border-radius: 1px 1px 0 0;
    background: #f5f7f9;
    margin-right: 1px;
  }

  .start {
    font-family: var(--font-mono);
    font-size: 2.2px;
    color: #fff;
    animation: blink 1s steps(2) infinite;
  }

  .coin {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
  }

  .coin span {
    width: 6px;
    height: 5px;
    border: 0.5px solid #ffe14d88;
    background: linear-gradient(90deg, transparent 45%, #ff4f4f 45% 55%, transparent 55%);
    animation: blink 1.4s steps(2) infinite;
  }

  @keyframes rainbow {
    to { background-position: -200% 0; }
  }

  @keyframes choose {
    to { transform: translateY(calc(var(--rows) * 3.4px)); }
  }

  @keyframes blink {
    50% { opacity: 0; }
  }

  @media (prefers-reduced-motion: reduce) {
    .marquee,
    .bar,
    .start,
    .coin span {
      animation: none;
    }
  }
</style>
