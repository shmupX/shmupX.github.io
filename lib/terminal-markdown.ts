// Markdown in color for a terminal: `curl codemonkey.games/<anything>.md`.
//
// A browser asking for a .md file gets the markdown as it is, and so does any
// client that isn't a terminal HTTP tool. curl, wget, HTTPie and xh get it
// marked up with ANSI escapes in the house colors: fenced blocks (the ASCII
// banners) in the accent green, headings bold, `code` in the select yellow,
// links in the info cyan with their address after them. A server can't see
// whether the output is a terminal, so `?plain` asks for the markdown as is,
// for `curl -o` or a pipe. Every .md answer says `Vary: User-Agent`, so a
// cache never hands one client's form to the other.
//
// Wired in main.ts ahead of every handler that serves markdown (the flyers in
// lib/gamemakers.ts and staticFiles()), so a page added to static/ later gets
// the same treatment with nothing to change here.

/** The 16 basic ANSI colors only: they follow the terminal's own theme. */
const SGR = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  underline: "\x1b[4m",
  accent: "\x1b[92m", // bright green: --accent in the default (XBOX) theme
  select: "\x1b[93m", // bright yellow: --select
  info: "\x1b[96m", // bright cyan: --info
  inkHi: "\x1b[97m", // bright white: --ink-hi
} as const;

/** User agents of terminal HTTP clients, which get the colored form. */
const TERMINAL_CLIENT = /^(curl|wget2?|httpie|xh)\//i;

/** Whether `req` should get markdown in color rather than as it is. */
export function wantsAnsi(req: Request): boolean {
  if (req.method !== "GET") return false;
  if (new URL(req.url).searchParams.has("plain")) return false;
  return TERMINAL_CLIENT.test(req.headers.get("user-agent") ?? "");
}

/** Whether `pathname` names a markdown file. */
export function isMarkdownPath(pathname: string): boolean {
  return /\.md$/i.test(pathname);
}

/**
 * **bold** and [label](url) in a stretch of text with no `code` in it. One
 * pass, so the escapes it writes (which start with "[") are never read again
 * as the start of a link.
 */
function styleText(text: string, base: string): string {
  return text.replace(
    /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_, bold?: string, label?: string, href?: string) => {
      if (bold !== undefined) {
        return `${SGR.bold}${SGR.inkHi}${bold}${SGR.reset}${base}`;
      }
      const link = `${SGR.info}${SGR.underline}${label}${SGR.reset}${base}`;
      return label === href
        ? link
        : `${link} ${SGR.dim}${href}${SGR.reset}${base}`;
    },
  );
}

/** One line's inline markup. `base` is the style to fall back to after a span. */
export function inlineAnsi(line: string, base = ""): string {
  // Code spans first, so nothing inside one is read as bold or a link.
  return line.split(/(`[^`]+`)/).map((part) =>
    part.length > 2 && part.startsWith("`") && part.endsWith("`")
      ? `${SGR.select}${part.slice(1, -1)}${SGR.reset}${base}`
      : styleText(part, base)
  ).join("");
}

/**
 * The markdown `md` for a terminal. It keeps the source's lines and spacing,
 * drops HTML comments and the fence lines, and colors the rest. Fenced blocks
 * are left exactly as written, ASCII art included.
 */
export function renderAnsi(md: string): string {
  const out: string[] = [];
  const lines = md.replace(/<!--[\s\S]*?-->/g, "").replace(/\r\n/g, "\n")
    .split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("```")) {
      while (++i < lines.length && !lines[i].startsWith("```")) {
        out.push(`${SGR.accent}${lines[i]}${SGR.reset}`);
      }
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const style = SGR.bold + SGR.accent;
      out.push(
        `${SGR.dim}${h[1]}${SGR.reset} ${style}${
          inlineAnsi(h[2], style)
        }${SGR.reset}`,
      );
      continue;
    }
    const li = /^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/.exec(line);
    if (li) {
      const mark = li[2]
        ? `${SGR.accent}•${SGR.reset}`
        : `${SGR.bold}${SGR.select}${li[3]}.${SGR.reset}`;
      out.push(`${li[1]}${mark} ${inlineAnsi(li[4])}`);
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      out.push(`${SGR.dim}│${SGR.reset} ${inlineAnsi(quote[1])}`);
      continue;
    }
    out.push(inlineAnsi(line));
  }
  return out.join("\n").replace(/\n+$/, "") + "\n";
}

/** Whether a response's type is one this module rewrites. */
function isMarkdownType(contentType: string | null): boolean {
  return /^text\/(markdown|plain)\b/i.test(contentType ?? "");
}

/**
 * `res`, the answer to `req`, in color when a terminal client asked for a
 * markdown file and got one, otherwise as it was. Either way a markdown answer
 * carries `Vary: User-Agent`.
 */
export async function forTerminal(
  req: Request,
  res: Response,
): Promise<Response> {
  if (!isMarkdownPath(new URL(req.url).pathname)) return res;
  if (res.status !== 200 || !isMarkdownType(res.headers.get("content-type"))) {
    return res;
  }
  const headers = new Headers(res.headers);
  headers.append("vary", "User-Agent");
  if (!wantsAnsi(req)) {
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }
  const text = renderAnsi(await res.text());
  headers.set("content-type", "text/plain; charset=utf-8");
  headers.delete("content-length");
  headers.delete("etag");
  headers.delete("last-modified");
  return new Response(text, { status: 200, headers });
}
