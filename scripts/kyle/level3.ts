/**
 * kyle level 3: Daniel's handheld letter sequence.
 *
 * The GBA SP letters and the screen-transforming boss moment use the gold
 * 2028.Ai paints on its HUD, title contest line and claim panel: #ffd24a.
 * Darker and lighter shades of that gold stand in for the four DMG greens.
 * The DS section keeps a silver two-screen look, with the same gold on the
 * screens.
 */

import { newRaster, type Raster } from "@shmupx/shmup-harbor/png";
import { cut } from "@shmupx/shmup-harbor/raster";
import { loadAtlas } from "../../mcp/lib/art.ts";
import { resample } from "../95-demo/art.ts";

/** HUD gold from 2028.Ai (`CLAIM_GOLD`, contest and god-best lines). */
export const GOLD_2028 = "#ffd24a";

type RGB = [number, number, number];

export const GOLD: RGB[] = [
  [0x2a, 0x1c, 0x06],
  [0x8a, 0x64, 0x14],
  [0xff, 0xd2, 0x4a],
  [0xff, 0xf3, 0xc0],
];

const SILVER: RGB[] = [
  [0x2a, 0x2e, 0x34],
  [0x6a, 0x72, 0x7c],
  [0xc8, 0xce, 0xd6],
  [0xf4, 0xf6, 0xf8],
];

// 5x7 handheld glyphs. Rows are bits, high bit on the left of the five.
const GLYPH: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  S: [0x0e, 0x11, 0x10, 0x0e, 0x01, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  d: [0x01, 0x01, 0x0d, 0x13, 0x11, 0x13, 0x0d],
  e: [0x00, 0x00, 0x0e, 0x11, 0x1f, 0x10, 0x0e],
  i: [0x04, 0x00, 0x0c, 0x04, 0x04, 0x04, 0x0e],
  n: [0x00, 0x00, 0x16, 0x19, 0x11, 0x11, 0x11],
  o: [0x00, 0x00, 0x0e, 0x11, 0x11, 0x11, 0x0e],
  t: [0x04, 0x04, 0x1f, 0x04, 0x04, 0x04, 0x03],
};

export type LetterLook = "gold" | "ds";

function px(dst: Raster, x: number, y: number, c: RGB, a = 255) {
  if (x < 0 || y < 0 || x >= dst.width || y >= dst.height) return;
  const i = (y * dst.width + x) * 4;
  dst.data[i] = c[0];
  dst.data[i + 1] = c[1];
  dst.data[i + 2] = c[2];
  dst.data[i + 3] = a;
}

function fill(dst: Raster, c: RGB, a = 255) {
  for (let y = 0; y < dst.height; y++) {
    for (let x = 0; x < dst.width; x++) px(dst, x, y, c, a);
  }
}

function rect(
  dst: Raster,
  x: number,
  y: number,
  w: number,
  h: number,
  c: RGB,
  a = 255,
) {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) px(dst, xx, yy, c, a);
  }
}

function blitOpaque(dst: Raster, src: Raster, x: number, y: number) {
  for (let sy = 0; sy < src.height; sy++) {
    for (let sx = 0; sx < src.width; sx++) {
      const s = (sy * src.width + sx) * 4;
      if (src.data[s + 3] < 16) continue;
      px(
        dst,
        x + sx,
        y + sy,
        [src.data[s], src.data[s + 1], src.data[s + 2]],
        src.data[s + 3],
      );
    }
  }
}

export function letterTexture(ch: string, look: LetterLook): Raster {
  const rows = GLYPH[ch];
  if (!rows) throw new Error(`no glyph for ${ch}`);
  const scale = 3;
  const pad = 3;
  const out = newRaster(5 * scale + pad * 2, 7 * scale + pad * 2);
  const pal = look === "gold" ? GOLD : SILVER;
  rect(out, 0, 0, out.width, out.height, pal[0]);
  rect(out, 1, 1, out.width - 2, out.height - 2, pal[1]);
  if (look === "ds") {
    // Two screens: gold glass on the upper and lower halves, silver hinge.
    rect(out, 2, 2, out.width - 4, 8, GOLD[2]);
    rect(out, 2, out.height - 10, out.width - 4, 8, GOLD[1]);
    rect(out, 2, 11, out.width - 4, 2, pal[2]);
  }
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 5; c++) {
      if (((rows[r] >> (4 - c)) & 1) === 0) continue;
      const ink = r < 2 ? pal[3] : pal[2];
      const shade = look === "ds" && r >= 3 ? GOLD[3] : ink;
      rect(out, pad + c * scale, pad + r * scale, scale, scale, shade);
    }
  }
  return out;
}

function scanlines(dst: Raster, x: number, y: number, w: number, h: number) {
  for (let yy = y; yy < y + h; yy++) {
    const c = (yy - y) % 3 === 0 ? GOLD[1] : GOLD[2];
    for (let xx = x; xx < x + w; xx++) px(dst, xx, yy, c);
  }
}

export function goldLcd(kind: "shell" | "open" | "dual"): Raster {
  const out = newRaster(256, 256);
  fill(out, GOLD[0]);
  if (kind === "shell") {
    rect(out, 28, 36, 200, 150, GOLD[1]);
    rect(out, 36, 44, 184, 134, GOLD[2]);
    scanlines(out, 48, 56, 160, 90);
    rect(out, 108, 196, 40, 10, GOLD[3]);
  } else if (kind === "open") {
    rect(out, 16, 12, 224, 232, GOLD[1]);
    rect(out, 24, 20, 208, 216, GOLD[0]);
    scanlines(out, 32, 28, 192, 200);
    for (let y = 28; y < 228; y += 16) rect(out, 32, y, 192, 1, GOLD[3], 90);
  } else {
    rect(out, 18, 10, 220, 108, SILVER[1]);
    scanlines(out, 28, 20, 200, 88);
    rect(out, 18, 122, 220, 8, SILVER[2]);
    rect(out, 18, 134, 220, 108, SILVER[1]);
    scanlines(out, 28, 144, 200, 88);
  }
  return out;
}

function shellClosed(face: Raster | null): Raster {
  const out = newRaster(84, 68);
  rect(out, 4, 6, 76, 56, GOLD[1]);
  rect(out, 8, 10, 68, 48, GOLD[2]);
  rect(out, 14, 16, 56, 28, GOLD[0]);
  scanlines(out, 16, 18, 52, 24);
  rect(out, 34, 48, 16, 6, GOLD[3]);
  rect(out, 2, 30, 6, 10, GOLD[3]);
  rect(out, 76, 30, 6, 10, GOLD[3]);
  if (face) blitOpaque(out, resample(face, 28, 28, true), 28, 16);
  return out;
}

function shellOpen(bling: Raster | null): Raster {
  const out = newRaster(92, 86);
  // Lid
  rect(out, 8, 2, 76, 40, GOLD[1]);
  rect(out, 12, 6, 68, 32, GOLD[0]);
  scanlines(out, 16, 10, 60, 24);
  if (bling) blitOpaque(out, resample(bling, 40, 16, true), 26, 14);
  // Hinge and body
  rect(out, 6, 42, 80, 6, GOLD[3]);
  rect(out, 4, 48, 84, 34, GOLD[2]);
  rect(out, 14, 56, 18, 10, GOLD[0]);
  rect(out, 40, 58, 8, 8, GOLD[1]);
  rect(out, 54, 58, 8, 8, GOLD[1]);
  rect(out, 68, 54, 12, 16, GOLD[3]);
  return out;
}

function dsBody(): Raster {
  const out = newRaster(96, 92);
  rect(out, 6, 2, 84, 40, SILVER[2]);
  rect(out, 10, 6, 76, 32, GOLD[0]);
  scanlines(out, 12, 8, 72, 28);
  rect(out, 4, 42, 88, 8, SILVER[3]);
  rect(out, 6, 50, 84, 40, SILVER[1]);
  rect(out, 10, 54, 76, 32, GOLD[0]);
  scanlines(out, 12, 56, 72, 28);
  rect(out, 16, 62, 10, 10, SILVER[3]);
  rect(out, 70, 60, 8, 8, GOLD[3]);
  return out;
}

async function atlasCuts(name: string): Promise<Raster[]> {
  const atlas = await loadAtlas(name);
  if (!atlas.sheet) throw new Error(`atlas ${name} has no sheet`);
  return Object.keys(atlas.frames).sort().map((frame) =>
    cut(atlas.sheet!, atlas.frames[frame].frame)
  );
}

export interface Level3Art {
  letters: Record<string, Raster>;
  closed: Raster[];
  open: Raster[];
  dual: Raster[];
  entrance: Raster[];
  death: Raster[];
  lcdShell: Raster;
  lcdOpen: Raster;
  lcdDual: Raster;
  sources: string[];
}

export async function buildLevel3Art(): Promise<Level3Art> {
  const goldBot = await atlasCuts("goldBot");
  const stars = await atlasCuts("starEntrance");
  const bling = await atlasCuts("game-screen-bling");
  const firework = await atlasCuts("firework");
  const letters: Record<string, Raster> = {};
  for (const ch of ["A", "D", "V", "N", "C", "E", "S", "P"]) {
    letters[`g_${ch}`] = letterTexture(ch, "gold");
  }
  for (const ch of ["N", "i", "n", "t", "e", "n", "d", "o", "D", "S"]) {
    letters[`d_${ch}`] = letterTexture(ch, "ds");
  }
  const face = goldBot[0] ?? null;
  const spark = bling[0] ?? null;
  const closed = [
    shellClosed(face),
    shellClosed(goldBot[1] ?? face),
  ];
  const open = [
    shellOpen(spark),
    shellOpen(bling[1] ?? spark),
  ];
  const dual = [dsBody(), dsBody()];
  // A second DS pose: screens flash to the light gold.
  rect(dual[1], 12, 8, 72, 28, GOLD[3]);
  rect(dual[1], 12, 56, 72, 28, GOLD[2]);
  const entrance = stars.map((r) => resample(r, 96, 40, true));
  const death = [
    ...stars.slice(0, 3).map((r) => resample(r, 96, 40, true)),
    ...firework.slice(0, 4).map((r) => resample(r, 48, 48, true)),
  ];
  return {
    letters,
    closed,
    open,
    dual,
    entrance,
    death,
    lcdShell: goldLcd("shell"),
    lcdOpen: goldLcd("open"),
    lcdDual: goldLcd("dual"),
    sources: ["goldBot", "starEntrance", "game-screen-bling", "firework"],
  };
}

export const ADVANCE = ["A", "D", "V", "A", "N", "C", "E"] as const;
export const NINTENDO = ["N", "i", "n", "t", "e", "n", "d", "o"] as const;
export const LEVEL3_GOLD_BANNER: RGB = [0xff, 0xd2, 0x4a];
export const LEVEL3_SILVER_BANNER: RGB = [0xe8, 0xec, 0xf0];
