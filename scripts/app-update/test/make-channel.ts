// For .github/workflows/app-update-test.yml: a channel one build newer than
// the app staged from this checkout. Writes <out>/channel/ with the real
// channel plus one changed image (padded so its download takes a few
// seconds on a throttled connection) and a sample changelog.
//
//   deno run -A scripts/app-update/test/make-channel.ts <out> <appBuiltAt>

import { join } from "@std/path";
import { buildChannel } from "../build-channel.ts";

const [out, builtAt] = Deno.args;
const dir = join(out, "channel");
const later = (min: number) =>
  new Date(Date.parse(builtAt) + min * 60000).toISOString();
const channel = await buildChannel(dir, {
  changelog: [
    {
      sha: "c0ffee1",
      date: later(30),
      subject: "Boss entrances shimmer on every stage",
      body:
        "The cellular-noise reflection now plays for every boss, and fades to the normal shadow once the boss is in place.\n\nCo-Authored-By: Someone <x@example.com>",
    },
    {
      sha: "c0ffee2",
      date: later(20),
      subject: "Staff roll: Agent Hazey floats when tapped",
      body: "",
    },
    {
      sha: "c0ffee3",
      date: later(10),
      subject: "Faster title screen on older phones",
      body: "",
    },
    {
      sha: "c0ffee4",
      date: later(5),
      subject: "Merge pull request #1 from x/y",
      body: "",
    },
    {
      sha: "0ld0001",
      date: later(-60),
      subject: "Already in the installed build",
      body: "",
    },
  ],
});

// One asset the app has, changed: the same picture with 3 MB after it.
const pick = Object.keys(channel.files).find((p) => p.endsWith(".png"))!;
const src = await Deno.readFile(join("static/games/2028-ai", pick));
const pad = new Uint8Array(3 * 1024 * 1024);
for (let i = 0; i < pad.length; i++) pad[i] = (i * 2654435761) & 0xff;
const bytes = new Uint8Array(src.length + pad.length);
bytes.set(src);
bytes.set(pad, src.length);
const sha = Array.from(
  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
).map((b) => b.toString(16).padStart(2, "0")).join("");
await Deno.writeFile(join(dir, "changed.png"), bytes);
channel.files[pick] = { sha256: sha, size: bytes.length, url: "changed.png" };
channel.version = "test" + sha.slice(0, 8);
channel.builtAt = later(31);
await Deno.writeTextFile(join(dir, "manifest.json"), JSON.stringify(channel));
console.log("channel " + channel.version + ": " + pick + " changed");
