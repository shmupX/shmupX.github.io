// Run the posting server on your own computer:
//
//   deno task posting:serve
//
// Settings come from posting/.env (git-ignored) or the environment; tokens
// are kept sealed in ~/.digi-posting/store.json. TikTok sends you back to
// easierbycode.com/code.html, which forwards the code to this server on
// localhost because the sign-in link says so in its `state`.

import { join } from "@std/path";
import { configFromEnv, createApp } from "./lib/app.ts";
import { homeDir, loadEnv } from "./lib/env.ts";
import { FileStore } from "./lib/file_store.ts";

const env = loadEnv();
const port = Number(env.POSTING_PORT ?? 8787);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error("POSTING_PORT must be 1024–65535");
}
const storePath = env.POSTING_STATE_FILE ??
  join(homeDir(), ".digi-posting", "store.json");

const app = createApp(
  await configFromEnv(env, new FileStore(storePath), fetch, `l${port}`),
);

Deno.serve(
  {
    port,
    hostname: "127.0.0.1",
    onListen: ({ port }) =>
      console.log(
        `posting server on http://127.0.0.1:${port} (store ${storePath})`,
      ),
  },
  app,
);
