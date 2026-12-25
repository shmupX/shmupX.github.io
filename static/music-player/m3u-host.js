// When a page that is not the music player itself is opened with ?m3u=,
// dock the player over it so the playlist actually plays.
//
//   foo.codemonkey.games/?m3u=https://cdn.example/instrumentals.m3u
//     -> /games/2028-ai?level=foo&m3u=…   (the subdomain keeps the query)
//     -> this script mounts /music-player/?m3u=<resolved>
//
// The launcher does the same docking itself (Dashboard.svelte) and a framed
// game leaves the query to its parent, so this script is a no-op inside an
// iframe. An address the player would refuse is ignored and the page is
// left alone.
(function () {
  "use strict";

  if (typeof window === "undefined" || window.parent !== window) return;

  var params;
  try {
    params = new URLSearchParams(window.location.search);
  } catch (_e) {
    return;
  }
  var raw = params.get("m3u");
  if (!raw || !String(raw).trim()) return;

  var playlist;
  try {
    playlist = new URL(String(raw).trim(), window.location.href);
  } catch (_e) {
    return;
  }
  if (playlist.protocol !== "http:" && playlist.protocol !== "https:") return;

  var player = new URL("/music-player/", window.location.origin);
  player.searchParams.set("m3u", playlist.href);
  if (params.get("autoplay") === "1") player.searchParams.set("autoplay", "1");

  function mount() {
    if (document.getElementById("shmupx-m3u-player")) return;

    var style = document.createElement("style");
    style.textContent =
      "#shmupx-m3u-player{position:fixed;top:0;right:0;bottom:0;width:min(420px,100vw);" +
      "z-index:2147483000;display:flex;flex-direction:column;background:#050508;" +
      "border-left:1px solid rgba(255,255,255,.12);box-shadow:-12px 0 40px rgba(0,0,0,.45)}" +
      "#shmupx-m3u-player iframe{flex:1;width:100%;border:0;background:#050508}" +
      "#shmupx-m3u-player .shmupx-m3u-bar{display:flex;align-items:center;gap:8px;" +
      "padding:6px 10px;font:12px/1.2 sans-serif;color:#ddd;background:#0b0b12}" +
      "#shmupx-m3u-player button{margin-left:auto;background:transparent;color:#ddd;" +
      "border:1px solid rgba(255,255,255,.25);border-radius:4px;padding:2px 8px;cursor:pointer}";
    document.head.appendChild(style);

    var panel = document.createElement("div");
    panel.id = "shmupx-m3u-player";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Music player");

    var bar = document.createElement("div");
    bar.className = "shmupx-m3u-bar";
    var label = document.createElement("span");
    label.textContent = "Music player";
    var close = document.createElement("button");
    close.type = "button";
    close.setAttribute("aria-label", "Close music player");
    close.textContent = "Close";
    close.addEventListener("click", function () {
      panel.remove();
    });
    bar.appendChild(label);
    bar.appendChild(close);

    var frame = document.createElement("iframe");
    frame.title = "music player";
    frame.setAttribute("allow", "autoplay; encrypted-media");
    frame.src = player.href;

    panel.appendChild(bar);
    panel.appendChild(frame);
    document.body.appendChild(panel);
  }

  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });
})();
