// Nearby page: prefill from a share, one-tap send, QR, and My devices.
import { qrSvg } from "./qr.js";

const ROOM_KEY = "nearby.room";
const INBOX_KEY = "nearby.inbox";
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const ROOM_LEN = 12;

const $ = (id) => document.getElementById(id);
const payloadEl = $("payload");
const errorEl = $("error");
const statusEl = $("status");

let room = "";
let inbox = [];
let pollTimer = 0;
let deferredInstall = null;
let lastQrText = "";

function showError(msg) {
  errorEl.hidden = !msg;
  errorEl.textContent = msg || "";
}

function showStatus(msg) {
  statusEl.hidden = !msg;
  statusEl.textContent = msg || "";
  if (msg) setTimeout(() => {
    if (statusEl.textContent === msg) showStatus("");
  }, 1800);
}

function payload() {
  return payloadEl.value.trim();
}

function firstUrl(text) {
  const m = String(text || "").match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[).,!?;:]+$/, "") : "";
}

function shareBits() {
  const text = payload();
  const url = firstUrl(text);
  const title = url && text === url ? "" : text.split("\n")[0].slice(0, 80);
  return { title, text, url };
}

function composePrefill(title, text, url) {
  const parts = [];
  if (title && title !== text && title !== url) parts.push(title);
  if (text && text !== url) parts.push(text);
  if (url && !parts.some((p) => p.includes(url))) parts.push(url);
  return parts.join("\n").trim() || url || text || title || "";
}

function randomRoom() {
  const bytes = new Uint8Array(ROOM_LEN);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

function normalizeRoom(raw) {
  const code = String(raw || "").toUpperCase().replace(/[\s-]+/g, "");
  if (code.length < 10 || code.length > 16) return "";
  for (const ch of code) if (!ALPHABET.includes(ch)) return "";
  return code;
}

function store(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch { /* private mode */ }
}

function load(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function pairingUrl() {
  return `${location.origin}/nearby/?room=${encodeURIComponent(room)}`;
}

function drawQr(target, text) {
  if (!text) {
    target.innerHTML = "";
    return;
  }
  try {
    target.innerHTML = qrSvg(text, {
      ecc: "M",
      dark: "#000",
      light: "#fff",
      label: text,
    });
  } catch (err) {
    target.textContent = err?.message || "QR failed";
  }
}

function updateOpenLinks() {
  const { title, text, url } = shareBits();
  const body = text || url;
  const href = url || text;
  $("open-mail").href = `mailto:?subject=${encodeURIComponent(title || "Nearby")}&body=${encodeURIComponent(body)}`;
  $("open-sms").href = `sms:?body=${encodeURIComponent(body)}`;
  $("open-wa").href = `https://wa.me/?text=${encodeURIComponent(body)}`;
  $("open-tg").href = url
    ? `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`
    : `https://t.me/share/url?url=${encodeURIComponent(body)}&text=${encodeURIComponent(body)}`;
  $("open-x").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(body)}`;
  const chromeTarget = href.startsWith("http") ? href : location.href;
  $("open-chrome").href =
    `intent:${chromeTarget}#Intent;scheme=${chromeTarget.startsWith("https") ? "https" : "http"};package=com.android.chrome;end`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showStatus("COPIED");
    return true;
  } catch {
    payloadEl.focus();
    payloadEl.select();
    showError("Copy failed — select the text and copy it.");
    return false;
  }
}

async function api(body) {
  const res = await fetch("/api/nearby", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function renderInbox() {
  const list = $("inbox");
  list.innerHTML = "";
  $("inbox-empty").hidden = inbox.length > 0;
  for (const item of inbox) {
    const li = document.createElement("li");
    const p = document.createElement("p");
    p.className = "body";
    p.textContent = composePrefill(item.title, item.text, item.url);
    const row = document.createElement("div");
    row.className = "row";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "ghost";
    open.textContent = "OPEN";
    open.addEventListener("click", () => {
      const href = item.url || firstUrl(item.text);
      if (href) window.open(href, "_blank", "noopener");
      else {
        payloadEl.value = p.textContent;
        updateOpenLinks();
      }
    });
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "ghost";
    copy.textContent = "COPY";
    copy.addEventListener("click", () => copyText(p.textContent));
    const share = document.createElement("button");
    share.type = "button";
    share.className = "ghost";
    share.textContent = "SHARE";
    share.addEventListener("click", async () => {
      try {
        await navigator.share({
          title: item.title || "Nearby",
          text: item.text || item.url,
          url: item.url || undefined,
        });
      } catch { /* cancelled */ }
    });
    row.append(open, copy, share);
    li.append(p, row);
    list.append(li);
  }
}

function rememberInbox(items) {
  inbox = Array.isArray(items) ? items : [];
  store(INBOX_KEY, JSON.stringify({ room, inbox }));
  renderInbox();
}

async function joinRoom(code) {
  const next = normalizeRoom(code) || randomRoom();
  room = next;
  store(ROOM_KEY, room);
  $("room-code").textContent = room;
  drawQr($("room-qr"), pairingUrl());
  try {
    const data = await api({ op: "join", room });
    room = data.room || room;
    store(ROOM_KEY, room);
    $("room-code").textContent = room;
    drawQr($("room-qr"), pairingUrl());
    rememberInbox(data.items || []);
    showError("");
  } catch (err) {
    const cached = load(INBOX_KEY);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (parsed.room === room) rememberInbox(parsed.inbox || []);
      } catch { /* ignore */ }
    }
    showError(err?.message || "My devices needs a network.");
  }
}

async function pollInbox() {
  if (!room || document.hidden) return;
  try {
    const res = await fetch(`/api/nearby?room=${encodeURIComponent(room)}`, {
      cache: "no-store",
    });
    if (!res.ok) return;
    const data = await res.json();
    rememberInbox(data.items || []);
  } catch { /* offline */ }
}

function startPoll() {
  clearInterval(pollTimer);
  pollTimer = setInterval(pollInbox, 2000);
}

function svgToPng(svgEl, name) {
  const svg = svgEl.querySelector("svg");
  if (!svg) return;
  const xml = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([xml], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    const size = 1024;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    canvas.toBlob((png) => {
      URL.revokeObjectURL(url);
      if (!png) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(png);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, "image/png");
  };
  img.src = url;
}

function readShareQuery() {
  const q = new URLSearchParams(location.search);
  if (q.get("error")) showError(q.get("error"));
  const filled = composePrefill(q.get("title") || "", q.get("text") || "", q.get("url") || "");
  if (filled) payloadEl.value = filled;
  const fromQr = normalizeRoom(q.get("room"));
  if (q.has("title") || q.has("text") || q.has("url") || q.has("error") || q.has("room")) {
    const keep = fromQr ? `?room=${encodeURIComponent(fromQr)}` : "";
    history.replaceState(null, "", `/nearby/${keep}`);
  }
  return fromQr;
}

async function boot() {
  if ("serviceWorker" in navigator) {
    try {
      await navigator.serviceWorker.register("/nearby/sw.js", { scope: "/nearby/" });
    } catch (err) {
      showError(`The share handler couldn't start: ${err?.message || err}`);
    }
  }

  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstall = e;
    $("install").hidden = false;
  });
  $("install-btn").addEventListener("click", async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => {});
    deferredInstall = null;
    $("install").hidden = true;
  });

  const sharedRoom = readShareQuery();
  updateOpenLinks();
  payloadEl.addEventListener("input", updateOpenLinks);

  $("share-btn").addEventListener("click", async () => {
    const { title, text, url } = shareBits();
    if (!text && !url) {
      showError("Paste a link or some text first.");
      return;
    }
    if (navigator.share) {
      try {
        await navigator.share({
          title: title || "Nearby",
          text: text || url,
          url: url || undefined,
        });
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }
    await copyText(text || url);
  });

  $("copy-btn").addEventListener("click", () => {
    const text = payload();
    if (!text) {
      showError("Paste a link or some text first.");
      return;
    }
    copyText(text);
  });

  $("qr-btn").addEventListener("click", () => {
    const text = payload();
    if (!text) {
      showError("Paste a link or some text first.");
      return;
    }
    lastQrText = text;
    $("qr-panel").hidden = false;
    drawQr($("qr-svg"), text);
  });

  const closeFull = () => {
    $("qr-full").classList.remove("on");
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  $("qr-full-btn").addEventListener("click", async () => {
    drawQr($("qr-full-svg"), lastQrText || payload());
    $("qr-full").classList.add("on");
    try {
      await $("qr-full").requestFullscreen();
    } catch { /* overlay is enough */ }
  });
  $("qr-full").addEventListener("click", closeFull);
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeFull();
  });

  $("qr-png-btn").addEventListener("click", () => svgToPng($("qr-svg"), "nearby-qr.png"));

  $("send-devices").addEventListener("click", async () => {
    const { title, text, url } = shareBits();
    if (!text && !url) {
      showError("Paste a link or some text first.");
      return;
    }
    try {
      await api({ op: "send", room, title, text, url });
      showStatus("SENT TO MY DEVICES");
      await pollInbox();
    } catch (err) {
      showError(err?.message || "Send failed");
    }
  });

  $("copy-room").addEventListener("click", () => copyText(room));
  $("new-room").addEventListener("click", () => joinRoom(randomRoom()));
  $("join-btn").addEventListener("click", () => {
    const code = normalizeRoom($("join-code").value);
    if (!code) {
      showError("That room code is too short or has characters Nearby does not use.");
      return;
    }
    joinRoom(code);
  });

  const start = sharedRoom || normalizeRoom(load(ROOM_KEY)) || randomRoom();
  await joinRoom(start);
  startPoll();
  addEventListener("visibilitychange", () => {
    if (!document.hidden) pollInbox();
  });
}

boot();
