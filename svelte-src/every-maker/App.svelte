<script>
  // every maker · S0. The page is a view of the timeline: what's on stage is
  // worked out from the time (so scrubbing is exact), and the timeline's
  // one-shot events only add flashes, glitches and sound.
  import { onDestroy, onMount } from "svelte";
  import { parseVTT, Timeline } from "./timeline.js";
  import { Chip } from "./chip.js";
  import { listAssets, spriteURL } from "./library.js";

  let { productionUrl = "productions/s0.json" } = $props();

  let production = $state(null);
  let failed = $state("");
  let t = $state(0);
  let playing = $state(false);
  let started = $state(false);
  let ended = $state(false);
  let bpm = $state(120);
  let bar = $state(0);
  let beatInBar = $state(0);
  let subtitle = $state({ text: "", who: "" });
  let flashKey = $state(0);
  let glitch = $state(null);
  let sound = $state(false);
  let drawer = $state(false);
  let assets = $state([]);
  let libraryState = $state("idle");
  let extras = $state([]);
  let sprites = $state({});

  const chip = new Chip();
  /** @type {Timeline | null} */
  let tl = null;
  let glitchTimer = 0;
  const offs = [];

  const at = (type) => production?.events.find((e) => e.type === type)?.at ?? Infinity;
  const bear = $derived(production?.cast?.pinkBear);
  const bearOn = $derived(t >= at("spawn"));
  const rosterOn = $derived(t >= at("roster"));
  const drops = $derived(production ? production.events.filter((e) => e.type === "drop" && e.at <= t) : []);
  const turbo = $derived(bpm >= 140);
  const titleOn = $derived(t >= at("title") && t < at("credits"));
  const creditsOn = $derived(t >= at("credits"));
  const frame = $derived(bear ? Math.floor((t * 1000) / bear.frameMs) % bear.frames : 0);
  const duration = $derived(production?.duration ?? 0);
  const marks = $derived(production ? production.cues.map((c) => c.start / production.duration) : []);
  const castNames = $derived(new Set(Object.keys(production?.cast ?? {})));

  onMount(async () => {
    try {
      const res = await fetch(productionUrl);
      if (!res.ok) throw new Error(`${productionUrl} answered ${res.status}`);
      production = await res.json();
    } catch (err) {
      failed = String(err?.message ?? err);
      return;
    }
    tl = new Timeline(production);
    globalThis.everyMaker = { timeline: tl, production, Timeline, parseVTT };

    offs.push(
      tl.on("time", (d) => {
        t = d.time;
        bpm = d.bpm;
        bar = d.bar;
        beatInBar = d.beatInBar;
        chip.schedule(tl);
      }),
      tl.on("subtitle", (d) => (subtitle = { text: d.text, who: d.who })),
      tl.on("play", () => {
        playing = true;
        ended = false;
      }),
      tl.on("pause", () => {
        playing = false;
        chip.reset();
      }),
      tl.on("end", () => {
        playing = false;
        ended = true;
        chip.reset();
      }),
      tl.on("seek", () => {
        chip.reset();
        glitch = null;
        ended = false;
      }),
      tl.on("boot", () => {
        flashKey++;
        chip.blip(true);
      }),
      tl.on("spawn", () => chip.sweep()),
      tl.on("roster", () => chip.blip(false)),
      tl.on("drop", () => chip.blip(true)),
      tl.on("glitch", (d) => {
        glitch = d;
        chip.crunch();
        clearTimeout(glitchTimer);
        glitchTimer = setTimeout(() => (glitch = null), (d.for ?? 0.5) * 1000);
      }),
      tl.on("turbo", () => flashKey++),
      tl.on("title", () => flashKey++),
      tl.on("bar", () => {
        if (turbo && !titleOn) flashKey++;
      }),
    );

    // The story's borrowed sprites, fetched up front so they land on the beat.
    for (const e of production.events) if (e.type === "drop") loadSprite(e.sprite);
  });

  onDestroy(() => {
    for (const off of offs) off();
    tl?.pause();
    clearTimeout(glitchTimer);
  });

  async function loadSprite(key) {
    if (key in sprites) return;
    sprites[key] = null;
    sprites[key] = await spriteURL(key);
  }

  async function begin(withSound) {
    started = true;
    if (withSound) await setSound(true);
    tl?.play();
  }

  async function setSound(on) {
    if (!tl) return;
    if (on) {
      sound = await chip.start();
      if (sound) tl.setClock(() => chip.ctx.currentTime);
    } else {
      tl.setClock(() => performance.now() / 1000);
      await chip.stop();
      sound = false;
    }
  }

  function toggle() {
    if (!tl) return;
    if (!started) return begin(true);
    tl.toggle();
  }

  function scrub(e) {
    tl?.seek(Number(e.currentTarget.value));
  }

  async function openLibrary() {
    drawer = true;
    if (libraryState === "ready" || libraryState === "loading") return;
    libraryState = "loading";
    try {
      const list = await listAssets();
      // The production's own cast first, then the rest by name.
      assets = list.sort((a, b) =>
        Number(castNames.has(b.name)) - Number(castNames.has(a.name)) || a.name.localeCompare(b.name)
      );
      libraryState = "ready";
    } catch (err) {
      console.error(err);
      libraryState = "error";
    }
  }

  function place(asset) {
    const key = asset.frames[0];
    loadSprite(key);
    extras = [...extras, { id: `${key}-${extras.length}`, sprite: key, x: 0.12 + Math.random() * 0.76 }];
    tl?.emit("drop", { sprite: key, asset: asset.name });
    drawer = false;
  }

  const clock = (s) => {
    const m = Math.floor(s / 60);
    const r = Math.floor(s % 60);
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  };
</script>

<div class="app" class:turbo class:started>
  <header class="hud">
    <div class="brand">
      <b>EVERY MAKER</b>
      <span>{production?.stage ?? "S0"}</span>
    </div>
    <div class="meter" aria-label="position">
      <span>BAR {String(bar + 1).padStart(2, "0")}.{beatInBar + 1}</span>
      <span class="bpm">{bpm} BPM</span>
    </div>
  </header>

  <main class="stage" class:carded={titleOn || creditsOn} aria-label="stage">
    <div class="sky"></div>
    <div class="floor"></div>

    {#if rosterOn && production}
      <div class="roster">
        {#each production.roster as name (name)}
          {@const hit = glitch?.slot === name}
          <div class="slot" class:hit>
            <i>?</i>
            <span>{hit ? glitch.text : name}</span>
          </div>
        {/each}
      </div>
    {/if}

    {#each drops as d (d.sprite)}
      <div class="cameo" class:fly={d.fly} style:left="{d.x * 100}%">
        {#if sprites[d.sprite]}
          <img src={sprites[d.sprite]} alt={d.sprite} />
        {:else}
          <span class="missing">{d.sprite}</span>
        {/if}
      </div>
    {/each}

    {#each extras as d (d.id)}
      <div class="cameo extra" style:left="{d.x * 100}%">
        {#if sprites[d.sprite]}
          <img src={sprites[d.sprite]} alt={d.sprite} />
        {:else}
          <span class="missing">{d.sprite}</span>
        {/if}
      </div>
    {/each}

    {#if bearOn && bear}
      <div class="bear-wrap">
        <div
          class="bear"
          role="img"
          aria-label={bear.name}
          style:--f={frame}
          style:--fw={bear.frameW}
          style:--fh={bear.frameH}
          style:--n={bear.frames}
          style:background-image="url({bear.art})"
        ></div>
      </div>
    {/if}

    {#if subtitle.text && !titleOn}
      {#key subtitle.text}
        <div class="subtitle" aria-live="polite">
          {#if subtitle.who}<b class="who who-{subtitle.who.replace(/\W+/g, '').toLowerCase()}">{subtitle.who}</b>{/if}
          <p>{subtitle.text}</p>
        </div>
      {/key}
    {/if}

    {#if titleOn && production}
      <div class="card title">
        <h1>{production.title}</h1>
        <p>{production.subtitle}</p>
        <small>{production.stage} · {production.tagline}</small>
      </div>
    {/if}

    {#if creditsOn && production}
      <div class="card credits">
        {#each production.credits as [role, name] (role)}
          <div><small>{role}</small><b>{name}</b></div>
        {/each}
      </div>
    {/if}

    {#key flashKey}
      {#if flashKey}<div class="flash"></div>{/if}
    {/key}

    {#if !started}
      <div class="gate">
        <h1>EVERY MAKER</h1>
        <p class="sub">(ANOTHER_UNTITLED_EXPERIENCE)</p>
        {#if failed}
          <p class="err">COULDN'T LOAD S0 · {failed}</p>
        {:else}
          <button class="go" type="button" disabled={!production} onclick={() => begin(true)}>
            {production ? "TAP TO START" : "LOADING…"}
          </button>
          <button class="quiet" type="button" disabled={!production} onclick={() => begin(false)}>
            watch without sound
          </button>
        {/if}
      </div>
    {/if}
  </main>

  <footer class="transport">
    <button type="button" class="play" aria-label={playing ? "Pause" : ended ? "Replay" : "Play"} onclick={toggle}>
      {playing ? "❚❚" : ended ? "↺" : "▶"}
    </button>
    <div class="scrub">
      <input
        type="range"
        min="0"
        max={duration}
        step="0.01"
        value={t}
        oninput={scrub}
        aria-label="Timeline"
        style:--p={duration ? t / duration : 0}
      />
      <div class="ticks" aria-hidden="true">
        {#each marks as m, i (i)}<i style:left="{m * 100}%"></i>{/each}
      </div>
    </div>
    <span class="clock">{clock(t)}<small>/{clock(duration)}</small></span>
    <button type="button" class="chip" class:on={sound} aria-pressed={sound} onclick={() => setSound(!sound)}>
      SND
    </button>
    <button type="button" class="chip" onclick={openLibrary}>LIB</button>
  </footer>

  {#if drawer}
    <button type="button" class="scrim" aria-label="Close the library" onclick={() => (drawer = false)}></button>
    <section class="drawer" aria-label="Asset library">
      <header>
        <b>ASSET LIBRARY</b>
        <span>firebase · sprites/</span>
        <button type="button" class="chip" onclick={() => (drawer = false)}>CLOSE</button>
      </header>
      {#if libraryState === "loading"}
        <p class="note">READING THE LIBRARY…</p>
      {:else if libraryState === "error"}
        <p class="note err">COULDN'T REACH FIREBASE</p>
      {:else}
        <p class="note">Tap an asset to drop it into the shot.</p>
        <ul>
          {#each assets as a (a.name)}
            <li>
              <button type="button" onclick={() => place(a)}>
                <span class="thumb">
                  {#await spriteURL(a.frames[0]) then src}
                    {#if src}<img {src} alt="" />{/if}
                  {/await}
                </span>
                <span class="name">{a.name}</span>
                <small>{a.frames.length} {a.frames.length === 1 ? "frame" : "frames"}</small>
                {#if castNames.has(a.name)}<em>IN S0</em>{/if}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}
</div>

<style>
  .app {
    --pink: oklch(0.66 0.25 5);
    --cyan: oklch(0.88 0.15 200);
    --px: 2;
    position: fixed;
    inset: 0;
    display: grid;
    grid-template-rows: auto 1fr auto;
    background: #07040c;
    color: var(--ink, #fff);
    font-family: var(--font-mono, monospace);
    overflow: hidden;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
  }
  @media (min-width: 640px) and (min-height: 640px) {
    .app {
      --px: 3;
    }
  }

  button {
    font: inherit;
    color: inherit;
    cursor: pointer;
  }

  /* --------------------------------------------------------------- hud -- */
  .hud {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: calc(env(safe-area-inset-top, 0px) + 10px) 14px 10px;
    border-bottom: 1px solid oklch(0.66 0.25 5 / 0.35);
    font-size: 12px;
    letter-spacing: 0.12em;
    z-index: 3;
  }
  .brand b {
    font-family: var(--font-display, sans-serif);
    font-weight: 800;
    color: var(--pink);
  }
  .brand span {
    margin-left: 8px;
    color: var(--cyan);
  }
  .meter {
    display: flex;
    gap: 12px;
    font-variant-numeric: tabular-nums;
  }
  .bpm {
    color: var(--cyan);
  }
  .turbo .bpm {
    color: var(--select, #f6ff4a);
  }

  /* ------------------------------------------------------------- stage -- */
  .stage {
    position: relative;
    overflow: hidden;
    isolation: isolate;
  }
  .sky {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(ellipse 80% 55% at 50% 70%, oklch(0.35 0.16 330 / 0.55), transparent 70%),
      linear-gradient(#0b0614, #1a0b24 60%, #07040c);
    transition: filter 0.4s;
  }
  .turbo .sky {
    filter: hue-rotate(calc(var(--em-bar-phase, 0) * 360deg)) saturate(1.6);
  }
  .floor {
    position: absolute;
    left: -50%;
    right: -50%;
    bottom: 0;
    height: 30%;
    background:
      repeating-linear-gradient(90deg, oklch(0.66 0.25 5 / 0.45) 0 2px, transparent 2px 48px),
      repeating-linear-gradient(0deg, oklch(0.66 0.25 5 / 0.45) 0 2px, transparent 2px 28px),
      linear-gradient(#1a0b24, #000);
    transform: perspective(320px) rotateX(58deg);
    transform-origin: 50% 100%;
    opacity: calc(0.55 + (1 - var(--em-beat-phase, 0)) * 0.35);
  }

  /* Pink Bear: one strip of frames, the frame picked from the timeline's time,
     a hop on every beat straight from --em-beat-phase. */
  .bear-wrap {
    position: absolute;
    left: 50%;
    bottom: 13%;
    translate: -50% 0;
    animation: drop-in 0.5s cubic-bezier(0.3, 1.5, 0.6, 1) both;
    z-index: 2;
  }
  .bear {
    --hop: 6px;
    width: calc(var(--fw) * var(--px) * 1px);
    height: calc(var(--fh) * var(--px) * 1px);
    background-repeat: no-repeat;
    background-size: calc(var(--fw) * var(--n) * var(--px) * 1px) calc(var(--fh) * var(--px) * 1px);
    background-position: calc(var(--f) * var(--fw) * var(--px) * -1px) 0;
    image-rendering: pixelated;
    translate: 0 calc((1 - var(--em-beat-phase, 1)) * (1 - var(--em-beat-phase, 1)) * var(--hop) * -1);
  }
  .turbo .bear {
    --hop: 18px;
    filter: drop-shadow(0 0 10px oklch(0.66 0.25 5 / 0.8));
  }

  .roster {
    position: absolute;
    top: 14px;
    left: 0;
    right: 0;
    display: flex;
    justify-content: center;
    gap: 10px;
    padding: 0 12px;
    z-index: 2;
  }
  .slot {
    flex: 1;
    max-width: 120px;
    display: grid;
    justify-items: center;
    gap: 4px;
    padding: 8px 4px;
    border: 2px dashed oklch(0.88 0.15 200 / 0.6);
    background: oklch(0.2 0.05 260 / 0.6);
    font-size: 10px;
    letter-spacing: 0.08em;
    animation: pop 0.35s cubic-bezier(0.3, 1.6, 0.6, 1) both;
    scale: calc(1 + (1 - var(--em-beat-phase, 1)) * 0.05);
  }
  .slot:nth-child(2) {
    animation-delay: 0.12s;
  }
  .slot:nth-child(3) {
    animation-delay: 0.24s;
  }
  .slot i {
    font-style: normal;
    font-family: var(--font-display, sans-serif);
    font-size: 26px;
    color: var(--cyan);
  }
  .slot.hit {
    border-color: var(--error, #ff5b66);
    color: var(--error, #ff5b66);
    animation: jitter 0.08s steps(2) infinite;
  }

  .cameo {
    position: absolute;
    bottom: 12%;
    translate: -50% 0;
    animation: drop-in 0.45s cubic-bezier(0.3, 1.5, 0.6, 1) both;
    z-index: 1;
  }
  .cameo.fly {
    bottom: 52%;
    animation:
      drop-in 0.45s cubic-bezier(0.3, 1.5, 0.6, 1) both,
      bob 1.2s ease-in-out 0.45s infinite alternate;
  }
  .carded .cameo,
  .carded .roster {
    opacity: 0.12;
    transition: opacity 0.3s;
  }
  .cameo.extra {
    bottom: 6%;
    z-index: 3;
  }
  .cameo img {
    display: block;
    height: auto;
    width: auto;
    max-width: 30vw;
    image-rendering: pixelated;
    zoom: var(--px);
    translate: 0 calc((1 - var(--em-beat-phase, 1)) * -3px);
  }
  .missing {
    display: block;
    padding: 6px;
    border: 1px dashed var(--line-hi, #666);
    font-size: 10px;
  }

  .subtitle {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: calc(10px + env(safe-area-inset-bottom, 0px) * 0);
    padding: 10px 14px 12px;
    background: rgb(0 0 0 / 0.72);
    border-left: 3px solid var(--pink);
    z-index: 4;
    animation: rise 0.25s ease-out both;
  }
  .subtitle p {
    margin: 4px 0 0;
    font-size: 16px;
    line-height: 1.35;
    color: #fff;
    text-wrap: balance;
  }
  .who {
    font-family: var(--font-display, sans-serif);
    font-size: 10px;
    letter-spacing: 0.2em;
    color: var(--cyan);
  }
  .who-pinkbear {
    color: var(--pink);
  }
  .who-boot {
    color: var(--ok, #58e05f);
  }

  .card {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    text-align: center;
    gap: 10px;
    padding: 20px;
    z-index: 5;
  }
  .card.title {
    background: rgb(0 0 0 / 0.55);
  }
  .card.title h1,
  .gate h1 {
    margin: 0;
    font-family: var(--font-display, sans-serif);
    font-weight: 900;
    font-size: clamp(34px, 11vw, 72px);
    letter-spacing: 0.06em;
    line-height: 1;
    color: var(--pink);
    text-shadow: 3px 3px 0 #000, 0 0 24px oklch(0.66 0.25 5 / 0.8);
  }
  .card.title h1 {
    animation: slam 0.5s cubic-bezier(0.2, 1.6, 0.5, 1) both;
    scale: calc(1 + (1 - var(--em-beat-phase, 1)) * 0.04);
  }
  .card.title p,
  .gate .sub {
    margin: 0;
    color: var(--cyan);
    letter-spacing: 0.08em;
    font-size: clamp(11px, 3.4vw, 16px);
  }
  .card.title small {
    color: var(--ok, #58e05f);
    letter-spacing: 0.2em;
  }
  .card.credits {
    background: rgb(0 0 0 / 0.82);
    gap: 18px;
  }
  .card.credits div {
    display: grid;
    gap: 4px;
    animation: rise 0.6s ease-out both;
  }
  .card.credits div:nth-child(2) {
    animation-delay: 0.6s;
  }
  .card.credits div:nth-child(3) {
    animation-delay: 1.2s;
  }
  .card.credits div:nth-child(4) {
    animation-delay: 1.8s;
  }
  .card.credits small {
    font-size: 10px;
    letter-spacing: 0.22em;
    color: var(--cyan);
  }
  .card.credits b {
    font-family: var(--font-display, sans-serif);
    font-size: clamp(13px, 4vw, 20px);
    letter-spacing: 0.06em;
  }

  .flash {
    position: absolute;
    inset: 0;
    background: #fff;
    pointer-events: none;
    z-index: 6;
    animation: flash 0.22s ease-out both;
  }

  .gate {
    position: absolute;
    inset: 0;
    z-index: 7;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 14px;
    padding: 24px;
    text-align: center;
    background:
      radial-gradient(ellipse at 50% 40%, oklch(0.3 0.14 330 / 0.7), transparent 70%),
      #07040c;
  }
  .gate .go {
    margin-top: 18px;
    padding: 16px 28px;
    border: 2px solid var(--pink);
    background: oklch(0.66 0.25 5 / 0.18);
    font-family: var(--font-display, sans-serif);
    font-weight: 800;
    letter-spacing: 0.18em;
    animation: blink 1.1s steps(2) infinite;
  }
  .gate .quiet {
    border: 0;
    background: none;
    color: var(--ink-dim, #aaa);
    text-decoration: underline;
    font-size: 13px;
    padding: 8px;
  }
  .gate button:disabled {
    opacity: 0.5;
    animation: none;
  }
  .err {
    color: var(--error, #ff5b66);
  }

  /* ---------------------------------------------------------- transport -- */
  .transport {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px calc(env(safe-area-inset-bottom, 0px) + 10px);
    border-top: 1px solid oklch(0.66 0.25 5 / 0.35);
    background: #0b0612;
    z-index: 8;
  }
  .play {
    flex: none;
    width: 44px;
    height: 44px;
    border: 2px solid var(--pink);
    background: oklch(0.66 0.25 5 / 0.2);
    font-size: 16px;
  }
  .scrub {
    position: relative;
    flex: 1;
    min-width: 0;
    height: 44px;
    display: grid;
    align-items: center;
  }
  .scrub input {
    width: 100%;
    margin: 0;
    height: 44px;
    background: transparent;
    appearance: none;
    -webkit-appearance: none;
  }
  .scrub input::-webkit-slider-runnable-track {
    height: 6px;
    background: linear-gradient(90deg, var(--pink) calc(var(--p) * 100%), oklch(1 0 0 / 0.15) 0);
  }
  .scrub input::-moz-range-track {
    height: 6px;
    background: linear-gradient(90deg, var(--pink) calc(var(--p) * 100%), oklch(1 0 0 / 0.15) 0);
  }
  .scrub input::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 18px;
    height: 18px;
    margin-top: -6px;
    border: 2px solid #fff;
    background: var(--pink);
  }
  .scrub input::-moz-range-thumb {
    width: 14px;
    height: 14px;
    border: 2px solid #fff;
    border-radius: 0;
    background: var(--pink);
  }
  .ticks {
    position: absolute;
    left: 9px;
    right: 9px;
    top: 50%;
    height: 14px;
    translate: 0 -50%;
    pointer-events: none;
  }
  .ticks i {
    position: absolute;
    top: 0;
    width: 2px;
    height: 4px;
    background: var(--cyan);
  }
  .clock {
    flex: none;
    font-variant-numeric: tabular-nums;
    font-size: 13px;
  }
  .clock small {
    color: var(--ink-dim, #aaa);
  }
  .chip {
    flex: none;
    min-width: 44px;
    height: 44px;
    padding: 0 8px;
    border: 1px solid var(--line-hi, #666);
    background: transparent;
    font-size: 11px;
    letter-spacing: 0.12em;
  }
  .chip.on {
    border-color: var(--cyan);
    color: var(--cyan);
  }
  @media (max-width: 380px) {
    .clock small {
      display: none;
    }
  }

  /* ------------------------------------------------------------ library -- */
  .scrim {
    position: fixed;
    inset: 0;
    border: 0;
    background: rgb(0 0 0 / 0.5);
    z-index: 9;
  }
  .drawer {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    max-height: 72dvh;
    display: grid;
    grid-template-rows: auto auto 1fr;
    background: #0e0818;
    border-top: 2px solid var(--pink);
    z-index: 10;
    animation: sheet 0.25s ease-out both;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
  .drawer header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    font-size: 12px;
    letter-spacing: 0.12em;
  }
  .drawer header b {
    font-family: var(--font-display, sans-serif);
    color: var(--pink);
  }
  .drawer header span {
    flex: 1;
    color: var(--ink-dim, #aaa);
  }
  .note {
    margin: 0;
    padding: 0 12px 8px;
    font-size: 12px;
    color: var(--ink-dim, #aaa);
  }
  .drawer ul {
    list-style: none;
    margin: 0;
    padding: 0 12px 16px;
    overflow-y: auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 8px;
  }
  .drawer li button {
    position: relative;
    width: 100%;
    display: grid;
    justify-items: center;
    gap: 4px;
    padding: 8px 4px;
    border: 1px solid oklch(1 0 0 / 0.14);
    background: oklch(0.2 0.04 300 / 0.6);
  }
  .thumb {
    width: 64px;
    height: 64px;
    display: grid;
    place-items: center;
  }
  .thumb img {
    max-width: 64px;
    max-height: 64px;
    image-rendering: pixelated;
    object-fit: contain;
    width: 100%;
    height: 100%;
  }
  .name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
  }
  .drawer small {
    font-size: 10px;
    color: var(--ink-dim, #aaa);
  }
  .drawer em {
    position: absolute;
    top: 4px;
    right: 4px;
    font-style: normal;
    font-size: 9px;
    padding: 1px 4px;
    background: var(--pink);
    color: #000;
    letter-spacing: 0.1em;
  }

  /* ---------------------------------------------------------- keyframes -- */
  @keyframes drop-in {
    from {
      translate: -50% -120vh;
    }
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: scale(0.4);
    }
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
  }
  @keyframes slam {
    from {
      opacity: 0;
      transform: scale(2.4);
    }
  }
  @keyframes flash {
    from {
      opacity: 0.85;
    }
    to {
      opacity: 0;
    }
  }
  @keyframes bob {
    to {
      transform: translateY(-14px);
    }
  }
  @keyframes jitter {
    50% {
      transform: translate(2px, -1px) skewX(-8deg);
    }
  }
  @keyframes blink {
    50% {
      border-color: var(--cyan);
      color: var(--cyan);
    }
  }
  @keyframes sheet {
    from {
      transform: translateY(100%);
    }
  }
</style>
