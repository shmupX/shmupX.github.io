import { define } from "../../utils.ts";
import { nearbyPrefillLocation, shareFields } from "../../lib/nearby.ts";

// GET/POST /nearby/receive — the Web Share Target action
// (static/nearby/manifest.webmanifest). /nearby/sw.js answers POST on the
// phone; this route is the fallback when that worker is not running yet,
// and also accepts GET so a share_target with method GET can land here.

function redirect(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { location, "cache-control": "no-store" },
  });
}

export const handler = define.handlers({
  GET(ctx) {
    const url = new URL(ctx.req.url);
    return redirect(nearbyPrefillLocation(shareFields(url.searchParams)));
  },
  async POST(ctx) {
    try {
      const form = await ctx.req.formData();
      return redirect(nearbyPrefillLocation(shareFields(form)));
    } catch {
      return redirect(
        "/nearby/?error=" + encodeURIComponent("the share came through empty"),
      );
    }
  },
});
