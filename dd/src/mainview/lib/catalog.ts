// What DD's home lists. The eShop shelf is read from shmupX's own
// static/games.manifest.json at build time, so it is never copied.
import manifest from "../../../../static/games.manifest.json";

export interface Entry {
  name: string;
  sub: string;
  url: string;
}

export const tools: Entry[] = [
  { name: "Launcher", sub: "dashboard, eShop, favorites", url: "/launcher" },
  { name: "Level editor", sub: "2028 base game", url: "/editor/?game=2028-ai" },
  { name: "MV Creator", sub: "BPM and word triggers, spriteX", url: "https://mv.codemonkey.games" },
  { name: "Staff roll", sub: "2028 credits", url: "/staffroll" },
  { name: "Genius Avenue", sub: "the street", url: "/genius" },
  { name: "Short links", sub: "link.codemonkey.games", url: "https://link.codemonkey.games" },
];

export const games: Entry[] = [
  { name: "2028", sub: "PsyOps.ai", url: "/games/2028-ai" },
  { name: "foo", sub: "RC0 demo level", url: "https://foo.codemonkey.games" },
  { name: "EVIL INVADERS '95", sub: "95-demo", url: "https://95.codemonkey.games" },
  { name: "kyle", sub: "emoji levels", url: "/games/2028-ai?level=kyle" },
  { name: "rando", sub: "beta demo", url: "/games/2028-ai?level=rando" },
];

export const shelf: Entry[] = manifest.eshop.map((e) => ({
  name: e.name,
  sub: e.sub ?? "",
  url: "/launcher",
}));
