// The parade under the STAFF ROLL, as the game draws it (StaffRollPanel's
// _rollActive / _drawRollStage / _drawRollTurn in game.bundle.js), on a 2D
// canvas at the game's own 320-wide resolution. Every motion, lap turn and
// timing comes from the record (roll.staff.roll) and the game's helpers
// (roll.pose, roll.seconds); this file only draws them.
import { spriteOf, faceOf, fitScale, drawFrame } from "./roll.js";

export const W = 320;
export const H = 100;
// The game's floor is y 412 on its 480-high card; here it is y 86.
const OFF = 412 - 86;
const FLOOR = 412 - OFF;
const LEFT = 26, RIGHT = W - 26;
const TAG = "#7fd8ff";
const RED = "#ff3c40"; // the husk's tint, 16727104 in the game
const ENFONT = "8px athenaFont, Arial";
const JAFONT = '10px athenaFont, "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", Meiryo, sans-serif';
const JA = /[\u3000-\u9fff]/;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Parade {
  constructor(roll, sheets) {
    this.roll = roll;
    this.sheets = sheets;
    this.t = 0;
    this.lap = 0;
    this.anim = 0;
    this.spot = null;
    this.filter = null;
    this.cache = new Map();
  }

  sprite(key, maxH, maxW) {
    const id = `${key}|${maxH}|${maxW}`;
    if (!this.cache.has(id)) {
      const s = spriteOf(this.roll, this.sheets, key);
      this.cache.set(id, s && { ...s, scale: fitScale(s.frames[0], maxH, maxW) });
    }
    return this.cache.get(id);
  }

  face(person) {
    const id = `face|${person.id}`;
    if (!this.cache.has(id)) {
      const s = faceOf(this.roll, this.sheets, person);
      this.cache.set(id, s && { ...s, scale: fitScale(s.frames[0], 24, 32) });
    }
    return this.cache.get(id);
  }

  seconds(type) {
    return this.roll.seconds[type] || 6;
  }

  step(dt) {
    const rec = this.roll.staff.roll;
    this.anim += dt;
    if (this.spot) {
      this.spot.t += dt;
      if (this.spot.t >= this.seconds(this.spot.type)) this.spot = null;
      return;
    }
    const d = rec.duration;
    if (rec.loop && this.t + dt >= d) this.lap++;
    this.t = rec.loop ? (this.t + dt) % d : Math.min(d, this.t + dt);
  }

  /** The person crosses the floor alone, in the motion the roll gives them. */
  spotlight(person) {
    const e = this.roll.staff.roll.events.find((ev) => ev.who === person.id);
    this.spot = { at: 0, type: e ? e.type : "walk", who: person.id, from: e && e.from, t: 0 };
  }

  seek(k) {
    this.t = clamp(k, 0, 0.999) * this.roll.staff.roll.duration;
    this.spot = null;
  }

  active() {
    if (this.spot) return [{ event: this.spot, k: this.spot.t / this.seconds(this.spot.type) }];
    const rec = this.roll.staff.roll;
    const d = rec.duration;
    const out = [];
    for (const e of rec.events) {
      const len = this.seconds(e.type);
      const local = rec.loop ? (((this.t - e.at) % d) + d) % d : this.t - e.at;
      if (local < 0 || local >= len) continue;
      const person = this.roll.person(e.who);
      if (this.filter && (!person || person.roles.indexOf(this.filter) < 0)) continue;
      out.push({ event: e, k: local / len });
    }
    return out;
  }

  frameAt(s, clock) {
    return s.frames[Math.floor(clock * (s.fps || 8)) % s.frames.length];
  }

  draw(ctx, lang) {
    const roll = this.roll;
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = "#888888";
    ctx.fillRect(20, FLOOR + 1, W - 40, 1);
    ctx.restore();

    let jolt = [0, 0];
    const layers = { body: [], over: [], tags: [] };
    for (const { event: e, k } of this.active()) {
      const person = roll.person(e.who);
      if (!person) continue;
      const face = this.face(person);
      let pose = roll.pose(e.type, k);
      let turn = null;
      if (e.turns && e.turns.length) {
        const lap = this.spot ? 0 : this.lap - (this.t < e.at ? 1 : 0);
        const n = e.turns.length;
        turn = e.turns[((lap % n) + n) % n];
      }
      if (turn && turn.dies != null) pose = { x: Math.min(pose.x, roll.pose(e.type, turn.dies).x), dy: 0, facing: pose.facing };
      const rtl = e.from === "right";
      const x = rtl ? RIGHT - pose.x * (RIGHT - LEFT) : LEFT + pose.x * (RIGHT - LEFT);
      const y = FLOOR - pose.dy;
      const a = { x: Math.round(x), y: Math.round(y), alpha: 1, tint: null, flip: rtl ? pose.facing > 0 : pose.facing < 0 };
      const h = face ? face.frames[0].sh * face.scale : 0;
      const top = face ? y - h : y;
      const role = roll.role(person.roles[0]);
      const tagText = e.tag || person.tagline || (lang === "ja" && role.ja ? role.ja : role.en);
      const tag = { text: tagText, x, y: Math.round(top - 2), alpha: 1 };
      if (face && turn) jolt = this.turn(e, turn, a, tag, face, k, top, y, layers) || jolt;
      if (face) {
        const f = this.frameAt(face, this.anim);
        layers.body.push(() => drawFrame(ctx, face.sheet, f, a.x, a.y, face.scale, { flip: a.flip, alpha: a.alpha, tint: a.tint }));
      }
      layers.tags.push(() => this.text(ctx, tag));
    }
    ctx.save();
    ctx.translate(jolt[0], jolt[1]);
    for (const op of [...layers.body, ...layers.over, ...layers.tags]) op(ctx);
    ctx.restore();

    const d = roll.staff.roll.duration;
    ctx.fillStyle = "#333333";
    ctx.fillRect(20, H - 2, W - 40, 2);
    ctx.fillStyle = "#ffff00";
    ctx.fillRect(20, H - 2, Math.round((W - 40) * (this.t / d)), 2);
  }

  text(ctx, tag) {
    const ja = JA.test(tag.text);
    ctx.save();
    ctx.font = ja ? JAFONT : ENFONT;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    const half = ctx.measureText(tag.text).width / 2;
    const tx = Math.round(clamp(tag.x, 16 + half, W - 16 - half));
    ctx.globalAlpha = tag.alpha;
    ctx.fillStyle = "#000000";
    ctx.fillText(tag.text, tx + 1, tag.y + 1);
    ctx.fillStyle = TAG;
    ctx.fillText(tag.text, tx, tag.y);
    ctx.restore();
  }

  // A walker's turn for this lap: an attack, a boss's death, or a change into
  // another body. Returns the stage's jolt while a change tears in.
  turn(e, turn, a, tag, face, k, top, floor, layers) {
    const len = this.seconds(e.type);
    const h = face.frames[0].sh * face.scale;
    let jolt = null;
    if (turn.attack) this.attack(e, turn.attack, k, top, floor, layers);
    if (turn.dies != null) {
      const t = (k - turn.dies) * len;
      if (t >= 0) {
        const SHAKE = [[4, -2], [-3, 1], [2, -1], [-2, 1], [1, 1], [0, 0]];
        if (t < 0.6) {
          const o = SHAKE[Math.floor(t / 0.06) % SHAKE.length];
          a.x += o[0] / 2;
          a.y += o[1] / 2;
        }
        const fade = clamp((t - 0.6) / 0.3, 0, 1);
        a.alpha = 1 - fade;
        tag.alpha = 1 - fade;
        const boom = this.sprite("explosion", 20, 20);
        const SPOTS = [[-5, 0.35], [6, 0.6], [-2, 0.75], [4, 0.45]];
        if (boom) {
          for (let n = 0; n < 4; n++) {
            const bt = t - n * 0.18;
            const f = Math.floor(bt * 18);
            if (bt < 0 || f >= boom.frames.length) continue;
            const bx = Math.round(a.x + SPOTS[n][0]), by = Math.round(floor - h * SPOTS[n][1]);
            layers.over.push((ctx) => drawFrame(ctx, boom.sheet, boom.frames[f], bx, by, boom.scale, { originY: 0.5 }));
          }
        }
      }
    }
    if (turn.becomes) {
      const alt = this.sprite(turn.becomes, 32, 24);
      if (!alt) return null;
      const m = turn.morph || [0, 0];
      const husk = [[2, -1], [-2, 0], [1, 1], [-1, -1], [0, 1]];
      if (k < m[0]) {
        const jt = husk[Math.floor((k * len) / 0.07) % husk.length];
        a.x += jt[0];
        a.y += jt[1];
        a.alpha = 0.4 + 0.15 * Math.sin(k * len * 40);
        a.tint = RED;
        return null;
      }
      const p = clamp((k - m[0]) / Math.max(1e-3, m[1] - m[0]), 0, 1);
      const f = alt.frames[Math.min(alt.frames.length - 1, Math.floor(p * alt.frames.length))];
      const white = p < 0.5 && Math.floor(p * 16) % 2 === 0;
      const ax = a.x, ay = a.y, flip = a.flip;
      layers.over.push((ctx) => drawFrame(ctx, alt.sheet, f, ax, ay, alt.scale, { flip, fill: white ? "#ffffff" : null }));
      a.tint = RED;
      a.alpha = Math.max(0, 0.5 - p * 2);
      const mt = (k - m[0]) * len;
      if (mt < 0.35) {
        const jl = husk[Math.floor(mt / 0.05) % husk.length];
        jolt = [jl[0] * 2, jl[1] * 2];
        const fa = 0.85 * (1 - mt / 0.35);
        layers.over.push((ctx) => {
          ctx.save();
          ctx.globalAlpha = fa;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(16, floor - 30 - 36, W - 32, 72);
          ctx.restore();
        });
      }
      const boom = this.sprite("explosion", 20, 20);
      const IN = [[-14, 0.3], [13, 0.55], [-10, 0.8], [11, 0.2]];
      if (boom) {
        for (let q = 0; q < 4; q++) {
          const qt = mt - q * 0.08;
          const qf = Math.floor(qt * 18);
          if (qt < 0 || qf >= boom.frames.length) continue;
          const pull = qf / boom.frames.length;
          const bx = Math.round(a.x + IN[q][0] * (1 - pull)), by = Math.round(floor - h * IN[q][1]);
          const bf = boom.frames[boom.frames.length - 1 - qf];
          layers.over.push((ctx) => drawFrame(ctx, boom.sheet, bf, bx, by, boom.scale, { originY: 0.5 }));
        }
      }
      tag.y = Math.min(tag.y, a.y - f.sh * alt.scale - 2);
    }
    return jolt;
  }

  // Thrown things leave the hand at their points of the walk, arc forward
  // over FLIGHT seconds and land ahead, gone at the card's edge.
  attack(e, at, k, top, floor, layers) {
    const FLIGHT = 1.2, REACH = 150, ARC = 22;
    const len = this.seconds(e.type);
    const shot = this.sprite(at.with, 16, 20);
    if (!shot) return;
    for (const p of at.at) {
      const u = ((k - p) * len) / FLIGHT;
      const x0 = LEFT + this.roll.pose(e.type, p).x * (RIGHT - LEFT);
      const x = x0 + 6 + u * REACH;
      const hand = top + (floor - top) * 0.45;
      const y = hand + (floor - hand) * u - Math.sin(u * Math.PI) * ARC;
      if (u < 0 || u >= 1 || x >= W - 16) continue;
      const f = this.frameAt(shot, this.anim);
      layers.over.push((ctx) => drawFrame(ctx, shot.sheet, f, Math.round(x), Math.round(y), shot.scale));
    }
  }
}
