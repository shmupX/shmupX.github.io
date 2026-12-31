#!/usr/bin/env python3
"""Render static/palettes/shmupx-palette-legend.png.

House-style tokens on the left (XBOX | XBOX 360 | Nintendo) and the 2028.Ai
paint colors on the right, on a #0a0a0a ground. Run from the repo root:

    python3 scripts/build-palette-legend.py
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "static" / "palettes" / "shmupx-palette-legend.png"

BG = (10, 10, 10, 255)
INK = (223, 255, 196, 255)
DIM = (160, 180, 150, 255)
LINE = (40, 70, 40, 255)
ACCENT = (156, 255, 107, 255)
GOLD = (255, 210, 74, 255)

def load_palettes() -> dict:
    deno = shutil.which("deno") or str(Path.home() / ".deno" / "bin" / "deno")
    raw = subprocess.check_output(
        [
            deno,
            "eval",
            "--quiet",
            'import { allPalettesJson } from "./lib/palettes.ts"; console.log(allPalettesJson());',
        ],
        cwd=ROOT,
        text=True,
    )
    return json.loads(raw)


def token_css(token: dict | None) -> str:
    if not token:
        return ""
    return token.get("rgba") or token["hex"]


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    names = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for path in names:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def parse_color(value: str) -> tuple[int, int, int, int] | None:
    if not value:
        return None
    v = value.strip()
    if v.startswith("#") and len(v) == 7:
        return (int(v[1:3], 16), int(v[3:5], 16), int(v[5:7], 16), 255)
    if v.startswith("rgba(") and v.endswith(")"):
        parts = [p.strip() for p in v[5:-1].split(",")]
        r, g, b = (int(float(parts[0])), int(float(parts[1])), int(float(parts[2])))
        a = int(round(float(parts[3]) * 255))
        return (r, g, b, a)
    raise ValueError(value)


def blend(dst: Image.Image, xy: tuple[int, int, int, int], color: tuple[int, int, int, int]) -> None:
    overlay = Image.new("RGBA", dst.size, (0, 0, 0, 0))
    ImageDraw.Draw(overlay).rectangle(xy, fill=color)
    dst.alpha_composite(overlay)


def checker(draw: ImageDraw.ImageDraw, xy: tuple[int, int, int, int], step: int = 8) -> None:
    x0, y0, x1, y1 = xy
    for y in range(y0, y1, step):
        for x in range(x0, x1, step):
            fill = (28, 28, 28, 255) if ((x // step) + (y // step)) % 2 == 0 else (18, 18, 18, 255)
            draw.rectangle((x, y, min(x + step, x1) - 1, min(y + step, y1) - 1), fill=fill)


def main() -> None:
    data = load_palettes()
    house = data["shmupx"]
    y2028 = data["2028"]
    width, height = 1800, 1480
    img = Image.new("RGBA", (width, height), BG)
    draw = ImageDraw.Draw(img)
    title = font(36, bold=True)
    head = font(18, bold=True)
    body = font(14)
    small = font(12)
    tiny = font(11)

    draw.text((40, 28), "SHMUPX PALETTE LEGEND", font=title, fill=ACCENT)
    draw.text((40, 76), "codemonkey.games/palettes   ·   tap a swatch on the page to copy its hex", font=body, fill=DIM)

    left = 40
    right_split = 1120
    top = 120

    draw.text((left, top), "HOUSE STYLE", font=head, fill=INK)
    draw.text((left + 220, top + 4), "XBOX", font=small, fill=DIM)
    draw.text((left + 500, top + 4), "XBOX 360", font=small, fill=DIM)
    draw.text((left + 780, top + 4), "NINTENDO", font=small, fill=DIM)

    row_h = 58
    y = top + 36
    sw = 250
    sh = 28
    for tok, sample in house["nintendo"].items():
        role = sample["role"]
        draw.text((left, y), f"--{tok}", font=small, fill=GOLD)
        draw.text((left, y + 18), role, font=tiny, fill=DIM)
        values = (
            token_css(house["xbox"].get(tok)),
            token_css(house["xbox360"].get(tok)),
            token_css(house["nintendo"].get(tok)),
        )
        for i, value in enumerate(values):
            x = left + 210 + i * 290
            box = (x, y + 6, x + sw, y + 6 + sh)
            checker(draw, box)
            color = parse_color(value)
            if color is None:
                draw.rectangle(box, outline=LINE)
                draw.text((x + 8, y + 36), "—", font=tiny, fill=DIM)
            else:
                blend(img, box, color)
                draw.rectangle(box, outline=(255, 255, 255, 50))
                draw.text((x, y + 36), value, font=tiny, fill=INK)
        y += row_h

    draw.line((right_split - 24, 120, right_split - 24, height - 40), fill=LINE, width=1)
    draw.text((right_split, top), "2028", font=head, fill=GOLD)
    draw.text((right_split, top + 28), "2028.Ai paint colors", font=small, fill=DIM)

    y = top + 64
    card_h = 84
    for color in y2028:
        name, hex_, use = color["name"], color["hex"], color["usage"]
        box = (right_split, y, right_split + 92, y + 64)
        checker(draw, box)
        color = parse_color(hex_)
        assert color is not None
        blend(img, box, color)
        draw.rectangle(box, outline=(255, 255, 255, 50))
        draw.text((right_split + 108, y + 4), name.upper(), font=small, fill=INK)
        draw.text((right_split + 108, y + 26), hex_, font=body, fill=GOLD)
        draw.text((right_split + 108, y + 48), use, font=tiny, fill=DIM)
        y += card_h

    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.convert("RGB").save(OUT, "PNG", optimize=True)
    print(f"wrote {OUT.relative_to(ROOT)} ({width}x{height})")


if __name__ == "__main__":
    main()
