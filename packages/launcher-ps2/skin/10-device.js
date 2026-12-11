// deno-lint-ignore-file no-unused-vars -- one file of several joined into main.js; what is defined here is used by the files after it.
// codemonkey.games launcher, PS2 skin — files, devices and launching.
//
// What the browser launcher reads from a manifest, the console reads from its
// own devices: a game is any folder holding an AthenaEnv build (athena.elf
// beside its main.js — exactly what `deno task build:ps2` writes), and an app
// is any homebrew .ELF on a USB stick or a memory card.

// The folder athena.elf started from: mass0:/CMG, cdfs:/, mc0:/CMG, ...
const BOOT_PATH = (typeof System !== "undefined" && System.boot_path) || "";

function joinPath(dir, name) {
  if (!dir) return name;
  const last = dir[dir.length - 1];
  return last === "/" || last === ":" ? dir + name : dir + "/" + name;
}

function listDir(path) {
  try {
    const list = System.listDir(path);
    if (!Array.isArray(list)) return [];
    return list.filter((e) => e && e.name && e.name !== "." && e.name !== "..");
  } catch (_) {
    return [];
  }
}

function fileExists(path) {
  try {
    return !!std.exists(path);
  } catch (_) {
    return false;
  }
}

function readText(path) {
  try {
    const text = std.loadFile(path);
    return typeof text === "string" ? text : null;
  } catch (_) {
    return null;
  }
}

function readJson(path) {
  const text = readText(path);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

function writeText(path, text) {
  try {
    const f = std.open(path, "w");
    if (!f) return false;
    f.puts(text);
    f.close();
    return true;
  } catch (_) {
    return false;
  }
}

// USB and memory cards. athena.ini asks for both, but a FreeDVDBoot disc
// never gets to read its ini (the DVD player's disc is not one cdrom0: can
// open), so ask again here. loadModule returns at once for a module that is
// already running.
function loadDeviceModules() {
  if (typeof IOP === "undefined") return;
  for (const name of ["mcserv", "usbmass_bd"]) {
    try {
      IOP.loadModule(name);
    } catch (_) { /* not in this build of AthenaEnv, or no such device */ }
  }
}

function deviceLabel(path) {
  const p = path.toLowerCase();
  if (p.startsWith("mass")) return "USB";
  if (p.startsWith("mc0")) return "MEMORY CARD 1";
  if (p.startsWith("mc1")) return "MEMORY CARD 2";
  if (p.startsWith("cdfs") || p.startsWith("cdrom")) return "DISC";
  if (p.startsWith("hdd") || p.startsWith("pfs")) return "HDD";
  return "THIS FOLDER";
}

function uniquePaths(paths) {
  const seen = {};
  return paths.filter((p) => {
    const key = p.toLowerCase().replace(/\/+$/, "");
    if (seen[key]) return false;
    seen[key] = true;
    return true;
  });
}

// Where games are looked for: the launcher's own games/ (what the build put
// on the disc or in the USB folder) and CMG/games on every device, so a
// build:ps2 folder copied there later shows up without rebuilding anything.
function gameRoots() {
  return uniquePaths([
    joinPath(BOOT_PATH, "games"),
    "mass0:/CMG/games",
    "mass1:/CMG/games",
    "mc0:/CMG/games",
  ]);
}

function appRoots() {
  return uniquePaths([
    joinPath(BOOT_PATH, "apps"),
    "mass0:/APPS",
    "mass0:/BOOT",
    "mass0:/",
    "mc0:/BOOT",
    "mc0:/APPS",
    "mc1:/BOOT",
  ]);
}

function scanGames() {
  const games = [];
  for (const root of gameRoots()) {
    for (const entry of listDir(root)) {
      // Some FAT drivers report no type; a name with no dot is worth a look.
      if (!entry.dir && entry.name.indexOf(".") >= 0) continue;
      const dir = joinPath(root, entry.name);
      const elf = joinPath(dir, "athena.elf");
      if (!fileExists(elf)) continue;
      const meta = readJson(joinPath(dir, "cmg.json")) || {};
      games.push({
        id: String(meta.id || entry.name).toLowerCase(),
        title: String(meta.title || entry.name).toUpperCase(),
        sub: meta.sub || "AthenaEnv build",
        players: meta.players || 1,
        icon: meta.icon ? joinPath(dir, meta.icon) : null,
        dir: dir,
        elf: elf,
        where: deviceLabel(root),
      });
      if (games.length >= 200) return games;
    }
  }
  return games;
}

const APP_NAMES = {
  ULE: "uLaunchELF",
  WLE: "wLaunchELF",
  OPNPS2LD: "Open PS2 Loader",
  OPL: "Open PS2 Loader",
  BOOT: "BOOT.ELF",
  FMCB: "Free McBoot",
  ESR: "ESR",
  SMS: "Simple Media System",
};

function appEntry(path, name, where) {
  const stem = name.replace(/\.elf$/i, "");
  return {
    id: path.toLowerCase(),
    title: APP_NAMES[stem.toUpperCase()] || stem,
    sub: path,
    elf: path,
    where: where,
  };
}

function isElf(name) {
  return /\.elf$/i.test(name) && !/^athena/i.test(name);
}

function scanApps() {
  const apps = [];
  const seen = {};
  const add = (path, name, where) => {
    const key = path.toLowerCase();
    if (seen[key] || apps.length >= 60) return;
    seen[key] = true;
    apps.push(appEntry(path, name, where));
  };
  for (const root of appRoots()) {
    const where = deviceLabel(root);
    const entries = listDir(root);
    for (const entry of entries) {
      if (!entry.dir && isElf(entry.name)) {
        add(joinPath(root, entry.name), entry.name, where);
      }
    }
    // One folder down too (APPS/OPL/OPNPS2LD.ELF), but not from a device root.
    if (/:\/?$/.test(root)) continue;
    for (const entry of entries) {
      if (!entry.dir) continue;
      const sub = joinPath(root, entry.name);
      for (const inner of listDir(sub)) {
        if (!inner.dir && isElf(inner.name)) {
          add(joinPath(sub, inner.name), inner.name, where);
        }
      }
    }
  }
  return apps;
}

// Settings live beside the launcher when it can write there (USB, memory
// card), and on memory card 1 when it cannot (a disc).
const SETTINGS_FILE = "cmg-settings.json";

function settingsPaths() {
  return uniquePaths([
    joinPath(BOOT_PATH, SETTINGS_FILE),
    "mc0:/CMG/" + SETTINGS_FILE,
  ]);
}

function loadSettings(defaults) {
  for (const path of settingsPaths()) {
    const saved = readJson(path);
    if (saved && typeof saved === "object") {
      return Object.assign({}, defaults, saved);
    }
  }
  return Object.assign({}, defaults);
}

// Returns where it saved, or null.
function saveSettings(settings) {
  const text = JSON.stringify(settings);
  const paths = settingsPaths();
  for (const path of paths) {
    if (writeText(path, text)) return path;
    if (path.startsWith("mc0:/CMG/")) {
      try {
        os.mkdir("mc0:/CMG");
      } catch (_) { /* already there, or no card */ }
      if (writeText(path, text)) return path;
    }
  }
  return null;
}

function catalogFile() {
  return readJson(joinPath(BOOT_PATH, "catalog.json")) ||
    readJson("catalog.json") || {
    eshop: [],
    games: [],
  };
}

function systemInfo() {
  const info = { ram: null, ramTotal: null, temp: null };
  try {
    const mem = System.getMemoryStats();
    info.ram = mem && mem.used;
  } catch (_) { /* not available */ }
  try {
    const cpu = System.getCPUInfo();
    info.ramTotal = cpu && cpu.RAMSize;
  } catch (_) { /* not available */ }
  try {
    const t = System.getTemperature();
    info.temp = t === undefined ? null : t;
  } catch (_) { /* not available */ }
  return info;
}
