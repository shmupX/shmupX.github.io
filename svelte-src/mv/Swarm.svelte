<script>
  // PYRAMID SWARM on the stage (swarm.js): the pyramid hero on his sun disc,
  // with hordes from the tombs coming at him from every side in time with the
  // track, a shot on every snare, shockwaves on the big hits, and the whole
  // swarm blown up from the middle out on the song's last big hit. Drawn
  // small and blown up with hard pixel edges. All of it is worked out from t
  // and the track's analysis, so scrubbing, pausing and
  // scripts/render-viz.mjs --stage swarm (the MP4 renderer) draw the same
  // frame. With no decoded track it follows the project's BPM grid.
  import { gridAnalysis } from "./arcade.js";
  import { loadSprite, peekSprite } from "./spritex.js";
  import { prepareSwarm } from "./swarm.js";

  let { t = 0, project, analysis = null } = $props();

  let canvas = $state(null);
  let tick = $state(0); // bumps when a sheet arrives, so a paused stage redraws
  let fontsReady = $state(0);

  const tall = $derived.by(() => {
    const [w, h] = String(project.aspect || "16:9").split(":").map(Number);
    return h > w;
  });

  const swarm = $derived.by(() => {
    const heard = analysis?.level?.length ? analysis : gridAnalysis(project);
    const o = project.swarm || {};
    return prepareSwarm(heard, { tall, title: o.title, artist: o.artist });
  });

  // spriteX sheets by name, read in place (spritex.js caches them).
  const entry = (name) => ({ id: `atlas:${name}`, name, kind: "atlas" });
  $effect(() => {
    for (const name of swarm.names) loadSprite(entry(name)).then(() => tick++);
  });
  const sheet = (name) => peekSprite(entry(name)) ?? null;

  $effect(() => {
    const face = new FontFace("Athena", "url(/games/2028-ai/assets/fonts/athenaFont.ttf)");
    face.load().then((f) => (document.fonts.add(f), fontsReady++), () => {});
  });

  $effect(() => {
    const s = swarm;
    const time = t;
    void tick;
    void fontsReady;
    if (!canvas || !s) return;
    if (canvas.width !== s.w || canvas.height !== s.h) {
      canvas.width = s.w;
      canvas.height = s.h;
    }
    s.draw(canvas.getContext("2d"), time, sheet);
  });
</script>

<div class="swarm" aria-hidden="true">
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  .swarm { position: absolute; inset: 0; background: #4a2616; pointer-events: none; overflow: hidden; }
  canvas { width: 100%; height: 100%; display: block; image-rendering: pixelated; }
</style>
