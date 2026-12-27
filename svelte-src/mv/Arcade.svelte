<script>
  // ARCADE on the stage: an early-90s arcade street-fight scene that moves
  // to the track (arcade.js). Drawn small and blown up with hard pixel edges,
  // with scanlines over it. All of it is worked out from t and the track's
  // analysis, so scrubbing, pausing and scripts/render-arcade.mjs (the MP4
  // renderer) all draw the same frame.
  import { onMount } from "svelte";
  import { gridAnalysis, prepareArcade } from "./arcade.js";

  // cues: the moves to play ({ t, move, v }) from the EVENTS lanes and
  // triggers; with none, the track's own hits drive the fighters.
  let { t = 0, project, analysis = null, cues = null } = $props();

  let canvas = $state(null);
  let fontsReady = $state(0);

  const tall = $derived.by(() => {
    const [w, h] = String(project.aspect || "16:9").split(":").map(Number);
    return h > w;
  });

  const arc = $derived.by(() => {
    void fontsReady;
    const heard = analysis?.level?.length ? analysis : gridAnalysis(project);
    const o = project.arcade || {};
    return prepareArcade(heard, { tall, intro: "full", title: o.title, artist: o.artist, subtitle: o.subtitle, cues: cues?.length ? cues : null });
  });

  onMount(() => {
    // The arcade's two fonts, under the names arcade.js draws with.
    const faces = [
      new FontFace("Orbitron", "url(/editor/assets/fonts/Orbitron-Variable.woff2)", { weight: "400 900" }),
      new FontFace("Athena", "url(/games/2028-ai/assets/fonts/athenaFont.ttf)"),
    ];
    Promise.allSettled(faces.map((f) => f.load().then((ff) => document.fonts.add(ff)))).then(() => fontsReady++);
  });

  $effect(() => {
    const a = arc;
    const time = t;
    if (!canvas || !a) return;
    if (canvas.width !== a.w || canvas.height !== a.h) {
      canvas.width = a.w;
      canvas.height = a.h;
    }
    a.draw(canvas.getContext("2d"), time);
  });
</script>

<div class="arcade" aria-hidden="true">
  <canvas bind:this={canvas}></canvas>
  {#if !arc}<p>LISTENING…</p>{/if}
</div>

<style>
  .arcade { position: absolute; inset: 0; background: #0b0620; pointer-events: none; overflow: hidden; }
  canvas { width: 100%; height: 100%; display: block; image-rendering: pixelated; }
  /* scanlines and a vignette, as the MP4 renderer lays them over */
  .arcade::after {
    content: ""; position: absolute; inset: 0;
    background:
      radial-gradient(ellipse at center, transparent 55%, rgba(0, 0, 0, .55) 100%),
      repeating-linear-gradient(to bottom, transparent 0 3px, rgba(0, 0, 0, .32) 3px 4px);
  }
  p { position: absolute; inset: 0; display: grid; place-content: center; margin: 0; color: #ffd23f; font-family: var(--font-display); letter-spacing: .14em; }
</style>
