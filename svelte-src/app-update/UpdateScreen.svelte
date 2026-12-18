<script>
  // The update screen every Android build of a shmupX game shows when a push
  // to GitHub has something new for it: the game files the update channel
  // carries (played from a restart), or a whole new APK (handed to Android's
  // installer). The look follows the one Daniel pointed at: a big title, a
  // wavy live progress bar, a line on what happens next, version / size /
  // date cards, the changelog, and one button at the bottom.
  //
  // It only shows what app-updater.js tells it; every word and number comes
  // in through show() and set(), and the buttons call back into the updater.
  import { onDestroy } from "svelte";

  let open = $state(false);
  let m = $state({
    appName: "",
    title: "",
    note: "",
    version: "",
    size: "",
    date: "",
    progress: null, // 0..1, or null for "working, no figure yet"
    showProgress: false,
    changelog: null, // { headline, summary, highlights: [] }
    primary: null, // { label, disabled, run }
    secondary: null, // { label, run }
    tone: "", // "" | "warn"
  });

  export function show(model) {
    m = { ...m, ...model };
    open = true;
  }
  export function set(patch) {
    m = { ...m, ...patch };
  }
  export function hide() {
    open = false;
  }

  // ---- the wavy bar ----------------------------------------------------
  let width = $state(320);
  let phase = $state(0);
  let sweep = $state(0);
  const H = 16;
  const MID = H / 2;
  const AMP = 3;
  const LEN = 22; // one wave, px
  const GAP = 8; // between the wave and the track
  const reduce = typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  let raf = 0;
  let last = 0;
  function tick(t) {
    const dt = last ? Math.min(64, t - last) : 16;
    last = t;
    if (!reduce) phase = (phase + dt * 0.012) % (Math.PI * 2);
    sweep = (sweep + dt / 1400) % 1;
    raf = requestAnimationFrame(tick);
  }
  $effect(() => {
    if (open && m.showProgress) {
      last = 0;
      raf = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(raf);
    }
  });
  onDestroy(() => cancelAnimationFrame(raf));

  function wave(x0, x1) {
    if (x1 - x0 < 2) return "";
    let d = "";
    for (let x = x0; x <= x1; x += 2) {
      const y = MID + AMP * Math.sin((x / LEN) * Math.PI * 2 - phase);
      d += (d ? " L" : "M") + x.toFixed(1) + " " + y.toFixed(2);
    }
    return d;
  }

  // Determinate: the wave fills from the left, the flat track is what is
  // left. Indeterminate: a stretch of wave travels along the track.
  let bar = $derived.by(() => {
    const w = Math.max(40, width);
    const ends = AMP + 1;
    if (m.progress == null) {
      const span = w * 0.42;
      const start = -span + sweep * (w + span);
      const a = Math.max(ends, start);
      const b = Math.min(w - ends, start + span);
      return {
        wave: wave(a, b),
        tracks: [
          [ends, a - GAP],
          [b + GAP, w - ends],
        ].filter(([x, y]) => y - x > 1),
      };
    }
    const p = Math.max(0, Math.min(1, m.progress));
    const fill = ends + p * (w - ends * 2);
    return {
      wave: wave(ends, fill),
      tracks: p >= 1 ? [] : [[Math.min(w - ends, fill + GAP), w - ends]].filter(([x, y]) => y - x > 1),
    };
  });

  function back() {
    if (m.secondary && m.secondary.run) m.secondary.run();
  }
  function primary() {
    if (m.primary && !m.primary.disabled && m.primary.run) m.primary.run();
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (open && (e.key === "Escape" || e.key === "Backspace") && m.secondary) {
      e.preventDefault();
      back();
    }
  }}
/>

<div class="aus" class:open role="dialog" aria-modal="true" aria-label={m.title}>
  <div class="top">
    {#if m.secondary}
      <button type="button" class="back" aria-label={m.secondary.label} onclick={back}>
        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
          <path d="M20 12H5m6-7-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2"
            stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    {/if}
  </div>

  <div class="scroll">
    <h1>{m.title}</h1>

    {#if m.showProgress}
      <div class="bar" bind:clientWidth={width}>
        <svg width={width} height={H} viewBox="0 0 {width} {H}" aria-hidden="true">
          {#each bar.tracks as [a, b]}
            <line x1={a} y1={MID} x2={b} y2={MID} class="track" />
          {/each}
          {#if bar.wave}
            <path d={bar.wave} class="wave" />
          {/if}
        </svg>
        <span class="sr" role="progressbar" aria-valuemin="0" aria-valuemax="100"
          aria-valuenow={m.progress == null ? undefined : Math.round(m.progress * 100)}></span>
      </div>
    {/if}

    {#if m.note}
      <p class="note" class:warn={m.tone === "warn"}>{m.note}</p>
    {/if}

    <div class="cards">
      {#if m.version}
        <div class="card main">
          <span class="k">{m.appName} version</span>
          <b>{m.version}</b>
        </div>
      {/if}
      <div class="row">
        {#if m.size}
          <div class="card"><span class="k">Update size</span><b>{m.size}</b></div>
        {/if}
        {#if m.date}
          <div class="card"><span class="k">Date</span><b>{m.date}</b></div>
        {/if}
      </div>
    </div>

    {#if m.changelog}
      <h2>Changelog</h2>
      {#if m.changelog.headline}
        <h3>{m.changelog.headline}</h3>
      {/if}
      {#if m.changelog.summary}
        <p class="summary">{m.changelog.summary}</p>
      {/if}
      {#if m.changelog.highlights && m.changelog.highlights.length}
        <h3 class="hl">Highlights</h3>
        <ul>
          {#each m.changelog.highlights as h}
            <li>{h}</li>
          {/each}
        </ul>
      {/if}
    {/if}
  </div>

  {#if m.primary || m.secondary}
    <div class="foot">
      {#if m.secondary}
        <button type="button" class="later" onclick={back}>{m.secondary.label}</button>
      {/if}
      {#if m.primary}
        <button type="button" class="install" disabled={m.primary.disabled} onclick={primary}>
          {m.primary.label}
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .aus {
    position: fixed;
    inset: 0;
    z-index: 2147483000;
    display: flex;
    flex-direction: column;
    background: #13110c;
    color: #f2e8d2;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    padding: env(safe-area-inset-top, 0) env(safe-area-inset-right, 0)
      env(safe-area-inset-bottom, 0) env(safe-area-inset-left, 0);
    transform: translateY(100%);
    opacity: 0;
    transition: transform 0.24s ease-out, opacity 0.24s ease-out;
    -webkit-user-select: none;
    user-select: none;
    touch-action: pan-y;
  }
  .aus.open {
    transform: none;
    opacity: 1;
  }
  .top {
    height: 64px;
    flex: none;
    display: flex;
    align-items: center;
    padding: 0 10px;
  }
  .back {
    width: 48px;
    height: 48px;
    border: 0;
    border-radius: 24px;
    background: transparent;
    color: inherit;
    display: grid;
    place-items: center;
  }
  .back:active {
    background: #2a2418;
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
    padding: 4px 18px 18px;
    -webkit-overflow-scrolling: touch;
  }
  h1 {
    font-size: 34px;
    line-height: 1.15;
    font-weight: 700;
    margin: 10px 0 18px;
    letter-spacing: -0.01em;
  }
  .bar {
    width: 100%;
    height: 16px;
    margin: 0 0 10px;
  }
  .bar svg {
    display: block;
  }
  .track {
    stroke: #5b4f33;
    stroke-width: 4;
    stroke-linecap: round;
  }
  .wave {
    fill: none;
    stroke: #e6cc8b;
    stroke-width: 4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .note {
    text-align: center;
    color: #cbbf9f;
    font-size: 14.5px;
    line-height: 1.45;
    margin: 0 4px 20px;
  }
  .note.warn {
    color: #f0b87a;
  }
  .cards {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin-bottom: 26px;
  }
  .row {
    display: flex;
    gap: 3px;
  }
  .card {
    flex: 1;
    min-width: 0;
    background: #40361f;
    border-radius: 6px;
    padding: 14px 18px 16px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .card.main {
    background: #66531f;
    border-radius: 24px 24px 6px 6px;
  }
  .row .card:first-child {
    border-bottom-left-radius: 24px;
  }
  .row .card:last-child {
    border-bottom-right-radius: 24px;
  }
  .row .card:only-child {
    border-radius: 6px 6px 24px 24px;
  }
  .cards > .card.main:only-child {
    border-radius: 24px;
  }
  .k {
    font-size: 15px;
    color: #e3d5b2;
    letter-spacing: 0.02em;
  }
  .card b {
    font-family: ui-monospace, "Roboto Mono", "Droid Sans Mono", monospace;
    font-weight: 500;
    font-size: 26px;
    letter-spacing: 0.04em;
    color: #f6edd6;
    overflow-wrap: anywhere;
  }
  h2 {
    font-size: 30px;
    font-weight: 700;
    margin: 0 0 14px;
  }
  h3 {
    font-size: 24px;
    font-weight: 700;
    margin: 0 0 6px;
    line-height: 1.2;
  }
  h3.hl {
    margin-top: 14px;
  }
  .summary {
    font-size: 16.5px;
    line-height: 1.5;
    margin: 0 0 6px;
    color: #eadfc6;
  }
  ul {
    margin: 6px 0 0;
    padding-left: 20px;
  }
  li {
    font-size: 16.5px;
    line-height: 1.5;
    margin-bottom: 8px;
    color: #eadfc6;
  }
  .foot {
    flex: none;
    display: flex;
    gap: 10px;
    padding: 10px 18px 14px;
  }
  .later {
    flex: 0 0 auto;
    height: 60px;
    padding: 0 22px;
    border: 1px solid #5b4f33;
    border-radius: 30px;
    background: transparent;
    color: #e6cc8b;
    font-size: 16px;
    font-weight: 600;
  }
  .later:active {
    background: #26221a;
  }
  .install {
    flex: 1 1 auto;
    width: 100%;
    height: 60px;
    border: 0;
    border-radius: 30px;
    background: #e6cc8b;
    color: #1d180c;
    font-size: 17px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }
  .install:active:not(:disabled) {
    background: #f3dc9f;
  }
  .install:disabled {
    background: #26221a;
    color: #6f6756;
  }
</style>
