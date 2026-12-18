<script>
  // Playlists: open, change and play codemonkey.games' playlists
  // (codemonkey.games/<name>.m3u, lib/playlists.ts), made for anyone.
  //
  // Everyone can: open a site playlist or make a new one, add songs from the
  // list (static/playlists/library.json) or by pasting a link, rename, reorder
  // and remove them, preview one, play the lot in the music player
  // (/music-player/?bgm=...), keep it on this device (localStorage), download
  // the .m3u, open an .m3u (file or link), and share it as a link (the whole
  // playlist rides in the address after #p=).
  //
  // An admin, with the key the deployment holds (PLAYLISTS_ADMIN_KEY), can
  // also save a playlist to the site itself, which changes what
  // codemonkey.games/<name>.m3u serves for everyone, or remove that saved copy.
  import { onMount } from "svelte";
  import {
    cleanPlaylist,
    cleanUrl,
    MAX_TRACKS,
    parseM3u,
    PLAYLIST_NAME_RE,
    slugify,
    titleFromUrl,
    toM3u,
  } from "../../lib/playlists.ts";

  const LOCAL = "playlists.mine";
  const KEY = "playlists.adminKey";

  let view = $state("home"); // "home" | "edit"
  let site = $state([]); // [{ name, title, count, saved, file }]
  let siteReady = $state(false);
  let adminReady = $state(false);
  let admin = $state(false);
  let adminKey = $state(load(KEY) || "");
  let keyInput = $state("");
  let mine = $state(loadMine());
  let library = $state([]);

  // The playlist being edited.
  let title = $state("");
  let name = $state("");
  let tracks = $state([]); // [{ id, url, title }]
  let source = $state(null); // { kind: "site" | "mine" | "new" | "shared", name }
  let dirty = $state(false);

  let search = $state("");
  let pasteUrl = $state("");
  let pasteTitle = $state("");
  let importUrl = $state("");
  let notice = $state("");
  let error = $state("");
  let busy = $state(false);
  let playing = $state(null); // url being previewed
  let audio;
  let fileInput = $state();
  let nextId = 1;

  let fileName = $derived(slugify(name || title) || "my-playlist");
  let found = $derived(
    library.filter((t) =>
      !search.trim() ||
      `${t.title} ${t.from}`.toLowerCase().includes(search.trim().toLowerCase())
    ),
  );
  let isSiteList = $derived(source?.kind === "site");

  onMount(() => {
    fetch("/playlists/library.json").then((r) => r.json())
      .then((j) => (library = Array.isArray(j.tracks) ? j.tracks : []))
      .catch(() => (library = []));
    refreshSite().then(openFromAddress);
    addEventListener("hashchange", openFromAddress);
  });

  function load(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  }
  function store(k, v) {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* private mode: nothing kept */
    }
  }
  function loadMine() {
    try {
      const all = JSON.parse(load(LOCAL) || "{}");
      return all && typeof all === "object" ? all : {};
    } catch {
      return {};
    }
  }
  function saveMine() {
    store(LOCAL, JSON.stringify(mine));
  }

  function say(text) {
    notice = text;
    error = "";
  }
  function oops(text) {
    error = text;
    notice = "";
  }

  async function refreshSite() {
    try {
      const res = await fetch("/api/playlists", {
        headers: adminKey ? { "x-playlist-key": adminKey } : {},
        cache: "no-store",
      });
      const j = await res.json();
      site = j.playlists || [];
      adminReady = !!j.adminReady;
      admin = !!j.admin;
      if (adminKey && !j.admin) {
        adminKey = "";
        store(KEY, null);
      }
    } catch {
      site = [];
    }
    siteReady = true;
  }

  function withIds(list) {
    return list.map((t) => ({ id: nextId++, url: t.url, title: t.title }));
  }

  function begin(list, src, fname = "") {
    stopPreview();
    title = list.title || "";
    name = fname || slugify(list.title || "");
    tracks = withIds(list.tracks || []);
    source = src;
    dirty = false;
    search = "";
    pasteUrl = "";
    pasteTitle = "";
    view = "edit";
    scrollTo(0, 0);
  }

  async function openSite(n) {
    busy = true;
    error = "";
    try {
      const res = await fetch(`/${n}.m3u`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const list = parseM3u(await res.text(), location.origin + "/");
      const listed = site.find((p) => p.name === n);
      if (!list.title) list.title = listed?.title || n;
      begin(list, { kind: "site", name: n }, n);
      say(
        list.tracks.length
          ? ""
          : "This playlist is empty. Add songs below.",
      );
    } catch {
      oops(`Couldn't open ${n}.m3u. Try again in a moment.`);
    }
    busy = false;
  }

  function openMine(n) {
    const list = mine[n];
    if (!list) return;
    begin(list, { kind: "mine", name: n }, n);
    say("");
  }

  function newList() {
    begin({ title: "", tracks: [] }, { kind: "new" });
    say("Give it a name, then add songs.");
  }

  function openFromAddress() {
    const hash = location.hash;
    if (hash.startsWith("#p=")) {
      try {
        const b64 = hash.slice(3).replace(/-/g, "+").replace(/_/g, "/");
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const raw = JSON.parse(new TextDecoder().decode(bytes));
        const list = cleanPlaylist({
          title: raw.t,
          tracks: (raw.s || []).map(([url, t]) => ({ url, title: t })),
        });
        if (list) {
          begin(list, { kind: "shared" }, raw.n || "");
          say("Someone shared this playlist with you. Keep it to save your own copy.");
          return;
        }
      } catch {
        oops("That share link looks broken.");
      }
    }
    const wanted = new URLSearchParams(location.search).get("open");
    if (wanted && PLAYLIST_NAME_RE.test(wanted.toLowerCase()) && view === "home") {
      openSite(wanted.toLowerCase());
    }
  }

  function goHome() {
    if (dirty && !confirm("Leave without keeping your changes?")) return;
    stopPreview();
    view = "home";
    notice = "";
    error = "";
    if (location.hash || location.search) {
      history.replaceState(null, "", "/playlists/");
    }
    refreshSite();
  }

  // --- Editing ---
  function changed() {
    dirty = true;
    notice = "";
  }
  function addTrack(url, t) {
    const clean = cleanUrl(url);
    if (!clean) {
      oops("That doesn't look like a web link to a song (it should start with https://).");
      return false;
    }
    if (tracks.length >= MAX_TRACKS) {
      oops(`A playlist holds up to ${MAX_TRACKS} songs.`);
      return false;
    }
    tracks.push({ id: nextId++, url: clean, title: (t || "").trim() || titleFromUrl(clean) });
    changed();
    return true;
  }
  function addFromLibrary(t) {
    if (addTrack(t.url, t.title)) say(`Added ${t.title}.`);
  }
  function addPasted(e) {
    e?.preventDefault();
    if (addTrack(pasteUrl, pasteTitle)) {
      say("Added.");
      pasteUrl = "";
      pasteTitle = "";
    }
  }
  function move(i, by) {
    const j = i + by;
    if (j < 0 || j >= tracks.length) return;
    const [t] = tracks.splice(i, 1);
    tracks.splice(j, 0, t);
    changed();
  }
  function remove(i) {
    const [t] = tracks.splice(i, 1);
    if (playing === t.url) stopPreview();
    changed();
  }

  // --- Listening ---
  function preview(url) {
    if (playing === url) return stopPreview();
    playing = url;
    audio.src = url;
    audio.play().catch(() => {
      playing = null;
      oops("That song wouldn't play. Check its link.");
    });
  }
  function stopPreview() {
    playing = null;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
    }
  }
  function playAll() {
    if (!tracks.length) return oops("Add a song first.");
    stopPreview();
    const q = new URLSearchParams();
    for (const t of tracks.slice(0, 200)) {
      q.append("bgm", t.url);
      q.append("title", t.title);
    }
    q.set("album", title || fileName);
    q.set("albums", "none");
    q.set("autoplay", "1");
    window.open(`/music-player/?${q}`, "_blank", "noopener");
  }

  // --- Keeping ---
  function current() {
    return {
      title: title.trim() || fileName,
      tracks: tracks.map((t) => ({ url: t.url, title: t.title })),
    };
  }
  function keepHere() {
    const n = fileName;
    if (mine[n] && source?.name !== n && !confirm(`Replace your playlist "${mine[n].title}"?`)) {
      return;
    }
    mine[n] = { ...current(), updated: Date.now() };
    saveMine();
    source = { kind: "mine", name: n };
    name = n;
    dirty = false;
    say("Kept on this device. Find it under Your playlists.");
  }
  function removeMine(n) {
    if (!confirm(`Remove "${mine[n]?.title || n}" from this device?`)) return;
    delete mine[n];
    saveMine();
  }
  function download() {
    const blob = new Blob([toM3u(current())], { type: "audio/x-mpegurl" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${fileName}.m3u`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    say(`Downloaded ${fileName}.m3u.`);
  }
  async function shareLink() {
    const list = current();
    const raw = JSON.stringify({ t: list.title, n: fileName, s: list.tracks.map((t) => [t.url, t.title]) });
    const bytes = new TextEncoder().encode(raw);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    const b64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const link = `${location.origin}/playlists/#p=${b64}`;
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: list.title, url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      say("Share link copied. Anyone who opens it gets this playlist.");
    } catch {
      prompt("Copy this link:", link);
    }
  }

  // --- Opening a file or link ---
  async function importFile(e) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    const list = parseM3u(await file.text());
    if (!list.title) list.title = file.name.replace(/\.m3u8?$/i, "");
    begin(list, { kind: "new" }, slugify(list.title));
    dirty = true;
    say(`Opened ${file.name} with ${list.tracks.length} song${list.tracks.length === 1 ? "" : "s"}.`);
  }
  async function importLink(e) {
    e?.preventDefault();
    const u = cleanUrl(importUrl);
    if (!u) return oops("Paste a link to an .m3u playlist.");
    const local = new URL(u);
    const m = /^\/([a-z0-9-]+)\.m3u$/i.exec(local.pathname);
    if (m && /(^|\.)codemonkey\.games$|^localhost$/.test(local.hostname)) {
      importUrl = "";
      return openSite(m[1].toLowerCase());
    }
    busy = true;
    try {
      const res = await fetch(u);
      if (!res.ok) throw new Error(String(res.status));
      const list = parseM3u(await res.text(), u);
      if (!list.title) list.title = titleFromUrl(u);
      begin(list, { kind: "new" }, slugify(list.title));
      dirty = true;
      importUrl = "";
      say(`Opened with ${list.tracks.length} songs. Keep it to save your copy.`);
    } catch {
      oops("Couldn't read that link. Some sites don't let other pages read their files; download it and open the file instead.");
    }
    busy = false;
  }

  // --- Admin ---
  async function unlock(e) {
    e?.preventDefault();
    if (!keyInput.trim()) return;
    adminKey = keyInput.trim();
    await refreshSite();
    if (admin) {
      store(KEY, adminKey);
      keyInput = "";
      say("Admin unlocked on this device.");
    } else {
      oops("That admin key isn't right.");
    }
  }
  function lock() {
    adminKey = "";
    admin = false;
    store(KEY, null);
    say("Admin locked on this device.");
  }
  async function saveToSite() {
    const n = fileName;
    if (!PLAYLIST_NAME_RE.test(n)) return oops("Give the playlist a name first.");
    const taken = site.some((p) => p.name === n);
    if (taken && source?.name !== n && !confirm(`codemonkey.games/${n}.m3u already exists. Replace it?`)) return;
    busy = true;
    try {
      const res = await fetch(`/api/playlists/${n}`, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-playlist-key": adminKey },
        body: JSON.stringify(current()),
      });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error || String(res.status));
      source = { kind: "site", name: n };
      name = n;
      dirty = false;
      await refreshSite();
      say(`Saved. codemonkey.games/${n}.m3u now plays these ${j.count} songs for everyone.`);
    } catch (err) {
      oops(`Couldn't save to the site: ${err.message}`);
    }
    busy = false;
  }
  async function removeFromSite() {
    const n = source?.name;
    if (!n || !confirm(`Remove the saved copy of ${n}.m3u from the site?`)) return;
    busy = true;
    try {
      const res = await fetch(`/api/playlists/${n}`, {
        method: "DELETE",
        headers: { "x-playlist-key": adminKey },
      });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error || String(res.status));
      await refreshSite();
      dirty = false;
      view = "home";
      say(`Removed the saved copy of ${n}.m3u.`);
    } catch (err) {
      oops(`Couldn't remove it: ${err.message}`);
    }
    busy = false;
  }
</script>

<audio bind:this={audio} onended={() => (playing = null)} preload="none"></audio>

<main>
  <header>
    <a class="brand" href="/">codemonkey.games</a>
    <h1>Playlists</h1>
  </header>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#if view === "home"}
    <p class="lead">Pick a playlist, change the songs, then play it, keep it or share it.</p>

    <section>
      <h2>On codemonkey.games</h2>
      {#if !siteReady}
        <p class="dim">Loading…</p>
      {:else if !site.length}
        <p class="dim">No playlists yet.</p>
      {:else}
        <ul class="lists">
          {#each site as p (p.name)}
            <li>
              <button class="row" onclick={() => openSite(p.name)} disabled={busy}>
                <span class="name">{p.title}</span>
                <span class="meta">{p.name}.m3u · {p.count === null ? "open to see songs" : `${p.count} song${p.count === 1 ? "" : "s"}`}</span>
              </button>
              <a class="file" href={p.file} download>.m3u</a>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section>
      <h2>Your playlists</h2>
      {#if !Object.keys(mine).length}
        <p class="dim">Playlists you keep on this device show here.</p>
      {:else}
        <ul class="lists">
          {#each Object.entries(mine) as [n, p] (n)}
            <li>
              <button class="row" onclick={() => openMine(n)}>
                <span class="name">{p.title}</span>
                <span class="meta">{p.tracks.length} song{p.tracks.length === 1 ? "" : "s"} · on this device</span>
              </button>
              <button class="file" onclick={() => removeMine(n)} aria-label={`Remove ${p.title}`}>✕</button>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="actions">
        <button class="primary" onclick={newList}>+ New playlist</button>
        <button onclick={() => fileInput.click()}>Open an .m3u file</button>
        <input bind:this={fileInput} type="file" accept=".m3u,.m3u8,audio/x-mpegurl,audio/mpegurl,text/plain" hidden onchange={importFile} />
      </div>
      <form class="paste" onsubmit={importLink}>
        <input type="url" inputmode="url" placeholder="Or paste a link to an .m3u" bind:value={importUrl} />
        <button type="submit" disabled={busy || !importUrl.trim()}>Open</button>
      </form>
    </section>
  {:else}
    <div class="topbar">
      <button onclick={goHome}>‹ All playlists</button>
      {#if dirty}<span class="unsaved">Changes not kept yet</span>{/if}
    </div>

    <section>
      <label class="field">
        <span>Playlist name</span>
        <input type="text" maxlength="80" placeholder="DJ Fox" bind:value={title}
          oninput={() => { if (source?.kind !== "site") name = ""; changed(); }} />
      </label>
      <p class="dim small">
        File: <code>{fileName}.m3u</code>{#if isSiteList} · <a href={`/${fileName}.m3u`} download>codemonkey.games/{fileName}.m3u</a>{/if}
      </p>
    </section>

    <section>
      <h2>Songs <span class="count">{tracks.length}</span></h2>
      {#if !tracks.length}
        <p class="dim">No songs yet. Add some below.</p>
      {:else}
        <ol class="tracks">
          {#each tracks as t, i (t.id)}
            <li class:on={playing === t.url}>
              <span class="num">{i + 1}</span>
              <input class="ttitle" type="text" maxlength="200" bind:value={t.title} oninput={changed} aria-label={`Song ${i + 1} name`} />
              <div class="tools">
                <button onclick={() => preview(t.url)} aria-label={playing === t.url ? "Stop" : "Listen"}>{playing === t.url ? "■" : "▶"}</button>
                <button onclick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">▲</button>
                <button onclick={() => move(i, 1)} disabled={i === tracks.length - 1} aria-label="Move down">▼</button>
                <button class="del" onclick={() => remove(i)} aria-label="Remove">✕</button>
              </div>
            </li>
          {/each}
        </ol>
      {/if}
    </section>

    <section class="keep">
      <button class="primary" onclick={playAll} disabled={!tracks.length}>▶ Play all</button>
      <button onclick={keepHere}>Keep on this device</button>
      <button onclick={download}>Download .m3u</button>
      <button onclick={shareLink} disabled={!tracks.length}>Share link</button>
      {#if admin}
        <button class="admin" onclick={saveToSite} disabled={busy}>Save to codemonkey.games</button>
        {#if isSiteList && site.find((p) => p.name === source.name)?.saved}
          <button class="del" onclick={removeFromSite} disabled={busy}>Remove saved copy</button>
        {/if}
      {:else if isSiteList}
        <p class="dim small">Your changes stay on this device. Only an admin can change the file on codemonkey.games.</p>
      {/if}
    </section>

    <section>
      <h2>Add songs</h2>
      <input class="search" type="search" placeholder="Search songs" bind:value={search} />
      <ul class="library">
        {#each found as t (t.url)}
          <li class:on={playing === t.url}>
            <button class="listen" onclick={() => preview(t.url)} aria-label={playing === t.url ? "Stop" : "Listen"}>{playing === t.url ? "■" : "▶"}</button>
            <span class="lname">{t.title}<small>{t.from}</small></span>
            <button class="add" onclick={() => addFromLibrary(t)}>+ Add</button>
          </li>
        {:else}
          <li class="dim">No songs match.</li>
        {/each}
      </ul>
      <form class="paste two" onsubmit={addPasted}>
        <input type="url" inputmode="url" placeholder="Paste a link to a song (.mp3)" bind:value={pasteUrl} />
        <input type="text" placeholder="Song name (optional)" bind:value={pasteTitle} />
        <button type="submit" disabled={!pasteUrl.trim()}>+ Add link</button>
      </form>
    </section>
  {/if}

  <footer>
    {#if admin}
      <p class="dim small">Admin is unlocked on this device. <button class="link" onclick={lock}>Lock</button></p>
    {:else if adminReady}
      <details>
        <summary>Admin</summary>
        <form class="paste" onsubmit={unlock}>
          <input type="password" autocomplete="current-password" placeholder="Admin key" bind:value={keyInput} />
          <button type="submit" disabled={!keyInput.trim()}>Unlock</button>
        </form>
        <p class="dim small">Admins can save playlists to codemonkey.games for everyone.</p>
      </details>
    {/if}
  </footer>
</main>

<style>
  :global(body) {
    margin: 0;
    background: var(--bg, #000);
    color: var(--ink, #e8ffe0);
    font-family: var(--font-mono, ui-monospace, monospace);
  }
  main {
    max-width: 720px;
    margin: 0 auto;
    padding: max(16px, env(safe-area-inset-top)) 16px 48px;
    box-sizing: border-box;
  }
  header {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-bottom: 8px;
  }
  .brand {
    color: var(--ink-dim, #9b9);
    font-size: 12px;
    text-decoration: none;
    letter-spacing: 0.12em;
  }
  h1, h2 {
    font-family: var(--font-display, sans-serif);
    text-transform: uppercase;
    letter-spacing: 0.14em;
    margin: 0;
  }
  h1 {
    font-size: clamp(24px, 7vw, 36px);
    color: var(--accent, #7f7);
    text-shadow: 0 0 12px var(--accent-glow, #4f4);
  }
  h2 {
    font-size: 14px;
    margin: 0 0 10px;
    color: var(--ink, #dfd);
  }
  .count {
    color: var(--ink-dim, #9b9);
    margin-left: 6px;
  }
  section {
    margin: 18px 0;
    padding: 14px;
    background: var(--surface, #0d1a0d);
    border: 1px solid var(--line, #2a4a2a);
    border-radius: 10px;
  }
  .lead {
    color: var(--ink-dim, #9b9);
    margin: 4px 0 0;
    font-size: 15px;
    line-height: 1.4;
  }
  .dim { color: var(--ink-dim, #9b9); }
  .small { font-size: 13px; }
  .notice, .error {
    margin: 12px 0 0;
    padding: 10px 12px;
    border-radius: 8px;
    font-size: 14px;
    line-height: 1.35;
  }
  .notice { background: var(--surface-hi, #1c331c); }
  .error { background: #3a1212; color: #ffd6d6; }
  button, input {
    font: inherit;
    font-size: 15px;
    color: inherit;
  }
  button {
    background: var(--surface-hi, #1c331c);
    border: 1px solid var(--line-hi, #3f6f3f);
    border-radius: 8px;
    padding: 10px 14px;
    min-height: 44px;
    cursor: pointer;
  }
  button:disabled { opacity: 0.4; cursor: default; }
  button.primary {
    background: var(--accent, #7f7);
    color: #000;
    border-color: var(--accent, #7f7);
    font-weight: bold;
  }
  button.admin {
    background: var(--select, #f6ff4a);
    color: #000;
    border-color: var(--select, #f6ff4a);
  }
  button.del { border-color: #a44; }
  button.link {
    background: none;
    border: 0;
    padding: 0;
    min-height: 0;
    text-decoration: underline;
    color: var(--accent, #7f7);
  }
  input[type="text"], input[type="url"], input[type="search"], input[type="password"] {
    background: #000;
    border: 1px solid var(--line-hi, #3f6f3f);
    border-radius: 8px;
    padding: 10px 12px;
    min-height: 44px;
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
  }
  a { color: var(--accent, #7f7); }
  code { color: var(--accent, #7f7); word-break: break-all; }
  ul, ol { list-style: none; margin: 0; padding: 0; }
  .lists li {
    display: flex;
    gap: 8px;
    margin-bottom: 8px;
  }
  .row {
    flex: 1;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .name { font-size: 17px; overflow-wrap: anywhere; }
  .meta { font-size: 12px; color: var(--ink-dim, #9b9); }
  .file {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 56px;
    border: 1px solid var(--line, #2a4a2a);
    border-radius: 8px;
    text-decoration: none;
    font-size: 13px;
  }
  .actions, .keep {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }
  .keep { margin-top: 18px; }
  .keep p { flex-basis: 100%; margin: 4px 0 0; }
  .paste {
    display: flex;
    gap: 8px;
    margin-top: 10px;
  }
  .paste.two { flex-wrap: wrap; }
  .paste.two input { flex: 1 1 220px; }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 12px;
    flex-wrap: wrap;
  }
  .unsaved { font-size: 13px; color: var(--select, #f6ff4a); }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field span { font-size: 13px; color: var(--ink-dim, #9b9); }
  .tracks li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 0;
    border-bottom: 1px solid var(--line, #2a4a2a);
    flex-wrap: wrap;
  }
  .tracks li.on .ttitle, .library li.on .lname { color: var(--select, #f6ff4a); }
  .num {
    width: 2ch;
    text-align: right;
    color: var(--ink-dim, #9b9);
    font-size: 13px;
  }
  .ttitle { flex: 1 1 180px; }
  .tools { display: flex; gap: 6px; }
  .tools button { padding: 8px 0; width: 44px; }
  .search { margin-bottom: 10px; }
  .library {
    max-height: 360px;
    overflow-y: auto;
    border: 1px solid var(--line, #2a4a2a);
    border-radius: 8px;
  }
  .library li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-bottom: 1px solid var(--line, #2a4a2a);
  }
  .library li:last-child { border-bottom: 0; }
  .listen { width: 44px; padding: 8px 0; flex: none; }
  .lname {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .lname small { font-size: 11px; color: var(--ink-dim, #9b9); }
  .add { flex: none; }
  footer { margin-top: 24px; }
  summary { cursor: pointer; color: var(--ink-dim, #9b9); }
</style>
