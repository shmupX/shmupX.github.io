// The eShop as the console sees it: static/games.manifest.json cut down to
// what the PS2 skin draws, with each icon shrunk to the 96x128 the detail
// panel shows (the browser's are up to 630x805, far too much for the GS).

import { decodePng, encodePng } from "@shmupx/shmup-harbor/png";
import { fitInto } from "@shmupx/shmup-harbor/raster";

export interface ManifestEntry {
  id: string;
  kind?: string;
  shelf?: string;
  name?: string;
  title?: string;
  sub?: string;
  icon?: string;
  size?: string;
  players?: number;
}

export interface GamesManifest {
  version?: string;
  games?: ManifestEntry[];
  eshop?: ManifestEntry[];
}

export interface CatalogEntry {
  id: string;
  kind: string;
  shelf: string | null;
  title: string;
  sub: string;
  players: number;
  size: string | null;
  icon: string | null;
}

export interface Catalog {
  version: string | null;
  eshop: CatalogEntry[];
  games: CatalogEntry[];
}

export const ICON_BOX = { w: 96, h: 128 } as const;

// The console's fonts are Latin-only: fold what they cannot draw.
const FOLD: Record<string, string> = {
  "↑": "^",
  "·": "-",
  "—": "-",
  "–": "-",
  "’": "'",
  "‘": "'",
  "“": '"',
  "”": '"',
  "…": "...",
  "×": "x",
};

export function consoleText(text: string): string {
  return text
    .replace(/[↑·—–’‘“”…×]/g, (c) => FOLD[c])
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "");
}

/** A folder name every device the launcher reads can hold, discs included. */
export function safeSlug(id: string): string {
  const slug = id.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(
    /^_+|_+$/g,
    "",
  );
  return (slug || "game").slice(0, 30);
}

function entry(e: ManifestEntry, icon: string | null): CatalogEntry {
  return {
    id: e.id,
    kind: e.kind ?? "web",
    shelf: e.shelf ?? null,
    title: consoleText(e.title ?? e.name ?? e.id),
    sub: consoleText(e.sub ?? ""),
    players: e.players ?? 1,
    size: e.size ?? null,
    icon,
  };
}

/** A PNG fitted to the detail panel, or null if it is not one we can read. */
export async function iconPng(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const raster = await decodePng(bytes as Uint8Array<ArrayBuffer>);
    return await encodePng(fitInto(raster, ICON_BOX.w, ICON_BOX.h));
  } catch {
    return null;
  }
}

export interface BuiltCatalog {
  catalog: Catalog;
  /** icons/<slug>.png, to stage beside catalog.json. */
  icons: { path: string; data: Uint8Array }[];
}

/**
 * Build catalog.json and its icons. `readStatic` turns a manifest icon path
 * ("/icons/2019-icon.png") into its bytes, or null when the file is missing.
 */
export async function buildCatalog(
  manifest: GamesManifest,
  readStatic: (path: string) => Promise<Uint8Array | null>,
): Promise<BuiltCatalog> {
  const icons: { path: string; data: Uint8Array }[] = [];
  const seen = new Set<string>();
  const withIcon = async (e: ManifestEntry): Promise<CatalogEntry> => {
    let icon: string | null = null;
    if (e.icon) {
      const path = `icons/${safeSlug(e.id)}.png`;
      if (seen.has(path)) icon = path;
      else {
        const raw = await readStatic(e.icon);
        const png = raw ? await iconPng(raw) : null;
        if (png) {
          icons.push({ path, data: png });
          seen.add(path);
          icon = path;
        }
      }
    }
    return entry(e, icon);
  };
  const catalog: Catalog = {
    version: manifest.version ?? null,
    eshop: [],
    games: [],
  };
  for (const e of manifest.eshop ?? []) catalog.eshop.push(await withIcon(e));
  for (const e of manifest.games ?? []) catalog.games.push(await withIcon(e));
  return { catalog, icons };
}
