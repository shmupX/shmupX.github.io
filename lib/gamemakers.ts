// The Friday meeting flyers: one README.md a week, named for its MMDDYY date.
//
//   gamemakers.codemonkey.games/            -> every week, newest first
//   gamemakers.codemonkey.games/121126      -> Fri Dec 11, 2026 as a page
//   gamemakers.codemonkey.games/121126.md   -> the same week's README.md, raw
//   gamemakers.codemonkey.games/sprints     -> every sprint's notes on one page
//   gamemakers.codemonkey.games/sprints.md  -> the same notes, raw
//   codemonkey.games/gamemakers/...         -> the same on the apex
//
// The source is static/gamemakers/<MMDDYY>/README.md, so GitHub renders each
// week in its folder too. The server reads the copies embedded in
// lib/gamemakers-flyers.ts (`deno task gamemakers:build`), never the disk:
// Deploy runs a bundled server, and a file read relative to this module there
// finds nothing. Pages use the house style (/fonts/launcher.css,
// /house-style.css), and every heading and week carries a # link to itself.
// Asked ahead of the level subdomains, so the gamemakers root is never a NEW
// GAME named "gamemakers".

import { FLYERS, SPRINTS } from "./gamemakers-flyers.ts";
import { subdomainOf } from "./level-subdomain.ts";

/** The subdomain label the flyers answer on. */
export const GAMEMAKERS_LABEL = "gamemakers";

const SOURCE_URL =
  "https://github.com/shmupX/shmupX.github.io/blob/main/static/gamemakers";

/** Every week's id, oldest first (MMDDYY sorts as YYMMDD). */
export function flyerIds(): string[] {
  const key = (id: string) => id.slice(4, 6) + id.slice(0, 4);
  return Object.keys(FLYERS).sort((a, b) => key(a).localeCompare(key(b)));
}

/** "FRI 12.11.26" for 121126. */
export function flyerLabel(id: string): string {
  const mm = Number(id.slice(0, 2)), dd = Number(id.slice(2, 4));
  const yy = Number(id.slice(4, 6));
  const day = new Date(Date.UTC(2000 + yy, mm - 1, dd)).getUTCDay();
  const name = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][day];
  return `${name} ${id.slice(0, 2)}.${id.slice(2, 4)}.${id.slice(4, 6)}`;
}

export type GamemakersRoute =
  | { kind: "index"; base: string }
  | { kind: "page"; base: string; id: string }
  | { kind: "raw"; id: string }
  | { kind: "sprints"; base: string }
  | { kind: "sprints-raw" };

/** What a request for `pathname` on `host` gets, or null to pass it on. */
export function gamemakersRoute(
  host: string | null | undefined,
  pathname: string,
): GamemakersRoute | null {
  const onSubdomain = subdomainOf(host) === GAMEMAKERS_LABEL;
  let rest: string;
  let base: string;
  if (pathname === "/gamemakers" || pathname.startsWith("/gamemakers/")) {
    rest = pathname.slice("/gamemakers".length);
    base = "/gamemakers";
  } else if (onSubdomain) {
    rest = pathname;
    base = "";
  } else {
    return null;
  }
  if (rest === "" || rest === "/") return { kind: "index", base };
  if (rest === "/sprints" || rest === "/sprints/") {
    return { kind: "sprints", base };
  }
  if (rest === "/sprints.md" || rest === "/sprints/README.md") {
    return { kind: "sprints-raw" };
  }
  const m = /^\/(\d{6})(\/|\.md|\/README\.md)?$/.exec(rest);
  if (!m || !(m[1] in FLYERS)) return null;
  const id = m[1];
  return m[2] === ".md" || m[2] === "/README.md"
    ? { kind: "raw", id }
    : { kind: "page", base, id };
}

/** The response for a request, or null when it isn't a flyer path. */
export function handleGamemakers(req: Request): Response | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const url = new URL(req.url);
  const route = gamemakersRoute(
    req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host,
    url.pathname,
  );
  if (route === null) return null;
  const html = (page: string) => ["text/html; charset=utf-8", page];
  const text = (md: string) => ["text/plain; charset=utf-8", md];
  const [type, body] = route.kind === "raw"
    ? text(FLYERS[route.id])
    : route.kind === "sprints-raw"
    ? text(SPRINTS)
    : route.kind === "sprints"
    ? html(sprintsPage(route.base))
    : route.kind === "index"
    ? html(indexPage(route.base))
    : html(flyerPage(route.base, route.id));
  return new Response(req.method === "HEAD" ? null : body, {
    status: 200,
    headers: { "content-type": type, "cache-control": "public, max-age=300" },
  });
}

// ── Markdown, the small part the flyers use ─────────────────────────────────
// Fenced blocks, ### headings, - and 1. lists, paragraphs, **bold**, `code`
// and [links](https://...). Everything is escaped before it is marked up, and a
// link only keeps an http(s) or site-relative target.

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A heading's anchor: its letters and digits, lowercased, hyphen-joined. */
export function slugOf(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(
      /\[([^\]]+)\]\(([^)\s]+)\)/g,
      (all, label, href) =>
        /^(https?:\/\/|\/)/.test(href) ? `<a href="${href}">${label}</a>` : all,
    );
}

export function renderMarkdown(md: string): string {
  const out: string[] = [];
  const lines = md.replace(/<!--[\s\S]*?-->/g, "").split("\n");
  let list: "ul" | "ol" | null = null;
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("```")) {
      closeList();
      const body: string[] = [];
      while (++i < lines.length && !lines[i].startsWith("```")) {
        body.push(lines[i]);
      }
      out.push(`<pre class="ascii">${escapeHtml(body.join("\n"))}</pre>`);
      continue;
    }
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    if (h) {
      closeList();
      const id = slugOf(h[1]);
      out.push(
        `<h2 id="${id}"><a class="hash" href="#${id}" aria-label="Link to this section">#</a> ${
          inline(h[1])
        }</h2>`,
      );
      continue;
    }
    const li = /^(?:(-)|\d+\.)\s+(.*)$/.exec(line);
    if (li) {
      const kind = li[1] ? "ul" : "ol";
      if (list !== kind) {
        closeList();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inline(li[2])}</li>`);
      continue;
    }
    closeList();
    if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  return out.join("\n");
}

// ── Pages ───────────────────────────────────────────────────────────────────

function shell(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="/fonts/launcher.css">
  <link rel="stylesheet" href="/house-style.css">
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    html, body { margin: 0; background: var(--bg); }
    body { color: var(--ink); font: 15px/1.55 var(--font-mono); }
    a { color: var(--info); }
    .wrap { max-width: 760px; margin: 0 auto; padding-block: 32px 64px; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); display: grid; gap: 28px; }
    .head { display: grid; gap: 10px; border-bottom: 1px solid var(--line); padding-bottom: 20px; }
    .eyebrow { font-size: 12px; letter-spacing: .24em; text-transform: uppercase; color: var(--ink-dim); }
    .eyebrow a { color: inherit; }
    h1, h2 { font-family: var(--font-display); text-transform: uppercase; margin: 0; }
    h1 { font-weight: 900; font-size: clamp(24px, 6vw, 40px); letter-spacing: .14em; color: var(--accent); text-shadow: 0 0 18px color-mix(in srgb, var(--accent-glow) 45%, transparent); }
    h2 { font-weight: 800; font-size: 16px; letter-spacing: .2em; margin-top: 8px; scroll-margin-top: 16px; }
    .hash { color: var(--ink-dim); text-decoration: none; }
    .hash:hover, :target > .hash { color: var(--select); }
    pre.ascii { margin: 0; padding: 14px 16px; overflow-x: auto; background: var(--surface); border: 1px solid var(--line); color: var(--accent); font: 14px/1.25 ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace; text-shadow: 0 0 10px color-mix(in srgb, var(--accent-glow) 35%, transparent); }
    ul, ol { margin: 0; padding-left: 1.4em; display: grid; gap: 8px; }
    p { margin: 0; }
    code { font-family: var(--font-mono); color: var(--select); }
    strong { color: var(--ink-hi); }
    .flyer { display: grid; gap: 14px; }
    .weeks { list-style: none; padding: 0; gap: 0; border: 1px solid var(--line); }
    .weeks li { display: flex; gap: 12px; align-items: baseline; padding: 12px 14px; border-bottom: 1px solid var(--line); scroll-margin-top: 16px; }
    .weeks li:last-child { border-bottom: 0; }
    .weeks li:target { background: var(--surface-hi); }
    .weeks .nm { font-family: var(--font-display); font-weight: 700; letter-spacing: .14em; }
    .foot { display: flex; flex-wrap: wrap; gap: 8px 18px; border-top: 1px solid var(--line); padding-top: 18px; font-size: 13px; color: var(--ink-dim); }
  </style>
</head>
<body>
<div class="wrap">
${body}
</div>
</body>
</html>
`;
}

/** Every week, newest first, each with a # link to its own row. */
export function indexPage(base: string): string {
  const rows = flyerIds().reverse().map((id) =>
    `  <li id="${id}"><a class="hash" href="#${id}" aria-label="Link to this week">#</a> <a class="nm" href="${base}/${id}">${
      flyerLabel(id)
    }</a> <a href="${base}/${id}.md">README.md</a></li>`
  ).join("\n");
  return shell(
    "Game Makers · codemonkey.games",
    `<header class="head">
  <div class="eyebrow"><a href="https://codemonkey.games/">codemonkey.games</a> · game makers</div>
  <h1>Friday meetings</h1>
  <p class="eyebrow">One flyer a week · <a href="${base}/sprints">Sprint notes</a></p>
</header>
<ul class="weeks">
${rows}
</ul>`,
  );
}

/** One week's flyer, with links to the other weeks. */
export function flyerPage(base: string, id: string): string {
  const ids = flyerIds();
  const at = ids.indexOf(id);
  const prev = ids[at - 1], next = ids[at + 1];
  const nav = [
    prev
      ? `<a href="${base}/${prev}">◀ ${flyerLabel(prev)}</a>`
      : `<span>◀ first issue</span>`,
    `<a href="${base}/#${id}">All weeks</a>`,
    `<a href="${base}/${id}.md">README.md</a>`,
    `<a href="${SOURCE_URL}/${id}/README.md">GitHub</a>`,
    next ? `<a href="${base}/${next}">${flyerLabel(next)} ▶</a>` : "",
  ].filter(Boolean).join("\n  ");
  return shell(
    `${flyerLabel(id)} · Game Makers`,
    `<header class="head">
  <div class="eyebrow"><a href="${base}/">game makers</a> · <a href="https://codemonkey.games/">codemonkey.games</a></div>
</header>
<article class="flyer">
${renderMarkdown(FLYERS[id])}
</article>
<nav class="foot">
  ${nav}
</nav>`,
  );
}

/** Every sprint's notes on one page. */
export function sprintsPage(base: string): string {
  return shell(
    "Sprint notes · Game Makers",
    `<header class="head">
  <div class="eyebrow"><a href="${base}/">game makers</a> · <a href="https://codemonkey.games/">codemonkey.games</a></div>
</header>
<article class="flyer">
${renderMarkdown(SPRINTS)}
</article>
<nav class="foot">
  <a href="${base}/">All weeks</a>
  <a href="${base}/sprints.md">README.md</a>
  <a href="${SOURCE_URL}/sprints/README.md">GitHub</a>
</nav>`,
  );
}
