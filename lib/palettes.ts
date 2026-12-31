// Palette data for /palettes: house-style tokens and 2028.Ai paint colors.
// The legend page, the JSON endpoints, palettes.js and palettes.css all
// read this module, so a value is written once.

export interface PaletteToken {
  role: string;
  hex: string;
  rgba?: string;
}

export interface Palette2028Color {
  name: string;
  hex: string;
  usage: string;
}

export type ShmupxThemeName = "xbox" | "xbox360" | "nintendo";

export type ShmupxTheme = Record<string, PaletteToken>;

export interface ShmupxPalettes {
  xbox: ShmupxTheme;
  xbox360: ShmupxTheme;
  nintendo: ShmupxTheme;
}

export interface Palettes {
  shmupx: ShmupxPalettes;
  "2028": Palette2028Color[];
}

interface TokenRow {
  name: string;
  role: string;
  xbox: string;
  xbox360: string;
  nintendo: string;
}

/** House-style tokens. Hex values match the style-guide TOKENS table, plus --select-hot. */
const HOUSE_ROWS: readonly TokenRow[] = [
  {
    name: "bg",
    role: "Page ground",
    xbox: "#000000",
    xbox360: "#000000",
    nintendo: "#0d0f1a",
  },
  {
    name: "shade",
    role: "Shadows and scrims",
    xbox: "#000000",
    xbox360: "#000000",
    nintendo: "#000000",
  },
  {
    name: "surface",
    role: "Panels, tiles",
    xbox: "#061a0b",
    xbox360: "#262f38",
    nintendo: "#0f1622",
  },
  {
    name: "surface-hi",
    role: "Raised panel, tile top",
    xbox: "#0e3a1a",
    xbox360: "#3a444e",
    nintendo: "#1f2a3c",
  },
  {
    name: "line",
    role: "Hairlines, panel edges",
    xbox: "rgba(140,255,110,.28)",
    xbox360: "rgba(214,225,235,.38)",
    nintendo: "rgba(213,213,216,.3)",
  },
  {
    name: "line-hi",
    role: "Focused edges, dividers",
    xbox: "rgba(140,255,110,.55)",
    xbox360: "#5c6b78",
    nintendo: "rgba(213,213,216,.5)",
  },
  {
    name: "ink",
    role: "Primary text",
    xbox: "#dfffc4",
    xbox360: "#eef2f5",
    nintendo: "#e9ecf1",
  },
  {
    name: "ink-dim",
    role: "Secondary text, hints",
    xbox: "rgba(220,255,180,.6)",
    xbox360: "#a9b4be",
    nintendo: "#8ba0c2",
  },
  {
    name: "ink-hi",
    role: "Text on dark fills",
    xbox: "#ffffff",
    xbox360: "#ffffff",
    nintendo: "#ffffff",
  },
  {
    name: "accent",
    role: "Brand, titles, tile names",
    xbox: "#9cff6b",
    xbox360: "#9cff6b",
    nintendo: "#e4000f",
  },
  {
    name: "accent-glow",
    role: "Glows, live dot",
    xbox: "#7cff4f",
    xbox360: "#7cff4f",
    nintendo: "#ff3b49",
  },
  {
    name: "accent-deep",
    role: "Deep fills, orbs",
    xbox: "#0e6a2b",
    xbox360: "#0e6a2b",
    nintendo: "#5a0e14",
  },
  {
    name: "select",
    role: "Current selection, primary button",
    xbox: "#f6ff4a",
    xbox360: "#9fd63f",
    nintendo: "#e4000f",
  },
  {
    name: "select-hot",
    role: "Hot selection, pressed",
    xbox: "#ffee5a",
    xbox360: "#c6f06a",
    nintendo: "#ff4554",
  },
  {
    name: "select-ink",
    role: "Text on the selection",
    xbox: "#0e0e02",
    xbox360: "#04120a",
    nintendo: "#ffffff",
  },
  {
    name: "ok",
    role: "Done, built",
    xbox: "#58e05f",
    xbox360: "#58e05f",
    nintendo: "#58e05f",
  },
  {
    name: "warn",
    role: "Running, attention",
    xbox: "#f59e0b",
    xbox360: "#f59e0b",
    nintendo: "#f59e0b",
  },
  {
    name: "error",
    role: "Failed, delete",
    xbox: "#ff5b66",
    xbox360: "#ff5b66",
    nintendo: "#ff5b66",
  },
  {
    name: "info",
    role: "Queued, links, status",
    xbox: "#49c2ff",
    xbox360: "#49c2ff",
    nintendo: "#49c2ff",
  },
  {
    name: "cabinet",
    role: "Nintendo only: cabinet gray",
    xbox: "",
    xbox360: "",
    nintendo: "#d5d5d8",
  },
  {
    name: "cabinet-dim",
    role: "Nintendo only: cabinet shadow",
    xbox: "",
    xbox360: "",
    nintendo: "#88848b",
  },
];

const PALETTE_2028: readonly Palette2028Color[] = [
  {
    name: "2028 gold",
    hex: "#ffd24a",
    usage: "HUD, title contest line, claim panel; also kyle level 3",
  },
  {
    name: "Contest yellow",
    hex: "#ffe600",
    usage: "Contest border, buttons",
  },
  { name: "Hot pink red", hex: "#ff2d55", usage: "Badges, glow" },
  { name: "Magenta", hex: "#ff3df2", usage: "Contest gradient" },
  { name: "Cyan", hex: "#00e5ff", usage: "Headings, gradient" },
  { name: "Deep purple", hex: "#3b0b8f", usage: "Rules heading" },
  { name: "Link blue", hex: "#7fd8ff", usage: "LINK labels" },
  { name: "Leaf green", hex: "#9be37f", usage: "Status text" },
  { name: "Gold alt", hex: "#ffd700", usage: "Score highlights" },
  { name: "Pure yellow", hex: "#ffff00", usage: "Highlight text" },
  { name: "Label gray", hex: "#888888", usage: "Dim labels" },
  { name: "Chip dark", hex: "#202020", usage: "Label chips" },
  { name: "HUD shadow", hex: "#484848", usage: "HUD drop shadow" },
  { name: "White", hex: "#ffffff", usage: "Primary light fill and type" },
  { name: "Black", hex: "#000000", usage: "Outlines, contest ground" },
];

function hexByte(n: number): string {
  return n.toString(16).padStart(2, "0");
}

function tokenFromCss(role: string, css: string): PaletteToken | null {
  if (!css) return null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css);
  if (hex) {
    const raw = hex[1].length === 3
      ? hex[1].split("").map((c) => c + c).join("")
      : hex[1];
    return { role, hex: `#${raw.toLowerCase()}` };
  }
  const rgba = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/i
    .exec(css);
  if (!rgba) throw new Error(`unreadable palette value: ${css}`);
  const r = Number(rgba[1]), g = Number(rgba[2]), b = Number(rgba[3]);
  return {
    role,
    hex: `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`,
    rgba: css,
  };
}

function themeOf(key: ShmupxThemeName): ShmupxTheme {
  const theme: ShmupxTheme = {};
  for (const row of HOUSE_ROWS) {
    const token = tokenFromCss(row.role, row[key]);
    if (token) theme[row.name] = token;
  }
  return theme;
}

/** House-style tokens per theme. */
export const shmupx: ShmupxPalettes = {
  xbox: themeOf("xbox"),
  xbox360: themeOf("xbox360"),
  nintendo: themeOf("nintendo"),
};

/** 2028.Ai paint colors. */
export const palette2028: Palette2028Color[] = [...PALETTE_2028];

/** Both palettes, the same object /palettes/all.json serves. */
export const palettes: Palettes = {
  shmupx,
  "2028": palette2028,
};

/** CSS value to paint or copy: rgba when the token has alpha, otherwise hex. */
export function tokenCss(token: PaletteToken): string {
  return token.rgba ?? token.hex;
}

export function shmupxJson(): string {
  return JSON.stringify(shmupx, null, 2) + "\n";
}

export function palette2028Json(): string {
  return JSON.stringify(palette2028, null, 2) + "\n";
}

export function allPalettesJson(): string {
  // "2028" is an integer index, so JSON.stringify would emit it before
  // "shmupx". Write the combined object in the documented order.
  const shmupxText = JSON.stringify(shmupx, null, 2).replaceAll("\n", "\n  ");
  const y2028Text = JSON.stringify(palette2028, null, 2).replaceAll(
    "\n",
    "\n  ",
  );
  return `{\n  "shmupx": ${shmupxText},\n  "2028": ${y2028Text}\n}\n`;
}

export function palettesJs(): string {
  return `// Generated from lib/palettes.ts — do not edit by hand.
export const shmupx = ${JSON.stringify(shmupx, null, 2)};
export const palette2028 = ${JSON.stringify(palette2028, null, 2)};
export const palettes = { shmupx, "2028": palette2028 };
export default palettes;
`;
}

export function palettesDts(): string {
  return `// Generated from lib/palettes.ts — do not edit by hand.
export interface PaletteToken {
  role: string;
  hex: string;
  rgba?: string;
}
export interface Palette2028Color {
  name: string;
  hex: string;
  usage: string;
}
export type ShmupxTheme = Record<string, PaletteToken>;
export interface ShmupxPalettes {
  xbox: ShmupxTheme;
  xbox360: ShmupxTheme;
  nintendo: ShmupxTheme;
}
export interface Palettes {
  shmupx: ShmupxPalettes;
  "2028": Palette2028Color[];
}
export declare const shmupx: ShmupxPalettes;
export declare const palette2028: Palette2028Color[];
export declare const palettes: Palettes;
export default palettes;
`;
}

function cssIdent(name: string): string {
  return name.replace(/[^a-zA-Z0-9-]/g, "-");
}

export function palettesCss(): string {
  const lines = [
    "/* Generated from lib/palettes.ts — do not edit by hand. */",
    ":root {",
  ];
  for (const theme of ["xbox", "xbox360", "nintendo"] as const) {
    for (const [name, token] of Object.entries(shmupx[theme])) {
      lines.push(`  --shmupx-${theme}-${name}: ${tokenCss(token)};`);
    }
  }
  for (const color of palette2028) {
    lines.push(
      `  --palette-2028-${cssIdent(color.name.toLowerCase())}: ${color.hex};`,
    );
  }
  lines.push("}", "");
  return lines.join("\n");
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "cache-control": "public, max-age=300",
};

const ROUTES: Record<string, { type: string; body: () => string }> = {
  "/palettes/shmupx.json": {
    type: "application/json; charset=utf-8",
    body: shmupxJson,
  },
  "/palettes/2028.json": {
    type: "application/json; charset=utf-8",
    body: palette2028Json,
  },
  "/palettes/all.json": {
    type: "application/json; charset=utf-8",
    body: allPalettesJson,
  },
  "/palettes/palettes.js": {
    type: "text/javascript; charset=utf-8",
    body: palettesJs,
  },
  "/palettes/palettes.d.ts": {
    type: "text/plain; charset=utf-8",
    body: palettesDts,
  },
  "/palettes/palettes.css": {
    type: "text/css; charset=utf-8",
    body: palettesCss,
  },
};

/** JSON, module, types and CSS for the palettes, with CORS, or null. */
export function paletteDataResponse(req: Request): Response | null {
  if (
    req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS"
  ) {
    return null;
  }
  const path = new URL(req.url).pathname;
  const route = ROUTES[path];
  if (!route) return null;
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  return new Response(req.method === "HEAD" ? null : route.body(), {
    status: 200,
    headers: { ...CORS, "content-type": route.type },
  });
}
