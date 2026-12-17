// deno task genius:check
// Reads version.json from both live copies of Genius Avenue and says whether
// they match each other and this checkout's static/genius/version.json.
// Exits 1 when they differ. Run `deno task genius:build` and
// `deno task genius:easierbycode <checkout>`, push both, then check again.
const COPIES = [
  "https://codemonkey.games/genius/version.json",
  "https://easierbycode.com/genius/version.json",
];

type V = { version?: string; shmupxCommit?: string };
const local: V = JSON.parse(
  await Deno.readTextFile(new URL("../static/genius/version.json", import.meta.url)),
);
console.log(`this checkout      ${local.version}`);

const seen: string[] = [];
for (const url of COPIES) {
  try {
    const r = await fetch(url, { cache: "no-store" });
    const v: V = r.ok ? await r.json() : {};
    const got = v.version ?? `HTTP ${r.status}`;
    seen.push(got);
    console.log(`${url.padEnd(48)} ${got}${v.shmupxCommit ? `  (built on ${v.shmupxCommit})` : ""}`);
  } catch (e) {
    seen.push("unreachable");
    console.log(`${url.padEnd(48)} unreachable: ${(e as Error).message}`);
  }
}

const ok = seen.every((v) => v === local.version);
console.log(ok ? "in sync" : "OUT OF SYNC");
if (!ok) Deno.exit(1);
