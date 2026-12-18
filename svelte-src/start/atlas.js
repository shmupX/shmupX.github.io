// The flipbook's sprites are read straight from the game's own atlases at run
// time: the JSON gives each frame's rectangle and the PNG is the same file the
// game loads, so no frame, model or pixel is copied into this page.

export const ATLASES = {
  game: "/games/2028-ai/assets/game_asset.json",
  powerups: "/games/2028-ai/assets/powerups.json",
};

const cache = new Map();

/** { image, w, h, frames: { name: {x, y, w, h} } } for an atlas key. */
export function loadAtlas(key) {
  const url = ATLASES[key];
  if (!url) return Promise.reject(new Error(`no atlas ${key}`));
  if (!cache.has(key)) {
    cache.set(
      key,
      fetch(url).then((r) => r.json()).then((json) => {
        const frames = {};
        const list = Array.isArray(json.frames)
          ? json.frames
          : Object.entries(json.frames).map(([filename, f]) => ({
            filename,
            ...f,
          }));
        for (const f of list) frames[f.filename] = f.frame;
        return {
          image: new URL(json.meta.image, new URL(url, location.href)).href,
          w: json.meta.size.w,
          h: json.meta.size.h,
          frames,
        };
      }),
    );
  }
  return cache.get(key);
}
