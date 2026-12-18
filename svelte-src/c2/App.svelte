<script>
  // C2 by Team Sleep, the arcade music video made in MV Creator, with the
  // message from the link (?text=) drawn into the frame where the video says
  // INSERT COIN, and on the cards before and after it. The video is 1920x1080
  // and 3:12, served from easierbycode.com with byte ranges (GitHub Pages).
  // A tap plays it with sound; nothing plays on its own.
  import { c2Message, C2_POSTER, C2_VIDEO } from "../../lib/c2-page.ts";

  const message = c2Message(location.search);
  // The last seconds are CONTINUE? and the logo, where INSERT COIN is gone.
  const CAPTION_UNTIL = 186;

  let frame = $state();
  let video = $state();
  let started = $state(false);
  let playing = $state(false);
  let ended = $state(false);
  let time = $state(0);
  let duration = $state(0);
  let waiting = $state(false);
  let failed = $state(false);

  const showCaption = $derived(!!message && started && !ended && time < CAPTION_UNTIL);
  const progress = $derived(duration ? Math.min(1, time / duration) : 0);

  async function play() {
    if (!video) return;
    failed = false;
    if (ended) video.currentTime = 0;
    video.muted = false;
    try {
      await video.play();
      started = true;
    } catch {
      // Refused even on a tap (rare): fall back to silent play.
      video.muted = true;
      try {
        await video.play();
        started = true;
      } catch {
        failed = true;
      }
    }
  }

  function toggle() {
    if (!video) return;
    if (video.paused) play();
    else video.pause();
  }

  async function fullscreen() {
    const el = frame;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (el?.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: "hide" });
        // Turn the phone sideways where the browser allows it (Android).
        await screen.orientation?.lock?.("landscape")?.catch?.(() => {});
        return;
      }
    } catch { /* fall through to the video's own fullscreen */ }
    // iPhone Safari: only the video itself goes fullscreen.
    video?.webkitEnterFullscreen?.();
  }

  function seek(e) {
    if (!video || !duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    video.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duration;
  }

  function clock(s) {
    s = Math.max(0, Math.floor(s || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
</script>

<main>
  {#if message}
    <h1 class="note">“{message}”</h1>
  {/if}

  <section class="frame" bind:this={frame}>
    <!-- svelte-ignore a11y_media_has_caption -->
    <video
      bind:this={video}
      src={C2_VIDEO}
      poster={C2_POSTER}
      playsinline
      preload="metadata"
      bind:currentTime={time}
      bind:duration
      onplay={() => { playing = true; ended = false; started = true; }}
      onpause={() => (playing = false)}
      onended={() => { ended = true; playing = false; }}
      onwaiting={() => (waiting = true)}
      onplaying={() => (waiting = false)}
      oncanplay={() => (waiting = false)}
      onerror={() => (failed = true)}
      onclick={toggle}
    ></video>

    {#if showCaption}
      <div class="caption" aria-hidden="true"><span>{message}</span></div>
    {/if}

    {#if !started || ended}
      <button class="card" onclick={play} aria-label={ended ? "Play C2 again" : "Play C2"}>
        <span class="by">TEAM SLEEP</span>
        <span class="logo">C2</span>
        {#if message}<span class="msg">“{message}”</span>{/if}
        <span class="go">{ended ? "↺ PLAY AGAIN" : "▶ TAP TO PLAY"}</span>
        {#if failed}<span class="err">The video didn't load. Check the connection and tap again.</span>{/if}
      </button>
    {:else if !playing}
      <button class="paused" onclick={play} aria-label="Play">▶</button>
    {/if}

    {#if started && playing && waiting}
      <div class="spin" aria-hidden="true"></div>
    {/if}

    {#if started && !ended}
      <div class="bar">
        <button class="pp" onclick={toggle} aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▶"}</button>
        <button class="track" onclick={seek} aria-label="Seek">
          <span class="fill" style:width="{progress * 100}%"></span>
        </button>
        <span class="t">{clock(time)} / {clock(duration)}</span>
        <button class="fs" onclick={fullscreen} aria-label="Full screen">⛶</button>
      </div>
    {/if}
  </section>

  <p class="credit">C2 · TEAM SLEEP · <em>A SEASON IN BETWEEN</em></p>
  <a class="made" href="https://mv.codemonkey.games/">MADE IN MV CREATOR · CODEMONKEY.GAMES</a>
</main>

<style>
  :global(html), :global(body) {
    margin: 0;
    min-height: 100%;
    background: #0b0620;
    color: #f2eefc;
    overflow-x: hidden;
  }
  :global(body) {
    background:
      radial-gradient(120% 60% at 50% 0%, rgba(140, 40, 150, 0.35), transparent 70%),
      radial-gradient(90% 50% at 50% 100%, rgba(0, 170, 220, 0.18), transparent 70%),
      #0b0620;
  }
  main {
    min-height: 100svh;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 18px;
    padding: calc(16px + env(safe-area-inset-top)) 0 calc(20px + env(safe-area-inset-bottom));
    font-family: "Orbitron", "Arial Black", sans-serif;
  }

  .note {
    margin: 0;
    padding: 0 18px;
    max-width: 30ch;
    text-align: center;
    font-weight: 900;
    font-size: clamp(22px, 7vw, 40px);
    line-height: 1.2;
    letter-spacing: 0.02em;
    background: linear-gradient(#fff6c8, #ffcc33 55%, #ff5a36);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    filter: drop-shadow(0 0 14px rgba(255, 90, 54, 0.45));
    overflow-wrap: anywhere;
  }

  .frame {
    position: relative;
    container-type: inline-size;
    width: min(100%, calc(100svh * 16 / 9), 1280px);
    aspect-ratio: 16 / 9;
    background: #000 url("https://easierbycode.com/mv/c2-bg.jpg") center / cover;
    box-shadow: 0 0 40px rgba(255, 60, 160, 0.25);
    overflow: hidden;
  }
  .frame:fullscreen {
    width: 100vw;
    height: 100vh;
    aspect-ratio: auto;
    background: #000;
  }
  video {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    cursor: pointer;
  }

  /* In place of the video's INSERT COIN, bottom centre of the 16:9 frame. */
  .caption {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 11cqw;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding-bottom: 1.6cqw;
    box-sizing: border-box;
    background: linear-gradient(transparent, rgba(16, 14, 22, 0.94) 45%);
    pointer-events: none;
  }
  .frame:fullscreen .caption {
    /* The frame is the screen now; keep the band on the video's 16:9. */
    height: min(11vw, 19.5vh);
    padding-bottom: min(1.6vw, 2.8vh);
  }
  .caption span {
    font-weight: 700;
    font-size: clamp(9px, 2.4cqw, 34px);
    letter-spacing: 0.12em;
    color: #fff;
    text-align: center;
    padding: 0 4cqw;
    text-shadow: 0 0 6px rgba(255, 255, 255, 0.55), 0 0 14px rgba(255, 60, 160, 0.6);
    animation: blink 1.6s steps(1) infinite;
  }
  .frame:fullscreen .caption span {
    font-size: min(2.4vw, 4.3vh);
  }
  @keyframes blink {
    50% { opacity: 0.55; }
  }

  button {
    font: inherit;
    color: inherit;
    border: 0;
    background: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .card {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.4cqw;
    background: rgba(8, 4, 20, 0.55);
    text-align: center;
    padding: 0 6cqw;
  }
  .by {
    font-size: clamp(9px, 2.4cqw, 24px);
    font-weight: 700;
    letter-spacing: 0.2em;
    color: #4fe3ff;
    text-shadow: 0 0 10px rgba(79, 227, 255, 0.6);
  }
  .logo {
    font-size: clamp(40px, 15cqw, 170px);
    font-weight: 900;
    line-height: 0.95;
    background: linear-gradient(#fff6c8 20%, #ffcc33 50%, #b3202a 80%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    filter: drop-shadow(0 0 1.4cqw rgba(255, 60, 160, 0.7));
  }
  .msg {
    font-size: clamp(12px, 3.6cqw, 40px);
    font-weight: 700;
    color: #fff;
    letter-spacing: 0.04em;
    text-shadow: 0 0 10px rgba(255, 255, 255, 0.4);
    overflow-wrap: anywhere;
  }
  .go {
    margin-top: 1cqw;
    padding: 1.2cqw 3.4cqw;
    border: 2px solid #ffcc33;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.6);
    color: #ffcc33;
    font-size: clamp(11px, 2.6cqw, 26px);
    font-weight: 900;
    letter-spacing: 0.08em;
    box-shadow: 0 0 18px rgba(255, 80, 0, 0.55);
    animation: pulse 1.4s ease-in-out infinite;
  }
  @keyframes pulse {
    50% { transform: scale(1.06); }
  }
  .err {
    font-family: "Share Tech Mono", monospace;
    font-size: clamp(11px, 2.4cqw, 18px);
    color: #ff9a9a;
  }
  .paused {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: clamp(48px, 12cqw, 110px);
    height: clamp(48px, 12cqw, 110px);
    border-radius: 50%;
    border: 2px solid #ffcc33;
    background: rgba(0, 0, 0, 0.6);
    color: #ffcc33;
    font-size: clamp(20px, 5cqw, 44px);
  }
  .spin {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 36px;
    height: 36px;
    margin: -18px;
    border: 3px solid rgba(255, 255, 255, 0.2);
    border-top-color: #ffcc33;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
    pointer-events: none;
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  /* Controls sit at the top so they never cover the message band. */
  .bar {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    background: linear-gradient(rgba(0, 0, 0, 0.6), transparent);
    opacity: 0;
    transition: opacity 0.25s;
  }
  .frame:hover .bar,
  .frame:focus-within .bar {
    opacity: 1;
  }
  @media (hover: none) {
    .bar { opacity: 0.85; }
  }
  .pp, .fs {
    width: 30px;
    height: 30px;
    font-size: 14px;
    color: #fff;
  }
  .track {
    flex: 1;
    height: 18px;
    position: relative;
    padding: 0;
  }
  .track::before, .fill {
    content: "";
    position: absolute;
    left: 0;
    top: 7px;
    height: 4px;
    border-radius: 2px;
  }
  .track::before {
    right: 0;
    background: rgba(255, 255, 255, 0.25);
  }
  .fill {
    background: #ffcc33;
  }
  .t {
    font-family: "Share Tech Mono", monospace;
    font-size: 12px;
    color: #ddd;
    white-space: nowrap;
  }

  .credit {
    margin: 0;
    font-size: 11px;
    letter-spacing: 0.2em;
    color: #b8a9d9;
    text-align: center;
  }
  .credit em {
    font-style: normal;
    color: #4fe3ff;
  }
  .made {
    font-size: 10px;
    letter-spacing: 0.18em;
    color: #8f82b0;
    text-decoration: none;
  }

  /* A phone on its side: the video takes the screen, the rest scrolls. */
  @media (orientation: landscape) and (max-height: 500px) {
    main {
      justify-content: flex-start;
      padding-top: 0;
    }
    .note {
      display: none;
    }
    .frame {
      width: min(100%, calc(100svh * 16 / 9));
    }
  }
</style>
