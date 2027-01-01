import { define } from "../../utils.ts";

// POST /send/receive — the share target's action (static/send/
// manifest.webmanifest). /send/sw.js answers it on the phone, so a share
// only reaches the server when that worker isn't running yet. The body is
// not read or kept: the page is sent back with a note to open it once and
// share again.
export const handler = define.handlers({
  POST() {
    return new Response(null, {
      status: 303,
      headers: {
        location: "/send/?error=" +
          encodeURIComponent("open this page once, then share again"),
      },
    });
  },
});
