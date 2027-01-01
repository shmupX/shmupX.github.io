import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { Games, safeJoin } from "../src/bun/games";
import { SettingsFile } from "../src/bun/settings";
import { installable, trustedZipHost } from "../src/shared/installable";

const root = await mkdtemp(join(tmpdir(), "dd-games-"));
afterAll(() => rm(root, { recursive: true, force: true }));

const game = { id: "demo", name: "Demo", sub: "", zip: "https://codemonkey.games/games/demo.zip", entry: "index.html", size: "1 KB" };
const zip = zipSync({
  "index.html": strToU8("<h1>demo</h1>"),
  "js/game.js": strToU8("console.log(1)"),
  "../evil.txt": strToU8("nope"),
  "/abs.txt": strToU8("abs"),
});

describe("installed games", () => {
  test("the catalog holds the eShop web zips and no arcade entries", () => {
    const ids = installable.map((g) => g.id);
    expect(ids).toContain("2019");
    expect(ids).not.toContain("metamoqester");
    for (const g of installable) expect(trustedZipHost(g.zip)).toBe(true);
  });

  test("only trusted https hosts", () => {
    expect(trustedZipHost("https://codemonkey.games/games/x.zip")).toBe(true);
    expect(trustedZipHost("https://foo.codemonkey.games/x.zip")).toBe(true);
    expect(trustedZipHost("http://codemonkey.games/x.zip")).toBe(false);
    expect(trustedZipHost("https://codemonkey.games.evil.com/x.zip")).toBe(false);
  });

  test("zip paths can't climb out", () => {
    const g = resolve("/data/g");
    expect(safeJoin("/data/g", "a/b.js")).toBe(join(g, "a", "b.js"));
    expect(safeJoin("/data/g", "a\\b.js")).toBe(join(g, "a", "b.js"));
    expect(safeJoin("/data/g", "../x")).toBeNull();
    expect(safeJoin("/data/g", "a/../../x")).toBeNull();
    expect(safeJoin("/data/g", "dir/")).toBeNull();
    expect(safeJoin("/data/g", "/etc/passwd")).toBe(join(g, "etc", "passwd"));
  });

  test("install unpacks, records, serves and removes", async () => {
    const games = new Games(root, [game]);
    const fetcher = (async () => new Response(zip)) as unknown as typeof fetch;
    const rec = await games.install("demo", fetcher);
    expect(rec.files).toBe(3); // index.html, js/game.js, abs.txt (kept inside)
    expect(await Bun.file(join(root, "..", "evil.txt")).exists()).toBe(false);
    expect((await games.list()).map((r) => r.id)).toEqual(["demo"]);

    const server = games.serve();
    const base = `http://127.0.0.1:${server.port}`;
    expect(await (await fetch(`${base}/demo/`)).text()).toBe("<h1>demo</h1>");
    expect(await (await fetch(`${base}/demo/js/game.js`)).text()).toBe("console.log(1)");
    expect((await fetch(`${base}/demo/install.json`)).status).toBe(404);
    expect((await fetch(`${base}/demo/%2e%2e/%2e%2e/etc/passwd`)).status).toBe(404);
    server.stop(true);

    await games.remove("demo");
    expect(await games.list()).toEqual([]);
  });

  test("a zip without its entry page is refused", async () => {
    const games = new Games(root, [{ ...game, entry: "play/index.html" }]);
    await expect(games.unpack({ ...game, entry: "play/index.html" }, zip)).rejects.toThrow("has no play/index.html");
    expect(await games.list()).toEqual([]);
  });
});

test("settings keep favorites", async () => {
  const s = new SettingsFile(join(root, "settings", "dd.json"));
  expect((await s.read()).favorites).toEqual([]);
  await s.write({ favorites: ["2028", "foo"] });
  expect((await s.read()).favorites).toEqual(["2028", "foo"]);
});
