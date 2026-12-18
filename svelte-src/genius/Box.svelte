<script>
  // A cuboid standing on the street: footprint w×d at ground (x, y), height h,
  // lifted z off the floor. Same build as LP-OS's warehouse boxes: the top is
  // a flat face pushed up translateZ(h); the four walls are faces stood up
  // rotateX(-90deg) around their bottom edge, the two sides turned a further
  // rotateY(90deg). Faces are shaded from one color so the volume reads with
  // no lighting. `front` (a snippet) is drawn on the street-facing wall,
  // `side` (a snippet) on the wall at x + w.
  let {
    x = 0,
    y = 0,
    z = 0,
    w,
    d,
    h,
    color,
    top = "",
    frontBg = "",
    cls = "",
    front = undefined,
    side = undefined,
  } = $props();

  const shade = (amt) =>
    `color-mix(in oklab, ${color} ${100 - amt}%, black ${amt}%)`;
</script>

<div
  class="box3d {cls}"
  style:width="{w}px"
  style:height="{d}px"
  style:transform="translate3d({x}px, {y}px, {z}px)"
>
  <div
    class="face top"
    style:width="{w}px"
    style:height="{d}px"
    style:transform="translateZ({h}px)"
    style:background={top || shade(6)}
  ></div>
  <div
    class="face back"
    style:width="{w}px"
    style:height="{h}px"
    style:transform="translate3d(0px, {-h}px, 0px) rotateX(-90deg)"
    style:background={shade(30)}
  ></div>
  <div
    class="face side"
    style:width="{d}px"
    style:height="{h}px"
    style:transform="translate3d({-d / 2}px, {d / 2 - h}px, 0px) rotateX(-90deg) rotateY(90deg)"
    style:background={shade(42)}
  ></div>
  <div
    class="face side"
    style:width="{d}px"
    style:height="{h}px"
    style:transform="translate3d({w - d / 2}px, {d / 2 - h}px, 0px) rotateX(-90deg) rotateY(90deg)"
    style:background={shade(42)}
  >
    {@render side?.()}
  </div>
  <div
    class="face front"
    style:width="{w}px"
    style:height="{h}px"
    style:transform="translate3d(0px, {d - h}px, 0px) rotateX(-90deg)"
    style:background={frontBg || shade(16)}
  >
    {@render front?.()}
  </div>
</div>

<style>
  .box3d {
    position: absolute;
    left: 0;
    top: 0;
    transform-style: preserve-3d;
  }

  .face {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 50% 100%;
    transform-style: preserve-3d;
    backface-visibility: visible;
  }

  .top {
    transform-origin: 50% 50%;
  }
</style>
