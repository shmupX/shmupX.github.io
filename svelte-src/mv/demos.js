// MV Creator demo names from ?demo=. URLSearchParams already turns
// `on%20my%20mind` and `on+my+mind` into `on my mind`; this folds case,
// trim, leftover plus signs, hyphens and runs of whitespace so the same
// demo opens for every spelling a person might type.

/** Fold a ?demo= value to a comparable key: trim, lower case, +/_/- to space. */
export function demoKey(raw) {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[+_-]+/g, " ")
    .replace(/\s+/g, " ");
}

const MIDAS = new Set(["midas", "track 12", "track12"]);
const CLOUD = new Set(["2002", "cloud", "wordcloud"]);
const ON_MY_MIND = new Set(["on my mind", "onmymind"]);
const BARAKA = new Set(["baraka"]);
const SWARM = new Set(["pyramid", "pyramid swarm", "swarm", "egypt", "pyramid hero", "6"]);
const LIGHTER = new Set(["lighter", "lighter boss", "lighterboss", "paintings"]);
const DOUGH = new Set(["dough", "i love the dough", "ilovethedough", "visualizer", "viz", "spritex visualizer"]);

/**
 * Which demo a ?demo= value names: "midas", "c2", "2002", "on-my-mind", "baraka", "dough", "lighter", "swarm",
 * "generic" for any other present value (every maker S0), or null when the
 * parameter is absent.
 */
export function whichDemo(raw, { present = raw != null } = {}) {
  if (!present) return null;
  const key = demoKey(raw);
  if (MIDAS.has(key) || MIDAS.has(String(raw ?? ""))) return "midas";
  if (key === "c2") return "c2";
  if (CLOUD.has(key) || CLOUD.has(String(raw ?? ""))) return "2002";
  if (ON_MY_MIND.has(key)) return "on-my-mind";
  if (BARAKA.has(key)) return "baraka";
  if (DOUGH.has(key)) return "dough";
  if (LIGHTER.has(key)) return "lighter";
  if (SWARM.has(key)) return "swarm";
  return "generic";
}

export const ON_MY_MIND_JSON = "/mv/on-my-mind.json";
export const ON_MY_MIND_ID = "demo-on-my-mind";
export const BARAKA_ID = "demo-baraka";
export const DOUGH_ID = "demo-dough";
export const LIGHTER_ID = "demo-lighter-boss";
export const SWARM_ID = "demo-pyramid-swarm";
