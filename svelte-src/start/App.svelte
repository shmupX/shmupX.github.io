<script>
  // codemonkey.games/start: shmupX for a brand-new player, as a flipbook.
  // One idea a page, pictures first, a few words in the reader's language.
  // Swipe, tap ◀ ▶, use the arrow keys or a pad's d-pad / bumpers to flip.
  // The sprites are cut live from the game's own atlases (Sprite.svelte).
  import { cubicOut } from "svelte/easing";
  import Sprite from "./Sprite.svelte";
  import { LANGS, saveLang, startLang, words } from "./i18n.js";

  let lang = $state(startLang());
  const t = $derived(words(lang));
  $effect(() => {
    document.documentElement.lang = lang;
  });

  const PAGES = 8;
  const fromHash = () => {
    const n = parseInt(location.hash.replace(/\D/g, ""), 10);
    return n >= 1 && n <= PAGES ? n - 1 : 0;
  };
  let page = $state(fromHash());
  let dir = $state(1);

  function go(to) {
    if (to < 0 || to >= PAGES || to === page) return;
    dir = to > page ? 1 : -1;
    page = to;
    history.replaceState(null, "", `#${to + 1}`);
  }
  const next = () => go(page + 1);
  const back = () => go(page - 1);

  function pickLang(e) {
    lang = e.currentTarget.value;
    saveLang(lang);
  }

  // Swipe: a mostly-sideways drag of 40px or more flips the page.
  let down = null;
  function onDown(e) {
    down = { x: e.clientX, y: e.clientY };
  }
  function onUp(e) {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    down = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      dx < 0 ? next() : back();
    }
  }

  function onKey(e) {
    if (e.target instanceof HTMLSelectElement) return;
    if (["ArrowRight", "PageDown", " "].includes(e.key)) {
      e.preventDefault();
      next();
    } else if (["ArrowLeft", "PageUp"].includes(e.key)) {
      e.preventDefault();
      back();
    }
  }

  // A pad: d-pad left/right or the bumpers flip, one page per press.
  $effect(() => {
    let raf = 0;
    let held = false;
    const poll = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let l = false, r = false;
      for (const p of pads) {
        if (!p) continue;
        const b = (i) => p.buttons[i] && p.buttons[i].pressed;
        l ||= b(14) || b(4);
        r ||= b(15) || b(5) || b(0);
      }
      if ((l || r) && !held) l ? back() : next();
      held = l || r;
      raf = requestAnimationFrame(poll);
    };
    const start = () => {
      if (!raf) raf = requestAnimationFrame(poll);
    };
    addEventListener("gamepadconnected", start);
    return () => {
      removeEventListener("gamepadconnected", start);
      cancelAnimationFrame(raf);
    };
  });

  const still = typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  // The flip: the page leaving turns away on its spine, the next one turns in.
  function turn(node, { out }) {
    if (still) {
      return { duration: 160, css: (k) => `opacity:${k}` };
    }
    const d = dir;
    return {
      delay: out ? 0 : 200,
      duration: 260,
      easing: cubicOut,
      css: (k) => {
        const a = (1 - k) * 90 * (out ? -d : d);
        const origin = (out ? d > 0 : d < 0) ? "left" : "right";
        return `transform-origin:${origin} center;transform:perspective(1100px) rotateY(${a}deg);opacity:${
          0.35 + k * 0.65
        }`;
      },
    };
  }

  const SHIP = ["player00.gif", "player01.gif", "player02.gif", "player03.gif", "player04.gif", "player05.gif"];
  const BOOM = ["explosion00.gif", "explosion01.gif", "explosion02.gif", "explosion03.gif", "explosion04.gif", "explosion05.gif", "explosion06.gif"];
  const FOES = ["soliderA0.gif", "soliderB0.gif", "soliderC0.gif"];
  const walk = (k) => [0, 1, 2].map((i) => `solider${k}${i}.gif`);
  const TARGETS = ["Web", "Android", "iOS", "Windows", "macOS", "Linux", "Steam", "Switch", "PS2", "PS1", "Saturn", "SFC", "64DD", "itch.io"];
</script>

<svelte:window onkeydown={onKey} onhashchange={() => go(fromHash())} />

<div class="book">
  <header>
    <span class="dot"></span>
    <span class="brand">CODE MONKEY // START</span>
    <label class="lang">
      <span aria-hidden="true">🌐</span>
      <select value={lang} onchange={pickLang} aria-label="Language">
        {#each LANGS as [code, name]}
          <option value={code}>{name}</option>
        {/each}
      </select>
    </label>
  </header>

  <main
    class="stage"
    onpointerdown={onDown}
    onpointerup={onUp}
    onpointercancel={() => (down = null)}
  >
    {#key page}
      <section
        class="pg"
        in:turn={{ out: false }}
        out:turn={{ out: true }}
        aria-roledescription="page"
        aria-label="{page + 1} / {PAGES}"
      >
        <div class="num">{String(page + 1).padStart(2, "0")} / {String(PAGES).padStart(2, "0")}</div>
        {#if page === 0}
          {@render cover()}
        {:else if page === 1}
          {@render home()}
        {:else if page === 2}
          {@render play()}
        {:else if page === 3}
          {@render make()}
        {:else if page === 4}
          {@render art()}
        {:else if page === 5}
          {@render share()}
        {:else if page === 6}
          {@render everywhere()}
        {:else}
          {@render more()}
        {/if}
      </section>
    {/key}
  </main>

  <nav class="pager">
    <button class="arrow" onclick={back} disabled={page === 0} aria-label={t.back}>◀</button>
    <div class="dots">
      {#each Array(PAGES) as _, i}
        <button
          class="pip"
          class:on={i === page}
          onclick={() => go(i)}
          aria-label="{i + 1} / {PAGES}"
          aria-current={i === page ? "page" : undefined}
        ></button>
      {/each}
    </div>
    <button class="arrow" onclick={next} disabled={page === PAGES - 1} aria-label={t.next}>▶</button>
  </nav>
</div>

<!-- 01 · cover: what shmupX is, in three pictures -->
{#snippet cover()}
  <div class="cover">
    <img class="monkey" src="/app-icons/icon-192.png" alt="" width="112" height="112" />
    <h1 class="logo">shmupX</h1>
    <div class="url">codemonkey.games</div>
    <div class="trio">
      <div class="tile"><span class="big">▶</span><b>{t.play}</b></div>
      <div class="tile"><span class="big">✎</span><b>{t.make}</b></div>
      <div class="tile"><span class="big">🌐</span><b>{t.share}</b></div>
    </div>
    <div class="flyby"><Sprite frames={SHIP} fps={12} scale={2} /></div>
    <div class="hint"><span class="hand">👆</span> ⟵ {t.swipe} ⟶</div>
  </div>
{/snippet}

<!-- 02 · home: the launcher at codemonkey.games -->
{#snippet home()}
  <h1>{t.home}</h1>
  <div class="art launcher">
    <div class="orb"><img src="/app-icons/icon-192.png" alt="" width="64" height="64" /></div>
    <div class="menu">
      <div class="row hot"><span>🎮</span>Games<i>0x01</i></div>
      <div class="sub">▶ SHMUPX <span class="sprite-pin"><Sprite frames={SHIP} fps={10} scale={1} /></span></div>
      <div class="row"><span>🛒</span>eShop<i>0x02</i></div>
      <div class="row"><span>⚙</span>Settings<i>0x03</i></div>
      <div class="row"><span>🖥</span>Desktop<i>0x04</i></div>
    </div>
    <div class="pads"><span class="ab b">B</span> ◀ &nbsp; ▶ <span class="ab a">A</span></div>
  </div>
  <a class="chip" href="/">🐵 codemonkey.games</a>
{/snippet}

<!-- 03 · play: a run, in miniature -->
{#snippet play()}
  <h1>▶ {t.play}</h1>
  <div class="art field">
    <div class="foes">
      <span class="foe f1"><Sprite frames={walk("A")} fps={6} scale={2} /></span>
      <span class="foe f2">
        <span class="hitme"><Sprite frames={walk("B")} fps={6} scale={2} /></span>
        <span class="boom"><Sprite frames={BOOM} fps={14} scale={1} /></span>
      </span>
      <span class="foe f3"><Sprite frames={walk("C")} fps={6} scale={2} /></span>
    </div>
    <span class="shot s1"><Sprite frames="shot00.gif" scale={2} /></span>
    <span class="shot s2"><Sprite frames="shot00.gif" scale={2} /></span>
    <span class="shot s3"><Sprite frames="shot00.gif" scale={2} /></span>
    <span class="ship"><Sprite frames={SHIP} fps={12} scale={2} /></span>
    <div class="power">
      {#each ["S", "B", "F", "R"] as e}
        <Sprite atlas="powerups" frames={[0, 1, 2, 3].map((i) => `emblem${e}${i}.gif`)} fps={6} scale={2} />
      {/each}
    </div>
  </div>
  <p class="line">{t.playLine}</p>
  <div class="inputs" aria-hidden="true"><span>👆</span><span>🎮</span><span>⌨</span></div>
  <a class="chip" href="https://foo.codemonkey.games">▶ foo.codemonkey.games</a>
{/snippet}

<!-- 04 · make: the editor's wave grid -->
{#snippet make()}
  <h1>✎ {t.make}</h1>
  <div class="art editor">
    <div class="stages"><b class="on">0</b><b>1</b><b>2</b><b>3</b><b>4</b><b class="plus">+</b></div>
    <div class="palette">
      {#each FOES as f, i}
        <span class="pick" class:on={i === 0}><Sprite frames={f} scale={1} /></span>
      {/each}
    </div>
    <div class="grid">
      {#each Array(20) as _, i}
        <span class="cell">
          {#if i === 1 || i === 3}
            <Sprite frames="soliderB0.gif" scale={1} />
          {:else if i === 5 || i === 9}
            <Sprite frames="soliderC0.gif" scale={1} />
          {:else if i === 12}
            <span class="drop"><Sprite frames="soliderA0.gif" scale={1} /></span>
          {/if}
        </span>
      {/each}
      <span class="finger">👆</span>
    </div>
    <div class="buttons">
      <span class="btn"><i class="ab b">B</i>DELETE</span>
      <span class="btn"><i class="ab a">A</i>PLACE</span>
      <span class="btn"><i class="ab y">Y</i>SAVE</span>
    </div>
  </div>
  <p class="line">{t.makeLine}</p>
  <a class="chip" href="/editor/">✎ codemonkey.games/editor</a>
{/snippet}

<!-- 05 · draw + music: the pixel editor and the music maker -->
{#snippet art()}
  <div class="pair">
    <div class="half">
      <h2>🎨 {t.draw}</h2>
      <div class="canvas">
        <Sprite frames="soliderA0.gif" scale={4} />
        <span class="brush">🖌</span>
      </div>
      <a class="chip small" href="https://pixel.codemonkey.games">pixel.codemonkey.games</a>
    </div>
    <div class="half">
      <h2>🎵 {t.music}</h2>
      <div class="lanes" aria-hidden="true">
        {#each [0, 1, 2, 3] as l}
          <div class="lane"><span class="n n{l}"></span><span class="n n{l} late"></span></div>
        {/each}
        <span class="playhead"></span>
      </div>
      <a class="chip small" href="https://music.codemonkey.games">music.codemonkey.games</a>
    </div>
  </div>
{/snippet}

<!-- 06 · share: a game is an address; scores; two players -->
{#snippet share()}
  <h1>🌐 {t.share}</h1>
  <p class="line">{t.shareLine}</p>
  <div class="addr">
    <div class="bar"><span class="lock">🔒</span><b class="name">foo</b>.codemonkey.games</div>
    <div class="then">⬇</div>
    <div class="out"><Sprite frames={SHIP} fps={10} scale={1} /> ▶ {t.play}</div>
  </div>
  <div class="addr">
    <div class="bar"><span class="lock">🔒</span><b class="name typing">???</b>.codemonkey.games</div>
    <div class="then">⬇</div>
    <div class="out">✎ {t.newGame}</div>
  </div>
  <div class="twin">
    <div class="box">
      <div class="cap">🏆 {t.best}</div>
      <div class="score">WORLD BEST</div>
      <div class="score dim">TODAY'S BEST</div>
    </div>
    <a class="box" href="https://live.codemonkey.games">
      <div class="cap">👥 {t.together}</div>
      <div class="ships">
        <span><Sprite frames={SHIP} fps={10} scale={1} /><i>1P</i></span>
        <span class="p2"><Sprite frames={SHIP} fps={10} scale={1} /><i>2P</i></span>
      </div>
      <div class="score dim">live.codemonkey.games</div>
    </a>
  </div>
{/snippet}

<!-- 07 · everywhere: one EXPORT, many screens -->
{#snippet everywhere()}
  <h1>📦 {t.everywhere}</h1>
  <div class="art export">
    <div class="xbtn">EXPORT ⤴</div>
    <div class="targets">
      {#each TARGETS as name, i}
        <span class="tgt" style="animation-delay:{i * 90}ms">{name}</span>
      {/each}
    </div>
    <div class="pairing" aria-hidden="true">
      <span>📱</span><span class="wire">⟶</span><span class="qr">▦</span><span class="wire">⟶</span><span>🖥</span>
    </div>
  </div>
  <p class="line">{t.everyLine}</p>
{/snippet}

<!-- 08 · more, and the two ways in -->
{#snippet more()}
  <h1>✨ {t.more}</h1>
  <div class="extras">
    <a class="xt" href="https://mv.codemonkey.games"><span>🎬</span><b>MV CREATOR</b><i>mv.codemonkey.games</i></a>
    <a class="xt" href="/genius/"><span>🏙</span><b>GENIUS AVENUE</b><i>codemonkey.games/genius</i></a>
    <a class="xt" href="https://link.codemonkey.games"><span>🔗</span><b>SHORT LINKS</b><i>link.codemonkey.games</i></a>
    <a class="xt" href="/"><span>🛒</span><b>ESHOP</b><i>codemonkey.games</i></a>
  </div>
  <h1 class="go">{t.go}</h1>
  <div class="ctas">
    <a class="cta play" href="https://foo.codemonkey.games">
      <Sprite frames={SHIP} fps={12} scale={1} /> ▶ {t.play}
    </a>
    <a class="cta make" href="/editor/">
      <Sprite frames="soliderA0.gif" scale={1} /> ✎ {t.make}
    </a>
  </div>
{/snippet}

<style>
  :global(html),
  :global(body) {
    margin: 0;
    height: 100%;
    background: var(--bg);
    color: var(--ink);
    overflow: hidden;
    overscroll-behavior: none;
  }
  :global(body) {
    font-family: var(--font-mono);
  }
  :global(#app) {
    height: 100%;
  }
  .book {
    height: 100dvh;
    display: flex;
    flex-direction: column;
    max-width: 520px;
    margin: 0 auto;
    background:
      radial-gradient(120% 60% at 50% 0%, oklch(0.3 0.12 var(--h) / 0.55), transparent 70%),
      var(--bg);
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: max(10px, env(safe-area-inset-top)) 14px 8px;
    font-size: 11px;
    letter-spacing: 0.18em;
    color: var(--ink-dim);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--ok);
    box-shadow: 0 0 8px var(--ok);
  }
  .brand {
    flex: 1;
  }
  .lang {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .lang select {
    background: var(--surface);
    color: var(--ink);
    border: 1px solid var(--line-hi);
    border-radius: 6px;
    font: inherit;
    letter-spacing: 0.04em;
    padding: 4px 6px;
  }
  .stage {
    flex: 1;
    position: relative;
    overflow: hidden;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
  }
  .pg {
    position: absolute;
    inset: 6px 12px;
    border: 1px solid var(--line-hi);
    border-radius: 16px;
    background:
      linear-gradient(180deg, oklch(0.2 0.05 var(--h) / 0.9), oklch(0.1 0.03 var(--h) / 0.95));
    box-shadow: 0 0 0 1px #000, 0 10px 40px #000, inset 0 0 40px oklch(0.78 0.22 var(--h) / 0.08);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 18px 14px;
    box-sizing: border-box;
    overflow: hidden;
    backface-visibility: hidden;
  }
  .num {
    position: absolute;
    top: 10px;
    left: 14px;
    font-size: 10px;
    letter-spacing: 0.2em;
    color: var(--ink-dim);
  }
  h1,
  h2 {
    margin: 0;
    font-family: var(--font-display), system-ui, sans-serif;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--ink-hi);
    text-align: center;
    text-shadow: 0 0 14px var(--accent-glow);
  }
  h1 {
    font-size: 26px;
  }
  h2 {
    font-size: 15px;
  }
  .line {
    margin: 0;
    font-size: 15px;
    color: var(--accent);
    letter-spacing: 0.06em;
    text-align: center;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    border-radius: 999px;
    border: 1px solid var(--line-hi);
    background: var(--surface);
    color: var(--ink);
    text-decoration: none;
    font-size: 13px;
    letter-spacing: 0.04em;
  }
  .chip.small {
    font-size: 10px;
    padding: 6px 9px;
  }
  .art {
    position: relative;
    width: 100%;
    max-width: 330px;
  }
  .ab {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    font: 700 12px var(--font-display);
    font-style: normal;
    color: #000;
  }
  .ab.a {
    background: var(--ok);
  }
  .ab.b {
    background: #e7b416;
  }
  .ab.y {
    background: #8b6cff;
    color: #fff;
  }

  /* 01 cover */
  .cover {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    width: 100%;
  }
  .monkey {
    border-radius: 50%;
    background: radial-gradient(circle, oklch(0.7 0.2 var(--h)), oklch(0.35 0.14 var(--h)));
    box-shadow: 0 0 40px var(--accent-glow);
    padding: 8px;
  }
  .logo {
    font-size: 44px;
    text-transform: none;
    letter-spacing: 0.04em;
  }
  .url {
    color: var(--ink-dim);
    letter-spacing: 0.2em;
    font-size: 12px;
  }
  .trio {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
    width: 100%;
    max-width: 330px;
    margin-top: 8px;
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 14px 4px;
    border-radius: 12px;
    border: 1px solid var(--line-hi);
    background: var(--surface);
  }
  .tile b {
    font: 700 12px var(--font-display), system-ui;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .big {
    font-size: 28px;
    color: var(--select);
  }
  .flyby {
    height: 70px;
    width: 100%;
    position: relative;
  }
  .flyby :global(.sprite) {
    position: absolute;
    animation: fly 3.2s linear infinite;
  }
  @keyframes fly {
    from {
      left: -40px;
      transform: rotate(90deg);
    }
    to {
      left: calc(100% + 10px);
      transform: rotate(90deg);
    }
  }
  .hint {
    color: var(--ink-dim);
    letter-spacing: 0.14em;
    font-size: 13px;
  }
  .hand {
    display: inline-block;
    animation: nudge 1.4s ease-in-out infinite;
  }
  @keyframes nudge {
    50% {
      transform: translateX(-14px);
    }
  }

  /* 02 home */
  .launcher {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }
  .orb {
    width: 96px;
    height: 96px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: radial-gradient(circle at 40% 35%, oklch(0.75 0.2 var(--h)), oklch(0.3 0.12 var(--h)));
    box-shadow: 0 0 36px var(--accent-glow);
  }
  .menu {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 14px;
    clip-path: polygon(0 0, 92% 0, 100% 50%, 92% 100%, 0 100%);
    background: var(--surface-hi);
    font: 700 16px var(--font-display);
    letter-spacing: 0.12em;
  }
  .row i {
    margin-left: auto;
    margin-right: 18px;
    font: 10px var(--font-mono);
    font-style: normal;
    opacity: 0.7;
  }
  .row.hot {
    background: var(--select);
    color: var(--select-ink);
    animation: glow 1.6s ease-in-out infinite;
  }
  @keyframes glow {
    50% {
      filter: brightness(1.2);
    }
  }
  .sub {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: 34px;
    font: 700 13px var(--font-display);
    letter-spacing: 0.14em;
    color: var(--select);
  }
  .sprite-pin {
    transform: rotate(90deg);
    display: inline-flex;
  }
  .pads {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--ink-dim);
  }

  /* 03 play */
  .field {
    height: 260px;
    border-radius: 12px;
    border: 1px solid var(--line);
    overflow: hidden;
    background-color: #050a10;
    background-image:
      radial-gradient(1px 1px at 20% 30%, #fff8, transparent),
      radial-gradient(1px 1px at 70% 60%, #fff6, transparent),
      radial-gradient(1px 1px at 40% 80%, #fff5, transparent),
      radial-gradient(1px 1px at 85% 15%, #fff7, transparent);
    background-size: 120px 120px;
    animation: stars 4s linear infinite;
  }
  @keyframes stars {
    to {
      background-position: 0 120px;
    }
  }
  .foes {
    position: absolute;
    top: 30px;
    left: 0;
    right: 0;
    display: flex;
    justify-content: space-around;
  }
  .foe {
    position: relative;
    animation: bob 1.8s ease-in-out infinite;
  }
  .f2 {
    animation-delay: -0.6s;
  }
  .f3 {
    animation-delay: -1.2s;
  }
  @keyframes bob {
    50% {
      transform: translateY(10px);
    }
  }
  .hitme {
    display: inline-flex;
    animation: hit 2.4s steps(1) infinite;
  }
  @keyframes hit {
    0%,
    55% {
      opacity: 1;
    }
    56%,
    100% {
      opacity: 0;
    }
  }
  .boom {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    animation: boom 2.4s steps(1) infinite;
  }
  @keyframes boom {
    0%,
    55% {
      opacity: 0;
    }
    56%,
    92% {
      opacity: 1;
    }
    93%,
    100% {
      opacity: 0;
    }
  }
  .ship {
    position: absolute;
    bottom: 16px;
    left: 50%;
    margin-left: -32px;
    animation: strafe 2.4s ease-in-out infinite;
  }
  @keyframes strafe {
    0%,
    100% {
      transform: translateX(-60px);
    }
    50% {
      transform: translateX(60px);
    }
  }
  .shot {
    position: absolute;
    bottom: 80px;
    left: 50%;
    transform: rotate(-90deg);
    animation: rise 0.8s linear infinite;
  }
  .s2 {
    animation-delay: -0.27s;
  }
  .s3 {
    animation-delay: -0.53s;
  }
  @keyframes rise {
    from {
      transform: translateY(0) rotate(-90deg);
      opacity: 1;
    }
    to {
      transform: translateY(-150px) rotate(-90deg);
      opacity: 0;
    }
  }
  .power {
    position: absolute;
    right: 8px;
    bottom: 10px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .inputs {
    display: flex;
    gap: 18px;
    font-size: 24px;
  }

  /* 04 make */
  .editor {
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: center;
  }
  .stages {
    display: flex;
    gap: 8px;
  }
  .stages b {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--accent-deep);
    font: 700 12px var(--font-display);
  }
  .stages b.on {
    background: var(--select);
    color: var(--select-ink);
  }
  .stages .plus {
    background: none;
    border: 1px dashed var(--line-hi);
  }
  .palette {
    display: flex;
    gap: 10px;
  }
  .pick {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    border: 1px solid var(--line-hi);
  }
  .pick.on {
    border-color: var(--select);
    box-shadow: 0 0 12px var(--select);
  }
  .grid {
    position: relative;
    display: grid;
    grid-template-columns: repeat(5, 46px);
    grid-auto-rows: 42px;
    gap: 2px;
  }
  .cell {
    display: grid;
    place-items: center;
    background: oklch(0.22 0.06 var(--h) / 0.8);
    border: 1px solid var(--line);
  }
  .drop {
    display: inline-flex;
    animation: drop 3s steps(1) infinite;
  }
  @keyframes drop {
    0%,
    54% {
      opacity: 0;
    }
    55%,
    100% {
      opacity: 1;
    }
  }
  .finger {
    position: absolute;
    font-size: 26px;
    left: 0;
    top: 0;
    animation: point 3s ease-in-out infinite;
    pointer-events: none;
  }
  @keyframes point {
    0% {
      transform: translate(50px, -60px);
    }
    25% {
      transform: translate(50px, -60px);
    }
    50%,
    60% {
      transform: translate(110px, 104px);
    }
    100% {
      transform: translate(50px, -60px);
    }
  }
  .buttons {
    display: flex;
    gap: 14px;
  }
  .btn {
    display: flex;
    align-items: center;
    gap: 6px;
    font: 700 11px var(--font-display);
    letter-spacing: 0.12em;
  }

  /* 05 draw + music */
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    width: 100%;
  }
  .half {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }
  .canvas {
    position: relative;
    width: 150px;
    height: 150px;
    display: grid;
    place-items: center;
    border-radius: 10px;
    border: 1px solid var(--line-hi);
    background-color: #0b0f14;
    background-image:
      linear-gradient(var(--line) 1px, transparent 1px),
      linear-gradient(90deg, var(--line) 1px, transparent 1px);
    background-size: 8px 8px;
  }
  .brush {
    position: absolute;
    font-size: 26px;
    animation: paint 2.6s ease-in-out infinite;
  }
  @keyframes paint {
    0%,
    100% {
      transform: translate(30px, 30px);
    }
    33% {
      transform: translate(-28px, 20px);
    }
    66% {
      transform: translate(10px, -30px);
    }
  }
  .lanes {
    position: relative;
    width: 150px;
    height: 150px;
    border-radius: 10px;
    border: 1px solid var(--line-hi);
    background: #0b0f14;
    display: flex;
    flex-direction: column;
    justify-content: space-around;
    overflow: hidden;
  }
  .lane {
    position: relative;
    height: 22px;
    border-top: 1px solid var(--line);
  }
  .n {
    position: absolute;
    top: 3px;
    height: 16px;
    width: 34px;
    border-radius: 4px;
    animation: scroll 2.8s linear infinite;
  }
  .n.late {
    animation-delay: -1.4s;
    width: 20px;
  }
  .n0 {
    background: var(--ok);
  }
  .n1 {
    background: var(--info);
    animation-delay: -0.7s;
  }
  .n2 {
    background: var(--select);
    animation-delay: -1.9s;
  }
  .n3 {
    background: var(--error);
    animation-delay: -0.3s;
  }
  @keyframes scroll {
    from {
      left: 150px;
    }
    to {
      left: -40px;
    }
  }
  .playhead {
    position: absolute;
    left: 40px;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--ink-hi);
    box-shadow: 0 0 8px var(--ink-hi);
  }

  /* 06 share */
  .addr {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
  }
  .bar {
    padding: 7px 12px;
    border-radius: 999px;
    background: #0b0f14;
    border: 1px solid var(--line-hi);
    font-size: 13px;
    white-space: nowrap;
  }
  .lock {
    font-size: 11px;
    margin-right: 4px;
  }
  .name {
    color: var(--select);
  }
  .typing {
    border-right: 2px solid var(--select);
    animation: caret 0.9s steps(1) infinite;
  }
  @keyframes caret {
    50% {
      border-color: transparent;
    }
  }
  .then {
    color: var(--ink-dim);
    font-size: 12px;
  }
  .out {
    display: flex;
    align-items: center;
    gap: 6px;
    font: 700 13px var(--font-display), system-ui;
    color: var(--accent);
  }
  .out :global(.sprite) {
    transform: rotate(90deg);
  }
  .twin {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    width: 100%;
    max-width: 340px;
  }
  .box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 10px 6px;
    border-radius: 12px;
    border: 1px solid var(--line-hi);
    background: var(--surface);
    color: var(--ink);
    text-decoration: none;
  }
  .cap {
    font-size: 13px;
  }
  .score {
    font: 700 11px var(--font-display);
    letter-spacing: 0.1em;
    color: var(--select);
  }
  .score.dim {
    color: var(--ink-dim);
    font-size: 10px;
  }
  .ships {
    display: flex;
    gap: 18px;
  }
  .ships span {
    display: flex;
    flex-direction: column;
    align-items: center;
    font-size: 10px;
  }
  .ships i {
    font-style: normal;
  }
  .p2 :global(.sprite) {
    filter: hue-rotate(180deg);
  }

  /* 07 everywhere */
  .export {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
  }
  .xbtn {
    padding: 10px 22px;
    border-radius: 10px;
    background: var(--select);
    color: var(--select-ink);
    font: 800 16px var(--font-display);
    letter-spacing: 0.14em;
    box-shadow: 0 0 22px var(--select);
  }
  .targets {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 7px;
  }
  .tgt {
    padding: 6px 10px;
    border-radius: 8px;
    border: 1px solid var(--line-hi);
    background: var(--surface);
    font: 700 11px var(--font-display);
    letter-spacing: 0.06em;
    animation: pop 2.8s ease-out infinite both;
  }
  @keyframes pop {
    0% {
      opacity: 0.25;
      transform: scale(0.85);
    }
    20%,
    100% {
      opacity: 1;
      transform: none;
    }
  }
  .pairing {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 24px;
  }
  .wire {
    font-size: 16px;
    color: var(--accent);
  }
  .qr {
    font-size: 26px;
    color: var(--ink-hi);
  }

  /* 08 more + go */
  .extras {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    width: 100%;
    max-width: 340px;
  }
  .xt {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 10px 4px;
    border-radius: 12px;
    border: 1px solid var(--line-hi);
    background: var(--surface);
    color: var(--ink);
    text-decoration: none;
  }
  .xt span {
    font-size: 24px;
  }
  .xt b {
    font: 700 11px var(--font-display);
    letter-spacing: 0.08em;
  }
  .xt i {
    font-style: normal;
    font-size: 9px;
    color: var(--ink-dim);
  }
  .go {
    margin-top: 6px;
  }
  .ctas {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    width: 100%;
    max-width: 340px;
  }
  .cta {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 14px 6px;
    border-radius: 12px;
    text-decoration: none;
    font: 800 15px var(--font-display), system-ui;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .cta.play {
    background: var(--select);
    color: var(--select-ink);
    box-shadow: 0 0 18px var(--select);
  }
  .cta.make {
    background: var(--accent-deep);
    color: var(--ink-hi);
    border: 1px solid var(--accent);
  }

  /* pager */
  .pager {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 14px max(12px, env(safe-area-inset-bottom));
  }
  .arrow {
    width: 52px;
    height: 44px;
    border-radius: 12px;
    border: 1px solid var(--line-hi);
    background: var(--surface);
    color: var(--ink);
    font-size: 18px;
  }
  .arrow:disabled {
    opacity: 0.25;
  }
  .dots {
    display: flex;
    gap: 7px;
  }
  .pip {
    width: 10px;
    height: 10px;
    padding: 0;
    border-radius: 50%;
    border: 1px solid var(--line-hi);
    background: transparent;
  }
  .pip.on {
    background: var(--select);
    border-color: var(--select);
    box-shadow: 0 0 8px var(--select);
  }

  @media (max-height: 700px) {
    .pg {
      gap: 8px;
      padding: 14px 10px;
    }
    h1 {
      font-size: 21px;
    }
    .field {
      height: 200px;
    }
    .logo {
      font-size: 36px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .pg :global(*) {
      animation: none !important;
    }
  }
</style>
