<script>
  // One frame (or a loop of frames) cut from a game atlas with CSS: the
  // atlas PNG is the background, scaled whole, and shifted to the frame.
  import { loadAtlas } from "./atlas.js";

  let { atlas = "game", frames, fps = 8, scale = 2, label = "", style = "" } =
    $props();

  let data = $state(null);
  let tick = $state(0);
  const list = $derived(Array.isArray(frames) ? frames : [frames]);

  $effect(() => {
    let live = true;
    loadAtlas(atlas).then((a) => {
      if (live) data = a;
    }).catch(() => {});
    return () => (live = false);
  });

  $effect(() => {
    if (list.length < 2) return;
    const id = setInterval(() => (tick = tick + 1), 1000 / fps);
    return () => clearInterval(id);
  });

  const f = $derived(data ? data.frames[list[tick % list.length]] : null);
  // Every frame of a loop sits in a box as big as the loop's largest, so the
  // sprite doesn't jump as it animates.
  const box = $derived.by(() => {
    if (!data) return null;
    let w = 0, h = 0;
    for (const n of list) {
      const r = data.frames[n];
      if (r) (w = Math.max(w, r.w)), (h = Math.max(h, r.h));
    }
    return { w, h };
  });
</script>

{#if data && f && box}
  <span
    class="sprite"
    role={label ? "img" : undefined}
    aria-label={label || undefined}
    aria-hidden={label ? undefined : "true"}
    style="width:{box.w * scale}px;height:{box.h * scale}px;{style}"
  >
    <span
      style="width:{f.w * scale}px;height:{f.h * scale}px;background-image:url({data.image});background-size:{data.w *
        scale}px {data.h * scale}px;background-position:{-f.x * scale}px {-f.y *
        scale}px"
    ></span>
  </span>
{:else}
  <span class="sprite" aria-hidden="true" style={style}></span>
{/if}

<style>
  .sprite {
    display: inline-flex;
    align-items: flex-end;
    justify-content: center;
  }
  .sprite > span {
    display: block;
    background-repeat: no-repeat;
    image-rendering: pixelated;
  }
</style>
