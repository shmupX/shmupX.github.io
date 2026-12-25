// Title hook for 2028.Ai / foo: Ugly Sister descends into the title in a
// multi-phase arcade spectacle. The default title chrome (logo, scores,
// Press Start, Staff Roll) stays; this script owns the stage behind it.
//
// Frames (assets/img/ugly-sister):
//   0 grin + downward gold stream
//   1 charge: eye beams into a heart, gold stream curls into a spiral
//   2 climax: heart blast + sparking gold pillar
//   3 lunge: twin pink energy beams

const ASSET = "/games/2028-ai/assets/img/ugly-sister";
const STING = "/games/2028-ai/assets/sounds/scene_title/ugly_sister_sting.mp3";
const FRAME_KEYS = ["uglySister0", "uglySister1", "uglySister2", "uglySister3"];
const FRAME_FILES = FRAME_KEYS.map((k, i) => `${ASSET}/uglySister${i}.png`);
// Face centers, so a frame swap keeps her head in the same place even though
// hearts, beams, and the gold pillar make each texture a different size.
const FRAME_ORIGIN = [
  [0.600, 0.439],
  [0.337, 0.470],
  [0.301, 0.445],
  [0.305, 0.655],
];

const DEPTH_SKY = -2;
const DEPTH_FX = 20;
const DEPTH_HER = 30;
const DEPTH_UI = 100;
const SCALE = 0.42;
const REST_Y = 246;
// Face this high puts the gold stream on screen while the horns are still
// dropping in from above the logo.
const ENTER_Y = 28;

const PHASE = {
  ARRIVE: 0,
  DESCEND: 280,
  CHARGE: 2400,
  CLIMAX: 4200,
  LUNGE: 6000,
  HOLD: 7800,
  LOOP: 11000,
};

function play(scene, key, volume) {
  try {
    if (typeof scene.playSound === "function") scene.playSound(key, volume);
    else if (scene.sound) scene.sound.play(key, { volume: volume == null ? 0.6 : volume });
  } catch (_e) { /* audio may still be locked */ }
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("failed to load " + url));
    im.src = url;
  });
}

function ensureTextures(scene) {
  if (FRAME_KEYS.every((k) => scene.textures.exists(k))) return Promise.resolve();
  return Promise.all(FRAME_FILES.map(loadImage)).then((images) => {
    images.forEach((im, i) => {
      if (!scene.textures.exists(FRAME_KEYS[i])) scene.textures.addImage(FRAME_KEYS[i], im);
    });
  });
}

function hideBusyBackdrop(scene) {
  if (scene.bg && scene.bg.setVisible) scene.bg.setVisible(false);
  // titleG is the plate that slides across the middle of the stock title
  // (on this game, the statue head). It covers the descent, so it stays hidden.
  if (scene.titleG && scene.titleG.setVisible) scene.titleG.setVisible(false);
  // The previous foo title overlay, if a stale script left it around.
  const old = scene.__fooTitleOverlay;
  if (old && old.setVisible) old.setVisible(false);
}

function makeSky(scene, w, h) {
  const g = scene.add.graphics().setDepth(DEPTH_SKY).setScrollFactor(0);
  g.fillStyle(0x05010c, 1);
  g.fillRect(0, 0, w, h);
  // Arcade horizon grid, matching the spriteX remix reference.
  g.lineStyle(1, 0x2a1460, 0.85);
  const horizon = Math.round(h * 0.62);
  for (let i = 0; i <= 10; i++) {
    const y = horizon + i * i * 1.6;
    if (y > h) break;
    g.lineBetween(0, y, w, y);
  }
  for (let i = -8; i <= 8; i++) {
    g.lineBetween(w / 2, horizon, w / 2 + i * 28, h);
  }
  g.setName("uglySisterSky");
  return g;
}

function makeStars(scene, w, h) {
  const stars = [];
  for (let i = 0; i < 28; i++) {
    const s = scene.add.rectangle(
      Math.random() * w,
      Math.random() * h * 0.7,
      Math.random() < 0.3 ? 2 : 1,
      Math.random() < 0.3 ? 2 : 1,
      Math.random() < 0.5 ? 0xfff4b0 : 0xffffff,
      0.85,
    ).setDepth(DEPTH_SKY + 1);
    s.setData("vy", 0.08 + Math.random() * 0.18);
    s.setData("tw", Math.random() * Math.PI * 2);
    stars.push(s);
  }
  return stars;
}

function flash(scene, w, h, color, alpha, ms) {
  const r = scene.add.rectangle(w / 2, h / 2, w, h, color, alpha).setDepth(DEPTH_FX + 6);
  scene.tweens.add({
    targets: r,
    alpha: 0,
    duration: ms,
    onComplete: () => r.destroy(),
  });
}

function shockwave(scene, x, y) {
  const ring = scene.add.circle(x, y, 6, 0xffe27a, 0).setDepth(DEPTH_FX + 2);
  ring.setStrokeStyle(2, 0xfff1a8, 0.95);
  scene.tweens.add({
    targets: ring,
    radius: 90,
    alpha: 0,
    duration: 520,
    onUpdate: () => ring.setStrokeStyle(2, 0xfff1a8, ring.alpha),
    onComplete: () => ring.destroy(),
  });
}

function lightning(scene, w) {
  const g = scene.add.graphics().setDepth(DEPTH_FX + 3);
  g.lineStyle(2, 0xfff4a8, 0.95);
  let x = 20 + Math.random() * (w - 40);
  let y = 0;
  g.beginPath();
  g.moveTo(x, y);
  while (y < 180) {
    x += (Math.random() - 0.5) * 28;
    y += 12 + Math.random() * 16;
    g.lineTo(x, y);
  }
  g.strokePath();
  scene.tweens.add({
    targets: g,
    alpha: 0,
    duration: 180,
    onComplete: () => g.destroy(),
  });
}

function spawnSparks(scene, x, y, n, color) {
  for (let i = 0; i < n; i++) {
    const p = scene.add.rectangle(x, y, 2, 2, color, 1).setDepth(DEPTH_FX + 4);
    const ang = Math.random() * Math.PI * 2;
    const dist = 12 + Math.random() * 46;
    scene.tweens.add({
      targets: p,
      x: x + Math.cos(ang) * dist,
      y: y + Math.sin(ang) * dist + 10,
      alpha: 0,
      duration: 280 + Math.random() * 320,
      onComplete: () => p.destroy(),
    });
  }
}

function beam(scene, x, y, length, color) {
  const b = scene.add.rectangle(x, y, length, 3, color, 0.95).setDepth(DEPTH_FX + 1);
  b.setOrigin(0, 0.5);
  b.setData("uglySisterFx", true);
  scene.tweens.add({
    targets: b,
    scaleX: 1.8,
    alpha: 0,
    duration: 380,
    onComplete: () => b.destroy(),
  });
  return b;
}

function setFrame(her, key) {
  if (!her || !her.active) return;
  const index = FRAME_KEYS.indexOf(key);
  if (her.texture.key !== key) her.setTexture(key);
  if (index >= 0) her.setOrigin(FRAME_ORIGIN[index][0], FRAME_ORIGIN[index][1]);
}

function raiseChrome(scene) {
  const names = [
    "logo",
    "subTitle",
    "startText",
    "copyright",
    "scoreTitleImg",
    "worldBestLabel",
    "highScoreText",
    "scoreSyncLabel",
    "godBestText",
    "contestText",
    "contestBtn",
    "staffrollBtn",
    "howtoBtn",
    "twitterBtn",
    "staffRollPanel",
  ];
  for (const n of names) {
    const o = scene[n];
    if (!o || o.active === false) continue;
    if (o.setDepth) o.setDepth(DEPTH_UI);
    if (scene.children.bringToTop) scene.children.bringToTop(o);
  }
}

function buildShow(scene) {
  const w = scene.scale.width;
  const h = scene.scale.height;
  hideBusyBackdrop(scene);

  const sky = makeSky(scene, w, h);
  const stars = makeStars(scene, w, h);
  const her = scene.add.sprite(w / 2, ENTER_Y, FRAME_KEYS[0])
    .setOrigin(FRAME_ORIGIN[0][0], FRAME_ORIGIN[0][1])
    .setScale(SCALE)
    .setDepth(DEPTH_HER)
    .setName("uglySister");
  her.setAlpha(0);

  const state = {
    t0: scene.time.now,
    phase: -1,
    sky,
    stars,
    her,
    sting: null,
    cleaned: false,
  };
  scene.__uglySisterTitle = state;

  const sting = new Audio(STING);
  sting.preload = "auto";
  sting.volume = 0.55;
  state.sting = sting;

  scene.tweens.add({
    targets: her,
    alpha: 1,
    duration: 280,
    delay: 200,
  });

  return state;
}

function enterPhase(scene, state, phase) {
  const her = state.her;
  const w = scene.scale.width;
  if (phase === 0) {
    play(scene, "se_barrier_start", 0.45);
    lightning(scene, w);
    try { state.sting && state.sting.play().catch(() => {}); } catch (_e) {}
  } else if (phase === 1) {
    setFrame(her, FRAME_KEYS[0]);
    play(scene, "se_shoot", 0.4);
    scene.tweens.add({
      targets: her,
      y: REST_Y,
      duration: 1700,
      ease: "Cubic.easeIn",
    });
  } else if (phase === 2) {
    setFrame(her, FRAME_KEYS[1]);
    play(scene, "se_shoot_b", 0.5);
    play(scene, "voice_another_fighter", 0.35);
    scene.tweens.add({
      targets: her,
      scaleX: SCALE * 1.06,
      scaleY: SCALE * 1.06,
      yoyo: true,
      duration: 220,
      repeat: 3,
    });
  } else if (phase === 3) {
    setFrame(her, FRAME_KEYS[2]);
    play(scene, "se_sp_explosion", 0.7);
    play(scene, "se_explosion", 0.55);
    play(scene, "voice_fight", 0.45);
    flash(scene, scene.scale.width, scene.scale.height, 0xfff3b0, 0.38, 180);
    shockwave(scene, her.x, her.y + her.displayHeight * 0.42);
    spawnSparks(scene, her.x, her.y + her.displayHeight * 0.38, 22, 0xffe27a);
    spawnSparks(scene, her.x, her.y, 10, 0xff5ad0);
    try { scene.cameras.main.shake(280, 0.012); } catch (_e) {}
    scene.tweens.add({
      targets: her,
      y: REST_Y + 8,
      duration: 90,
      yoyo: true,
    });
  } else if (phase === 4) {
    setFrame(her, FRAME_KEYS[3]);
    play(scene, "se_sp", 0.55);
    play(scene, "se_shoot_b", 0.5);
    beam(scene, her.x + 10, her.y - 6, 70, 0xff4ec8);
    beam(scene, her.x + 10, her.y + 4, 54, 0xff9ae8);
    spawnSparks(scene, her.x + 48, her.y, 12, 0xff6ad8);
    scene.tweens.add({
      targets: her,
      x: scene.scale.width / 2 + 16,
      duration: 180,
      yoyo: true,
      ease: "Quad.easeOut",
    });
    flash(scene, scene.scale.width, scene.scale.height, 0xff4ec8, 0.28, 160);
  } else if (phase === 5) {
    setFrame(her, FRAME_KEYS[0]);
    her.x = scene.scale.width / 2;
    scene.tweens.add({
      targets: her,
      y: REST_Y - 4,
      duration: 700,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
  }
}

function phaseAt(elapsed) {
  if (elapsed >= PHASE.HOLD) return 5;
  if (elapsed >= PHASE.LUNGE) return 4;
  if (elapsed >= PHASE.CLIMAX) return 3;
  if (elapsed >= PHASE.CHARGE) return 2;
  if (elapsed >= PHASE.DESCEND) return 1;
  return 0;
}

function tickStars(state, h) {
  for (const s of state.stars) {
    if (!s.active) continue;
    s.y += s.getData("vy");
    s.setData("tw", s.getData("tw") + 0.08);
    s.setAlpha(0.35 + 0.55 * (0.5 + 0.5 * Math.sin(s.getData("tw"))));
    if (s.y > h * 0.72) s.y = 0;
  }
}

export default {
  onStart(ctx) {
    const scene = ctx.scene;
    hideBusyBackdrop(scene);
    ensureTextures(scene).then(() => {
      if (!scene.sys || !scene.sys.isActive()) return;
      if (scene.__uglySisterTitle) return;
      buildShow(scene);
    }).catch((e) => console.error("[ugly sister title] art failed:", e));

    // Load the sting into Phaser's cache when the loader is free, so a later
    // loop can use the scene sound manager as well as HTMLAudio.
    try {
      if (scene.cache && scene.cache.audio && !scene.cache.audio.exists("ugly_sister_sting")) {
        scene.load.audio("ugly_sister_sting", STING);
        scene.load.start();
      }
    } catch (_e) {}

    ctx.onCleanup(() => {
      const st = scene.__uglySisterTitle;
      if (!st) return;
      try { st.sting && st.sting.pause(); } catch (_e) {}
      scene.__uglySisterTitle = null;
    });
  },

  update(ctx) {
    const scene = ctx.scene;
    hideBusyBackdrop(scene);
    const state = scene.__uglySisterTitle;
    if (!state || !state.her || !state.her.active) return;

    const elapsed = (scene.time.now - state.t0) % PHASE.LOOP;
    if (elapsed < 40 && state.phase === 5) {
      // Restart the descent after the hold, without stacking tweens forever.
      scene.tweens.killTweensOf(state.her);
      setFrame(state.her, FRAME_KEYS[0]);
      state.her.setScale(SCALE);
      state.her.setPosition(scene.scale.width / 2, ENTER_Y);
      state.her.setAlpha(1);
      state.phase = -1;
      state.t0 = scene.time.now;
    }

    const phase = phaseAt(elapsed);
    if (phase !== state.phase) {
      state.phase = phase;
      enterPhase(scene, state, phase);
    }

    if (phase === 0 && Math.random() < 0.04) lightning(scene, scene.scale.width);
    if (phase === 2 && Math.random() < 0.08) spawnSparks(scene, state.her.x, state.her.y, 2, 0xff7ae0);
    if (phase === 3 && Math.random() < 0.2) {
      spawnSparks(scene, state.her.x, state.her.y + state.her.displayHeight * 0.4, 2, 0xffe27a);
    }

    tickStars(state, scene.scale.height);
    raiseChrome(scene);
  },
};
