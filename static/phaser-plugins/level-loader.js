// Level Loader — a Phaser 4 ScenePlugin that resolves a "level" from one of
// several sources (an offline-baked record, a Firebase Realtime Database
// entry, or a level-editor draft in localStorage) and merges it into a base
// "recipe" object describing enemies, bosses, the player, the stage atlas and
// custom audio.
//
// This logic was extracted from the 2019-es7 game's BootScene, where it lived
// inline and was hard-wired to that game's `gameState`/constants. Here it is a
// self-contained, reusable plugin: the game-specific bits (which base recipe to
// merge into, the atlas/texture keys, how to prime per-stage state) are passed
// in as options instead of being baked in.
//
// USAGE
//   import { levelLoaderScenePluginConfig } from "/phaser-plugins/level-loader.js";
//
//   const config = {
//     type: Phaser.WEBGL,
//     scene: BootScene,
//     plugins: {
//       scene: [levelLoaderScenePluginConfig({ mapping: "levelLoader" })],
//     },
//   };
//   new Phaser.Game(config);
//
//   // ...then inside a scene that preloaded the base recipe + atlas:
//   class BootScene extends Phaser.Scene {
//     create() {
//       this.levelLoader.loadLevel({
//         baseRecipeKey: "recipe",
//         atlasKey: "game_asset",
//         onPrimeState: (recipe, info) => primeGameState(recipe, info.stageId),
//       }).then((result) => {
//         this.scene.start(result.showTitle ? "TitleScene" : "GameScene");
//       });
//     }
//   }
//
// Phaser must be loaded before `createLevelLoaderPlugin` is called. Because the
// plugin class extends `Phaser.Plugins.ScenePlugin`, it is produced lazily by a
// factory rather than at module-evaluation time, so importing this module never
// depends on Phaser already being present.
//
// Besides the plugin, this module exports the Phaser-free helpers the level
// EDITOR (static/editor/index.html) shares with the game: level-name/Firebase
// key sanitizing, stage-id clamping, the custom-audio IndexedDB opener, the
// Firebase database bootstrap, and DEFAULTS (the editor-play localStorage keys
// and custom-audio DB names live there). Keeping them here means the editor
// writes exactly what the plugin reads.

export const DEFAULTS = {
  defaultLevel: "foo",
  baseRecipeKey: "recipe",
  // shmupX's own games: the shmupX/ subtree of the database it shares with
  // cmg (lib/rtdb-root.ts), whose root-level levels/ and levelAliases/ are
  // cmg's catalog. Spelled into the ref() paths, not the config's
  // databaseURL: the Firebase SDK refuses a databaseURL with a path in it.
  // The level editor reads these too (LEVEL_LOADER_DEFAULTS), so where it
  // saves a game is where the game loads it from.
  levelsPath: "shmupX/levels",
  // A level's other names: alias -> key (lib/level-subdomain.ts).
  aliasesPath: "shmupX/levelAliases",
  atlasKey: "game_asset",
  // The SP cut-in a custom game plays where it drew none: rando's, a
  // spritesheet of cutin0..cutin8 in order, loaded with the atlases
  // (applyCustomCutin).
  customCutinKey: "cutin_custom",
  // stage0..stage9 — Dezaemon 2's own maximum, and what the 2019-es7 runtime
  // plays. Only five sets of per-stage backgrounds and voices exist, so stage
  // 5 and up reuse them (stageId % 5); see 2019-es7 src/phaser/stages.js.
  maxStage: 9,
  // How long a boot waits on a game's secret level (applySecretLevel) before
  // it starts without one. The database's once() never settles while a page
  // is offline, and the game itself must still open.
  secretLevelTimeoutMs: 10000,
  editorRecipeKey: "__editorPhaserRecipe__",
  editorStageKey: "__editorPhaserStageId__",
  fallbackOnError: true,
  lowMode: false,
  // Firebase data keys that carry a base64 image, mapped to the texture key to
  // create. `replace: true` removes any existing texture of that key first.
  titleImageKeys: {
    titleBgDataURL: { key: "title_bg", replace: true },
    logoDataURL: { key: "custom_logo", replace: false },
    subTitleDataURL: { key: "custom_subTitle", replace: false },
    titleStartTextDataURL: { key: "custom_titleStartText", replace: false },
  },
  audio: {
    enabled: true,
    dbName: "editorCustomAudio",
    store: "customAudio",
    customBgmDir: "assets/custom-bgm/",
    manifestKey: "custom-bgm-manifest",
    baseUrlElementId: "baseUrl",
  },
  // Where the level editor publishes its working atlas, keyed per atlas
  // ("atlas:game_asset", "atlas:game_ui"), so which atlas the editor happens
  // to have open does not decide what the game gets.
  editorAtlas: {
    enabled: true,
    dbName: "editorViewerBridge",
    store: "assets",
    keyPrefix: "atlas:",
  },
};

// How many sets of per-stage backdrops the runtime ships (stage_loop0..4,
// stage_end0..4); stage 5 and up draw stage N % 5's. A level's own
// `stageBackgrounds` are keyed the same way.
const STAGE_BACKGROUND_SETS = 5;

// Every field the runtime reads a boss projectile record out of
// (game.bundle.js, `scene.bossProjData*`). A boss's bullets are spread over
// four independent slots, so anything that repairs one repairs all of them.
const BOSS_PROJECTILE_KEYS = [
  "bulletData",
  "projectileData",
  "bulletDataA",
  "projectileDataA",
  "bulletDataB",
  "projectileDataB",
  "bulletDataC",
  "projectileDataC",
];

function deepClone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

// One stage of a level record, in the shape the game scene reads: the wave
// grid, the per-wave scroll rows that keep an imported stage's pacing (only
// meaningful with one entry per wave, or the runtime gets a mismatched pair),
// and the tile grid that replaces the stock backdrop. Used for both the flat
// open-stage fields and each entry of the `stages` map.
function stageRecordFromLevel(src) {
  if (!src || !Array.isArray(src.enemylist) || !src.enemylist.length) {
    return null;
  }
  const stage = { enemylist: src.enemylist };
  if (
    Array.isArray(src.waveRows) &&
    src.waveRows.length === src.enemylist.length
  ) {
    stage.waveRows = src.waveRows;
    if (Number.isFinite(src.waveInterval) && src.waveInterval > 0) {
      stage.waveInterval = src.waveInterval;
    }
  }
  if (src.background) stage.background = src.background;
  if (src.items) stage.items = src.items;
  return stage;
}

function readParam(name) {
  if (typeof globalThis === "undefined" || !globalThis.location) {
    return null;
  }
  try {
    return new URLSearchParams(globalThis.location.search).get(name);
  } catch (_e) {
    return null;
  }
}

export function sanitizeLevelName(name) {
  return name ? name.replace(/[.#$/\[\]]/g, "_").trim() : null;
}

// Firebase RTDB keys can't contain "." — encode it as the one-dot-leader
// character (U+2024) on write, and decode it back on read.
export function encodeFirebaseKey(key) {
  return key.replace(/\./g, "\u2024");
}

export function decodeFirebaseKey(key) {
  return key.replace(/\u2024/g, ".");
}

export function parseStageId(value, maxStage) {
  const stageId = Number(value);
  if (!Number.isFinite(stageId)) {
    return 0;
  }
  return Math.max(0, Math.min(maxStage, Math.floor(stageId)));
}

// The title plates a record brought art for — the three 2028.Ai's title
// draws from game_ui and a game may replace: the logo (logoDataURL, or a
// logo.gif in its game_ui set), the subtitle (subTitleDataURL, or a
// subTitle.gif / subTitleEn.gif there) and G's plate (a titleG.gif in that
// set, or one an older save left in its level atlas, which _liftUiFrames puts
// up) — and the scrolling backdrop behind them (titleBgDataURL). TitleScene
// reads it off recipe.customTitle to decide which stock plate a custom game
// still wears: none of its own means the game's name set in Orbitron for the
// logo, a plate naming only the genre for the subtitle, its own ship for G,
// and the gold 2028 backdrop rando drew for 2028.Ai's blue 2019 one. It
// also says whether the set carries a staff roll plate (staffrollName.gif),
// which the STAFF ROLL then shows in place of shmupX's own credits.
export function customTitleArt(data) {
  const art = { logo: false, subTitle: false, titleG: false, titleBg: false, staffroll: false };
  if (!data || typeof data !== "object") return art;
  const named = (frames, base) =>
    !!frames && typeof frames === "object" &&
    Object.keys(frames).some((k) => {
      const name = decodeFirebaseKey(k);
      return name === base + ".gif" || name === base + ".png";
    });
  const ui = data.uiAtlases && data.uiAtlases.game_ui && data.uiAtlases.game_ui.frames;
  art.logo = !!data.logoDataURL || named(ui, "logo");
  art.subTitle = !!data.subTitleDataURL || named(ui, "subTitle") || named(ui, "subTitleEn");
  art.titleG = named(ui, "titleG") || (!!data.atlasImageDataURL && named(data.atlasFrames, "titleG"));
  art.titleBg = !!data.titleBgDataURL;
  art.staffroll = named(ui, "staffrollName");
  return art;
}

// What the title calls a game that drew no logo: the record's title, else its
// own name, else the key it was fetched by. `name` is the key the editor saves
// under, so a game called something else on screen says so in `title` (gs's
// is SQUAD) — which the app it exports is called on a phone, too.
export function titleNameOf(data, levelName) {
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  const own = data ? text(data.title) || text(data.name) : "";
  return own || (typeof levelName === "string" ? levelName : "") || null;
}

// ---- A secret level ---------------------------------------------------------

// A game may name another cloud level as its secret level: `secretLevel`, that
// level's key or one of its aliases (or { level } for the same). Once the game
// is beaten, by whichever of its endings, the run goes on into that level's
// stages and its boss before the game's own ending plays: applySecretLevel
// below, and secretSpan in game.bundle.js. foo names hellophaser, RonaGun.

// The secret level's sounds, in the audio cache: its keys are the game's own
// keys (boss_bison_bgm), so they cannot share a name with them.
export const SECRET_AUDIO_PREFIX = "secret:";

// The level a record names as its secret level, or null.
export function secretLevelName(levelData) {
  const raw = levelData && levelData.secretLevel;
  const name = typeof raw === "string" ? raw : raw && typeof raw.level === "string" ? raw.level : "";
  return sanitizeLevelName(name) || null;
}

// A recipe's stage numbers, ascending.
function recipeStageNumbers(recipe) {
  const ids = [];
  for (const key in recipe || {}) {
    const m = /^stage(\d+)$/.exec(key);
    if (m) ids.push(Number(m[1]));
  }
  return ids.sort((a, b) => a - b);
}

// Put a secret level's stages into a game's merged recipe, past the game's own
// last stage. The stage and boss records are renumbered to follow it, and
// `recipe.secretLevel` becomes where they sit and what else the level brought:
//
//   { level, title, first, count, stages, enemyData, trail, endsOnClear,
//     ownItems, audioKeys }
//
// `stages` is each stage's number in its own game, which decides the stock
// routine, voices and backdrop it plays with there. The level's enemy records
// stay on the descriptor instead of joining the game's own: two games letter
// their enemies independently, and one record with a Dezaemon script among a
// web game's would have the runtime take the whole game for a cart
// (isImportedLevel). `trail` is the level's own ship's, which the visiting
// ship wears there. Returns the descriptor, or null (and no secretLevel on the
// recipe) when the level has no stage or the game no room for one: stage
// numbers stop at maxStage.
export function installSecretLevel(recipe, secretRecipe, opts) {
  const o = opts || {};
  const maxStage = o.maxStage != null ? o.maxStage : DEFAULTS.maxStage;
  delete recipe.secretLevel;
  const own = recipeStageNumbers(recipe);
  const theirs = recipeStageNumbers(secretRecipe);
  const first = (own.length ? own[own.length - 1] : 0) + 1;
  const count = Math.min(theirs.length, maxStage - first + 1);
  if (count < 1) return null;
  if (!recipe.bossData || typeof recipe.bossData !== "object") recipe.bossData = {};
  const bosses = secretRecipe.bossData || {};
  for (let k = 0; k < count; k++) {
    recipe["stage" + (first + k)] = secretRecipe["stage" + theirs[k]];
    const boss = bosses["boss" + theirs[k]];
    if (boss) recipe.bossData["boss" + (first + k)] = boss;
    else delete recipe.bossData["boss" + (first + k)];
  }
  const player = secretRecipe.playerData || {};
  recipe.secretLevel = {
    level: o.level || null,
    title: o.title || null,
    first: first,
    count: count,
    stages: theirs.slice(0, count),
    enemyData: secretRecipe.enemyData || {},
    trail: player.trail && typeof player.trail === "object" ? player.trail : null,
    endsOnClear: !!secretRecipe.endsOnClear,
    ownItems: !!secretRecipe.ownItems,
    audioKeys: []
  };
  return recipe.secretLevel;
}

// Does a level record carry a whole game's framing, or one stage's grid? A
// story, its own title art, or a second stage says it is a game — which is
// what every game the editor saves under a name is — and a bare grid, the
// shape ?level= was made for, says it is a level.
export function recordIsAGame(data) {
  if (!data || typeof data !== "object") return false;
  const story = data.storyData;
  if (story && typeof story === "object" && Object.keys(story).length) return true;
  if (data.logoDataURL || data.titleBgDataURL || data.subTitleDataURL || data.titleStartTextDataURL) return true;
  // A title plate of its own in the record's game_ui set says the same.
  const art = customTitleArt(data);
  if (art.logo || art.subTitle || art.titleG) return true;
  if (data.dezaemonTitle && typeof data.dezaemonTitle === "object") return true;
  const stages = data.stages && typeof data.stages === "object" ? data.stages : null;
  return !!stages && Object.keys(stages).filter((k) => /^stage\d+$/.test(k)).length > 1;
}

// ---- The cabinet: the page around the game ---------------------------------

// What a level puts around the game on its page (`cabinet`), as the editor's
// CABINET saves it and the plugin's applyCabinet / loadingArt put it up:
//
//   backdrop  a picture over the page behind everything (drawn cover)
//   frame     { image, screen? } — a bezel around the screen. Without a
//             `screen` rect it is scaled to the game's height and centered on
//             it, the way the 2019 page laid img/frame.jpg under its canvas;
//             with one ({ x, y, w, h } in the picture's own pixels) that part
//             of it is where the game draws.
//   howto     the HOW TO PLAY card the title's button opens
//   loading   { frames, bg? } — the loading screen: the spinner's frames,
//             played in order, and the picture shown faintly under them, in
//             place of the runtime's loading0..2.gif over loading_bg.png
//
// Every picture is a data URL (or a URL the page may fetch). The 2019 game's
// page had all four, and the cloud game 2019 carries them. normalizeCabinet
// returns the record's cabinet with everything that is not one of these
// dropped, or null when nothing is left; the editor stores exactly that.
const CABINET_GAME_W = 256;
const CABINET_GAME_H = 480;

function isImageSource(value) {
  return typeof value === "string" && /^(data:image\/|https?:\/\/|\.{0,2}\/)/.test(value);
}

export function normalizeLoadingArt(art) {
  if (!art || typeof art !== "object") return null;
  let frames = art.frames;
  // The database hands a sparse array back as an object of indices.
  if (frames && typeof frames === "object" && !Array.isArray(frames)) {
    frames = Object.keys(frames).sort((a, b) => Number(a) - Number(b)).map((k) => frames[k]);
  }
  frames = Array.isArray(frames) ? frames.filter(isImageSource) : [];
  const bg = isImageSource(art.bg) ? art.bg : null;
  if (!frames.length && !bg) return null;
  return bg ? { frames, bg } : { frames };
}

export function normalizeCabinet(cabinet) {
  if (!cabinet || typeof cabinet !== "object") return null;
  const out = {};
  if (isImageSource(cabinet.backdrop)) out.backdrop = cabinet.backdrop;
  const frame = cabinet.frame;
  if (frame && typeof frame === "object" && isImageSource(frame.image)) {
    out.frame = { image: frame.image };
    const s = frame.screen;
    if (s && typeof s === "object") {
      const rect = { x: Number(s.x), y: Number(s.y), w: Number(s.w), h: Number(s.h) };
      if ([rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) && rect.w > 0 && rect.h > 0) {
        out.frame.screen = rect;
      }
    }
  }
  if (isImageSource(cabinet.howto)) out.howto = cabinet.howto;
  const loading = normalizeLoadingArt(cabinet.loading);
  if (loading) out.loading = loading;
  return Object.keys(out).length ? out : null;
}

// Where the game draws inside a frame picture of `imageW` x `imageH`: its
// `screen` rect, or the 2019 page's convention — as tall as the picture, the
// game's own proportions, centered.
export function cabinetScreenRect(frame, imageW, imageH) {
  const s = frame && frame.screen;
  if (s && Number(s.w) > 0 && Number(s.h) > 0) {
    return { x: Number(s.x) || 0, y: Number(s.y) || 0, w: Number(s.w), h: Number(s.h) };
  }
  const w = imageH * CABINET_GAME_W / CABINET_GAME_H;
  return { x: (imageW - w) / 2, y: 0, w, h: imageH };
}

// Where a frame picture of `imageW` x `imageH` is drawn so that its screen
// rect lies over the game, `game` being the canvas's box (left, top, width,
// height) in the coordinates the answer is wanted in. Scaled to fit the
// canvas, centered on it.
export function cabinetFrameBox(frame, imageW, imageH, game) {
  const r = cabinetScreenRect(frame, imageW, imageH);
  const s = Math.min(game.width / r.w, game.height / r.h);
  return {
    x: game.left + (game.width - r.w * s) / 2 - r.x * s,
    y: game.top + (game.height - r.h * s) / 2 - r.y * s,
    w: imageW * s,
    h: imageH * s,
  };
}

// Where a backdrop picture of `imageW` x `imageH` is drawn: covering a box as
// wide as the page (`pageW`) and as tall as the game, centered on the game —
// not the viewport. The 2019 page drew bg.jpg to cover its viewport, but its
// canvas was as tall as the viewport; here the canvas is fitted inside it,
// and on a phone that leaves a few pixels above and below the game where a
// viewport-covering backdrop showed its own top and bottom rows as two lines.
// Sized to the game it fills the sides of a wide screen just as before and
// stays behind the canvas on a narrow one.
export function cabinetBackdropBox(imageW, imageH, pageW, game) {
  const s = Math.max(pageW / imageW, game.height / imageH);
  const w = imageW * s;
  const h = imageH * s;
  return {
    x: game.left + game.width / 2 - w / 2,
    y: game.top + game.height / 2 - h / 2,
    w,
    h,
  };
}

// The canvas's box in page coordinates, to the fraction: the page centers it
// with flexbox at, say, 3.5px from the top, and offsetTop rounds that to 4 —
// a frame laid at the rounded offset overhangs the canvas by half a pixel on
// one side, a hairline of its edge. Client rects keep the fraction. Under the
// page's landscape fallback (lib/game-page.ts FIT_PORTRAIT rotates the
// document and patches the canvas's getBoundingClientRect to answer in the
// unrotated, local frame) the rect is already in the page's own coordinates.
function cabinetCanvasBox(canvas) {
  const c = canvas.getBoundingClientRect();
  return { left: c.left, top: c.top, width: c.width, height: c.height };
}

// The same box relative to the canvas's container, where the frame is
// positioned. The container is the page's origin under the rotation (it fills
// the page); otherwise its own rect says where it is.
function cabinetCanvasBoxIn(host, canvas) {
  const c = cabinetCanvasBox(canvas);
  const t = getComputedStyle(document.documentElement).transform;
  if (t && t !== "none") return c;
  const h = host.getBoundingClientRect();
  c.left -= h.left + host.clientLeft;
  c.top -= h.top + host.clientTop;
  return c;
}

// Runs `layout` now and again whenever the canvas or its container changes
// size: the page's fitCanvas sets the canvas's CSS size on every resize and
// orientation change, and a ResizeObserver follows it (a resize listener
// where there is none).
function watchCabinetLayout(host, layout) {
  layout();
  const canvas = host.querySelector("canvas");
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(layout);
    observer.observe(host);
    if (canvas) observer.observe(canvas);
  } else if (typeof window !== "undefined") {
    window.addEventListener("resize", () => setTimeout(layout, 60));
  }
}

// The backdrop over the page, drawn as cabinetBackdropBox says on the body.
// `img` has decoded (null: the picture would not, and plain cover is what
// there is).
function installCabinetBackdrop(host, img, src) {
  const style = document.body.style;
  style.backgroundColor = "#000";
  style.backgroundImage = 'url("' + src.replace(/["\\\s]/g, "") + '")';
  style.backgroundRepeat = "no-repeat";
  style.backgroundPosition = "center";
  style.backgroundSize = "cover";
  if (!img || !img.naturalWidth || !img.naturalHeight) return;
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const layout = () => {
    const pageW = document.body.clientWidth;
    const pageH = document.body.clientHeight;
    if (!pageW || !pageH) return;
    const canvas = host.querySelector("canvas");
    let game = canvas && cabinetCanvasBox(canvas);
    if (!game || !game.width || !game.height) game = { left: 0, top: 0, width: pageW, height: pageH };
    const b = cabinetBackdropBox(W, H, pageW, game);
    style.backgroundSize = b.w + "px " + b.h + "px";
    style.backgroundPosition = b.x + "px " + b.y + "px";
  };
  watchCabinetLayout(host, layout);
}

// The frame around the screen, put into the canvas's container behind the
// canvas and drawn as cabinetFrameBox says. `img` has decoded.
function installCabinetFrame(host, img, frame) {
  const old = host.querySelector("#shmupx-cabinet-frame");
  if (old) old.remove();
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  img.id = "shmupx-cabinet-frame";
  img.alt = "";
  img.draggable = false;
  img.style.cssText = "position:absolute;left:0;top:0;z-index:0;max-width:none;max-height:none;" +
    "pointer-events:none;user-select:none;-webkit-user-select:none;-webkit-user-drag:none;";
  host.insertBefore(img, host.firstChild);
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const layout = () => {
    const canvas = host.querySelector("canvas");
    if (!canvas) return;
    canvas.style.position = "relative";
    canvas.style.zIndex = "1";
    const game = cabinetCanvasBoxIn(host, canvas);
    if (!game.width || !game.height) return;
    const b = cabinetFrameBox(frame, W, H, game);
    img.style.width = b.w + "px";
    img.style.height = b.h + "px";
    img.style.left = b.x + "px";
    img.style.top = b.y + "px";
  };
  watchCabinetLayout(host, layout);
}

// The HOW TO PLAY card, as the 2019 page showed it: over a dark cover, as
// wide as the page (scrolling when taller), closed by its ×, a tap on the
// cover or Escape. It defines window.howtoModalOpen, which the title's HOW TO
// PLAY button calls — and the button shows only when that exists.
function installCabinetHowto(src) {
  const old = document.getElementById("shmupx-howto");
  if (old) old.remove();
  const modal = document.createElement("div");
  modal.id = "shmupx-howto";
  modal.style.cssText = "position:fixed;inset:0;z-index:10001;display:none;";
  const cover = document.createElement("div");
  cover.style.cssText = "position:absolute;inset:0;background:rgba(0,0,0,.9);";
  const content = document.createElement("div");
  content.style.cssText = "position:relative;height:100%;width:90%;max-width:1500px;margin:0 auto;" +
    "overflow:auto;text-align:center;-webkit-overflow-scrolling:touch;";
  const img = document.createElement("img");
  img.src = src;
  img.alt = "HOW TO PLAY";
  img.draggable = false;
  img.style.cssText = "display:inline-block;width:100%;height:auto;";
  content.appendChild(img);
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "×";
  close.setAttribute("aria-label", "Close");
  close.style.cssText = "position:absolute;top:1.5%;right:5%;width:34px;height:34px;padding:0;border:0;" +
    "border-radius:4px;background:#fff;color:#000;font:700 26px/34px sans-serif;text-align:center;cursor:pointer;";
  modal.appendChild(cover);
  modal.appendChild(content);
  modal.appendChild(close);
  const open = () => {
    modal.style.display = "block";
    content.scrollTop = 0;
  };
  const hide = () => {
    modal.style.display = "none";
  };
  cover.addEventListener("click", hide);
  close.addEventListener("click", hide);
  // Phaser hears pointer-ups on the window as well as on its canvas, and the
  // title's tap zone starts the game on one: what happens on the card stays
  // on the card.
  const kept = ["pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "mousemove",
    "touchstart", "touchend", "touchmove", "click"];
  for (const type of kept) modal.addEventListener(type, (e) => e.stopPropagation());
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal.style.display !== "none") hide();
  });
  document.body.appendChild(modal);
  globalThis.howtoModalOpen = open;
  globalThis.howtoModalClose = hide;
}

export function openCustomAudioDB(dbName, store) {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB not available"));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(store)) {
        db.createObjectStore(store);
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}

// The name a level's custom track goes by in a downloaded custom-bgm/ folder:
// the first sixteen hex digits of the SHA-1 of its URL, and ".mp3". Every
// downloader names its files this way (scripts/2028-ai/download-custom-bgm.ts
// for the site, shmup-harbor's build-level and the in-game forge for an
// exported app), so the name says whose track a file is. A hash by hand
// because the loader queues its audio synchronously and crypto.subtle is
// async, and absent outside a secure context. Nothing here is a secret.
export function customBgmFileName(url) {
  const bytes = new TextEncoder().encode(String(url));
  const words = [];
  for (let i = 0; i < bytes.length; i++) {
    words[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
  }
  words[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8);
  words[(((bytes.length + 8) >> 6) << 4) + 15] = bytes.length * 8;
  const rol = (n, by) => (n << by) | (n >>> (32 - by));
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Array(80);
  for (let block = 0; block < words.length; block += 16) {
    let [a, b, c, d, e] = h;
    for (let t = 0; t < 80; t++) {
      w[t] = t < 16 ? words[block + t] | 0 : rol(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1);
      const f = t < 20 ? (b & c) | (~b & d) : t < 40 ? b ^ c ^ d : t < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const next = (rol(a, 5) + f + e + k + w[t]) | 0;
      e = d;
      d = c;
      c = rol(b, 30);
      b = a;
      a = next;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
  }
  const hex = h.map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
  return hex.slice(0, 16) + ".mp3";
}

function loadImage(src) {
  if (typeof Image === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const isBlob = typeof Blob !== "undefined" && src instanceof Blob;
    const url = isBlob ? URL.createObjectURL(src) : src;
    const img = new Image();
    // A loaded image keeps its blob URL: a GPU reset can drop its decoded
    // pixels, and the canvas replay (rememberCanvas) decodes it again from
    // that URL. Revoked, the replay drew nothing: a shelf cart's atlas (ship,
    // enemies, shots) came back blank after the tab was backgrounded.
    img.onload = () => resolve(img);
    img.onerror = () => {
      if (isBlob) URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

// The atlases a game's UI draws from — the title plates, buttons, banners —
// beside the level's own game_asset. The three share no frame name.
const UI_ATLAS_KEYS = ["game_ui", "title_ui"];

// The other spelling of a frame name: the editor and Firebase disagree on the
// suffix, and either satisfies a lookup of the other (see _stackAtlas).
function altFrameName(name) {
  if (name.endsWith(".png")) return name.slice(0, -4) + ".gif";
  if (name.endsWith(".gif")) return name.slice(0, -4) + ".png";
  return null;
}

// Cut `frames` out of `image` into a column of their own, so a few frames
// borrowed from a level's sheet can go onto another atlas without the whole
// sheet riding along. Resolves the frame map against the new canvas.
function cutFrames(image, frames) {
  const keys = Object.keys(frames);
  // A stableCanvas, like the atlas it is stacked onto: a stable canvas drawn
  // from one on the GPU goes down with it on a GPU reset.
  const canvas = stableCanvas(
    Math.max(1, ...keys.map((k) => frames[k].frame.w)),
    Math.max(1, keys.reduce((sum, k) => sum + frames[k].frame.h, 0)),
  );
  const ctx = canvas.getContext("2d");
  const out = {};
  let y = 0;
  for (const k of keys) {
    const f = frames[k].frame;
    ctx.drawImage(image, f.x, f.y, f.w, f.h, 0, y, f.w, f.h);
    out[k] = { frame: { x: 0, y, w: f.w, h: f.h } };
    y += f.h;
  }
  return { canvas, frames: out };
}

// A canvas that is painted once and must still be there after a GPU reset.
//
// A GPU reset — the GPU process restarting, which Android does under memory
// pressure and when a game is backgrounded — clears EVERY 2D canvas: Chromium
// fires `contextlost` on each, then `contextrestored` with an empty bitmap, and
// willReadFrequently (a canvas kept in CPU memory) does not exempt it. Phaser
// rebuilds each texture from the canvas it was cut from once its WebGL context
// is back, so a level's stacked atlas, scenery, SP faces and HUD line came back
// as nothing: no ship, no enemies, no shots, no stage, the image-backed HUD
// band still up and the score still climbing. Measured on a bare page with
// CDP's Browser.crashGpuProcess: plain and willReadFrequently canvases alike
// read 0 opaque pixels afterwards.
//
// So the canvas keeps its recipe. Every call and property set on its 2D
// context is logged (the images, gradients and ImageData it used are held by
// reference), and when the canvas is restored the log is played back onto it,
// oldest canvas first, because a later one draws from an earlier one. Then the
// canvas-backed textures are uploaded again (armCanvasRepaint). A canvas is
// built in the task that makes it (up to CANVAS_LOG_LIMIT calls); after that
// it may log only CANVAS_LATER_LIMIT more, and past that it is one the game
// repaints itself every frame (the SP lens): it stops logging and is left to.
//
// willReadFrequently is kept, as the first getContext the canvas gets: it is
// harmless, and where a browser does keep such a canvas in CPU memory the
// replay never has to run.
const CANVAS_LOG_LIMIT = 30000;
const CANVAS_LATER_LIMIT = 2000;
const CANVAS_CALLS = new Set([
  "arc", "arcTo", "beginPath", "bezierCurveTo", "clearRect", "clip", "closePath",
  "drawImage", "ellipse", "fill", "fillRect", "fillText", "lineTo", "moveTo",
  "putImageData", "quadraticCurveTo", "rect", "reset", "resetTransform",
  "restore", "rotate", "roundRect", "save", "scale", "setLineDash",
  "setTransform", "stroke", "strokeRect", "strokeText", "transform", "translate",
]);
const paintedCanvases = [];
const canvasRepaintHooks = new Set();
const armedGames = new WeakSet();
let canvasRepaintTimer = 0;
let canvasDecoding = false;

function stableCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx) rememberCanvas(canvas, ctx);
  return canvas;
}

// Log what is drawn on `canvas` and arrange for it to be drawn again. The
// context handed out from now on (this canvas's getContext, which Phaser's
// CanvasTexture calls too) is a pass-through that notes each call first.
function rememberCanvas(canvas, ctx) {
  if (
    typeof Proxy !== "function" || typeof canvas.addEventListener !== "function"
  ) return;
  const entry = {
    ref: typeof WeakRef === "function" ? new WeakRef(canvas) : { deref: () => canvas },
    getContext: canvas.getContext,
    width: canvas.width,
    height: canvas.height,
    ops: [],
    building: true,
    later: 0,
    lost: false,
    live: false,
  };
  setTimeout(() => {
    entry.building = false;
  }, 0);
  const note = (op) => {
    if (entry.building ? entry.ops.length >= CANVAS_LOG_LIMIT : ++entry.later > CANVAS_LATER_LIMIT) {
      entry.live = true;
      entry.ops = [];
    } else entry.ops.push(op);
  };
  const logged = new Proxy(ctx, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      if (!entry.live && CANVAS_CALLS.has(prop)) {
        return (...args) => {
          note({ call: prop, args });
          return value.apply(target, args);
        };
      }
      return value.bind(target);
    },
    set(target, prop, value) {
      if (!entry.live) note({ set: prop, value });
      return Reflect.set(target, prop, value, target);
    },
  });
  canvas.getContext = (type, options) =>
    type === "2d" ? logged : entry.getContext.call(canvas, type, options);
  canvas.addEventListener("contextlost", () => {
    entry.lost = true;
  });
  canvas.addEventListener("contextrestored", () => scheduleCanvasRepaint());
  paintedCanvases.push(entry);
}

function canvasContextLost(ctx) {
  return typeof ctx.isContextLost === "function" && ctx.isContextLost();
}

function scheduleCanvasRepaint(attempt = 0) {
  if (canvasRepaintTimer) return;
  canvasRepaintTimer = setTimeout(() => repaintLostCanvases(attempt), attempt ? 100 : 0);
}

// Play the log back onto every canvas that was lost, oldest first. A canvas
// that draws from an older one must not be painted before that one is back, so
// while any lost canvas is still waiting for its own `contextrestored` this
// tries again shortly (and gives up waiting after ~3 s).
function repaintLostCanvases(attempt) {
  canvasRepaintTimer = 0;
  const lost = [];
  for (let i = paintedCanvases.length - 1; i >= 0; i--) {
    const entry = paintedCanvases[i];
    const canvas = entry.ref.deref();
    if (!canvas) paintedCanvases.splice(i, 1);
    else if (entry.lost) lost.unshift([entry, canvas]);
  }
  if (!lost.length) return;
  const contexts = lost.map(([entry, canvas]) => entry.getContext.call(canvas, "2d"));
  if (attempt < 30 && contexts.some((ctx) => !ctx || canvasContextLost(ctx))) {
    scheduleCanvasRepaint(attempt + 1);
    return;
  }
  // drawImage of an image whose decoded pixels went with the GPU process
  // paints nothing, so every image the logs draw is decoded again first
  // (decode() re-reads it from its URL, which loadImage keeps alive).
  if (!canvasDecoding) {
    const decodes = [];
    for (const [entry] of lost) {
      for (const op of entry.ops) {
        const src = op.call === "drawImage" ? op.args[0] : null;
        if (src && typeof src.decode === "function" && src.src) decodes.push(src.decode().catch(() => {}));
      }
    }
    if (decodes.length) {
      canvasDecoding = true;
      Promise.all(decodes).then(() => {
        repaintLostCanvases(attempt);
        canvasDecoding = false;
      });
      return;
    }
  }
  let repainted = 0;
  lost.forEach(([entry, canvas], i) => {
    const ctx = contexts[i];
    if (!ctx || canvasContextLost(ctx)) return;
    entry.lost = false;
    if (entry.live || canvas.width !== entry.width || canvas.height !== entry.height) return;
    if (typeof ctx.reset === "function") ctx.reset();
    else {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    for (const op of entry.ops) {
      try {
        if (op.call) ctx[op.call](...op.args);
        else ctx[op.set] = op.value;
      } catch (_e) { /* a source that is gone: the rest of the recipe still paints */ }
    }
    repainted++;
  });
  if (!repainted) return;
  for (const hook of canvasRepaintHooks) {
    try {
      hook(repainted);
    } catch (_e) { /* one hook must not stop the others */ }
  }
}

// Make `game` take its canvas-backed textures back after a GPU reset: when the
// WebGL context is restored, repaint whatever canvas was lost (scheduled, since
// the 2D canvases come back on their own events), and once canvases have been
// repainted upload every canvas texture again if the context is live — the
// textures Phaser rebuilt at restore were cut from blank canvases when the 2D
// context came back later than WebGL's. When it came back earlier, Phaser's
// own rebuild already read the repainted canvases. Safe to call twice.
function armCanvasRepaint(game) {
  if (!game || armedGames.has(game)) return;
  armedGames.add(game);
  const arm = () => {
    const renderer = game.renderer;
    if (!renderer || typeof renderer.on !== "function") return;
    canvasRepaintHooks.add(() => {
      const gl = renderer.gl;
      if (!gl || renderer.contextLost || (typeof gl.isContextLost === "function" && gl.isContextLost())) return;
      const textures = game.textures;
      if (!textures) return;
      for (const key of textures.getTextureKeys()) {
        for (const source of textures.get(key).source) {
          if (source.isCanvas && source.glTexture) source.update();
        }
      }
    });
    renderer.on("restorewebgl", () => scheduleCanvasRepaint());
  };
  if (game.renderer) arm();
  else if (game.events && typeof game.events.once === "function") game.events.once("ready", arm);
}

// A texture painted once on a canvas, handed to Phaser as an image instead.
//
// The replay above keeps a lost canvas's recipe, and a phone still lost the
// art: Image Seal (a Dezaemon shelf cart, PLAYed from the editor) went on
// scoring with no ship, enemies, shots or scenery, while the score popups (cut
// from game_ui, an <img>) and the SP button's rim and ground (a canvas painted
// from shapes alone) came through. What a canvas had drawn from an image did
// not come back; what is an image did, because Phaser re-uploads an image
// texture from the image itself when WebGL is restored.
//
// So a canvas texture that is finished (a stacked atlas, the Dezaemon scenery
// strips, the SP faces, the zako bullet) is encoded to a PNG once and its
// texture source swapped to that image (TextureSource.updateSource, which
// keeps every Frame and the GL texture it uploads into). A GPU reset then has
// no canvas of theirs to lose, and Phaser restores them the way it restores
// game_ui. The blob URL is kept, as loadImage keeps it, so the image can be
// decoded again. Until the PNG is ready the canvas, with its recipe, stands
// in. Resolves false and changes nothing where it cannot: no toBlob, a Phaser
// without updateSource, or a texture re-stacked or removed meanwhile.
function bakeCanvasTexture(textures, key) {
  let texture = null;
  let source = null;
  let canvas = null;
  try {
    texture = textures && textures.exists(key) ? textures.get(key) : null;
    source = texture && texture.source ? texture.source[0] : null;
    canvas = source ? source.image : null;
  } catch (_e) {
    return Promise.resolve(false);
  }
  if (
    !canvas || typeof HTMLCanvasElement === "undefined" || !(canvas instanceof HTMLCanvasElement) ||
    typeof canvas.toBlob !== "function" || typeof source.updateSource !== "function"
  ) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob || null), "image/png");
    } catch (_e) {
      resolve(null);
    }
  }).then((blob) => (blob ? loadImage(blob) : null)).then((img) => {
    if (!img) return false;
    const current = textures.exists(key) ? textures.get(key) : null;
    if (
      current !== texture || source.image !== canvas ||
      img.naturalWidth !== canvas.width || img.naturalHeight !== canvas.height
    ) {
      if (typeof img.src === "string" && img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
      return false;
    }
    source.updateSource(img);
    return true;
  }).catch(() => false);
}

// The tallest or widest atlas this runtime hands Phaser.
//
// A level's atlas is stacked under the local one (_stackAtlas), and the local
// game_asset alone is 2048 x 2128. The editor's atlas for an imported cart
// repacks the stock frames with the cart's at 2048 wide, so stacking a shelf
// cart such as Image Seal makes one sheet a few thousand pixels taller again.
// A desktop GPU loads a texture up to 16384 on a side, and Image Seal played
// there. A phone's limit can be lower, and a texture over it uploads as
// nothing: on a Pixel 9 the ship, enemies, shots, scenery (cut from the same
// sheet) and title art were all missing from the first frame, while game_ui's
// HUD, the bomb ring and the OSD text drew. So a stacked atlas taller or wider
// than this is repacked frame by frame into a sheet that fits
// (packStackedFrames). 4096 is what every WebGL device loads; a renderer that
// reports less is believed.
const ATLAS_SIDE_LIMIT = 4096;
function atlasSideLimit(scene) {
  let max = 0;
  try {
    const game = scene && scene.sys && scene.sys.game ? scene.sys.game : scene ? scene.game : null;
    const renderer = game ? game.renderer : null;
    if (renderer && typeof renderer.getMaxTextureSize === "function") {
      max = Number(renderer.getMaxTextureSize()) || 0;
    }
  } catch (_e) {
    max = 0;
  }
  return max > 0 ? Math.min(max, ATLAS_SIDE_LIMIT) : ATLAS_SIDE_LIMIT;
}
// `frameMap` is a stacked atlas's frame map: a frame at y < localH is cut from
// `localSource`, one at y >= localH from `image` (drawn at localH). Each
// distinct rect is copied once into a new sheet, shelf-packed tallest first
// and no wider or taller than `limit`, and every name is pointed at its copy.
// A local frame the incoming atlas took over by name is left out, which is
// most of a cart's repacked copy of the stock frames. Null when the frames
// will not fit in `limit` either: the caller stacks as before.
function packStackedFrames(localSource, image, localH, frameMap, limit) {
  const PAD = 1;
  const rects = new Map();
  const names = [];
  for (const name in frameMap) {
    const f = frameMap[name] && frameMap[name].frame;
    if (!f || !(f.w > 0) || !(f.h > 0)) continue;
    const incoming = f.y >= localH;
    const y = incoming ? f.y - localH : f.y;
    const key = (incoming ? "I" : "L") + "|" + f.x + "|" + y + "|" + f.w + "|" + f.h;
    if (!rects.has(key)) {
      rects.set(key, { src: incoming ? image : localSource, x: f.x, y, w: f.w, h: f.h, dx: 0, dy: 0 });
    }
    names.push([name, key]);
  }
  const list = Array.from(rects.values()).sort((a, b) => b.h - a.h || b.w - a.w);
  let cx = 0;
  let cy = 0;
  let rowH = 0;
  let usedW = 0;
  for (const r of list) {
    if (r.w > limit || r.h > limit) return null;
    if (cx + r.w > limit) {
      cy += rowH + PAD;
      cx = 0;
      rowH = 0;
    }
    r.dx = cx;
    r.dy = cy;
    cx += r.w + PAD;
    rowH = Math.max(rowH, r.h);
    usedW = Math.max(usedW, r.dx + r.w);
  }
  const usedH = cy + rowH;
  if (!list.length || usedH > limit) return null;
  const canvas = stableCanvas(usedW, usedH);
  const ctx = canvas.getContext("2d");
  for (const r of list) ctx.drawImage(r.src, r.x, r.y, r.w, r.h, r.dx, r.dy, r.w, r.h);
  const frames = {};
  for (const [name, key] of names) {
    const r = rects.get(key);
    frames[name] = { frame: { x: r.dx, y: r.dy, w: r.w, h: r.h } };
  }
  return { canvas, frames };
}
// The canvas and frame map for `image` stacked under `localSource`, the way
// _stackAtlas has always laid it out, unless that is over atlasSideLimit and
// the frames repack into a sheet that is not.
// What each stacking did, for the atlasInfo=1 readout (armAtlasInfo in
// game.bundle.js). Kept short and only ever read by that readout.
function atlasInfoNote(kind, data) {
  try {
    const list = globalThis.__atlasInfoLog || (globalThis.__atlasInfoLog = []);
    if (list.length < 40) list.push(Object.assign({ kind }, data));
  } catch (_e) {
    // The readout is a diagnostic; a page without globalThis just has none.
  }
}
// How much of `src` (an image or canvas) is not transparent, as a percentage,
// from a 256 x 256 reduction of it: a sheet whose sprites came through reads
// well above 0%, one drawn blank reads 0%. Only with the atlasInfo=1 readout
// on, since it reads pixels back.
function atlasInfoOpaque(src) {
  if (readParam("atlasInfo") !== "1" || !src) return undefined;
  try {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, 256, 256);
    const d = ctx.getImageData(0, 0, 256, 256).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
    return (n / 655.36).toFixed(1) + "%";
  } catch (_e) {
    return "unreadable";
  }
}
function stackedAtlasCanvas(scene, localSource, image, frameMap) {
  const localH = localSource.height;
  const width = Math.max(localSource.width, image.width);
  const height = localH + image.height;
  const limit = atlasSideLimit(scene);
  const info = {
    local: localSource.width + "x" + localH,
    incoming: image.width + "x" + image.height,
    incomingOpaque: atlasInfoOpaque(image),
    stacked: width + "x" + height,
    limit,
  };
  if (width > limit || height > limit) {
    const packed = packStackedFrames(localSource, image, localH, frameMap, limit);
    if (packed) {
      atlasInfoNote("stack", Object.assign(info, {
        result: "packed",
        out: packed.canvas.width + "x" + packed.canvas.height,
        outOpaque: atlasInfoOpaque(packed.canvas),
      }));
      return packed;
    }
    info.result = "repack failed, stacked";
  } else {
    info.result = "stacked";
  }
  const canvas = stableCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(localSource, 0, 0);
  ctx.drawImage(image, 0, localH);
  atlasInfoNote("stack", Object.assign(info, {
    out: canvas.width + "x" + canvas.height,
    outOpaque: atlasInfoOpaque(canvas),
  }));
  return { canvas, frames: frameMap };
}
// Is this page an app built around one game? The export's shell says so
// (__EXPORTED_LEVEL_APP__), and so does the in-game forge's
// (__OFFLINE_LEVEL_NAME__); the hosted game says neither.
function isExportedApp() {
  if (typeof globalThis === "undefined") return false;
  return !!globalThis.__EXPORTED_LEVEL_APP__ || !!globalThis.__OFFLINE_LEVEL_NAME__;
}

// A fingerprint of a rect's pixels (FNV-1a over its RGBA), to tell a copy of a
// frame from a frame drawn anew without keeping the pixels. Null where the
// canvas will not be read.
function pixelPrint(ctx, x, y, w, h) {
  let data;
  try {
    data = ctx.getImageData(x, y, w, h).data;
  } catch (_e) {
    return null;
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    hash ^= data[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return w + "x" + h + ":" + (hash >>> 0).toString(16);
}

// The frame map a loaded atlas texture resolves, in the shape addAtlas takes
// back, for rebuilding it over a new canvas.
function frameMapOf(texture) {
  const map = {};
  const frames = texture ? texture.frames : {};
  for (const name in frames) {
    if (name === "__BASE") continue;
    const f = frames[name];
    if (f && f.cutX !== undefined) {
      map[name] = { frame: { x: f.cutX, y: f.cutY, w: f.cutWidth, h: f.cutHeight } };
    }
  }
  return map;
}

// The lettering a game PLAYed from the editor keeps when the editor's copy
// of it does not say: the games whose cloud record names one.
const EDITOR_UI_LETTERING = { foo: "gold" };

// Read the editor's published atlas record. Resolves null whenever there is
// nothing usable — no IndexedDB, no bridge, no record for this atlas.
// A level's `uiLettering: "gold"` paints the stage-card lettering (ROUND 1-3,
// FINAL ROUND, FIGHT, STAGE CLEAR, K.O. and GAME OVER) in Evil Invaders'
// gold over a blue shadow, in place, in the frames the UI atlas already has:
// no second copy of the art is shipped. The gold is read off Evil Invaders'
// ROUND 1 card as it shows on a phone (easierbycode.com/games/evil-invaders),
// which draws its card under the 20% white wash: #b19e33 at the top of a
// letter to #8a7d33 at its foot, and the shadow #354d7e. 2028.Ai's card
// draws the lettering over that wash, so those are painted as they read.
// Each frame keeps its own shading: a fill pixel's place between the
// frame's lightest and darkest warm rows (by green, which runs orange to
// red down every one of these letters) picks its place on the gold, so the
// dither and the gradient survive; white and black outlines are left be.
const GOLD_LETTERING = {
  top: [0xb1, 0x9e, 0x33],
  foot: [0x8a, 0x7d, 0x33],
  shadow: [0x35, 0x4d, 0x7e],
  frames: [
    "stageNum1.gif", "stageNum2.gif", "stageNum3.gif", "stageNum4.gif",
    "stageFight.gif", "stageclear.gif", "knockoutK.gif", "knockoutO.gif",
    "continueGameOver.gif",
  ],
};
function goldLetteringRect(ctx, x, y, w, h) {
  const img = ctx.getImageData(x, y, w, h);
  const d = img.data;
  const G = GOLD_LETTERING;
  const warm = (r, g, b) => r >= 150 && r > g + 40 && b < r * 0.6;
  const shade = (r, g, b) =>
    (b > r + 30 && b > g + 20 && b < 160) || (r > 30 && r < 110 && r > g + 15 && b < r * 0.4);
  // The frame's warm rows, by mean green: the top eighth and the foot eighth.
  const rows = [];
  for (let row = 0; row < h; row++) {
    let sum = 0, n = 0;
    for (let col = 0; col < w; col++) {
      const i = (row * w + col) * 4;
      if (d[i + 3] && warm(d[i], d[i + 1], d[i + 2])) { sum += d[i + 1]; n++; }
    }
    if (n) rows.push(sum / n);
  }
  if (!rows.length) return false;
  const k = Math.max(1, Math.floor(rows.length / 8));
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const gTop = mean(rows.slice(0, k));
  const gFoot = mean(rows.slice(-k));
  const flat = Math.abs(gTop - gFoot) < 4;
  const mid = [0, 1, 2].map((c) => (G.top[c] + G.foot[c]) / 2);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (warm(r, g, b)) {
      const t = flat ? 1 : (g - gFoot) / (gTop - gFoot);
      for (let c = 0; c < 3; c++) d[i + c] = clamp(G.foot[c] + (G.top[c] - G.foot[c]) * t);
    } else if (shade(r, g, b)) {
      for (let c = 0; c < 3; c++) d[i + c] = G.shadow[c];
    } else if (r > Math.max(g, b) + 8) {
      // An edge pixel where the red met the shadow or a white outline: the
      // red share of it (against the letters' own red, #e83010) becomes gold.
      const part = Math.min(1, (r - Math.min(g, b)) / 216);
      const red = [0xe8, 0x30, 0x10];
      for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] - part * red[c] + part * mid[c]);
    }
  }
  ctx.putImageData(img, x, y);
  return true;
}
function readEditorAtlasBridge(atlasKey, opts) {
  const o = opts || DEFAULTS.editorAtlas;
  if (o.enabled === false || typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let req;
    try {
      // Open without a version so an existing bridge is read at whatever
      // version the editor made it.
      req = indexedDB.open(o.dbName);
    } catch (_e) {
      resolve(null);
      return;
    }
    // Opening a database that does not exist creates it. If that happens here
    // — the editor has never run in this browser — the empty database we just
    // made would be left behind for the editor to trip over, so throw our
    // accidental creation away.
    let created = false;
    req.onupgradeneeded = () => {
      created = true;
    };
    req.onerror = () => resolve(null);
    req.onsuccess = (e) => {
      const db = e.target.result;
      if (created || !db.objectStoreNames.contains(o.store)) {
        try {
          db.close();
          if (created) indexedDB.deleteDatabase(o.dbName);
        } catch (_e) { /* nothing to undo */ }
        resolve(null);
        return;
      }
      try {
        const tx = db.transaction(o.store, "readonly");
        const recordReq = tx.objectStore(o.store).get(o.keyPrefix + atlasKey);
        tx.oncomplete = () => {
          const record = recordReq.result;
          resolve(
            record && record.frames && record.blob
              ? { frames: record.frames, blob: record.blob, diag: record.diag || null }
              : null,
          );
        };
        tx.onerror = () => resolve(null);
      } catch (_e) {
        resolve(null);
      }
    };
  });
}

function getAllCustomAudioEntries(dbName, store) {
  return openCustomAudioDB(dbName, store).then((db) =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readonly");
      const objectStore = tx.objectStore(store);
      const entries = {};
      const cursorReq = objectStore.openCursor();
      cursorReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          entries[cursor.key] = cursor.value;
          cursor.continue();
        } else {
          resolve(entries);
        }
      };
      cursorReq.onerror = (e) => reject(e.target.error);
    })
  );
}

// Resolve a Realtime Database handle from the compat firebase SDK, initializing
// the default app from `config` when none exists yet.
export function getFirebaseDatabase(firebase, config) {
  if (typeof firebase === "undefined" || !firebase || !firebase.database) {
    throw new Error("Firebase not available");
  }
  if (!firebase.apps || firebase.apps.length === 0) {
    if (!config) {
      throw new Error("No Firebase config");
    }
    firebase.initializeApp(config);
  }
  return firebase.database();
}

// ---- Game identity ------------------------------------------------------------

// Which game a level record is, for its leaderboard (and the netplay lobby):
// the id the editor minted onto it the first time it was saved (`gameId`,
// kept through every re-save), or, for a record that has none, a slug of its
// name plus an FNV-1a digest of the exact name, so "Ramsie" and "ramsie"
// stay two boards. The same derivation as 2019-es7's gameIdentity.js, which
// the bundle carries beside its inlined copy of this module (so the bundle
// has these three once, not twice), and as tools/build-level's
// lib/game-id.js, which bakes an exported app's __GAME_ID__. All three must
// agree or one level would score to two boards depending on where it was
// played; tests/game_scores_test.ts runs them side by side.
const ID_MAX = 48;

// RTDB keys cannot contain . $ # [ ] / or control characters, and level names
// are user-supplied, so everything outside a conservative set is collapsed.
export function slugifyGameId(value) {
  const slug = String(value == null ? "" : value).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, ID_MAX);
  return slug;
}

export function nameDigest(name) {
  let h = 2166136261;
  const s = String(name == null ? "" : name);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function gameIdForLevel(level) {
  if (!level || typeof level !== "object") return null;
  if (typeof level.gameId === "string" && level.gameId.trim()) {
    return slugifyGameId(level.gameId) || null;
  }
  const name = typeof level.name === "string" ? level.name : "";
  if (!name.trim()) return null;
  const slug = slugifyGameId(name) || "level";
  return slug + "-" + nameDigest(name);
}

// Anything with a Plugins.ScenePlugin will do — the real namespace on a page,
// a stub in the tests — so the parameter is typed as loosely as it is used,
// not as `typeof Phaser` (which it would be inferred as wherever Phaser's own
// type declarations are in the program).
/** @param {{ Plugins: { ScenePlugin: new (...args: any[]) => object } }} [Phaser] */
export function createLevelLoaderPlugin(Phaser = globalThis.Phaser) {
  if (!Phaser || !Phaser.Plugins || !Phaser.Plugins.ScenePlugin) {
    throw new Error(
      "createLevelLoaderPlugin: Phaser.Plugins.ScenePlugin is unavailable — load Phaser before calling this factory.",
    );
  }

  return class LevelLoaderPlugin extends Phaser.Plugins.ScenePlugin {
    constructor(scene, pluginManager, pluginKey) {
      super(scene, pluginManager, pluginKey);
      // The game this plugin runs in takes its canvas textures back after a
      // GPU reset (see rememberCanvas).
      armCanvasRepaint(pluginManager && pluginManager.game);
    }

    // ---- URL parameter readers --------------------------------------------

    readLevelParam() {
      return sanitizeLevelName(readParam("level"));
    }

    readStageParam() {
      return readParam("stage");
    }

    readBossRushParam() {
      return readParam("bossRush") === "1";
    }

    // Editor "play" requests skip the network entirely: the level editor writes
    // a recipe draft to localStorage and navigates here with `?editorPlay=1`.
    readEditorPlayRequest(opts) {
      const o = opts || {};
      const recipeKey = o.editorRecipeKey || DEFAULTS.editorRecipeKey;
      const stageKey = o.editorStageKey || DEFAULTS.editorStageKey;
      const maxStage = o.maxStage != null ? o.maxStage : DEFAULTS.maxStage;

      if (typeof globalThis === "undefined" || readParam("editorPlay") !== "1") {
        return null;
      }

      let recipeText = null;
      try {
        recipeText = localStorage.getItem(recipeKey);
      } catch (_e) { /* localStorage may be blocked */ }
      if (!recipeText) {
        return null;
      }

      try {
        return {
          recipe: JSON.parse(recipeText),
          stageId: parseStageId(
            readParam("stage") || localStorage.getItem(stageKey) || 0,
            maxStage,
          ),
        };
      } catch (_e) {
        return null;
      }
    }

    // ---- Source resolution ------------------------------------------------

    // Resolve the raw level record. Priority: an offline-baked record on
    // `globalThis.__OFFLINE_LEVEL__` (build tooling inlines it so there is no
    // network dependency), otherwise Firebase Realtime Database.
    fetchLevel(levelName, opts) {
      const o = opts || {};
      const offline = o.offlineLevel !== undefined
        ? o.offlineLevel
        : (typeof globalThis !== "undefined" ? globalThis.__OFFLINE_LEVEL__ : null);
      if (offline) {
        return Promise.resolve(offline);
      }

      const firebase = o.firebase || (typeof globalThis !== "undefined" ? globalThis.firebase : undefined);
      const config = o.firebaseConfig ||
        (typeof globalThis !== "undefined" ? (globalThis.firebaseConfig || globalThis.__FIREBASE_CONFIG__) : null);
      let db;
      try {
        db = getFirebaseDatabase(firebase, config);
      } catch (err) {
        return Promise.reject(err);
      }

      const levelsPath = o.levelsPath || DEFAULTS.levelsPath;
      const aliasesPath = o.aliasesPath || DEFAULTS.aliasesPath;
      const read = (key) => db.ref(levelsPath + "/" + key).once("value").then((snapshot) => snapshot.val());
      return read(levelName).then((data) => {
        if (data && data.enemylist) return data;
        // Not a level's key: perhaps one of a level's alias names, from the
        // levelAliases index (lowercase, as lib/level-subdomain.ts and
        // scripts/level-alias.ts spell them) — ?level=2019 is 2019-PS2. The
        // key it stands for is kept, so the game is named by its key.
        return db.ref(aliasesPath + "/" + String(levelName).toLowerCase()).once("value").then((snapshot) => {
          const key = snapshot.val();
          if (typeof key !== "string" || !key || key === levelName) return null;
          return read(key).then((aliased) => {
            if (!aliased || !aliased.enemylist) return null;
            this.resolvedLevelName = key;
            return aliased;
          });
        }, () => null);
      }).then((data) => {
        if (data && data.enemylist) return data;
        // A level committed with the site can play before it is published.
        // kyle ships as /games/kyle/game.json; every other missing name still
        // fails the same way.
        if (String(levelName).toLowerCase() === "kyle" && typeof fetch === "function") {
          return fetch("/games/kyle/game.json").then((res) => res.ok ? res.json() : null, () => null);
        }
        return null;
      }).then((data) => {
        if (!data || !data.enemylist) {
          throw new Error('Level "' + levelName + '" not found');
        }
        return data;
      });
    }

    // ---- Atlas merge ------------------------------------------------------

    // The UI atlases' custom frames: what the editor's Atlas Manager replaced
    // or added in game_ui / title_ui, which the cloud save, the editor's PLAY
    // and an export carry as `uiAtlases: { <atlasKey>: { imageDataURL, frames } }`.
    // Each set is stacked onto its atlas the way the level's own goes onto
    // game_asset, so a replaced title plate or button draws from the game's
    // art rather than 2028.Ai's. Resolves once every set is in (false when
    // there is none); an atlas the runtime did not load is skipped. A UI
    // frame an older save left in the level atlas goes up too (_liftUiFrames).
    applyUiAtlases(levelData, levelAtlasKey) {
      const raw = levelData && levelData.uiAtlases;
      const sets = raw && typeof raw === "object" ? raw : {};
      const scene = this.scene;
      const jobs = Object.keys(sets).map((atlasKey) => {
        const set = sets[atlasKey];
        if (!set || !set.imageDataURL || !set.frames || !scene.textures.exists(atlasKey)) {
          return Promise.resolve(false);
        }
        return loadImage(set.imageDataURL).then((img) => {
          if (!img) {
            console.warn("UI atlas image failed to load for " + atlasKey + ", using local art");
            return false;
          }
          return this._stackAtlas(img, set.frames, atlasKey);
        });
      });
      jobs.push(this._liftUiFrames(levelData, sets, levelAtlasKey || DEFAULTS.atlasKey));
      // The card lettering's colour goes on last, over whatever card the
      // level brought (applyUiLettering).
      return Promise.all(jobs).then((done) => {
        this.applyUiLettering(levelData);
        return done.some(Boolean);
      });
    }

    // A record saved before uiAtlases existed can carry a UI frame in its
    // level atlas instead — titleG.gif, the wordmark the title slides in, put
    // there by an editor that saved whichever atlas the Atlas Manager had
    // open. mergeAtlas stacks the level atlas onto game_asset and the title
    // draws titleG.gif from game_ui, so the replacement showed in the editor
    // and never on the title. The atlases share no frame name, so a level
    // frame the local level atlas lacks and a loaded UI atlas has can only be
    // that UI frame: it is cut out and stacked onto the UI atlas as well. A
    // frame the record's own uiAtlases set names is left to that set, the
    // newer save. Runs before mergeAtlas, so the level atlas is still local.
    _liftUiFrames(levelData, sets, levelAtlasKey) {
      const frames = levelData && levelData.atlasFrames;
      if (!frames || !levelData.atlasImageDataURL) return Promise.resolve(false);
      const scene = this.scene;
      const level = scene.textures.exists(levelAtlasKey) ? scene.textures.get(levelAtlasKey) : null;
      const lifts = {};
      let found = false;
      for (const fname in frames) {
        const fd = frames[fname];
        if (!fd || !fd.frame) continue;
        const decoded = decodeFirebaseKey(fname);
        const names = [decoded, altFrameName(decoded)].filter(Boolean);
        if (level && names.some((n) => level.has(n))) continue;
        const uiKey = UI_ATLAS_KEYS.find((k) =>
          scene.textures.exists(k) && names.some((n) => scene.textures.get(k).has(n))
        );
        if (!uiKey) continue;
        const claimed = sets[uiKey] && sets[uiKey].frames;
        if (claimed && Object.keys(claimed).some((c) => names.includes(decodeFirebaseKey(c)))) continue;
        (lifts[uiKey] = lifts[uiKey] || {})[fname] = fd;
        found = true;
      }
      if (!found) return Promise.resolve(false);
      return loadImage(levelData.atlasImageDataURL).then((img) => {
        if (!img) {
          console.warn("Level atlas image failed to load, UI frames in it stay unused");
          return false;
        }
        return Object.keys(lifts).map((uiKey) => {
          const cut = cutFrames(img, lifts[uiKey]);
          return this._stackAtlas(cut.canvas, cut.frames, uiKey);
        }).some(Boolean);
      });
    }

    // A level may ship its own atlas (base64 PNG + frame map). Stack it beneath
    // the local atlas in a single canvas so both local frames (player/UI) and
    // level frames (enemies) resolve from one texture. Resolves once merged (or
    // immediately, if the level carries no atlas).
    mergeAtlas(levelData, atlasKey) {
      if (!levelData || !levelData.atlasImageDataURL || !levelData.atlasFrames) {
        return Promise.resolve(false);
      }
      return loadImage(levelData.atlasImageDataURL).then((img) => {
        if (!img) {
          console.warn("Level atlas image failed to load, using local atlas");
          return false;
        }
        return this._stackAtlas(img, this._withoutStockCutins(img, levelData.atlasFrames), atlasKey);
      });
    }

    // Stack `image` beneath the loaded atlas and rebuild the frame map so both
    // sets resolve from one texture. Incoming frames win on a name collision —
    // they are the customization — and .gif/.png spellings of the same name are
    // treated as the same frame, since the editor and Firebase disagree on the
    // suffix.
    //
    // Stacking rather than replacing matters: the incoming atlas may be missing
    // frames the runtime needs (player00.gif and friends), and those keep
    // resolving from the local copy instead of disappearing.
    _stackAtlas(image, frames, atlasKey) {
      const scene = this.scene;
      try {
        const localAtlas = scene.textures.get(atlasKey);
        const localSource = localAtlas && localAtlas.source && localAtlas.source[0]
          ? localAtlas.source[0].image
          : null;
        if (!localSource) {
          return false;
        }

        const localW = localSource.width;
        const localH = localSource.height;

        const mergedFrameMap = frameMapOf(localAtlas);
        // Incoming frames are offset down by the local atlas height.
        for (const fname in frames) {
          const decodedName = decodeFirebaseKey(fname);
          const fd = frames[fname];
          if (fd && fd.frame) {
            const frameData = {
              frame: { x: fd.frame.x, y: fd.frame.y + localH, w: fd.frame.w, h: fd.frame.h },
            };
            mergedFrameMap[decodedName] = frameData;
            // Let a .png replacement also satisfy a .gif lookup (and vice
            // versa) so animations find the swapped-in frames.
            let altName = null;
            if (decodedName.endsWith(".png")) {
              altName = decodedName.slice(0, -4) + ".gif";
            } else if (decodedName.endsWith(".gif")) {
              altName = decodedName.slice(0, -4) + ".png";
            }
            if (altName && mergedFrameMap[altName]) {
              mergedFrameMap[altName] = frameData;
            }
          }
        }

        const merged = stackedAtlasCanvas(scene, localSource, image, mergedFrameMap);
        scene.textures.remove(atlasKey);
        scene.textures.addAtlas(atlasKey, merged.canvas, { frames: merged.frames });
        bakeCanvasTexture(scene.textures, atlasKey);
        return true;
      } catch (atlasErr) {
        console.warn("Failed to merge atlas:", atlasErr);
        return false;
      }
    }

    // The level's `uiLettering` (GOLD_LETTERING): "gold" repaints the card
    // lettering of game_ui in place, after the level's own UI frames are in,
    // so a card a game drew itself goes gold as well. Any other value, or
    // none, leaves the stock orange.
    applyUiLettering(levelData, atlasKey) {
      const key = atlasKey || "game_ui";
      if (!levelData || levelData.uiLettering !== "gold") return false;
      const scene = this.scene;
      try {
        if (!scene.textures.exists(key)) return false;
        const atlas = scene.textures.get(key);
        const local = atlas.source && atlas.source[0] ? atlas.source[0].image : null;
        if (!local) return false;
        const canvas = stableCanvas(local.width, local.height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(local, 0, 0);
        let painted = false;
        for (const name of GOLD_LETTERING.frames) {
          const f = atlas.frames[name] || atlas.frames[altFrameName(name)];
          if (!f || f.cutWidth === void 0) continue;
          if (goldLetteringRect(ctx, f.cutX, f.cutY, f.cutWidth, f.cutHeight)) painted = true;
        }
        if (!painted) return false;
        const frames = frameMapOf(atlas);
        scene.textures.remove(key);
        scene.textures.addAtlas(key, canvas, { frames });
        bakeCanvasTexture(scene.textures, key);
        return true;
      } catch (paintErr) {
        console.warn("Failed to paint the gold lettering:", paintErr);
        return false;
      }
    }

    // A custom game that drew no SP cut-in of its own plays rando's: the
    // frames of the `sheetKey` spritesheet (assets/img/cutinCustom.png),
    // painted over the atlas's cutin0.gif..cutin8.gif in place, so the atlas
    // keeps its size and its frame map. It runs before the game's own atlas
    // lands, so a cut-in the game did draw still wins those names there
    // (_stackAtlas). The default visit is 2028.Ai itself and keeps its own.
    applyCustomCutin(atlasKey, sheetKey) {
      const scene = this.scene;
      try {
        if (!scene.textures.exists(sheetKey) || !scene.textures.exists(atlasKey)) return false;
        const sheet = scene.textures.get(sheetKey);
        const atlas = scene.textures.get(atlasKey);
        const art = sheet.source && sheet.source[0] ? sheet.source[0].image : null;
        const local = atlas.source && atlas.source[0] ? atlas.source[0].image : null;
        if (!art || !local) return false;

        const canvas = stableCanvas(local.width, local.height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(local, 0, 0);
        const stock = {};
        let painted = false;
        for (let i = 0; sheet.frames[i]; i++) {
          const from = sheet.frames[i];
          const name = "cutin" + i + ".gif";
          const to = atlas.frames[name];
          if (!to) continue;
          stock[name] = pixelPrint(ctx, to.cutX, to.cutY, to.cutWidth, to.cutHeight);
          ctx.clearRect(to.cutX, to.cutY, to.cutWidth, to.cutHeight);
          ctx.drawImage(
            art,
            from.cutX, from.cutY, from.cutWidth, from.cutHeight,
            to.cutX, to.cutY, to.cutWidth, to.cutHeight,
          );
          painted = true;
        }
        if (!painted) return false;

        const frames = frameMapOf(atlas);
        scene.textures.remove(atlasKey);
        scene.textures.addAtlas(atlasKey, canvas, { frames });
        bakeCanvasTexture(scene.textures, atlasKey);
        this._stockCutin = stock;
        return true;
      } catch (paintErr) {
        console.warn("Failed to paint the custom cut-in:", paintErr);
        return false;
      }
    }

    // A game's atlas often carries 2028.Ai's own cut-in back, frame for frame
    // — the editor saves the stock frames it was handed (akuma, hell and turbo
    // all do) — and a copy is not a cut-in the game drew: stacked, it would put
    // the stock cut-in back over rando's. So once rando's is painted, a cutin
    // frame whose pixels are the stock frame's is left out of the stack, and
    // only a cut-in that differs wins its name.
    _withoutStockCutins(image, frames) {
      const stock = this._stockCutin;
      if (!stock || !frames) return frames;
      let out = frames;
      for (const fname in frames) {
        const name = decodeFirebaseKey(fname);
        const print = stock[name] || stock[altFrameName(name)];
        const fd = frames[fname];
        if (!print || !fd || !fd.frame) continue;
        const f = fd.frame;
        const canvas = document.createElement("canvas");
        canvas.width = f.w;
        canvas.height = f.h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
        if (pixelPrint(ctx, 0, 0, f.w, f.h) !== print) continue;
        if (out === frames) out = Object.assign({}, frames);
        delete out[fname];
      }
      return out;
    }

    // The level EDITOR's working atlas, which it republishes to IndexedDB on
    // every change (one record per atlas key). An editor "play" hands over a
    // recipe of texture *names* through localStorage but no art, so without
    // this every frame the editor added — an uploaded sprite, a Dezaemon
    // import, the default player's own frames — resolves to the local atlas's
    // frame 0. Resolves false (never rejects) when there is nothing to merge.
    mergeEditorAtlas(opts) {
      const o = opts || {};
      const atlasKey = o.atlasKey || DEFAULTS.atlasKey;
      const bridge = Object.assign({}, DEFAULTS.editorAtlas, o.editorAtlas || {});
      return readEditorAtlasBridge(atlasKey, bridge)
        .then((record) => {
          if (!record) return false;
          // What the editor measured as it built and published the sheet
          // (its editorAtlasDiag), for the readout beside what arrived here.
          if (record.diag && typeof record.diag === "object") atlasInfoNote("editor", record.diag);
          return loadImage(record.blob).then((img) => {
            atlasInfoNote("handoff", img ? {
              atlas: img.naturalWidth + "x" + img.naturalHeight,
              frames: Object.keys(record.frames).length,
              bytes: record.blob.size,
              opaque: atlasInfoOpaque(img),
            } : { atlas: "image did not decode", bytes: record.blob.size });
            return img ? this._stackAtlas(img, this._withoutStockCutins(img, record.frames), atlasKey) : false;
          });
        })
        .catch((err) => {
          console.warn("Editor atlas bridge unavailable, using on-disk art:", err);
          return false;
        });
    }

    // ---- Recipe merge -----------------------------------------------------

    // Merge a level's enemy/boss/player/story data into a (cloned) base recipe.
    // For cross-game levels, a referenced texture may not exist in the loaded
    // atlas; in that case we keep the local texture so the entity still renders.
    mergeRecipe(baseRecipe, levelData, atlasKey) {
      const recipe = deepClone(baseRecipe) || {};
      const localEnemyData = recipe.enemyData ? deepClone(recipe.enemyData) : {};

      const stageKey = levelData.stageKey || "stage0";
      // The flat fields are the level's open stage — the only shape records
      // written before multi-stage saves have.
      recipe[stageKey] = stageRecordFromLevel(levelData) ||
        { enemylist: levelData.enemylist };
      // A newer record carries every other stage of the game under `stages`,
      // so ?stage=3 plays stage 3's own enemies and scenery instead of falling
      // through to the base recipe's stage of that number. A .sav import is
      // 5-14 stages and only one of them used to travel.
      if (levelData.stages && typeof levelData.stages === "object") {
        for (const sKey of Object.keys(levelData.stages)) {
          if (!/^stage\d+$/.test(sKey)) continue;
          const sRec = stageRecordFromLevel(levelData.stages[sKey]);
          if (sRec) recipe[sKey] = sRec;
        }
        // `stages` is the whole game, so a base stage it does not name is not
        // part of it. Left in, a two-stage game ran on into the base game's
        // stages 2-4 here, where the editor's own PLAY — which hands over the
        // record alone — ended it after its second.
        for (const key of Object.keys(recipe)) {
          if (/^stage\d+$/.test(key) && key !== stageKey && !levelData.stages[key]) delete recipe[key];
        }
      }
      // The cell list every stage's tile grid indexes into. Both halves must
      // travel or the runtime draws nothing.
      if (Array.isArray(levelData.backgroundCells)) {
        recipe.backgroundCells = levelData.backgroundCells;
      }
      // A Dezaemon import's soundtrack: dezaemon-runtime.js sequences it
      // straight out of the recipe, and no other path supplies music for such
      // a level — there is no mp3 in customAudioURLs to fall back on — so
      // without this the level plays in silence. Its own per-stage table
      // assigns a (main, boss) pair per stage, which only pays off now that
      // every stage is reachable.
      if (levelData.dezaemonBgm && typeof levelData.dezaemonBgm === "object") {
        recipe.dezaemonBgm = levelData.dezaemonBgm;
      }
      // The import's drawn title screen (atlas frame names), its no-story
      // flag and its community credits ride the recipe: the runtime's title
      // scene, the AdvScene skip and the staff roll read them from there.
      if (levelData.dezaemonTitle && typeof levelData.dezaemonTitle === "object") {
        recipe.dezaemonTitle = levelData.dezaemonTitle;
      }
      // The title's entrance program, the art's slot placement and the
      // staff-roll labels: the title scene and the ending read them.
      if (levelData.dezaemonTitleScreen && typeof levelData.dezaemonTitleScreen === "object") {
        recipe.dezaemonTitleScreen = levelData.dezaemonTitleScreen;
      }
      if (levelData.dezaemonCredits && typeof levelData.dezaemonCredits === "object") {
        recipe.dezaemonCredits = levelData.dezaemonCredits;
      }
      if (typeof levelData.noStory === "boolean") {
        recipe.noStory = levelData.noStory;
      }
      if (typeof levelData.godMode === "boolean") {
        recipe.godMode = levelData.godMode;
      }
      // A game that flies its own item icons rather than the winged letters
      // (the bundle's dropItem), even where they are 2028.Ai's frame for frame.
      if (typeof levelData.ownItems === "boolean") {
        recipe.ownItems = levelData.ownItems;
      }
      // A stage that ends when its field is clear rather than on its wave
      // timer (GameScene's wave block) — the cloud game 95-demo's formation
      // levels end on their last kill, as Space Invaders' do.
      if (typeof levelData.endsOnClear === "boolean") {
        recipe.endsOnClear = levelData.endsOnClear;
      }
      // Stages a game keeps out of its runs until the URL asks for one
      // (hiddenStages: "stageN" -> the parameter, as stageIsHidden in
      // game.bundle.js reads it). rando's SquirrelNuts plays with ?emma=1.
      if (levelData.hiddenStages && typeof levelData.hiddenStages === "object") {
        recipe.hiddenStages = levelData.hiddenStages;
      }
      // A game's own secret bosses for its title's Easter egg (eggArm in
      // game.bundle.js): id -> boss record, its frames in the level's atlas.
      // rando's are Burnout and Ugly Sister.
      if (levelData.secretBosses && typeof levelData.secretBosses === "object") {
        recipe.secretBosses = levelData.secretBosses;
      }

      const atlasFrames = (() => {
        try {
          const atlas = this.scene.textures.get(atlasKey);
          return atlas && atlas.frames ? atlas.frames : null;
        } catch (_e) {
          return null;
        }
      })();

      if (levelData.enemyData) {
        const merged = deepClone(levelData.enemyData);
        if (atlasFrames) {
          for (const ek in merged) {
            const fbTextures = merged[ek] && merged[ek].texture ? merged[ek].texture : [];
            if (fbTextures.length > 0 && !atlasFrames[fbTextures[0]]) {
              const localEnemy = localEnemyData[ek];
              if (localEnemy && localEnemy.texture && localEnemy.texture.length > 0) {
                merged[ek].texture = localEnemy.texture;
              }
              const projKey = merged[ek].projectileData
                ? "projectileData"
                : (merged[ek].bulletData ? "bulletData" : null);
              const localProjKey = localEnemy
                ? (localEnemy.projectileData ? "projectileData" : (localEnemy.bulletData ? "bulletData" : null))
                : null;
              if (projKey && localProjKey && merged[ek][projKey] && merged[ek][projKey].texture) {
                const fbProjTex = merged[ek][projKey].texture;
                if (
                  fbProjTex.length > 0 && !atlasFrames[fbProjTex[0]] &&
                  localEnemy[localProjKey] && localEnemy[localProjKey].texture
                ) {
                  merged[ek][projKey].texture = localEnemy[localProjKey].texture;
                }
              }
            }
          }
        }
        recipe.enemyData = merged;
      }

      if (levelData.bossData) {
        const mergedBoss = deepClone(levelData.bossData);
        const localBossData = recipe.bossData ? deepClone(recipe.bossData) : {};
        if (atlasFrames) {
          for (const bk in mergedBoss) {
            const fb = mergedBoss[bk];
            const lb = localBossData[bk];
            if (fb && fb.anim) {
              for (const ak in fb.anim) {
                if (ak.startsWith("_")) continue;
                const fbAnim = fb.anim[ak];
                if (Array.isArray(fbAnim) && fbAnim.length > 0 && !atlasFrames[fbAnim[0]]) {
                  if (lb && lb.anim && lb.anim[ak]) {
                    fb.anim[ak] = lb.anim[ak];
                  }
                }
              }
            }
            // Every slot the runtime reads a projectile record out of, not
            // just `bulletData` (see BOSS_PROJECTILE_KEYS): a boss whose art
            // did not travel with it otherwise fires the atlas's first frame.
            for (const pk of BOSS_PROJECTILE_KEYS) {
              const fbProj = fb && fb[pk];
              if (!fbProj || !Array.isArray(fbProj.texture) || !fbProj.texture.length) continue;
              if (atlasFrames[fbProj.texture[0]]) continue;
              const lbProj = lb && lb[pk];
              if (lbProj && lbProj.texture && lbProj.texture.length) {
                fbProj.texture = lbProj.texture;
              }
            }
          }
        }
        recipe.bossData = mergedBoss;
      }

      if (levelData.storyData) {
        recipe.storyData = levelData.storyData;
      }
      // The import's own metadata (meta.source, meta.dezaemonSettings: the
      // game mode, the ship configs, the per-stage flags) — the editor path
      // hands the whole recipe over, and a fetched or offline record has to
      // keep it too, or the runtime plays a horizontal cart vertically and
      // draws no stage's drop-shadow pass.
      if (levelData.meta && typeof levelData.meta === "object") {
        recipe.meta = deepClone(levelData.meta);
      }

      // Player scene scripts (title/adv hooks or replacements) ride along the
      // recipe; the scene-script runtime reads recipe.sceneScripts.
      if (levelData.sceneScripts && typeof levelData.sceneScripts === "object") {
        recipe.sceneScripts = levelData.sceneScripts;
      }

      if (levelData.playerData && typeof levelData.playerData === "object") {
        const localPlayer = recipe.playerData ? deepClone(recipe.playerData) : {};
        const mergedPlayer = Object.assign(localPlayer, deepClone(levelData.playerData));
        if (atlasFrames) {
          const shootKeys = ["shootNormal", "shootBig", "shoot3way"];
          for (let sk = 0; sk < shootKeys.length; sk++) {
            const shootEntry = mergedPlayer[shootKeys[sk]];
            const localShoot = recipe.playerData && recipe.playerData[shootKeys[sk]];
            if (
              shootEntry && shootEntry.texture && shootEntry.texture.length > 0 &&
              !atlasFrames[shootEntry.texture[0]]
            ) {
              if (localShoot && localShoot.texture && localShoot.texture.length > 0) {
                shootEntry.texture = localShoot.texture;
              }
            }
          }
        }
        recipe.playerData = mergedPlayer;
      }
      // The save's second ship, art only — everything else about player 2
      // comes from playerData. This is an explicit key whitelist, so an
      // unnamed record is silently dropped on the way in.
      if (levelData.playerData2 && typeof levelData.playerData2 === "object") {
        recipe.playerData2 = deepClone(levelData.playerData2);
      }

      return recipe;
    }

    // ---- Title imagery ----------------------------------------------------

    // Add/replace branding textures (title background, logo, etc.) from any
    // base64 images the level carries.
    applyTitleImages(levelData, keyMap) {
      const scene = this.scene;
      const map = keyMap || DEFAULTS.titleImageKeys;
      for (const dataKey in map) {
        const dataURL = levelData[dataKey];
        if (!dataURL) continue;
        const spec = map[dataKey];
        const textureKey = spec.key;
        const replace = !!spec.replace;
        const img = new Image();
        img.onload = () => {
          try {
            if (replace) {
              scene.textures.remove(textureKey);
            }
            scene.textures.addImage(textureKey, img);
          } catch (e) {
            console.warn('Failed to load custom "' + textureKey + '":', e);
          }
        };
        img.src = dataURL;
      }
    }

    // ---- Story pictures ---------------------------------------------------

    // A game's own story pictures (storyData.customImages: "stage<N>_part<M>"
    // -> data URL), decoded into the textures AdvScene looks for
    // ("advCustom_<key>") before the first scene starts. AdvScene used to
    // decode each one as its part came up, over 2028.Ai's stock portrait for
    // that part, which stayed on screen until the decode finished: a flash of
    // the stock story, long enough to see on a phone. Resolves once every
    // picture is in (false when there is none); one that fails to decode is
    // left to AdvScene.
    applyStoryImages(levelData) {
      const story = levelData && levelData.storyData;
      const images = story && story.customImages;
      if (!images || typeof images !== "object") return Promise.resolve(false);
      const scene = this.scene;
      const jobs = Object.keys(images).map((key) => {
        const dataURL = images[key];
        const texKey = "advCustom_" + key;
        if (typeof dataURL !== "string" || !dataURL || scene.textures.exists(texKey)) {
          return Promise.resolve(false);
        }
        return loadImage(dataURL).then((img) => {
          if (!img || scene.textures.exists(texKey)) return false;
          scene.textures.addImage(texKey, img);
          return true;
        });
      });
      return Promise.all(jobs).then((done) => done.some(Boolean));
    }

    // ---- The cabinet ------------------------------------------------------

    // The page around the game, as the level brought it (`cabinet`, see
    // normalizeCabinet): the backdrop goes over the body, the frame into the
    // canvas's container behind the canvas (installCabinetFrame), and the
    // HOW TO PLAY card becomes the overlay window.howtoModalOpen shows
    // (installCabinetHowto) — the 2019 page's own layout, which the title's
    // button reached the same way. Page work, not scene work, so it is done
    // in the document, on both roads in and before the first scene starts:
    // TitleScene shows the HOW TO PLAY button only when the card is there.
    // The loading screen's art is read ahead of all this (loadingArt), since
    // the spinner is over by the time a level resolves. Resolves once the
    // backdrop and the frame have decoded — their layout needs the pictures'
    // sizes — and with false when the level brought nothing.
    applyCabinet(levelData) {
      const cabinet = normalizeCabinet(levelData && levelData.cabinet);
      if (!cabinet || typeof document === "undefined") return Promise.resolve(false);
      // A cabinet is drawn around the 256x480 screen; the Saturn field
      // (?field=saturn) is a different shape, so it plays without one.
      if (typeof window !== "undefined" && window.__GAME_FIELD__ && window.__GAME_FIELD__.saturn) {
        return Promise.resolve(false);
      }
      const host = document.getElementById("phaser-canvas") || document.body;
      if (cabinet.howto) installCabinetHowto(cabinet.howto);
      const backdrop = cabinet.backdrop
        ? loadImage(cabinet.backdrop).then((img) => installCabinetBackdrop(host, img, cabinet.backdrop))
        : null;
      const frame = cabinet.frame
        ? loadImage(cabinet.frame.image).then((img) => {
          if (img) installCabinetFrame(host, img, cabinet.frame);
        })
        : null;
      return Promise.all([backdrop, frame]).then(() => true);
    }

    // The loading screen a level brought (cabinet.loading: the spinner's
    // frames and the picture under them), read ahead of the level itself:
    // BootScene shows that spinner while it preloads, and loadLevel runs in
    // its create(), once the preload — and the spinner — is over. The
    // editor's PLAY recipe and a baked record are at hand; a ?level= visit
    // reads the one node off the database, through the alias index when the
    // name is one of a level's other names. Null when the level brought none
    // and on any failure, and never awaited by a boot: the stock spinner is
    // not worth a stall.
    loadingArt(options) {
      const o = Object.assign({}, DEFAULTS, options || {});
      const pick = (record) => normalizeLoadingArt(record && record.cabinet && record.cabinet.loading);
      let early;
      try {
        const editorPlay = this.readEditorPlayRequest(o);
        if (editorPlay && editorPlay.recipe) return Promise.resolve(pick(editorPlay.recipe));
        const offline = o.offlineLevel !== undefined
          ? o.offlineLevel
          : (typeof globalThis !== "undefined" ? globalThis.__OFFLINE_LEVEL__ : null);
        if (offline) return Promise.resolve(pick(offline));
        const levelName = this.readLevelParam() || o.defaultLevel;
        const firebase = o.firebase || (typeof globalThis !== "undefined" ? globalThis.firebase : undefined);
        const config = o.firebaseConfig ||
          (typeof globalThis !== "undefined" ? (globalThis.firebaseConfig || globalThis.__FIREBASE_CONFIG__) : null);
        const db = getFirebaseDatabase(firebase, config);
        const read = (key) =>
          db.ref(o.levelsPath + "/" + key + "/cabinet/loading").once("value").then((snapshot) => snapshot.val());
        early = read(levelName).then((art) => {
          if (art) return art;
          return db.ref(o.aliasesPath + "/" + String(levelName).toLowerCase()).once("value").then((snapshot) => {
            const key = snapshot.val();
            return typeof key === "string" && key && key !== levelName ? read(key) : null;
          });
        });
      } catch (_e) {
        return Promise.resolve(null);
      }
      return early.then((art) => normalizeLoadingArt(art)).catch(() => null);
    }

    // ---- Stage backgrounds ------------------------------------------------

    // A web game's own scrolling backdrops: `stageBackgrounds` is
    // { stage0: { loop, end }, … } of PNG data URLs, as the editor's
    // IMPORT › WEB reads them off a game folder's img/stage/ and the cloud
    // save carries them. The runtime draws `stage_loop<N>` for a plain level
    // and `stage_loop_c<N>` — space_stars.png, under the space_corridor.png
    // overlay — for one with custom enemies, which every cloud level has, so
    // an imported game played over the starfield whatever its folder held.
    // Both keys are replaced and the overlay texture is taken away, so the
    // corridor cannot paint over the art. Resolves once every texture is in:
    // a ?level= visit goes straight into the stage, and the scene reads them
    // in create().
    applyStageBackgrounds(levelData) {
      const scene = this.scene;
      const bgs = levelData && levelData.stageBackgrounds;
      if (!bgs || typeof bgs !== "object") return Promise.resolve(false);
      const jobs = [];
      for (const key in bgs) {
        const m = /^stage(\d+)$/.exec(key);
        const rec = bgs[key];
        if (!m || !rec || typeof rec !== "object") continue;
        const n = Number(m[1]);
        if (n >= STAGE_BACKGROUND_SETS) continue;
        for (const part of ["loop", "end"]) {
          const dataURL = rec[part];
          if (typeof dataURL !== "string" || !dataURL) continue;
          jobs.push(loadImage(dataURL).then((img) => {
            if (!img) return false;
            for (const textureKey of ["stage_" + part + n, "stage_" + part + "_c" + n]) {
              try {
                if (scene.textures.exists(textureKey)) scene.textures.remove(textureKey);
                scene.textures.addImage(textureKey, img);
              } catch (e) {
                console.warn('Failed to load stage background "' + textureKey + '":', e);
              }
            }
            return true;
          }));
        }
      }
      if (!jobs.length) return Promise.resolve(false);
      return Promise.all(jobs).then((done) => {
        const any = done.some(Boolean);
        if (any) {
          try {
            if (scene.textures.exists("stage_over_c")) scene.textures.remove("stage_over_c");
          } catch (_e) { /* the overlay stays; the art is still under it */ }
        }
        return any;
      });
    }

    // ---- A secret level ---------------------------------------------------

    // The record of a level, by its key or one of its aliases, read off the
    // database and nowhere else: the offline record answers fetchLevel for
    // whatever name is asked, and a secret level is another level than the
    // page's own. Resolves { key, data }, or null when there is no such level
    // or no database to ask.
    readLevelRecord(levelName, opts) {
      const o = opts || {};
      let db;
      try {
        const sdk = o.firebase || (typeof globalThis !== "undefined" ? globalThis.firebase : null);
        const config = o.firebaseConfig ||
          (typeof globalThis !== "undefined" ? (globalThis.firebaseConfig || globalThis.__FIREBASE_CONFIG__) : null);
        db = getFirebaseDatabase(sdk, config);
      } catch (_e) {
        return Promise.resolve(null);
      }
      const levelsPath = o.levelsPath || DEFAULTS.levelsPath;
      const aliasesPath = o.aliasesPath || DEFAULTS.aliasesPath;
      const read = (key) => db.ref(levelsPath + "/" + key).once("value").then((snapshot) => snapshot.val());
      const isLevel = (data) => !!(data && data.enemylist);
      return read(levelName).then((data) => {
        if (isLevel(data)) return { key: levelName, data: data };
        return db.ref(aliasesPath + "/" + String(levelName).toLowerCase()).once("value").then((snapshot) => {
          const key = snapshot.val();
          if (typeof key !== "string" || !key || key === levelName) return null;
          return read(key).then((aliased) => (isLevel(aliased) ? { key: key, data: aliased } : null));
        });
      }).catch(() => null);
    }

    // The level a game names as its secret level (secretLevelName), fetched
    // and put past the game's own last stage: its art under the game's in the
    // one atlas, its stages and bosses in the recipe (installSecretLevel), its
    // backdrops and logo as textures of their own, and its sounds decoded
    // behind the game. Resolves true once the recipe carries it. A level that
    // does not load in time, or at all, resolves false and the game ends
    // where it always did. Never rejects.
    applySecretLevel(recipe, levelData, baseRecipe, opts) {
      const o = opts || {};
      const name = secretLevelName(levelData);
      if (recipe) delete recipe.secretLevel;
      if (!name || !recipe) return Promise.resolve(false);
      if (typeof navigator !== "undefined" && navigator.onLine === false) return Promise.resolve(false);
      const atlasKey = o.atlasKey || DEFAULTS.atlasKey;
      const wait = o.secretLevelTimeoutMs != null ? o.secretLevelTimeoutMs : DEFAULTS.secretLevelTimeoutMs;
      const late = new Promise((resolve) => setTimeout(() => resolve(null), wait));
      return Promise.race([this.readLevelRecord(name, o), late]).then((found) => {
        if (!found) {
          console.warn('Secret level "' + name + '" did not load; the game ends without it');
          return false;
        }
        const secret = found.data;
        return this.mergeSecretAtlas(secret, atlasKey).then(() => {
          const span = installSecretLevel(recipe, this.mergeRecipe(baseRecipe, secret, atlasKey), {
            level: found.key,
            title: titleNameOf(secret, found.key),
            maxStage: o.maxStage
          });
          if (!span) return false;
          this.loadSecretAudio(secret, span, o.audio, o.lowMode);
          return Promise.all([
            this.applySecretBackgrounds(secret, span),
            this.applySecretLogo(secret)
          ]).then(() => true);
        });
      }).catch((err) => {
        console.warn("Secret level failed to load:", err);
        delete recipe.secretLevel;
        return false;
      });
    }

    // The secret level's art, stacked under the atlas the game's own is
    // already in. A frame the atlas has keeps the game's pixels: a level saved
    // by the editor carries the stock frames back, and the game may have
    // redrawn the ones it was handed.
    mergeSecretAtlas(secret, atlasKey) {
      if (!secret || !secret.atlasImageDataURL || !secret.atlasFrames) return Promise.resolve(false);
      return loadImage(secret.atlasImageDataURL).then((img) => {
        if (!img) {
          console.warn("Secret level atlas image failed to load");
          return false;
        }
        const scene = this.scene;
        const have = scene.textures.exists(atlasKey) ? scene.textures.get(atlasKey) : null;
        const frames = {};
        let any = false;
        for (const fname in secret.atlasFrames) {
          const name = decodeFirebaseKey(fname);
          const alt = altFrameName(name);
          if (have && (have.has(name) || (alt && have.has(alt)))) continue;
          frames[fname] = secret.atlasFrames[fname];
          any = true;
        }
        return any ? this._stackAtlas(img, frames, atlasKey) : false;
      });
    }

    // The secret level's own backdrops, as "secret_loop<N>" and
    // "secret_end<N>", N the stage's number in the game it joined. They are
    // textures of their own: stage_loop<N % 5> is the game's, which goes on
    // drawing it on the stages it has.
    applySecretBackgrounds(secret, span) {
      const scene = this.scene;
      const bgs = secret && secret.stageBackgrounds;
      if (!bgs || typeof bgs !== "object") return Promise.resolve(false);
      const jobs = [];
      for (let k = 0; k < span.count; k++) {
        const rec = bgs["stage" + span.stages[k]];
        if (!rec || typeof rec !== "object") continue;
        for (const part of ["loop", "end"]) {
          const dataURL = rec[part];
          if (typeof dataURL !== "string" || !dataURL) continue;
          const textureKey = "secret_" + part + (span.first + k);
          jobs.push(loadImage(dataURL).then((img) => {
            if (!img) return false;
            try {
              if (scene.textures.exists(textureKey)) scene.textures.remove(textureKey);
              scene.textures.addImage(textureKey, img);
            } catch (e) {
              console.warn('Failed to load secret level background "' + textureKey + '":', e);
              return false;
            }
            return true;
          }));
        }
      }
      return Promise.all(jobs).then((done) => done.some(Boolean));
    }

    // The secret level's logo, as "secret_logo": the card the stage opens on
    // names the level with it (the bundle's showTitle).
    applySecretLogo(secret) {
      const scene = this.scene;
      const dataURL = secret && secret.logoDataURL;
      if (typeof dataURL !== "string" || !dataURL) return Promise.resolve(false);
      return loadImage(dataURL).then((img) => {
        if (!img) return false;
        try {
          if (scene.textures.exists("secret_logo")) scene.textures.remove("secret_logo");
          scene.textures.addImage("secret_logo", img);
        } catch (e) {
          console.warn("Failed to load the secret level's logo:", e);
          return false;
        }
        return true;
      });
    }

    // The secret level's own sounds, decoded behind the game instead of with
    // its own: the run needs them minutes from now, if at all, and a song is
    // megabytes. Each lands in the audio cache as "secret:<key>", and
    // span.audioKeys lists the keys that are in or still coming, which is
    // what the stage picks its music from. One that fails leaves the list,
    // and the stage plays the game's own track for it.
    loadSecretAudio(secret, span, opts, lowMode) {
      const o = opts || {};
      const urls = secret && secret.customAudioURLs;
      if (lowMode || o.enabled === false || !urls || typeof urls !== "object") return;
      const game = this.game || (this.scene && this.scene.sys && this.scene.sys.game);
      const ctx = game && game.sound && game.sound.context;
      if (!ctx || typeof ctx.decodeAudioData !== "function" || typeof fetch !== "function") return;
      const byUrl = {};
      for (const key in urls) {
        const url = urls[key];
        if (typeof url !== "string" || !url) continue;
        (byUrl[url] = byUrl[url] || []).push(key);
        span.audioKeys.push(key);
      }
      for (const url in byUrl) {
        fetch(url).then((res) => {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.arrayBuffer();
        }).then((bytes) => ctx.decodeAudioData(bytes)).then((buffer) => {
          for (const key of byUrl[url]) game.cache.audio.add(SECRET_AUDIO_PREFIX + key, buffer);
        }).catch((err) => {
          console.warn("Secret level audio failed to load (" + url + "):", err);
          span.audioKeys = span.audioKeys.filter((k) => byUrl[url].indexOf(k) < 0);
        });
      }
    }

    // ---- Custom audio -----------------------------------------------------

    // Gather custom audio blobs from IndexedDB (browser/editor flow) and, when
    // present, the Electron filesystem bridge (disk wins over IndexedDB).
    collectCustomAudioEntries(opts) {
      const o = opts || {};
      const dbName = o.dbName || DEFAULTS.audio.dbName;
      const store = o.store || DEFAULTS.audio.store;
      const entries = {};

      const idbPromise = getAllCustomAudioEntries(dbName, store).then((idbEntries) => {
        for (const k in idbEntries) {
          entries[k] = idbEntries[k];
        }
      }).catch(() => {});

      let electronPromise;
      if (
        typeof globalThis !== "undefined" && globalThis.electronAudio &&
        typeof globalThis.electronAudio.loadCustomAudio === "function"
      ) {
        electronPromise = globalThis.electronAudio.loadCustomAudio().then((diskEntries) => {
          for (const k in diskEntries) {
            entries[k] = diskEntries[k];
          }
        }).catch((err) => {
          console.warn("Electron custom audio load failed:", err);
        });
      } else {
        electronPromise = Promise.resolve();
      }

      return Promise.all([idbPromise, electronPromise]).then(() => entries);
    }

    // Queue the level's remote BGM URL overrides onto the scene loader,
    // preferring the locally downloaded copies custom-bgm/manifest.json lists.
    // A key it does not list streams from its source URL instead (the packaged
    // app leaves custom-bgm/ out of its binary); should that fail, the stock
    // sound in opts.stockPaths goes back under the key rather than silence.
    // Returns the discovered source URLs.
    _queueAudioOverrides(levelData, opts, recipe) {
      const scene = this.scene;
      const sourceURLs = {};
      if (!levelData.customAudioURLs || typeof levelData.customAudioURLs !== "object") {
        return sourceURLs;
      }
      const allKeys = Object.keys(levelData.customAudioURLs);

      const manifestKey = opts.manifestKey || DEFAULTS.audio.manifestKey;
      const customBgmDir = opts.customBgmDir || DEFAULTS.audio.customBgmDir;
      const baseUrlEl = typeof document !== "undefined"
        ? document.getElementById(opts.baseUrlElementId || DEFAULTS.audio.baseUrlElementId)
        : null;
      const baseUrl = baseUrlEl ? baseUrlEl.textContent.trim() : "./";
      const manifest = scene.cache.json.exists(manifestKey)
        ? (scene.cache.json.get(manifestKey) || {})
        : {};
      // The files the downloaded folder holds, whatever key each is listed
      // under.
      const downloaded = new Set(Object.keys(manifest).map((k) => manifest[k]));

      const stockPaths = opts.stockPaths || {};
      const streamed = {};
      const leadFor = {};
      const sharers = {};

      for (const uKey in levelData.customAudioURLs) {
        const uUrl = levelData.customAudioURLs[uKey];
        if (uUrl && typeof uUrl === "string") {
          sourceURLs[uKey] = uUrl;
          // A track the game says it will not play (opts.wants: a cut of
          // 2028.Ai's music for a longer stage than the level has) is
          // named, for whoever lists the level's music, and not downloaded.
          if (typeof opts.wants === "function" && !opts.wants(uKey, recipe, allKeys)) continue;
          if (scene.cache.audio.exists(uKey)) {
            scene.cache.audio.remove(uKey);
          }
          // The downloaded copy of THIS track, if the folder holds one. The
          // manifest lists a file per key, and on the site that folder is
          // 2028.Ai's: another game's own music under the same key (RonaGun's
          // boss_bison_bgm) is a different file, and so is a key the record
          // has since pointed elsewhere. So the key does not vouch for a
          // file; the file's name does, being its track's URL hashed
          // (customBgmFileName), under whichever key the folder lists it.
          const ownFile = customBgmFileName(uUrl);
          const local = downloaded.has(ownFile) ? ownFile : null;
          if (!local && stockPaths[uKey]) streamed[uKey] = stockPaths[uKey];
          // Keys often share a track (2028.Ai's four bosses share one 41 MB file):
          // load it once, under the first key, and file it under the rest on landing.
          if (leadFor[uUrl]) {
            sharers[leadFor[uUrl]].push(uKey);
            continue;
          }
          leadFor[uUrl] = uKey;
          sharers[uKey] = [];
          // Phaser takes the first URL it can decode and never falls back on a
          // 404, so a local path goes in only when the manifest vouches for it.
          if (local) {
            scene.load.audio(uKey, [baseUrl + customBgmDir + local, uUrl]);
          } else {
            scene.load.audio(uKey, uUrl);
          }
        }
      }

      const fileUnder = {};
      for (const lead in sharers) {
        if (sharers[lead].length === 0) continue;
        fileUnder[lead] = () => {
          for (const k of sharers[lead]) scene.cache.audio.add(k, scene.cache.audio.get(lead));
        };
        scene.load.once("filecomplete-audio-" + lead, fileUnder[lead]);
      }
      // A stream that fails puts each key's own stock sound back, the lead's
      // sharers included, rather than leaving them silent.
      const restoreStock = (file) => {
        if (file.type !== "audio" || !sharers[file.key]) return;
        if (fileUnder[file.key]) scene.load.off("filecomplete-audio-" + file.key, fileUnder[file.key]);
        for (const k of [file.key, ...sharers[file.key]]) {
          if (streamed[k]) scene.load.audio(k, streamed[k]);
        }
        delete sharers[file.key];
      };
      scene.load.on("loaderror", restoreStock);
      scene.load.once("complete", () => scene.load.off("loaderror", restoreStock));
      return sourceURLs;
    }

    // Queue every audio source (URL overrides + collected blobs), run the
    // loader once, and resolve with the level's BGM source URL map. Resolves
    // immediately when low mode is on or nothing needs loading.
    _loadAudio(levelData, opts, lowMode, recipe) {
      const scene = this.scene;
      if (lowMode || !opts.enabled) {
        return Promise.resolve(this._queueOnlySourceURLs(levelData));
      }

      const sourceURLs = this._queueAudioOverrides(levelData, opts, recipe);
      // Each entry in sourceURLs queued exactly one loader job above.
      let queuedCount = Object.keys(sourceURLs).length;

      return this.collectCustomAudioEntries(opts).then((entries) => {
        const blobURLs = [];
        for (const key in entries) {
          const data = entries[key];
          const blob = data instanceof Blob ? data : new Blob([data], { type: "audio/mpeg" });
          const url = URL.createObjectURL(blob);
          blobURLs.push(url);
          if (scene.cache.audio.exists(key)) {
            scene.cache.audio.remove(key);
          }
          scene.load.audio(key, url);
          queuedCount++;
        }

        if (queuedCount === 0) {
          return sourceURLs;
        }

        return new Promise((resolve) => {
          scene.load.once("complete", () => {
            for (let j = 0; j < blobURLs.length; j++) {
              URL.revokeObjectURL(blobURLs[j]);
            }
            resolve(sourceURLs);
          });
          scene.load.start();
        });
      }).catch((err) => {
        console.warn("Custom audio load failed:", err);
        return sourceURLs;
      });
    }

    // Discover BGM source URLs without queuing loads (low-mode path).
    _queueOnlySourceURLs(levelData) {
      const sourceURLs = {};
      if (levelData && levelData.customAudioURLs && typeof levelData.customAudioURLs === "object") {
        for (const uKey in levelData.customAudioURLs) {
          const uUrl = levelData.customAudioURLs[uKey];
          if (uUrl && typeof uUrl === "string") {
            sourceURLs[uKey] = uUrl;
          }
        }
      }
      return sourceURLs;
    }

    // ---- Orchestration ----------------------------------------------------

    // Resolve, merge and apply a level, returning a description the caller uses
    // to drive scene flow:
    //   { recipe, stageId, hasCustomEnemies, showTitle, bossRush, source,
    //     levelName, gameId, bgmSourceURLs }
    // `source` is one of "editor" | "firebase" | "offline" | "fallback".
    // `gameId` is which game the level is, for its leaderboard (gameIdForLevel),
    // decided by what actually loaded: the record fetched (the aliased one for
    // ?level=2019), the baked offline record, or the id the editor saved the
    // game under, for its PLAY. Null when there is none: the fallback, and a
    // PLAY of a game never saved.
    loadLevel(options) {
      // The stock cut-in's fingerprints, once rando's is painted over it.
      this._stockCutin = null;
      // The key an alias on the URL stood for (fetchLevel), once looked up.
      this.resolvedLevelName = null;
      const o = Object.assign({}, DEFAULTS, options || {});
      o.titleImageKeys = (options && options.titleImageKeys) || DEFAULTS.titleImageKeys;
      o.audio = Object.assign({}, DEFAULTS.audio, (options && options.audio) || {});

      const scene = this.scene;
      const baseRecipe = o.baseRecipe !== undefined
        ? o.baseRecipe
        : scene.cache.json.get(o.baseRecipeKey);
      const bossRush = this.readBossRushParam();

      const prime = (recipe, info) => {
        if (typeof o.onPrimeState === "function") {
          o.onPrimeState(recipe, info);
        }
      };

      // 1) Editor draft (localStorage) — skips the network entirely. Its art
      //    comes from the editor's IndexedDB atlas bridge, not from the record.
      const editorPlay = this.readEditorPlayRequest(o);
      if (editorPlay && editorPlay.recipe) {
        const recipe = deepClone(editorPlay.recipe);
        let hasCustomEnemies = false;
        try {
          hasCustomEnemies = !!(recipe.enemyData && baseRecipe && baseRecipe.enemyData) &&
            JSON.stringify(recipe.enemyData) !== JSON.stringify(baseRecipe.enemyData);
        } catch (_e) { /* ignore */ }
        const stageId = parseStageId(editorPlay.stageId, o.maxStage);
        const info = { stageId, bossRush, source: "editor", hasCustomEnemies };
        // A game saved under a name is a custom game; an unsaved one has no
        // name yet and wears the stock plates and the stock cut-in. A game that
        // keeps the cut-in it has says so (`ownCutin`, below).
        const editorName = recipe.meta && recipe.meta.editorLevelName;
        // A game's card lettering from an editor whose copy predates it (an
        // older play recipe, a browser autosave): foo's is Evil Invaders' gold,
        // as its cloud record and baked copy say (EDITOR_UI_LETTERING).
        if (!recipe.uiLettering) {
          const letteringKey = String(recipe.meta && (recipe.meta.editorGameKey || editorName) || "").trim().toLowerCase();
          if (EDITOR_UI_LETTERING[letteringKey]) recipe.uiLettering = EDITOR_UI_LETTERING[letteringKey];
        }
        if (editorName && !recipe.ownCutin) this.applyCustomCutin(o.atlasKey, o.customCutinKey);
        // The page around the game first (applyCabinet): it is the level's
        // too, and needs no texture.
        return this.applyCabinet(recipe).then(() => this.applyUiAtlases(recipe).then(() => this.mergeEditorAtlas(o)).then(() => this.applyStageBackgrounds(recipe)).then(() => {
          // The game's title art, for the title the ending returns to: PLAY
          // itself opens in the stage. Without this that title was the base
          // game's, over the game's own story.
          this.applyTitleImages(recipe, o.titleImageKeys);
          // The title art the saved game brought, and its name, for that
          // title (customTitleArt).
          if (editorName) {
            recipe.customTitle = Object.assign({ name: String(editorName) }, customTitleArt(recipe));
          }
          // Applied as textures above; the recipe the scene keeps need not
          // carry half a megabyte of PNG as well.
          delete recipe.stageBackgrounds;
          delete recipe.cabinet;
          delete recipe.uiAtlases;
          for (const dataKey in o.titleImageKeys) delete recipe[dataKey];
          // The game's secret level, if it names one: under the editor's
          // atlas, which is in by now, and awaited with the story pictures.
          const secretLevel = this.applySecretLevel(recipe, recipe, baseRecipe, o);
          prime(recipe, info);
          return this.applyStoryImages(recipe).then(() => ({
            recipe,
            stageId,
            hasCustomEnemies,
            showTitle: false,
            bossRush,
            source: "editor",
            levelName: null,
            // The PLAY recipe's own gameId, the one the editor saved the game
            // under. Never the page's baked level's: a PLAY boots over 2028.Ai's
            // foo.json, and scoring by that put every edited game on 2028.Ai's
            // board.
            gameId: gameIdForLevel({ gameId: recipe.gameId }),
            bgmSourceURLs: {},
          })).then((result) => secretLevel.then(() => result));
        }));
      }

      // 2) Network/offline level. An explicit ?level= jumps straight into the
      //    game; the default level shows the title first.
      const explicitLevel = this.readLevelParam();
      const levelName = explicitLevel || o.defaultLevel;
      const stageParam = this.readStageParam();
      const usingOffline = o.offlineLevel !== undefined
        ? !!o.offlineLevel
        : (typeof globalThis !== "undefined" && !!globalThis.__OFFLINE_LEVEL__);
      // rando's cut-in goes to a game named on the URL, or the one an exported
      // app was built around — not to every offline level: a plain visit bakes
      // 2028.Ai's own foo.json in as one (the bundle's main()), and that is the
      // stock game, which keeps its own. So does a game whose `ownCutin` says
      // its cut-in is the one it has: 2019-PS2 plays the 2019 game's, which is
      // 2028.Ai's frame for frame, so its atlas's copy would read as a stock
      // copy (_withoutStockCutins) and lose to rando's.
      const exportedApp = o.exportedApp !== undefined ? !!o.exportedApp : isExportedApp();

      return this.fetchLevel(levelName, o).then((data) => {
        const levelKey = this.resolvedLevelName || levelName;
        if ((explicitLevel || exportedApp) && !(data && data.ownCutin)) this.applyCustomCutin(o.atlasKey, o.customCutinKey);
        return this.applyCabinet(data).then(() => this.applyUiAtlases(data).then(() => this.mergeAtlas(data, o.atlasKey)).then(() => this.applyStageBackgrounds(data)).then(() => {
          const recipe = this.mergeRecipe(baseRecipe, data, o.atlasKey);
          this.applyTitleImages(data, o.titleImageKeys);
          // What of its title the level brought, and its name, for TitleScene
          // (customTitleArt). Only a game named on the URL or baked into an
          // exported app: the default visit is 2028.Ai itself, in its own plates.
          if (explicitLevel || usingOffline) {
            recipe.customTitle = Object.assign({ name: titleNameOf(data, levelKey) }, customTitleArt(data));
          }

          // A ?level= visit used to open straight into the stage: a named
          // level was one stage to test, and the title was the base game's.
          // A whole game saved under a name has a title of its own and a
          // stage-0 story, and opens through them like any other game — unless
          // the URL also names a stage (the Guide's cheats, a stage test).
          const showTitle = !explicitLevel || (stageParam == null && recordIsAGame(data));

          const stageKey = data.stageKey || "stage0";
          const stageId = stageParam != null
            ? parseStageId(stageParam, o.maxStage)
            : parseStageId(stageKey.replace("stage", ""), o.maxStage);
          const hasCustomEnemies = !!data.enemyData;
          const source = usingOffline ? "offline" : "firebase";

          prime(recipe, { stageId, bossRush, source, hasCustomEnemies });

          return Promise.all([
            this._loadAudio(data, o.audio, o.lowMode, recipe),
            this.applyStoryImages(data),
            // The game's secret level, if it names one (applySecretLevel):
            // its stages join the recipe before the first scene reads it.
            this.applySecretLevel(recipe, data, baseRecipe, o),
          ]).then(([bgmSourceURLs]) => ({
            recipe,
            stageId,
            hasCustomEnemies,
            showTitle,
            bossRush,
            source,
            levelName: levelKey,
            // Off the record that loaded, never the name on the URL: an alias
            // and the key it stands for are one game, on one board.
            gameId: gameIdForLevel(data),
            bgmSourceURLs,
          }));
        }));
      }).catch((err) => {
        console.warn("Level load failed for '" + levelName + "':", err);
        if (!o.fallbackOnError) {
          throw err;
        }
        // Fall back to the base recipe so the game can still boot.
        const recipe = deepClone(baseRecipe) || {};
        const stageId = stageParam != null ? parseStageId(stageParam, o.maxStage) : 0;
        prime(recipe, { stageId, bossRush, source: "fallback", hasCustomEnemies: false });
        return {
          recipe,
          stageId,
          hasCustomEnemies: false,
          showTitle: true,
          bossRush,
          source: "fallback",
          levelName,
          // The base recipe stands in for a level that did not load. It is
          // no game's, so it scores to no board.
          gameId: null,
          bgmSourceURLs: {},
        };
      });
    }
  };
}

// Convenience: build the entry for a Phaser game config's `plugins.scene`
// array. `mapping` is the property the plugin is exposed as on each scene.
export function levelLoaderScenePluginConfig(opts) {
  const o = opts || {};
  return {
    key: o.key || "LevelLoader",
    plugin: createLevelLoaderPlugin(o.Phaser),
    mapping: o.mapping || "levelLoader",
  };
}

export default createLevelLoaderPlugin;
