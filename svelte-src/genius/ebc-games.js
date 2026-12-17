// The games embedded on easierbycode.com, for the Demo Box multi-game cabinet.
//
// easierbycode.com lists them as tiles with a data-iframe attribute (and one
// in its nav brand, Monkey Kombat); its script opens each at
// https://easierbycode.com/<data-iframe>. The Demo Box reads that page when it
// opens, so a tile added there shows up here with nothing to rebuild. GitHub
// Pages allows cross-origin reads, so this works from codemonkey.games too.
// If the page can't be read, the list below (copied from it on Dec 17, 2026)
// stands in.

export const EBC = "https://easierbycode.com/";

const FALLBACK = [
  { id: "monkey-kombat", title: "Monkey Kombat" },
  { id: "2019-es7", title: "2019" },
  { id: "games/evil-invaders/index.html?turbo=1&audio=1", title: "2028" },
  {
    id: "evil-invaders",
    title: "Peachy Skies",
    icon: "https://easierbycode.com/evil-invaders/assets/images/bowser-vox.png",
  },
  { id: "hellophaser/v3", title: "RonaGun" },
  { id: "squad-game", title: "Squad Game", icon: "https://easierbycode.com/squad-game.png" },
  {
    id: "evil-invaders-phaser4/?scene=MutoidScene&loop=2",
    title: "Evil Invaders",
    icon: "https://easierbycode.com/assets/sprites/evil-invaders-icon.png",
  },
  {
    id: "pacman-halloween-2025",
    title: "PAC-MAN Halloween",
    icon: "https://easierbycode.com/pacman-halloween-2025/pacman/halloween/static/favicon/favicon.svg",
  },
  {
    id: "shmup-party-phaser3",
    title: "Sh'M↑ Party",
    icon: "https://easierbycode.com/assets/sprites/shmup-party-icon.png",
  },
];

function toneOf(key) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `oklch(0.8 0.19 ${h})`;
}

// Only pictures from his own site (or inlined in his page) are shown; any
// other host is left out and the game gets a drawn title card instead.
function ownIcon(src) {
  if (!src) return "";
  if (src.startsWith("data:image/")) return src;
  try {
    const u = new URL(src, EBC);
    return /(^|\.)easierbycode\.(com|github\.io)$/.test(u.hostname) ? u.href : "";
  } catch {
    return "";
  }
}

function finish(list) {
  const seen = new Set();
  return list
    .filter((g) => g.id && !seen.has(g.id) && seen.add(g.id))
    .map((g, i) => ({
      ...g,
      n: i + 1,
      title: g.title.trim(),
      url: EBC + g.id,
      sub: "easierbycode.com/" + g.id.split(/[?#]/)[0].replace(/\/index\.html$|\/$/, ""),
      tone: toneOf(g.id),
      icon: ownIcon(g.icon),
    }));
}

export const fallbackGames = () => finish(FALLBACK);

export async function loadEbcGames() {
  const r = await fetch(EBC, { cache: "no-cache" });
  if (!r.ok) throw new Error(String(r.status));
  const doc = new DOMParser().parseFromString(await r.text(), "text/html");
  const list = [];
  const brand = doc.querySelector(".navbar-brand[data-iframe]");
  if (brand) {
    const id = brand.getAttribute("data-iframe");
    list.push({ id, title: FALLBACK.find((g) => g.id === id)?.title ?? id });
  }
  for (const el of doc.querySelectorAll(".lab[data-iframe]")) {
    const id = el.getAttribute("data-iframe");
    const title = el.querySelector("h4")?.textContent?.trim() || id;
    list.push({ id, title, icon: el.querySelector("img")?.getAttribute("src") ?? "" });
  }
  if (list.length < 2) throw new Error("no games found");
  return finish(list);
}
