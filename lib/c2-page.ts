// The C2 music video page (static/c2, svelte-src/c2): codemonkey.games/c2 and
// mv.codemonkey.games/c2 play Team Sleep's C2, the arcade music video made in
// MV Creator, with a message from the link shown in it:
//
//   mv.codemonkey.games/c2?text=%22since%20I%20have%20no%20cool%20shoes%22
//
// c2Message() reads that message the same way for the page (in the browser)
// and for the server, which puts it in the page's title and link preview
// (c2PageHtml), so a texted link previews with the message on it.

/** The longest message shown; anything past it is cut at a word. */
export const C2_MAX = 280;

/** Where the video and its still live (easierbycode.com, GitHub Pages). */
export const C2_VIDEO = "https://easierbycode.com/mv/c2-music-video.mp4";
export const C2_POSTER = "https://easierbycode.com/mv/c2-bg.jpg";

const PAIRS: Array<[string, string]> = [
  ['"', '"'],
  ["“", "”"],
  ["'", "'"],
  ["‘", "’"],
];

/**
 * The message a query carries in ?text= (or ?t= / ?msg=), cleaned for
 * display: whitespace runs to one space, no control characters, one pair of
 * wrapping quotes taken off (the page draws its own), at most C2_MAX
 * characters. "" when there is none.
 */
export function c2Message(search: string): string {
  const params = new URLSearchParams(search);
  let text = params.get("text") ?? params.get("t") ?? params.get("msg") ?? "";
  // deno-lint-ignore no-control-regex
  text = text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ")
    .trim();
  for (const [open, close] of PAIRS) {
    if (
      text.length >= 2 && text.startsWith(open) && text.endsWith(close)
    ) {
      text = text.slice(open.length, -close.length).trim();
      break;
    }
  }
  const chars = [...text];
  if (chars.length > C2_MAX) {
    const cut = chars.slice(0, C2_MAX).join("");
    const space = cut.lastIndexOf(" ");
    text = (space > C2_MAX / 2 ? cut.slice(0, space) : cut) + "…";
  }
  return text;
}

function attr(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/**
 * The page's HTML with the message from `search` in its <title> and link
 * preview (og:title, twitter:title), or the HTML as it is when there is none.
 */
export function c2PageHtml(html: string, search: string, name = ""): string {
  const message = c2Message(search);
  if (!message) return html;
  const title = attr(`“${message}”`);
  const song = attr(
    name || c2Title(c2SongName(c2Audio(search))) || "C2",
  );
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${title} · ${song}</title>`)
    .replace(
      /(<meta property="og:title" content=")[^"]*(")/,
      `$1${title}$2`,
    )
    .replace(
      /(<meta name="twitter:title" content=")[^"]*(")/,
      `$1${title}$2`,
    );
}

/** True for the page's own paths, the ones c2PageHtml rewrites. */
export function isC2Page(pathname: string): boolean {
  return pathname === "/c2/" || pathname === "/c2/index.html";
}

/** Hosts a song may come from: Daniel's own, which answer CORS for the ear. */
const AUDIO_HOSTS = ["easierbycode.com", "codemonkey.games"];
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * The song a query names in ?audio= (or ?mp3= / ?song=), as an absolute
 * https URL, or "" when it names none or one from anywhere else. A path on
 * this site ("/midas.mp3") counts, against `origin`.
 */
export function c2Audio(
  search: string,
  origin = "https://codemonkey.games",
): string {
  const params = new URLSearchParams(search);
  const raw =
    (params.get("audio") ?? params.get("mp3") ?? params.get("song") ?? "")
      .trim();
  if (!raw) return "";
  let url: URL;
  try {
    url = new URL(
      raw.startsWith("/") ? raw : raw.replace(/^(?!https?:)/i, "https://"),
      origin,
    );
  } catch {
    return "";
  }
  const host = url.hostname.toLowerCase();
  if (url.origin === new URL(origin).origin) return url.href;
  if (!AUDIO_HOSTS.some((h) => host === h || host.endsWith("." + h))) return "";
  if (url.protocol === "http:") url.protocol = "https:";
  return url.protocol === "https:" && !url.port ? url.href : "";
}

/** The song's own name: its file name without .mp3, or "". */
export function c2SongName(audio: string): string {
  try {
    const file = decodeURIComponent(
      new URL(audio).pathname.split("/").pop() ?? "",
    );
    return file.replace(/\.(mp3|m4a|wav|ogg|aac)$/i, "");
  } catch {
    return "";
  }
}

/** The song's own address on mv.codemonkey.games, or "" when it has none. */
export function c2FriendlyPath(audio: string): string {
  let url: URL;
  try {
    url = new URL(audio);
  } catch {
    return "";
  }
  if (url.hostname !== "easierbycode.com" || url.search || url.hash) return "";
  const m = /^\/([^/]+)\.mp3$/.exec(url.pathname);
  if (!m || !NAME_RE.test(m[1]) || m[1].toLowerCase() === "c2") return "";
  return "/" + m[1];
}

/** The mp3 a path on mv.codemonkey.games stands for, or null (c2Variant). */
export function c2VariantAudio(pathname: string): string | null {
  const m = /^\/([^/]+?)\/?$/.exec(pathname);
  if (!m || !NAME_RE.test(m[1]) || m[1].toLowerCase() === "c2") return null;
  return `https://easierbycode.com/${m[1]}.mp3`;
}

/** A song title from its file name: "c2-v2" -> "C2 V2". */
export function c2Title(name: string): string {
  return name.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().toUpperCase()
    .slice(0, 24);
}

/**
 * The message as subtitle lines: sentence by sentence, each cut into lines of
 * at most ~6 words (about 34 characters), never leaving one word alone.
 */
export function c2Lines(message: string): string[] {
  if (!message) return [];
  const sentences = message.match(/[^.!?…]+[.!?…]*["”’')]*\s*/g) ?? [message];
  const out: string[] = [];
  for (const sentence of sentences) {
    const words = sentence.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const count = Math.max(1, Math.ceil(words.join(" ").length / 34));
    const per = Math.ceil(words.length / count);
    for (let i = 0; i < words.length; i += per) {
      out.push(words.slice(i, i + per).join(" "));
    }
    if (
      out.length > 1 && out[out.length - 1].split(" ").length === 1 && per > 1
    ) {
      const last = out.pop()!;
      out[out.length - 1] += " " + last;
    }
  }
  return out;
}

/** How long a line stays up, in seconds: longer for more words. */
export function c2Hold(line: string): number {
  return Math.max(2.6, Math.min(5, 1.2 + 0.42 * line.split(" ").length));
}

/**
 * The line up at time t, when the lines run one after another from `start`
 * and around again, each held c2Hold() seconds, or rounded to whole bars of
 * `bar` seconds when the beat is known. "" before start and from `until` on.
 */
export function c2LineAt(
  lines: readonly string[],
  t: number,
  { start = 0, until = Infinity, bar = 0 } = {},
): string {
  if (!lines.length || t < start || t >= until) return "";
  const holds = lines.map((l) => {
    const h = c2Hold(l);
    return bar > 0 ? Math.max(1, Math.round(h / bar)) * bar : h;
  });
  const round = holds.reduce((a, b) => a + b, 0);
  let at = (t - start) % round;
  for (let i = 0; i < lines.length; i++) {
    if (at < holds[i]) return lines[i];
    at -= holds[i];
  }
  return lines[lines.length - 1];
}

/**
 * The C2 page's HTML for a song's own address: the song put in for the page
 * to read (meta c2-audio), and its name in the title and link preview.
 */
export function c2VariantHtml(
  html: string,
  audio: string,
  search: string,
): string {
  const name = attr(c2Title(c2SongName(audio)) || "C2");
  let out = html.replace(
    "</head>",
    `    <meta name="c2-audio" content="${attr(audio)}">\n  </head>`,
  )
    .replace(
      /<title>[^<]*<\/title>/,
      `<title>${name} · the music video</title>`,
    )
    .replace(
      /(<meta property="og:title" content=")[^"]*(")/,
      `$1${name} · the music video$2`,
    )
    .replace(
      /(<meta name="twitter:title" content=")[^"]*(")/,
      `$1${name} · the music video$2`,
    )
    .replace(/<meta property="og:video[^>]*>\s*/g, "");
  out = c2PageHtml(out, search, c2Title(c2SongName(audio)) || "C2");
  return out;
}

const variantSeen = new Map<string, { at: number; ok: boolean }>();

/**
 * mv.codemonkey.games/<name>: the C2 page making the music video for
 * easierbycode.com/<name>.mp3, when that file is there (asked once, kept for
 * five minutes, a miss for one). Asked only after the site has answered 404,
 * so no page or link is ever shadowed. null for anything else.
 */
export async function c2VariantResponse(
  req: Request,
  label: string | null,
  readPage: () => Promise<string | null>,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<Response | null> {
  if (label !== "mv" || (req.method !== "GET" && req.method !== "HEAD")) {
    return null;
  }
  const url = new URL(req.url);
  const audio = c2VariantAudio(url.pathname);
  if (!audio) return null;
  const seen = variantSeen.get(audio);
  let ok: boolean;
  if (seen && now() - seen.at < (seen.ok ? 300_000 : 60_000)) ok = seen.ok;
  else {
    try {
      const res = await fetcher(audio, {
        method: "HEAD",
        signal: AbortSignal.timeout(5_000),
      });
      const type = res.headers.get("content-type") ?? "";
      ok = res.ok && /audio|mpeg|octet-stream/.test(type);
    } catch {
      ok = false;
    }
    variantSeen.set(audio, { at: now(), ok });
  }
  if (!ok) return null;
  const html = await readPage();
  if (html === null) return null;
  const body = c2VariantHtml(html, audio, url.search);
  return new Response(req.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
