// deno-lint-ignore-file no-unused-vars -- one file of several joined into main.js; what is defined here is used by the files after it.
// codemonkey.games launcher, PS2 skin — the screens.
//
// The browser launcher's dashboard (svelte-src/Dashboard.svelte), drawn for a
// TV and a DualShock: the orb and the four-row main menu, then one list
// screen per row. What each row means on a PS2:
//
//   Games     every AthenaEnv build on the disc, the USB stick or a memory
//             card (the browser's GAMES list is the editor's games; these are
//             the same games, exported by `deno task build:ps2`)
//   eShop     the codemonkey.games catalog as it was when this disc was
//             built, each title marked ON THIS CONSOLE or where it plays
//   Settings  theme (XBOX / XBOX 360 / NINTENDO), glow colour, scanlines
//   System    the browser's Desktop row: homebrew ELFs to launch
//             (uLaunchELF, OPL...), console info, and the way out

const MAIN_MENU = [
  { id: "games", label: "Games", tag: "01 / disc.io", num: "0x01" },
  { id: "eshop", label: "eShop", tag: "02 / net.shop", num: "0x02" },
  { id: "settings", label: "Settings", tag: "03 / config", num: "0x03" },
  { id: "system", label: "System", tag: "04 / sys.elf", num: "0x04" },
];

const SETTINGS_DEFAULTS = { theme: "xbox", hue: DEFAULT_HUE, scanlines: true };

const ROW_H = 30;
const REPEAT_DELAY = 18;
const REPEAT_EVERY = 5;

const cmgState = {
  W: 640,
  H: 448,
  frame: 0,
  screen: "dashboard",
  menuSel: 0,
  lists: { games: 0, eshop: 0, settings: 0, system: 0 },
  settings: Object.assign({}, SETTINGS_DEFAULTS),
  savedTo: null,
  pal: null,
  games: [],
  apps: [],
  catalog: { eshop: [], games: [] },
  toast: null,
  toastUntil: 0,
  launching: null,
  launchAt: 0,
  held: {},
  info: { ram: null, ramTotal: null, temp: null },
  version: globalThis.__CMG_LAUNCHER_VERSION__ || "dev",
};

let cmgPad = null;

function applyTheme() {
  const s = cmgState.settings;
  if (!THEMES.some((t) => t.id === s.theme)) s.theme = "xbox";
  if (typeof s.hue !== "number") s.hue = DEFAULT_HUE;
  cmgState.pal = buildPalette(s.theme, s.hue);
}

function toast(message) {
  cmgState.toast = message;
  cmgState.toastUntil = cmgState.frame + 150;
}

function rescan() {
  loadDeviceModules();
  cmgState.games = scanGames();
  cmgState.apps = scanApps();
  cmgState.info = systemInfo();
}

function launch(entry, kind) {
  if (!entry || !entry.elf) return;
  cmgState.launching = { title: entry.title, elf: entry.elf, kind: kind };
  // Two frames of the launching card before the jump, so the press shows.
  cmgState.launchAt = cmgState.frame + 2;
}

// ─── Rows per screen ─────────────────────────────────────────────────────────

function installedIds() {
  const ids = {};
  for (const g of cmgState.games) ids[g.id] = g;
  return ids;
}

function rowsFor(screen) {
  if (screen === "games") {
    return cmgState.games.map((g) => ({
      key: g.dir,
      title: g.title,
      badge: g.where,
      detail: {
        title: g.title,
        sub: g.sub,
        icon: g.icon,
        meta: [["SOURCE", "ATHENAENV BUILD"], ["PLAYERS", String(g.players)], [
          "ON",
          g.where,
        ]],
      },
      act: () => launch(g, "game"),
    }));
  }
  if (screen === "eshop") {
    const have = installedIds();
    return (cmgState.catalog.eshop || []).map((e) => {
      const local = have[e.id];
      const status = local
        ? "ON THIS CONSOLE"
        : e.shelf === "ps2"
        ? "PS2 BUILD // NOT ON THIS CONSOLE"
        : e.kind === "arcade"
        ? "ARCADE // CODEMONKEY.GAMES"
        : "WEB // CODEMONKEY.GAMES";
      return {
        key: e.id,
        title: e.title || e.name || e.id,
        badge: local
          ? "PLAY"
          : e.shelf === "ps2"
          ? "PS2"
          : e.kind === "arcade"
          ? "ARCADE"
          : "WEB",
        hot: !!local,
        detail: {
          title: e.title || e.name || e.id,
          sub: e.sub || "",
          icon: local && local.icon
            ? local.icon
            : e.icon
            ? joinPath(BOOT_PATH, e.icon)
            : null,
          meta: [["STATUS", status], ["PLAYERS", String(e.players || 1)], [
            "SIZE",
            e.size || "--",
          ]],
        },
        act: () => {
          if (local) launch(local, "game");
          else if (e.shelf === "ps2") {
            toast("Copy its PS2 build into CMG/games on your USB stick");
          } else {toast(
              e.kind === "arcade"
                ? "Plays in the arcade at codemonkey.games"
                : "Plays in the browser at codemonkey.games",
            );}
        },
      };
    });
  }
  if (screen === "settings") {
    const s = cmgState.settings;
    const theme = THEMES.find((t) => t.id === s.theme) || THEMES[0];
    const rows = [
      {
        key: "theme",
        title: "Theme",
        badge: theme.label,
        detail: {
          title: "THEME",
          sub: THEMES.map((
            t,
          ) => (t.id === s.theme ? "[ " + t.label + " ]" : t.label)).join(
            "  ·  ",
          ),
          meta: [["CHANGE", "LEFT / RIGHT"]],
        },
        turn: (dir) => {
          const i = THEMES.findIndex((t) => t.id === s.theme);
          s.theme = THEMES[(i + dir + THEMES.length) % THEMES.length].id;
        },
      },
    ];
    if (s.theme === "xbox") {
      rows.push({
        key: "hue",
        title: "Glow color",
        badge: "HUE " + s.hue,
        detail: {
          title: "GLOW COLOR",
          sub: "The XBOX skin's green, as a hue (130 is the shipped one).",
          meta: [["CHANGE", "LEFT / RIGHT"]],
        },
        turn: (dir) => {
          s.hue = (s.hue + dir * 10 + 360) % 360;
        },
      });
    }
    rows.push({
      key: "scanlines",
      title: "Scanlines",
      badge: s.scanlines ? "ON" : "OFF",
      detail: {
        title: "SCANLINES",
        sub: "The CRT lines over the dashboard.",
        meta: [["CHANGE", "X or LEFT / RIGHT"]],
      },
      turn: () => {
        s.scanlines = !s.scanlines;
      },
    });
    rows.push({
      key: "about",
      title: "About",
      badge: cmgState.version,
      detail: {
        title: "CODEMONKEY.GAMES",
        sub: "The launcher's PS2 skin, on AthenaEnv. Settings are kept in " +
          (cmgState.savedTo ||
            "cmg-settings.json beside the launcher, or on memory card 1") +
          ".",
        meta: [["BOOT", BOOT_PATH || "--"], [
          "CATALOG",
          String((cmgState.catalog.eshop || []).length) + " TITLES",
        ]],
      },
    });
    return rows;
  }
  // system
  const rows = cmgState.apps.map((a) => ({
    key: a.id,
    title: a.title,
    badge: a.where,
    detail: {
      title: a.title.toUpperCase(),
      sub: a.sub,
      meta: [["TYPE", "HOMEBREW ELF"], ["ON", a.where]],
    },
    act: () => launch(a, "app"),
  }));
  rows.push({
    key: "rescan",
    title: "Rescan devices",
    badge: "SELECT",
    detail: {
      title: "RESCAN",
      sub: "Look for games and apps again, after plugging in a USB stick.",
      meta: [],
    },
    act: () => {
      rescan();
      toast(
        cmgState.games.length + " games, " + cmgState.apps.length + " apps",
      );
    },
  });
  rows.push({
    key: "browser",
    title: "Exit to PS2 browser",
    badge: "EXIT",
    detail: {
      title: "EXIT",
      sub: "Back to the console's own browser.",
      meta: [],
    },
    act: () => {
      try {
        System.exitToBrowser();
      } catch (_) {
        toast("This console would not exit");
      }
    },
  });
  return rows;
}

// ─── Input ───────────────────────────────────────────────────────────────────

function pressed(button) {
  return !!(cmgPad && cmgPad.justPressed(button));
}

// A held direction repeats, the way the browser's d-pad navigation does.
function repeating(button) {
  if (!cmgPad) return false;
  if (cmgPad.justPressed(button)) {
    cmgState.held[button] = cmgState.frame;
    return true;
  }
  if (!cmgPad.pressed(button)) {
    delete cmgState.held[button];
    return false;
  }
  const since = cmgState.held[button];
  if (since === undefined) return false;
  const t = cmgState.frame - since;
  return t >= REPEAT_DELAY && (t - REPEAT_DELAY) % REPEAT_EVERY === 0;
}

const LIST_SCREENS = ["games", "eshop", "settings", "system"];

function openScreen(id) {
  cmgState.screen = id;
  if (id === "games" || id === "system") cmgState.info = systemInfo();
}

function handleInput() {
  if (cmgState.launching) return;
  if (cmgState.screen === "dashboard") {
    if (repeating(Pads.UP)) {
      cmgState.menuSel = (cmgState.menuSel + MAIN_MENU.length - 1) %
        MAIN_MENU.length;
    }
    if (repeating(Pads.DOWN)) {
      cmgState.menuSel = (cmgState.menuSel + 1) % MAIN_MENU.length;
    }
    if (pressed(Pads.CROSS) || pressed(Pads.START)) {
      openScreen(MAIN_MENU[cmgState.menuSel].id);
    }
    if (pressed(Pads.SELECT)) {
      rescan();
      toast(
        cmgState.games.length + " games, " + cmgState.apps.length + " apps",
      );
    }
    return;
  }

  const screen = cmgState.screen;
  const rows = rowsFor(screen);
  let sel = Math.min(cmgState.lists[screen] || 0, Math.max(0, rows.length - 1));

  if (pressed(Pads.CIRCLE) || pressed(Pads.TRIANGLE)) {
    cmgState.screen = "dashboard";
    cmgState.menuSel = Math.max(0, MAIN_MENU.findIndex((m) => m.id === screen));
    return;
  }
  // L2 / R2 step between the four screens, as the browser's section strip.
  if (pressed(Pads.L2) || pressed(Pads.R2)) {
    const i = LIST_SCREENS.indexOf(screen);
    const dir = pressed(Pads.R2) ? 1 : -1;
    openScreen(
      LIST_SCREENS[(i + dir + LIST_SCREENS.length) % LIST_SCREENS.length],
    );
    return;
  }
  if (rows.length) {
    if (repeating(Pads.UP)) sel = (sel + rows.length - 1) % rows.length;
    if (repeating(Pads.DOWN)) sel = (sel + 1) % rows.length;
    if (pressed(Pads.L1)) sel = Math.max(0, sel - 8);
    if (pressed(Pads.R1)) sel = Math.min(rows.length - 1, sel + 8);
    const row = rows[sel];
    let changed = false;
    if (row.turn && repeating(Pads.LEFT)) {
      row.turn(-1);
      changed = true;
    }
    if (row.turn && repeating(Pads.RIGHT)) {
      row.turn(1);
      changed = true;
    }
    if (pressed(Pads.CROSS)) {
      if (row.act) row.act();
      else if (row.turn) {
        row.turn(1);
        changed = true;
      }
    }
    if (changed) {
      applyTheme();
      cmgState.savedTo = saveSettings(cmgState.settings);
      if (!cmgState.savedTo) toast("Changed for now: nowhere to save it");
    }
  }
  if (pressed(Pads.SELECT)) {
    rescan();
    toast(cmgState.games.length + " games, " + cmgState.apps.length + " apps");
  }
  cmgState.lists[screen] = sel;
}

// ─── Drawing ─────────────────────────────────────────────────────────────────

function drawBackdrop() {
  const { W, H, pal, frame } = cmgState;
  const cx = W / 2;
  const cy = H / 2 + 10;
  // The dashboard's wireframe mesh, as rings: concentric, faint, breathing.
  const breathe = 0.6 + 0.4 * Math.sin(frame * 0.02);
  circle(cx, cy, 170, pal.fade("accentDeep", 0.18 * breathe), true);
  for (let i = 0; i < 6; i++) {
    circle(cx, cy, 70 + i * 55, pal.fade("line", 0.35), false);
  }
  line(0, cy, W, cy, pal.fade("line", 0.3));
  line(cx, 30, cx, H - 30, pal.fade("line", 0.3));
  if (pal.id === "nintendo") {
    // The NES cabinet's bottom bar.
    rect(0, H - 34, W, 34, pal.cabinet);
    rect(0, H - 34, W, 3, pal.accent);
  }
}

function clockString() {
  try {
    const d = new Date();
    let h = d.getHours();
    const m = d.getMinutes();
    const ampm = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return h + ":" + (m < 10 ? "0" : "") + m + " " + ampm;
  } catch (_) {
    return "";
  }
}

function drawTopbar() {
  const { W, pal, frame, info } = cmgState;
  const pulse = 0.6 + 0.4 * Math.sin(frame * 0.08);
  circle(26, 22, 4, pal.fade("accent", pulse), true);
  text(FONT_MONO, 36, 13, "codemonkey.games", pal.ink, TYPE.small);
  // RAM as the browser's "sys" meter: eight cells, lit by how much is free.
  const cells = 8;
  let lit = 7;
  if (info.ram && info.ramTotal) {
    lit = Math.max(1, Math.round(cells * (1 - info.ram / info.ramTotal)));
  }
  for (let i = 0; i < cells; i++) {
    rect(
      W - 24 - (cells - i) * 7,
      16,
      5,
      11,
      i < lit ? pal.accent : pal.fade("line", 1),
    );
  }
  text(FONT_MONO, W - 90, 13, "sys", pal.inkDim, TYPE.small, "right");
  text(FONT_MONO, W - 124, 13, clockString(), pal.inkDim, TYPE.small, "right");
}

function drawHints(hints) {
  const { W, H, pal } = cmgState;
  const y = H - 22;
  const ink = pal.id === "nintendo" ? pal.selectInk : pal.inkDim;
  const glyphInk = pal.id === "nintendo" ? pal.accentDeep : pal.accent;
  let x = W - 24;
  // Laid right to left, so the first hint sits furthest right.
  for (let i = hints.length - 1; i >= 0; i--) {
    const [kind, label] = hints[i];
    const w = textWidth(FONT_MONO, label, TYPE.small);
    text(FONT_MONO, x, y - 9, label, ink, TYPE.small, "right");
    x -= w + 14;
    buttonGlyph(kind, x, y, 5, glyphInk);
    x -= 22;
  }
}

function drawScanlines() {
  if (!cmgState.settings.scanlines) return;
  const { W, H, pal } = cmgState;
  const c = pal.fade("shade", 0.22);
  for (let y = 0; y < H; y += 3) rect(0, y, W, 1, c);
}

function drawOrb(cx, cy) {
  const { pal, frame } = cmgState;
  const rings = [78, 62, 46];
  rings.forEach((r, i) => {
    const a = 0.45 + 0.35 * Math.sin(frame * 0.05 + i * 1.3);
    circle(cx, cy, r, pal.fade("accent", a), false);
    circle(cx, cy, r + 1, pal.fade("accentGlow", a * 0.4), false);
    // One bead riding each ring, each at its own speed and direction.
    const t = frame * (0.02 + i * 0.012) * (i % 2 ? -1 : 1);
    circle(cx + Math.cos(t) * r, cy + Math.sin(t) * r, 3, pal.accentGlow, true);
  });
  circle(cx, cy, 34, pal.accentDeep, true);
  circle(cx, cy, 34, pal.accent, false);
  text(FONT_DISPLAY, cx, cy - 13, "CM", pal.ink, TYPE.title, "center");
}

function drawDashboard() {
  const { W, H, pal } = cmgState;
  const orbX = Math.round(W * 0.27);
  const orbY = Math.round(H * 0.5);
  drawOrb(orbX, orbY);
  text(
    FONT_MONO,
    orbX,
    orbY + 98,
    "PLAYSTATION 2 // ATHENAENV",
    pal.inkDim,
    TYPE.micro,
    "center",
  );

  const x0 = Math.round(W * 0.5);
  const barW = W - x0 - 40;
  const top = Math.round(H * 0.5 - (MAIN_MENU.length * 64) / 2) + 6;
  MAIN_MENU.forEach((m, i) => {
    const y = top + i * 64;
    const sel = i === cmgState.menuSel;
    text(
      FONT_MONO,
      x0 + 22,
      y,
      m.tag,
      sel ? pal.accent : pal.inkDim,
      TYPE.micro,
    );
    circle(x0 + 8, y + 31, 5, sel ? pal.select : pal.line, sel);
    if (sel) line(x0 + 13, y + 31, x0 + 22, y + 31, pal.select);
    rect(
      x0 + 22,
      y + 14,
      barW,
      34,
      sel ? pal.select : pal.fade("surface", 0.85),
    );
    outline(x0 + 22, y + 14, barW, 34, sel ? pal.selectHot : pal.line);
    text(
      FONT_DISPLAY,
      x0 + 34,
      y + 21,
      m.label.toUpperCase(),
      sel ? pal.selectInk : pal.ink,
      TYPE.head,
    );
    text(
      FONT_MONO,
      x0 + 22 + barW - 10,
      y + 23,
      m.num,
      sel ? pal.selectInk : pal.inkDim,
      TYPE.small,
      "right",
    );
  });
  drawHints([["cross", "Select"], ["SELECT", "Rescan"]]);
}

function drawDetail(detail, x, y, w, h) {
  const { pal, frame } = cmgState;
  rect(x, y, w, h, pal.fade("surface", 0.92));
  outline(x, y, w, h, pal.line);
  const cx = x + w / 2;
  const cy = y + 82;
  const img = detail && detail.icon ? image(detail.icon) : null;
  if (!drawImageFit(img, cx, cy, 96, 128)) {
    // No art: the browser's spinning disc.
    circle(cx, cy, 58, pal.surfaceHi, true);
    for (let r = 22; r < 58; r += 9) {
      circle(cx, cy, r, pal.fade("line", 0.6), false);
    }
    const t = frame * 0.04;
    line(
      cx + Math.cos(t) * 14,
      cy + Math.sin(t) * 14,
      cx + Math.cos(t) * 56,
      cy + Math.sin(t) * 56,
      pal.fade("accent", 0.7),
    );
    circle(cx, cy, 11, pal.bg, true);
    circle(cx, cy, 11, pal.accent, false);
  }
  if (!detail) return;
  let ty = y + 156;
  const inner = w - 24;
  text(
    FONT_DISPLAY,
    x + 12,
    ty,
    clip(FONT_DISPLAY, detail.title, TYPE.body, inner),
    pal.ink,
    TYPE.body,
  );
  ty += 22;
  for (const l of wrap(FONT_MONO, detail.sub, TYPE.micro, inner, 3)) {
    text(FONT_MONO, x + 12, ty, l, pal.inkDim, TYPE.micro);
    ty += 13;
  }
  ty += 6;
  for (const [k, v] of detail.meta || []) {
    if (ty > y + h - 16) break;
    text(FONT_MONO, x + 12, ty, k, pal.inkDim, TYPE.micro);
    text(
      FONT_MONO,
      x + w - 12,
      ty,
      clip(FONT_MONO, v, TYPE.micro, inner - 70),
      pal.accent,
      TYPE.micro,
      "right",
    );
    ty += 14;
  }
}

const EMPTY = {
  games:
    "No games yet. Copy a build:ps2 folder into CMG/games on your USB stick, then press SELECT.",
  eshop: "This disc was built without the catalog.",
  settings: "",
  system: "No homebrew ELFs found in APPS or BOOT.",
};

const TITLES = {
  games: "GAMES",
  eshop: "ESHOP",
  settings: "SETTINGS",
  system: "SYSTEM",
};

function drawListScreen() {
  const { W, H, pal } = cmgState;
  const screen = cmgState.screen;
  const rows = rowsFor(screen);
  const sel = Math.min(
    cmgState.lists[screen] || 0,
    Math.max(0, rows.length - 1),
  );

  // Title and the section strip.
  text(FONT_DISPLAY, 24, 42, TITLES[screen], pal.ink, TYPE.title);
  rect(24, 70, 60, 2, pal.accent);
  let sx = W - 24;
  for (let i = LIST_SCREENS.length - 1; i >= 0; i--) {
    const id = LIST_SCREENS[i];
    const on = id === screen;
    const label = TITLES[id];
    const w = textWidth(FONT_MONO, label, TYPE.micro);
    if (on) rect(sx - w - 6, 46, w + 12, 16, pal.select);
    text(
      FONT_MONO,
      sx,
      48,
      label,
      on ? pal.selectInk : pal.inkDim,
      TYPE.micro,
      "right",
    );
    sx -= w + 20;
  }

  const top = 84;
  const bottom = H - 44;
  drawDetail(rows[sel] ? rows[sel].detail : null, 24, top, 230, bottom - top);

  const lx = 270;
  const lw = W - lx - 24;
  if (!rows.length) {
    let y = top + 10;
    for (const l of wrap(FONT_MONO, EMPTY[screen], TYPE.small, lw - 20, 5)) {
      text(FONT_MONO, lx + 10, y, l, pal.inkDim, TYPE.small);
      y += 18;
    }
  }
  const visible = Math.max(1, Math.floor((bottom - top) / ROW_H));
  const first = Math.max(
    0,
    Math.min(sel - Math.floor(visible / 2), rows.length - visible),
  );
  for (let i = 0; i < visible && first + i < rows.length; i++) {
    const row = rows[first + i];
    const y = top + i * ROW_H;
    const on = first + i === sel;
    rect(lx, y, lw, ROW_H - 4, on ? pal.select : pal.fade("surface", 0.75));
    if (!on) outline(lx, y, lw, ROW_H - 4, pal.line);
    if (row.hot && !on) rect(lx, y, 3, ROW_H - 4, pal.accent);
    const badgeW = row.badge
      ? textWidth(FONT_MONO, row.badge, TYPE.micro) + 10
      : 0;
    text(
      FONT_MONO,
      lx + 10,
      y + 5,
      clip(FONT_MONO, row.title, TYPE.body, lw - badgeW - 24),
      on ? pal.selectInk : pal.ink,
      TYPE.body,
    );
    if (row.badge) {
      text(
        FONT_MONO,
        lx + lw - 8,
        y + 8,
        row.badge,
        on ? pal.selectInk : pal.accent,
        TYPE.micro,
        "right",
      );
    }
  }
  if (rows.length > visible) {
    // Where in the list we are.
    const trackH = visible * ROW_H - 4;
    const knobH = Math.max(12, (trackH * visible) / rows.length);
    const knobY = top + ((trackH - knobH) * sel) / Math.max(1, rows.length - 1);
    rect(W - 18, top, 2, trackH, pal.line);
    rect(W - 19, knobY, 4, knobH, pal.accent);
  }

  const row = rows[sel];
  const hints = [];
  if (row && row.turn) hints.push(["LEFT", "Change"]);
  if (row && (row.act || row.turn)) {
    hints.push(["cross", screen === "settings" ? "Change" : "Start"]);
  }
  hints.push(["circle", "Back"]);
  hints.push(["R2", "Next"]);
  drawHints(hints);
}

function drawToast() {
  const { W, H, pal, frame } = cmgState;
  if (!cmgState.toast || frame > cmgState.toastUntil) return;
  const lines = wrap(FONT_MONO, cmgState.toast, TYPE.small, W - 160, 2);
  const h = 14 + lines.length * 18;
  const y = H - 60 - h;
  rect(70, y, W - 140, h, pal.fade("surfaceHi", 0.95));
  outline(70, y, W - 140, h, pal.accent);
  lines.forEach((l, i) =>
    text(FONT_MONO, W / 2, y + 7 + i * 18, l, pal.ink, TYPE.small, "center")
  );
}

function drawLaunching() {
  const { W, H, pal } = cmgState;
  const l = cmgState.launching;
  rect(0, 0, W, H, pal.fade("shade", 0.85));
  text(
    FONT_MONO,
    W / 2,
    H / 2 - 40,
    "LAUNCHING",
    pal.accent,
    TYPE.small,
    "center",
  );
  text(
    FONT_DISPLAY,
    W / 2,
    H / 2 - 18,
    clip(FONT_DISPLAY, l.title, TYPE.title, W - 80),
    pal.ink,
    TYPE.title,
    "center",
  );
  text(
    FONT_MONO,
    W / 2,
    H / 2 + 22,
    clip(FONT_MONO, l.elf, TYPE.micro, W - 80),
    pal.inkDim,
    TYPE.micro,
    "center",
  );
}

// ─── One frame ───────────────────────────────────────────────────────────────

function cmgFrame() {
  cmgState.frame++;
  if (cmgPad) cmgPad.update();
  handleInput();

  Screen.clear(cmgState.pal.bg);
  drawBackdrop();
  drawTopbar();
  if (cmgState.screen === "dashboard") drawDashboard();
  else drawListScreen();
  drawToast();
  if (cmgState.launching) drawLaunching();
  drawScanlines();
  Screen.flip();

  if (cmgState.launching && cmgState.frame >= cmgState.launchAt) {
    const target = cmgState.launching;
    Screen.clear(cmgState.pal.bg);
    Screen.flip();
    // A game is another AthenaEnv: it starts from its own folder (the loader
    // makes argv[0]'s folder the working directory), so its athena.ini,
    // main.js and assets/ are found beside its athena.elf. No IOP reset,
    // the same call AthenaEnv's own file manager makes to start an ELF.
    System.loadELF(target.elf);
    // Only reached if the ELF would not load.
    cmgState.launching = null;
    toast("Could not start " + target.elf);
  }
}

function cmgBoot() {
  const mode = Screen.getMode ? Screen.getMode() : null;
  if (mode && mode.width && mode.height) {
    cmgState.W = mode.width;
    cmgState.H = mode.height;
  }
  // A painter's-order 2D screen: no depth test (AthenaEnv enables one with no
  // Z-buffer behind it, which blanks every other flip), and VSync on so the
  // flip never lands mid-scanout. Same as the game export's runtime-entry.ts.
  try {
    if (typeof Screen.DEPTH_TEST_ENABLE === "number") {
      Screen.setParam(Screen.DEPTH_TEST_ENABLE, 0);
    }
  } catch (_) { /* older AthenaEnv */ }
  try {
    Screen.setVSync(true);
  } catch (_) { /* older AthenaEnv */ }

  cmgState.settings = loadSettings(SETTINGS_DEFAULTS);
  applyTheme();
  loadFonts();
  cmgState.catalog = catalogFile();
  rescan();
  cmgPad = Pads.get(0);
}
