// MONA LISA SECOND BOSS — after the first course of 2028.Ai clears, hold
// the run on Shang Tsung's chair until her Phaser 4.3.0 head-volleyball
// sequence finishes, then let the next course start.
//
// Inert with ?monaLisa=0 or ?online=1. The overlay is /mona-lisa/?bridge=1.
(function () {
  "use strict";

  var params = new URLSearchParams(location.search);
  if (params.get("monaLisa") === "0" || params.get("online") === "1") return;

  var played = false;
  var holding = false;
  var overlay = null;

  function phaserGame() {
    return window.__PHASER_4_GAME__ || window.__PHASER_GAME__ || null;
  }

  function gameScene() {
    var game = phaserGame();
    if (!game || !game.scene) return null;
    try {
      return game.scene.getScene("PhaserGameScene");
    } catch (_) {
      return null;
    }
  }

  function stageId() {
    var state = window.__CMG_GAME_STATE__ || window.gameState || window.__GAME_STATE__;
    if (state && state.stageId != null) return Number(state.stageId) || 0;
    var scene = gameScene();
    if (scene && scene.stageId != null) return Number(scene.stageId) || 0;
    return 0;
  }

  function holdScene(scene) {
    holding = true;
    try {
      scene.scene.pause();
    } catch (_) { /* the overlay still covers the clear card */ }
    try {
      if (scene.sound) scene.sound.pauseAll();
    } catch (_) { /* fine */ }
  }

  function releaseScene() {
    var scene = gameScene();
    holding = false;
    if (!scene) return;
    try {
      scene.scene.resume();
    } catch (_) { /* fine */ }
    try {
      if (scene.sound) scene.sound.resumeAll();
    } catch (_) { /* fine */ }
  }

  function closeOverlay() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    releaseScene();
  }

  function openOverlay() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.id = "mona-lisa-bridge";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "Mona Lisa second boss");
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:99999;background:#050014;display:grid;place-items:center;";
    var frame = document.createElement("iframe");
    frame.src = "/mona-lisa/?bridge=1&attract=1";
    frame.title = "Mona Lisa second boss";
    frame.allow = "autoplay";
    frame.style.cssText = "width:100%;height:100%;border:0;background:#050014;";
    overlay.appendChild(frame);
    document.body.appendChild(overlay);
  }

  window.addEventListener("message", function (ev) {
    if (!ev.data || ev.data.type !== "mona-lisa-complete") return;
    closeOverlay();
  });

  // A title's secret boss fight (game.bundle.js eggRun) opens on stage 0 too,
  // but it is no first course: beating him goes back to the title.
  function secretFight() {
    var state = window.__CMG_GAME_STATE__ || window.gameState || window.__GAME_STATE__;
    return !!(state && state.eggRun);
  }

  setInterval(function () {
    if (played || holding) return;
    var scene = gameScene();
    if (!scene || !scene.stageCleared) return;
    if (stageId() !== 0) return;
    if (secretFight()) return;
    played = true;
    holdScene(scene);
    openOverlay();
  }, 50);
})();
