// 2028's own lettering for the story: the TAP OR CLICK START line on the
// opening card, and the gold ROUND 2 card for the arcade cabinet on the
// YouTube chapter's JAN card. Neither is a second copy of the art: each frame
// is read out of the game's own UI atlas when the story loads. ROUND 2 is then
// painted gold the way the game paints it for a level with uiLettering "gold"
// (goldLetteringRect in static/games/2028-ai/game.bundle.js, Evil Invaders'
// gold over a blue shadow). Resolves to a PNG data URL, or null if the atlas
// can't be read.

const ATLAS = "/games/2028-ai/assets/game_ui.json";
const BASE = "/games/2028-ai/assets/";

// Same numbers as GOLD_LETTERING in the game.
const GOLD = {
  top: [0xb1, 0x9e, 0x33],
  foot: [0x8a, 0x7d, 0x33],
  shadow: [0x35, 0x4d, 0x7e],
};

// The game's own recolour, kept step for step so the two cards match.
function gold(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const warm = (r, g, b) => r >= 150 && r > g + 40 && b < r * 0.6;
  const shade = (r, g, b) =>
    (b > r + 30 && b > g + 20 && b < 160) || (r > 30 && r < 110 && r > g + 15 && b < r * 0.4);
  const rows = [];
  for (let row = 0; row < h; row++) {
    let sum = 0, n = 0;
    for (let col = 0; col < w; col++) {
      const i = (row * w + col) * 4;
      if (d[i + 3] && warm(d[i], d[i + 1], d[i + 2])) {
        sum += d[i + 1];
        n++;
      }
    }
    if (n) rows.push(sum / n);
  }
  if (!rows.length) return;
  const k = Math.max(1, Math.floor(rows.length / 8));
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const gTop = mean(rows.slice(0, k));
  const gFoot = mean(rows.slice(-k));
  const flat = Math.abs(gTop - gFoot) < 4;
  const mid = [0, 1, 2].map((c) => (GOLD.top[c] + GOLD.foot[c]) / 2);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (warm(r, g, b)) {
      const t = flat ? 1 : (g - gFoot) / (gTop - gFoot);
      for (let c = 0; c < 3; c++) d[i + c] = clamp(GOLD.foot[c] + (GOLD.top[c] - GOLD.foot[c]) * t);
    } else if (shade(r, g, b)) {
      for (let c = 0; c < 3; c++) d[i + c] = GOLD.shadow[c];
    } else if (r > Math.max(g, b) + 8) {
      const part = Math.min(1, (r - Math.min(g, b)) / 216);
      const red = [0xe8, 0x30, 0x10];
      for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] - part * red[c] + part * mid[c]);
    }
  }
  ctx.putImageData(img, 0, 0);
}

let atlasJson = null;

export async function atlasFrame(name, { goldLettering = false } = {}) {
  try {
    atlasJson ??= fetch(ATLAS).then((r) => r.json());
    const atlas = await atlasJson;
    const f = atlas.frames[name]?.frame;
    if (!f) return null;
    const img = new Image();
    img.src = BASE + atlas.meta.image;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = f.w;
    c.height = f.h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
    if (goldLettering) gold(ctx, f.w, f.h);
    return c.toDataURL("image/png");
  } catch {
    atlasJson = null;
    return null;
  }
}

export const goldFrame = (name = "stageNum2.gif") => atlasFrame(name, { goldLettering: true });
