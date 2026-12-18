<script>
  // One character, drawn from its sheet in place and stepped by the page's
  // clock at its own speed (8 fps unless its sheet says, as the game
  // does), at a whole-pixel zoom.
  import { fitScale, drawFrame } from "./roll.js";

  let { sprite, clock = 0, maxH = 16, maxW = 20, zoom = 2, label = "" } = $props();
  let canvas = $state();

  const scale = $derived(sprite ? fitScale(sprite.frames[0], maxH, maxW) : 1);
  const w = $derived(sprite ? Math.max(1, Math.ceil(sprite.frames[0].sw * scale)) : maxW);
  const h = $derived(sprite ? Math.max(1, Math.ceil(sprite.frames[0].sh * scale)) : maxH);

  $effect(() => {
    if (!canvas || !sprite) return;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, w, h);
    const f = sprite.frames[Math.floor(clock * (sprite.fps || 8)) % sprite.frames.length];
    drawFrame(ctx, sprite.sheet, f, w / 2, h, scale);
  });
</script>

{#if sprite}
  <canvas bind:this={canvas} width={w} height={h} style:width="{w * zoom}px" style:height="{h * zoom}px"
    aria-label={label || undefined} aria-hidden={label ? undefined : "true"}></canvas>
{:else}
  <span class="blank" style:width="{maxW * zoom}px" style:height="{maxH * zoom}px"></span>
{/if}

<style>
  canvas {
    image-rendering: pixelated;
    display: block;
  }
  .blank {
    display: block;
  }
</style>
