// Installed games: download an eShop zip once, unpack it into DD's own data
// folder, and serve it from a server on this computer only, so the game plays
// with no connection. One folder per game id; an install.json beside the
// files records what was installed and when.
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { unzipSync } from "fflate";
import { type Installable, installable, trustedZipHost } from "../shared/installable";

export interface InstallRecord {
  id: string;
  entry: string;
  zip: string;
  bytes: number;
  files: number;
  installedAt: string;
}

/** A path inside a zip that stays inside `root`, or null for anything that
 *  would climb out of it (zip slip) or name a folder. */
export function safeJoin(root: string, name: string): string | null {
  if (!name || name.endsWith("/") || name.includes("\0")) return null;
  const clean = normalize(name.replaceAll("\\", "/")).replace(/^([/\\])+/, "");
  if (clean.split(/[/\\]/).includes("..")) return null;
  // resolve() gives both sides the platform's own separators and drive, so the
  // prefix test holds on Windows as well as macOS and Linux.
  const base = resolve(root);
  const full = resolve(base, clean);
  return full.startsWith(base.endsWith(sep) ? base : base + sep) ? full : null;
}

export class Games {
  constructor(readonly root: string, readonly catalog: Installable[] = installable) {}

  private dir(id: string) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`bad game id: ${id}`);
    return join(this.root, id);
  }

  async list(): Promise<InstallRecord[]> {
    await mkdir(this.root, { recursive: true });
    const out: InstallRecord[] = [];
    for (const id of await readdir(this.root)) {
      const f = Bun.file(join(this.root, id, "install.json"));
      if (await f.exists()) out.push(await f.json());
    }
    return out;
  }

  /** Unpack zip bytes for `game` and record it. */
  async unpack(game: Installable, bytes: Uint8Array): Promise<InstallRecord> {
    const dir = this.dir(game.id);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const files = unzipSync(bytes);
    let count = 0;
    for (const [name, data] of Object.entries(files)) {
      const path = safeJoin(dir, name);
      if (!path) continue;
      await mkdir(dirname(path), { recursive: true });
      await Bun.write(path, data);
      count++;
    }
    const entry = join(dir, game.entry);
    if (!(await Bun.file(entry).exists())) {
      await rm(dir, { recursive: true, force: true });
      throw new Error(`${game.name}: the zip has no ${game.entry}`);
    }
    const record: InstallRecord = {
      id: game.id,
      entry: game.entry,
      zip: game.zip,
      bytes: bytes.length,
      files: count,
      installedAt: new Date().toISOString(),
    };
    await Bun.write(join(dir, "install.json"), JSON.stringify(record, null, 2));
    return record;
  }

  async install(id: string, fetcher: typeof fetch = fetch): Promise<InstallRecord> {
    const game = this.catalog.find((g) => g.id === id);
    if (!game) throw new Error(`${id} isn't an installable eShop game`);
    if (!trustedZipHost(game.zip)) throw new Error(`${game.name}: untrusted download host`);
    const res = await fetcher(game.zip);
    if (!res.ok) throw new Error(`${game.name}: download failed (${res.status})`);
    return this.unpack(game, new Uint8Array(await res.arrayBuffer()));
  }

  async remove(id: string) {
    await rm(this.dir(id), { recursive: true, force: true });
  }

  /** Serve installed games at http://127.0.0.1:<port>/<id>/<path>. */
  serve(port = 0) {
    const root = this.root;
    return Bun.serve({
      hostname: "127.0.0.1",
      port,
      async fetch(req) {
        const url = new URL(req.url);
        let path = decodeURIComponent(url.pathname);
        if (path.endsWith("/")) path += "index.html";
        const full = safeJoin(root, path);
        if (!full || full.endsWith(`${sep}install.json`)) return new Response("not found", { status: 404 });
        const s = await stat(full).catch(() => null);
        if (!s?.isFile()) return new Response("not found", { status: 404 });
        return new Response(Bun.file(full), { headers: { "cache-control": "no-cache" } });
      },
    });
  }
}
