import { assert, assertEquals } from "@std/assert";
import {
  C2_MAX,
  c2Audio,
  c2FriendlyPath,
  c2LineAt,
  c2Lines,
  c2Message,
  c2PageHtml,
  c2SongName,
  c2Title,
  c2VariantAudio,
  c2VariantResponse,
  isC2Page,
} from "../lib/c2-page.ts";

Deno.test("c2Message reads ?text= with its quotes taken off", () => {
  assertEquals(
    c2Message("?text=%22since%20I%20have%20no%20cool%20shoes%22"),
    "since I have no cool shoes",
  );
  // Typed into a phone's address bar unencoded, the browser sends this.
  assertEquals(
    c2Message('?text="since I have no cool shoes"'),
    "since I have no cool shoes",
  );
  assertEquals(c2Message("?text=since+I+have"), "since I have");
  assertEquals(c2Message("?text=%E2%80%9Chi%E2%80%9D"), "hi");
  assertEquals(c2Message("?t=yo"), "yo");
  assertEquals(c2Message(""), "");
  assertEquals(c2Message("?text=%0A%20a%09b%20"), "a b");
  // Only one wrapping pair goes; inner quotes stay.
  assertEquals(c2Message('?text="a "b" c"'), 'a "b" c');
});

Deno.test("c2Message cuts a long message at a word", () => {
  const long = "word ".repeat(60);
  const out = c2Message("?text=" + encodeURIComponent(long));
  assert(out.endsWith("…"));
  assert([...out].length <= C2_MAX + 1);
});

Deno.test("c2PageHtml puts the message in the title and preview, escaped", () => {
  const html = Deno.readTextFileSync(
    new URL("../static/c2/index.html", import.meta.url),
  );
  const out = c2PageHtml(
    html,
    "?text=" + encodeURIComponent('"<b>no cool shoes</b> & more"'),
  );
  assert(
    out.includes(
      "<title>“&lt;b&gt;no cool shoes&lt;/b&gt; &amp; more” · C2</title>",
    ),
  );
  assert(
    out.includes(
      '<meta property="og:title" content="“&lt;b&gt;no cool shoes&lt;/b&gt; &amp; more”">',
    ),
  );
  assert(out.includes('<meta name="twitter:title" content="“&lt;b&gt;'));
  assert(!out.includes("<b>no"));
  assertEquals(c2PageHtml(html, ""), html);
  assert(isC2Page("/c2/") && isC2Page("/c2/index.html") && !isC2Page("/c2"));
});

Deno.test("c2Audio takes a song from Daniel's own hosts only", () => {
  assertEquals(
    c2Audio("?audio=https://easierbycode.com/c2-v2.mp3"),
    "https://easierbycode.com/c2-v2.mp3",
  );
  assertEquals(
    c2Audio("?audio=%20easierbycode.com/c2-v2.mp3%20"),
    "https://easierbycode.com/c2-v2.mp3",
  );
  assertEquals(
    c2Audio("?audio=http://easierbycode.com/C2.mp3"),
    "https://easierbycode.com/C2.mp3",
  );
  assertEquals(
    c2Audio("?mp3=/midas.mp3", "https://mv.codemonkey.games"),
    "https://mv.codemonkey.games/midas.mp3",
  );
  assertEquals(c2Audio("?audio=https://evil.example/x.mp3"), "");
  assertEquals(
    c2Audio("?audio=https://easierbycode.com.evil.example/x.mp3"),
    "",
  );
  assertEquals(c2Audio("?audio=javascript:alert(1)"), "");
  assertEquals(c2Audio(""), "");
});

Deno.test("a song on easierbycode.com has its own mv. address", () => {
  assertEquals(c2FriendlyPath("https://easierbycode.com/c2-v2.mp3"), "/c2-v2");
  assertEquals(c2FriendlyPath("https://easierbycode.com/C2.mp3"), "");
  assertEquals(c2FriendlyPath("https://easierbycode.com/mv/x.mp3"), "");
  assertEquals(c2FriendlyPath("https://codemonkey.games/x.mp3"), "");
  assertEquals(c2VariantAudio("/c2-v2"), "https://easierbycode.com/c2-v2.mp3");
  assertEquals(c2VariantAudio("/c2-v2/"), "https://easierbycode.com/c2-v2.mp3");
  assertEquals(c2VariantAudio("/c2"), null);
  assertEquals(c2VariantAudio("/a/b"), null);
  assertEquals(c2VariantAudio("/x.mp3"), null);
  assertEquals(c2Title("c2-v2"), "C2 V2");
  assertEquals(c2SongName("https://easierbycode.com/c2-v2.mp3"), "c2-v2");
});

Deno.test("the message runs as subtitle lines", () => {
  const lines = c2Lines(
    "Sorry I kissed your girl. Here's that pair of Jordans you've been wanting almost as much as dancer wanted me",
  );
  assertEquals(lines[0], "Sorry I kissed your girl.");
  assert(lines.length >= 3);
  assert(lines.every((l) => l.length <= 40), lines.join(" | "));
  assertEquals(
    lines.join(" "),
    "Sorry I kissed your girl. Here's that pair of Jordans you've been wanting almost as much as dancer wanted me",
  );
  assertEquals(c2Lines("since I have no cool shoes"), [
    "since I have no cool shoes",
  ]);
  assertEquals(c2LineAt(lines, 0), lines[0]);
  assertEquals(c2LineAt(lines, 100, { until: 50 }), "");
  // It goes round again.
  assert(c2LineAt(lines, 600));
  // On a beat grid each line holds whole bars.
  assertEquals(c2LineAt(lines, 3.9, { bar: 2 }), lines[0]);
  assertEquals(c2LineAt(lines, 4.1, { bar: 2 }), lines[1]);
});

Deno.test("mv.codemonkey.games/<name> serves the page when the mp3 is there", async () => {
  const page = Deno.readTextFileSync(
    new URL("../static/c2/index.html", import.meta.url),
  );
  let asked = 0;
  const fetcher = ((url: string) => {
    asked++;
    return Promise.resolve(
      url.endsWith("/c2-v2.mp3")
        ? new Response(null, {
          status: 200,
          headers: { "content-type": "audio/mpeg" },
        })
        : new Response(null, { status: 404 }),
    );
  }) as unknown as typeof fetch;
  const req = new Request("https://mv.codemonkey.games/c2-v2?text=yo");
  const res = await c2VariantResponse(
    req,
    "mv",
    () => Promise.resolve(page),
    fetcher,
    () => 0,
  );
  assert(res);
  assertEquals(res.status, 200);
  const html = await res.text();
  assert(
    html.includes(
      '<meta name="c2-audio" content="https://easierbycode.com/c2-v2.mp3">',
    ),
  );
  assert(html.includes("<title>“yo” · C2 V2</title>"));
  assert(!html.includes("og:video"));
  // Cached: asked once.
  await c2VariantResponse(
    req,
    "mv",
    () => Promise.resolve(page),
    fetcher,
    () => 1,
  );
  assertEquals(asked, 1);
  assertEquals(
    await c2VariantResponse(
      new Request("https://mv.codemonkey.games/nope"),
      "mv",
      () => Promise.resolve(page),
      fetcher,
      () => 0,
    ),
    null,
  );
  assertEquals(
    await c2VariantResponse(
      new Request("https://codemonkey.games/c2-v2"),
      null,
      () => Promise.resolve(page),
      fetcher,
      () => 0,
    ),
    null,
  );
});

Deno.test("the preview title names the song", () => {
  const html = "<title>x</title>";
  assertEquals(
    c2PageHtml(html, "?text=yo&audio=https://easierbycode.com/sahara.mp3"),
    "<title>“yo” · SAHARA</title>",
  );
  assertEquals(c2PageHtml(html, "?text=yo"), "<title>“yo” · C2</title>");
});
