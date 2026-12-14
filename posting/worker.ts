// Cloudflare Workers entry for the posting server. Deploy from this folder
// with `npx wrangler deploy` (see POSTING.md). Secrets come in as bindings set
// with `npx wrangler secret put`; tokens live in the POSTING_KV namespace.

import { configFromEnv, createApp } from "./lib/app.ts";
import { type KVNamespaceLike, WorkersKvStore } from "./lib/store.ts";

interface Env {
  POSTING_KV: KVNamespaceLike;
  [key: string]: unknown;
}

let handler: ((req: Request) => Promise<Response>) | undefined;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (!handler) {
      const strings: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(env)) {
        if (typeof v === "string") strings[k] = v;
      }
      const cfg = await configFromEnv(
        strings,
        new WorkersKvStore(env.POSTING_KV),
        (input, init) => fetch(input, init),
        "c",
      );
      handler = createApp(cfg);
    }
    return handler(req);
  },
};
