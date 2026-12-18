<script>
  // Share to shmupX: an Android share target for codemonkey.games.
  //
  // Installed (Add to Home screen), this page shows in the share sheet as "To
  // shmupX" (manifest.webmanifest's share_target). /share/sw.js catches the
  // share and sends each kind straight to its part of shmupX:
  //   screenshots and pictures -> MV Creator's IMAGES lane
  //   notes, text files, lyrics, PDFs and photos of text -> a new music
  //     video made of their words (MV Creator reads them: words.js, extract.js)
  //     (both kept in Cache Storage, read by mv/ through /share/inbox.html)
  //   mv.codemonkey.games links -> opened in MV Creator as they are
  //   anything else -> back here with ?ignored
  //
  // The Termux route is still here by hand: PICK PNGs (or open this page
  // with pictures still waiting) and SEND posts each Screenshot PNG to the
  // receiver Termux runs on 127.0.0.1 (/share/screenshot-receiver.py), which
  // saves it and runs Daniel's script with its path. Without the receiver,
  // SHARE TO TERMUX uses Termux's own share handler.
  import { onMount } from "svelte";

  const INBOX = "share-inbox";
  const RECEIVER_URL = "https://codemonkey.games/share/screenshot-receiver.py";
  const SCRIPT_PLACEHOLDER = "~/YOUR_SCRIPT.sh";

  let port = $state(Number(load("share.port")) || 8765);
  let script = $state(load("share.script") || "");
  let onlyScreenshots = $state(load("share.only") !== "0");
  let items = $state([]);
  let receiver = $state(null); // { ok, script, dir } | { down: true, error }
  let checking = $state(false);
  let error = $state("");
  let notice = $state("");
  let copied = $state(false);
  let installEvent = $state(null);
  let standalone = $state(false);
  let picker = $state();

  let pending = $derived(items.filter((i) => i.status === "waiting" || i.status === "failed"));
  let scriptArg = $derived((script || "").trim() || SCRIPT_PLACEHOLDER);
  let setup = $derived(`pkg install -y python curl
mkdir -p ~/bin
curl -fsSL ${RECEIVER_URL} -o ~/bin/screenshot-receiver
chmod +x ~/bin/screenshot-receiver
termux-wake-lock
~/bin/screenshot-receiver ${scriptArg}${Number(port) !== 8765 ? ` --port ${port}` : ""}${onlyScreenshots ? "" : " --all"}`);
  let runAgain = $derived(
    `~/bin/screenshot-receiver ${scriptArg}${Number(port) !== 8765 ? ` --port ${port}` : ""}${onlyScreenshots ? "" : " --all"}`,
  );
  let canShare = $derived(
    typeof navigator !== "undefined" && !!navigator.canShare &&
      navigator.canShare({ files: [new File([new Uint8Array(8)], "x.png", { type: "image/png" })] }),
  );

  $effect(() => save("share.port", String(port)));
  $effect(() => save("share.script", script));
  $effect(() => save("share.only", onlyScreenshots ? "1" : "0"));

  onMount(async () => {
    standalone = matchMedia("(display-mode: standalone)").matches;
    addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      installEvent = e;
    });
    addEventListener("appinstalled", () => {
      installEvent = null;
      standalone = true;
    });
    try {
      await navigator.serviceWorker?.register("/share/sw.js", { scope: "/share/" });
    } catch (err) {
      error = `The share handler couldn't start: ${err?.message || err}`;
    }
    const params = new URLSearchParams(location.search);
    if (params.get("error")) error = `The share didn't come through: ${params.get("error")}`;
    if (params.has("ignored")) {
      notice = "That share had no picture and no mv.codemonkey.games link, so shmupX left it alone.";
    }
    const justShared = params.has("received");
    if (location.search) history.replaceState(null, "", "/share/");
    await loadInbox();
    // Only look for the Termux receiver once it has answered before (or when
    // asked): Chrome may show a permission prompt for it, and shmupX itself
    // doesn't need it.
    if (load("share.termux") === "1") await ping();
    if (justShared && receiver?.ok) await sendAll();
  });

  async function loadInbox() {
    if (!("caches" in window)) return;
    const cache = await caches.open(INBOX);
    const keys = await cache.keys();
    const loaded = [];
    for (const req of keys) {
      const res = await cache.match(req);
      if (!res) continue;
      const blob = await res.blob();
      const name = decodeURIComponent(res.headers.get("x-filename") || "shared.png");
      loaded.push(makeItem(name, blob, req.url));
    }
    items = [...loaded, ...items.filter((i) => !i.key)];
  }

  function makeItem(name, blob, key = "") {
    const png = blob.type === "image/png" || /\.png$/i.test(name);
    const ok = png && (!onlyScreenshots || /screenshot/i.test(name));
    return {
      id: key || `${Date.now()}-${Math.random()}`,
      key,
      name,
      blob,
      url: URL.createObjectURL(blob),
      status: ok ? "waiting" : "skipped",
      note: ok ? "" : png ? "Not a Screenshot name" : "Not a PNG",
      output: "",
    };
  }

  function base() {
    return `http://127.0.0.1:${Number(port) || 8765}`;
  }

  // Chrome asks once before a website may reach an app on this phone; the
  // option names which kind of address this is.
  function local(path, init = {}) {
    return fetch(base() + path, { ...init, targetAddressSpace: "loopback", cache: "no-store" });
  }

  async function ping() {
    checking = true;
    try {
      const res = await local("/ping", { signal: AbortSignal.timeout(3000) });
      const body = await res.json();
      receiver = res.ok ? body : { down: true, error: body.error || `HTTP ${res.status}` };
      if (res.ok) save("share.termux", "1");
    } catch {
      receiver = { down: true, error: "" };
    } finally {
      checking = false;
    }
  }

  async function sendAll() {
    for (const item of items) {
      if (item.status === "waiting" || item.status === "failed") await send(item);
    }
  }

  async function send(item) {
    item.status = "sending";
    item.note = "";
    try {
      const res = await local("/shot", {
        method: "POST",
        headers: { "Content-Type": "image/png", "X-Filename": encodeURIComponent(item.name) },
        body: item.blob,
      });
      const body = await res.json().catch(() => ({}));
      if (body.skipped) {
        item.status = "skipped";
        item.note = body.error;
      } else if (!body.saved) {
        item.status = "failed";
        item.note = body.error || `HTTP ${res.status}`;
      } else {
        item.status = body.running ? "running" : body.ok ? "sent" : "script-failed";
        item.note = body.running
          ? `Saved as ${body.name}. Your script is still running.`
          : body.exit === undefined
          ? `Saved as ${body.name}. No script set, so it was only saved.`
          : body.ok
          ? `Saved as ${body.name}. Your script finished.`
          : `Saved as ${body.name}. ${body.error || `Your script exited with ${body.exit}.`}`;
        item.output = body.output || "";
        await forget(item);
      }
    } catch {
      item.status = "failed";
      item.note = "The Termux receiver didn't answer.";
      receiver = { down: true, error: "" };
    }
  }

  async function forget(item) {
    if (!item.key) return;
    const cache = await caches.open(INBOX);
    await cache.delete(item.key);
    item.key = "";
  }

  async function clearDone() {
    for (const item of items) {
      if (item.status !== "waiting" && item.status !== "failed" && item.status !== "sending") {
        await forget(item);
        URL.revokeObjectURL(item.url);
      }
    }
    items = items.filter((i) => i.status === "waiting" || i.status === "failed" || i.status === "sending");
  }

  async function shareToTermux(list) {
    const files = list.map((i) => new File([i.blob], i.name, { type: "image/png" }));
    try {
      await navigator.share({ files });
      for (const i of list) {
        i.status = "shared";
        i.note = "Sent through Termux's share sheet.";
        await forget(i);
      }
    } catch {
      // Closed the share sheet: nothing changes.
    }
  }

  function pick() {
    picker?.click();
  }

  async function picked(e) {
    const files = [...(e.currentTarget.files || [])];
    e.currentTarget.value = "";
    if (!files.length) return;
    items = [...items, ...files.map((f) => makeItem(f.name, f))];
    if (!receiver?.ok) await ping();
    if (receiver?.ok) await sendAll();
  }

  async function install() {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice.catch(() => {});
    installEvent = null;
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      copied = text;
      setTimeout(() => (copied = false), 1500);
    } catch {
      // No clipboard here; the text is still on screen to select.
    }
  }

  function load(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  }

  function save(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      // Private mode: settings last for this visit only.
    }
  }

  function kb(bytes) {
    return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
  }

  const LABEL = {
    waiting: "WAITING",
    sending: "SENDING",
    sent: "DONE",
    running: "RUNNING",
    "script-failed": "SCRIPT ERROR",
    failed: "NOT SENT",
    skipped: "SKIPPED",
    shared: "SHARED",
  };
</script>

<main>
  <header>
    <!-- An SVG title always fits the screen, even with large system text:
         textLength squeezes it to the box, which scales with the page. -->
    <h1>
      <svg viewBox="0 0 300 36" role="img" aria-label="Share to shmupX">
        <text x="150" y="28" text-anchor="middle" textLength="292" lengthAdjust="spacingAndGlyphs"
          >SHARE <tspan class="arrow">▸</tspan> SHMUPX</text>
      </svg>
    </h1>
    <p>Pictures, notes and mv links go straight into shmupX · nothing uploaded</p>
  </header>

  <section class="card routes">
    <p><b>Notes, text, lyrics, PDFs and photos of a page</b> › MV Creator reads the words and makes a music video of them.</p>
    <p><b>Screenshots and other pictures</b> › added to MV Creator's IMAGES lane, one bar each from the playhead.</p>
    <p><b>mv.codemonkey.games links</b> › opened in MV Creator.</p>
    <p><b>Other links</b> › ignored.</p>
    <p class="hint">Nothing to run for these. Termux is optional, further down.</p>
  </section>


  {#if error}
    <p class="error">{error}</p>
  {/if}
  {#if notice}
    <p class="hint">{notice}</p>
  {/if}

  {#if !standalone && !items.length}
    <section class="card">
      <p class="lead">Install it (again, if you added it before today) and <b>To shmupX</b> shows in your share sheet for pictures, notes, PDFs and links.</p>
      {#if installEvent}
        <button class="go" onclick={install}>INSTALL</button>
      {:else}
        <p class="hint">Chrome menu ⋮ › Add to Home screen › Install.</p>
      {/if}
    </section>
  {/if}

  <h2 class="sub">TERMUX · OPTIONAL</h2>
  <section class="status" class:on={receiver?.ok} >
    {#if checking && !receiver}
      <p class="hint">Looking for the Termux receiver…</p>
    {:else if !receiver}
      <p class="hint">Only if you want screenshots in a Termux script too. Nothing needed for shmupX.</p>
    {:else if receiver?.ok}
      <p>
        <b>RECEIVER ON</b> · port {port} ·
        {receiver.script ? `runs ${receiver.script}` : "no script set, saves only"}
      </p>
    {:else}
      <p class="hint">Only if you want screenshots in a Termux script too: the receiver on port {port} isn't on.</p>
    {/if}
    <button class="ghost" onclick={ping} disabled={checking}>{checking ? "CHECKING" : receiver ? "CHECK AGAIN" : "CHECK TERMUX"}</button>
  </section>

  {#if items.length}
    <ul class="items">
      {#each items as item (item.id)}
        <li class={item.status}>
          <img src={item.url} alt="" />
          <div class="info">
            <p class="name">{item.name}</p>
            <p class="meta">{kb(item.blob.size)} · <b>{LABEL[item.status]}</b></p>
            {#if item.note}<p class="meta">{item.note}</p>{/if}
            {#if item.output}<pre>{item.output}</pre>{/if}
          </div>
        </li>
      {/each}
    </ul>
    <div class="row">
      {#if pending.length && receiver?.ok}
        <button class="go" onclick={sendAll}>SEND {pending.length} TO TERMUX</button>
      {:else if pending.length && canShare}
        <button class="go alt" onclick={() => shareToTermux(pending)}>SHARE TO TERMUX</button>
      {/if}
    </div>
    {#if pending.length && !receiver?.ok && canShare}
      <p class="hint">
        Without the receiver, SHARE TO TERMUX uses Termux's own share handler
        (your ~/bin/termux-file-editor).
      </p>
    {/if}
    {#if items.length > pending.length}
      <button class="ghost" onclick={clearDone}>CLEAR FINISHED</button>
    {/if}
  {:else}
    <p class="hint">
      Pick PNGs here to send to Termux.
      {onlyScreenshots ? 'Only PNGs with "Screenshot" in the name are sent.' : "Every PNG is sent."}
    </p>
  {/if}


  <input bind:this={picker} type="file" accept="image/png,.png" multiple onchange={picked} hidden />
  <button class="go alt small" onclick={pick}>PICK PNGs</button>

  <details>
    <summary>One-time Termux setup</summary>
    <p class="meta">
      Paste this into Termux. Put your script's path in place of {SCRIPT_PLACEHOLDER}
      (or type it under Settings and copy again). It gets each screenshot's path as
      its one argument; files are saved to ~/screenshots.
    </p>
    <pre><code>{setup}</code></pre>
    <button class="ghost" onclick={() => copy(setup)}>{copied === setup ? "COPIED" : "COPY"}</button>
    <p class="meta">Next time, start it with:</p>
    <pre><code>{runAgain}</code></pre>
    <button class="ghost" onclick={() => copy(runAgain)}>{copied === runAgain ? "COPIED" : "COPY"}</button>
    <p class="meta">
      Chrome may ask once to let codemonkey.games reach apps on this device:
      allow it, since that is how the page reaches Termux. The receiver listens
      on this phone only and answers codemonkey.games only.
    </p>
  </details>

  <details>
    <summary>Settings</summary>
    <label>Your script in Termux
      <input type="text" placeholder={SCRIPT_PLACEHOLDER} bind:value={script} autocapitalize="off" autocomplete="off" spellcheck="false" />
    </label>
    <label>Port
      <input type="number" min="1024" max="65535" bind:value={port} onchange={ping} />
    </label>
    <label class="check">
      <input type="checkbox" bind:checked={onlyScreenshots} />
      Only names with "Screenshot" (off sends every PNG; the receiver then needs --all)
    </label>
  </details>

  <footer>A CODEMONKEY.GAMES TOOL</footer>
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
    overflow-wrap: anywhere;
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
    margin: 0 auto;
    width: 100%;
    max-width: 360px;
    line-height: 0;
  }
  h1 svg {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }
  h1 text {
    font-family: var(--font-display, sans-serif);
    font-size: 28px;
    font-weight: 700;
    fill: var(--ink-hi, #fff);
  }
  h1 .arrow {
    fill: var(--accent, #7f7);
  }
  header p {
    margin: 6px 0 0;
    color: var(--ink-dim, #aaa);
    font-size: 13px;
  }
  button {
    font-family: var(--font-display, sans-serif);
    letter-spacing: 0.12em;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .go {
    display: block;
    width: 100%;
    box-sizing: border-box;
    padding: 20px 16px;
    font-size: 17px;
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
  .go.small {
    padding: 14px 16px;
    font-size: 14px;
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
  .ghost:disabled {
    opacity: 0.5;
  }
  .sub {
    margin: 12px 0 0;
    font-size: 0.8rem;
    letter-spacing: 0.1em;
    color: var(--muted, #999);
  }
  .status,
  .card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px;
    border: 1px solid var(--line, #444);
    border-radius: 10px;
    background: var(--surface, #111);
    text-align: center;
  }
  .status p,
  .card p {
    margin: 0;
  }
  .status.on {
    border-color: var(--ok, #58e05f);
  }
  .status.on b {
    color: var(--ok, #58e05f);
  }
  .status.off b {
    color: var(--warn, #f59e0b);
  }
  .lead {
    color: var(--ink-hi, #fff);
  }
  .hint,
  .meta {
    margin: 0;
    font-size: 13px;
    color: var(--ink-dim, #aaa);
    overflow-wrap: anywhere;
  }
  .hint {
    text-align: center;
  }
  .error {
    margin: 0;
    color: var(--error, #f56);
    text-align: center;
  }
  .items {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .items li {
    display: flex;
    gap: 12px;
    padding: 10px;
    border: 1px solid var(--line, #444);
    border-radius: 10px;
    background: var(--surface, #111);
  }
  .items img {
    flex: none;
    width: 64px;
    height: 96px;
    object-fit: cover;
    border-radius: 4px;
    background: #000;
  }
  .items .info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .items .name {
    margin: 0;
    color: var(--ink-hi, #fff);
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  li.sent b,
  li.shared b {
    color: var(--ok, #58e05f);
  }
  li.running b,
  li.sending b {
    color: var(--info, #49c2ff);
  }
  li.failed b,
  li.script-failed b {
    color: var(--error, #f56);
  }
  li.skipped {
    opacity: 0.6;
  }
  .row {
    display: flex;
    gap: 10px;
  }
  .row:empty {
    display: none;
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
  details .ghost {
    display: block;
    margin-left: auto;
    margin-right: auto;
  }
  summary {
    cursor: pointer;
    font-family: var(--font-display, sans-serif);
    font-size: 13px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink, #eee);
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    color: var(--ink-dim, #aaa);
  }
  label.check {
    flex-direction: row;
    align-items: flex-start;
    gap: 8px;
  }
  input[type="text"],
  input[type="number"] {
    font: inherit;
    font-size: 16px;
    padding: 8px;
    color: var(--ink-hi, #fff);
    background: var(--surface, #111);
    border: 1px solid var(--line-hi, #666);
    border-radius: 6px;
  }
  pre {
    margin: 0;
    padding: 12px;
    overflow-x: auto;
    font-size: 12px;
    line-height: 1.5;
    background: var(--surface, #111);
    border-radius: 6px;
    color: var(--ink, #eee);
    white-space: pre;
  }
  .items pre {
    padding: 6px 8px;
    font-size: 11px;
    white-space: pre-wrap;
    background: #000;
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
