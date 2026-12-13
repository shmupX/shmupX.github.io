// The Phaser 4 half of the alien story: one scene that plays each frame of
// story.js at 256x480, upscaled with nearest-neighbour.
//
// It uses the Phaser the page loads as a classic script
// (/games/2028-ai/lib/phaser.min.js, the build every game on the site runs).
//
// A frame plays in four beats: the picture fades in, the title plate drops in,
// the caption box appears empty, then its lines type on a letter at a time.
// The words stay the frame's own pixels: each line is the text layer cropped
// a little wider every letter, and the empty box is the same layer with the
// line pixels painted over in the box's own colour.

import { FRAMES, H, W } from "./story.js";
import { sfx } from "../digi-story/sfx.js";

const ART = "/alien-story/art/";
const TYPE_MS = 42;

export function startStory(parent, { onReady, onEvent, onError }) {
  const P = globalThis.Phaser;
  if (!P) {
    onError?.("Phaser did not load.");
    return null;
  }
  let scene = null;
  let pending = 0;

  class StoryScene extends P.Scene {
    constructor() {
      super("story");
      this.gen = 0;
      this.layer = null;
      this.typing = null;
    }

    preload() {
      FRAMES.forEach((f, i) => {
        this.load.image(`bg${i}`, ART + f.bg);
        if (f.text) this.load.image(`text${i}`, ART + f.text);
      });
      this.load.on("loaderror", (file) => onError?.(`Could not load ${file.key}.`));
    }

    create() {
      scene = this;
      onReady?.(P.VERSION);
      this.showFrame(pending);
    }

    // Two layers made once per frame from its text layer: the caption box with
    // its words painted out in the box's own colour, and the words alone on
    // nothing (so typing them on over the box doesn't darken it twice).
    captionLayers(i, f) {
      const box = `box${i}`;
      const ink = `ink${i}`;
      if (this.textures.exists(box)) return { box, ink };
      const src = this.textures.get(`text${i}`).getSourceImage();
      const boxTex = this.textures.createCanvas(box, W, H);
      const inkTex = this.textures.createCanvas(ink, W, H);
      const bctx = boxTex.getContext();
      bctx.drawImage(src, 0, 0);
      const [bx, by, bw, bh] = f.box;
      const img = bctx.getImageData(bx, by, bw, bh);
      const words = inkTex.getContext().createImageData(bw, bh);
      const d = img.data;
      // The box's fill is the pixel just inside its border.
      const at = (x, y) => ((y - by) * bw + (x - bx)) * 4;
      const fill = d.slice(at(bx + 2, by + 2), at(bx + 2, by + 2) + 4);
      for (const [x, y, w, h] of this.lineRects(f)) {
        for (let yy = y; yy < y + h; yy++) {
          for (let xx = x; xx < x + w; xx++) {
            const p = at(xx, yy);
            const isFill = d[p] === fill[0] && d[p + 1] === fill[1] && d[p + 2] === fill[2] && d[p + 3] === fill[3];
            if (!isFill) words.data.set(d.subarray(p, p + 4), p);
            d.set(fill, p);
          }
        }
      }
      bctx.putImageData(img, bx, by);
      inkTex.getContext().putImageData(words, bx, by);
      boxTex.refresh();
      inkTex.refresh();
      return { box, ink };
    }

    lineRects(f) {
      const cell = f.cell ?? 6;
      const [, by, , bh] = f.box;
      return f.lines.map(([x, y, chars], n) => {
        const next = f.lines[n + 1];
        const bottom = next ? next[1] : by + bh - 2;
        return [x, y, chars * cell, bottom - y];
      });
    }

    // Whether a letter cell holds any ink (so spaces type on silently).
    inkMap(i, f) {
      const src = this.textures.get(`text${i}`).getSourceImage();
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(src, 0, 0);
      const cell = f.cell ?? 6;
      return this.lineRects(f).map(([x, y, w, h]) => {
        const d = ctx.getImageData(x, y, w, h).data;
        const cells = [];
        for (let cx = 0; cx < w; cx += cell) {
          let ink = false;
          for (let yy = 0; yy < h && !ink; yy++) {
            for (let xx = cx; xx < Math.min(cx + cell, w) && !ink; xx++) {
              const p = (yy * w + xx) * 4;
              ink = d[p + 3] > 200 && d[p] > 200 && d[p + 1] > 200 && d[p + 2] > 200;
            }
          }
          cells.push(ink);
        }
        return cells;
      });
    }

    wait(ms) {
      return new Promise((res) => this.time.delayedCall(ms, res));
    }

    tween(targets, props) {
      return new Promise((res) => this.tweens.add({ targets, ...props, onComplete: res }));
    }

    showFrame(i) {
      this.gen++;
      this.tweens.killAll();
      this.time.removeAllEvents();
      if (this.layer) this.layer.destroy();
      this.layer = this.add.container(0, 0);
      this.typing = null;
      this.play(i, this.gen).catch((e) => console.warn("[alien-story]", e));
    }

    async play(i, gen) {
      const f = FRAMES[i];
      const alive = () => gen === this.gen;

      const bg = this.add.image(0, 0, `bg${i}`).setOrigin(0).setAlpha(0);
      this.layer.add(bg);
      await this.tween(bg, { alpha: 1, duration: 450 });
      if (!alive() || !f.text) return this.done(gen);

      for (const [x, y, w, h] of f.pop ?? []) {
        const plate = this.add.image(0, 0, `text${i}`).setOrigin(0).setCrop(x, y, w, h);
        plate.y = -(y + h);
        this.layer.add(plate);
        sfx.whiff();
        await this.tween(plate, { y: 0, duration: 520, ease: "Bounce.easeOut" });
        if (!alive()) return;
      }

      if (!f.box) return this.done(gen);
      await this.wait(250);
      if (!alive()) return;
      const [bx, by, bw, bh] = f.box;
      const layers = this.captionLayers(i, f);
      const box = this.add.image(0, 6, layers.box).setOrigin(0).setCrop(bx, by, bw, bh).setAlpha(0);
      this.layer.add(box);
      await this.tween(box, { y: 0, alpha: 1, duration: 220 });
      if (!alive()) return;

      const cell = f.cell ?? 6;
      const ink = this.inkMap(i, f);
      const lines = this.lineRects(f).map(([x, y, w, h]) => {
        const img = this.add.image(0, 0, layers.ink).setOrigin(0).setVisible(false);
        this.layer.add(img);
        return { img, x, y, w, h };
      });
      const reveal = (n, chars) => {
        const l = lines[n];
        l.img.setVisible(chars > 0).setCrop(l.x, l.y, Math.min(l.w, chars * cell), l.h);
      };
      this.typing = { finish: () => lines.forEach((l, n) => reveal(n, f.lines[n][2])) };

      for (let n = 0; n < lines.length; n++) {
        for (let c = 1; c <= f.lines[n][2]; c++) {
          if (!alive() || !this.typing) return;
          reveal(n, c);
          if (ink[n][c - 1]) sfx.tick();
          await this.wait(TYPE_MS);
        }
        await this.wait(TYPE_MS * 3);
      }
      this.done(gen);
    }

    // Tap while typing: show every line at once.
    skip() {
      if (!this.typing) return false;
      this.typing.finish();
      this.typing = null;
      this.done(this.gen);
      return true;
    }

    done(gen) {
      if (gen !== this.gen) return;
      this.typing = null;
      onEvent?.({ type: "typed" });
    }
  }

  const game = new P.Game({
    type: P.AUTO,
    parent,
    width: W,
    height: H,
    pixelArt: true,
    backgroundColor: "#000000",
    scale: { mode: P.Scale.FIT, autoCenter: P.Scale.CENTER_BOTH },
    input: { mouse: false, touch: false, keyboard: false },
    audio: { noAudio: true },
    banner: false,
    scene: StoryScene,
  });

  return {
    show(i) {
      pending = i;
      if (scene) scene.showFrame(i);
    },
    // True when a tap finished the typing instead of moving on.
    skip() {
      return scene ? scene.skip() : false;
    },
    pause() {
      game.scene.pause("story");
    },
    resume() {
      game.scene.resume("story");
    },
    destroy() {
      game.destroy(true);
    },
  };
}
