# The Egypt swarm: enemies for the pyramid hero (MV Creator PYRAMID SWARM),
# drawn in his palette. Writes <name>.png + <name>.json (Phaser JSON hash) and
# a 4x look for each sheet; the sheets live in spriteX (atlases/<name>), not
# in this repo.  python3 scripts/egypt-swarm/enemies.py OUT_DIR  (numpy, Pillow)
import sys, os, json, math, random
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from px import Canvas, RAMPS, OL

OUT = sys.argv[1] if len(sys.argv) > 1 else "egypt-swarm-out"
os.makedirs(OUT, exist_ok=True)

RED = (255, 72, 40); EMBER = (255, 196, 110); SOCK = (46, 18, 22); DARK = (30, 20, 24)
B = RAMPS["bandage"]; G = RAMPS["gold"]; LP = RAMPS["lapis"]


def stripes(c, ramp, mod=5, k=2):
    r = RAMPS[ramp]
    a = c.a
    for y in range(c.h):
        for x in range(c.w):
            p = tuple(a[y, x, :3])
            if a[y, x, 3] and p in (r[0], r[1]) and (y + x // 3) % 3 == 0:
                a[y, x, :3] = r[k]


def collar(c, cx, cy, rx, ry):
    """usekh: gold and lapis bands round the neck"""
    for y in range(int(cy - ry), int(cy + ry) + 1):
        for x in range(int(cx - rx), int(cx + rx) + 1):
            dx, dy = (x + .5 - cx) / rx, (y + .5 - cy) / ry
            d = math.sqrt(dx * dx + dy * dy)
            if dy >= -0.1 and 0.45 < d <= 1:
                band = int((d - 0.45) / 0.55 * 3)
                col = [G[1], LP[1], G[2]][min(2, band)]
                if band == 0 and dx < -0.2: col = G[0]
                c.px(x, y, col)


# ------------------------------------------------------------- humanoids

def walk(f):
    # leg reach (toward camera), arm sway, body bob
    leg = [1, 0, -1, 0][f]
    arm = [0, 1, 0, -1][f]
    bob = [0, -1, 0, -1][f]
    return leg, arm, bob


def mummy(view, f):
    c = Canvas(28, 36)
    leg, arm, bob = walk(f)
    if view == "side":
        s = [2, 0, -2, 0][f]
        c.limb(12, 26 + bob, 12 - s, 33, 2.2, "bandage", -0.3)
        c.ellipse(13, 20 + bob, 4.6, 6.6, "bandage")
        c.limb(12, 26 + bob, 12 + s, 34, 2.4, "bandage")
        c.limb(13, 16 + bob, 23, 17 + bob + arm, 2.0, "bandage", 0.1)
        c.ellipse(15, 9 + bob, 5.4, 6.0, "bandage")
        stripes(c, "bandage")
        c.px(18, 8 + bob, SOCK); c.px(19, 8 + bob, SOCK); c.px(19, 8 + bob, RED)
        # loose wrap trailing off the back
        for i in range(5):
            c.px(8 - i, 22 + bob + (i + f) % 2 + i // 2, B[2])
    else:
        c.limb(10, 26 + bob, 10, 33 + max(0, leg), 2.4, "bandage")
        c.limb(17, 26 + bob, 17, 33 + max(0, -leg), 2.4, "bandage", -0.2)
        c.ellipse(13.5, 20 + bob, 6.2, 6.8, "bandage")
        if view == "down":
            c.limb(7, 16 + bob, 9, 22 + bob + arm, 2.0, "bandage", 0.15)
            c.limb(20, 16 + bob, 18, 22 + bob - arm, 2.0, "bandage", -0.1)
        else:
            c.ellipse(7, 16 + bob, 2.2, 2.6, "bandage")
            c.ellipse(20, 16 + bob, 2.2, 2.6, "bandage", bias=-0.3)
        c.ellipse(13.5, 8.5 + bob, 6.0, 6.4, "bandage")
        stripes(c, "bandage")
        if view == "down":
            for ex in (10, 16):
                c.px(ex, 8 + bob, SOCK); c.px(ex + 1, 8 + bob, SOCK)
            c.px(10, 8 + bob, RED); c.px(17, 8 + bob, RED)
            c.px(13, 12 + bob, SOCK); c.px(14, 12 + bob, SOCK)
        for i in range(4):  # a loose wrap from the waist
            c.px(19 + i // 2, 26 + bob + i, B[2])
    return c.outline()


def zombie(view, f):
    c = Canvas(28, 36)
    leg, arm, bob = walk(f)
    if view == "side":
        s = [2, 0, -2, 0][f]
        c.limb(12, 26 + bob, 12 - s, 33, 2.0, "zskin", -0.3)
        c.limb(12, 26 + bob, 12 + s, 34, 2.2, "zskin")
        c.poly([(8, 15 + bob), (18, 15 + bob), (19, 28 + bob), (16, 27 + bob), (14, 29 + bob), (11, 27 + bob), (8, 28 + bob)], "robe")
        c.limb(14, 17 + bob, 23, 18 + bob + arm, 1.8, "zskin", 0.1)
        c.ellipse(15, 9 + bob, 5.0, 5.6, "zskin")
        c.ellipse(13.5, 5 + bob, 4.4, 2.6, "hair")
        collar(c, 14, 15 + bob, 5, 3)
        c.px(18, 8 + bob, SOCK); c.px(18, 8 + bob, RED)
        c.px(19, 12 + bob, SOCK); c.px(18, 12 + bob, SOCK)
    else:
        c.limb(10, 26 + bob, 10, 33 + max(0, leg), 2.2, "zskin")
        c.limb(17, 26 + bob, 17, 33 + max(0, -leg), 2.2, "zskin", -0.2)
        # torn robe, jagged hem
        c.poly([(7, 15 + bob), (20, 15 + bob), (21, 28 + bob), (19, 27 + bob), (17, 29 + bob), (14, 27 + bob),
                (12, 29 + bob), (9, 27 + bob), (6, 28 + bob)], "robe")
        if view == "down":
            c.limb(7, 16 + bob, 9, 23 + bob + arm, 1.8, "zskin", 0.15)
            c.limb(20, 16 + bob, 18, 23 + bob - arm, 1.8, "zskin", -0.1)
        else:
            c.ellipse(7, 16 + bob, 2.2, 2.6, "robe")
            c.ellipse(20, 16 + bob, 2.2, 2.6, "robe", bias=-0.3)
        c.ellipse(13.5, 9 + bob, 5.6, 6.0, "zskin")
        if view == "down":
            c.ellipse(13.5, 4.5 + bob, 5.0, 2.4, "hair")
            collar(c, 13.5, 15 + bob, 6, 3.2)
            for ex in (11, 16):
                c.px(ex, 9 + bob, SOCK); c.px(ex, 10 + bob, SOCK)
                c.px(ex, 9 + bob, RED)
            c.px(12, 13 + bob, SOCK); c.px(13, 13 + bob, SOCK); c.px(14, 13 + bob, SOCK); c.px(13, 13 + bob, B[0])
            c.px(15, 6 + bob, RAMPS["zskin"][3])  # a scar
        else:
            c.ellipse(13.5, 7.5 + bob, 5.4, 4.6, "hair")
        # rips in the robe
        rnd = random.Random(3)
        for _ in range(5):
            x, y = rnd.randint(9, 18), rnd.randint(18, 26)
            c.px(x, y + bob, RAMPS["robe"][3])
    return c.outline()


def anubis(view, f):
    c = Canvas(32, 44)
    leg, arm, bob = walk(f)
    J = RAMPS["jackal"]
    if view == "side":
        s = [2, 0, -2, 0][f]
        c.limb(13, 30 + bob, 13 - s, 41, 2.2, "skin", -0.3)
        c.limb(13, 30 + bob, 13 + s, 42, 2.4, "skin")
        c.ellipse(13, 23 + bob, 4.4, 6.0, "skin")
        c.poly([(9, 27 + bob), (17, 27 + bob), (19, 33 + bob), (8, 33 + bob)], "cream")
        for x in range(9, 18): c.px(x, 27 + bob, G[1])
        collar(c, 13, 18 + bob, 5, 3)
        # staff held out in front
        sx = 22
        c.line(sx, 4 + bob + arm, sx, 42, G[2])
        c.line(sx - 1, 4 + bob + arm, sx - 1, 42, G[1])
        c.px(sx - 1, 42, G[3]); c.px(sx + 1, 42, G[3])
        c.limb(14, 19 + bob, sx - 1, 21 + bob + arm, 1.8, "skin", 0.1)
        for p in [(sx - 3, 2 + bob + arm), (sx - 2, 2 + bob + arm), (sx - 1, 3 + bob + arm), (sx, 3 + bob + arm), (sx + 1, 4 + bob + arm)]:
            c.px(*p, G[0])
        # jackal head in profile
        c.ellipse(13, 12 + bob, 4.4, 4.6, "jackal")
        c.poly([(15, 10 + bob), (22, 13 + bob), (22, 15 + bob), (15, 16 + bob)], "jackal", 0.1)
        c.poly([(9, 10 + bob), (10, 1 + bob), (14, 8 + bob)], "jackal", 0.2)
        c.px(22, 13 + bob, DARK)
        c.px(16, 11 + bob, G[0]); c.px(17, 11 + bob, G[1])
        c.line(10, 9 + bob, 11, 4 + bob, J[3])
    else:
        c.limb(12, 30 + bob, 12, 41 + max(0, leg), 2.3, "skin")
        c.limb(19, 30 + bob, 19, 41 + max(0, -leg), 2.3, "skin", -0.2)
        c.ellipse(15.5, 23 + bob, 6.4, 6.4, "skin")
        c.poly([(9, 27 + bob), (22, 27 + bob), (24, 34 + bob), (7, 34 + bob)], "cream")
        for x in range(9, 23): c.px(x, 27 + bob, G[1]); c.px(x, 28 + bob, G[2])
        c.px(15, 29 + bob, G[1]); c.px(16, 29 + bob, G[1]); c.px(15, 30 + bob, G[2]); c.px(16, 30 + bob, G[2])
        sx = 26 if view == "down" else 5
        c.line(sx, 3 + bob + arm, sx, 42, G[2])
        c.line(sx - 1, 3 + bob + arm, sx - 1, 42, G[1])
        c.px(sx - 2, 42, G[3]); c.px(sx + 1, 42, G[3])
        for p in [(sx - 3, 2 + bob + arm), (sx - 2, 1 + bob + arm), (sx - 1, 2 + bob + arm), (sx, 2 + bob + arm), (sx + 1, 3 + bob + arm)]:
            c.px(*p, G[0])
        hand = sx - 1
        c.limb(21 if view == "down" else 10, 19 + bob, hand, 22 + bob + arm, 1.8, "skin", 0.1)
        other = 9 if view == "down" else 22
        c.limb(other, 19 + bob, other - (1 if view == "down" else -1), 27 + bob - arm, 1.8, "skin", -0.15)
        collar(c, 15.5, 18 + bob, 6.4, 3.4)
        # jackal head, ears up
        c.poly([(10, 11 + bob), (11, 1 + bob), (14, 8 + bob)], "jackal", 0.25)
        c.poly([(17, 8 + bob), (20, 1 + bob), (21, 11 + bob)], "jackal", -0.1)
        c.ellipse(15.5, 11.5 + bob, 5.2, 5.0, "jackal")
        if view == "down":
            c.px(11, 3 + bob, J[2]); c.px(12, 5 + bob, J[2]); c.px(19, 3 + bob, J[3]); c.px(19, 5 + bob, J[3])
            c.ellipse(15.5, 15.5 + bob, 2.4, 2.8, "jackal", bias=0.35)
            c.px(15, 18 + bob, DARK); c.px(16, 18 + bob, DARK)
            for ex, sh in ((12, -1), (18, 1)):
                c.px(ex, 11 + bob, G[0]); c.px(ex + sh, 11 + bob, G[2])
                c.px(ex - sh, 12 + bob, DARK)
        else:
            for x in range(12, 20): c.px(x, 15 + bob, J[2])  # back of the skull
            c.px(11, 4 + bob, J[2]); c.px(20, 4 + bob, J[3])
    return c.outline()


# ------------------------------------------------------------- creatures

def cobra(f):
    c = Canvas(24, 26)
    sway = [0, 1, 0, -1][f]
    # coil on the sand
    c.ellipse(12, 21, 9, 3.8, "gold", bias=-0.1)
    c.ellipse(12, 19.5, 6.5, 2.8, "gold", bias=0.1)
    for x in range(4, 21, 3):
        c.px(x, 21, LP[1]); c.px(x, 22, LP[2])
    # neck rising in an S
    for i in range(10):
        t = i / 9
        x = 12 + sway * t * 2 + math.sin(t * math.pi) * -2
        y = 18 - t * 8
        c.ellipse(x, y, 2.2, 1.4, "gold", bias=0.05)
    hx = 12 + sway * 2
    # hood
    c.ellipse(hx, 8, 6.6, 5.6, "gold")
    c.ellipse(hx, 8.5, 3.0, 4.2, "cream")
    for y in (5, 8, 11):
        c.px(hx - 5, y, LP[1]); c.px(hx - 4, y, LP[1]); c.px(hx + 4, y, LP[2]); c.px(hx + 5, y, LP[2])
    # head
    c.ellipse(hx, 4, 2.6, 2.2, "gold", bias=0.15)
    c.px(hx - 1, 4, RED); c.px(hx + 1, 4, RED)
    if f in (1, 3):  # tongue flick
        c.px(hx, 7, RED); c.px(hx, 8, (255, 140, 120))
    return c.outline()


def scarab(kind, f):
    c = Canvas(20, 20)
    if kind == "crawl":
        s = 1 if f == 0 else -1
        for i, y in enumerate((7, 10, 13)):
            o = s if i % 2 == 0 else -s
            c.line(6, y, 2, y + o - 1, OL); c.line(13, y, 17, y - o - 1, OL)
    else:
        # wings open, a blur of beats
        spread = 6 if f == 0 else 5
        c.ellipse(10 - spread, 11, 3.6, 5.5, "lapis", bias=0.4)
        c.ellipse(10 + spread, 11, 3.6, 5.5, "lapis", bias=0.2)
    c.ellipse(10, 11.5, 4.4, 5.6, "gold")
    c.ellipse(10, 5, 2.6, 2.0, "gold", bias=-0.25)
    c.line(10, 7, 10, 16, G[3])
    c.px(8, 9, G[0]); c.px(8, 10, G[0]); c.px(12, 9, LP[0])
    c.px(9, 2, G[2]); c.px(11, 2, G[2]); c.px(8, 1, G[2]); c.px(12, 1, G[2])  # horns
    return c.outline()


def minipyramid(f):
    """a cursed pyramid on the march: stone steps, gold cap, the eye"""
    c = Canvas(28, 28)
    lift = [0, 0, 3, 1][f]
    squash = [0, 1, 0, 0][f]
    ST = RAMPS["stone"]
    rows = 5
    base = 27 - lift
    for r in range(rows):
        y1 = base - (rows - 1 - r) * 4
        w = 8 + r * 4 + squash * 2
        x0 = 14 - w // 2
        for ly in range(4):
            yy = y1 - 3 + ly + squash
            for x in range(x0, x0 + w):
                fx = (x - x0) / max(1, w - 1)
                col = ST[0] if ly == 0 else ST[2] if ly == 3 else ST[1]
                if fx > 0.75: col = ST[2] if ly < 3 else ST[3]
                if (x - x0 + r * 3) % 7 == 0 and ly < 3: col = ST[3]
                c.px(x, yy, col)
    # capstone of gold
    top = base - rows * 4 + 1 + squash
    for i, w in enumerate((2, 4, 6)):
        for x in range(14 - w // 2, 14 + w // 2):
            c.px(x, top - 3 + i, G[0] if x < 14 else G[2])
    # the eye
    ey = base - 9 + squash
    for x in range(10, 18): c.px(x, ey - 1, OL)
    for x in range(10, 18): c.px(x, ey, (250, 244, 228))
    for x in range(11, 17): c.px(x, ey + 1, (250, 244, 228))
    c.px(13, ey, RED); c.px(14, ey, RED); c.px(13, ey + 1, DARK); c.px(14, ey + 1, DARK)
    c.px(13, ey + 2, G[1]); c.px(12, ey + 3, G[1]); c.px(11, ey + 3, G[1]); c.px(16, ey + 2, G[1]); c.px(17, ey + 3, G[2])
    if f == 2:  # blink
        for x in range(10, 18): c.px(x, ey, ST[1]); c.px(x, ey + 1, ST[2])
    return c.outline()


def boom(f):
    """a gold blast with sand smoke, 6 frames"""
    c = Canvas(32, 32)
    rnd = random.Random(7)
    pts = [(rnd.uniform(0, math.tau), rnd.uniform(0.4, 1)) for _ in range(40)]
    R = [4, 8, 11, 13, 14, 15][f]
    WHITE = (255, 255, 236)
    ramp = [WHITE, G[0], G[1], (255, 140, 40), (200, 70, 30)]
    smoke = [RAMPS["cream"][2], RAMPS["robe"][1], RAMPS["robe"][2], RAMPS["robe"][3]]
    for y in range(32):
        for x in range(32):
            dx, dy = x + .5 - 16, y + .5 - 16
            d = math.hypot(dx, dy)
            a = math.atan2(dy, dx)
            wob = 1 + 0.18 * math.sin(a * 5 + f) + 0.1 * math.sin(a * 9 - f * 2)
            r = d / (R * wob)
            if f <= 2:
                if r <= 1:
                    k = min(4, int(r * (3 + f)))
                    c.px(x, y, ramp[k])
            else:
                inner = [0, 0, 0, 0.55, 0.72, 0.86][f]
                if inner < r <= 1:
                    k = int((r - inner) / (1 - inner) * 4)
                    cols = [ramp[2], ramp[3], ramp[4], smoke[0]] if f == 3 else smoke
                    noise = (x * 7 + y * 13 + f * 5) % 9
                    if f == 5 and noise < 4: continue
                    c.px(x, y, cols[min(3, k)])
    # sparks thrown out
    for (a, v) in pts[: [0, 6, 10, 14, 10, 6][f]]:
        d = R * (1.05 + v * 0.5)
        c.px(16 + math.cos(a) * d, 16 + math.sin(a) * d, G[0] if f < 4 else G[2])
    if f <= 3:
        c.outline((90, 30, 16))
    return c


# ------------------------------------------------------------- sheets

def sheet(name, frames, note):
    """frames: list of (key, Canvas); packed in rows, one row per group"""
    groups = {}
    for k, cv in frames:
        g = k.rsplit("_", 1)[0]
        groups.setdefault(g, []).append((k, cv))
    fw = max(cv.w for _, cv in frames); fh = max(cv.h for _, cv in frames)
    cols = max(len(v) for v in groups.values())
    W, H = fw * cols, fh * len(groups)
    img = np.zeros((H, W, 4), np.uint8)
    atlas = {"frames": {}, "meta": {"app": "codemonkey.games egypt swarm", "image": f"{name}.png", "format": "RGBA8888",
                                    "size": {"w": W, "h": H}, "scale": "1", "note": note}}
    for gy, (g, fs) in enumerate(groups.items()):
        for gx, (k, cv) in enumerate(fs):
            x, y = gx * fw, gy * fh
            img[y:y + cv.h, x:x + cv.w] = cv.a
            atlas["frames"][k] = {"frame": {"x": x, "y": y, "w": cv.w, "h": cv.h}, "rotated": False, "trimmed": False,
                                  "spriteSourceSize": {"x": 0, "y": 0, "w": cv.w, "h": cv.h},
                                  "sourceSize": {"w": cv.w, "h": cv.h}, "pivot": {"x": 0.5, "y": 0.95}}
    Image.fromarray(img).save(f"{OUT}/{name}.png")
    json.dump(atlas, open(f"{OUT}/{name}.json", "w"), indent=1)
    big = Image.fromarray(img).resize((W * 4, H * 4), Image.NEAREST)
    bg = Image.new("RGBA", big.size, (38, 32, 52, 255)); bg.alpha_composite(big)
    bg.save(f"{OUT}/{name}-4x.png")
    return W, H


def humanoid_frames(fn):
    out = []
    for view, key in (("down", "down"), ("up", "up"), ("side", "right")):
        for f in range(4):
            out.append((f"{key}_walk_{f}", fn(view, f)))
    out += [(k.replace("right", "left"), cv.flip()) for k, cv in out if k.startswith("right")]
    return out


SHEETS = {
    "egypt-mummy": (humanoid_frames(mummy), "mummy, 28x36, walk in 4 directions"),
    "egypt-zombie": (humanoid_frames(zombie), "sand ghoul zombie, 28x36, walk in 4 directions"),
    "egypt-anubis": (humanoid_frames(anubis), "jackal guard with a was staff, 32x44, walk in 4 directions"),
    "egypt-cobra": ([(f"sway_{f}", cobra(f)) for f in range(4)], "gold cobra, 24x26, sway"),
    "egypt-scarab": ([(f"crawl_{f}", scarab("crawl", f)) for f in range(2)] + [(f"fly_{f}", scarab("fly", f)) for f in range(2)],
                     "gold scarab, 20x20, head up: crawl and fly"),
    "egypt-pyramid": ([(f"hop_{f}", minipyramid(f)) for f in range(4)], "cursed pyramid, 28x28, hop"),
    "egypt-boom": ([(f"boom_{f}", boom(f)) for f in range(6)], "gold blast, 32x32, 6 frames"),
}

if __name__ == "__main__":
    for name, (frames, note) in SHEETS.items():
        print(name, sheet(name, frames, note))
