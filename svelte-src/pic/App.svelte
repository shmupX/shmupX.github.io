<script>
  // Picture to link: share a picture, get a link.codemonkey.games link to it.
  //
  // Installed (Add to Home screen from link.codemonkey.games/pic/), this page
  // shows in Android's share sheet as "Link it" (manifest.webmanifest's
  // share_target). /pic/sw.js keeps the shared picture and opens this page
  // with ?shared, which uploads it at once to /api/link-image and copies the
  // short link. Without a share, CHOOSE A PICTURE or a paste does the same.
  //
  // Pictures are made smaller here before they go (longest side 2048 px,
  // WebP) unless that would make them bigger; GIFs go as they are so they
  // keep moving. The links made here join the /links/ page's list on this
  // phone (localStorage "cmg-short-links").
  import { onMount } from "svelte";

  const INBOX = "pic-inbox";
  const LIST_KEY = "cmg-short-links";
  const MAX_BYTES = 4 * 1024 * 1024;
  const MAX_SIDE = 2048;
  const KEEP_AS_IS = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);
  const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

  let status = $state("idle"); // idle | working | done | error
  let message = $state("");
  let preview = $state("");
  let short = $state("");
  let copied = $state(false);
  let name = $state("");
  let fileInput;

  // Links read link.codemonkey.games/<name> on the site's own hosts: the
  // name opens the same picture on every host, and that is the one Daniel
  // shares.
  const host = location.hostname === "codemonkey.games" || location.hostname.endsWith(".codemonkey.games")
    ? "link.codemonkey.games"
    : location.host;
  const shortFor = (n) => `https://${host}/${n}`;

  onMount(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/pic/sw.js", { scope: "/pic/" }).catch(() => {});
    }
    const params = new URLSearchParams(location.search);
    const err = params.get("error");
    if (err) {
      status = "error";
      message = err;
    }
    if (params.has("shared")) takeShared();
    const onPaste = (e) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"));
      const file = item?.getAsFile();
      if (file) {
        e.preventDefault();
        upload(file);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  async function takeShared() {
    try {
      const cache = await caches.open(INBOX);
      const res = await cache.match("/pic/inbox/latest");
      if (!res) {
        status = "error";
        message = "The shared picture wasn't found. Share it again.";
        return;
      }
      const blob = await res.blob();
      await cache.delete("/pic/inbox/latest");
      history.replaceState(null, "", "/pic/");
      await upload(blob);
    } catch (e) {
      status = "error";
      message = `Couldn't read the shared picture: ${e.message ?? e}`;
    }
  }

  /** The picture to send: smaller WebP when that helps, else the original. */
  async function prepare(blob) {
    const type = (blob.type || "").toLowerCase();
    if (type === "image/gif") return blob;
    let bitmap;
    try {
      bitmap = await createImageBitmap(blob);
    } catch {
      if (KEEP_AS_IS.has(type)) return blob;
      throw new Error("this phone can't read that kind of picture");
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const webp = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.9));
    const out = webp && webp.type === "image/webp"
      ? webp
      : await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.9));
    if (KEEP_AS_IS.has(type) && blob.size <= MAX_BYTES && scale === 1 && blob.size <= out.size) return blob;
    return out;
  }

  async function upload(blob) {
    copied = false;
    short = "";
    status = "working";
    message = "Making the link…";
    if (preview) URL.revokeObjectURL(preview);
    preview = URL.createObjectURL(blob);
    try {
      const wanted = name.trim().toLowerCase();
      if (wanted && !NAME_RE.test(wanted)) {
        throw new Error("Names are lowercase letters, numbers and dashes, up to 40 long.");
      }
      const body = await prepare(blob);
      if (body.size > MAX_BYTES) throw new Error("That picture is over 4 MB, even made smaller.");
      const res = await fetch(`/api/link-image${wanted ? `?name=${encodeURIComponent(wanted)}` : ""}`, {
        method: "POST",
        headers: { "content-type": body.type },
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || `The site answered ${res.status}.`);
      short = shortFor(data.name);
      remember(data.name);
      status = "done";
      name = "";
      message = "";
      await copy(true);
    } catch (e) {
      status = "error";
      message = e.message ?? String(e);
    }
  }

  async function copy(auto = false) {
    try {
      await navigator.clipboard.writeText(short);
      copied = true;
    } catch {
      copied = false;
      if (!auto) message = "Couldn't copy here. Press and hold the link to copy it.";
    }
  }

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ url: short });
        return;
      } catch { /* closed */ }
    }
    await copy();
  }

  function remember(n) {
    try {
      const list = (JSON.parse(localStorage.getItem(LIST_KEY)) || []).filter((l) => l.name !== n);
      list.unshift({ name: n, url: shortFor(n), views: 0 });
      localStorage.setItem(LIST_KEY, JSON.stringify(list));
    } catch { /* storage off */ }
  }

  function picked(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (file) upload(file);
  }
</script>

<main class="wrap">
  <h1>Picture to link</h1>

  {#if status === "done"}
    <section class="result">
      <a class="short" href={short} target="_blank" rel="noopener noreferrer">{short.replace(/^https:\/\//, "")}</a>
      <p class="state" class:ok={copied}>{copied ? "Copied. Paste it anywhere." : "Tap Copy to put it on your clipboard."}</p>
      <div class="row">
        <button class="go" onclick={() => copy()}>{copied ? "Copy again" : "Copy"}</button>
        <button onclick={share}>Share</button>
      </div>
    </section>
  {/if}

  {#if preview}
    <img class="preview" src={preview} alt="What you shared" />
  {/if}

  {#if status === "working" || status === "error"}
    <p class="msg" class:err={status === "error"}>{message}</p>
  {:else if message}
    <p class="msg">{message}</p>
  {/if}

  <section class="pick">
    <label>
      Name (optional)
      <span class="prefix"><span>{host}/</span><input bind:value={name} placeholder="random" autocapitalize="none" autocomplete="off" spellcheck="false" /></span>
    </label>
    <button class="go" disabled={status === "working"} onclick={() => fileInput.click()}>
      {status === "done" ? "Another picture" : "Choose a picture"}
    </button>
    <input bind:this={fileInput} type="file" accept="image/*" hidden onchange={picked} />
  </section>

  <p class="note">
    Fastest: add this page to your home screen, then share any picture to <b>Link it</b>. The link is
    made and copied straight away. Pictures stay unlisted, but anyone with the link can open it. Links
    can't be changed once made.
  </p>
  <p class="note"><a href="/links/">Your links and their views</a></p>
</main>

<style>
  :global(html), :global(body) { margin: 0; background: var(--bg); color-scheme: dark; }
  :global(body) { color: var(--ink); font: 16px/1.5 var(--font-mono); -webkit-text-size-adjust: 100%; }
  :global(*) { box-sizing: border-box; }
  .wrap {
    max-width: 560px; margin: 0 auto; display: grid; gap: 18px;
    padding-block: max(20px, env(safe-area-inset-top, 0px)) 48px;
    padding-left: max(16px, env(safe-area-inset-left, 0px));
    padding-right: max(16px, env(safe-area-inset-right, 0px));
  }
  h1 {
    font-family: var(--font-display); text-transform: uppercase; margin: 0;
    font-weight: 900; font-size: clamp(22px, 7vw, 32px); letter-spacing: .12em; color: var(--accent);
    text-shadow: 0 0 18px color-mix(in srgb, var(--accent-glow) 45%, transparent);
  }
  .result { display: grid; gap: 10px; border: 1px solid var(--accent); background: var(--surface); padding: 14px; }
  .short { font-size: 22px; color: var(--accent); word-break: break-all; text-decoration: none; }
  .state { margin: 0; font-size: 14px; color: var(--ink-dim); }
  .state.ok { color: var(--accent); }
  .row { display: flex; gap: 8px; }
  .row button { flex: 1; }
  .preview { max-width: 100%; max-height: 40vh; justify-self: center; border: 1px solid var(--line); }
  .pick { display: grid; gap: 12px; }
  label { display: grid; gap: 6px; font-size: 12px; letter-spacing: .16em; text-transform: uppercase; color: var(--ink-dim); }
  .prefix { display: flex; align-items: center; border: 1px solid var(--line-hi); background: var(--surface); text-transform: none; letter-spacing: 0; }
  .prefix:focus-within { border-color: var(--accent); }
  .prefix span { padding-left: 12px; color: var(--ink-dim); white-space: nowrap; font-size: 15px; }
  input {
    font: inherit; font-size: 17px; color: var(--ink-hi); background: transparent; border: 0; border-radius: 0;
    padding: 13px 12px 13px 2px; width: 100%; min-width: 0; outline: none;
  }
  button {
    font-family: var(--font-display); font-weight: 800; font-size: 13px; letter-spacing: .14em; text-transform: uppercase;
    color: var(--ink); background: var(--surface-hi); border: 1px solid var(--line-hi); padding: 12px 14px; cursor: pointer;
    touch-action: manipulation;
  }
  button:active { transform: translateY(1px); }
  button.go { background: var(--accent); color: var(--select-ink); border-color: var(--accent); font-size: 15px; padding: 15px; }
  button:disabled { opacity: .55; cursor: default; }
  .msg { margin: 0; font-size: 14px; }
  .msg.err { color: var(--error); }
  .note { margin: 0; color: var(--ink-dim); font-size: 13px; }
  .note a { color: var(--accent); }
</style>
