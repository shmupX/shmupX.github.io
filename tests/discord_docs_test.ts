// docs/discord/*.md are posted to the 2028 Discord's DOCS channels, one
// message per piece between `<!-- message -->` markers. A Discord message
// holds at most 2000 characters, and every DOCS channel needs its file.
import { assert, assertEquals } from "@std/assert";

const DIR = new URL("../docs/discord/", import.meta.url);
const CHANNELS = [
  "getting-started",
  "how-to-play",
  "level-editor-guide",
  "modding-guide",
  "faq",
  "changelog",
];
const MARKER = /^<!-- message -->$/m;
const LIMIT = 2000;

function pieces(text: string): string[] {
  // Everything before the first marker is the file's own note, not a post.
  return text.split(MARKER).slice(1).map((p) => p.trim());
}

Deno.test("every DOCS channel has a file with at least one message", async () => {
  for (const name of CHANNELS) {
    const text = await Deno.readTextFile(new URL(`${name}.md`, DIR));
    const posts = pieces(text);
    assert(posts.length > 0, `${name}.md has no <!-- message --> pieces`);
    for (const p of posts) {
      assert(p.length > 0, `${name}.md has an empty piece`);
    }
  }
});

Deno.test("every message fits in one Discord message", async () => {
  for (const name of CHANNELS) {
    const text = await Deno.readTextFile(new URL(`${name}.md`, DIR));
    pieces(text).forEach((p, i) => {
      assert(
        p.length <= LIMIT,
        `${name}.md piece ${i + 1} is ${p.length} characters (max ${LIMIT})`,
      );
    });
  }
});

Deno.test("the docs README lists exactly the DOCS channels", async () => {
  const readme = await Deno.readTextFile(new URL("README.md", DIR));
  const listed = [...readme.matchAll(/\| \[([a-z-]+)\.md\]/g)].map((m) => m[1]);
  assertEquals([...listed].sort(), [...CHANNELS].sort());
});
