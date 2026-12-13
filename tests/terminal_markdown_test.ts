// Markdown in color for a terminal (lib/terminal-markdown.ts, wired in
// main.ts ahead of the flyers and staticFiles()).

import {
  assert,
  assertEquals,
  assertFalse,
  assertStringIncludes,
} from "@std/assert";
import {
  forTerminal,
  inlineAnsi,
  isMarkdownPath,
  renderAnsi,
  wantsAnsi,
} from "../lib/terminal-markdown.ts";
import { handleGamemakers } from "../lib/gamemakers.ts";
import { FLYERS } from "../lib/gamemakers-flyers.ts";

const CURL = "curl/8.11.1";
const BROWSER =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0";
const ESC = "\x1b[";
const RAW = "https://codemonkey.games/gamemakers/121126.md";

function req(url: string, ua?: string, method = "GET"): Request {
  return new Request(url, {
    method,
    headers: ua ? { "user-agent": ua } : undefined,
  });
}

/** The full answer for `r`: the flyer route wrapped as main.ts wraps it. */
async function serve(r: Request): Promise<Response> {
  const inner = handleGamemakers(r) ?? new Response(null, { status: 404 });
  return await forTerminal(r, inner);
}

// The escape character is the point: this takes the colors back out.
// deno-lint-ignore no-control-regex
const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

Deno.test("terminal-markdown: terminal clients get color, browsers don't", () => {
  for (const ua of [CURL, "Wget/1.24.5", "wget2/2.2.0", "HTTPie/3.2.4"]) {
    assert(wantsAnsi(req(RAW, ua)), ua);
  }
  assert(wantsAnsi(req(RAW, "xh/0.23.0")));
  assertFalse(wantsAnsi(req(RAW, BROWSER)));
  assertFalse(wantsAnsi(req(RAW)));
  assertFalse(wantsAnsi(req(RAW + "?plain", CURL)));
  assertFalse(wantsAnsi(req(RAW, CURL, "HEAD")));
});

Deno.test("terminal-markdown: only .md paths count as markdown", () => {
  assert(isMarkdownPath("/instructions.md"));
  assert(isMarkdownPath("/gamemakers/121126/README.md"));
  assertFalse(isMarkdownPath("/gamemakers/121126"));
  assertFalse(isMarkdownPath("/readme.md.html"));
});

Deno.test("terminal-markdown: curl gets the flyer in color", async () => {
  const res = await serve(req(RAW, CURL));
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("content-type"), "text/plain; charset=utf-8");
  assertStringIncludes(res.headers.get("vary") ?? "", "User-Agent");
  const text = await res.text();
  assertStringIncludes(text, ESC);
  // The banner, in the accent green, without its fence lines.
  assertStringIncludes(text, "\x1b[92m CODEMONKEY.GAMES ▸ FRIDAY MEETING");
  assertFalse(text.includes("```"));
  // Headings bold, the HTML comment gone, the link's address shown.
  assertStringIncludes(text, "\x1b[1m\x1b[92m🕹️ SHIPPED");
  assertFalse(text.includes("<!--"));
  assertStringIncludes(
    stripAnsi(text),
    "merge PR 125 https://github.com/shmupX/shmupX.github.io/pull/125",
  );
  assert(text.endsWith("\n"));
});

Deno.test("terminal-markdown: browsers and ?plain get the markdown as is", async () => {
  for (const r of [req(RAW, BROWSER), req(RAW + "?plain", CURL), req(RAW)]) {
    const res = await serve(r);
    assertEquals(await res.text(), FLYERS["121126"]);
    assertEquals(res.headers.get("content-type"), "text/plain; charset=utf-8");
    assertStringIncludes(res.headers.get("vary") ?? "", "User-Agent");
  }
});

Deno.test("terminal-markdown: other answers pass through untouched", async () => {
  const page = await serve(
    req("https://codemonkey.games/gamemakers/121126", CURL),
  );
  assertEquals(page.headers.get("content-type"), "text/html; charset=utf-8");
  assertEquals(page.headers.get("vary"), null);

  const missing = await forTerminal(
    req("https://codemonkey.games/instructions.md", CURL),
    new Response("not found", { status: 404 }),
  );
  assertEquals(missing.status, 404);
  assertEquals(await missing.text(), "not found");

  const binary = new Response("x", {
    headers: { "content-type": "application/octet-stream" },
  });
  assertEquals(
    await forTerminal(req("https://x/a.md", CURL), binary),
    binary,
  );
});

Deno.test("terminal-markdown: a static .md file (text/markdown) is colored too", async () => {
  const res = await forTerminal(
    req("https://codemonkey.games/instructions.md", CURL),
    new Response("# Set up\n\n1. Run `deno task dev`\n", {
      headers: {
        "content-type": "text/markdown; charset=UTF-8",
        "etag": '"abc"',
        "content-length": "37",
      },
    }),
  );
  assertEquals(res.headers.get("content-type"), "text/plain; charset=utf-8");
  assertEquals(res.headers.get("etag"), null);
  assertEquals(res.headers.get("content-length"), null);
  const text = await res.text();
  assertEquals(stripAnsi(text), "# Set up\n\n1. Run deno task dev\n");
  assertStringIncludes(text, "\x1b[93mdeno task dev\x1b[0m");
});

Deno.test("terminal-markdown: inline markup", () => {
  // Nothing inside a code span is read as bold or a link.
  assertEquals(
    stripAnsi(inlineAnsi("`**x** [a](https://b)` **y**")),
    "**x** [a](https://b) y",
  );
  // Bold ahead of a link on the same line leaves the link whole.
  assertEquals(
    stripAnsi(inlineAnsi("**a** · [b](https://c)")),
    "a · b https://c",
  );
  // A link whose label is its address isn't printed twice.
  assertEquals(
    stripAnsi(inlineAnsi("[https://a.b](https://a.b)")),
    "https://a.b",
  );
  // After a span the line goes back to its base style.
  assertStringIncludes(inlineAnsi("a **b** c", "\x1b[1m"), "\x1b[0m\x1b[1m c");
});

Deno.test("terminal-markdown: lists, quotes and spacing", () => {
  const text = renderAnsi(
    "- one\n  - two\n3. three\n> said\n\n\npara\n\n<!-- gone -->\n",
  );
  assertEquals(stripAnsi(text), "• one\n  • two\n3. three\n│ said\n\n\npara\n");
});
