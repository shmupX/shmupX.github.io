import { assert, assertEquals } from "@std/assert";
import { C2_MAX, c2Message, c2PageHtml, isC2Page } from "../lib/c2-page.ts";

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
