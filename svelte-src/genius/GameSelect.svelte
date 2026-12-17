<script>
  // The Demo Box's game select, in the style of a multi-game arcade cabinet:
  // a list on the left with a highlight bar, the chosen game's card on the
  // right, and START to play. Works with the arrow keys and Enter, a gamepad
  // (d-pad or stick, A or Start), or taps (tap a row to pick it, tap it again
  // or START to play). Escape and B belong to App.svelte, which leaves the
  // cabinet.
  import { onMount, tick } from "svelte";

  let { games = [], onstart = () => {}, onback = () => {} } = $props();

  const KEY = "genius-demobox-last";
  let sel = $state(0);
  let listEl = $state(null);
  let flash = $state(false);

  const game = $derived(games[sel] ?? games[0]);

  // Short beeps on move and start, made on the spot (no sound files).
  let ac = null;
  function beep(freq, len = 0.05, vol = 0.04) {
    try {
      ac ??= new AudioContext();
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "square";
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + len);
      o.connect(g).connect(ac.destination);
      o.start();
      o.stop(ac.currentTime + len);
    } catch {
      // No sound is fine.
    }
  }

  async function move(by) {
    if (!games.length) return;
    sel = (sel + by + games.length) % games.length;
    beep(by > 0 ? 660 : 590);
    await tick();
    listEl?.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }

  function start() {
    if (!game || flash) return;
    try { localStorage.setItem(KEY, game.id); } catch { /* private mode */ }
    flash = true;
    beep(880, 0.09, 0.05);
    setTimeout(() => beep(1320, 0.18, 0.05), 90);
    setTimeout(() => onstart(game), 420);
  }

  function pick(i) {
    if (i === sel) start();
    else move(i - sel);
  }

  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (k === "ArrowDown" || k === "s") move(1);
    else if (k === "ArrowUp" || k === "w") move(-1);
    else if (k === "ArrowRight" || k === "PageDown") move(Math.min(5, games.length - 1 - sel) || 1);
    else if (k === "ArrowLeft" || k === "PageUp") move(-Math.min(5, sel) || -1);
    else if (k === "Enter" || k === " " || k === "z" || k === "1") start();
    else return;
    e.preventDefault();
  }

  // Gamepads: read once a frame while the select is open, acting on presses
  // (and on the stick crossing halfway), with a repeat when held.
  onMount(() => {
    try {
      const last = localStorage.getItem(KEY);
      const i = games.findIndex((g) => g.id === last);
      if (i >= 0) sel = i;
    } catch { /* private mode */ }
    tick().then(() => listEl?.querySelector(".on")?.scrollIntoView({ block: "nearest" }));

    let raf = 0;
    const was = {};
    let heldDir = 0;
    let nextRepeat = 0;
    function poll(t) {
      raf = requestAnimationFrame(poll);
      const pads = navigator.getGamepads?.() ?? [];
      let dir = 0;
      let a = false;
      let b = false;
      for (const p of pads) {
        if (!p) continue;
        const btn = (n) => !!p.buttons[n]?.pressed;
        const y = p.axes[1] ?? 0;
        if (btn(12) || y < -0.5) dir = -1;
        if (btn(13) || y > 0.5) dir = 1;
        a ||= btn(0) || btn(9);
        b ||= btn(1) || btn(8);
      }
      if (dir && (dir !== heldDir || t > nextRepeat)) {
        move(dir);
        nextRepeat = t + (dir !== heldDir ? 380 : 110);
      }
      heldDir = dir;
      if (a && !was.a) start();
      if (b && !was.b) onback();
      was.a = a;
      was.b = b;
    }
    raf = requestAnimationFrame(poll);
    return () => {
      cancelAnimationFrame(raf);
      ac?.close?.().catch(() => {});
    };
  });
</script>

<svelte:window onkeydown={onKey} />

<div class="frame">
<div class="select" class:flash style:--tone={game?.tone}>
  <header>
    <span class="brand">DEMO BOX</span>
    <span class="what">SELECT GAME</span>
    <span class="count">{games.length} GAMES · FREE PLAY</span>
  </header>

  <ol class="list" bind:this={listEl} aria-label="Games">
    {#each games as g, i (g.id)}
      <li>
        <button class:on={i === sel} style:--tone={g.tone} onclick={() => pick(i)}
          aria-current={i === sel ? "true" : undefined}>
          <i>{String(g.n).padStart(2, "0")}</i>
          <span>{g.title}</span>
        </button>
      </li>
    {/each}
  </ol>

  {#if game}
    <section class="card" aria-live="polite">
      <div class="art">
        <span class="grid"></span>
        {#key game.id}
          {#if game.icon}
            <img src={game.icon} alt="" />
          {:else}
            <span class="logo">{game.title}</span>
          {/if}
        {/key}
        <span class="scan"></span>
      </div>
      <div class="info">
        <span class="num">No. {String(game.n).padStart(2, "0")} / {String(games.length).padStart(2, "0")}</span>
        <h2>{game.title}</h2>
        <span class="addr">{game.sub}</span>
      </div>
      <button class="go" onclick={start}>PRESS START</button>
    </section>
  {/if}

  <footer>
    <span><kbd>▲</kbd><kbd>▼</kbd> choose</span>
    <span><kbd>◀</kbd><kbd>▶</kbd> jump</span>
    <span><kbd>A</kbd>/<kbd>Enter</kbd> play</span>
    <span><kbd>B</kbd>/<kbd>Esc</kbd> leave</span>
  </footer>
</div>
</div>

<style>
  .frame {
    position: absolute;
    inset: 0;
    container-type: size;
  }

  .select {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    gap: 2.4cqh 2.4cqw;
    padding: 2.4cqh 2.4cqw;
    box-sizing: border-box;
    background:
      repeating-linear-gradient(135deg, #ffffff06 0 14px, transparent 14px 28px),
      radial-gradient(circle at 75% 40%, color-mix(in oklab, var(--tone) 22%, transparent), transparent 60%),
      linear-gradient(160deg, #150a2e, #05030c);
    color: #fff;
    font-family: var(--font-display);
    user-select: none;
  }

  header {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 2cqw;
    padding: 1cqh 2cqw;
    border-radius: 6px;
    background: linear-gradient(90deg, #ff5bd6, #ffe14d 30%, #5bff9b 55%, #39d7ff 80%, #8f7bff);
    background-size: 200% 100%;
    animation: rainbow 6s linear infinite;
    color: #0b0614;
    font-weight: 900;
  }

  .brand {
    font-size: clamp(12px, 4.6cqh, 30px);
    letter-spacing: 0.14em;
  }

  .what {
    flex: 1;
    text-align: center;
    font-size: clamp(10px, 3.4cqh, 22px);
    letter-spacing: 0.3em;
  }

  .count {
    font-family: var(--font-mono);
    font-size: clamp(9px, 2.4cqh, 15px);
  }

  .list {
    margin: 0;
    padding: 0.6cqh;
    list-style: none;
    overflow-y: auto;
    border-radius: 8px;
    background: #0008;
    box-shadow: inset 0 0 0 2px #ffffff14;
    scrollbar-width: thin;
  }

  .list button {
    all: unset;
    box-sizing: border-box;
    width: 100%;
    display: flex;
    align-items: baseline;
    gap: 1.6cqw;
    padding: 1.1cqh 1.4cqw;
    border-radius: 5px;
    cursor: pointer;
    font-size: clamp(11px, 3.6cqh, 24px);
    font-weight: 700;
    letter-spacing: 0.04em;
    color: color-mix(in oklab, var(--tone) 55%, white);
    white-space: nowrap;
  }

  .list button span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .list i {
    font-style: normal;
    font-family: var(--font-mono);
    font-size: 0.7em;
    color: #ffffff70;
  }

  .list button.on {
    color: #0b0614;
    background: linear-gradient(90deg, var(--tone), color-mix(in oklab, var(--tone) 50%, #ff5bd6));
    box-shadow: 0 0 18px color-mix(in oklab, var(--tone) 70%, transparent);
    animation: pulse 0.9s ease-in-out infinite alternate;
  }

  .list button.on i {
    color: #0b0614aa;
  }

  .list button:focus-visible {
    outline: 2px solid #fff;
  }

  .card {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto auto;
    gap: 1.6cqh;
    min-height: 0;
  }

  .art {
    position: relative;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 10px;
    border: 3px solid var(--tone);
    background: #04030b;
    box-shadow: 0 0 26px color-mix(in oklab, var(--tone) 55%, transparent),
      inset 0 0 40px #000;
  }

  .grid {
    position: absolute;
    inset: -50% 0 0;
    background:
      linear-gradient(transparent 0 calc(100% - 1px), color-mix(in oklab, var(--tone) 45%, transparent) 0) 0 0 / 100% 24px,
      linear-gradient(90deg, transparent 0 calc(100% - 1px), color-mix(in oklab, var(--tone) 45%, transparent) 0) 0 0 / 24px 100%;
    transform: perspective(300px) rotateX(58deg);
    transform-origin: 50% 100%;
    animation: grid 1.2s linear infinite;
    opacity: 0.55;
  }

  .art img {
    position: relative;
    max-width: 72%;
    max-height: 72%;
    object-fit: contain;
    image-rendering: pixelated;
    filter: drop-shadow(0 0 14px color-mix(in oklab, var(--tone) 60%, transparent));
    animation: pop 0.35s cubic-bezier(0.2, 1.4, 0.4, 1) both;
  }

  .logo {
    position: relative;
    padding: 0 6%;
    text-align: center;
    font-size: clamp(18px, 9cqh, 64px);
    font-weight: 900;
    line-height: 1;
    letter-spacing: 0.04em;
    color: var(--tone);
    text-shadow: 0 0 18px var(--tone), 3px 3px 0 #000;
    overflow-wrap: anywhere;
    animation: pop 0.35s cubic-bezier(0.2, 1.4, 0.4, 1) both;
  }

  .scan {
    position: absolute;
    inset: 0;
    background: repeating-linear-gradient(0deg, #0000 0 2px, #0004 2px 3px);
    pointer-events: none;
  }

  .info {
    display: flex;
    flex-direction: column;
    gap: 0.4cqh;
    min-width: 0;
  }

  .num,
  .addr {
    font-family: var(--font-mono);
    font-size: clamp(9px, 2.4cqh, 14px);
    color: #ffffffa0;
  }

  h2 {
    margin: 0;
    font-size: clamp(16px, 6cqh, 40px);
    line-height: 1.05;
    color: var(--tone);
    text-shadow: 0 0 14px color-mix(in oklab, var(--tone) 60%, transparent);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .go {
    all: unset;
    cursor: pointer;
    justify-self: start;
    padding: 1.2cqh 3cqw;
    border-radius: 999px;
    background: #ffe14d;
    color: #0b0614;
    font-weight: 900;
    font-size: clamp(11px, 3.4cqh, 22px);
    letter-spacing: 0.16em;
    box-shadow: 0 0 18px #ffe14d99;
    animation: blink 1s steps(2) infinite;
  }

  .go:focus-visible {
    outline: 2px solid #fff;
  }

  footer {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.6cqh 3cqw;
    font-family: var(--font-mono);
    font-size: clamp(9px, 2.2cqh, 13px);
    color: #ffffffa0;
  }

  kbd {
    display: inline-block;
    min-width: 1.4em;
    margin-right: 0.3em;
    padding: 0 0.3em;
    border-radius: 4px;
    border: 1px solid #ffffff50;
    text-align: center;
    font-family: inherit;
    color: #fff;
  }

  /* START: the screen flashes white before the game loads. */
  .flash::after {
    content: "";
    position: absolute;
    inset: 0;
    background: #fff;
    animation: flash 0.42s ease-out both;
    pointer-events: none;
  }

  /* Tall screens (phones held upright): list above, card below. */
  @container (max-aspect-ratio: 1 / 1) {
    .select {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) minmax(0, 1.2fr) auto;
    }

    .count {
      display: none;
    }
  }

  @keyframes rainbow {
    to { background-position: -200% 0; }
  }

  @keyframes pulse {
    to { filter: brightness(1.18); }
  }

  @keyframes grid {
    to { background-position: 0 24px, 0 0; }
  }

  @keyframes pop {
    from { transform: scale(0.6); opacity: 0; }
  }

  @keyframes blink {
    50% { opacity: 0.35; }
  }

  @keyframes flash {
    0% { opacity: 0; }
    30% { opacity: 1; }
    100% { opacity: 0.9; }
  }

  @media (prefers-reduced-motion: reduce) {
    header,
    .list button.on,
    .grid,
    .art img,
    .logo,
    .go {
      animation: none;
    }
  }
</style>
