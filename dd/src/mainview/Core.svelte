<script lang="ts">
  // The same dd-core.wasm, run in the view and (on desktop) in the Bun process.
  import { clickTrack } from "../shared/core";
  import { core, host } from "./lib/dd";

  let bpm = $state(128);
  let view = $state<{ version: number; hits: number; tempo: number; ms: number } | null>(null);
  let bun = $state<{ version: number; bpmSelfTest: number; platform: string } | null>(null);
  let error = $state("");

  async function run() {
    error = "";
    try {
      const c = await core();
      const rate = 44100;
      const pcm = clickTrack(bpm, 10, rate);
      const t0 = performance.now();
      const hits = c.onsets(pcm, rate);
      const tempo = c.tempo(hits, rate);
      view = { version: c.version, hits: hits.length, tempo, ms: performance.now() - t0 };
      if (host) bun = await host.request.coreInfo({});
    } catch (e) {
      error = String(e);
    }
  }

  $effect(() => {
    void bpm;
    run();
  });
</script>

<h2>DD-CORE</h2>
<p>
  Click track at
  <input type="range" min="70" max="180" bind:value={bpm} />
  <b>{bpm} BPM</b>, 10 seconds, run through the core's hit finder and tempo vote.
</p>

{#if view}
  <p>View: core v{view.version} found {view.hits} hits and heard <b>{view.tempo} BPM</b> in {view.ms.toFixed(1)} ms.</p>
{/if}
{#if bun}
  <p>Bun process ({bun.platform}): core v{bun.version}, self-test heard <b>{bun.bpmSelfTest} BPM</b> (expects 120).</p>
{:else if !host}
  <p class="dim">The Bun side answers here when DD runs as the desktop app.</p>
{/if}
{#if error}<p class="err">{error}</p>{/if}

<style>
  .dim { color: var(--dim); }
  .err { color: var(--hot); }
  input { vertical-align: middle; }
</style>
