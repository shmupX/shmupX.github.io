<script>
  // WORD CLOUD on the stage: project.cloud.text (a ranked list, see
  // wordcloud.js) laid out as a cloud that builds itself to the track's beat.
  // All the drawing is wordcloud.js's drawCloud, worked out from t alone, so
  // scrubbing, pausing and scripts/render-cloud.mjs (the MP4 renderer) all
  // draw the same frame.
  import { onDestroy, onMount } from "svelte";
  import { drawCloud, prepareCloud } from "./wordcloud.js";

  let { t = 0, project, analysis = null, duration = 0 } = $props();

  let canvas = $state(null);
  let size = $state({ w: 0, h: 0 });
  let font = $state("monospace");
  let fontReady = $state(0); // bumps when the display font has loaded

  const dpr = () => Math.min(2, globalThis.devicePixelRatio || 1);

  // The layout only changes with the list, the stage's size or the track.
  const prep = $derived.by(() => {
    void fontReady;
    const text = project.cloud?.text || "";
    const W = Math.round(size.w * dpr());
    const H = Math.round(size.h * dpr());
    if (!text.trim() || W < 10 || H < 10) return null;
    const measureCtx = document.createElement("canvas").getContext("2d");
    return prepareCloud(text, {
      w: W,
      h: H,
      font,
      measureCtx,
      bpm: analysis?.bpm || project.bpm || 120,
      offset: analysis?.bpm ? analysis.offset || 0 : project.offset || 0,
      beatsPerBar: project.beatsPerBar || 4,
      duration,
    });
  });

  function levelAt(time) {
    const lv = analysis?.level;
    if (!lv?.length) return 0;
    return lv[Math.max(0, Math.min(lv.length - 1, Math.floor(time * (analysis.rate || 100))))] || 0;
  }

  let stopResize = () => {};
  onMount(() => {
    font = getComputedStyle(canvas).getPropertyValue("--font-display").trim() || "monospace";
    document.fonts?.load?.(`700 40px ${font}`).then(() => fontReady++, () => {});
    const ro = new ResizeObserver(() => (size = { w: canvas.clientWidth, h: canvas.clientHeight }));
    ro.observe(canvas);
    stopResize = () => ro.disconnect();
  });
  onDestroy(() => stopResize());

  $effect(() => {
    const p = prep;
    const time = t;
    if (!canvas || !p) return;
    if (canvas.width !== p.w || canvas.height !== p.h) {
      canvas.width = p.w;
      canvas.height = p.h;
    }
    drawCloud(canvas.getContext("2d"), p, time, levelAt);
  });
</script>

<canvas class="cloud" bind:this={canvas} aria-hidden="true"></canvas>

<style>
  .cloud { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
</style>
