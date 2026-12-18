import { define } from "../../utils.ts";

// POST /share/receive — the share target's action (static/share/
// manifest.webmanifest). /share/sw.js answers it on the phone and keeps the
// files there, so a share only reaches the server when that worker isn't
// running yet (the page never opened since install, or its storage was
// cleared). The body is not read or kept: the page is sent back with a note
// to open it once and share again.
export const handler = define.handlers({
  POST() {
    return new Response(null, {
      status: 303,
      headers: {
        location: "/share/?error=" +
          encodeURIComponent("open this page once, then share again"),
      },
    });
  },
});
