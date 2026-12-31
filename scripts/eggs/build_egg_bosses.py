#!/usr/bin/env python3
"""The title screen's two secret bosses, Burnout and Ugly Sister.

Both are cut from the player's own art, not drawn here:

- **Burnout**: a crying flame hovering over a man in a green suit, from
  scripts/eggs/art/burnout.png (keyed out of the picture it was sent as; see
  --key below). He flies the runtime's boss-0 routine, the Pyramid's, so his
  frames are its stances: idle (the flame flickers), attack (it flares),
  shoot (it cries) and warp (he gutters out). He weeps tears straight down
  and throws rings of embers.
- **Ugly Sister**: the horned grinner of 2028.Ai's title descent, from her
  four frames in static/games/2028-ai/assets/img/ugly-sister. She flies the
  boss-4 routine, Fang's: idle (the grin, her hearts bobbing), charge (the
  eye beam into a heart), shoot (the heart blast, then the lunge). Her gold
  stream is her beam; she fires hearts at the ship and rings of gold.

Each has a danger balloon, as Daltonius has: I QUIT!! and RUDE!!.

    python3 scripts/eggs/build_egg_bosses.py [out_dir]

writes the packed sheet and its frame map, with both bosses' records beside
the frames (`bosses`), into static/games/2028-ai/assets: img/egg_bosses.png
and egg_bosses.json, where the runtime's title scene loads them (EGG_* in
game.bundle.js). With out_dir, everything goes there instead, plus every
frame as its own PNG. Needs numpy and Pillow; deterministic.

    python3 scripts/eggs/build_egg_bosses.py --key picture.jpg

rebuilds art/burnout.png from the picture: it finds the art's pixel grid,
reads one colour per pixel, and keys out the flat grey behind him.
"""

import json
import math
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
# Daltonius's drawing primitives for the balloons, without leaving a
# __pycache__ beside them.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(HERE, "..", "gs"))
from draw_daltonius import Canvas, FILL, edge, ellipse, polygon, shift  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
ASSETS = os.path.join(ROOT, "static", "games", "2028-ai", "assets")
BURNOUT_ART = os.path.join(HERE, "art", "burnout.png")
SISTER_ART = os.path.join(ASSETS, "img", "ugly-sister", "uglySister{}.png")

SHADE = (198, 202, 212, 255)


# --- keying the picture -----------------------------------------------------

def key_picture(path, out=BURNOUT_ART):
    """art/burnout.png from the picture he came as: a phone capture of the
    sprite, scaled up and saved as a JPEG over flat grey. The flame is drawn
    at twice the body's resolution, so the grid read is the flame's; each of
    the body's pixels comes out as a 2x2 block."""
    a = np.asarray(Image.open(path).convert("RGB")).astype(np.float32)
    lum = a.mean(-1)

    def period(axis):
        g = np.abs(np.diff(lum, axis=axis)).sum(axis=1 - axis)
        g = g - g.mean()
        f = np.abs(np.fft.rfft(g, n=8192))
        freqs = np.fft.rfftfreq(8192)
        band = (freqs > 1 / 80) & (freqs < 1 / 8)
        return 1 / freqs[np.argmax(f * band)]

    # The strongest period is the body's; the flame's is half of it.
    pitch = (period(0) + period(1)) / 4

    def phase(axis):
        g = np.abs(np.diff(lum, axis=axis)).sum(axis=1 - axis)
        best = (-1.0, 0.0)
        for ph in np.arange(0, pitch, 0.25):
            pos = np.arange(ph, len(g), pitch).astype(int)
            best = max(best, (float(g[pos].sum()), float(ph)))
        return best[1]

    px, py = phase(1), phase(0)
    xs = np.arange(px + pitch / 2, a.shape[1], pitch)
    ys = np.arange(py + pitch / 2, a.shape[0], pitch)
    grid = np.zeros((len(ys), len(xs), 3), np.uint8)
    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            yy, xx = int(y), int(x)
            win = a[max(0, yy - 3):yy + 4, max(0, xx - 3):xx + 4].reshape(-1, 3)
            grid[j, i] = np.median(win, axis=0)
    g = grid.astype(int)
    bg = np.median(g[:3, :3].reshape(-1, 3), axis=0)
    near = np.abs(g - bg).sum(-1) <= 24
    grey = (np.ptp(g, axis=-1) < 5)
    alpha = np.where(near & grey, 0, 255).astype(np.uint8)
    # A lone speck left by the JPEG is not his.
    m = alpha > 0
    nb = sum(np.roll(np.roll(m, dy, 0), dx, 1)
             for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)
    alpha[m & (nb <= 1)] = 0
    ys_, xs_ = np.nonzero(alpha)
    img = Image.fromarray(np.dstack([grid, alpha]), "RGBA")
    img = img.crop((xs_.min(), ys_.min(), xs_.max() + 1, ys_.max() + 1))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    img.save(out, optimize=True)
    print(f"keyed {path} at a {pitch:.2f}px grid to {out}, {img.width}x{img.height}")


# --- Burnout ----------------------------------------------------------------

B_SCALE = 2
FLAME_ROWS = 48          # the flame is rows 0..47 of his art; the man below
FLAME_CX = 24            # the flame's axis
EYES = ((21, 38), (27, 38))  # under each eye, where a tear starts
TEAR = (24, 104, 220, 255)
TEAR_LT = (120, 186, 252, 255)
TEAR_HI = (236, 246, 255, 255)
FLAME = (236, 200, 24, 255)
FLAME_LT = (252, 248, 104, 255)
FLAME_HOT = (255, 255, 214, 255)
FLAME_DK = (92, 88, 20, 255)
SUIT = (12, 64, 24, 255)


def burnout_art():
    a = np.asarray(Image.open(BURNOUT_ART).convert("RGBA")).copy()
    # His art ends at his feet; a lone pixel under them is the picture's.
    rows = np.nonzero((a[..., 3] > 0).sum(1) > 1)[0]
    return a[:rows.max() + 1]


def flicker(a, phase, amp=1.6):
    """The flame sways: each row of it slides sideways, the tips most, its
    base and his face not at all."""
    out = a.copy()
    out[:FLAME_ROWS] = 0
    for y in range(FLAME_ROWS):
        k = max(0.0, 1 - y / 30)
        dx = int(round(math.sin(y * 0.55 + phase) * amp * k))
        out[y] = np.roll(a[y], dx, axis=0)
        if dx > 0:
            out[y, :dx] = 0
        elif dx < 0:
            out[y, dx:] = 0
    return out


def flare(a, amount):
    """The flame flares: wider, and hotter towards white."""
    out = a.copy()
    flame = a[:FLAME_ROWS]
    w = flame.shape[1]
    wide = np.zeros_like(flame)
    s = 1 + 0.16 * amount
    for x in range(w):
        src = int(round(FLAME_CX + (x - FLAME_CX) / s))
        if 0 <= src < w:
            wide[:, x] = flame[:, src]
    rgb = wide[..., :3].astype(float)
    on = wide[..., 3] > 0
    yellow = on & (rgb[..., 0] > 150) & (rgb[..., 1] > 150)
    hot = np.array(FLAME_HOT[:3], float)
    t = 0.18 + 0.12 * amount
    rgb[yellow] = rgb[yellow] * (1 - t) + hot * t
    wide[..., :3] = rgb.astype(np.uint8)
    out[:FLAME_ROWS] = wide
    return out


def cry(a, length):
    """Tears run from both eyes down the flame."""
    out = a.copy()
    for ex, ey in EYES:
        for k in range(length):
            y = ey + k
            if y >= FLAME_ROWS - 1:
                break
            out[y, ex] = TEAR_LT if k == 0 else TEAR
            if k % 3 == 1:
                out[y, ex - 1] = TEAR_HI
    return out


def warp(a, keep):
    """He gutters out: a dither of his pixels, washed towards the tears'
    blue."""
    out = a.copy()
    h, w = a.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    mask = keep(xx, yy)
    out[~mask] = 0
    rgb = out[..., :3].astype(float)
    rgb = rgb * 0.55 + np.array(TEAR_LT[:3], float) * 0.45
    out[..., :3] = rgb.astype(np.uint8)
    return out


def big(a, scale=B_SCALE):
    img = Image.fromarray(a, "RGBA")
    return img.resize((img.width * scale, img.height * scale), Image.NEAREST)


def burnout_frames():
    a = burnout_art()
    return {
        "idle0": big(a),
        "idle1": big(flicker(a, 1.4)),
        "attack0": big(flicker(flare(a, 1.0), 2.6)),
        "attack1": big(flicker(flare(a, 1.6), 4.0)),
        "shoot0": big(flicker(cry(a, 5), 0.6)),
        "shoot1": big(flicker(cry(a, 8), 2.2)),
        "warp0": big(warp(a, lambda x, y: (x + y) % 2 == 0)),
        "warp1": big(warp(a, lambda x, y: (x % 2 == 0) & (y % 2 == 0))),
    }


def pixels(rows, palette, scale=B_SCALE):
    h, w = len(rows), len(rows[0])
    a = np.zeros((h, w, 4), np.uint8)
    for y, line in enumerate(rows):
        for x, ch in enumerate(line):
            if ch != ".":
                a[y, x] = palette[ch]
    return big(a, scale)


TEAR_ROWS = [
    ["..o..", ".oLo.", ".oLo.", "oLHLo", "oLLLo", ".ooo."],
    ["..o..", ".oLo.", "oLHLo", "oLLLo", "oLLLo", ".ooo."],
]
EMBER_ROWS = [
    [".dd.", "dYHd", "dYYd", ".dd."],
    ["..d.", ".dYd", "dHYd", ".dd."],
]


def burnout_bullets():
    tear = {"o": TEAR, "L": TEAR_LT, "H": TEAR_HI}
    ember = {"d": FLAME_DK, "Y": FLAME, "H": FLAME_LT}
    out = {}
    for k in range(2):
        out[f"tear{k}"] = pixels(TEAR_ROWS[k], tear)
        out[f"ember{k}"] = pixels(EMBER_ROWS[k], ember)
    return out


# --- Ugly Sister ------------------------------------------------------------

S_SCALE = 0.42           # her title's scale (title/ugly-sister.js SCALE)
FEET = 358               # her feet end here in every frame; the stream below


def sister_src(i):
    return np.asarray(Image.open(SISTER_ART.format(i)).convert("RGBA")).copy()


def gold_mask(a):
    r, g, b = (a[..., i].astype(int) for i in range(3))
    return (a[..., 3] > 40) & (r > 150) & (g > 110) & (b < 120) & (r - b > 90)


def feet_centre(a):
    """Where she stands: the middle of her feet, the gold left out."""
    band = (a[FEET - 22:FEET - 6, :, 3] > 40) & ~gold_mask(a[FEET - 22:FEET - 6])
    xs = np.nonzero(band.any(0))[0]
    return (xs.min() + xs.max()) / 2


def components(mask):
    """4-connected labels of a boolean mask."""
    h, w = mask.shape
    labels = np.zeros((h, w), np.int32)
    n = 0
    for y0, x0 in zip(*np.nonzero(mask)):
        if labels[y0, x0]:
            continue
        n += 1
        stack = [(y0, x0)]
        labels[y0, x0] = n
        while stack:
            y, x = stack.pop()
            for yy, xx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not labels[yy, xx]:
                    labels[yy, xx] = n
                    stack.append((yy, xx))
    return labels, n


def bob_hearts(a, dy):
    """Her floating hearts, everything not joined to her, risen by dy."""
    labels, n = components(a[..., 3] > 8)
    sizes = np.bincount(labels.ravel())
    sizes[0] = 0
    main = np.argmax(sizes)
    # The hearts float beside her horns; specks lower down stay put.
    low = np.unique(labels[170:])
    hearts = [k for k in range(1, n + 1) if k != main and k not in low]
    loose = np.isin(labels, hearts)
    out = a.copy()
    out[loose] = 0
    ys, xs = np.nonzero(loose)
    keep = ys - dy >= 0
    out[ys[keep] - dy, xs[keep]] = a[ys[keep], xs[keep]]
    return out


def glow(a, amount):
    """The heart she charges, brighter."""
    out = a.copy()
    rgb = out[..., :3].astype(float)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    pink = (out[..., 3] > 40) & (r > 190) & (b > 110) & (g < 170)
    rgb[pink] = rgb[pink] * (1 - amount) + 255 * amount
    out[..., :3] = rgb.astype(np.uint8)
    return out


def cut_at_feet(a):
    """Her, without the stream below her feet; gold running past them fades
    out over the last rows rather than stopping on a line."""
    out = np.zeros((FEET,) + a.shape[1:], np.uint8)
    out[:min(FEET, a.shape[0])] = a[:FEET]
    gold = gold_mask(out)
    for k in range(24):
        y = FEET - 24 + k
        fade = 1 - (k + 1) / 25
        row = gold[y]
        out[y, row, 3] = (out[y, row, 3] * fade).astype(np.uint8)
    return out


def shrink(a, scale):
    """Downscale with premultiplied alpha, so her glow keeps its colour."""
    f = a.astype(np.float32) / 255
    f[..., :3] *= f[..., 3:4]
    h, w = a.shape[:2]
    size = (max(1, round(w * scale)), max(1, round(h * scale)))
    chans = [np.asarray(Image.fromarray(f[..., c]).resize(size, Image.LANCZOS)) for c in range(4)]
    out = np.clip(np.dstack(chans), 0, 1)
    al = out[..., 3:4]
    rgb = np.where(al > 1e-4, out[..., :3] / np.maximum(al, 1e-4), 0)
    res = np.dstack([np.clip(rgb, 0, 1), al]) * 255
    return np.round(res).astype(np.uint8)


def sister_frames():
    srcs = [cut_at_feet(sister_src(i)) for i in range(4)]
    poses = {
        "idle0": srcs[0],
        "idle1": bob_hearts(srcs[0], 9),
        "charge0": srcs[1],
        "charge1": glow(srcs[1], 0.3),
        "shoot0": srcs[2],
        "shoot1": srcs[3],
    }
    which = {"idle0": 0, "idle1": 0, "charge0": 1, "charge1": 1, "shoot0": 2, "shoot1": 3}
    centres = [feet_centre(sister_src(i)) for i in range(4)]
    # One canvas for every pose, her feet at the same place in each, so a
    # stance change never jumps her and her box is the same from frame to
    # frame.
    left = right = 0.0
    for name, a in poses.items():
        xs = np.nonzero((a[..., 3] > 8).any(0))[0]
        c = centres[which[name]]
        left = max(left, c - xs.min())
        right = max(right, xs.max() + 1 - c)
    width = int(math.ceil(left + right))
    out = {}
    for name, a in poses.items():
        c = centres[which[name]]
        canvas = np.zeros((FEET, width, 4), np.uint8)
        ox = int(round(left - c))
        x0, x1 = max(0, -ox), min(a.shape[1], width - ox)
        canvas[:, ox + x0:ox + x1] = a[:, x0:x1]
        out[name] = Image.fromarray(shrink(canvas, S_SCALE), "RGBA")
    return out


HEART_ROWS = [
    [".oo...oo.", "oLLo.oPPo", "oLHPoPPPo", "oPPPPPPPo", ".oPPPPPo.", "..oPPPo..", "...oPo...", "....o...."],
    [".oo...oo.", "oHLo.oLPo", "oHHPoPPPo", "oLPPPPPPo", ".oPPPPPo.", "..oPPPo..", "...oPo...", "....o...."],
]


def sister_bullets():
    a0 = sister_src(0)
    out = {}
    # Her gold stream, turned on its side: the routine turns a beam to the
    # way it flies, and the drop at its end leads.
    stream = a0[FEET:, 108:192]
    stream = shrink(stream, S_SCALE)
    img = Image.fromarray(stream, "RGBA").rotate(90, expand=True)
    out["stream0"] = img
    # The same stream mirrored across its length: it shimmers in flight.
    out["stream1"] = img.transpose(Image.FLIP_TOP_BOTTOM)
    pal = {"o": (150, 10, 40, 255), "P": (236, 44, 96, 255), "L": (255, 140, 182, 255), "H": (255, 224, 236, 255)}
    for k in range(2):
        out[f"heart{k}"] = pixels(HEART_ROWS[k], pal, 2)
    # The drop at the stream's end, for her rings of gold.
    drop = a0[455:533, 108:190]
    out["gold0"] = Image.fromarray(shrink(drop, 0.24), "RGBA")
    out["gold1"] = Image.fromarray(shrink(glow_gold(drop), 0.24), "RGBA")
    return out


def glow_gold(a):
    out = a.copy()
    rgb = out[..., :3].astype(float)
    rgb = rgb * 0.7 + np.array([255, 250, 200], float) * 0.3
    out[..., :3] = rgb.astype(np.uint8)
    return out


# --- the balloons -----------------------------------------------------------

# A narrow bold face, as Daltonius's "Fired!!!" is set: 4x7, each pixel
# doubled sideways.
LETTERS = {
    "D": ["XXX.", "X..X", "X..X", "X..X", "X..X", "X..X", "XXX."],
    "E": ["XXXX", "X...", "X...", "XXX.", "X...", "X...", "XXXX"],
    "I": ["XXX", ".X.", ".X.", ".X.", ".X.", ".X.", "XXX"],
    "Q": [".XX.", "X..X", "X..X", "X..X", "X.XX", "X..X", ".XXX"],
    "R": ["XXX.", "X..X", "X..X", "XXX.", "X.X.", "X..X", "X..X"],
    "T": ["XXX", ".X.", ".X.", ".X.", ".X.", ".X.", ".X."],
    "U": ["X..X", "X..X", "X..X", "X..X", "X..X", "X..X", ".XX."],
    "!": ["X", "X", "X", "X", "X", ".", "X"],
    " ": [".", ".", ".", ".", ".", ".", "."],
}


def blob(c, mask, fill, line, shade):
    """A solid part: fill, a bottom-right shade rim, a marker outline."""
    c.put(mask, fill)
    c.put(mask & ~shift(mask, -2, -2), shade)
    c.put(edge(mask), line)


def balloon(word, ink, hot, frame):
    c = Canvas(60, 42)
    body = ellipse(c, 34.5, 17.5, 24.5, 15.5) | ellipse(c, 43.5, 25.0, 12.0, 9.0)
    tail = polygon(c, [(13, 21), (23, 28), (1, 41)])
    shape = body | tail
    blob(c, shape, FILL, ink, SHADE)
    c.put(edge(body) & tail & ~edge(tail), FILL)
    width = sum(len(LETTERS[ch][0]) + 2 for ch in word) - 1
    x = int(round(35 - width / 2))
    y = 13 - (1 if frame == 2 else 0)
    color = hot if frame == 1 else ink
    for ch in word:
        g = LETTERS[ch]
        for gy, line in enumerate(g):
            for gx, on in enumerate(line):
                if on == "X":
                    c.dot(x + gx, y + gy, color)
                    c.dot(x + gx + 1, y + gy, color)
        x += len(g[0]) + 2
    return c.image()


# --- the sheet --------------------------------------------------------------

def frames():
    out = {}
    for name, im in burnout_frames().items():
        out[f"egg_burnout_{name}"] = im
    for name, im in burnout_bullets().items():
        out[f"egg_burnout_{name}"] = im
    for k in range(3):
        out[f"egg_burnout_quit{k}"] = balloon("I QUIT!!", SUIT, (240, 150, 20, 255), k)
    for name, im in sister_frames().items():
        out[f"egg_uglySister_{name}"] = im
    for name, im in sister_bullets().items():
        out[f"egg_uglySister_{name}"] = im
    for k in range(3):
        out[f"egg_uglySister_rude{k}"] = balloon("RUDE!!", (150, 10, 40, 255), (255, 60, 130, 255), k)
    return out


def pack(imgs, width=1024, pad=1):
    """Shelf-pack the frames, tallest first, into one sheet."""
    order = sorted(imgs, key=lambda n: (-imgs[n].height, n))
    x = y = shelf = 0
    rects = {}
    for n in order:
        w, h = imgs[n].size
        if x + w + pad > width:
            x, y, shelf = 0, y + shelf + pad, 0
        rects[n] = (x, y, w, h)
        x += w + pad
        shelf = max(shelf, h)
    height = y + shelf
    sheet = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    for n, (x, y, w, h) in rects.items():
        sheet.alpha_composite(imgs[n], (x, y))
    return sheet, rects


def records():
    def seq(prefix, names):
        return [f"egg_{prefix}_{n}" for n in names]
    return {
        "burnout": {
            "name": "Burnout",
            "title": "BURNOUT",
            "attackPattern": "boss0",
            "hp": 3000,
            "score": 9000,
            "interval": 160,
            "spgage": 30,
            "shadowOffsetY": 8,
            "shadowReverse": True,
            "anim": {
                "idle": seq("burnout", ["idle0", "idle1"]),
                "attack": seq("burnout", ["attack0", "attack1"]),
                "shoot": seq("burnout", ["shoot0", "shoot1"]),
                "warp": seq("burnout", ["warp0", "warp1"]),
            },
            "bulletDataA": {"damage": 1, "hp": 5, "score": 100, "speed": 2.2, "spgage": 5,
                            "texture": seq("burnout", ["tear0", "tear1"])},
            "bulletDataB": {"damage": 1, "hp": 5, "score": 100, "speed": 1.4, "spgage": 3,
                            "texture": seq("burnout", ["ember0", "ember1"])},
            "dangerBalloon": {"frames": seq("burnout", ["quit0", "quit1", "quit2"]), "x": 62, "y": 34},
            # The stances he shows on a title: idling, moving, haunting it,
            # and squaring up to challenge; his name in that colour.
            "egg": {"idle": "idle", "move": "idle", "ghost": "warp", "challenge": "attack", "color": "#ffd23a"},
        },
        "uglySister": {
            "name": "Ugly Sister",
            "title": "UGLY SISTER",
            "attackPattern": "boss4",
            "hp": 3200,
            "score": 9500,
            "interval": 200,
            "spgage": 30,
            "shadowOffsetY": 10,
            "shadowReverse": True,
            "anim": {
                "idle": seq("uglySister", ["idle0", "idle1"]),
                "wait": seq("uglySister", ["idle1", "idle0"]),
                "charge": seq("uglySister", ["charge0", "charge1"]),
                "shoot": seq("uglySister", ["shoot0", "shoot1"]),
            },
            "bulletDataA": {"damage": 1, "hp": 30, "score": 300, "speed": 2.4, "spgage": 5,
                            "texture": seq("uglySister", ["stream0", "stream1"])},
            "bulletDataB": {"damage": 1, "hp": 5, "score": 100, "speed": 1.9, "spgage": 5,
                            "texture": seq("uglySister", ["heart0", "heart1"])},
            "bulletDataC": {"damage": 1, "hp": 5, "score": 100, "speed": 1.6, "spgage": 5,
                            "texture": seq("uglySister", ["gold0", "gold1"])},
            "dangerBalloon": {"frames": seq("uglySister", ["rude0", "rude1", "rude2"]), "x": 92, "y": 30},
            "egg": {"idle": "idle", "move": "wait", "ghost": "charge", "challenge": "shoot", "color": "#ff5f9e"},
        },
    }


def main():
    if len(sys.argv) > 2 and sys.argv[1] == "--key":
        key_picture(sys.argv[2])
        return
    out = sys.argv[1] if len(sys.argv) > 1 else None
    imgs = frames()
    sheet, rects = pack(imgs)
    data = {
        "frames": {n: {"frame": {"x": x, "y": y, "w": w, "h": h}, "rotated": False, "trimmed": False,
                       "spriteSourceSize": {"x": 0, "y": 0, "w": w, "h": h}, "sourceSize": {"w": w, "h": h}}
                   for n, (x, y, w, h) in sorted(rects.items())},
        "meta": {"app": "scripts/eggs/build_egg_bosses.py", "image": "img/egg_bosses.png",
                 "size": {"w": sheet.width, "h": sheet.height}, "scale": "1"},
        "bosses": records(),
    }
    if out:
        os.makedirs(out, exist_ok=True)
        for n, im in imgs.items():
            im.save(os.path.join(out, n + ".png"))
        img_path = os.path.join(out, "egg_bosses.png")
        json_path = os.path.join(out, "egg_bosses.json")
    else:
        img_path = os.path.join(ASSETS, "img", "egg_bosses.png")
        json_path = os.path.join(ASSETS, "egg_bosses.json")
    sheet.save(img_path, optimize=True)
    with open(json_path, "w") as f:
        json.dump(data, f, indent=1, sort_keys=True)
        f.write("\n")
    print(f"wrote {len(imgs)} frames, {sheet.width}x{sheet.height}, to {img_path} and {json_path}")


if __name__ == "__main__":
    main()
