// Where MV Creator keeps things in the visitor's browser.
//
// Projects (small JSON) go in localStorage: `mv:index` lists them, each one is
// `mv:project:<id>`, and `mv:current` is the one to reopen. Media (the audio
// track, uploaded pictures) is too big for that, so it goes in IndexedDB
// ("mv-media", one blob per key); a clip's src is then `idb:<key>`.

const INDEX = "mv:index";
const CURRENT = "mv:current";
const projectKey = (id) => `mv:project:${id}`;

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/** Saved projects, newest first: [{ id, title, savedAt }]. */
export function listProjects() {
  const index = readJSON(INDEX, {});
  return Object.entries(index)
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
}

/** Save; returns "" or the reason it couldn't (usually a full storage). */
export function saveProject(p) {
  try {
    localStorage.setItem(projectKey(p.id), JSON.stringify(p));
    const index = readJSON(INDEX, {});
    index[p.id] = { title: p.title, savedAt: Date.now() };
    localStorage.setItem(INDEX, JSON.stringify(index));
    localStorage.setItem(CURRENT, p.id);
    return "";
  } catch (err) {
    return String(err?.name === "QuotaExceededError" ? "Browser storage is full" : err?.message ?? err);
  }
}

export function loadProject(id) {
  return readJSON(projectKey(id), null);
}

export function currentProjectId() {
  try {
    return localStorage.getItem(CURRENT);
  } catch {
    return null;
  }
}

export function deleteProject(id) {
  try {
    localStorage.removeItem(projectKey(id));
    const index = readJSON(INDEX, {});
    delete index[id];
    localStorage.setItem(INDEX, JSON.stringify(index));
    if (localStorage.getItem(CURRENT) === id) localStorage.removeItem(CURRENT);
  } catch { /* nothing to undo */ }
}

// ------------------------------------------------------------------ media

let dbPromise = null;
function db() {
  if (!globalThis.indexedDB) return Promise.reject(new Error("No IndexedDB"));
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("mv-media", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("blobs");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction("blobs", mode);
    const req = fn(t.objectStore("blobs"));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
}

export const putMedia = (key, blob) => tx("readwrite", (s) => s.put(blob, key));
export const getMedia = (key) => tx("readonly", (s) => s.get(key));
export const deleteMedia = (key) => tx("readwrite", (s) => s.delete(key));

const urls = new Map();

/** An object URL for `idb:<key>` (cached), or the src itself for any other URL. */
export async function mediaURL(src) {
  if (!src || typeof src !== "string") return "";
  if (!src.startsWith("idb:")) return src;
  if (urls.has(src)) return urls.get(src);
  const blob = await getMedia(src.slice(4)).catch(() => null);
  const url = blob ? URL.createObjectURL(blob) : "";
  urls.set(src, url);
  return url;
}

/** A data: URL for `idb:<key>`, for exports that have to carry the picture. */
export async function mediaDataURL(src) {
  if (!src || typeof src !== "string") return "";
  if (!src.startsWith("idb:")) return src;
  const blob = await getMedia(src.slice(4)).catch(() => null);
  if (!blob) return "";
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => resolve("");
    r.readAsDataURL(blob);
  });
}
