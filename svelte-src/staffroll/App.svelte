<script>
  // codemonkey.games/staffroll: 2028's STAFF ROLL on a page of its own.
  //
  // A second view of the game's own roll, not a copy of it: the roll's record
  // and helpers are read out of /games/2028-ai/game.bundle.js when the page
  // opens (roll.js), and the faces are frames on the sheets the game reads,
  // in place. Change the roll in the game and this page shows the change.
  //
  // Keys, as on the game's card: left/right or L for the language, up/down to
  // pick a name, Enter for their card (Esc closes it), P to pause, S for the
  // speed. Tap a role to show only its people; tap the bar under the parade
  // to jump through it.
  import { onMount } from "svelte";
  import { loadStaff, loadSheets, faceOf, spriteOf } from "./roll.js";
  import { Parade, W, H } from "./parade.js";
  import Face from "./Face.svelte";

  const LANGS = ["en", "ja", "both"];
  const LANG_LABEL = { en: "EN", ja: "JA", both: "EN+JA" };
  const SPEEDS = [1, 2, 0.5];
  const KEY = "shmupx-staffroll-lang";

  let roll = $state.raw(null);
  let sheets = $state.raw(null);
  let error = $state("");
  let lang = $state(savedLang());
  let paused = $state(false);
  let speed = $state(0);
  let filter = $state(null);
  let selected = $state(-1);
  let card = $state(null);
  let clock = $state(0);
  // The card's Easter egg (a person's `poke: "float"`): a tap floats the face.
  let floating = $state(false);
  function poke() {
    if (floating) return;
    floating = true;
    setTimeout(() => (floating = false), 1400);
  }
  let canvas = $state();
  let parade = null;

  function savedLang() {
    try {
      const v = localStorage.getItem(KEY);
      if (LANGS.includes(v)) return v;
    } catch {}
    return /^ja\b/i.test(navigator.language || "") ? "ja" : "en";
  }
  function setLang(v) {
    lang = v;
    try { localStorage.setItem(KEY, v); } catch {}
  }
  const cycleLang = (step) => setLang(LANGS[(LANGS.indexOf(lang) + step + LANGS.length) % LANGS.length]);

  const people = $derived(roll ? roll.staff.people : []);
  const groups = $derived(roll
    ? roll.staff.roles.map((r) => ({ role: r, people: roll.peopleIn(r.id) })).filter((g) => g.people.length)
    : []);
  const faces = $derived(roll && sheets ? new Map(people.map((p) => [p.id, faceOf(roll, sheets, p)])) : new Map());

  function nameOf(p) {
    return lang === "ja" && p.nameJa ? p.nameJa : p.name;
  }
  function roleTitle(r, which) {
    return `.: ${which === "ja" ? r.ja || r.en : r.en} :.`;
  }

  function open(p) {
    card = p;
    selected = people.indexOf(p);
    if (parade) parade.spotlight(p);
  }
  function close() {
    card = null;
  }
  function toggleFilter(id) {
    filter = filter === id ? null : id;
    if (parade) parade.filter = filter;
  }
  function move(step) {
    const n = people.length;
    if (!n) return;
    const i = selected < 0 ? (step > 0 ? -1 : n) : selected;
    selected = (i + step + n) % n;
    if (card) open(people[selected]);
  }

  function onKey(e) {
    if (!roll) return;
    switch (e.key) {
      case "ArrowUp": move(-1); break;
      case "ArrowDown": move(1); break;
      case "ArrowLeft": cycleLang(-1); break;
      case "ArrowRight": case "l": case "L": cycleLang(1); break;
      case "Enter": case " ":
        if (card) close();
        else if (people.length) open(people[selected < 0 ? 0 : selected]);
        break;
      case "Escape": close(); break;
      case "p": case "P": paused = !paused; break;
      case "s": case "S": speed = (speed + 1) % SPEEDS.length; break;
      default: return;
    }
    e.preventDefault();
  }

  // The bar under the parade jumps through it, as on the game's card.
  function seek(e) {
    if (!parade || !canvas) return;
    const box = canvas.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    const y = ((e.clientY - box.top) / box.height) * H;
    if (y < H - 12) return;
    parade.seek((x - 20) / (W - 40));
  }

  onMount(() => {
    let raf = 0;
    let last = 0;
    (async () => {
      try {
        const r = await loadStaff();
        const [s] = await Promise.all([
          loadSheets(r),
          document.fonts ? document.fonts.load("8px athenaFont").catch(() => {}) : null,
        ]);
        roll = r;
        sheets = s;
        parade = new Parade(r, s);
        const frame = (now) => {
          const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
          last = now;
          parade.step(paused ? 0 : dt * SPEEDS[speed]);
          clock = parade.anim;
          if (canvas) parade.draw(canvas.getContext("2d"), lang);
          raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
      } catch (e) {
        console.error(e);
        error = String(e && e.message || e);
      }
    })();
    return () => cancelAnimationFrame(raf);
  });
</script>

<svelte:window onkeydown={onKey} />

<main class:ja={lang === "ja"}>
  <header>
    <a class="home" href="/launcher">CODEMONKEY.GAMES</a>
    <h1>
      <span class="game">2028</span>
      {#if lang !== "ja"}<span>STAFF ROLL</span>{/if}
      {#if lang !== "en"}<span class="jp">スタッフロール</span>{/if}
    </h1>
    <nav aria-label="Staff roll options">
      {#each LANGS as l}
        <button class:on={lang === l} onclick={() => setLang(l)}>{LANG_LABEL[l]}</button>
      {/each}
      <span class="gap"></span>
      <button class:on={paused} onclick={() => (paused = !paused)}>{paused ? "PLAY" : "PAUSE"}</button>
      <button onclick={() => (speed = (speed + 1) % SPEEDS.length)}>{SPEEDS[speed] === 0.5 ? "½X" : SPEEDS[speed] + "X"}</button>
    </nav>
  </header>

  <section class="stage">
    <canvas bind:this={canvas} width={W} height={H} onpointerdown={seek} aria-label="The cast walking across the floor"></canvas>
  </section>

  {#if error}
    <p class="note">The staff roll couldn't load: {error}</p>
  {:else if !roll}
    <p class="note">LOADING…</p>
  {:else}
    <section class="list">
      {#each groups as g (g.role.id)}
        <button class="role" class:dim={filter && filter !== g.role.id} onclick={() => toggleFilter(g.role.id)}
          aria-pressed={filter === g.role.id}>
          {#if lang !== "ja"}<span>{roleTitle(g.role, "en")}</span>{/if}
          {#if lang !== "en" && g.role.ja}<span class="jp gold">{roleTitle(g.role, "ja")}</span>{/if}
        </button>
        {#each g.people as p (p.id)}
          {@const i = people.indexOf(p)}
          {@const link = roll.linkOf(p)}
          <div class="row" class:dim={filter && !p.roles.includes(filter)} class:sel={selected === i}>
            <button class="who" onclick={() => open(p)}>
              <span class="face"><Face sprite={faces.get(p.id)} {clock} maxH={16} maxW={20} zoom={2} label="" /></span>
              <span class="name" class:jp={lang === "ja" && p.nameJa}>{nameOf(p)}</span>
              {#if lang === "both" && p.nameJa && p.nameJa !== p.name}<span class="name jp gold">{p.nameJa}</span>{/if}
              {#if roll.isAgent(p)}<span class="shield" title="Agent">{roll.agentMark}</span>{/if}
            </button>
            {#if link}<a class="link" href={link} target="_blank" rel="noopener noreferrer">LINK</a>{/if}
          </div>
        {/each}
      {/each}
    </section>
  {/if}

  <footer>
    <a class="play" href="/games/2028-ai">PLAY 2028 ▶</a>
    <a class="launcher" href="/launcher">ALL GAMES ▶</a>
  </footer>

  {#if card && roll}
    {@const roles = card.roles.map((id) => roll.role(id))}
    {@const made = roll.madeHere(card, sheets.game).slice(0, 6)}
    {@const link = roll.linkOf(card)}
    <div class="scrim" onclick={close} role="presentation"></div>
    <div class="card" role="dialog" aria-modal="true" aria-label={card.name}>
      {#if card.poke === "float"}
        <!-- The card's Easter egg, as in the game: a tap floats the face up and back. -->
        <button class="big poke" class:floating onclick={poke} aria-label="Poke {card.name}">
          <Face sprite={faces.get(card.id)} {clock} maxH={32} maxW={40} zoom={3} label={card.name} />
        </button>
      {:else}
        <div class="big"><Face sprite={faces.get(card.id)} {clock} maxH={32} maxW={40} zoom={3} label={card.name} /></div>
      {/if}
      <p class="title">
        {#if lang !== "ja" || !card.nameJa}<span>{card.name}</span>{/if}
        {#if lang !== "en" && card.nameJa}<span class="jp">{card.nameJa}</span>{/if}
        {#if roll.isAgent(card)}<span class="shield">{roll.agentMark}</span>{/if}
      </p>
      {#if lang !== "ja"}<p class="roles">{roles.map((r) => r.en).join(" / ")}</p>{/if}
      {#if lang !== "en"}<p class="roles jp gold">{roles.map((r) => r.ja || r.en).join(" / ")}</p>{/if}
      {#if card.tagline}<p class="tagline">{card.tagline}</p>{/if}
      {#if made.length}
        <p class="made-label" class:jp={lang === "ja"}>{lang === "ja" ? "作ったキャラ" : "MADE"}</p>
        <div class="made">
          {#each made as key}
            <Face sprite={spriteOf(roll, sheets, key, true)} {clock} maxH={24} maxW={26} zoom={2} label={key} />
          {/each}
        </div>
      {/if}
      {#if link}<a class="link big-link" href={link} target="_blank" rel="noopener noreferrer">LINK</a>{/if}
      <button class="close" onclick={close}>{lang === "ja" ? "とじる" : "CLOSE"}</button>
    </div>
  {/if}
</main>

<style>
  :global(html), :global(body) {
    margin: 0;
    background: #000;
    color: #fff;
  }
  main {
    --en: athenaFont, Arial, sans-serif;
    --ja: athenaFont, "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", Meiryo, sans-serif;
    font-family: var(--en);
    font-size: 16px;
    max-width: 720px;
    margin: 0 auto;
    padding: 12px 12px 40px;
    text-shadow: 2px 2px 0 #000;
    -webkit-font-smoothing: none;
  }
  .jp { font-family: var(--ja); font-size: 18px; }
  .gold { color: #ffd27f; }
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; text-shadow: inherit; }
  a { color: inherit; }
  header { text-align: center; }
  .home { display: inline-block; font-size: 12px; color: #888; text-decoration: none; letter-spacing: 0.1em; margin-bottom: 6px; }
  h1 { margin: 4px 0 10px; font-weight: normal; font-size: 24px; color: #ffff00; display: flex; gap: 12px; justify-content: center; align-items: baseline; flex-wrap: wrap; }
  h1 .game { color: #fff; }
  h1 .jp { font-size: 24px; }
  nav { display: flex; gap: 6px; justify-content: center; flex-wrap: wrap; margin-bottom: 10px; }
  nav button { background: #202020; color: #888; padding: 4px 8px; font-size: 14px; }
  nav button.on { color: #ffff00; }
  nav .gap { width: 12px; }
  .stage {
    position: sticky;
    top: 0;
    z-index: 2;
    background: #000;
    padding: 4px 0;
    border-bottom: 1px solid #222;
  }
  .stage canvas {
    display: block;
    width: 100%;
    aspect-ratio: 320 / 100;
    image-rendering: pixelated;
    touch-action: manipulation;
  }
  .list { display: flex; flex-direction: column; align-items: center; gap: 4px; padding-top: 14px; }
  .role { color: #ffff00; margin: 12px 0 4px; display: flex; gap: 12px; flex-wrap: wrap; justify-content: center; }
  .row { display: flex; align-items: center; gap: 10px; }
  .who { display: flex; align-items: center; gap: 10px; padding: 2px 6px; }
  .face { display: flex; justify-content: center; align-items: flex-end; min-width: 40px; }
  .row.sel .who { outline: 2px solid #ffff00; }
  .dim { opacity: 0.35; }
  .shield { font-family: "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif; font-size: 18px; text-shadow: none; }
  .link { background: #1a7a1a; color: #fff; text-decoration: none; font-size: 12px; padding: 3px 6px; }
  .note { text-align: center; color: #888; margin: 24px 0; }
  footer { text-align: center; margin-top: 28px; }
  .play { color: #ffff00; text-decoration: none; font-size: 18px; }
  /* The launcher: codemonkey.games/ is this page now, so the games live at
     /launcher. */
  .launcher { display: block; margin-top: 12px; color: #888; text-decoration: none; font-size: 13px; }
  .scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.7); z-index: 5; }
  .card {
    position: fixed; z-index: 6; left: 50%; top: 50%; transform: translate(-50%, -50%);
    width: min(88vw, 420px); background: #000; border: 2px solid #ffff00;
    padding: 18px 16px 14px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 6px;
  }
  .card p { margin: 0; }
  .big { min-height: 96px; display: flex; align-items: flex-end; }
  .poke { background: none; border: 0; padding: 0; cursor: pointer; }
  .poke.floating :global(canvas) { animation: float 1.4s ease-out; }
  @keyframes float {
    0% { transform: translateY(0) rotate(-8deg); }
    50% { transform: translateY(-72px) rotate(8deg); animation-timing-function: ease-in; }
    100% { transform: translateY(0) rotate(0); }
  }
  .title { color: #ffff00; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; justify-content: center; }
  .roles { color: #fff; }
  .tagline { color: #7fd8ff; }
  .made-label { color: #888; margin-top: 6px !important; }
  .made { display: flex; gap: 8px; align-items: flex-end; }
  .big-link { margin-top: 6px; font-size: 14px; }
  .close { margin-top: 10px; color: #888; font-size: 14px; }
</style>
