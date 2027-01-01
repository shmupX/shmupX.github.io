// Happy New Year mode for the SpriteX visualizer (static/visualizer):
// /visualizer/<name> and /visualizer/?name=<name> put a broadcast lower-third
// on the page. The page itself is static/visualizer/index.html; assets live
// under /visualizer/ too, so the name route has to answer ahead of
// staticFiles() without shadowing style.css / visualizer.js / sprites/.

/** Longest personalised name shown on the lower-third. */
export const NYE_NAME_MAX = 24;

/** Segments under /visualizer/ that are real static assets, not a name. */
const ASSET_SEGMENTS = new Set([
  "index.html",
  "style.css",
  "visualizer.js",
  "sprites",
]);

/**
 * True when `pathname` is /visualizer/<name> (optional trailing slash) and
 * the segment is a personalisation name rather than an asset path.
 */
export function isVisualizerNamePath(pathname: string): boolean {
  const m = /^\/visualizer\/([^/]+)\/?$/.exec(pathname);
  if (!m) return false;
  const seg = m[1];
  if (!seg || ASSET_SEGMENTS.has(seg)) return false;
  // Anything with a dot looks like a file (style.css, pack.json, …).
  if (seg.includes(".")) return false;
  return true;
}

/**
 * Decode a raw name segment or ?name= value: URL-decode, turn -/_ into
 * spaces, strip controls, collapse whitespace, cap at NYE_NAME_MAX.
 * Returns "" when there is nothing left to show.
 */
export function parseVisualizerName(raw: string): string {
  let text = String(raw ?? "");
  try {
    text = decodeURIComponent(text.replace(/\+/g, "%20"));
  } catch {
    /* keep the raw string when it is not valid URI encoding */
  }
  // deno-lint-ignore no-control-regex
  text = text
    .replace(/[-_]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...text];
  if (chars.length > NYE_NAME_MAX) {
    const cut = chars.slice(0, NYE_NAME_MAX).join("");
    const space = cut.lastIndexOf(" ");
    text = (space > NYE_NAME_MAX / 2 ? cut.slice(0, space) : cut).trimEnd();
  }
  return text;
}

/** Escape for HTML text / attributes. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Personalisation name from a visualizer URL: path segment first, then
 * ?name=. Empty string when the page should behave as plain visualizer.
 */
export function visualizerNameFromUrl(pathname: string, search = ""): string {
  if (isVisualizerNamePath(pathname)) {
    const m = /^\/visualizer\/([^/]+)\/?$/.exec(pathname);
    if (m) {
      const name = parseVisualizerName(m[1]);
      if (name) return name;
    }
  }
  const q = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  ).get("name");
  return q ? parseVisualizerName(q) : "";
}
