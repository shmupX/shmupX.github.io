// The only view file that imports Electrobun. Hutch bundles it to
// views://bridge/index.js; the Svelte app loads it first and then talks to the
// Bun process through window.dd. In a plain browser this file is absent and
// window.dd stays undefined, so the app falls back to browser-only mode.
import { Electroview } from "electrobun/view";
import type { DdRPC } from "../shared/rpc";

const rpc = Electroview.defineRPC<DdRPC>({
  maxRequestTime: 10_000,
  handlers: { requests: {}, messages: {} },
});
new Electroview({ rpc });

(window as unknown as { dd: unknown }).dd = { request: rpc.request, send: rpc.send };
