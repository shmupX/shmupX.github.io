// Where the server keeps its few records: one-time OAuth states and each
// platform's tokens. A tiny key/value interface so the same server code sits
// on Cloudflare Workers KV, on a JSON file on a laptop, or in memory in tests.
//
// Tokens are sealed with AES-GCM before they reach any store (see vault.ts),
// so a copied KV namespace or state file gives nobody a working token.

export interface Store {
  get(key: string): Promise<string | null>;
  /** `ttlSeconds` drops the record after that long, where the store can. */
  put(key: string, value: string, ttlSeconds?: number): Promise<void>;
  delete(key: string): Promise<void>;
}

/** For tests, and for a throwaway local run. */
export class MemoryStore implements Store {
  #m = new Map<string, { v: string; exp: number }>();
  constructor(private now: () => number = Date.now) {}
  get(key: string) {
    const e = this.#m.get(key);
    if (!e) return Promise.resolve(null);
    if (e.exp && e.exp <= this.now()) {
      this.#m.delete(key);
      return Promise.resolve(null);
    }
    return Promise.resolve(e.v);
  }
  put(key: string, value: string, ttlSeconds?: number) {
    this.#m.set(key, {
      v: value,
      exp: ttlSeconds ? this.now() + ttlSeconds * 1000 : 0,
    });
    return Promise.resolve();
  }
  delete(key: string) {
    this.#m.delete(key);
    return Promise.resolve();
  }
}

/** The slice of a Workers KV namespace binding that this uses. */
export interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    opts?: { expirationTtl?: number },
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

export class WorkersKvStore implements Store {
  constructor(private kv: KVNamespaceLike) {}
  get(key: string) {
    return this.kv.get(key);
  }
  put(key: string, value: string, ttlSeconds?: number) {
    // Workers KV refuses an expirationTtl under 60 seconds.
    return this.kv.put(
      key,
      value,
      ttlSeconds ? { expirationTtl: Math.max(60, ttlSeconds) } : undefined,
    );
  }
  delete(key: string) {
    return this.kv.delete(key);
  }
}
