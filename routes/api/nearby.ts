import { define } from "../../utils.ts";
import { nearbyResponse, openNearbyStore } from "../../lib/nearby.ts";

// GET/POST /api/nearby — the My devices channel for /nearby/.
// Join a room by its pairing code, send a link or a note, list the inbox.
// Items expire after 24 hours. See lib/nearby.ts.

export const handler = define.handlers({
  async GET(ctx) {
    return nearbyResponse(ctx.req, await openNearbyStore());
  },
  async POST(ctx) {
    return nearbyResponse(ctx.req, await openNearbyStore());
  },
});
