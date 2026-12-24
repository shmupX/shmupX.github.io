<script>
  // LOADOUT: the weapons a web game's ship starts with.
  //
  // Four presets in the Dezaemon 2 cart's numbering (MAIN, SUB, CHARGE, BOMB;
  // the names are the cart editor's own ARMS page, decode-settings.js) and the
  // preset the ship starts on. The editor mounts this in its LOADOUT modal
  // (static/editor/index.html, showLoadoutEditor) and writes what comes back
  // into playerData.loadouts / playerData.startLoadout, which the runtime reads
  // in authoredDezaKit (static/games/2028-ai/game.bundle.js). Off means the
  // fields are removed and the game flies its own normal / big / 3-way shot.
  let { initial = null, onchange = () => {} } = $props();

  const MAIN = ["OFF", "VULCAN A", "VULCAN B", "MISSILE", "HOMING", "SHADOW", "WAVE", "BOUND"];
  const SUB = ["OFF", "H-MISSILE", "S-MISSILE", "G-MISSILE", "RF-LASER", "OPTION A", "OPTION B", "OPTION C"];
  const CHARGE = ["OFF", "CANNON", "LASER", "FIRE"];
  const BOMB = ["NONE · SP SPECIAL", "RED", "BLUE", "GREEN", "EDIT A", "EDIT B", "BIG", "WIPE"];

  const ROWS = [
    { key: "main", label: "MAIN", names: MAIN, hint: "the autofire shot" },
    { key: "sub", label: "SUB", names: SUB, hint: "missiles, laser or option pods" },
    { key: "charge", label: "CHARGE", names: CHARGE, hint: "hold SHIFT or a shoulder button" },
    { key: "bomb", label: "BOMB", names: BOMB, hint: "on the SP button, stock of 3" },
  ];

  // Preset 1 is the crossover kit a web game flies in MOD; 2-4 are the cart
  // writer's DEFAULT_LOADOUTS presets 2-4 (game-to-save.js).
  const DEFAULTS = [
    { main: 1, sub: 5, charge: 1, bomb: 0, bombVariant: false },
    { main: 2, sub: 2, charge: 1, bomb: 1, bombVariant: false },
    { main: 3, sub: 3, charge: 1, bomb: 2, bombVariant: false },
    { main: 4, sub: 4, charge: 1, bomb: 3, bombVariant: false },
  ];
  const CAPS = { main: 7, sub: 7, charge: 3, bomb: 7 };

  function field(v, cap) {
    const n = Math.floor(Number(v));
    return n >= 0 && n <= cap ? n : 0;
  }
  function clean(lo, fallback) {
    const src = lo && typeof lo === "object" ? lo : fallback;
    return {
      main: field(src.main, CAPS.main),
      sub: field(src.sub, CAPS.sub),
      charge: field(src.charge, CAPS.charge),
      bomb: field(src.bomb, CAPS.bomb),
      bombVariant: !!src.bombVariant,
    };
  }

  const had = !!(initial && Array.isArray(initial.loadouts) && initial.loadouts.length);
  let on = $state(had);
  let presets = $state(DEFAULTS.map((d, i) => clean(had ? initial.loadouts[i] : null, d)));
  let start = $state(had ? field(initial.startLoadout, 3) : 0);
  let open = $state(had ? field(initial.startLoadout, 3) : 0);

  function emit() {
    onchange(on ? { loadouts: presets.map((p) => ({ ...p })), startLoadout: start } : null);
  }
  function toggle() {
    on = !on;
    emit();
  }
  function pick(key, value) {
    presets[open][key] = Number(value);
    if (key === "bomb" && !presets[open].bomb) presets[open].bombVariant = false;
    emit();
  }
  function spin(checked) {
    presets[open].bombVariant = checked;
    emit();
  }
  function startHere() {
    start = open;
    emit();
  }
  function reset() {
    presets[open] = { ...DEFAULTS[open] };
    emit();
  }

  const summary = $derived.by(() => {
    const p = presets[start];
    return [MAIN[p.main], SUB[p.sub], CHARGE[p.charge], p.bomb ? BOMB[p.bomb] + (p.bombVariant ? " SPIN" : "") : "SP SPECIAL"]
      .join(" · ");
  });
</script>

<div class="lo">
  <button type="button" class="lo-toggle" class:on aria-pressed={on} onclick={toggle}>
    <span class="lo-pill">{on ? "ON" : "OFF"}</span>
    <span class="lo-toggle-txt">CUSTOM LOADOUT</span>
  </button>

  {#if !on}
    <p class="lo-note">
      The ship flies this game's own shot (normal, big, 3-way). Turn the loadout on to start it with Dezaemon weapons
      instead, in every mode.
    </p>
  {:else}
    <div class="lo-start">STARTS ON P{start + 1}: {summary}</div>

    <div class="lo-tabs" role="tablist" aria-label="Presets">
      {#each presets as _, i}
        <button
          type="button"
          role="tab"
          class="lo-tab"
          class:sel={open === i}
          aria-selected={open === i}
          onclick={() => (open = i)}
        >P{i + 1}{#if start === i}<span class="lo-star" aria-label="starting preset">★</span>{/if}</button>
      {/each}
    </div>

    <div class="lo-rows">
      {#each ROWS as row}
        <label class="lo-row">
          <span class="lo-lbl">{row.label}<span class="lo-hint">{row.hint}</span></span>
          <select value={presets[open][row.key]} onchange={(e) => pick(row.key, e.currentTarget.value)}>
            {#each row.names as name, v}
              <option value={v}>{name}</option>
            {/each}
          </select>
        </label>
      {/each}
      {#if presets[open].bomb}
        <label class="lo-check">
          <input type="checkbox" checked={presets[open].bombVariant} onchange={(e) => spin(e.currentTarget.checked)} />
          SPINNING BOMB (the cart's variant)
        </label>
      {/if}
    </div>

    <div class="lo-actions">
      <button type="button" class="menu-btn" disabled={start === open} onclick={startHere}>
        {start === open ? "★ STARTING PRESET" : "START ON P" + (open + 1)}
      </button>
      <button type="button" class="menu-btn" onclick={reset}>RESET P{open + 1}</button>
    </div>

    <p class="lo-note">
      Only the starting preset flies for now: weapon-change pickups don't switch presets yet. F, S and R pickups each
      raise the shot level. A bomb takes over the SP button. PLAY to try it, SAVE GAME to keep it.
    </p>
  {/if}
</div>

<style>
  .lo {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 0 4px 4px;
    font-size: var(--t-small-fixed, 12px);
    letter-spacing: 0.08em;
  }
  .lo-toggle {
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--surface-hi, #222);
    color: var(--ink, #eee);
    border: 1px solid var(--line-hi, #555);
    border-radius: 6px;
    padding: 8px 10px;
    font: inherit;
    font-weight: 700;
    letter-spacing: 0.16em;
    cursor: pointer;
    text-align: left;
  }
  .lo-pill {
    min-width: 3.2em;
    text-align: center;
    border-radius: 999px;
    padding: 2px 8px;
    background: var(--line, #444);
    color: var(--ink, #eee);
  }
  .lo-toggle.on .lo-pill {
    background: var(--ok, #3c6);
    color: var(--shade, #000);
  }
  .lo-start {
    font-weight: 700;
    letter-spacing: 0.12em;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .lo-tabs {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
  }
  .lo-tab {
    background: transparent;
    color: var(--ink, #eee);
    border: 1px solid var(--line, #444);
    border-radius: 6px;
    padding: 8px 0;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .lo-tab.sel {
    border-color: var(--ink, #eee);
    background: var(--surface-hi, #222);
  }
  .lo-star {
    margin-left: 4px;
    color: var(--ok, #3c6);
  }
  .lo-rows {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .lo-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
    align-items: center;
    gap: 8px;
  }
  .lo-lbl {
    display: flex;
    flex-direction: column;
    font-weight: 700;
    letter-spacing: 0.16em;
  }
  .lo-hint {
    font-weight: 400;
    letter-spacing: 0.04em;
    opacity: 0.6;
    text-transform: none;
  }
  .lo-row select {
    width: 100%;
    min-width: 0;
    background: var(--surface-hi, #222);
    color: var(--ink, #eee);
    border: 1px solid var(--line-hi, #555);
    border-radius: 4px;
    padding: 6px 8px;
    font: inherit;
    cursor: pointer;
  }
  .lo-check {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  .lo-actions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .lo-actions .menu-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .lo-note {
    margin: 0;
    opacity: 0.7;
    line-height: 1.5;
    letter-spacing: 0.04em;
  }
</style>
