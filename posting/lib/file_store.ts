// A JSON-file Store for running the posting server on your own computer.
// Values that matter (tokens) are already sealed by the vault before they
// get here; the file is also written owner-only where the OS allows it.

import { dirname } from "@std/path";
import type { Store } from "./store.ts";

type Rec = Record<string, { v: string; exp: number }>;

export class FileStore implements Store {
  constructor(private path: string, private now: () => number = Date.now) {}

  async #read(): Promise<Rec> {
    try {
      return JSON.parse(await Deno.readTextFile(this.path));
    } catch (e) {
      if (e instanceof Deno.errors.NotFound) return {};
      throw e;
    }
  }

  async #write(r: Rec) {
    await Deno.mkdir(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    await Deno.writeTextFile(tmp, JSON.stringify(r, null, 2), { mode: 0o600 });
    await Deno.rename(tmp, this.path);
  }

  async get(key: string) {
    const r = await this.#read();
    const e = r[key];
    if (!e) return null;
    if (e.exp && e.exp <= this.now()) return null;
    return e.v;
  }

  async put(key: string, value: string, ttlSeconds?: number) {
    const r = await this.#read();
    const t = this.now();
    for (const [k, e] of Object.entries(r)) {
      if (e.exp && e.exp <= t) delete r[k];
    }
    r[key] = { v: value, exp: ttlSeconds ? t + ttlSeconds * 1000 : 0 };
    await this.#write(r);
  }

  async delete(key: string) {
    const r = await this.#read();
    if (key in r) {
      delete r[key];
      await this.#write(r);
    }
  }
}
