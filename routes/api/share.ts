import { define } from "../../utils.ts";
import { crossSiteGuard } from "../../lib/local-guards.ts";
import {
  defaultShareDeps,
  handleShareRequest,
  sharePassphrase,
} from "../../lib/share-send.ts";

// POST /api/share — the /send/ PWA's create endpoint.
//
// Authorization: Bearer <SHARE_PASSPHRASE>  (or X-Share-Key)
// JSON { url, text?, title? }  or  multipart form (url, text, title, files)
//
// 201 { ok, kind, name, short, url, filename?, publicUrl?, note? }
// 401 wrong passphrase, 413 over 25 MB, 415 not a picture, 503 unset env.
//
// The GitHub token never leaves the server.

export const handler = define.handlers({
  GET() {
    return Response.json({
      ok: true,
      configured: !!sharePassphrase(),
    }, { headers: { "cache-control": "no-store" } });
  },

  async POST(ctx) {
    const blocked = crossSiteGuard(ctx.req);
    if (blocked) return blocked;
    return await handleShareRequest(ctx.req, defaultShareDeps(fetch, ctx.req));
  },
});
