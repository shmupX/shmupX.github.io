<script>
  // SPRITEX VISUALIZER on the stage: a music visualizer made only of spriteX
  // sprites (viz.js). A hero sprite pumps on the kicks, coin stacks rise like
  // a spectrum, sprites orbit once a bar and rain on the snares. Drawn small
  // and blown up with hard pixel edges. All of it is worked out from t and
  // the track's analysis, so scrubbing, pausing and scripts/render-viz.mjs
  // (the MP4 renderer) draw the same frame. With no decoded track it follows
  // the project's BPM grid.
  import { gridAnalysis } from "./arcade.js";
  import { loadSprite, peekSprite } from "./spritex.js";
  import { prepareViz, sheetBase } from "./viz.js";

  let { t = 0, project, analysis = null } = $props();

  let canvas = $state(null);
  let tick = $state(0); // bumps when a sheet arrives, so a paused stage redraws
  let fontsReady = $state(0);

  const tall = $derived.by(() => {
    const [w, h] = String(project.aspect || "16:9").split(":").map(Number);
    return h > w;
  });

  const viz = $derived.by(() => {
    const heard = analysis?.level?.length ? analysis : gridAnalysis(project);
    const o = project.viz || {};
    return prepareViz(heard, { tall, theme: o.theme || "dough", title: o.title, artist: o.artist });
  });

  // spriteX sheets by name, read in place (spritex.js caches them). A theme's
  // own sheets (viz.js sheetBase) are served with the site instead.
  const entry = (name) => {
    const base = sheetBase(project.viz?.theme || "dough", name);
    return base ? { id: `static:${base}${name}`, name, kind: "static", base } : { id: `atlas:${name}`, name, kind: "atlas" };
  };
  $effect(() => {
    for (const name of viz.names) loadSprite(entry(name)).then(() => tick++);
  });
  const sheet = (name) => peekSprite(entry(name)) ?? null;

  $effect(() => {
    const face = new FontFace("Athena", "url(/games/2028-ai/assets/fonts/athenaFont.ttf)");
    face.load().then((f) => (document.fonts.add(f), fontsReady++), () => {});
  });

  $effect(() => {
    const v = viz;
    const time = t;
    void tick;
    void fontsReady;
    if (!canvas || !v) return;
    if (canvas.width !== v.w || canvas.height !== v.h) {
      canvas.width = v.w;
      canvas.height = v.h;
    }
    v.draw(canvas.getContext("2d"), time, sheet);
  });
</script>

<div class="viz" aria-hidden="true">
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  .viz { position: absolute; inset: 0; background: #04140b; pointer-events: none; overflow: hidden; }
  canvas { width: 100%; height: 100%; display: block; image-rendering: pixelated; }
  .viz::after {
    content: ""; position: absolute; inset: 0;
    background: radial-gradient(ellipse at center, transparent 60%, rgba(0, 0, 0, .5) 100%);
  }
</style>
