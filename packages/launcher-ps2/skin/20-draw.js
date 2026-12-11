// deno-lint-ignore-file no-unused-vars -- one file of several joined into main.js; what is defined here is used by the files after it.
// codemonkey.games launcher, PS2 skin — drawing.
//
// The launcher's two faces: Orbitron for titles and names, Share Tech Mono for
// everything else (house-style.css). AthenaEnv draws a TrueType face at about
// 21 pixels to the em at scale 1 (measured for the game export in PCSX2), so
// the sizes below are the launcher's type scale at the TV's 640x448.

const TYPE = {
  micro: 0.48,
  small: 0.58,
  body: 0.7,
  head: 0.85,
  title: 1.05,
};

let FONT_DISPLAY = null;
let FONT_MONO = null;

function loadFace(path) {
  try {
    return new Font(path);
  } catch (_) {
    try {
      return new Font("default");
    } catch (_e) {
      return null;
    }
  }
}

function loadFonts() {
  FONT_DISPLAY = loadFace("fonts/orbitron.ttf");
  FONT_MONO = loadFace("fonts/sharetechmono.ttf");
  if (!FONT_MONO) FONT_MONO = FONT_DISPLAY;
  if (!FONT_DISPLAY) FONT_DISPLAY = FONT_MONO;
}

function textWidth(font, str, scale) {
  if (!font) return 0;
  font.scale = scale;
  try {
    const size = font.getTextSize(str);
    return size && typeof size.width === "number"
      ? size.width
      : str.length * 10 * scale;
  } catch (_) {
    return str.length * 10 * scale;
  }
}

// align: "left" (default), "right" (x is the right edge) or "center".
function text(font, x, y, str, color, scale, align) {
  if (!font || str === undefined || str === null) return;
  const s = String(str);
  let at = x;
  if (align === "right") at = x - textWidth(font, s, scale);
  else if (align === "center") at = x - textWidth(font, s, scale) / 2;
  font.scale = scale;
  font.color = color;
  font.print(Math.round(at), Math.round(y), s);
}

// Cut a string to fit `maxW`, ending in "..".
function clip(font, str, scale, maxW) {
  const s = String(str || "");
  if (textWidth(font, s, scale) <= maxW) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (textWidth(font, s.slice(0, mid) + "..", scale) <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return s.slice(0, lo) + "..";
}

// Word-wrap into at most `maxLines` lines.
function wrap(font, str, scale, maxW, maxLines) {
  const words = String(str || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? line + " " + word : word;
    if (textWidth(font, next, scale) <= maxW || !line) {
      line = next;
    } else {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.length) {
    lines[maxLines - 1] = clip(font, lines[maxLines - 1], scale, maxW);
  }
  return lines;
}

function rect(x, y, w, h, color) {
  if (w <= 0 || h <= 0) return;
  Draw.rect(Math.round(x), Math.round(y), Math.round(w), Math.round(h), color);
}

function outline(x, y, w, h, color) {
  rect(x, y, w, 1, color);
  rect(x, y + h - 1, w, 1, color);
  rect(x, y, 1, h, color);
  rect(x + w - 1, y, 1, h, color);
}

function circle(x, y, r, color, filled) {
  Draw.circle(Math.round(x), Math.round(y), Math.round(r), color, !!filled);
}

function line(x1, y1, x2, y2, color) {
  Draw.line(
    Math.round(x1),
    Math.round(y1),
    Math.round(x2),
    Math.round(y2),
    color,
  );
}

// The pad's face buttons drawn as shapes, since neither face carries the
// glyphs: the uLaunchELF way of labelling a hint bar.
function buttonGlyph(kind, x, y, r, color) {
  switch (kind) {
    case "cross":
      line(x - r, y - r, x + r, y + r, color);
      line(x - r, y + r, x + r, y - r, color);
      break;
    case "circle":
      circle(x, y, r, color, false);
      break;
    case "square":
      outline(x - r, y - r, r * 2 + 1, r * 2 + 1, color);
      break;
    case "triangle":
      line(x, y - r, x - r, y + r, color);
      line(x, y - r, x + r, y + r, color);
      line(x - r, y + r, x + r, y + r, color);
      break;
    default: {
      // Shoulder and stick buttons: the name in a small box.
      const w = textWidth(FONT_MONO, kind, TYPE.micro) + 6;
      outline(x - w / 2, y - r - 1, w, r * 2 + 3, color);
      text(FONT_MONO, x, y - r, kind, color, TYPE.micro, "center");
    }
  }
}

// Images are loaded when first drawn and kept, a few at a time: a 96x128
// icon is 48 KB of the GS's 4 MB, and the console has a frame buffer to keep.
const IMAGE_CACHE = [];
const IMAGE_CACHE_MAX = 6;

function image(path) {
  if (!path) return null;
  for (const entry of IMAGE_CACHE) {
    if (entry.path === path) return entry.img;
  }
  let img = null;
  if (fileExists(path)) {
    try {
      img = new Image(path);
    } catch (_) {
      img = null;
    }
  }
  IMAGE_CACHE.unshift({ path: path, img: img });
  while (IMAGE_CACHE.length > IMAGE_CACHE_MAX) {
    const old = IMAGE_CACHE.pop();
    try {
      if (old.img && old.img.free) old.img.free();
    } catch (_) { /* already gone */ }
  }
  return img;
}

function drawImageFit(img, cx, cy, boxW, boxH) {
  if (!img) return false;
  const w = img.width || boxW;
  const h = img.height || boxH;
  const scale = Math.min(boxW / w, boxH / h, 2);
  const dw = Math.round(w * scale);
  const dh = Math.round(h * scale);
  img.width = dw;
  img.height = dh;
  img.draw(Math.round(cx - dw / 2), Math.round(cy - dh / 2));
  img.width = w;
  img.height = h;
  return true;
}
