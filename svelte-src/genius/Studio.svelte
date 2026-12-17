<script>
  // The studio window on the Codemonkey Games building: a lit room on the
  // upper floor with a computer on a desk. Its monitor shows a live, shrunk
  // frame of easierbycode.com/resume; tapping the computer flies up to it and
  // opens the page full screen (App.svelte's desktop view).
  //
  // The window is a flat panel stood up in front of the store's front wall
  // (x 570..860, wall at y 250), above the arcade sign. It stands a few px
  // proud of the wall: flush with it, taps fell through to the building.
  import { onMount } from "svelte";

  let { guard = () => true, onopen = () => {}, onhover = () => {} } = $props();

  const RESUME_URL = "https://easierbycode.com/resume";
  const X = 715; // centre, over the doors
  const W = 172;
  const H = 104;
  const LIFT = 122; // window sill height above the pavement
  const Y = 256; // where it stands; the wall is at 250

  const RESUME = {
    id: "resume",
    title: "DANIEL JOHNSON · RESUME",
    sub: "easierbycode.com/resume",
    url: RESUME_URL,
    tone: "oklch(0.86 0.22 130)",
    full: true,
    verb: "tap to open",
  };

  // The monitor's page loads a moment after the street, so the street draws
  // first.
  let src = $state("");
  onMount(() => {
    const t = setTimeout(() => (src = RESUME_URL), 1500);
    return () => clearTimeout(t);
  });

  function open() {
    if (!guard()) return;
    onopen(RESUME, {
      fx: X,
      fy: 250,
      cam: { fx: X, fy: 250, rx: -4, ry: 0, z: 760, y: 150 },
    });
  }

  function onkey(e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open();
    }
  }
</script>

<div
  class="studio"
  role="button"
  tabindex="0"
  aria-label="Computer: open easierbycode.com/resume full screen"
  onclick={open}
  onkeydown={onkey}
  onpointerenter={() => onhover(RESUME)}
  onpointerleave={() => onhover(null)}
  style:width="{W}px"
  style:height="{H}px"
  style:transform="translate3d({X - W / 2}px, {Y - H}px, {LIFT}px) rotateX(-90deg)"
>
  <div class="room">
    <span class="lamp"></span>
    <span class="poster">CODE<br />MONKEY</span>
    <div class="computer">
      <span class="monitor">
        <span class="screen">
          {#if src}
            <iframe {src} title="easierbycode.com/resume" tabindex="-1" loading="eager"></iframe>
          {/if}
          <span class="glare"></span>
        </span>
        <span class="led"></span>
      </span>
      <span class="neck"></span>
      <span class="foot"></span>
    </div>
    <span class="desk"></span>
    <span class="keys"></span>
    <span class="mug"></span>
  </div>
  <span class="frame"></span>
  <span class="sill"></span>
</div>

<style>
  .studio {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 50% 100%;
    transform-style: preserve-3d;
    cursor: pointer;
    outline: none;
  }

  .room {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background:
      radial-gradient(ellipse 60% 70% at 30% 0%, #ffe3a366, transparent 70%),
      linear-gradient(#20263a, #121626 70%, #0b0e18);
  }

  .lamp {
    position: absolute;
    left: 22%;
    top: 0;
    width: 22px;
    height: 7px;
    margin-left: -11px;
    border-radius: 0 0 11px 11px;
    background: #ffe3a3;
    box-shadow: 0 0 22px 6px #ffe3a399;
  }

  .poster {
    position: absolute;
    right: 10px;
    top: 12px;
    padding: 3px 4px;
    border: 1px solid oklch(0.86 0.22 130);
    background: #0b0d18;
    color: oklch(0.86 0.22 130);
    font-family: var(--font-display);
    font-size: 5px;
    font-weight: 900;
    line-height: 1.2;
    letter-spacing: 0.08em;
    text-align: center;
  }

  .computer {
    position: absolute;
    left: 50%;
    bottom: 22px;
    width: 104px;
    height: 76px;
    margin-left: -52px;
  }

  .studio:focus-visible .monitor,
  .studio:hover .monitor {
    box-shadow: 0 0 0 1px oklch(0.86 0.22 130), 0 0 16px oklch(0.86 0.22 130);
  }

  .monitor {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: 64px;
    box-sizing: border-box;
    padding: 4px 4px 7px;
    border-radius: 4px;
    background: linear-gradient(#2c3146, #181b28);
    box-shadow: 0 0 10px #000a;
    transition: box-shadow 0.2s;
  }

  .screen {
    position: relative;
    display: block;
    width: 96px;
    height: 53px;
    overflow: hidden;
    border-radius: 1px;
    background: #fff;
    box-shadow: 0 0 10px #ffffff55;
  }

  /* The page at desktop width, shrunk to the monitor: 800px -> 96px. */
  .screen iframe {
    position: absolute;
    left: 0;
    top: 0;
    width: 800px;
    height: 442px;
    border: 0;
    background: #fff;
    transform: scale(0.12);
    transform-origin: 0 0;
    pointer-events: none;
  }

  .glare {
    position: absolute;
    inset: 0;
    background: linear-gradient(135deg, #ffffff40, transparent 45%);
    pointer-events: none;
  }

  .led {
    position: absolute;
    right: 6px;
    bottom: 2px;
    width: 3px;
    height: 2px;
    border-radius: 1px;
    background: oklch(0.86 0.22 130);
    box-shadow: 0 0 4px oklch(0.86 0.22 130);
  }

  .neck {
    position: absolute;
    left: 50%;
    top: 64px;
    width: 8px;
    height: 8px;
    margin-left: -4px;
    background: #1d2132;
  }

  .foot {
    position: absolute;
    left: 50%;
    top: 72px;
    width: 34px;
    height: 4px;
    margin-left: -17px;
    border-radius: 2px 2px 0 0;
    background: #2c3146;
  }

  .desk {
    position: absolute;
    left: 14px;
    right: 14px;
    bottom: 14px;
    height: 8px;
    border-radius: 2px;
    background: linear-gradient(#8a5a35, #5d3a21);
  }

  .keys {
    position: absolute;
    left: 50%;
    bottom: 22px;
    width: 46px;
    height: 3px;
    margin-left: -10px;
    border-radius: 1px;
    background: #d9dde8;
    transform: translateY(1px);
  }

  .mug {
    position: absolute;
    left: calc(50% + 58px);
    bottom: 22px;
    width: 7px;
    height: 8px;
    border-radius: 0 0 2px 2px;
    background: oklch(0.86 0.22 130);
  }

  .frame {
    position: absolute;
    inset: 0;
    border: 5px solid #0f2d1a;
    box-shadow: inset 0 0 0 1px #2c6b45, 0 0 18px #f6ff4a44;
    pointer-events: none;
  }

  .sill {
    position: absolute;
    left: -6px;
    right: -6px;
    bottom: -4px;
    height: 5px;
    background: #2c6b45;
    pointer-events: none;
  }
</style>
