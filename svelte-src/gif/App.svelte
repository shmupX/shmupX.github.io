<script>
  // MP4 to GIF: one button over /plugins/mp4togif.js, the browser version of
  // Daniel's Termux script mp4togif.sh (640 px wide, 12 fps, looping, one
  // palette from the pixels that move, a light Bayer dither). Pick a video
  // and the GIF is made at once; Save or Share it when it's done.
  //
  // A page can't look through the phone's files, so it can't find "the newest
  // video" itself. Android's picker lists the newest first, so the newest is
  // the first tile there.
  import { DEFAULTS, gifName, mp4ToGif, probeVideo } from "/plugins/mp4togif.js";
  import CodeBlock from "./CodeBlock.svelte";

  // A long recording makes a huge GIF, so only the first minute is used
  // unless the settings ask for more.
  const FIRST_SECONDS = 60;
  const IMPORT_URL = "https://codemonkey.games/plugins/mp4togif.js";
  const SCRIPT_URL = "https://codemonkey.games/plugins/mp4togif.sh";

  let input = $state();
  let file = $state(null);
  let info = $state(null);
  let width = $state(DEFAULTS.width);
  let fps = $state(DEFAULTS.fps);
  let start = $state(0);
  let end = $state(0);
  let busy = $state(false);
  let progress = $state(null);
  let error = $state("");
  let gif = $state(null);
  let gifUrl = $state("");
  let elapsed = $state(0);
  let controller = null;

  let outHeight = $derived(info ? Math.round((info.height * width) / info.width) : 0);
  let frames = $derived(Math.max(1, Math.round(Math.max(0, end - start) * fps)));
  let trimmed = $derived(info && end < info.duration - 0.05);
  let canShare = $derived(
    !!gif && typeof navigator !== "undefined" && !!navigator.canShare &&
      navigator.canShare({ files: [new File([gif], "x.gif", { type: "image/gif" })] }),
  );

  // The code notes: each block copies whole and runs as it stands. The same
  // text is in README.md and README-Technical.md ("MP4 to GIF").
  const SNIPPETS = [
    {
      title: "In a page",
      code: `import { mp4ToGif, gifName } from "${IMPORT_URL}";

const gif = await mp4ToGif(file); // file from <input type="file">
const a = document.createElement("a");
a.href = URL.createObjectURL(gif);
a.download = gifName(file); // gameplay.mp4 -> gameplay.gif
a.click();`,
    },
    {
      title: "Every option (these are the defaults)",
      code: `const gif = await mp4ToGif(file, {
  width: 640,         // px; the height keeps the shape
  fps: 12,
  start: 0,           // seconds
  end: undefined,     // seconds; undefined = to the end
  loop: 0,            // 0 = forever, -1 = play once
  statsMode: "diff",  // palette from moving pixels; "full" = all
  dither: "bayer",    // or "none"
  bayerScale: 5,      // 0 to 5; 5 = lightest
  maxColors: 256,
  onProgress: (p) => console.log(p.percent + "%"),
  signal: undefined,  // an AbortController's signal, to stop
});`,
    },
    {
      title: "Your own frames (a canvas game's recording)",
      code: `import { framesToGif } from "${IMPORT_URL}";

const gif = await framesToGif({
  width: canvas.width,
  height: canvas.height,
  fps: 12,
  count: frames.length,
  getFrame: (i) => frames[i].data, // RGBA bytes, e.g. an ImageData's
});`,
    },
    {
      title: "In Termux (ffmpeg)",
      code: `curl -fsSLO ${SCRIPT_URL} && chmod +x mp4togif.sh
./mp4togif.sh ~/storage/downloads/gameplay2.mp4
./mp4togif.sh    # no file named: your newest MP4`,
    },
  ];

  function pick() {
    input?.click();
  }

  async function picked(e) {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!f) return;
    clearResult();
    error = "";
    file = f;
    info = null;
    try {
      info = await probeVideo(f);
    } catch (err) {
      error = err?.message || String(err);
      return;
    }
    start = 0;
    end = round1(Math.min(info.duration, FIRST_SECONDS));
    await make();
  }

  async function make() {
    if (!file || busy) return;
    clearResult();
    error = "";
    busy = true;
    progress = { percent: 0, phase: "palette", frame: 0, frames };
    controller = new AbortController();
    const lock = await wakeLock();
    const t0 = performance.now();
    try {
      gif = await mp4ToGif(file, {
        width: Number(width) || DEFAULTS.width,
        fps: Number(fps) || DEFAULTS.fps,
        start: Number(start) || 0,
        end: Number(end) || undefined,
        signal: controller.signal,
        onProgress: (p) => {
          progress = p;
          elapsed = (performance.now() - t0) / 1000;
        },
      });
      gifUrl = URL.createObjectURL(gif);
      elapsed = (performance.now() - t0) / 1000;
    } catch (err) {
      if (err?.name !== "AbortError") error = err?.message || String(err);
    } finally {
      busy = false;
      controller = null;
      lock?.release().catch(() => {});
    }
  }

  function stop() {
    controller?.abort();
  }

  async function share() {
    const f = new File([gif], gifName(file), { type: "image/gif" });
    try {
      await navigator.share({ files: [f] });
    } catch {
      // Closed the share sheet: nothing to do.
    }
  }

  function clearResult() {
    if (gifUrl) URL.revokeObjectURL(gifUrl);
    gif = null;
    gifUrl = "";
  }

  async function wakeLock() {
    try {
      return await navigator.wakeLock?.request("screen");
    } catch {
      return null;
    }
  }

  function round1(v) {
    return Math.round(v * 10) / 10;
  }

  function mb(bytes) {
    return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
  }

  function clock(s) {
    const m = Math.floor(s / 60);
    const r = Math.round(s - m * 60);
    return m ? `${m}:${String(r).padStart(2, "0")}` : `${r} s`;
  }
</script>

<main>
  <header>
    <h1>MP4 <span>▸</span> GIF</h1>
    <p>640 px · 12 fps · loops · made on your phone, nothing uploaded</p>
  </header>

  <input
    bind:this={input}
    type="file"
    accept="video/*,.mp4,.mov,.webm,.mkv"
    onchange={picked}
    hidden
  />

  {#if busy}
    <section class="work">
      <div class="bar"><div style="width: {progress?.percent ?? 0}%"></div></div>
      <p class="phase">
        {progress?.phase === "encode" ? "Writing frames" : "Reading colors"}
        · {progress?.frame ?? 0} / {progress?.frames ?? frames}
        · {progress?.percent ?? 0}%
      </p>
      <p class="hint">Keep this page open and on screen until it's done.</p>
      <button class="ghost" onclick={stop}>STOP</button>
    </section>
  {:else}
    <button class="go" onclick={pick}>
      {file ? "PICK ANOTHER VIDEO" : "PICK A VIDEO"}
    </button>
    {#if !file}
      <p class="hint">Your phone's picker lists the newest video first.</p>
    {/if}
  {/if}

  {#if error}
    <p class="error">{error}</p>
  {/if}

  {#if gif}
    <section class="result">
      <img src={gifUrl} alt="The GIF made from {file?.name}" width={width} height={outHeight} />
      <p class="meta">
        {gifName(file)} · {mb(gif.size)} · {width}×{outHeight} · {frames} frames · made in {clock(elapsed)}
      </p>
      <div class="row">
        <a class="go" href={gifUrl} download={gifName(file)}>SAVE GIF</a>
        {#if canShare}
          <button class="go alt" onclick={share}>SHARE</button>
        {/if}
      </div>
    </section>
  {/if}

  {#if info && !busy}
    {#if trimmed}
      <p class="note">
        This video is {clock(info.duration)} long, so the GIF uses
        {clock(start)} to {clock(end)}. Change it under Settings.
      </p>
    {/if}
    <details open={!!error}>
      <summary>Settings</summary>
      <p class="meta">{file?.name} · {clock(info.duration)} · {info.width}×{info.height} · {mb(file?.size ?? 0)}</p>
      <div class="grid">
        <label>Width (px)<input type="number" min="16" max="1920" step="2" bind:value={width} /></label>
        <label>FPS<input type="number" min="1" max="50" bind:value={fps} /></label>
        <label>Start (s)<input type="number" min="0" max={info.duration} step="0.1" bind:value={start} /></label>
        <label>End (s)<input type="number" min="0" max={info.duration} step="0.1" bind:value={end} /></label>
      </div>
      <p class="meta">GIF: {width}×{outHeight}, {frames} frames ({clock(Math.max(0, end - start))})</p>
      <button class="go alt" onclick={make}>MAKE GIF AGAIN</button>
    </details>
  {/if}

  <details class="dev">
    <summary>Use it in your own code</summary>
    <p class="lead">
      <code>mp4ToGif(file, options)</code> returns a <code>Blob</code> (<code>image/gif</code>).
      It needs a page, not a Worker.
    </p>
    {#each SNIPPETS as s (s.title)}
      <CodeBlock title={s.title} code={s.code} />
    {/each}
  </details>

  <footer>A CODEMONKEY.GAMES PLUGIN</footer>
</main>

<style>
  :global(html),
  :global(body) {
    margin: 0;
    background: var(--bg, #000);
    color: var(--ink, #eee);
    font-family: var(--font-mono, monospace);
  }
  main {
    box-sizing: border-box;
    max-width: 560px;
    margin: 0 auto;
    padding: calc(20px + env(safe-area-inset-top)) 16px calc(28px + env(safe-area-inset-bottom));
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 16px;
  }
  header {
    text-align: center;
  }
  h1 {
    font-family: var(--font-display, sans-serif);
    font-size: 30px;
    letter-spacing: 0.16em;
    margin: 0;
    color: var(--ink-hi, #fff);
  }
  h1 span {
    color: var(--accent, #7f7);
  }
  header p {
    margin: 6px 0 0;
    color: var(--ink-dim, #aaa);
    font-size: 13px;
  }
  button,
  a.go {
    font-family: var(--font-display, sans-serif);
    letter-spacing: 0.12em;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    text-align: center;
    text-decoration: none;
  }
  .go {
    display: block;
    width: 100%;
    box-sizing: border-box;
    padding: 22px 16px;
    font-size: 18px;
    font-weight: 900;
    color: var(--select-ink, #000);
    background: var(--select, #f6ff4a);
    border: 0;
    border-radius: 10px;
    box-shadow: 0 0 22px var(--accent-glow, #6f6);
  }
  .go.alt {
    background: var(--accent, #7f7);
    box-shadow: none;
  }
  .ghost {
    align-self: center;
    padding: 10px 22px;
    font-size: 13px;
    color: var(--ink, #eee);
    background: transparent;
    border: 1px solid var(--line-hi, #666);
    border-radius: 999px;
  }
  .hint,
  .note,
  .meta {
    margin: 0;
    font-size: 13px;
    color: var(--ink-dim, #aaa);
    text-align: center;
    overflow-wrap: anywhere;
  }
  .note {
    color: var(--warn, #f59e0b);
  }
  .error {
    margin: 0;
    color: var(--error, #f56);
    text-align: center;
  }
  .work {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 18px;
    border: 1px solid var(--line, #444);
    border-radius: 10px;
    background: var(--surface, #111);
  }
  .bar {
    height: 14px;
    border-radius: 7px;
    background: var(--surface-hi, #222);
    overflow: hidden;
  }
  .bar div {
    height: 100%;
    background: var(--accent, #7f7);
    transition: width 0.2s linear;
  }
  .phase {
    margin: 0;
    text-align: center;
    color: var(--ink-hi, #fff);
  }
  .result {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .result img {
    display: block;
    width: 100%;
    height: auto;
    max-height: 70svh;
    object-fit: contain;
    background: var(--surface, #111);
    border-radius: 6px;
  }
  .row {
    display: flex;
    gap: 10px;
  }
  .row > * {
    flex: 1;
  }
  details {
    border: 1px solid var(--line, #444);
    border-radius: 10px;
    padding: 10px 14px;
  }
  details[open] {
    padding-bottom: 14px;
  }
  details > :global(* + *) {
    margin-top: 10px;
  }
  summary {
    cursor: pointer;
    font-family: var(--font-display, sans-serif);
    font-size: 13px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink, #eee);
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    color: var(--ink-dim, #aaa);
  }
  input[type="number"] {
    font: inherit;
    font-size: 16px;
    padding: 8px;
    color: var(--ink-hi, #fff);
    background: var(--surface, #111);
    border: 1px solid var(--line-hi, #666);
    border-radius: 6px;
  }
  .dev {
    text-align: left;
  }
  .lead {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink-dim, #aaa);
  }
  code {
    font-family: var(--font-mono, monospace);
    color: var(--ink, #eee);
    white-space: nowrap;
  }
  footer {
    margin-top: 8px;
    text-align: center;
    font-family: var(--font-display, sans-serif);
    font-size: 11px;
    letter-spacing: 0.2em;
    color: var(--ink-dim, #888);
  }
</style>
