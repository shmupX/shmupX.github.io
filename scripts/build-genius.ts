// Builds Genius Avenue (svelte-src/genius, Svelte 5). One source, two copies,
// one version:
//
//   deno task genius:build
//     -> static/genius/app.js + static/genius/version.json, served at
//        codemonkey.games/genius (ga. and genius-avenue. too). Committed,
//        like the other pages' app.js: Deploy serves only what git carries.
//
//   deno task genius:easierbycode <easierbycode.github.io checkout>
//     -> <checkout>/genius/{index.html, app.js, version.json, house-style.css,
//        fonts/}, served at easierbycode.com/genius. Its links, Digi Daniel's
//        sprite sheet and the game cabinets point at codemonkey.games.
//
// The version is a hash of every source file that goes into the page, so two
// copies built from the same source carry the same version whichever repo
// they sit in, and a copy built from older source carries another.
// `deno task genius:check` reads both live version.json files and compares.
import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import sveltePluginImport from "esbuild-svelte";
const sveltePlugin = sveltePluginImport as unknown as (
  opts?: { compilerOptions?: Record<string, unknown> },
) => esbuild.Plugin;

const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));

const flagAt = Deno.args.indexOf("--easierbycode");
const offsite = flagAt >= 0 ? Deno.args[flagAt + 1] : undefined;
if (flagAt >= 0 && !offsite) {
  console.error("usage: deno task genius:easierbycode <easierbycode.github.io checkout>");
  Deno.exit(2);
}
const SITE = offsite ? "https://codemonkey.games" : "";
const outdir = offsite ? `${offsite.replace(/\/+$/, "")}/genius` : root("static/genius");

// ---- version: a hash of the page's sources ----------------------------------
const SOURCES = [
  "svelte-src/genius",
  "svelte-src/digi-story/story.js",
  "svelte-src/digi-story/sfx.js",
  "static/digi-story/art/digidaniel.json",
  "static/digi-story/art/digidaniel_anims.json",
  "static/genius/index.html",
  "static/house-style.css",
  "static/fonts/launcher.css",
  "scripts/build-genius.ts",
];

async function listFiles(rel: string): Promise<string[]> {
  if ((await Deno.stat(root(rel))).isFile) return [rel];
  const out: string[] = [];
  for await (const e of Deno.readDir(root(rel))) out.push(...await listFiles(`${rel}/${e.name}`));
  return out;
}

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (data: Uint8Array) => hex(await crypto.subtle.digest("SHA-256", data));

const files = (await Promise.all(SOURCES.map(listFiles))).flat().sort();
const lines = await Promise.all(files.map(async (f) => `${f} ${await sha(await Deno.readFile(root(f)))}`));
const sourceHash = await sha(new TextEncoder().encode(lines.join("\n")));
const version = sourceHash.slice(0, 12);

let shmupxCommit = "";
try {
  const out = await new Deno.Command("git", {
    args: ["rev-parse", "--short", "HEAD"],
    cwd: root(""),
    stdout: "piped",
    stderr: "null",
  }).output();
  shmupxCommit = new TextDecoder().decode(out.stdout).trim();
} catch { /* not a git checkout */ }

// ---- the bundle -------------------------------------------------------------
const result = await esbuild.build({
  entryPoints: [root("svelte-src/genius/entry.js")],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile: `${outdir}/app.js`,
  define: {
    __GENIUS_SITE__: JSON.stringify(SITE),
    __GENIUS_VERSION__: JSON.stringify(version),
  },
  plugins: [sveltePlugin({ compilerOptions: { css: "injected" } })],
  logLevel: "info",
});
if (result.warnings.length) console.warn(`${result.warnings.length} warning(s) during build.`);
await esbuild.stop();

// version.json: the same "version" and "sourceHash" in both copies means the
// same page. shmupxCommit only says which commit the build ran on (the commit
// that carries a change is the next one), so it is not compared.
await Deno.writeTextFile(
  `${outdir}/version.json`,
  JSON.stringify(
    {
      name: "genius-avenue",
      version,
      sourceHash,
      shmupxCommit,
      source: "https://github.com/shmupX/shmupX.github.io/tree/main/svelte-src/genius",
      copies: ["https://codemonkey.games/genius/", "https://easierbycode.com/genius/"],
    },
    null,
    2,
  ) + "\n",
);

// ---- the off-site copy: its own page, styles and fonts, relative paths ------
if (offsite) {
  const html = (await Deno.readTextFile(root("static/genius/index.html")))
    .replace('href="/fonts/launcher.css"', 'href="fonts/launcher.css"')
    .replace('href="/house-style.css"', 'href="house-style.css"')
    .replace('src="/genius/app.js"', 'src="app.js"')
    .replace(
      "<!-- Svelte 5 UI:",
      `<!-- Copy of codemonkey.games/genius, version ${version}. Built from shmupX\n` +
        "         by `deno task genius:easierbycode`: don't edit it here, the next\n" +
        "         build overwrites it.\n         Svelte 5 UI:",
    );
  if (!html.includes('src="app.js"')) throw new Error("index.html paths changed; update build-genius.ts");
  await Deno.writeTextFile(`${outdir}/index.html`, html);
  await Deno.copyFile(root("static/house-style.css"), `${outdir}/house-style.css`);
  await Deno.mkdir(`${outdir}/fonts`, { recursive: true });
  for (const f of [
    "launcher.css",
    "orbitron-latin.woff2",
    "share-tech-mono-latin.woff2",
    "OFL-Orbitron.txt",
    "OFL-ShareTechMono.txt",
  ]) await Deno.copyFile(root(`static/fonts/${f}`), `${outdir}/fonts/${f}`);
}

console.log(`genius ${version} -> ${outdir}`);
