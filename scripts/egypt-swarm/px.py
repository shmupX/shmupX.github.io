# Tiny pixel-art kit: shaded primitives on an RGBA numpy canvas, auto outline.
import numpy as np, math

OL = (24, 16, 12)

RAMPS = {
    "bandage": [(250, 242, 222), (232, 216, 182), (196, 174, 134), (140, 116, 86)],
    "gold":    [(255, 244, 170), (255, 210, 72), (222, 158, 30), (150, 92, 22)],
    "lapis":   [(96, 166, 226), (34, 116, 192), (20, 62, 128), (12, 36, 88)],
    "jackal":  [(98, 104, 136), (52, 56, 84), (32, 32, 54), (18, 16, 30)],
    "zskin":   [(176, 196, 122), (132, 158, 92), (94, 118, 70), (60, 80, 50)],
    "robe":    [(206, 182, 140), (168, 140, 100), (126, 100, 72), (86, 66, 48)],
    "skin":    [(226, 142, 96), (196, 112, 66), (156, 80, 58), (112, 54, 44)],
    "stone":   [(160, 128, 172), (112, 86, 130), (76, 58, 96), (48, 36, 64)],
    "cream":   [(255, 246, 214), (240, 222, 176), (206, 182, 136), (160, 132, 96)],
    "hair":    [(70, 56, 52), (44, 34, 34), (30, 22, 24), (18, 12, 14)],
    "green":   [(120, 210, 150), (52, 164, 110), (30, 110, 80), (18, 70, 54)],
}
LIGHT = (-0.55, -0.83)  # from the top left, like the hero


class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.a = np.zeros((h, w, 4), np.uint8)

    def px(self, x, y, col):
        x, y = int(x), int(y)
        if 0 <= x < self.w and 0 <= y < self.h:
            self.a[y, x] = (*col[:3], 255)

    def tone(self, ramp, L):
        r = RAMPS[ramp]
        return r[0] if L > 0.5 else r[1] if L > -0.15 else r[2] if L > -0.65 else r[3]

    def ellipse(self, cx, cy, rx, ry, ramp, flat=False, bias=0.0):
        for y in range(int(cy - ry - 1), int(cy + ry + 2)):
            for x in range(int(cx - rx - 1), int(cx + rx + 2)):
                dx, dy = (x + 0.5 - cx) / max(rx, 0.5), (y + 0.5 - cy) / max(ry, 0.5)
                d = dx * dx + dy * dy
                if d <= 1.0:
                    nz = math.sqrt(max(0, 1 - d))
                    L = -(dx * LIGHT[0] + dy * LIGHT[1]) * 0.9 + nz * 0.25 - 0.2 + bias
                    self.px(x, y, self.tone(ramp, 0.2 + bias if flat else L))

    def rect(self, x0, y0, x1, y1, ramp, bias=0.0):
        """inclusive; shaded as a cylinder running vertically"""
        w = max(1, x1 - x0)
        for y in range(int(y0), int(y1) + 1):
            for x in range(int(x0), int(x1) + 1):
                fx = (x - x0) / w * 2 - 1 if x1 > x0 else 0
                L = -fx * 0.8 + 0.15 + bias - (0.25 if y == y1 else 0)
                self.px(x, y, self.tone(ramp, L))

    def poly(self, pts, ramp, bias=0.0):
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        cx, cy = sum(xs) / len(xs), sum(ys) / len(ys)
        rx, ry = max(1, (max(xs) - min(xs)) / 2), max(1, (max(ys) - min(ys)) / 2)
        for y in range(int(min(ys)), int(max(ys)) + 1):
            for x in range(int(min(xs)), int(max(xs)) + 1):
                if inside(x + 0.5, y + 0.5, pts):
                    dx, dy = (x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry
                    L = -(dx * LIGHT[0] + dy * LIGHT[1]) * 0.7 + bias
                    self.px(x, y, self.tone(ramp, L))

    def line(self, x0, y0, x1, y1, col, thick=1):
        n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
        for i in range(n + 1):
            t = i / max(1, n)
            x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            for ox in range(thick):
                for oy in range(thick):
                    self.px(round(x) + ox - thick // 2, round(y) + oy - thick // 2, col)

    def limb(self, x0, y0, x1, y1, r, ramp, bias=0.0):
        """a rounded capsule from (x0,y0) to (x1,y1)"""
        L2 = (x1 - x0) ** 2 + (y1 - y0) ** 2
        for y in range(int(min(y0, y1) - r - 1), int(max(y0, y1) + r + 2)):
            for x in range(int(min(x0, x1) - r - 1), int(max(x0, x1) + r + 2)):
                px, py = x + 0.5, y + 0.5
                t = 0 if L2 == 0 else max(0, min(1, ((px - x0) * (x1 - x0) + (py - y0) * (y1 - y0)) / L2))
                qx, qy = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
                dx, dy = (px - qx) / r, (py - qy) / r
                if dx * dx + dy * dy <= 1:
                    L = -(dx * LIGHT[0] + dy * LIGHT[1]) * 0.85 + bias
                    self.px(x, y, self.tone(ramp, L))

    def outline(self, col=OL):
        a = self.a
        al = a[..., 3] > 0
        pad = np.pad(al, 1)
        nb = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
        edge = nb & ~al
        a[edge] = (*col, 255)
        return self

    def flip(self):
        c = Canvas(self.w, self.h)
        c.a = self.a[:, ::-1].copy()
        return c

    def shift(self, dx, dy):
        c = Canvas(self.w, self.h)
        c.a = np.roll(np.roll(self.a, dy, 0), dx, 1)
        return c


def inside(x, y, pts):
    c = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-9) + xi:
            c = not c
        j = i
    return c
