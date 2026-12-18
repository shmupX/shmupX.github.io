// The 2028 STAFF ROLL, read from the game itself.
//
// The record (SHMUPX_STAFF: roles, people, the parade) and the helpers that
// read it live in the game's bundle, static/games/2028-ai/game.bundle.js, and
// nowhere else. This page fetches that same file, cuts out the staff section
// and runs it, so a change to the roll in the game is a change here, with
// nothing to rebuild or copy. Faces are frames on the sheets the site already
// serves, read in place (the game's atlas, gs's level atlas, the roll's own
// faces sheet, spriteX's Shadow atlas), exactly as the game reads them.

export const BUNDLE = "/games/2028-ai/game.bundle.js";
export const FONT = "/games/2028-ai/assets/fonts/athenaFont.ttf";

// ---- the record --------------------------------------------------------------

function cut(src, from, to) {
  const a = src.indexOf(from);
  const b = a < 0 ? -1 : src.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`the game's bundle has no ${from.trim()}`);
  return src.slice(a, b);
}

/** The staff section of the game's bundle, run: the record and its helpers. */
export async function loadStaff() {
  const res = await fetch(BUNDLE, { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${BUNDLE}`);
  const src = await res.text();
  const staff = cut(src, "  var SHMUPX_STAFF = {", "  var STAFF_LANGS");
  const decode = cut(src, "  function decodeFirebaseKey(", "\n  }\n") + "\n  }\n";
  const db = /var FIREBASE_DB_URL = "([^"]+)"/.exec(src);
  // The section asks two things of the game around it: whether it runs as an
  // exported app (it doesn't, here) and where Firebase is.
  const run = new Function(
    "isExportedApp",
    "FIREBASE_DB_URL",
    decode + staff + `
    return {
      staff: SHMUPX_STAFF,
      sheets: STAFF_FACE_SHEETS,
      seconds: STAFF_MOTION_SECONDS,
      agentMark: STAFF_AGENT_MARK,
      role: staffRole,
      person: staffPerson,
      peopleIn: staffPeopleIn,
      isAgent: staffIsAgent,
      linkOf: staffLinkOf,
      pose: staffMotionPose,
      frames: staffCharacterFrames,
      faceFps: staffFaceFps,
      faceKey: staffFaceKey,
      madeHere: staffMadeHere,
      decodeKey: decodeFirebaseKey,
      db: FIREBASE_DB_URL
    };`,
  );
  return run(() => false, db ? db[1] : "");
}

// ---- sheets ------------------------------------------------------------------

/** An atlas read in place: its image and its frames by name. */
export class Sheet {
  constructor(img, frames) {
    this.img = img;
    this.frames = frames;
  }
  has(name) {
    return Object.prototype.hasOwnProperty.call(this.frames, name);
  }
  get(name) {
    return this.frames[name];
  }
}

function image(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${src.slice(0, 80)}`));
    img.src = src;
  });
}

// A frame as the game places it: the cut on the sheet, and where it sits in
// its untrimmed box.
function frameOf(f) {
  const fr = f.frame;
  const sss = f.spriteSourceSize || { x: 0, y: 0, w: fr.w, h: fr.h };
  const ss = f.sourceSize || { w: fr.w, h: fr.h };
  return { x: fr.x, y: fr.y, w: fr.w, h: fr.h, ox: sss.x, oy: sss.y, sw: ss.w, sh: ss.h };
}

function framesOf(json, decodeKey) {
  const out = {};
  const listed = (json && json.frames) || {};
  const add = (name, f) => {
    if (!f || !f.frame) return;
    const key = decodeKey ? decodeKey(name) : name;
    out[key] = frameOf(f);
    // The game's loader answers a .png name for a .gif one and back.
    const alt = key.endsWith(".png") ? key.slice(0, -4) + ".gif" : key.endsWith(".gif") ? key.slice(0, -4) + ".png" : null;
    if (alt && !out[alt]) out[alt] = out[key];
  };
  if (Array.isArray(listed)) listed.forEach((f) => f && add(f.filename, f));
  else Object.keys(listed).forEach((k) => add(k, listed[k]));
  return out;
}

async function loadPathSheet(path) {
  const json = await (await fetch(path + ".json")).json();
  return new Sheet(await image(path + ".png"), framesOf(json));
}

async function loadRtdbSheet(db, sheet, decodeKey) {
  const res = await fetch(`${db}/${sheet.rtdb}.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const entry = await res.json();
  if (!entry || !entry.json || !entry.png) throw new Error(`no atlas at ${sheet.rtdb}`);
  let png = String(entry.png);
  if (png.indexOf("data:") !== 0) png = "data:image/png;base64," + png;
  const frames = framesOf(entry.json, decodeKey);
  // A cut is a frame over part of another frame's pixels (shadowDash is
  // Shadow's half of atlas_s7), as the game adds it.
  for (const [name, c] of Object.entries(sheet.cuts || {})) {
    const f = frames[c.of];
    if (!f) continue;
    const x = c.x || 0, y = c.y || 0;
    const w = c.w || f.w - x, h = c.h || f.h - y;
    frames[name] = { x: f.x + x, y: f.y + y, w, h, ox: 0, oy: 0, sw: w, sh: h };
  }
  return new Sheet(await image(png), frames);
}

/**
 * The game's own atlas first, then every face sheet the roll names, in the
 * roll's order. A sheet that fails to load is left out, as in the game.
 */
export async function loadSheets(roll) {
  const own = { own: "/games/2028-ai/assets/" };
  const loaded = await Promise.all([own, ...roll.sheets].map(async (s) => {
    try {
      if (s.own) {
        const json = await (await fetch(s.own + "game_asset.json")).json();
        return new Sheet(await image(s.own + "img/game_asset.png"), framesOf(json));
      }
      if (s.rtdb) return await loadRtdbSheet(roll.db, s, roll.decodeKey);
      return await loadPathSheet(s.path);
    } catch (e) {
      console.warn("STAFF ROLL: could not read a sheet", e);
      return null;
    }
  }));
  return { game: loaded[0], others: loaded.slice(1).filter(Boolean) };
}

// ---- sprites -------------------------------------------------------------------

/** A character key's frames on the first sheet that has them, or null. */
export function spriteOf(roll, sheets, key, onlyGame) {
  if (!key) return null;
  const order = onlyGame ? [sheets.game] : [sheets.game, ...sheets.others];
  for (const sheet of order) {
    if (!sheet) continue;
    const names = roll.frames(sheet, key);
    if (names.length) return { sheet, frames: names.map((n) => sheet.get(n)), fps: roll.faceFps(key) };
  }
  return null;
}

/** A person's icon, as the game picks it: their `face`, else what they made here, else their cameo. */
export function faceOf(roll, sheets, person) {
  if (!person) return null;
  if (person.face) {
    const s = spriteOf(roll, sheets, person.face);
    if (s) return s;
  }
  return spriteOf(roll, sheets, roll.faceKey(person, sheets.game), true);
}

/** The game's sprite scale: fit the box; past 1x, whole steps up to 2x. */
export function fitScale(frame, maxH, maxW) {
  let s = Math.min(maxH / frame.sh, maxW / frame.sw);
  if (s >= 1) s = Math.min(Math.floor(s), 2);
  return s;
}

const scratch = typeof document !== "undefined" ? document.createElement("canvas") : null;

/**
 * Draws one frame with its foot at (x, y) (origin x 0.5, `oy` up the box),
 * optionally flipped, faded, tinted (multiplied) or filled solid.
 */
export function drawFrame(ctx, sheet, f, x, y, scale, opts = {}) {
  const w = f.sw * scale, h = f.sh * scale;
  const left = x - w / 2, top = y - h * (opts.originY ?? 1);
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  if (opts.flip) {
    ctx.translate(Math.round(left) * 2 + w, 0);
    ctx.scale(-1, 1);
  }
  const dx = Math.round(left) + f.ox * scale, dy = Math.round(top) + f.oy * scale;
  if ((opts.tint || opts.fill) && scratch) {
    scratch.width = f.w;
    scratch.height = f.h;
    const sc = scratch.getContext("2d");
    sc.imageSmoothingEnabled = false;
    sc.globalCompositeOperation = "source-over";
    sc.drawImage(sheet.img, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
    if (opts.fill) {
      sc.globalCompositeOperation = "source-in";
      sc.fillStyle = opts.fill;
      sc.fillRect(0, 0, f.w, f.h);
    } else {
      sc.globalCompositeOperation = "multiply";
      sc.fillStyle = opts.tint;
      sc.fillRect(0, 0, f.w, f.h);
      sc.globalCompositeOperation = "destination-in";
      sc.drawImage(sheet.img, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
    }
    ctx.drawImage(scratch, 0, 0, f.w, f.h, dx, dy, f.w * scale, f.h * scale);
  } else {
    ctx.drawImage(sheet.img, f.x, f.y, f.w, f.h, dx, dy, f.w * scale, f.h * scale);
  }
  ctx.restore();
}
