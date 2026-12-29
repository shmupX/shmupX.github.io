// The QuickJS launcher's page script: the list, the frame and its controls.
//
//   /quickjs/                 the list
//   /quickjs/?game=drift      straight into a game of games.json
//
// Each game gets a fresh frame (player.html), so quitting or restarting one
// drops its engine, its heap and its sound with it. The frame is this page's
// own code, on this origin; the game is not in the frame's realm but inside
// QuickJS, which is what keeps it away from both.

const $ = (id) => document.getElementById(id);
const page = $("page");
const screen = $("screen");
const list = $("games");
const status = $("status");
const params = new URLSearchParams(location.search);

let games = [];
let playing = null; // the game in the frame
let frame = null;
let paused = false;

function playerUrl(game) {
  return "/quickjs/player.html?" + new URLSearchParams({ build: game.build });
}

function setStatus(text, isError = false) {
  status.textContent = text;
  status.classList.toggle("error", isError);
}

function setPaused(next) {
  if (!frame) return;
  paused = next;
  frame.contentWindow.postMessage({ type: "cmg-pause", paused }, location.origin);
  $("paused").hidden = !paused;
  $("pause").textContent = paused ? "Resume" : "Pause";
  if (paused) $("resume").focus();
  else frame.focus();
}

function dropFrame() {
  frame?.remove();
  frame = null;
  paused = false;
  $("paused").hidden = true;
  $("pause").textContent = "Pause";
}

function remember(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("game", id);
  else url.searchParams.delete("game");
  history.replaceState(null, "", url);
}

function play(game) {
  dropFrame();
  playing = game;
  frame = document.createElement("iframe");
  frame.title = game.title;
  frame.allow = "autoplay; fullscreen; gamepad";
  frame.src = playerUrl(game);
  // The game hears the keyboard only while its frame has the focus.
  frame.addEventListener("load", () => frame?.focus());
  screen.prepend(frame);
  $("idle").hidden = true;
  $("bar").hidden = false;
  page.classList.add("playing");
  setStatus("Loading…");
  for (const button of list.querySelectorAll("button")) {
    button.setAttribute("aria-current", String(button.dataset.id === game.id));
  }
  remember(game.id);
}

function quit() {
  const id = playing?.id;
  dropFrame();
  playing = null;
  if (document.fullscreenElement) document.exitFullscreen();
  $("idle").hidden = false;
  $("bar").hidden = true;
  page.classList.remove("playing");
  for (const button of list.querySelectorAll("button")) {
    button.setAttribute("aria-current", "false");
    if (button.dataset.id === id) button.focus();
  }
  remember(null);
}

function showStatus(report) {
  switch (report.state) {
    case "loading":
      return setStatus("Loading…");
    case "error":
      return setStatus("The game stopped. The error is on its screen.", true);
    case "paused":
      return setStatus("Paused");
    default:
      return setStatus(
        `${report.fps} fps · ${report.frameMs.toFixed(1)} ms in QuickJS · ` +
          `${(report.heap / 1024 / 1024).toFixed(1)} MB`,
      );
  }
}

addEventListener("message", (event) => {
  if (!frame || event.source !== frame.contentWindow) return;
  if (event.origin !== location.origin) return;
  if (event.data?.type === "quickjs-status") showStatus(event.data);
  else if (event.data?.type === "tg16-toggle-controls") setPaused(!paused);
});
addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !frame) return;
  event.preventDefault();
  setPaused(!paused);
});

$("pause").addEventListener("click", () => setPaused(!paused));
$("resume").addEventListener("click", () => setPaused(false));
$("restart").addEventListener("click", () => play(playing));
$("quit").addEventListener("click", quit);
$("full").addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.querySelector(".stage").requestFullscreen?.().catch(() => {});
  frame?.focus();
});

try {
  const response = await fetch("/quickjs/games.json");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  games = (await response.json()).games;
} catch (error) {
  $("list-error").hidden = false;
  $("list-error").textContent =
    `The game list did not load (${error.message}). Reload the page to try again.`;
}
for (const game of games) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "game";
  button.dataset.id = game.id;
  const title = document.createElement("b");
  title.textContent = game.title;
  const sub = document.createElement("span");
  sub.textContent = game.sub;
  button.append(title, sub);
  button.addEventListener("click", () => play(game));
  const item = document.createElement("li");
  item.append(button);
  list.append(item);
}
const wanted = games.find((game) => game.id === params.get("game"));
if (wanted) play(wanted);
