import { define } from "../../utils.ts";

// POST /pic/receive — the picture share target's action (static/pic/
// manifest.webmanifest). /pic/sw.js answers it on the phone, so a share only
// reaches the server when that worker isn't running yet. The body is not
// read or kept: the page is sent back with a note to open it once and share
// again.
export const handler = define.handlers({
  POST() {
    return new Response(null, {
      status: 303,
      headers: {
        location: "/pic/?error=" +
          encodeURIComponent("open this page once, then share again"),
      },
    });
  },
});
