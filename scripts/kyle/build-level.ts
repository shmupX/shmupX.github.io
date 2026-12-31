#!/usr/bin/env -S deno run -A --node-modules-dir=none
/**
 * kyle: a two-stage shmupX cloud game built from Daniel's emoji messages.
 *
 *   deno run -A --node-modules-dir=none scripts/kyle/build-level.ts
 *   deno run -A --node-modules-dir=none scripts/kyle/build-level.ts --out static/games/kyle/game.json
 *   deno run -A --node-modules-dir=none scripts/kyle/build-level.ts --serve
 *   deno run -A --node-modules-dir=none scripts/kyle/build-level.ts --apply
 *
 * Stage 0 is the hype message (💯👍🏼 through 💭, then Somnus). Stage 1 is the
 * New Year message (💦 through 🗓, the 2027 wall with one hidden 2028, then
 * Rimefire). Stage 2 is the handheld letter sequence: GameBoy, ADVANCE, SP,
 * the Nintendo banner and grid, then DS. Each run of about 100 identical
 * emojis is one wave of a playable handful, not 100 sprites at once. The
 * text between runs is the wave banner. Level 3 letters and the boss screen
 * use 2028.Ai's HUD gold #ffd24a, with darker and lighter shades of it.
 *
 * Emoji art is Twemoji 14 (CC-BY 4.0), rasterized to PNG and packed into the
 * level sheet. Bosses are spriteX atlas frames from Firebase, packed the same
 * way existing converters pack borrowed art.
 */

import { parseArgs } from "@std/cli/parse-args";
import { decodePng, newRaster, type Raster } from "@shmupx/shmup-harbor/png";
import { blit, cut } from "@shmupx/shmup-harbor/raster";
import { loadAthenaFont, renderText } from "@shmupx/shmup-harbor/bitmap-font";
import { repoRoot } from "@shmupx/shmup-harbor/repo-root";
import { validateGameJson } from "@shmupx/shmup-engine/game-schema";
import { gameIdForLevel } from "../../static/phaser-plugins/level-loader.js";
import {
  encodeFrameMap,
  loadAtlas,
  packFrames,
  type ResolvedFrame,
  sheetDataUrl,
} from "../../mcp/lib/art.ts";
import { dbPath, getWithEtag, put } from "../../mcp/lib/rtdb.ts";
import { badRtdbKey } from "../lib/rtdb-publish.ts";
import { enemyLetters, TEXTURE_LIMIT } from "../95-demo/build-level.ts";
import {
  ENTRY_ADVANCE,
  ENTRY_NO_FIRE,
  type EntryRow,
  ROW_FOREVER,
} from "../95-demo/entry-script.ts";
import { resample } from "../95-demo/art.ts";
import {
  ADVANCE,
  buildLevel3Art,
  GOLD_2028,
  LEVEL3_GOLD_BANNER,
  LEVEL3_SILVER_BANNER,
  NINTENDO,
} from "./level3.ts";

export const LEVEL = "kyle";
export const TITLE = "KYLE";
export const GRID_COLS = 16;
const ROW_BASE = 30;
const WAVE_INTERVAL = 2;
const FIRST_SPAWN = 36;
const SHADOW_PARK = 1000;
const EMOJI_PX = 28;

// deno-lint-ignore no-explicit-any
type Json = any;

export const ART_DIR = new URL("./art/", import.meta.url);
const EMOJI_DIR = new URL("./art/emoji/", import.meta.url);
const STOCK_ATLAS = new URL(
  "../../static/games/2028-ai/assets/game_asset.json",
  import.meta.url,
);
const STOCK_RECIPE = new URL(
  "../../static/games/2028-ai/assets/game.json",
  import.meta.url,
);
const FOO = new URL("../../static/games/2028-ai/foo.json", import.meta.url);

type Motion =
  | "fall"
  | "zigzag"
  | "vform"
  | "sip"
  | "orbit"
  | "panic"
  | "burst"
  | "lock"
  | "swing"
  | "arc"
  | "drift"
  | "think"
  | "drip"
  | "steam"
  | "slide"
  | "party"
  | "wall";

interface Wave {
  banner: string;
  emojis: string[];
  motion: Motion;
  count: number;
  hp: number;
  fire?: boolean;
}

export const LEVEL1_WAVES: Wave[] = [
  {
    banner: "ME TOO!!!!",
    emojis: ["100", "thumbs"],
    motion: "fall",
    count: 12,
    hp: 2,
  },
  {
    banner: "ME TOO!!!!",
    emojis: ["grin"],
    motion: "zigzag",
    count: 10,
    hp: 2,
  },
  { banner: "PEACE", emojis: ["peace"], motion: "vform", count: 10, hp: 2 },
  {
    banner: "I WILL DEFINITELY HAVE A DRINK TO THIS ONE!!!!",
    emojis: ["cup"],
    motion: "sip",
    count: 10,
    hp: 3,
  },
  {
    banner: "FOR SURE IT IS",
    emojis: ["ok"],
    motion: "orbit",
    count: 10,
    hp: 2,
  },
  {
    banner: "MAN!!!! SO SUPER AWESOME",
    emojis: ["scream"],
    motion: "panic",
    count: 10,
    hp: 2,
    fire: true,
  },
  {
    banner: "THAT MY MIND IS TOTALLY",
    emojis: ["explode"],
    motion: "burst",
    count: 10,
    hp: 3,
    fire: true,
  },
  { banner: "BLOWN TO", emojis: ["puzzle"], motion: "lock", count: 12, hp: 3 },
  {
    banner: "THAT I AM GOING",
    emojis: ["orang"],
    motion: "swing",
    count: 8,
    hp: 4,
  },
  { banner: "LIKE A", emojis: ["banana"], motion: "arc", count: 10, hp: 2 },
  {
    banner: "THE RIGHT MOVE IS TO GO TO",
    emojis: ["sleep"],
    motion: "drift",
    count: 8,
    hp: 3,
  },
  {
    banner: "BECAUSE I AM",
    emojis: ["yawn"],
    motion: "drift",
    count: 8,
    hp: 3,
  },
  {
    banner: "AND I NEED GET INTO MY",
    emojis: ["bed"],
    motion: "drift",
    count: 8,
    hp: 4,
  },
  { banner: "AND", emojis: ["zzz"], motion: "drift", count: 8, hp: 2 },
  {
    banner: "OFF TO",
    emojis: ["personbed"],
    motion: "drift",
    count: 8,
    hp: 4,
  },
  {
    banner: "WHILE AND MY",
    emojis: ["brain"],
    motion: "think",
    count: 8,
    hp: 4,
    fire: true,
  },
  { banner: "IS", emojis: ["thought"], motion: "think", count: 8, hp: 2 },
  {
    banner: "OFF TO LA LA LAND",
    emojis: ["sleep", "zzz", "thought"],
    motion: "drift",
    count: 12,
    hp: 3,
  },
];

export const LEVEL2_WAVES: Wave[] = [
  {
    banner: "OR FOREVER HOLD YOUR",
    emojis: ["sweat"],
    motion: "drip",
    count: 10,
    hp: 2,
  },
  { banner: "HOLD YOUR", emojis: ["drop"], motion: "drip", count: 10, hp: 2 },
  {
    banner: "AND YOU WILL BE FORCE TO TAKE A",
    emojis: ["shower"],
    motion: "drip",
    count: 8,
    hp: 4,
    fire: true,
  },
  { banner: "IN THE", emojis: ["tub"], motion: "slide", count: 8, hp: 5 },
  {
    banner: "TO FIND OUT THAT THE",
    emojis: ["sweat", "drop"],
    motion: "drip",
    count: 12,
    hp: 2,
  },
  {
    banner: "IS WAY TOO",
    emojis: ["fire"],
    motion: "steam",
    count: 10,
    hp: 3,
    fire: true,
  },
  {
    banner: "WAY TOO HOT",
    emojis: ["hot"],
    motion: "steam",
    count: 8,
    hp: 3,
    fire: true,
  },
  {
    banner: "AND YOU WILL HAVE TO TAKE A",
    emojis: ["bucket"],
    motion: "slide",
    count: 8,
    hp: 4,
  },
  {
    banner: "AND FILL IT UP WITH",
    emojis: ["ice"],
    motion: "slide",
    count: 10,
    hp: 3,
  },
  { banner: "TO", emojis: ["pour"], motion: "drip", count: 8, hp: 3 },
  {
    banner: "IT INTO YOUR",
    emojis: ["tub"],
    motion: "slide",
    count: 8,
    hp: 5,
  },
  {
    banner: "WHEN YOU GOT INTO IT YOU WERE VERY",
    emojis: ["cold"],
    motion: "slide",
    count: 8,
    hp: 3,
    fire: true,
  },
  {
    banner: "AND HAD IMMEDIATELY GET OUT AND BE BY YOUR",
    emojis: ["fire"],
    motion: "steam",
    count: 8,
    hp: 3,
  },
  {
    banner: "PLACE ON YOUR",
    emojis: ["couch"],
    motion: "drift",
    count: 6,
    hp: 5,
  },
  { banner: "IN YOUR", emojis: ["house"], motion: "lock", count: 8, hp: 4 },
  {
    banner: "AND AFTERWARDS WHEN YOU ARE ALL",
    emojis: ["thermo"],
    motion: "orbit",
    count: 8,
    hp: 3,
  },
  {
    banner: "UP YOU GO",
    emojis: ["party", "tada", "confetti", "firework"],
    motion: "party",
    count: 16,
    hp: 2,
    fire: true,
  },
  { banner: "THE", emojis: ["new"], motion: "zigzag", count: 8, hp: 3 },
  {
    banner: "NEW YEAR",
    emojis: ["calendar"],
    motion: "lock",
    count: 8,
    hp: 3,
  },
];

const EMOJI_FILES = [
  "100",
  "thumbs",
  "grin",
  "peace",
  "cup",
  "ok",
  "scream",
  "explode",
  "puzzle",
  "orang",
  "banana",
  "sleep",
  "yawn",
  "bed",
  "zzz",
  "personbed",
  "brain",
  "thought",
  "sweat",
  "drop",
  "shower",
  "tub",
  "fire",
  "hot",
  "bucket",
  "ice",
  "pour",
  "cold",
  "couch",
  "house",
  "thermo",
  "party",
  "tada",
  "confetti",
  "firework",
  "new",
  "calendar",
];

function amp(px: number): number {
  return Math.max(1, Math.round(px * 256));
}

function motionRows(motion: Motion, fire: boolean): EntryRow[] {
  const gate = fire ? 0 : ENTRY_NO_FIRE;
  switch (motion) {
    case "fall":
      return [[ROW_FOREVER, 0xc000, 0, amp(1.4), gate]];
    case "zigzag":
      return [
        [40, 0xc000, 0x180, amp(1.6), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0xc000, -0x180, amp(1.6), gate],
      ];
    case "vform":
      return [
        [28, 0xa000, 0, amp(1.5), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0xc000, 0, amp(1.2), gate],
      ];
    case "sip":
      return [
        [36, 0xc000, 0, amp(1.3), ENTRY_ADVANCE | gate],
        [24, 0xc000, 0, amp(0.15), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0xc000, 0, amp(1.1), gate],
      ];
    case "orbit":
      return [[ROW_FOREVER, 0xc000, 0x220, amp(1.3), gate]];
    case "panic":
      return [
        [18, 0xb000, 0x400, amp(2.2), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0xd000, -0x400, amp(2.2), gate],
      ];
    case "burst":
      return [
        [20, 0x8000, 0, amp(1.8), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0xc000, 0x100, amp(1.5), gate],
      ];
    case "lock":
      return [
        [50, 0xc000, 0, amp(1.0), ENTRY_ADVANCE | gate],
        [40, 0xc000, 0, amp(0.2), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0xc000, 0, amp(0.8), gate],
      ];
    case "swing":
      return [[ROW_FOREVER, 0xc000, 0x140, amp(1.5), gate]];
    case "arc":
      return [
        [30, 0xa800, 0x80, amp(1.7), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0xc800, -0x40, amp(1.4), gate],
      ];
    case "drift":
      return [[ROW_FOREVER, 0xc000, 0x40, amp(0.55), gate]];
    case "think":
      return [[ROW_FOREVER, 0xc000, 0xc0, amp(0.8), gate]];
    case "drip":
      return [
        [22, 0xc000, 0, amp(1.8), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0xc000, 0, amp(1.1), gate],
      ];
    case "steam":
      return [
        [24, 0xc000, 0x300, amp(1.6), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0x4000, 0x80, amp(0.9), gate],
      ];
    case "slide":
      return [
        [32, 0xc000, 0, amp(1.0), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0x8000, 0, amp(0.7), gate],
      ];
    case "party":
      return [
        [16, 0x4000, 0, amp(1.4), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0xc000, 0x200, amp(1.5), gate],
      ];
    case "wall":
      return [
        [36, 0xc000, 0, amp(2.4), ENTRY_ADVANCE | gate],
        [ROW_FOREVER, 0xc000, 0, amp(0.35), gate],
      ];
  }
}

function zako(
  name: string,
  texture: string[],
  hp: number | "infinity",
  score: number,
  rows: EntryRow[],
  extra: Json = {},
): Json {
  return {
    name,
    texture,
    hp,
    score,
    spgage: 1,
    interval: extra.interval ?? -1,
    shadowReverse: false,
    shadowOffsetY: SHADOW_PARK,
    blocksClear: extra.blocksClear,
    bulletData: extra.bulletData ?? {},
    projectileData: extra.projectileData,
    dezaemon: {
      behavior: {
        animPeriod: 8,
        ground: false,
        movePattern: 0,
        move: { mode: extra.noCollision ? 2 : 0, flag: false },
        fire: {
          enabled: !!extra.fire,
          geometry: 0,
          aimed: !!extra.fire,
          mode: 0,
          window: 0,
        },
        rotation: { enabled: false },
        scale: { enabled: false },
        zoom: { enabled: false },
        direction: { enabled: false },
        death: { mode: 0, param: 0, silent: false, small: false },
      },
      entry: { rows },
    },
    ...("interval" in extra ? {} : {}),
  };
}

async function loadEmoji(name: string): Promise<Raster> {
  const raw = await decodePng(
    await Deno.readFile(new URL(`${name}.png`, EMOJI_DIR)),
  );
  return resample(raw, EMOJI_PX, EMOJI_PX, true);
}

async function atlasFrames(
  name: string,
): Promise<{ name: string; raster: Raster }[]> {
  const atlas = await loadAtlas(name);
  if (!atlas.sheet) throw new Error(`atlas ${name} has no sheet`);
  const names = Object.keys(atlas.frames).sort();
  if (!names.length) throw new Error(`atlas ${name} has no frames`);
  return names.map((frame) => ({
    name: frame,
    raster: cut(atlas.sheet!, atlas.frames[frame].frame),
  }));
}

function plate(
  w: number,
  h: number,
  fill: [number, number, number, number],
): Raster {
  const out = newRaster(w, h);
  for (let i = 0; i < w * h; i++) {
    out.data[i * 4] = fill[0];
    out.data[i * 4 + 1] = fill[1];
    out.data[i * 4 + 2] = fill[2];
    out.data[i * 4 + 3] = fill[3];
  }
  return out;
}

function starfield(tint: [number, number, number]): Raster {
  const out = plate(256, 256, [tint[0], tint[1], tint[2], 255]);
  let seed = 0x4b19e;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 80; i++) {
    const x = Math.floor(rnd() * 256);
    const y = Math.floor(rnd() * 256);
    const c = 160 + Math.floor(rnd() * 95);
    const d = (y * 256 + x) * 4;
    out.data[d] = c;
    out.data[d + 1] = c;
    out.data[d + 2] = 255;
  }
  return out;
}

interface StageBuild {
  enemylist: string[][];
  waveRows: number[];
  endFrame: number;
  banners: string[];
}

function emptyRow(): string[] {
  return new Array(GRID_COLS).fill("00");
}

function compileStage(
  waves: Wave[],
  letterOf: (id: string) => string,
  extras: { frame: number; column: number; id: string }[] = [],
): StageBuild {
  const rows: { frame: number; cells: string[] }[] = [
    { frame: 0, cells: emptyRow() },
  ];
  const banners: string[] = [];
  let t = FIRST_SPAWN;
  const place = (frame: number, column: number, letters: string) => {
    const free = (cells: string[], start: number) => {
      for (let n = 0; n < GRID_COLS; n++) {
        const c = (start + n) % GRID_COLS;
        if (cells[c] === "00") return c;
      }
      return -1;
    };
    let row = rows.find((r) => r.frame === frame && free(r.cells, column) >= 0);
    if (!row) {
      row = { frame, cells: emptyRow() };
      rows.push(row);
    }
    const col = free(row.cells, column);
    row.cells[col] = `${letters}0`;
  };

  for (const wave of waves) {
    banners.push(wave.banner);
    place(t, 7, letterOf(`banner:${wave.banner}`));
    t += 18;
    for (let i = 0; i < wave.count; i++) {
      const emoji = wave.emojis[i % wave.emojis.length];
      const col = wave.motion === "vform"
        ? 3 + (i % 10)
        : wave.motion === "lock" || wave.motion === "wall"
        ? 2 + (i % 12)
        : (i * 3 + 1) % GRID_COLS;
      place(
        t + Math.floor(i / 4) * 10,
        col,
        letterOf(`emoji:${emoji}:${wave.motion}`),
      );
    }
    t += 18 + Math.ceil(wave.count / 4) * 10 + 28;
  }
  for (const extra of extras) {
    place(extra.frame, extra.column, letterOf(extra.id));
  }
  const end = Math.max(t + 40, ...extras.map((e) => e.frame + 50));
  rows.push({ frame: end, cells: emptyRow() });
  const ordered = rows.slice().reverse();
  return {
    enemylist: ordered.map((r) => r.cells),
    waveRows: ordered.map((r) => ROW_BASE + r.frame),
    endFrame: end,
    banners,
  };
}

function bannerRows(): EntryRow[] {
  // Drop in, linger long enough to read, then leave so banners do not pile
  // up and bump the ship. They do not block the stage clear.
  return [
    [36, 0xc000, 0, amp(1.7), ENTRY_ADVANCE | ENTRY_NO_FIRE],
    [70, 0xc000, 0, amp(0.18), ENTRY_ADVANCE | ENTRY_NO_FIRE],
    [ROW_FOREVER, 0xc000, 0, amp(2.6), ENTRY_NO_FIRE],
  ];
}

function bullet(texture: string[], speed = 1.4): Json {
  return {
    texture,
    speed,
    damage: 1,
    hp: 1,
    score: 10,
    spgage: 1,
    frameRate: 8,
  };
}

function bossRecord(opts: {
  name: string;
  hp: number;
  idle: string[];
  shoot: string[];
  death: string[];
  morph?: string[];
  pattern: string;
  a: Json;
  b: Json;
  c: Json;
  stage2?: Json;
}): Json {
  return {
    name: opts.name,
    hp: opts.hp,
    score: opts.hp * 40,
    spgage: 30,
    interval: 90,
    shadowReverse: false,
    shadowOffsetY: 18,
    attackPattern: opts.pattern,
    keepOnScreen: true,
    anim: {
      idle: opts.idle,
      shoot: opts.shoot,
      attack: opts.shoot,
      warp: opts.idle,
      charge: opts.shoot,
      wait: opts.idle,
      death: opts.death,
    },
    bulletData: opts.a,
    bulletDataA: opts.a,
    bulletDataB: opts.b,
    bulletDataC: opts.c,
    projectileDataA: opts.a,
    projectileDataB: opts.b,
    projectileDataC: opts.c,
    stage2: opts.stage2,
  };
}

export interface Build {
  record: Json;
  stage0: StageBuild;
  stage1: StageBuild;
  stage2: StageBuild;
  frameCount: number;
  sheet: { w: number; h: number };
}

export async function buildLevel(): Promise<Build> {
  const frames: ResolvedFrame[] = [];
  const add = (name: string, raster: Raster, source: string) => {
    frames.push({ name, raster, source, scope: source });
  };

  for (const name of EMOJI_FILES) {
    add(`kyle_${name}`, await loadEmoji(name), `twemoji:${name}`);
  }

  const font = await loadAthenaFont(repoRoot());
  const bannerNames = new Map<string, string>();
  const bannerFrame = (text: string, ink: [number, number, number]) => {
    const key = `${text}|${ink.join(",")}`;
    let name = bannerNames.get(key);
    if (name) return name;
    name = `kyle_ban_${bannerNames.size}`;
    bannerNames.set(key, name);
    const raster = renderText(font, text, 248, 40, {
      colour: ink,
      align: "centre",
      shadow: true,
    });
    add(name, raster, "banner");
    return name;
  };

  const year = (label: string, fill: [number, number, number]) => {
    const name = `kyle_year_${label}`;
    const body = plate(32, 16, [8, 8, 16, 230]);
    const text = renderText(font, label, 32, 16, {
      colour: fill,
      align: "centre",
      shadow: true,
    });
    blit(body, text, 0, 1);
    add(name, body, "year");
    return name;
  };
  const year2027 = year("2027", [255, 220, 80]);
  const year2028 = year("2028", [80, 255, 220]);

  const brain = await atlasFrames("brain-orb");
  const moon = await atlasFrames("moon");
  const fireGlobe = await atlasFrames("fireGlobe");
  const snowGuy = await atlasFrames("snowGuy");
  const firework = await atlasFrames("firework");
  const confetti = await atlasFrames("confetti");
  const level3 = await buildLevel3Art();

  const brainFrames: string[] = [];
  for (const f of brain) {
    const n = `kyle_somnus_${brainFrames.length}`;
    add(n, f.raster, "atlases/brain-orb");
    brainFrames.push(n);
  }
  const moonFrame = moon.find((f) => f.name === "atlas_s0") ?? moon[0];
  add("kyle_moon", moonFrame.raster, "atlases/moon");
  const fireFrames: string[] = [];
  for (const f of fireGlobe) {
    const n = `kyle_rimefire_hot_${fireFrames.length}`;
    add(n, resample(f.raster, 56, 58, true), "atlases/fireGlobe");
    fireFrames.push(n);
  }
  const snowFrames: string[] = [];
  for (const f of snowGuy) {
    const n = `kyle_rimefire_cold_${snowFrames.length}`;
    add(n, resample(f.raster, 60, 84, true), "atlases/snowGuy");
    snowFrames.push(n);
  }
  const boom: string[] = [];
  for (const f of firework) {
    const n = `kyle_boom_${boom.length}`;
    add(n, f.raster, "atlases/firework");
    boom.push(n);
  }
  const partyBits: string[] = [];
  for (const f of confetti) {
    const n = `kyle_confetti_${partyBits.length}`;
    add(n, f.raster, "atlases/confetti");
    partyBits.push(n);
  }

  const enemyData: Json = {};
  const letters = new Map<string, string>();
  const letterFor = (stage: number, id: string, make: () => Json) => {
    const key = `${stage}:${id}`;
    let l = letters.get(key);
    if (!l) {
      const n = [...letters.keys()].filter((k) => k.startsWith(`${stage}:`))
        .length;
      l = enemyLetters(stage, n);
      letters.set(key, l);
      enemyData[`enemy${l}`] = make();
    }
    return l;
  };

  const emojiTex = (id: string) => [`kyle_${id}`];

  const registerWaves = (
    stage: number,
    waves: Wave[],
    ink: [number, number, number],
  ) => {
    for (const wave of waves) {
      letterFor(stage, `banner:${wave.banner}`, () =>
        zako(
          `banner`,
          [bannerFrame(wave.banner, ink)],
          "infinity",
          50,
          bannerRows(),
          { blocksClear: false, noCollision: true },
        ));
      for (const emoji of wave.emojis) {
        letterFor(stage, `emoji:${emoji}:${wave.motion}`, () => {
          const shot = bullet(emojiTex(emoji), 1.5);
          return zako(
            emoji,
            emojiTex(emoji),
            wave.hp,
            wave.hp * 100,
            motionRows(wave.motion, !!wave.fire),
            wave.fire
              ? {
                interval: 80,
                fire: true,
                projectileData: shot,
                bulletData: shot,
              }
              : {},
          );
        });
      }
    }
  };

  registerWaves(0, LEVEL1_WAVES, [255, 230, 120]);
  registerWaves(1, LEVEL2_WAVES, [180, 230, 255]);

  const letterFrames = new Map<string, string>();
  for (const [key, raster] of Object.entries(level3.letters)) {
    const name = `kyle_l3_${key}`;
    add(name, raster, `letter:${key}`);
    letterFrames.set(key, name);
  }
  const closedFrames: string[] = [];
  level3.closed.forEach((raster, i) => {
    const name = `kyle_auric_closed_${i}`;
    add(name, raster, "atlases/goldBot");
    closedFrames.push(name);
  });
  const openFrames: string[] = [];
  level3.open.forEach((raster, i) => {
    const name = `kyle_auric_open_${i}`;
    add(name, raster, "atlases/game-screen-bling");
    openFrames.push(name);
  });
  const dualFrames: string[] = [];
  level3.dual.forEach((raster, i) => {
    const name = `kyle_auric_dual_${i}`;
    add(name, raster, "handheld:ds");
    dualFrames.push(name);
  });
  const entranceFrames: string[] = [];
  level3.entrance.forEach((raster, i) => {
    const name = `kyle_auric_enter_${i}`;
    add(name, raster, "atlases/starEntrance");
    entranceFrames.push(name);
  });
  const auricDeath: string[] = [];
  level3.death.forEach((raster, i) => {
    const name = `kyle_auric_death_${i}`;
    add(name, raster, "atlases/starEntrance");
    auricDeath.push(name);
  });
  // The gold screens travel as stage backdrops, not atlas cells: three
  // 256x256 screens would push the stacked sheet past the phone limit.

  const goldLetter = (ch: string, motion: Motion, hp: number, fire: boolean) =>
    letterFor(2, `g:${ch}:${motion}`, () => {
      const tex = letterFrames.get(`g_${ch}`)!;
      const shot = bullet([tex], 1.6);
      return zako(
        ch,
        [tex],
        hp,
        hp * 100,
        motionRows(motion, fire),
        fire
          ? { interval: 90, fire: true, projectileData: shot, bulletData: shot }
          : {},
      );
    });
  const dsLetter = (ch: string, motion: Motion, hp: number, fire: boolean) =>
    letterFor(2, `d:${ch}:${motion}`, () => {
      const tex = letterFrames.get(`d_${ch}`)!;
      const shot = bullet([tex], 1.6);
      return zako(
        ch,
        [tex],
        hp,
        hp * 100,
        motionRows(motion, fire),
        fire
          ? { interval: 90, fire: true, projectileData: shot, bulletData: shot }
          : {},
      );
    });
  const banner3 = (text: string, ink: [number, number, number]) =>
    letterFor(2, `banner:${text}`, () =>
      zako(
        "banner",
        [bannerFrame(text, ink)],
        "infinity",
        50,
        bannerRows(),
        { blocksClear: false, noCollision: true },
      ));

  const advanceMotion: Motion[] = [
    "fall",
    "zigzag",
    "vform",
    "orbit",
    "lock",
    "swing",
    "arc",
  ];
  banner3("GameBoy", LEVEL3_GOLD_BANNER);
  ADVANCE.forEach((ch, i) => goldLetter(ch, advanceMotion[i], 3, i >= 4));
  goldLetter("S", "wall", 3, true);
  goldLetter("P", "panic", 3, true);
  banner3("NiNtEnDo Of AmErIcAn Tm\njApAN + uNiTeD StAteS", LEVEL3_SILVER_BANNER);
  NINTENDO.forEach((ch) => dsLetter(ch, "lock", 3, false));
  dsLetter("D", "wall", 4, true);
  dsLetter("S", "burst", 4, true);
  banner3("AURIC SP", LEVEL3_GOLD_BANNER);

  letterFor(0, "banner:SOMNUS THE LA LA BRAIN", () =>
    zako(
      "banner",
      [bannerFrame("SOMNUS THE LA LA BRAIN", [200, 160, 255])],
      "infinity",
      50,
      bannerRows(),
      { blocksClear: false, noCollision: true },
    ));
  letterFor(1, "banner:RIMEFIRE OF THE UNCOOLED YEAR", () =>
    zako(
      "banner",
      [bannerFrame("RIMEFIRE OF THE UNCOOLED YEAR", [255, 140, 80])],
      "infinity",
      50,
      bannerRows(),
      { blocksClear: false, noCollision: true },
    ));
  letterFor(
    1,
    "year2027",
    () => zako("year2027", [year2027], 18, 270, motionRows("wall", false)),
  );
  letterFor(
    1,
    "year2028",
    () =>
      zako("year2028", [year2028], 36, 2028, motionRows("wall", false), {
        interval: -1,
      }),
  );
  letterFor(1, "banner:HAPPY NEW YEARS 2027!!!!!!!!!!!!!!!!!", () =>
    zako(
      "banner",
      [bannerFrame("HAPPY NEW YEARS 2027!!!!", [255, 240, 120])],
      "infinity",
      100,
      bannerRows(),
      { blocksClear: false, noCollision: true },
    ));

  const waves0 = compileStage(LEVEL1_WAVES, (id) => letters.get(`0:${id}`)!);
  const stage0b = compileStage(LEVEL1_WAVES, (id) => letters.get(`0:${id}`)!, [
    {
      frame: waves0.endFrame - 24,
      column: 7,
      id: "banner:SOMNUS THE LA LA BRAIN",
    },
  ]);

  const wallStart = (() => {
    // Rebuild stage 1 timing by compiling waves first.
    const tmp = compileStage(LEVEL2_WAVES, (id) => letters.get(`1:${id}`)!);
    return tmp.endFrame - 10;
  })();
  const wallExtras: { frame: number; column: number; id: string }[] = [];
  // About 100 year sprites, 8 a row, one hidden 2028.
  const hiddenAt = 37;
  for (let i = 0; i < 100; i++) {
    wallExtras.push({
      frame: wallStart + Math.floor(i / 5) * 14,
      column: 1 + (i % 5) * 3,
      id: i === hiddenAt ? "year2028" : "year2027",
    });
  }
  const afterWall = wallStart + Math.ceil(100 / 5) * 14 + 20;
  wallExtras.push({
    frame: afterWall,
    column: 7,
    id: "banner:HAPPY NEW YEARS 2027!!!!!!!!!!!!!!!!!",
  });
  wallExtras.push({
    frame: afterWall + 24,
    column: 7,
    id: "banner:RIMEFIRE OF THE UNCOOLED YEAR",
  });
  const stage1 = compileStage(
    LEVEL2_WAVES,
    (id) => letters.get(`1:${id}`)!,
    wallExtras,
  );

  const stage2 = (() => {
    const rows: { frame: number; cells: string[] }[] = [
      { frame: 0, cells: emptyRow() },
    ];
    const place = (frame: number, column: number, id: string) => {
      const lettersId = letters.get(`2:${id}`)!;
      let row = rows.find((r) =>
        r.frame === frame && r.cells.some((c) => c === "00")
      );
      if (!row) {
        row = { frame, cells: emptyRow() };
        rows.push(row);
      }
      let col = column % GRID_COLS;
      for (let n = 0; n < GRID_COLS; n++) {
        const c = (col + n) % GRID_COLS;
        if (row.cells[c] === "00") {
          row.cells[c] = `${lettersId}0`;
          return;
        }
      }
    };
    let t = FIRST_SPAWN;
    place(t, 7, "banner:GameBoy");
    t += 28;
    ADVANCE.forEach((ch, wi) => {
      for (let i = 0; i < 7; i++) {
        place(
          t + Math.floor(i / 4) * 10,
          2 + ((i * 2 + wi) % 12),
          `g:${ch}:${advanceMotion[wi]}`,
        );
      }
      t += 56;
    });
    for (let i = 0; i < 19; i++) {
      place(t + Math.floor(i / 5) * 8, 1 + (i % 10), "g:S:wall");
    }
    t += 72;
    for (let i = 0; i < 16; i++) {
      place(t + Math.floor(i / 4) * 8, 2 + (i % 12), "g:P:panic");
    }
    t += 64;
    place(t, 7, "banner:NiNtEnDo Of AmErIcAn Tm\njApAN + uNiTeD StAteS");
    t += 32;
    NINTENDO.forEach((ch, row) => {
      for (let i = 0; i < 10; i++) {
        place(t + row * 22, 3 + i, `d:${ch}:lock`);
      }
    });
    t += NINTENDO.length * 22 + 36;
    for (let i = 0; i < 10; i++) place(t, 3 + i, "d:D:wall");
    t += 48;
    for (let i = 0; i < 10; i++) place(t, 3 + i, "d:S:burst");
    t += 56;
    place(t, 7, "banner:AURIC SP");
    const end = t + 48;
    rows.push({ frame: end, cells: emptyRow() });
    const ordered = rows.slice().reverse();
    return {
      enemylist: ordered.map((r) => r.cells),
      waveRows: ordered.map((r) => ROW_BASE + r.frame),
      endFrame: end,
      banners: [
        "GameBoy",
        "NiNtEnDo Of AmErIcAn Tm",
        "AURIC SP",
      ],
    };
  })();

  const sleepShot = bullet(["kyle_zzz", "kyle_thought"]);
  const brainShot = bullet(["kyle_brain", "kyle_explode"]);
  const moonShot = bullet(["kyle_moon"]);
  const fireShot = bullet(["kyle_fire", "kyle_hot"]);
  const iceShot = bullet(["kyle_ice", "kyle_cold"]);
  const partyShot = bullet(partyBits.length ? partyBits : ["kyle_firework"]);
  const boomShot = bullet(boom.length ? boom : ["kyle_firework"]);

  const boss0 = bossRecord({
    name: "Somnus",
    hp: 220,
    idle: brainFrames,
    shoot: brainFrames,
    death: ["kyle_thought", "kyle_zzz", "kyle_moon", ...boom.slice(0, 4)],
    pattern: "boss3",
    a: sleepShot,
    b: brainShot,
    c: moonShot,
    stage2: {
      hpBelow: 0.5,
      name: "Somnus Lunaris",
      attackPattern: "boss0",
      anim: {
        idle: ["kyle_moon"],
        shoot: ["kyle_moon"],
        attack: ["kyle_moon"],
        morph: [...brainFrames, "kyle_moon"],
        death: ["kyle_moon", "kyle_thought", ...boom],
      },
      bulletDataA: moonShot,
      bulletDataB: sleepShot,
      bulletDataC: brainShot,
      projectileDataA: moonShot,
      projectileDataB: sleepShot,
      projectileDataC: brainShot,
    },
  });

  const letterShot = (keys: string[]) =>
    bullet(keys.map((k) => letterFrames.get(k)!), 1.7);
  const goldShot = letterShot(["g_A", "g_D", "g_V"]);
  const spShot = letterShot(["g_S", "g_P"]);
  const dsShot = letterShot(["d_N", "d_D", "d_S", "d_i"]);

  const boss2 = bossRecord({
    name: "Auric SP",
    hp: 460,
    idle: closedFrames,
    shoot: closedFrames,
    death: auricDeath,
    pattern: "boss3",
    a: goldShot,
    b: spShot,
    c: goldShot,
    stage2: {
      hpBelow: 0.66,
      name: "Auric SP Open",
      attackPattern: "boss4",
      stageBgEnd: "stage_end3",
      anim: {
        idle: openFrames,
        shoot: openFrames,
        attack: openFrames,
        morph: [...closedFrames, ...entranceFrames.slice(0, 2), ...openFrames],
        death: auricDeath,
      },
      bulletDataA: spShot,
      bulletDataB: goldShot,
      bulletDataC: spShot,
      projectileDataA: spShot,
      projectileDataB: goldShot,
      projectileDataC: spShot,
    },
  });
  boss2.stageBgEnd = "stage_end2";
  boss2.anim.entrance = entranceFrames;
  boss2.anim.warp = entranceFrames;
  boss2.stage3 = {
    hpBelow: 0.33,
    name: "Auric SP Dual",
    attackPattern: "boss2",
    stageBgEnd: "stage_end4",
    anim: {
      idle: dualFrames,
      shoot: dualFrames,
      attack: dualFrames,
      morph: [...openFrames, ...entranceFrames.slice(0, 2), ...dualFrames],
      death: [...auricDeath, ...boom],
    },
    bulletDataA: dsShot,
    bulletDataB: dsShot,
    bulletDataC: spShot,
    projectileDataA: dsShot,
    projectileDataB: dsShot,
    projectileDataC: spShot,
  };

  const boss1 = bossRecord({
    name: "Rimefire",
    hp: 280,
    idle: fireFrames,
    shoot: fireFrames,
    death: [...boom, ...partyBits.slice(0, 4)],
    pattern: "boss4",
    a: fireShot,
    b: boomShot,
    c: partyShot,
    stage2: {
      hpBelow: 0.5,
      name: "Rimefire Cold",
      attackPattern: "boss2",
      anim: {
        idle: snowFrames,
        shoot: snowFrames,
        attack: snowFrames,
        morph: [...fireFrames, ...snowFrames.slice(0, 2)],
        death: [...partyBits, ...boom],
      },
      bulletDataA: iceShot,
      bulletDataB: iceShot,
      bulletDataC: boomShot,
      projectileDataA: iceShot,
      projectileDataB: iceShot,
      projectileDataC: boomShot,
    },
  });

  const foo = JSON.parse(await Deno.readTextFile(FOO));
  const playerData = foo.playerData;
  const stockAtlas = JSON.parse(await Deno.readTextFile(STOCK_ATLAS));
  const packed = packFrames(frames, 512);
  const logo = renderText(font, "KYLE", 256, 48, {
    colour: [255, 220, 80],
    align: "centre",
    shadow: true,
  });
  const sub = renderText(font, "EMOJI WAVES  BFG  TURBO", 256, 24, {
    colour: [180, 230, 255],
    align: "centre",
    shadow: true,
  });
  const start = renderText(font, "PRESS START", 256, 24, {
    colour: [255, 255, 255],
    align: "centre",
    shadow: true,
  });
  const titleBg = starfield([8, 6, 24]);
  const bg0 = starfield([10, 8, 28]);
  const bg1 = starfield([18, 8, 10]);
  const bg2 = starfield([28, 20, 6]);

  const stages = {
    stage0: {
      enemylist: stage0b.enemylist,
      waveRows: stage0b.waveRows,
      waveInterval: WAVE_INTERVAL,
    },
    stage1: {
      enemylist: stage1.enemylist,
      waveRows: stage1.waveRows,
      waveInterval: WAVE_INTERVAL,
    },
    stage2: {
      enemylist: stage2.enemylist,
      waveRows: stage2.waveRows,
      waveInterval: WAVE_INTERVAL,
    },
  };

  const record: Json = {
    name: LEVEL,
    title: TITLE,
    gameId: gameIdForLevel({ name: LEVEL }),
    meta: {
      version: "1.0",
      source: "kyle",
      origin: "Daniel emoji messages",
      emoji: "Twemoji 14, CC-BY 4.0, https://github.com/twitter/twemoji",
      bosses:
        "spriteX atlases brain-orb, moon, fireGlobe, snowGuy, firework, confetti, goldBot, starEntrance, game-screen-bling",
      gold: GOLD_2028,
    },
    noStory: true,
    ownItems: false,
    godMode: false,
    endsOnClear: true,
    width: GRID_COLS,
    stageKey: "stage0",
    enemylist: stages.stage0.enemylist,
    waveRows: stages.stage0.waveRows,
    waveInterval: WAVE_INTERVAL,
    stages,
    enemyData,
    bossData: { boss0, boss1, boss2 },
    playerData,
    atlasImageDataURL: await sheetDataUrl(packed.sheet),
    atlasFrames: encodeFrameMap(packed.json.frames),
    stageBackgrounds: {
      stage0: {
        loop: await sheetDataUrl(bg0),
        end: await sheetDataUrl(bg0),
      },
      stage1: {
        loop: await sheetDataUrl(bg1),
        end: await sheetDataUrl(bg1),
      },
      stage2: {
        loop: await sheetDataUrl(bg2),
        end: await sheetDataUrl(level3.lcdShell),
      },
      stage3: {
        loop: await sheetDataUrl(bg2),
        end: await sheetDataUrl(level3.lcdOpen),
      },
      stage4: {
        loop: await sheetDataUrl(bg2),
        end: await sheetDataUrl(level3.lcdDual),
      },
    },
    titleBgDataURL: await sheetDataUrl(titleBg),
    logoDataURL: await sheetDataUrl(logo),
    subTitleDataURL: await sheetDataUrl(sub),
    titleStartTextDataURL: await sheetDataUrl(start),
  };

  const named = new Set<string>();
  const walk = (v: Json) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (k === "rows") continue;
        if (
          (k === "texture" || k === "idle" || k === "shoot" || k === "attack" ||
            k === "morph" || k === "warp" || k === "charge" ||
            k === "entrance" || k === "death") && Array.isArray(x)
        ) {
          x.forEach((n) => named.add(n as string));
        } else if (k === "stageBgEnd" && typeof x === "string") {
          named.add(x);
        } else walk(x);
      }
    }
  };
  walk(record.enemyData);
  walk(record.bossData);
  const missing = [...named].filter((n) =>
    n.startsWith("kyle_") && !packed.json.frames[n]
  );
  if (missing.length) throw new Error(`frames not packed: ${missing}`);
  const stacked = stockAtlas.meta.size.h + packed.sheet.height;
  if (stacked > TEXTURE_LIMIT) {
    throw new Error(`stacked atlas ${stacked} > ${TEXTURE_LIMIT}`);
  }
  const bad = badRtdbKey(record);
  if (bad) throw new Error(`RTDB refuses the key at ${bad}`);
  const stock = JSON.parse(await Deno.readTextFile(STOCK_RECIPE));
  const schema = validateGameJson({
    ...stages,
    enemyData,
    bossData: { boss0, boss1, boss2 },
    playerData: { ...stock.playerData, ...playerData },
    meta: record.meta,
  });
  if (!schema.ok) throw new Error(`schema: ${schema.errors.join("; ")}`);

  return {
    record,
    stage0: stage0b,
    stage1,
    stage2,
    frameCount: frames.length,
    sheet: { w: packed.sheet.width, h: packed.sheet.height },
  };
}

export function summary(b: Build): Json {
  return {
    level: LEVEL,
    gameId: b.record.gameId,
    frames: b.frameCount,
    sheet: b.sheet,
    stage0rows: b.stage0.enemylist.length,
    stage1rows: b.stage1.enemylist.length,
    stage2rows: b.stage2.enemylist.length,
    bosses: {
      boss0: b.record.bossData.boss0.name,
      boss1: b.record.bossData.boss1.name,
      boss2: b.record.bossData.boss2.name,
    },
    gold: GOLD_2028,
    enemies: Object.keys(b.record.enemyData).length,
  };
}

export async function apply(
  record: Json,
  { force = false } = {},
): Promise<string> {
  const path = `levels/${LEVEL}`;
  const { value, etag } = await getWithEtag<Json>(path, { timeoutMs: 120_000 });
  if (value != null) {
    if (!force) {
      throw new Error(
        `${dbPath(path)} already holds a level; --force replaces it`,
      );
    }
    if (typeof value.gameId === "string") record.gameId = value.gameId;
  }
  await put(path, { ...record, savedAt: { ".sv": "timestamp" } }, {
    ifMatch: etag,
    timeoutMs: 180_000,
  });
  return dbPath(path);
}

if (import.meta.main) {
  const args = parseArgs(Deno.args, {
    boolean: ["apply", "revert", "force", "serve"],
    string: ["out", "port"],
    default: { port: "8826" },
  });
  const build = await buildLevel();
  console.log(JSON.stringify(summary(build), null, 2));
  if (args.out) {
    const outPath = args.out.startsWith("/")
      ? args.out
      : `${Deno.cwd()}/${args.out}`;
    await Deno.mkdir(outPath.slice(0, outPath.lastIndexOf("/")), {
      recursive: true,
    });
    await Deno.writeTextFile(
      outPath,
      JSON.stringify({ ...build.record, savedAt: Date.now() }),
    );
    console.log(`wrote ${args.out}`);
  }
  if (args.apply) {
    console.log(`written: ${await apply(build.record, { force: args.force })}`);
  } else if (args.serve) {
    const { startServer } = await import(
      "../../packages/shmup-harbor/tools/sav-profiler/lib/web.ts"
    );
    const server = startServer(build.record, { port: Number(args.port) });
    console.log(`playing on ${server.url}/games/2028-ai`);
  } else if (!args.out) {
    console.log("nothing written (--out writes the record, --serve plays it)");
  }
}
