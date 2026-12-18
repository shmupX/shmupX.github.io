<script>
  // Genius Avenue: a CSS-3D street with two buildings, Dreamweaver Studio and
  // Codemonkey Games, each with a billboard on its roof, and a street sign on
  // the corner.
  //
  // The technique is LP-OS's warehouse (thirsty.store), itself the classic
  // CSS-perspective "town" build: a .stage with perspective, a .wrapper that
  // tilts and orbits the whole scene, and a .ground plane laid flat with
  // rotateX(90deg). Everything on the ground stands up by turning
  // rotateX(-90deg) around its own bottom edge, and billboards turn a further
  // rotateY(-orbit) so they always face the camera. The camera is a handful of
  // CSS variables on .wrapper; moving it is one CSS transition. No canvas, no
  // WebGL: every wall, window and sign is a div.
  //
  // Drag to look around, wheel (or the +/- keys) to zoom, 1-4 or the
  // buttons for the views. ?view=dreamweaver|codemonkey|fight|digi opens on one.
  //
  // Arcade.svelte stands the arcade cabinets in front of both stores (tap one
  // to play it, full size, in front of the cabinet); DigiWalk.svelte puts
  // Digi Daniel and his 2026 highlights on the near sidewalk. FightCabs.svelte
  // stands MORTAL MONDAY (Agent Hazey's attract mode) and MONKEY KOMBAT on the
  // sidewalk in front of Codemonkey Games (?view=fight).
  // Studio.svelte lights a window on the Codemonkey Games building with a
  // computer whose monitor shows easierbycode.com/resume; tap it to open the
  // page full screen.
  import { onMount } from "svelte";
  import Box from "./Box.svelte";
  import DemoBox from "./DemoBox.svelte";
  import GameSelect from "./GameSelect.svelte";
  import Arcade from "./Arcade.svelte";
  import DigiWalk from "./DigiWalk.svelte";
  import FightCabs from "./FightCabs.svelte";
  import Studio from "./Studio.svelte";
  import { site } from "./site.js";

  const GROUND_W = 960;
  const GROUND_H = 600;

  // fx/fy: the ground point the camera pivots on. rx tilt, ry orbit,
  // z zoom (positive = closer), y lift (positive shows more of the sky).
  const VIEWS = {
    street: {
      label: "Genius Avenue",
      cam: { fx: 480, fy: 330, rx: -20, ry: -16, z: -240, y: 150 },
    },
    dreamweaver: {
      label: "Dreamweaver Studio",
      cam: { fx: 200, fy: 252, rx: -22, ry: -8, z: 400, y: 70 },
    },
    codemonkey: {
      label: "Codemonkey Games",
      cam: { fx: 715, fy: 252, rx: -22, ry: 10, z: 470, y: 50 },
      href: site("/"),
      cta: "Enter codemonkey.games",
    },
    fight: {
      label: "Mortal Monday",
      cam: { fx: 626, fy: 290, rx: -10, ry: 4, z: 800, y: -110 },
    },
    digi: {
      label: "Digi Daniel 2026",
      cam: { fx: 440, fy: 468, rx: -16, ry: 0, z: 420, y: 0 },
    },
  };
  const ORDER = ["street", "dreamweaver", "codemonkey", "fight", "digi"];

  const asked = new URLSearchParams(location.search).get("view") ?? "";
  const first = Object.hasOwn(VIEWS, asked) ? asked : "street";

  let view = $state(first);
  // On a tall, narrow screen the whole scene shrinks to fit the width, so
  // the close-up views move the camera nearer to keep the cabinets and the
  // highlight tokens big enough to tap.
  function viewCam(name) {
    const c = { ...VIEWS[name].cam };
    if (name !== "street" && innerHeight > innerWidth * 1.2) c.z += 280;
    return c;
  }

  let cam = $state(viewCam(first));
  let dragging = $state(false);
  let fit = $state(1);
  let touched = $state(false);

  const current = $derived(VIEWS[view]);

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function go(name) {
    if (!Object.hasOwn(VIEWS, name)) return;
    view = name;
    cam = viewCam(name);
    const url = new URL(location.href);
    if (name === "street") url.searchParams.delete("view");
    else url.searchParams.set("view", name);
    history.replaceState(null, "", url);
  }

  // Drag to orbit/tilt. A press that moves under 6px is a click, so the
  // buildings and billboards can still be tapped to fly to them.
  let start = null;
  let moved = false;

  function onDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest?.(".hud, .cabinet-play, .desk-play")) return;
    start = { x: e.clientX, y: e.clientY, rx: cam.rx, ry: cam.ry };
    moved = false;
  }

  function onMove(e) {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < 6) return;
    if (!moved) {
      moved = true;
      dragging = true;
      touched = true;
    }
    cam.ry = clamp(start.ry + dx * 0.25, -70, 70);
    cam.rx = clamp(start.rx - dy * 0.2, -70, -2);
  }

  function onUp() {
    start = null;
    dragging = false;
  }

  function pick(name) {
    if (moved) return;
    go(name);
  }

  function zoom(by) {
    cam.z = clamp(cam.z + by, -700, 800);
    touched = true;
  }

  function onWheel(e) {
    e.preventDefault();
    zoom(-e.deltaY * 0.6);
  }

  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (playing) {
      if (e.key !== "Escape") return;
      if (playing.multi && multiGame) multiGame = null;
      else leaveCabinet();
      return;
    }
    const n = Number(e.key);
    if (n >= 1 && n <= ORDER.length) go(ORDER[n - 1]);
    else if (e.key === "ArrowLeft") cam.ry = clamp(cam.ry + 6, -70, 70);
    else if (e.key === "ArrowRight") cam.ry = clamp(cam.ry - 6, -70, 70);
    else if (e.key === "ArrowUp") cam.rx = clamp(cam.rx - 4, -70, -2);
    else if (e.key === "ArrowDown") cam.rx = clamp(cam.rx + 4, -70, -2);
    else if (e.key === "+" || e.key === "=") zoom(60);
    else if (e.key === "-" || e.key === "_") zoom(-60);
    else return;
    e.preventDefault();
  }

  // ---- arcade cabinets ------------------------------------------------------
  // Tapping a cabinet flies the camera up to its screen, then opens the game
  // itself, full size, in a bezel in front of it.
  let playing = $state(null);
  // The Demo Box: the game picked from its game select, if one is running.
  let multiGame = $state(null);
  let hovered = $state(null);
  let frameEl = $state(null);
  let found = $state(0);
  let playTimer = 0;

  const isWide = (c) => c?.wide;

  // The studio computer opens its page over the whole window; where the
  // browser allows it, one more tap makes that real full screen.
  let deskEl = $state(null);
  const canFullscreen = typeof document !== "undefined" && !!document.fullscreenEnabled;

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else deskEl?.requestFullscreen?.().catch(() => {});
  }

  function playCabinet(c, f) {
    clearTimeout(playTimer);
    multiGame = null;
    touched = true;
    view = c.view ?? (c.id === "dreamweaver" ? "dreamweaver" : "codemonkey");
    cam = f.cam ?? { fx: f.fx, fy: f.fy, rx: -6, ry: 0, z: 700, y: -20 };
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    playTimer = setTimeout(() => (playing = c), reduced ? 0 : 950);
  }

  function leaveCabinet() {
    clearTimeout(playTimer);
    const back = playing?.view ?? (playing?.id === "dreamweaver" ? "dreamweaver" : "codemonkey");
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    multiGame = null;
    playing = null;
    go(back);
  }

  $effect(() => {
    // Keys go to the game once it has loaded.
    frameEl?.addEventListener("load", () => frameEl?.focus(), { once: true });
  });

  // The scene is built at desktop size and scaled to the window.
  function refit() {
    fit = clamp(Math.min(innerWidth / 1200, innerHeight / 760), 0.3, 1.25);
  }

  let stageEl = $state(null);

  onMount(() => {
    refit();
    addEventListener("resize", refit);
    // Not passive, so the wheel zooms the street instead of scrolling.
    stageEl?.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      removeEventListener("resize", refit);
      stageEl?.removeEventListener("wheel", onWheel);
    };
  });

  // Street furniture.
  const LAMPS = [
    { x: 40, y: 290 },
    { x: 478, y: 290 },
    { x: 920, y: 290 },
    { x: 220, y: 446 },
    { x: 740, y: 446 },
  ];
  const TREES = [
    { x: 120, y: 540 },
    { x: 330, y: 560 },
    { x: 640, y: 550 },
    { x: 860, y: 535 },
  ];
  const CARS = [
    { lane: 322, dir: -1, color: "#ff5b66", dur: 14, delay: 0 },
    { lane: 322, dir: -1, color: "#f5f7f9", dur: 14, delay: -7.5 },
    { lane: 392, dir: 1, color: "#49c2ff", dur: 11, delay: -2 },
    { lane: 392, dir: 1, color: "#f6ff4a", dur: 11, delay: -8 },
  ];
</script>

<svelte:window
  onpointermove={onMove}
  onpointerup={onUp}
  onpointercancel={onUp}
  onkeydown={onKey}
/>

<main
  class="stage"
  class:dragging
  bind:this={stageEl}
  onpointerdown={onDown}
>
  <div class="sky" aria-hidden="true">
    <div class="moon"></div>
  </div>

  <div
    class="wrapper"
    style:--cam-rx="{cam.rx}deg"
    style:--cam-ry="{cam.ry}deg"
    style:--cam-z="{cam.z}px"
    style:--cam-y="{cam.y}px"
    style:--fit={fit}
  >
    <div
      class="ground"
      style:width="{GROUND_W}px"
      style:height="{GROUND_H}px"
      style:--pan-x="{GROUND_W / 2 - cam.fx}px"
      style:--pan-y="{GROUND_H / 2 - cam.fy}px"
    >
      <!-- Flat paint: lots, sidewalks, the avenue, its lines and crossing -->
      <div class="lot back-lot"></div>
      <div class="lot front-lot"></div>
      <div class="sidewalk far-walk"></div>
      <div class="sidewalk near-walk"></div>
      <div class="avenue"></div>
      <div class="center-line"></div>
      <div class="crosswalk"></div>
      <div class="avenue-name">GENIUS AVE</div>

      <!-- Light pools under the street lamps -->
      {#each LAMPS as l}
        <div class="pool" style:transform="translate({l.x - 60}px, {l.y - 60}px)"></div>
      {/each}

      <!-- Dreamweaver Studio -->
      <button
        class="building"
        aria-label="Dreamweaver Studio"
        onclick={() => pick("dreamweaver")}
      >
        <Box
          x={90}
          y={110}
          w={300}
          d={140}
          h={320}
          color="#3b2f86"
          top="#241c55"
          frontBg="var(--dw-glass)"
        >
          {#snippet front()}
            <div class="crown dw-crown"></div>
            <div class="entry dw-entry">
              <div class="canopy dw-canopy"></div>
              <div class="doors"></div>
            </div>
          {/snippet}
        </Box>
      </button>
      <button
        class="billboard bb dw-board"
        aria-label="Dreamweaver Studio billboard"
        onclick={() => pick("dreamweaver")}
        style:transform="translate3d({240 - 140}px, {180 - 124}px, 320px)
        rotateX(-90deg) rotateY(calc(var(--cam-ry) * -1))"
      >
        <span class="board">
          <span class="board-big">DREAMWEAVER</span>
          <span class="board-small">STUDIO</span>
        </span>
        <span class="legs"></span>
      </button>

      <!-- Codemonkey Games -->
      <button
        class="building"
        aria-label="Codemonkey Games"
        onclick={() => pick("codemonkey")}
      >
        <Box
          x={570}
          y={120}
          w={290}
          d={130}
          h={250}
          color="#1f6b3a"
          top="#14472a"
          frontBg="var(--cm-glass)"
        >
          {#snippet front()}
            <div class="crown cm-crown"></div>
            <div class="entry cm-entry">
              <div class="canopy cm-canopy"></div>
              <div class="arcade-glass"></div>
              <div class="doors"></div>
            </div>
          {/snippet}
        </Box>
      </button>
      <button
        class="billboard bb cm-board"
        aria-label="Codemonkey Games billboard"
        onclick={() => pick("codemonkey")}
        style:transform="translate3d({715 - 140}px, {185 - 124}px, 250px)
        rotateX(-90deg) rotateY(calc(var(--cam-ry) * -1))"
      >
        <span class="board">
          <span class="board-big">CODEMONKEY</span>
          <span class="board-small">GAMES</span>
        </span>
        <span class="legs"></span>
      </button>

      <!-- The street sign on the corner -->
      <div class="sign" style:transform="translate3d({350 - 3}px, {462 - 150}px, 0)
        rotateX(-90deg)">
        <span class="pole"></span>
        <span class="pole turned"></span>
        <span class="blade">
          <span class="blade-name">GENIUS</span>
          <span class="blade-suffix">AVENUE</span>
        </span>
        <span class="finial"></span>
      </div>

      <!-- Street lamps -->
      {#each LAMPS as l}
        <div class="lamp" style:transform="translate3d({l.x - 2}px, {l.y - 96}px, 0)
          rotateX(-90deg)">
          <span class="pole"></span>
          <span class="pole turned"></span>
        </div>
        <div class="bulb bb" style:transform="translate3d({l.x - 9}px, {l.y - 18}px, 92px)
          rotateX(-90deg) rotateY(calc(var(--cam-ry) * -1))"></div>
      {/each}

      <!-- Trees on the near lot -->
      {#each TREES as t}
        <div class="tree bb" style:transform="translate3d({t.x - 28}px, {t.y - 78}px, 0)
          rotateX(-90deg) rotateY(calc(var(--cam-ry) * -1))">
          <span class="crown-leaves"></span>
          <span class="trunk"></span>
        </div>
      {/each}

      <!-- Arcade cabinets in front of both stores -->
      <Arcade guard={() => !moved} onplay={playCabinet} onhover={(c) => (hovered = c)} />

      <!-- MORTAL MONDAY and MONKEY KOMBAT on the sidewalk in front -->
      <FightCabs guard={() => !moved} onplay={playCabinet} onhover={(c) => (hovered = c)} />

      <!-- The studio window over the arcade: a computer showing the resume -->
      <DemoBox guard={() => !moved} onplay={playCabinet} onhover={(c) => (hovered = c)} />
      <Studio guard={() => !moved} onopen={playCabinet} onhover={(c) => (hovered = c)} />

      <!-- Digi Daniel and his 2026 highlights on the near sidewalk -->
      <DigiWalk
        guard={() => !moved}
        onfocus={() => view !== "digi" && go("digi")}
        bind:found
      />

      <!-- Traffic -->
      {#each CARS as c}
        <div
          class="car"
          class:west={c.dir < 0}
          style:--lane="{c.lane}px"
          style:animation-duration="{c.dur}s"
          style:animation-delay="{c.delay}s"
        >
          <Box x={0} y={0} z={4} w={58} d={26} h={14} color={c.color} />
          <Box
            x={c.dir < 0 ? 10 : 18}
            y={2}
            z={18}
            w={30}
            d={22}
            h={11}
            color="#1a2030"
            top={c.color}
          />
          <span class="lights" class:west={c.dir < 0}></span>
        </div>
      {/each}
    </div>
  </div>

  <nav class="hud views" aria-label="Views">
    {#each ORDER as name, i}
      <button
        class:on={view === name}
        onclick={() => go(name)}
        title="Key {i + 1}"
      >
        {VIEWS[name].label}
      </button>
    {/each}
  </nav>

  <div class="hud caption" aria-live="polite">
    {#if hovered}
      <span class="caption-name">{hovered.title}</span>
      <span class="caption-sub">{hovered.sub} · {hovered.verb ?? "tap to play"}</span>
    {:else}
      <span class="caption-name">{current.label}</span>
      {#if view === "digi"}
        <span class="caption-sub">{found}/6 highlights · tap a token</span>
      {/if}
      {#if current.href}
        <a class="caption-cta" href={current.href}>{current.cta} ›</a>
      {/if}
    {/if}
  </div>

  {#if playing?.full}
    <!-- The studio computer's page, full screen in a frame -->
    <div class="desk-play" bind:this={deskEl} style:--tone={playing.tone} role="dialog"
      aria-label={playing.title}>
      <div class="desk-bar">
        <span class="desk-title">{playing.sub}</span>
        {#if canFullscreen}
          <button class="quiet" onclick={toggleFullscreen}>Full screen ⛶</button>
        {/if}
        <a href={playing.url} target="_blank" rel="noopener">Open full page ↗</a>
        <button onclick={leaveCabinet}>Back to the street · Esc</button>
      </div>
      <iframe
        bind:this={frameEl}
        src={playing.url}
        title={playing.title}
        allow="fullscreen"
      ></iframe>
    </div>
  {:else if playing}
    <div class="cabinet-play" style:--tone={playing.tone} role="dialog"
      aria-label="{playing.title} cabinet">
      <div class="bezel" class:wide={isWide(playing)}>
        <div class="bezel-marquee" class:multi={playing.multi}>
          {multiGame ? `${playing.title.split(" · ")[0]} · ${multiGame.title}` : playing.title}
        </div>
        <div class="bezel-screen">
          {#if playing.multi && !multiGame}
            <GameSelect games={playing.games} onstart={(g) => (multiGame = g)}
              onback={leaveCabinet} />
          {:else}
            {@const now = multiGame ?? playing}
            <iframe
              bind:this={frameEl}
              src={now.url}
              title={now.title}
              allow="autoplay; fullscreen; gamepad"
            ></iframe>
          {/if}
        </div>
        <div class="bezel-bar">
          <span class="bezel-sub">{(multiGame ?? playing).sub}</span>
          {#if multiGame}
            <button class="quiet" onclick={() => (multiGame = null)}>◀ Game select · Esc</button>
          {/if}
          <a href={(multiGame ?? playing).url} target="_blank" rel="noopener">Open full page ↗</a>
          <button onclick={leaveCabinet}>Leave cabinet{multiGame ? "" : " · Esc"}</button>
        </div>
      </div>
    </div>
  {/if}

  {#if !touched}
    <div class="hud hint">Drag to look around</div>
  {/if}
</main>

<style>
  :global(html),
  :global(body) {
    margin: 0;
    height: 100%;
    overflow: hidden;
    background: #05060f;
    overscroll-behavior: none;
  }

  .stage {
    /* Facade glass. Mullions over warm and cool lit panes. */
    --dw-glass: repeating-linear-gradient(
        0deg,
        #1a1440 0 7px,
        transparent 7px 30px
      ),
      repeating-linear-gradient(90deg, #1a1440 0 7px, transparent 7px 28px),
      linear-gradient(
        160deg,
        #ffe3a3 0%,
        #9a8cff 35%,
        #4ad2ff 62%,
        #c98bff 100%
      );
    --cm-glass: repeating-linear-gradient(
        0deg,
        #0f2d1a 0 9px,
        transparent 9px 34px
      ),
      repeating-linear-gradient(90deg, #0f2d1a 0 9px, transparent 9px 32px),
      linear-gradient(
        200deg,
        #fff2b0 0%,
        #8dffa2 40%,
        oklch(0.86 0.22 130) 70%,
        #2f8f52 100%
      );

    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    perspective: 1400px;
    perspective-origin: 50% 40%;
    cursor: grab;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    font-family: var(--font-display);
    color: #fff;
  }

  .stage.dragging {
    cursor: grabbing;
  }

  /* --------------------------------------------------------------- sky -- */

  .sky {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background:
      radial-gradient(1.5px 1.5px at 8% 14%, #fff 50%, transparent 51%),
      radial-gradient(1px 1px at 22% 6%, #ffffffb0 50%, transparent 51%),
      radial-gradient(1px 1px at 37% 19%, #ffffffa0 50%, transparent 51%),
      radial-gradient(1.5px 1.5px at 49% 8%, #ffffffd0 50%, transparent 51%),
      radial-gradient(1px 1px at 63% 16%, #ffffff90 50%, transparent 51%),
      radial-gradient(1px 1px at 86% 11%, #ffffffb0 50%, transparent 51%),
      radial-gradient(1.5px 1.5px at 94% 24%, #ffffff90 50%, transparent 51%),
      radial-gradient(120% 60% at 50% 100%, #6a2a7a 0%, transparent 60%),
      linear-gradient(#05060f 0%, #0d1033 38%, #251a52 64%, #3e1f5e 100%);
  }

  .moon {
    position: absolute;
    top: 9%;
    right: 12%;
    width: 64px;
    height: 64px;
    border-radius: 50%;
    background: radial-gradient(circle at 38% 36%, #fffbe8, #e9e2c4 60%, #cfc6a2);
    box-shadow: 0 0 40px 8px #fff6c955;
  }

  /* ---------------------------------------------------------- 3D rig -- */

  .wrapper {
    transform-style: preserve-3d;
    transform: translate3d(0, var(--cam-y), var(--cam-z)) scale(var(--fit))
      rotateX(var(--cam-rx)) rotateY(var(--cam-ry));
    transition: transform 1.1s cubic-bezier(0.22, 0.8, 0.24, 1);
  }

  .ground {
    position: relative;
    transform-style: preserve-3d;
    transform: rotateX(90deg) translate3d(var(--pan-x), var(--pan-y), 0);
    transition: transform 1.1s cubic-bezier(0.22, 0.8, 0.24, 1);
    background: #121320;
    box-shadow: 0 0 120px 40px #000a;
  }

  .dragging .wrapper,
  .dragging .ground {
    transition: none;
  }

  .ground > :global(*) {
    position: absolute;
    left: 0;
    top: 0;
    transform-style: preserve-3d;
  }

  /* Anything that stands up pivots on its bottom edge. */
  .billboard,
  .sign,
  .lamp,
  .bulb,
  .tree {
    transform-origin: 50% 100%;
  }

  button {
    font: inherit;
    color: inherit;
  }

  .building {
    all: unset;
    position: absolute;
    left: 0;
    top: 0;
    transform-style: preserve-3d;
    cursor: pointer;
  }

  /* -------------------------------------------------------- flat paint -- */

  .lot {
    width: 960px;
  }

  .back-lot {
    height: 262px;
    background:
      repeating-linear-gradient(0deg, transparent 0 47px, #ffffff0d 47px 48px),
      repeating-linear-gradient(90deg, transparent 0 47px, #ffffff0d 47px 48px),
      #1a1b2b;
  }

  .front-lot {
    height: 116px;
    transform: translate(0, 484px);
    background:
      radial-gradient(circle at 20% 40%, #2c5a3a 0 30%, transparent 60%),
      radial-gradient(circle at 70% 60%, #2c5a3a 0 25%, transparent 55%),
      #213f2c;
  }

  .sidewalk {
    width: 960px;
    height: 40px;
    background:
      repeating-linear-gradient(90deg, transparent 0 39px, #00000040 39px 40px),
      #6b6f80;
    border-color: #a4a8b8;
    border-style: solid;
    border-width: 0;
  }

  .far-walk {
    transform: translate(0, 262px);
    border-bottom-width: 4px;
  }

  .near-walk {
    transform: translate(0, 440px);
    border-top-width: 4px;
  }

  .avenue {
    width: 960px;
    height: 134px;
    transform: translate(0, 306px);
    background:
      radial-gradient(ellipse at 50% 50%, #ffffff08, transparent 70%),
      #262836;
  }

  .center-line {
    width: 960px;
    height: 6px;
    transform: translate(0, 370px);
    background: repeating-linear-gradient(
      90deg,
      #f5c84a 0 34px,
      transparent 34px 60px
    );
    opacity: 0.9;
  }

  .crosswalk {
    width: 64px;
    height: 134px;
    transform: translate(446px, 306px);
    background: repeating-linear-gradient(
      0deg,
      transparent 0 8px,
      #e9ecf2d0 8px 20px
    );
  }

  .avenue-name {
    font-family: var(--font-display);
    font-size: 26px;
    font-weight: 900;
    letter-spacing: 0.4em;
    color: #ffffff26;
    white-space: nowrap;
    transform: translate(612px, 395px);
  }

  .pool {
    width: 120px;
    height: 120px;
    border-radius: 50%;
    background: radial-gradient(circle, #ffd88a44 0%, #ffd88a14 45%, transparent 70%);
  }

  /* --------------------------------------------------------- buildings -- */

  .crown {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: 14px;
  }

  .dw-crown {
    background: linear-gradient(90deg, #ff6ad5, #8a7bff, #4ad2ff);
    box-shadow: 0 0 18px #c98bff;
  }

  .cm-crown {
    background: oklch(0.86 0.22 130);
    box-shadow: 0 0 18px oklch(0.78 0.26 130);
    animation: neon 5s steps(1) infinite;
  }

  .entry {
    position: absolute;
    bottom: 0;
    left: 50%;
    transform: translateX(-50%);
  }

  .dw-entry {
    width: 110px;
    height: 58px;
  }

  .cm-entry {
    width: 200px;
    height: 54px;
  }

  .canopy {
    position: absolute;
    left: -8px;
    right: -8px;
    top: 0;
    height: 10px;
  }

  .dw-canopy {
    background: #ff6ad5;
    box-shadow: 0 0 14px #ff6ad5;
  }

  .cm-canopy {
    background: repeating-linear-gradient(
      90deg,
      oklch(0.86 0.22 130) 0 16px,
      #f5f7f9 16px 32px
    );
  }

  .arcade-glass {
    position: absolute;
    left: 0;
    right: 0;
    top: 10px;
    bottom: 0;
    background: linear-gradient(#f6ff4a55, #49c2ff40);
    box-shadow: inset 0 0 18px #f6ff4a99;
  }

  .doors {
    position: absolute;
    left: 50%;
    bottom: 0;
    width: 40px;
    height: 40px;
    transform: translateX(-50%);
    background:
      linear-gradient(90deg, transparent 49%, #0008 49% 51%, transparent 51%),
      #fff3c8;
    box-shadow: 0 0 16px #fff3c8;
  }

  /* -------------------------------------------------------- billboards -- */

  .billboard {
    all: unset;
    position: absolute;
    left: 0;
    top: 0;
    width: 280px;
    height: 124px;
    display: flex;
    flex-direction: column;
    align-items: center;
    cursor: pointer;
    transform-origin: 50% 100%;
    transform-style: preserve-3d;
  }

  .board {
    box-sizing: border-box;
    width: 280px;
    height: 88px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    border-radius: 6px;
    font-family: var(--font-display);
    line-height: 1;
  }

  .board-big {
    font-size: 30px;
    font-weight: 900;
    letter-spacing: 0.06em;
  }

  .board-small {
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.6em;
    margin-right: -0.6em;
  }

  .legs {
    width: 200px;
    height: 36px;
    background:
      linear-gradient(90deg, transparent 10%, #555a6e 10% 14%, transparent 14%
      86%, #555a6e 86% 90%, transparent 90%),
      linear-gradient(transparent 46%, #3d4152 46% 54%, transparent 54%);
  }

  .dw-board .board {
    background: linear-gradient(135deg, #140f33, #241a5a);
    border: 3px solid #c98bff;
    box-shadow: 0 0 22px #c98bffaa, inset 0 0 18px #4ad2ff55;
  }

  .dw-board .board-big {
    background: linear-gradient(90deg, #ff6ad5, #9a8cff 50%, #4ad2ff);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    filter: drop-shadow(0 0 6px #c98bff);
  }

  .dw-board .board-small {
    color: #e6ddff;
  }

  .cm-board .board {
    background: #071209;
    border: 3px solid oklch(0.86 0.22 130);
    box-shadow: 0 0 22px oklch(0.78 0.26 130 / 0.7),
      inset 0 0 18px oklch(0.4 0.18 130 / 0.6);
  }

  .cm-board .board-big {
    color: oklch(0.92 0.2 130);
    text-shadow: 0 0 8px oklch(0.78 0.26 130), 0 0 18px oklch(0.78 0.26 130);
    animation: neon 5s steps(1) infinite;
  }

  .cm-board .board-small {
    color: #f6ff4a;
    text-shadow: 0 0 8px #f6ff4a;
  }

  @keyframes neon {
    0%,
    100% {
      opacity: 1;
    }
    82% {
      opacity: 0.55;
    }
    84% {
      opacity: 1;
    }
    86% {
      opacity: 0.6;
    }
    88% {
      opacity: 1;
    }
  }

  /* ------------------------------------------------------- street sign -- */

  .sign {
    width: 6px;
    height: 150px;
  }

  .pole {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 6px;
    height: 100%;
    background: linear-gradient(90deg, #8a90a3, #c9cedb 45%, #6e7386);
  }

  .lamp .pole {
    width: 4px;
  }

  .pole.turned {
    transform: rotateY(90deg);
  }

  .blade {
    position: absolute;
    top: 6px;
    left: 50%;
    width: 196px;
    height: 38px;
    transform: translate3d(-50%, 0, 4px);
    box-sizing: border-box;
    display: flex;
    align-items: baseline;
    justify-content: center;
    gap: 8px;
    padding-top: 7px;
    border: 2px solid #f5f7f9;
    border-radius: 5px;
    outline: 3px solid #0d6b3a;
    background: #0d6b3a;
    box-shadow: 0 4px 0 #0007;
    color: #f5f7f9;
    font-family: "Arial Narrow", "Helvetica Neue", Arial, sans-serif;
    font-weight: 700;
    line-height: 1;
    white-space: nowrap;
  }

  .blade-name {
    font-size: 23px;
    letter-spacing: 0.04em;
  }

  .blade-suffix {
    font-size: 13px;
    letter-spacing: 0.08em;
  }

  .finial {
    position: absolute;
    top: -6px;
    left: -1px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #c9cedb;
  }

  /* ----------------------------------------------- lamps, trees, cars -- */

  .lamp {
    width: 4px;
    height: 96px;
  }

  .bulb {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: radial-gradient(circle, #fffbe8, #ffd88a 60%);
    box-shadow: 0 0 18px 6px #ffd88a99;
  }

  .tree {
    width: 56px;
    height: 78px;
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .crown-leaves {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, #4f9b5f, #23502f 70%);
  }

  .trunk {
    width: 8px;
    height: 22px;
    background: #4a3426;
  }

  .car {
    transform-style: preserve-3d;
    animation: drive-east linear infinite;
  }

  .car.west {
    animation-name: drive-west;
  }

  @keyframes drive-east {
    from {
      transform: translate3d(-120px, var(--lane), 0);
    }
    to {
      transform: translate3d(1020px, var(--lane), 0);
    }
  }

  @keyframes drive-west {
    from {
      transform: translate3d(1020px, var(--lane), 0);
    }
    to {
      transform: translate3d(-120px, var(--lane), 0);
    }
  }

  /* Headlight beams, flat on the road ahead of the car. */
  .lights {
    position: absolute;
    left: 58px;
    top: -6px;
    width: 70px;
    height: 38px;
    background: radial-gradient(ellipse at 0% 50%, #fff6c966, transparent 70%);
  }

  .lights.west {
    left: -70px;
    background: radial-gradient(ellipse at 100% 50%, #fff6c966, transparent 70%);
  }

  /* -------------------------------------------------------------- HUD -- */

  .hud {
    position: absolute;
    z-index: 2;
  }

  .views {
    top: max(14px, env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
    width: max-content;
    max-width: calc(100vw - 24px);
  }

  .views button {
    appearance: none;
    border: 1px solid #ffffff40;
    background: #0b0d1fcc;
    color: #e9e6ff;
    padding: 8px 14px;
    border-radius: 999px;
    font-family: var(--font-display);
    font-size: var(--t-small, 12px);
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    cursor: pointer;
    backdrop-filter: blur(6px);
  }

  .views button.on {
    background: var(--select, #f6ff4a);
    border-color: var(--select, #f6ff4a);
    color: var(--select-ink, #0e0e02);
  }

  .caption {
    left: 50%;
    bottom: max(18px, env(safe-area-inset-bottom));
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    pointer-events: none;
    text-align: center;
  }

  .caption-name {
    font-size: var(--t-title, 28px);
    font-weight: 900;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    text-shadow: 0 2px 16px #000, 0 0 24px #c98bff88;
  }

  .caption-cta {
    pointer-events: auto;
    font-family: var(--font-mono);
    font-size: var(--t-body, 15px);
    color: var(--select, #f6ff4a);
    text-decoration: none;
    padding: 6px 12px;
    border: 1px solid currentColor;
    border-radius: 999px;
    background: #000a;
  }

  .hint {
    right: 16px;
    bottom: max(16px, env(safe-area-inset-bottom));
    font-family: var(--font-mono);
    font-size: var(--t-micro, 11px);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #ffffff99;
    pointer-events: none;
  }

  .caption-sub {
    font-family: var(--font-mono);
    font-size: var(--t-micro, 11px);
    letter-spacing: 0.08em;
    color: #ffffffb0;
  }

  /* ------------------------------------------------- playing a cabinet -- */

  .cabinet-play {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: grid;
    place-items: center;
    background: radial-gradient(circle at 50% 45%, #05060f66, #05060fd0);
    cursor: auto;
    animation: dim-in 0.35s ease-out both;
  }

  .bezel {
    --h: min(78dvh, 760px);
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border-radius: 14px 14px 8px 8px;
    border: 3px solid var(--tone);
    background: linear-gradient(#1b1e2e, #0c0e18);
    box-shadow: 0 0 40px color-mix(in oklab, var(--tone) 60%, transparent),
      inset 0 0 24px #000;
    transform-origin: 50% 60%;
    animation: cab-open 0.5s cubic-bezier(0.2, 1.3, 0.35, 1) both;
  }

  .bezel-marquee {
    text-align: center;
    padding: 6px 12px;
    border-radius: 6px;
    background: linear-gradient(var(--tone), color-mix(in oklab, var(--tone) 60%, black));
    color: #05060f;
    font-size: clamp(14px, 2.4vw, 22px);
    font-weight: 900;
    letter-spacing: 0.12em;
    box-shadow: 0 0 18px var(--tone);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bezel-screen {
    position: relative;
    height: var(--h);
    aspect-ratio: 9 / 16;
    max-width: 92vw;
    border-radius: 8px;
    overflow: hidden;
    background: #000;
    box-shadow: inset 0 0 0 2px #000, 0 0 0 2px #2a2e44;
  }

  .bezel.wide .bezel-screen {
    height: auto;
    width: min(92vw, 1180px, calc(var(--h) * 1.6));
    aspect-ratio: 16 / 10;
  }

  .bezel-screen iframe {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    background: #000;
  }

  .bezel-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    font-family: var(--font-mono);
    font-size: var(--t-micro, 12px);
  }

  .bezel-sub {
    flex: 1;
    color: #ffffffa0;
    letter-spacing: 0.06em;
  }

  .bezel-bar a,
  .bezel-bar button {
    all: unset;
    cursor: pointer;
    padding: 6px 12px;
    border-radius: 999px;
    border: 1px solid var(--select, #f6ff4a);
    color: var(--select, #f6ff4a);
    font-family: var(--font-mono);
    font-size: var(--t-micro, 12px);
  }

  .bezel-bar button {
    background: var(--select, #f6ff4a);
    color: #05060f;
  }

  .bezel-bar button.quiet {
    background: none;
    color: var(--select, #f6ff4a);
  }

  /* The Demo Box's marquee runs the rainbow. */
  .bezel-marquee.multi {
    background: linear-gradient(90deg, #ff5bd6, #ffe14d 30%, #5bff9b 55%, #39d7ff 80%, #8f7bff);
    box-shadow: 0 0 18px #ff5bd6aa;
  }

  /* -------------------------------------------- the studio computer, open -- */

  .desk-play {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    background: #05060f;
    animation: dim-in 0.35s ease-out both;
  }

  .desk-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    padding: 8px 10px;
    padding-top: max(8px, env(safe-area-inset-top));
    border-bottom: 2px solid var(--tone);
    background: linear-gradient(#1b1e2e, #0c0e18);
    font-family: var(--font-mono);
    font-size: var(--t-micro, 12px);
  }

  .desk-title {
    flex: 1;
    min-width: 0;
    color: var(--tone);
    letter-spacing: 0.06em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .desk-bar a,
  .desk-bar button {
    all: unset;
    cursor: pointer;
    padding: 6px 12px;
    border-radius: 999px;
    border: 1px solid var(--select, #f6ff4a);
    color: var(--select, #f6ff4a);
    font-family: var(--font-mono);
    font-size: var(--t-micro, 12px);
    white-space: nowrap;
  }

  .desk-bar button:not(.quiet) {
    background: var(--select, #f6ff4a);
    color: #05060f;
  }

  .desk-play iframe {
    flex: 1;
    width: 100%;
    border: 0;
    background: #fff;
    animation: cab-open 0.45s cubic-bezier(0.2, 1.2, 0.35, 1) both;
  }

  @keyframes cab-open {
    from {
      transform: scale(0.25) translateY(10%);
      opacity: 0;
    }
    to {
      transform: none;
      opacity: 1;
    }
  }

  @keyframes dim-in {
    from {
      opacity: 0;
    }
  }

  @media (max-width: 640px) {
    .hint {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .bezel,
    .cabinet-play,
    .desk-play,
    .desk-play iframe {
      animation: none;
    }

    .wrapper,
    .ground {
      transition: none;
    }

    .car,
    .cm-crown,
    .cm-board .board-big {
      animation: none;
    }
  }
</style>
