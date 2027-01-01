// Share to link: the /send/ PWA. See index.html.
(() => {
  const KEY = "cmg-share-passphrase";
  const INBOX = "send-inbox";
  const MAX_BYTES = 25 * 1024 * 1024;

  const $ = (id) => document.getElementById(id);
  const unlock = $("unlock");
  const unlockForm = $("unlock-form");
  const passInput = $("pass");
  const result = $("result");
  const shortEl = $("short");
  const stateEl = $("state");
  const pagesNote = $("pages-note");
  const preview = $("preview");
  const msg = $("msg");
  const fileInput = $("file");
  const shareFileBtn = $("share-file");

  let passphrase = load(KEY) || "";
  let lastShort = "";
  let lastFile = null;
  let previewUrl = "";

  function load(k) {
    try { return localStorage.getItem(k); } catch { return null; }
  }
  function save(k, v) {
    try { localStorage.setItem(k, v); } catch { /* storage off */ }
  }

  function setMsg(text, err) {
    msg.textContent = text || "";
    msg.classList.toggle("err", !!err);
  }

  function showUnlock(need) {
    unlock.classList.toggle("hidden", !need);
  }

  function showPreview(file) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = "";
    lastFile = file || null;
    if (!file) {
      preview.classList.remove("show");
      preview.removeAttribute("src");
      shareFileBtn.classList.add("hidden");
      return;
    }
    previewUrl = URL.createObjectURL(file);
    preview.src = previewUrl;
    preview.classList.add("show");
    shareFileBtn.classList.remove("hidden");
  }

  function showResult(data) {
    lastShort = data.short;
    shortEl.href = data.short;
    shortEl.textContent = data.short.replace(/^https:\/\//, "");
    result.classList.add("show");
    stateEl.textContent = "Tap Copy to put it on your clipboard.";
    if (data.kind === "image") {
      pagesNote.textContent = data.note ||
        "GitHub Pages can take about a minute to publish the image.";
      pagesNote.classList.remove("hidden");
    } else {
      pagesNote.classList.add("hidden");
    }
  }

  async function api(body, headers) {
    const res = await fetch("/api/share", {
      method: "POST",
      headers: {
        authorization: "Bearer " + passphrase,
        ...headers,
      },
      body,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      passphrase = "";
      save(KEY, "");
      showUnlock(true);
      throw new Error(data.error || "wrong passphrase");
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || ("The site answered " + res.status + "."));
    }
    return data;
  }

  async function sendUrl(url, text, title) {
    result.classList.remove("show");
    setMsg("Making the short link…");
    showPreview(null);
    try {
      const data = await api(JSON.stringify({ url, text, title }), {
        "content-type": "application/json",
      });
      setMsg("");
      showResult(data);
      await copy(true);
    } catch (e) {
      setMsg(e.message || String(e), true);
    }
  }

  async function sendFile(file, extra) {
    result.classList.remove("show");
    if (file.size > MAX_BYTES) {
      setMsg("That picture is over 25 MB.", true);
      showPreview(file);
      return;
    }
    setMsg("Uploading the picture…");
    showPreview(file);
    try {
      const form = new FormData();
      form.append("files", file, file.name || "image");
      if (extra) {
        if (extra.url) form.set("url", extra.url);
        if (extra.text) form.set("text", extra.text);
        if (extra.title) form.set("title", extra.title);
      }
      const data = await api(form);
      setMsg("");
      showResult(data);
      await copy(true);
    } catch (e) {
      setMsg(e.message || String(e), true);
    }
  }

  async function copy(auto) {
    if (!lastShort) return;
    try {
      await navigator.clipboard.writeText(lastShort);
      stateEl.textContent = "Copied. Paste it anywhere.";
    } catch {
      if (!auto) setMsg("Couldn't copy here. Press and hold the link to copy it.", true);
    }
  }

  async function shareUrl() {
    if (!lastShort) return;
    if (navigator.share) {
      try {
        await navigator.share({ url: lastShort });
        return;
      } catch { /* closed */ }
    }
    await copy();
  }

  async function shareFile() {
    if (!lastFile) return;
    const file = lastFile instanceof File
      ? lastFile
      : new File([lastFile], lastFile.name || "image", {
        type: lastFile.type || "application/octet-stream",
      });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: file.name });
        return;
      } catch { /* closed */ }
    }
    setMsg("This browser can't share the file. Use Share to send the link.", true);
  }

  async function takeShared() {
    try {
      const cache = await caches.open(INBOX);
      const metaRes = await cache.match(new URL("/send/inbox/meta", location).href);
      const fileRes = await cache.match(new URL("/send/inbox/file", location).href);
      const meta = metaRes ? await metaRes.json() : {};
      await cache.delete(new URL("/send/inbox/meta", location).href);
      await cache.delete(new URL("/send/inbox/file", location).href);
      history.replaceState(null, "", "/send/");
      if (fileRes) {
        const blob = await fileRes.blob();
        const name = decodeURIComponent(fileRes.headers.get("x-filename") || "image");
        const file = new File([blob], name, { type: blob.type || fileRes.headers.get("content-type") || "" });
        if (!passphrase) {
          pending = { file, meta };
          setMsg("Enter the passphrase to finish this share.");
          return;
        }
        await sendFile(file, meta);
        return;
      }
      if (!passphrase) {
        pending = { meta };
        setMsg("Enter the passphrase to finish this share.");
        return;
      }
      await sendUrl(meta.url, meta.text, meta.title);
    } catch (e) {
      setMsg("Couldn't read the share: " + (e.message || e), true);
    }
  }

  let pending = null;

  unlockForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const value = passInput.value.trim();
    if (!value) return;
    passphrase = value;
    save(KEY, value);
    passInput.value = "";
    showUnlock(false);
    setMsg("");
    if (pending) {
      const job = pending;
      pending = null;
      if (job.file) await sendFile(job.file, job.meta);
      else await sendUrl(job.meta?.url, job.meta?.text, job.meta?.title);
    }
  });

  $("choose").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    if (!passphrase) {
      pending = { file };
      showUnlock(true);
      setMsg("Enter the passphrase to share this picture.");
      showPreview(file);
      return;
    }
    sendFile(file);
  });

  $("url-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const url = $("url").value.trim();
    if (!url) return;
    if (!passphrase) {
      pending = { meta: { url } };
      showUnlock(true);
      setMsg("Enter the passphrase to shorten this link.");
      return;
    }
    sendUrl(url);
  });

  $("copy").addEventListener("click", () => copy());
  $("share-url").addEventListener("click", shareUrl);
  shareFileBtn.addEventListener("click", shareFile);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/send/sw.js", { scope: "/send/" }).catch(() => {});
  }

  showUnlock(!passphrase);

  const params = new URLSearchParams(location.search);
  const err = params.get("error");
  if (err) setMsg(err, true);
  if (params.has("shared")) takeShared();
})();
