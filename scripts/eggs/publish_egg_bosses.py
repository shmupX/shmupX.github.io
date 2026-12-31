#!/usr/bin/env python3
"""Publish the secret bosses to the shared catalog and make them a game's own.

    python3 scripts/eggs/publish_egg_bosses.py [--level rando] [--apply] [--backup DIR]

reads what scripts/eggs/build_egg_bosses.py wrote (static/games/2028-ai/assets/
egg_bosses.json and img/egg_bosses.png) and, with --apply, writes:

1. **The catalog**, through spriteX and shmupX: each boss's own atlas at
   shmupX/atlases/<name> ({json, png}, the frames that are its) and its record
   at shmupX/characters/<name>, `textureKey` naming that atlas. The names are
   CATALOG's: `burnout`, and `uglySister2028`, since the catalog's
   `uglySister` is somebody else's character.
2. **The level**, with --level: the bosses as the game's own secret bosses.
   Their frames go into the level's atlas (shmupX/levels/<level>/
   atlasImageDataURL and atlasFrames), stacked under its sheet the way
   mcp/lib/place.ts stacks a placed character, unless the level already holds
   those exact pixels; and their records go to shmupX/levels/<level>/
   secretBosses, which the level loader carries onto the recipe and the
   title's Easter egg turns up (eggArm in game.bundle.js). No boss slot of the
   level's is touched.

Without --apply nothing is written: it prints what would be. The database is
shared and open-write, so --apply first saves what it replaces (the level's
atlas, frame map and secretBosses, and any catalog entries of those names) to
--backup (a new temporary directory by default) and prints where.
Stdlib, numpy and Pillow; SHMUPX_DB names another database.
"""

import base64
import io
import json
import os
import sys
import tempfile
import time
import urllib.request

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.normpath(os.path.join(HERE, "..", "..", "static", "games", "2028-ai", "assets"))
DB = os.environ.get("SHMUPX_DB", "https://evil-invaders-default-rtdb.firebaseio.com").rstrip("/")
ROOT = "shmupX"

# The catalog name each boss is published under.
CATALOG = {"burnout": "burnout", "uglySister": "uglySister2028"}


def url(path):
    return f"{DB}/{ROOT}/{path}.json"


def get(path):
    with urllib.request.urlopen(url(path), timeout=120) as r:
        return json.loads(r.read().decode())


def put(path, value):
    body = json.dumps(value).encode()
    req = urllib.request.Request(url(path), data=body, method="PUT",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        r.read()
    return f"{ROOT}/{path}"


def data_url(img):
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def from_data_url(s):
    return Image.open(io.BytesIO(base64.b64decode(s.split(",", 1)[1]))).convert("RGBA")


def frame_entry(x, y, w, h):
    return {"frame": {"x": x, "y": y, "w": w, "h": h}, "rotated": False, "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": w, "h": h}, "sourceSize": {"w": w, "h": h}}


def decode_key(k):
    # A level's frame keys spell "." as U+2024, the database forbidding dots.
    return k.replace("\u2024", ".")


def crop(sheet, rect):
    f = rect["frame"]
    return sheet.crop((f["x"], f["y"], f["x"] + f["w"], f["y"] + f["h"]))


def shelf_pack(imgs, width=1024, pad=2):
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
    sheet = Image.new("RGBA", (width, y + shelf), (0, 0, 0, 0))
    for n, (x, y, w, h) in rects.items():
        sheet.alpha_composite(imgs[n], (x, y))
    return sheet, rects


def catalog_entries(data, sheet):
    """Each boss's atlas record and character record, as the catalog keeps
    them (mcp/lib/character.ts publishCharacter)."""
    out = {}
    for boss, rec in data["bosses"].items():
        name = CATALOG[boss]
        prefix = f"egg_{boss}_"
        imgs = {n: crop(sheet, r) for n, r in data["frames"].items() if n.startswith(prefix)}
        sub, rects = shelf_pack(imgs)
        frames = {n: frame_entry(*rects[n]) for n in sorted(rects)}
        atlas = {
            "json": json.dumps({"frames": frames, "meta": {
                "app": "scripts/eggs/publish_egg_bosses.py", "version": "1.0", "image": "atlas.png",
                "format": "RGBA8888", "scale": "1", "size": {"w": sub.width, "h": sub.height}}}),
            "png": data_url(sub),
        }
        character = dict(rec, textureKey=name)
        out[boss] = (name, atlas, character, len(frames))
    return out


def level_atlas(level, data, sheet):
    """The level's sheet and frame map with the bosses' frames in, or None
    when it already holds them, pixel for pixel."""
    frames = get(f"levels/{level}/atlasFrames") or {}
    sheet_url = get(f"levels/{level}/atlasImageDataURL")
    if not sheet_url:
        raise SystemExit(f"{ROOT}/levels/{level} has no atlas; nothing to put the bosses' art in.")
    before = from_data_url(sheet_url)
    have = {decode_key(k): v for k, v in frames.items()}
    same = True
    for n, r in data["frames"].items():
        mine = have.get(n)
        if not mine or (mine["frame"]["w"], mine["frame"]["h"]) != (r["frame"]["w"], r["frame"]["h"]):
            same = False
            break
        if not np.array_equal(np.asarray(crop(before, mine)), np.asarray(crop(sheet, r))):
            same = False
            break
    if same:
        return None, before, frames
    # Under the level's sheet, the incoming rects pushed down by its height,
    # as the level loader stacks a level onto game_asset.
    merged = Image.new("RGBA", (max(before.width, sheet.width), before.height + sheet.height), (0, 0, 0, 0))
    merged.alpha_composite(before, (0, 0))
    merged.alpha_composite(sheet, (0, before.height))
    out = dict(frames)
    for n, r in data["frames"].items():
        f = r["frame"]
        out[n] = frame_entry(f["x"], f["y"] + before.height, f["w"], f["h"])
    return (merged, out), before, frames


def main():
    args = sys.argv[1:]
    apply = "--apply" in args
    level = args[args.index("--level") + 1] if "--level" in args else None
    backup = args[args.index("--backup") + 1] if "--backup" in args else None
    with open(os.path.join(ASSETS, "egg_bosses.json")) as f:
        data = json.load(f)
    sheet = Image.open(os.path.join(ASSETS, data["meta"]["image"])).convert("RGBA")

    entries = catalog_entries(data, sheet)
    for boss, (name, atlas, character, n) in entries.items():
        print(f"catalog: {ROOT}/atlases/{name} ({n} frames, {len(atlas['png']) // 1024} KB) "
              f"and {ROOT}/characters/{name} ({character['name']}, {character['attackPattern']})")

    plan = None
    if level:
        plan, before, old_frames = level_atlas(level, data, sheet)
        if plan:
            merged, _ = plan
            print(f"level: {ROOT}/levels/{level} atlas {before.width}x{before.height} -> "
                  f"{merged.width}x{merged.height}, {len(data['frames'])} frames added")
        else:
            print(f"level: {ROOT}/levels/{level} already holds the bosses' art")
        print(f"level: {ROOT}/levels/{level}/secretBosses = {sorted(data['bosses'])}")

    if not apply:
        print("dry run: nothing written (--apply writes it)")
        return

    backup = backup or tempfile.mkdtemp(prefix="egg-bosses-backup-")
    os.makedirs(backup, exist_ok=True)
    saved = {"at": int(time.time()), "db": DB, "catalog": {}, "level": None}
    for boss, (name, _a, _c, _n) in entries.items():
        saved["catalog"][name] = {"atlas": get(f"atlases/{name}"), "character": get(f"characters/{name}")}
    if level:
        saved["level"] = {"name": level, "atlasFrames": old_frames,
                          "atlasImageDataURL": get(f"levels/{level}/atlasImageDataURL"),
                          "secretBosses": get(f"levels/{level}/secretBosses")}
    path = os.path.join(backup, f"backup-{saved['at']}.json")
    with open(path, "w") as f:
        json.dump(saved, f)
    print(f"backup: {path}")

    written = []
    for boss, (name, atlas, character, _n) in entries.items():
        # Art first: a record that arrives before its frames shows stock art.
        written.append(put(f"atlases/{name}", atlas))
        written.append(put(f"characters/{name}", character))
    if level:
        if plan:
            merged, frames = plan
            written.append(put(f"levels/{level}/atlasImageDataURL", data_url(merged)))
            written.append(put(f"levels/{level}/atlasFrames", frames))
        written.append(put(f"levels/{level}/secretBosses", data["bosses"]))
    for w in written:
        print("wrote", w)


if __name__ == "__main__":
    main()
