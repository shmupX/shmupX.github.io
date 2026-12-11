// deno-lint-ignore-file no-unused-vars -- one file of several joined into main.js; what is defined here is used by the files after it.
// codemonkey.games launcher, PS2 skin — palettes.
//
// This file and the others in skin/ run ON THE CONSOLE, inside AthenaEnv's
// QuickJS. They are plain scripts sharing one scope: the build concatenates
// them in file-name order into the disc's main.js (lib/skin.ts), so nothing
// here imports or exports.
//
// The colours are the launcher's house style (static/house-style.css), token
// for token, so a theme looks the same on the TV as it does in the browser.
// XBOX derives its greens from one hue (--h, the Glow color setting); XBOX 360
// and NINTENDO are fixed palettes.

const THEMES = [
  { id: "xbox", label: "XBOX" },
  { id: "xbox360", label: "XBOX 360" },
  { id: "nintendo", label: "NINTENDO" },
];

const DEFAULT_HUE = 130;

// CSS oklch() to 8-bit sRGB, clamped into gamut the way a browser does
// for these (all of the launcher's greens are in or near sRGB).
function oklchToRgb(L, C, hueDeg) {
  const h = (hueDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return lin.map((v) => {
    const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(c * 255)));
  });
}

function hex(h, alpha) {
  const n = parseInt(h.slice(1), 16);
  return [
    (n >> 16) & 255,
    (n >> 8) & 255,
    n & 255,
    alpha === undefined ? 1 : alpha,
  ];
}

function ok(L, C, hue, alpha) {
  const rgb = oklchToRgb(L, C, hue);
  return [rgb[0], rgb[1], rgb[2], alpha === undefined ? 1 : alpha];
}

// The tokens as [r, g, b, alpha 0..1]. Names follow house-style.css.
function themeTokens(themeId, hue) {
  const h = typeof hue === "number" ? hue : DEFAULT_HUE;
  const fixed = {
    shade: hex("#000000"),
    inkHi: hex("#ffffff"),
    ok: hex("#58e05f"),
    warn: hex("#f59e0b"),
    error: hex("#ff5b66"),
    info: hex("#49c2ff"),
  };
  if (themeId === "xbox360") {
    return Object.assign(fixed, {
      bg: hex("#000000"),
      surface: hex("#262f38"),
      surfaceHi: hex("#3a444e"),
      line: [214, 225, 235, 0.38],
      lineHi: hex("#5c6b78"),
      ink: hex("#eef2f5"),
      inkDim: hex("#a9b4be"),
      accent: hex("#9cff6b"),
      accentGlow: hex("#7cff4f"),
      accentDeep: hex("#0e6a2b"),
      select: hex("#9fd63f"),
      selectHot: hex("#c6f06a"),
      selectInk: hex("#04120a"),
    });
  }
  if (themeId === "nintendo") {
    return Object.assign(fixed, {
      bg: hex("#0d0f1a"),
      surface: hex("#0f1622"),
      surfaceHi: hex("#1f2a3c"),
      line: [213, 213, 216, 0.3],
      lineHi: [213, 213, 216, 0.5],
      ink: hex("#e9ecf1"),
      inkDim: hex("#8ba0c2"),
      accent: hex("#e4000f"),
      accentGlow: hex("#ff3b49"),
      accentDeep: hex("#5a0e14"),
      select: hex("#e4000f"),
      selectHot: hex("#ff4554"),
      selectInk: hex("#ffffff"),
      cabinet: hex("#d5d5d8"),
      cabinetDim: hex("#88848b"),
    });
  }
  // XBOX, the default.
  return Object.assign(fixed, {
    bg: hex("#000000"),
    surface: ok(0.196, 0.04, h + 20),
    surfaceHi: ok(0.309, 0.074, h + 19),
    line: ok(0.78, 0.22, h, 0.28),
    lineHi: ok(0.78, 0.22, h, 0.55),
    ink: ok(0.962, 0.084, h + 1),
    inkDim: ok(0.962, 0.084, h + 1, 0.6),
    accent: ok(0.86, 0.22, h),
    accentGlow: ok(0.78, 0.26, h),
    accentDeep: ok(0.4, 0.18, h),
    select: hex("#f6ff4a"),
    selectHot: hex("#ffee5a"),
    selectInk: hex("#0e0e02"),
  });
}

// AthenaEnv colours: alpha runs 0..128, where 128 is opaque (the GS's scale).
function toColor(token, alphaScale) {
  const a = token[3] * (alphaScale === undefined ? 1 : alphaScale);
  return Color.new(
    token[0],
    token[1],
    token[2],
    Math.max(0, Math.min(128, Math.round(a * 128))),
  );
}

// Every token as a ready AthenaEnv colour, plus `fade(name, alpha)` for the
// odd translucent one. Built once per theme change, not per frame.
function buildPalette(themeId, hue) {
  const tokens = themeTokens(themeId, hue);
  const pal = { id: themeId, tokens: tokens };
  for (const name in tokens) pal[name] = toColor(tokens[name]);
  pal.fade = (name, alpha) => toColor(tokens[name], alpha);
  return pal;
}
