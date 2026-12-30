<script>
  // The 2028 commercial: a 27 s vertical spot (1080x1920) with the print ad
  // under it. Plays muted on its own, as phones require; a tap turns the
  // sound on (or starts it, where autoplay was refused), a second tap mutes.
  let video = $state();
  let muted = $state(true);
  let playing = $state(false);
  let ended = $state(false);

  async function tap() {
    if (!video) return;
    if (video.paused || !playing) {
      video.muted = false;
      muted = false;
      try {
        await video.play();
      } catch {
        // Refused even on a tap (rare): fall back to silent play.
        video.muted = true;
        muted = true;
        await video.play().catch(() => {});
      }
      return;
    }
    video.muted = !video.muted;
    muted = video.muted;
  }

  function replay() {
    if (!video) return;
    video.currentTime = 0;
    video.play().catch(() => {});
  }
</script>

<main>
  <section class="spot">
    <!-- svelte-ignore a11y_media_has_caption -->
    <video
      bind:this={video}
      src="/commercial/commercial.mp4"
      poster="/commercial/poster.jpg"
      autoplay
      muted
      loop
      playsinline
      preload="auto"
      onplay={() => { playing = true; ended = false; }}
      onpause={() => (playing = false)}
      onclick={tap}
    ></video>
    <button class="sound" class:on={!muted} onclick={tap} aria-label={muted ? "Turn sound on" : "Mute"}>
      {#if !playing}▶ TAP TO PLAY{:else if muted}🔇 TAP FOR SOUND{:else}🔊 SOUND ON{/if}
    </button>
    <button class="replay" onclick={replay} aria-label="Play from the start">↺</button>
  </section>

  <a class="play" href="https://live.codemonkey.games/">PLAY LIVE ▸ LIVE.CODEMONKEY.GAMES</a>

  <img
    class="ad"
    src="/commercial/print-ad.jpg"
    width="1100"
    height="1424"
    loading="lazy"
    alt="2028 print ad: No votes. No mercy. The world's best score stands at 574,800. Step up and take it. Free to play in the browser and on Android. Play now. Play live at live.codemonkey.games."
  />

  <footer>A CODEMONKEY.GAMES PRODUCTION</footer>
</main>

<style>
  :global(html), :global(body) {
    margin: 0;
    background: #000;
    color: #eee;
    overflow-x: hidden;
  }
  main {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
    padding: env(safe-area-inset-top) 0 calc(24px + env(safe-area-inset-bottom));
  }
  .spot {
    position: relative;
    width: min(100%, calc(100svh * 9 / 16));
    aspect-ratio: 9 / 16;
    background: #000 url("/commercial/poster.jpg") center / cover;
  }
  video {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    cursor: pointer;
  }
  button {
    font-family: var(--font-display, "Arial Black", sans-serif);
    cursor: pointer;
    border: 2px solid #ffcc33;
    background: rgba(0, 0, 0, 0.72);
    color: #ffcc33;
    -webkit-tap-highlight-color: transparent;
  }
  .sound {
    position: absolute;
    left: 50%;
    bottom: 22px;
    transform: translateX(-50%);
    padding: 12px 20px;
    font-size: 15px;
    letter-spacing: 0.06em;
    border-radius: 999px;
    white-space: nowrap;
    box-shadow: 0 0 18px rgba(255, 80, 0, 0.55);
    animation: pulse 1.4s ease-in-out infinite;
  }
  .sound.on {
    animation: none;
    opacity: 0.55;
    border-color: #888;
    color: #ccc;
    box-shadow: none;
  }
  .replay {
    position: absolute;
    right: 12px;
    top: calc(12px + env(safe-area-inset-top));
    width: 40px;
    height: 40px;
    border-radius: 50%;
    font-size: 20px;
    line-height: 1;
    opacity: 0.6;
  }
  @keyframes pulse {
    50% { transform: translateX(-50%) scale(1.06); }
  }
  .play {
    font-family: var(--font-display, "Arial Black", sans-serif);
    font-size: 15px;
    letter-spacing: 0.04em;
    color: #000;
    background: linear-gradient(#ffe066, #ff8a00);
    padding: 14px 22px;
    border-radius: 6px;
    text-decoration: none;
    font-weight: 900;
    box-shadow: 0 0 20px rgba(255, 120, 0, 0.5);
    max-width: calc(100% - 32px);
    text-align: center;
  }
  .ad {
    width: min(100%, 560px);
    height: auto;
    display: block;
  }
  footer {
    font-family: var(--font-mono, monospace);
    font-size: 11px;
    letter-spacing: 0.12em;
    opacity: 0.6;
  }
</style>
