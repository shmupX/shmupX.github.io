#!/usr/bin/env python3
"""The title screen's two secret bosses, Mainframe and Firewall.

Two originals in the style of gs's Daltonius (scripts/gs/draw_daltonius.py):
a whiteboard doodle redrawn as pixel art, one marker colour each, a soft
shade along the bottom-right of every solid part. They started from the two
fighters in the reference clip his death scene was matched to, a hulking
brute and a red-trousered martial artist, and are their own characters.

- **Mainframe**, in green marker: a hunched brute with a mainframe for a
  belly (two tape reels and a row of lights), a small angry head sunk
  between his shoulders, knuckles on the floor, purple drool. He flies the
  runtime's boss-4 routine, so his frames are its stances: idle, wait,
  charge and shoot. He fires a data beam, purple globs and a ring of binary.
- **Firewall**, in red marker: a martial artist in red trousers, a brick
  wall tattooed across his chest, flames for hair under a red headband. He
  flies Akuma's routine (`bossExtra`), so his frames are Akuma's stance set,
  as Daltonius's are: idle, shootA, shootB, syngoku, the two finishes, his
  back lettered 403. He throws fireballs and burning bricks.

Each has a danger balloon: ERROR!! and DENIED!.

    python3 scripts/eggs/draw_egg_bosses.py [out_dir]

writes the packed sheet and its frame map, with both bosses' records beside
the frames (`bosses`), into static/games/2028-ai/assets: img/egg_bosses.png
and egg_bosses.json, where the runtime's title scene loads them (EGG_BOSSES
in game.bundle.js). With out_dir, everything goes there instead, plus every
frame as its own PNG. Needs numpy and Pillow; deterministic.
"""

import json
import math
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
# Daltonius's drawing primitives, without leaving a __pycache__ beside them.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(HERE, "..", "gs"))
from draw_daltonius import (  # noqa: E402
    Canvas, ellipse, polygon, edge, shift, FILL, TOOTH, DROOL, DROOL_SH, DROOL_DK,
)

SHADE = (198, 202, 212, 255)

# Mainframe's green marker
G_INK = (18, 104, 56, 255)
G_DK = (8, 52, 28, 255)
G_LT = (78, 156, 104, 255)
G_FILL = (208, 238, 210, 255)   # his hide, green as the brute's
G_SHADE = (164, 208, 172, 255)
LED_ON = (120, 255, 150, 255)
LED_OFF = (60, 120, 80, 255)
BEAM = (150, 255, 170, 255)
BEAM_CORE = (240, 255, 240, 255)

# Firewall's red marker
R_INK = (160, 22, 30, 255)
R_DK = (84, 8, 14, 255)
R_LT = (214, 96, 88, 255)
TROUSER = (206, 36, 40, 255)
TROUSER_SH = (150, 20, 28, 255)
BELT = (30, 26, 30, 255)
FLAME = (246, 140, 34, 255)
FLAME_LT = (255, 214, 72, 255)
FLAME_DK = (196, 60, 24, 255)
BRICK = (214, 96, 88, 255)


def blob(c, mask, fill=G_FILL, line=G_INK, shade=G_SHADE):
    """A solid part: fill, a bottom-right shade rim, a marker outline."""
    c.put(mask, fill)
    if shade:
        c.put(mask & ~shift(mask, -2, -2), shade)
    c.put(edge(mask), line)
    return mask


def col(c, x):
    """Pixel column x. Canvas X and Y sample pixel centres (x + 0.5), so an
    exact == against a whole number never matches."""
    return (c.X >= x) & (c.X < x + 1)


def row(c, y):
    """Pixel row y; see col."""
    return (c.Y >= y) & (c.Y < y + 1)


def capsule(c, x0, y0, x1, y1, r):
    """A limb: every pixel within r of the segment from (x0, y0) to (x1, y1)."""
    dx, dy = x1 - x0, y1 - y0
    ll = dx * dx + dy * dy or 1.0
    t = np.clip(((c.X - x0) * dx + (c.Y - y0) * dy) / ll, 0, 1)
    px, py = x0 + t * dx, y0 + t * dy
    return (c.X - px) ** 2 + (c.Y - py) ** 2 <= r * r


def ghosted(img, offset, tint=(60, 90, 220)):
    """A warp's afterimage behind the pose, as Daltonius's syungoku has."""
    base = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ga = np.asarray(img).copy()
    ga[..., :3] = (ga[..., :3] * 0.4 + np.array(tint) * 0.6).astype(np.uint8)
    ga[..., 3] = (ga[..., 3] * 0.45).astype(np.uint8)
    base.alpha_composite(Image.fromarray(ga, "RGBA"), (offset, 0))
    base.alpha_composite(img)
    return base


def aura(c, colors):
    sil = c.px[..., 3] > 0
    grown = sil.copy()
    for col in reversed(colors):
        ring = np.zeros_like(sil)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ring |= shift(grown, dx, dy)
        ring &= ~grown
        c.put(ring, col)
        grown |= ring


# --- Mainframe ---------------------------------------------------------------

MF_W, MF_H = 128, 112


def mainframe(p):
    c = Canvas(MF_W, MF_H)
    cx = 64
    bob = p.get("bob", 0)
    crouch = p.get("crouch", 0)
    lift = p.get("lift", 0)          # arms raised off the floor
    roar = p.get("roar", 0)          # mouth open
    lit = p.get("lit", 0)            # 0 dark, 1 lights on, 2 blazing
    glare = p.get("glare", False)    # eyes lit
    drip = p.get("drip", 6)
    ty = 62 + bob + crouch           # torso centre
    # legs, short and thick
    for side in (-1, 1):
        blob(c, ellipse(c, cx + side * 19, 98 + crouch * 0.5, 10, 12 - crouch * 0.5))
    # the arms behind the bulk: shoulder to knuckles on the floor
    hands = []
    for side in (-1, 1):
        sx, sy = cx + side * 40, 44 + bob + crouch
        hx = cx + side * (50 + lift * 0.4)
        hy = 101 - lift
        arm = capsule(c, sx, sy, hx, hy - 6, 10)
        blob(c, arm)
        hands.append((hx, hy))
    # the torso: a hunched mass with two shoulder humps
    body = (ellipse(c, cx, ty, 42, 32) | ellipse(c, cx - 25, ty - 21, 22, 19)
            | ellipse(c, cx + 25, ty - 21, 22, 19))
    blob(c, body)
    # muscle strokes over the shoulders and down the middle
    for side in (-1, 1):
        c.poly([(cx + side * 12, ty - 30), (cx + side * 24, ty - 34), (cx + side * 36, ty - 28)], G_LT)
        c.poly([(cx + side * 30, ty - 14), (cx + side * 38, ty - 4), (cx + side * 38, ty + 8)], G_LT)
    # the mainframe in his belly: a panel with two tape reels and a row of lights
    px0, py0, pw, ph = cx - 17, ty + 2, 34, 22
    panel = (c.X >= px0) & (c.X < px0 + pw) & (c.Y >= py0) & (c.Y < py0 + ph)
    c.put(panel, (226, 232, 226, 255) if not lit else (220, 255, 226, 255))
    c.put(edge(panel), G_INK)
    for rx in (cx - 8, cx + 8):
        reel = ellipse(c, rx, py0 + 7, 5, 5)
        c.put(edge(reel), G_INK)
        c.put(ellipse(c, rx, py0 + 7, 1.3, 1.3), G_INK)
        spin = p.get("spin", 0)
        for k in range(3):
            a = spin + k * 2.094
            c.line(rx, py0 + 7, rx + math.cos(a) * 3.4, py0 + 7 + math.sin(a) * 3.4, G_LT)
    for k in range(6):
        on = lit and (k + p.get("blink", 0)) % (1 if lit > 1 else 2) == 0
        x = px0 + 4 + k * 5
        c.put((c.X >= x) & (c.X < x + 3) & (c.Y >= py0 + 15) & (c.Y < py0 + 18), LED_ON if on else LED_OFF)
    if lit > 1:
        # blazing: light leaking round the panel
        halo = edge(ellipse(c, cx, py0 + 11, 22, 15)) & body
        c.put(halo, LED_ON)
    # the head, small and sunk between the shoulders
    hx, hy = cx, ty - 22 + p.get("head", 0)
    head = blob(c, ellipse(c, hx, hy, 12, 11))
    # a heavy brow
    c.put(polygon(c, [(hx - 11, hy - 4), (hx - 2, hy - 1), (hx + 2, hy - 1), (hx + 11, hy - 4),
                      (hx + 11, hy - 1), (hx + 2, hy + 1), (hx - 2, hy + 1), (hx - 11, hy - 1)]), G_DK)
    for side in (-1, 1):
        ex = hx + side * 5
        eye = ellipse(c, ex, hy + 2, 2.6, 1.8)
        c.put(eye, LED_ON if glare else TOOTH)
        c.put(edge(eye), G_INK)
        if not glare:
            c.dot(ex + side * 0.5, hy + 2, G_DK)
    # the mouth: a snarl of teeth, wide open on a roar, drool off it
    my = hy + 6
    mh = 2 + roar * 2
    mouth = polygon(c, [(hx - 7, my), (hx + 7, my), (hx + 6, my + mh), (hx - 6, my + mh)])
    c.put(mouth, G_DK)
    for tx in range(-6, 7, 3):
        c.put(polygon(c, [(hx + tx - 1, my), (hx + tx + 1.5, my), (hx + tx + 0.3, my + 2)]), TOOTH)
        if roar:
            c.put(polygon(c, [(hx + tx - 1, my + mh), (hx + tx + 1.5, my + mh), (hx + tx + 0.3, my + mh - 2)]), TOOTH)
    c.put(edge(mouth), G_INK)
    # purple drool, as the reference's brute drools
    for k, x in enumerate((hx - 4, hx + 3)):
        length = drip + (k * 3 + p.get("drip_k", 0)) % 5
        strand = (c.X >= x) & (c.X < x + 2) & (c.Y >= my + mh) & (c.Y < my + mh + length)
        c.put(strand, DROOL)
        c.put(strand & col(c, x + 1), DROOL_SH)
        c.dot(x, my + mh + length + 2, DROOL)
    # the hands: big three-knuckled fists on the floor
    for side, (hx2, hy2) in zip((-1, 1), hands):
        fist = blob(c, ellipse(c, hx2, hy2, 11, 8))
        for k in (-4, 0, 4):
            c.line(hx2 + k, hy2 - 6, hx2 + k + side, hy2 - 2, G_INK)
    if glare or lit > 1:
        # charging: crackle round him
        rng = np.random.default_rng(p.get("seed", 1))
        for _ in range(10):
            a = rng.uniform(0, 2 * math.pi)
            r0 = rng.uniform(46, 56)
            x0, y0 = cx + math.cos(a) * r0, ty + math.sin(a) * r0 * 0.7
            c.line(x0, y0, x0 + math.cos(a) * 4, y0 + math.sin(a) * 4, LED_ON)
    return c.image()


MAINFRAME = {
    "idle0": dict(bob=0, spin=0.0, drip=5),
    "idle1": dict(bob=1, spin=0.6, drip=7, drip_k=2),
    "wait0": dict(bob=-1, lift=6, head=-2, spin=1.2, drip=4),
    "wait1": dict(bob=-2, lift=9, head=-3, spin=1.8, drip=6, drip_k=1),
    "charge0": dict(crouch=3, lit=1, glare=True, spin=2.4, drip=8, seed=3),
    "charge1": dict(crouch=4, lit=2, glare=True, spin=3.0, blink=1, drip=10, seed=4),
    "shoot0": dict(bob=-1, roar=2, lit=2, glare=True, lift=4, spin=3.6, drip=3, seed=5),
    "shoot1": dict(bob=0, roar=3, lit=2, glare=True, lift=7, spin=4.2, blink=1, drip=2, seed=6),
}


def mf_beam(k):
    c = Canvas(24, 8)
    body = capsule(c, 2, 4, 21, 4, 2.6)
    c.put(body, BEAM)
    c.put(capsule(c, 3, 4, 20, 4, 1.0), BEAM_CORE)
    c.put(edge(body), G_INK)
    # binary ticks along it, shifting a step between the frames
    for i in range(4):
        x = 4 + i * 5 + k * 2
        if x < 21:
            c.dot(x, 4, G_INK)
    return c.image()


def mf_glob(k):
    c = Canvas(10, 10)
    g = ellipse(c, 5, 5 + k * 0.5, 3.8, 4.2 - k * 0.4)
    c.put(g, DROOL)
    c.put(g & ~shift(g, -1, -1), DROOL_SH)
    c.put(edge(g), DROOL_DK)
    c.dot(4, 3, (210, 160, 255, 255))
    return c.image()


DIGITS = {
    "1": [".X.", "XX.", ".X.", ".X.", ".X.", "XXX"],
    "0": [".X.", "X.X", "X.X", "X.X", "X.X", ".X."],
}


def mf_bit(ch):
    c = Canvas(9, 10)
    g = DIGITS[ch]
    m = np.zeros((10, 9), dtype=bool)
    for gy, line in enumerate(g):
        for gx, on in enumerate(line):
            if on == "X":
                m[2 + gy, 2 + gx * 2:4 + gx * 2] = True
    m = m | shift(m, 0, 1)
    c.put(m, LED_ON)
    c.put(edge(m), G_INK)
    return c.image()


# --- Firewall ----------------------------------------------------------------

FW_H = 128


def flame_hair(c, hx, hy, k=0):
    """Hair that is a fire: spikes of orange round a yellow core."""
    pts = [(hx - 12, hy - 4)]
    tips = [(-11, -18), (-6, -24), (-1, -21), (3, -28), (7, -20), (11, -23), (13, -10)]
    for i, (dx, dy) in enumerate(tips):
        wob = (1 if (i + k) % 2 else -1) * (k % 3)
        pts.append((hx + dx + wob * 0.5, hy + dy - wob))
        if i < len(tips) - 1:
            nx = (dx + tips[i + 1][0]) / 2
            pts.append((hx + nx, hy - 12))
    pts.append((hx + 12, hy - 4))
    m = polygon(c, pts)
    c.put(m, FLAME)
    inner = polygon(c, [(hx - 7, hy - 6), (hx - 3, hy - 14), (hx + 3, hy - 18 - k % 2), (hx + 7, hy - 12), (hx + 8, hy - 6)])
    c.put(inner & m, FLAME_LT)
    c.put(edge(m), FLAME_DK)
    return m


def fw_head(c, hx, hy, back=False, k=0, shout=False):
    flame_hair(c, hx, hy, k)
    h = blob(c, ellipse(c, hx, hy, 11, 12), fill=FILL, line=R_INK, shade=SHADE)
    # the headband, its tails flying out behind
    band = h & (c.Y > hy - 7) & (c.Y < hy - 3)
    c.put(band, TROUSER)
    for i, dy in enumerate((0, 3)):
        tail = polygon(c, [(hx + 9, hy - 6 + dy), (hx + 22, hy - 9 + dy + (k % 2)), (hx + 21, hy - 6 + dy + (k % 2)), (hx + 9, hy - 3 + dy)])
        c.put(tail, TROUSER)
        c.put(edge(tail), R_INK)
    if back:
        # the back of his head: just the fire and the band's knot
        c.put(ellipse(c, hx, hy - 5, 3, 2.4), TROUSER_SH)
        return h
    # fierce eyes under a hard brow
    for side in (-1, 1):
        ex = hx + side * 4.5
        c.line(ex - side * 3.5, hy - 2.5, ex + side * 2.5, hy - 0.5, R_DK)
        eye = ellipse(c, ex, hy + 1, 2.4, 1.6)
        c.put(eye, TOOTH)
        c.dot(ex - side * 0.4, hy + 1, R_DK)
    c.line(hx, hy + 2, hx - 1, hy + 5, R_INK)
    if shout:
        m = ellipse(c, hx, hy + 8, 3.6, 2.6)
        c.put(m, R_DK)
        c.put((c.Y < hy + 7.4) & m, TOOTH)
    else:
        c.line(hx - 4, hy + 8, hx + 4, hy + 8, R_DK)
    return h


def fw_torso(c, tx, ty, back=False, letters=False):
    t = polygon(c, [(tx - 21, ty - 26), (tx + 21, ty - 26), (tx + 23, ty - 20), (tx + 14, ty + 6),
                    (tx - 14, ty + 6), (tx - 23, ty - 20)])
    blob(c, t, fill=FILL, line=R_INK, shade=SHADE)
    if back:
        c.line(tx, ty - 22, tx, ty + 4, R_LT)
        for side in (-1, 1):
            c.poly([(tx + side * 3, ty - 20), (tx + side * 15, ty - 14), (tx + side * 12, ty - 4)], R_LT)
        if letters:
            # 403 across his back: no entry
            font = {"4": ["X.X", "X.X", "XXX", "..X", "..X"], "0": ["XXX", "X.X", "X.X", "X.X", "XXX"],
                    "3": ["XXX", "..X", ".XX", "..X", "XXX"]}
            x0, y0 = int(tx) - 10, int(ty) - 18
            for i, ch in enumerate("403"):
                for gy, line in enumerate(font[ch]):
                    for gx, on in enumerate(line):
                        if on == "X":
                            for dx in (0, 1):
                                for dy in (0, 1):
                                    c.dot(x0 + i * 7 + gx * 2 + dx, y0 + gy * 2 + dy, TROUSER)
        return t
    # the brick wall across his chest: red bricks, pale mortar
    wall = polygon(c, [(tx - 15, ty - 22), (tx + 15, ty - 22), (tx + 12, ty - 8), (tx - 12, ty - 8)]) & t
    c.put(wall, BRICK)
    for course, y in enumerate(range(int(ty) - 22, int(ty) - 8, 4)):
        c.put(wall & row(c, y), FILL)
        off = 0 if course % 2 else 4
        for x in range(int(tx) - 16 + off, int(tx) + 16, 8):
            c.put(wall & col(c, x) & (c.Y > y) & (c.Y < y + 4), FILL)
    c.put(edge(wall), R_INK)
    # abs under it
    for y in (ty - 4, ty + 1):
        c.line(tx - 6, y, tx - 1, y, R_LT)
        c.line(tx + 1, y, tx + 6, y, R_LT)
    c.line(tx, ty - 7, tx, ty + 4, R_LT)
    return t


def fw_legs(c, tx, ty, stance=1.0, crouch=0, together=False):
    """Red trousers from the waist down, bare feet, a stance wide or shut."""
    spread = 0 if together else 12 * stance
    hip = ty + 6
    for side in (-1, 1):
        fx = tx + side * (5 + spread)
        leg = polygon(c, [(tx + side * 1, hip), (tx + side * 15, hip), (fx + side * 7, 118 - crouch),
                          (fx - side * 5, 118 - crouch)])
        c.put(leg, TROUSER)
        c.put(leg & ~shift(leg, -2, -2), TROUSER_SH)
        c.put(edge(leg), R_INK)
        c.line(fx + side * 1, hip + 8, fx + side * 1, 116 - crouch, TROUSER_SH)
        foot = ellipse(c, fx + side * 2, 122 - crouch * 0.5, 6, 3.4)
        blob(c, foot, fill=FILL, line=R_INK, shade=SHADE)
    belt = (c.Y >= hip - 3) & (c.Y < hip + 1) & (c.X > tx - 15) & (c.X < tx + 15)
    c.put(belt, BELT)
    c.put(polygon(c, [(tx + 2, hip), (tx + 6, hip + 9), (tx + 4, hip + 10), (tx + 1, hip + 2)]), BELT)
    c.put(polygon(c, [(tx - 1, hip), (tx - 5, hip + 8), (tx - 3, hip + 9), (tx, hip + 2)]), BELT)


def fw_arm(c, sx, sy, ex, ey, hx, hy, fill=FILL):
    """Shoulder to elbow to fist: two muscled segments and a clenched hand."""
    upper = capsule(c, sx, sy, ex, ey, 6.6)
    lower = capsule(c, ex, ey, hx, hy, 5.4)
    blob(c, upper | lower, fill=fill, line=R_INK, shade=SHADE)
    # the biceps' bulge
    mx, my = (sx + ex) / 2, (sy + ey) / 2
    c.line(mx - 2, my - 1, mx + 2, my + 1, R_LT)
    fist = ellipse(c, hx, hy, 5.6, 5.0)
    blob(c, fist, fill=fill, line=R_INK, shade=SHADE)
    c.line(hx - 2, hy - 1, hx + 2, hy - 1, R_LT)
    return fist


def fireglow(c, x, y, r=6, k=0):
    for i, (col, f) in enumerate(((FLAME_DK, 1.0), (FLAME, 0.75), (FLAME_LT, 0.45))):
        c.put(ellipse(c, x, y, r * f + (k % 2) * 0.6, r * f), col)


FIREWALL = {}


def fw_pose(name, w=96, **kw):
    FIREWALL[name] = dict(w=w, **kw)


# arms: (elbow dx, dy, fist dx, dy) from each shoulder, right then left
fw_pose("idle0", arms=((10, 10, 6, -2), (-10, 10, -4, -4)), k=0)
fw_pose("idle1", arms=((10, 11, 6, -1), (-10, 11, -4, -3)), k=1, bob=1)
fw_pose("shootA0", arms=((-6, 12, -14, 4), (-12, 10, -8, 0)), k=0, crouch=1, glowAt=-1)
fw_pose("shootA1", arms=((-8, 10, -16, 2), (-14, 8, -12, -2)), k=1, crouch=2, glowAt=-1, glowBig=True)
fw_pose("shootA2", arms=((10, 4, 15, 4), (-6, 12, 4, 10)), k=2, crouch=1, glowAt=1, shout=True)
fw_pose("shootB0", w=128, arms=((10, 2, 18, -10), (-10, 2, -18, -10)), k=0, aura=True)
fw_pose("shootB1", w=128, arms=((10, 0, 16, -14), (-10, 0, -16, -14)), k=1, aura=True, auraAlt=True)
fw_pose("shootB2", w=128, arms=((14, 6, 30, 8), (-14, 6, -30, 8)), k=2, shout=True, glowAt=2)
fw_pose("shootB3", w=128, arms=((16, 8, 34, 12), (-16, 8, -34, 12)), k=0, shout=True, glowAt=2, glowBig=True)
fw_pose("shootB4", w=128, arms=((12, 10, 18, 14), (-12, 10, -18, 14)), k=1)
fw_pose("syungoku0", arms=((8, 14, 2, 26), (-8, 14, -2, 26)), k=0, together=True, ghost=6)
fw_pose("syungoku1", arms=((8, 14, 2, 26), (-8, 14, -2, 26)), k=1, together=True, ghost=-6, lean=1)
fw_pose("syungoku2", arms=((8, 14, 2, 26), (-8, 14, -2, 26)), k=2, together=True, ghost=9, lean=-1)
# from behind, one fist raised high and clear of his back
fw_pose("syungoku_finish", arms=((8, 12, 4, 24), (-10, -4, -4, -14)), k=0, back=True)
fw_pose("syungoku_finish_ten", arms=((8, 12, 4, 24), (-10, -4, -4, -14)), k=1, back=True, letters=True)


def firewall(name, ghost_pass=False):
    p = FIREWALL[name]
    w = p["w"]
    c = Canvas(w, FW_H)
    cx = w // 2 + p.get("lean", 0)
    bob = p.get("bob", 0)
    crouch = p.get("crouch", 0)
    tx, ty = cx, 78 + bob + crouch
    hx, hy = cx, 38 + bob + crouch
    back = p.get("back", False)
    fw_legs(c, tx, ty, crouch=crouch, together=p.get("together", False))
    sR = (tx + 19, ty - 22)
    sL = (tx - 19, ty - 22)
    arms = p["arms"]
    fw_torso(c, tx, ty, back=back, letters=p.get("letters", False))
    fw_head(c, hx, hy, back=back, k=p.get("k", 0), shout=p.get("shout", False))
    fists = []
    for (s, (edx, edy, fdx, fdy)) in ((sR, arms[0]), (sL, arms[1])):
        e = (s[0] + edx, s[1] + edy)
        f = (e[0] + fdx, e[1] + fdy)
        fw_arm(c, s[0], s[1], e[0], e[1], f[0], f[1])
        fists.append(f)
    ga = p.get("glowAt")
    if ga:
        r = 7 if p.get("glowBig") else 5
        if ga == 2:
            fireglow(c, (fists[0][0] + fists[1][0]) / 2, (fists[0][1] + fists[1][1]) / 2 - 2, r + 1, p.get("k", 0))
        else:
            f = fists[0] if ga == 1 else fists[0]
            fireglow(c, f[0] + ga * 3, f[1], r, p.get("k", 0))
    if p.get("aura"):
        aura(c, [FLAME_DK, FLAME] if not p.get("auraAlt") else [FLAME, FLAME_LT])
    img = c.image()
    if p.get("ghost") and not ghost_pass:
        img = ghosted(img, p["ghost"], tint=(230, 90, 40))
    return img


def fw_fire(k):
    c = Canvas(16, 16)
    m = ellipse(c, 8, 9, 5.5, 5.5) | polygon(c, [(3, 8), (6, 1 + k), (8, 5), (11, 0 + k), (13, 8)])
    c.put(m, FLAME)
    c.put(ellipse(c, 8, 10, 3.2, 3.2), FLAME_LT)
    c.put(edge(m), FLAME_DK)
    return c.image()


def fw_brick(k):
    c = Canvas(16, 14)
    b = (c.X >= 2) & (c.X < 14) & (c.Y >= 6) & (c.Y < 12)
    c.put(b, BRICK)
    c.put(b & row(c, 8), R_INK)
    c.put(b & col(c, 7 + k) & (c.Y < 8), R_INK)
    c.put(b & col(c, 4 + k * 2) & (c.Y > 8), R_INK)
    c.put(edge(b), R_DK)
    flame = polygon(c, [(3, 6), (5, 1 + k), (7, 4), (9, 0), (11, 3 + k), (13, 6)])
    c.put(flame & ~b, FLAME)
    c.put(polygon(c, [(6, 6), (8, 2 + k), (10, 6)]) & ~b, FLAME_LT)
    return c.image()


# --- the balloons ------------------------------------------------------------

# A narrow bold face, as Daltonius's "Fired!!!" is set: 4x7, each pixel
# doubled sideways.
LETTERS = {
    "E": ["XXXX", "X...", "X...", "XXX.", "X...", "X...", "XXXX"],
    "R": ["XXX.", "X..X", "X..X", "XXX.", "X.X.", "X..X", "X..X"],
    "O": [".XX.", "X..X", "X..X", "X..X", "X..X", "X..X", ".XX."],
    "D": ["XXX.", "X..X", "X..X", "X..X", "X..X", "X..X", "XXX."],
    "N": ["X..X", "XX.X", "XX.X", "X.XX", "X.XX", "X..X", "X..X"],
    "I": ["XXX", ".X.", ".X.", ".X.", ".X.", ".X.", "XXX"],
    "!": ["X", "X", "X", "X", "X", ".", "X"],
}


def balloon(word, ink, hot, frame):
    c = Canvas(60, 42)
    body = ellipse(c, 34.5, 17.5, 24.5, 15.5) | ellipse(c, 43.5, 25.0, 12.0, 9.0)
    tail = polygon(c, [(13, 21), (23, 28), (1, 41)])
    shape = body | tail
    blob(c, shape, fill=FILL, line=ink, shade=SHADE)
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


# --- the sheet ---------------------------------------------------------------

def frames():
    out = {}
    for name, p in MAINFRAME.items():
        out[f"egg_mainframe_{name}"] = mainframe(p)
    for k in range(2):
        out[f"egg_mainframe_beam{k}"] = mf_beam(k)
        out[f"egg_mainframe_glob{k}"] = mf_glob(k)
    out["egg_mainframe_bit0"] = mf_bit("1")
    out["egg_mainframe_bit1"] = mf_bit("0")
    for k in range(3):
        out[f"egg_mainframe_error{k}"] = balloon("ERROR!!", G_INK, (220, 30, 30, 255), k)
    for name in FIREWALL:
        out[f"egg_firewall_{name}"] = firewall(name)
    for k in range(2):
        out[f"egg_firewall_fire{k}"] = fw_fire(k)
        out[f"egg_firewall_brick{k}"] = fw_brick(k)
    for k in range(3):
        out[f"egg_firewall_denied{k}"] = balloon("DENIED!", R_INK, (246, 140, 34, 255), k)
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
        "mainframe": {
            "name": "Mainframe",
            "title": "MAINFRAME",
            "attackPattern": "boss4",
            "hp": 3000,
            "score": 9000,
            "interval": 160,
            "spgage": 30,
            "shadowOffsetY": 8,
            "shadowReverse": True,
            "anim": {
                "idle": seq("mainframe", ["idle0", "idle1"]),
                "wait": seq("mainframe", ["wait0", "wait1"]),
                "charge": seq("mainframe", ["charge0", "charge1"]),
                "shoot": seq("mainframe", ["shoot0", "shoot1"]),
            },
            "bulletDataA": {"damage": 1, "hp": 30, "score": 300, "speed": 2.2, "spgage": 5,
                            "texture": seq("mainframe", ["beam0", "beam1"])},
            "bulletDataB": {"damage": 1, "hp": 5, "score": 100, "speed": 1.8, "spgage": 5,
                            "texture": seq("mainframe", ["glob0", "glob1"])},
            "bulletDataC": {"damage": 1, "hp": 5, "score": 100, "speed": 1.6, "spgage": 5,
                            "texture": seq("mainframe", ["bit0", "bit1"])},
            "dangerBalloon": {"frames": seq("mainframe", ["error0", "error1", "error2"]), "x": 70, "y": 6},
        },
        "firewall": {
            "name": "Firewall",
            "title": "FIREWALL",
            "attackPattern": "bossExtra",
            "hp": 3200,
            "score": 9500,
            "interval": 200,
            "spgage": 30,
            "shadowOffsetY": 10,
            "shadowReverse": True,
            "anim": {
                "idle": seq("firewall", ["idle0", "idle1"]),
                "shootA": seq("firewall", ["shootA0", "shootA1", "shootA2"]),
                "shootB": seq("firewall", ["shootB0", "shootB1", "shootB2", "shootB3", "shootB4"]),
                "syngoku": seq("firewall", ["syungoku0", "syungoku1", "syungoku2"]),
                "syngokuFinish": seq("firewall", ["syungoku_finish"]),
                "syngokuFinishTen": seq("firewall", ["syungoku_finish_ten"]),
            },
            "bulletDataA": {"damage": 1, "hp": 5, "score": 100, "speed": 2.4, "spgage": 5,
                            "texture": seq("firewall", ["fire0", "fire1"])},
            "bulletDataB": {"damage": 1, "hp": 20, "score": 500, "speed": 1.5, "spgage": 10,
                            "texture": seq("firewall", ["brick0", "brick1"])},
            "dangerBalloon": {"frames": seq("firewall", ["denied0", "denied1", "denied2"]), "x": 50, "y": 20},
        },
    }


def main():
    root = os.path.normpath(os.path.join(HERE, "..", "..", "static", "games", "2028-ai", "assets"))
    out = sys.argv[1] if len(sys.argv) > 1 else None
    imgs = frames()
    sheet, rects = pack(imgs)
    data = {
        "frames": {n: {"frame": {"x": x, "y": y, "w": w, "h": h}, "rotated": False, "trimmed": False,
                       "spriteSourceSize": {"x": 0, "y": 0, "w": w, "h": h}, "sourceSize": {"w": w, "h": h}}
                   for n, (x, y, w, h) in sorted(rects.items())},
        "meta": {"app": "scripts/eggs/draw_egg_bosses.py", "image": "img/egg_bosses.png",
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
        img_path = os.path.join(root, "img", "egg_bosses.png")
        json_path = os.path.join(root, "egg_bosses.json")
    sheet.save(img_path, optimize=True)
    with open(json_path, "w") as f:
        json.dump(data, f, indent=1, sort_keys=True)
        f.write("\n")
    print(f"wrote {len(imgs)} frames, {sheet.width}x{sheet.height}, to {img_path} and {json_path}")


if __name__ == "__main__":
    main()
