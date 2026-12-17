<script>
  // The arcade booths on Genius Avenue.
  //
  // Codemonkey Games: a row of stand-up cabinets in front of the store, one
  // for the launcher and one for every public game on codemonkey.games. "Public"
  // is the cloud catalog shmupX ships, RTDB shmupX/levels (lib/rtdb-root.ts):
  // the same list *.codemonkey.games answers to (lib/level-subdomain.ts). It is
  // read when the page opens, so a game published from the editor gets a
  // cabinet on the next visit with nothing to rebuild. Each cabinet's
  // marquee is the game's own title, or its shortest web address when it has
  // none, and its address is the one the game answers to.
  //
  // Dreamweaver Studio: one cabinet whose screen is a live, shrunken frame of
  // easierbycode.com/dreamweaver.
  //
  // A cabinet only draws its attract screen here. Tapping one hands it to
  // App.svelte (onplay), which flies the camera up to it and opens the game
  // full size in front of it.
  import { onMount } from "svelte";
  import Box from "./Box.svelte";
  import { SITE, site } from "./site.js";
  // Off codemonkey.games, read the games list from the repo instead: GitHub's
  // raw host allows cross-origin reads and codemonkey.games does not.
  const MANIFEST_URL =
    "https://raw.githubusercontent.com/shmupX/shmupX.github.io/main/static/games.manifest.json";

  let { guard = () => true, onplay = () => {}, onhover = () => {} } = $props();

  const DB = "https://evil-invaders-default-rtdb.firebaseio.com/shmupX";
  // lib/level-subdomain.ts BUILTIN_ALIASES: names a level answers to that the
  // cloud alias index does not hold.
  const BUILTIN_ALIASES = { psiop: "foo", "2028": "foo" };
  const DREAMWEAVER_URL = "https://easierbycode.com/dreamweaver";

  // Where the row stands: in front of Codemonkey Games (x 570..860, front wall
  // at y 250), split either side of its doors at x 715.
  const ROW_Y = 252;
  const DOOR_X = 715;
  const DOOR_GAP = 44;
  const PITCH = 28;
  const CAB = { w: 26, d: 18, h: 56 };

  const LAUNCHER = {
    id: "launcher",
    title: "CODEMONKEY.GAMES",
    sub: "THE LAUNCHER",
    url: site("/"),
    tone: "oklch(0.86 0.22 130)",
    wide: true,
    icon: site("/icons/logo-dark.png"),
  };

  let games = $state([]);
  let offline = $state(false);

  const levelSlug = (k) => k.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  function toneOf(key) {
    let h = 0;
    for (const c of key) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `oklch(0.78 0.2 ${h})`;
  }

  async function getJson(url) {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  }

  async function load() {
    const [keys, aliases, manifest] = await Promise.all([
      getJson(`${DB}/levels.json?shallow=true`),
      getJson(`${DB}/levelAliases.json`).catch(() => ({})),
      getJson(SITE ? MANIFEST_URL : "/games.manifest.json").catch(() => ({})),
    ]);
    const names = { ...BUILTIN_ALIASES, ...(aliases ?? {}) };
    const icons = {};
    for (const g of [...(manifest.games ?? []), ...(manifest.eshop ?? [])]) {
      if (g?.id && g.icon) icons[g.id] = g.icon.startsWith("/") ? site(g.icon) : g.icon;
    }
    const list = await Promise.all(
      Object.keys(keys ?? {}).map(async (key) => {
        const title = await getJson(`${DB}/levels/${encodeURIComponent(key)}/title.json`)
          .catch(() => null);
        const mine = Object.keys(names).filter((a) => names[a] === key);
        const short = [...mine].sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
        const slug = levelSlug(key);
        const icon = [key, ...mine].map((n) => icons[n]).find(Boolean) ?? "";
        return {
          id: key,
          title: String(title || short || key).toUpperCase(),
          sub: `${short && short.length < slug.length ? short : slug}.codemonkey.games`,
          url: site(`/games/2028-ai?level=${encodeURIComponent(key)}`),
          tone: toneOf(key),
          icon,
        };
      }),
    );
    list.sort((a, b) => a.title.localeCompare(b.title));
    games = list;
  }

  // Launcher first, nearest the doors on the left; then the games, filling
  // left and right of the doors in turn.
  const cabinets = $derived.by(() => {
    const all = [LAUNCHER, ...games];
    return all.map((c, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      const slot = Math.floor(i / 2);
      const x = side < 0
        ? DOOR_X - DOOR_GAP / 2 - (slot + 1) * PITCH + (PITCH - CAB.w)
        : DOOR_X + DOOR_GAP / 2 + slot * PITCH;
      return { ...c, x };
    });
  });

  // The Dreamweaver cabinet's screen loads a moment after the street, so the
  // street draws first.
  let dwSrc = $state("");

  onMount(() => {
    load().catch(() => (offline = true));
    const t = setTimeout(() => (dwSrc = DREAMWEAVER_URL), 1200);
    return () => clearTimeout(t);
  });

  const DW = {
    id: "dreamweaver",
    title: "DREAMWEAVER",
    sub: "easierbycode.com/dreamweaver",
    url: DREAMWEAVER_URL,
    tone: "#c98bff",
    wide: true,
    x: 100,
  };

  function play(c, { w, h, y }) {
    if (!guard()) return;
    onplay(c, { fx: c.x + w / 2, fy: y + 10, h });
  }
</script>

<div class="arcade-layer">
  <!-- Dreamweaver Studio: one cabinet, a live frame for a screen -->
  <button class="cab" aria-label="Dreamweaver cabinet: easierbycode.com/dreamweaver"
    onpointerenter={() => onhover(DW)} onpointerleave={() => onhover(null)}
    onclick={() => play(DW, { w: 84, h: 74, y: 250 })}>
    <Box x={DW.x} y={250} w={84} d={22} h={74} color="#3b2f86" top="#241c55">
      {#snippet front()}
        <div class="cab-front dw" style:--tone={DW.tone}>
          <div class="marquee">DREAMWEAVER</div>
          <div class="screen live">
            {#if dwSrc}
              <iframe
                src={dwSrc}
                title="easierbycode.com/dreamweaver"
                tabindex="-1"
                loading="eager"
                referrerpolicy="strict-origin-when-cross-origin"
              ></iframe>
            {/if}
            <span class="glare"></span>
          </div>
          <div class="panel"><i class="stick"></i><i></i><i></i><i></i></div>
          <div class="coin-door"><span></span></div>
        </div>
      {/snippet}
    </Box>
  </button>

  <!-- Codemonkey Games: the launcher and every public game -->
  {#each cabinets as c, i (c.id)}
    <button class="cab" aria-label="{c.title} cabinet: play {c.title}"
      onpointerenter={() => onhover(c)} onpointerleave={() => onhover(null)}
      onclick={() => play(c, { w: CAB.w, h: CAB.h, y: ROW_Y })}>
      <Box x={c.x} y={ROW_Y} w={CAB.w} d={CAB.d} h={CAB.h}
        color="color-mix(in oklab, {c.tone} 45%, #10121c)">
        {#snippet front()}
          <div class="cab-front" style:--tone={c.tone} style:--i={i}>
            <div class="marquee small"><span>{c.title}</span></div>
            <div class="screen">
              <span class="stars"></span>
              {#if c.icon}<img src={c.icon} alt="" />{/if}
              <span class="attract-title">{c.title}</span>
              <span class="press">PRESS START</span>
              <span class="glare"></span>
            </div>
            <div class="panel"><i class="stick"></i><i></i><i></i></div>
            <div class="coin-door"><span></span></div>
          </div>
        {/snippet}
      </Box>
    </button>
  {/each}

  <!-- The booth's sign -->
  <!-- Stood 3px proud of the store's wall (y 250): behind it, the wall hid it. -->
  <div class="booth-sign" style:transform="translate3d({DOOR_X - 60}px, {ROW_Y + 1}px, 84px)
    translateY(-100%) rotateX(-90deg)">
    <span>ARCADE</span>
    <small>{offline ? "GAMES OFFLINE · LAUNCHER OPEN" : `${games.length} GAMES + THE LAUNCHER`}</small>
  </div>
</div>

<style>
  .arcade-layer {
    position: absolute;
    left: 0;
    top: 0;
    transform-style: preserve-3d;
  }

  .arcade-layer > :global(*) {
    position: absolute;
    left: 0;
    top: 0;
    transform-style: preserve-3d;
    transform-origin: 50% 100%;
  }

  .cab {
    all: unset;
    position: absolute;
    left: 0;
    top: 0;
    transform-style: preserve-3d;
    cursor: pointer;
  }

  .cab-front {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    padding: 2px 2px 0;
    box-sizing: border-box;
    gap: 2px;
    background: linear-gradient(#1b1e2e, #0c0e18);
    border-left: 1px solid var(--tone);
    border-right: 1px solid var(--tone);
    font-family: var(--font-display);
  }

  .cab:hover .cab-front,
  .cab:focus-visible .cab-front {
    box-shadow: 0 0 12px var(--tone);
  }

  .marquee {
    height: 9px;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 1px;
    background: linear-gradient(var(--tone), color-mix(in oklab, var(--tone) 60%, black));
    color: #05060f;
    font-size: 6px;
    font-weight: 900;
    letter-spacing: 0.04em;
    white-space: nowrap;
    box-shadow: 0 0 6px var(--tone);
  }

  .marquee.small {
    font-size: 3.4px;
    letter-spacing: 0;
    place-items: center start;
  }

  .marquee.small span {
    padding-left: 100%;
    animation: marquee 7s linear infinite;
    animation-delay: calc(var(--i) * -0.6s);
  }

  .screen {
    position: relative;
    height: 22px;
    overflow: hidden;
    border-radius: 2px;
    background: #030510;
    box-shadow: inset 0 0 0 1px #000, 0 0 4px color-mix(in oklab, var(--tone) 50%, transparent);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
  }

  .stars {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(0.6px 0.6px at 20% 20%, #fff 50%, transparent 51%),
      radial-gradient(0.6px 0.6px at 70% 45%, #fff 50%, transparent 51%),
      radial-gradient(0.6px 0.6px at 40% 80%, #fff 50%, transparent 51%),
      radial-gradient(0.6px 0.6px at 85% 10%, #fff 50%, transparent 51%);
    background-size: 100% 50%;
    animation: stars 1.6s linear infinite;
    opacity: 0.8;
  }

  .screen img {
    position: relative;
    width: 9px;
    height: 9px;
    object-fit: contain;
    image-rendering: pixelated;
    animation: hover 1.2s ease-in-out infinite;
  }

  .attract-title {
    position: relative;
    font-size: 3px;
    font-weight: 900;
    color: var(--tone);
    text-align: center;
    line-height: 1;
    max-width: 100%;
    overflow-wrap: anywhere;
  }

  .press {
    position: relative;
    font-size: 2.4px;
    color: #fff;
    animation: blink 1s steps(2) infinite;
  }

  .glare {
    position: absolute;
    inset: 0;
    background:
      repeating-linear-gradient(0deg, #0000 0 1px, #0003 1px 2px),
      linear-gradient(135deg, #fff2 0 18%, transparent 40%);
    pointer-events: none;
  }

  .panel {
    height: 5px;
    margin: 0 -2px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    background: color-mix(in oklab, var(--tone) 35%, #0c0e18);
    border-top: 1px solid var(--tone);
  }

  .panel i {
    width: 2px;
    height: 2px;
    border-radius: 50%;
    background: #ff4f7a;
  }

  .panel i:nth-child(3) {
    background: #4fb3ff;
  }

  .panel i:nth-child(4) {
    background: #ffe14d;
  }

  .panel i.stick {
    width: 2px;
    height: 3px;
    border-radius: 1px 1px 0 0;
    background: #f5f7f9;
    margin-right: 2px;
  }

  .coin-door {
    flex: 1;
    display: grid;
    place-items: center;
  }

  .coin-door span {
    width: 6px;
    height: 5px;
    border: 0.5px solid #ffe14d88;
    background: linear-gradient(90deg, transparent 45%, #ff4f4f 45% 55%, transparent 55%);
    animation: blink 1.4s steps(2) infinite;
  }

  /* Dreamweaver's big cabinet and its live screen */
  .dw {
    padding: 4px 5px 0;
    gap: 3px;
    background: linear-gradient(#241a5a, #0f0b2a);
  }

  .dw .marquee {
    height: 10px;
    background: linear-gradient(90deg, #ff6ad5, #9a8cff 50%, #4ad2ff);
  }

  .dw .screen {
    height: 46px;
  }

  .dw .screen iframe {
    position: absolute;
    left: 0;
    top: 0;
    width: 1280px;
    height: 800px;
    border: 0;
    transform: scale(calc(74 / 1280));
    transform-origin: 0 0;
    pointer-events: none;
    background: #fff;
  }

  .dw .panel {
    height: 7px;
    gap: 4px;
  }

  .dw .panel i {
    width: 3px;
    height: 3px;
  }

  .booth-sign {
    width: 120px;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 3px 0 4px;
    border: 2px solid #f6ff4a;
    border-radius: 4px;
    background: #0b0d18e6;
    font-family: var(--font-display);
    color: #f6ff4a;
    text-shadow: 0 0 6px #f6ff4a;
    box-shadow: 0 0 14px #f6ff4a88;
    pointer-events: none;
  }

  .booth-sign span {
    font-size: 15px;
    font-weight: 900;
    letter-spacing: 0.3em;
    margin-right: -0.3em;
    animation: blink-soft 3s steps(1) infinite;
  }

  .booth-sign small {
    font-size: 5.5px;
    letter-spacing: 0.08em;
    color: #fff;
    text-shadow: none;
  }

  @keyframes marquee {
    to { transform: translateX(-100%); }
  }

  @keyframes stars {
    to { background-position: 0 100%, 0 100%, 0 100%, 0 100%; }
  }

  @keyframes hover {
    50% { transform: translateY(-1px); }
  }

  @keyframes blink {
    50% { opacity: 0; }
  }

  @keyframes blink-soft {
    0%, 100% { opacity: 1; }
    90% { opacity: 0.5; }
  }

  @media (prefers-reduced-motion: reduce) {
    .marquee.small span,
    .stars,
    .screen img,
    .press,
    .coin-door span,
    .booth-sign span {
      animation: none;
    }

    .marquee.small span {
      padding-left: 0;
    }
  }
</style>
