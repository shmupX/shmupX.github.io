// every maker's asset library: the shared `sprites/` store in the Realtime
// Database, the same one spriteX's packer and the pixel editor write to.
// Each frame is its own key (`name_0`, `name_1`, …) holding a PNG as base64
// or as a data URL, so the library groups keys back into named assets.
//
// Read over REST rather than the Firebase SDK: the page only lists and reads,
// and REST needs no SDK script and no shim. The database URL comes from
// /firebase-config.js, the one copy of the config every game page loads.

const FALLBACK_DB = "https://evil-invaders-default-rtdb.firebaseio.com";

export function dbURL() {
  const url = globalThis.__FIREBASE_CONFIG__?.databaseURL ?? FALLBACK_DB;
  return url.replace(/\/+$/, "");
}

/**
 * Every asset in the library, grouped from its frame keys.
 * @returns {Promise<{ name: string, frames: string[] }[]>}
 */
export async function listAssets() {
  const res = await fetch(`${dbURL()}/sprites.json?shallow=true`);
  if (!res.ok) throw new Error(`library answered ${res.status}`);
  const keys = Object.keys((await res.json()) ?? {});
  const groups = new Map();
  for (const key of keys) {
    const m = key.match(/^(.*)_(\d+)$/);
    const name = m ? m[1] : key;
    const index = m ? Number(m[2]) : 0;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push({ key, index });
  }
  return [...groups].map(([name, frames]) => ({
    name,
    frames: frames.sort((a, b) => a.index - b.index).map((f) => f.key),
  }));
}

const cache = new Map();

/** One frame as an <img>-ready data URL, or null if it isn't there. Cached. */
export function spriteURL(key) {
  if (!cache.has(key)) {
    cache.set(
      key,
      fetch(`${dbURL()}/sprites/${encodeURIComponent(key)}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then(toDataURL)
        .catch(() => null),
    );
  }
  return cache.get(key);
}

function toDataURL(value) {
  let v = value;
  if (v && typeof v === "object") v = v.png ?? v.dataURL ?? null;
  if (typeof v !== "string" || v === "") return null;
  return v.startsWith("data:") ? v : `data:image/png;base64,${v}`;
}
