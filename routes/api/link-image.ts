import { define } from "../../utils.ts";
import { crossSiteGuard } from "../../lib/local-guards.ts";
import {
  createImageLink,
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  normalizeName,
  randomName,
  RESERVED_NAMES,
  siteUses,
} from "../../lib/short-links.ts";

// Picture links (lib/short-links.ts), for the /pic/ page: the picture is the
// request body, its type the Content-Type.
//
// POST /api/link-image?name=x  (body: a PNG, JPEG, WebP, GIF or AVIF)
//   -> 201 { name, short, views: 0 }   short opens the picture itself
//      409 when the name is taken, 400 / 413 / 415 for a bad picture
//
// A name left out is made up, as /api/links does. Pictures are never listed
// anywhere; whoever has the short link can open the picture.

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

export const handler = define.handlers({
  async POST(ctx) {
    const blocked = crossSiteGuard(ctx.req);
    if (blocked) return blocked;
    const type = (ctx.req.headers.get("content-type") ?? "").split(";")[0]
      .trim().toLowerCase();
    if (!IMAGE_TYPES.has(type)) {
      return json({
        ok: false,
        error: "send a PNG, JPEG, WebP, GIF or AVIF picture",
      }, 415);
    }
    const declared = Number(ctx.req.headers.get("content-length") ?? "0");
    if (declared > MAX_IMAGE_BYTES) {
      return json({ ok: false, error: "that picture is over 4 MB" }, 413);
    }
    const bytes = new Uint8Array(await ctx.req.arrayBuffer());
    if (!bytes.byteLength) {
      return json({ ok: false, error: "no picture came through" }, 400);
    }
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      return json({ ok: false, error: "that picture is over 4 MB" }, 413);
    }

    const asked = (new URL(ctx.req.url).searchParams.get("name") ?? "").trim();
    let name: string | null;
    if (asked) {
      name = normalizeName(asked);
      if (!name) {
        return json({
          ok: false,
          error:
            "names are lowercase letters, numbers and dashes, up to 40 long",
        }, 400);
      }
    } else {
      name = randomName();
    }
    const origin = new URL(ctx.req.url).origin;
    const taken = (n: string) =>
      json({
        ok: false,
        error: `${new URL(origin).host}/${n} is already taken`,
      }, 409);

    try {
      for (let attempt = 0;; attempt++) {
        if (RESERVED_NAMES.has(name) || await siteUses(ctx.req, name)) {
          if (asked) return taken(name);
        } else if ((await createImageLink(name, bytes, type)) === "created") {
          return json({
            ok: true,
            name,
            short: `${origin}/${name}`,
            views: 0,
          }, 201);
        } else if (asked) {
          return taken(name);
        }
        if (attempt >= 4) {
          return json({ ok: false, error: "couldn't find a free name" }, 503);
        }
        name = randomName();
      }
    } catch (err) {
      console.warn(`[links] picture ${name}: ${(err as Error).message}`);
      return json(
        { ok: false, error: "couldn't save the picture, try again" },
        502,
      );
    }
  },
});
