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
export const C2_MAX = 140;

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
export function c2PageHtml(html: string, search: string): string {
  const message = c2Message(search);
  if (!message) return html;
  const title = attr(`“${message}”`);
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${title} · C2</title>`)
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
