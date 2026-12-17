import { define } from "../../utils.ts";
import { crossSiteGuard } from "../../lib/local-guards.ts";
import {
  createLink,
  getLink,
  normalizeDestination,
  normalizeName,
  randomName,
  RESERVED_NAMES,
} from "../../lib/short-links.ts";

// The short links' API (lib/short-links.ts), for the /links/ page.
//
// GET  /api/links?name=peach   -> { name, url, short, views, created } | 404
// POST /api/links { url, name? } -> 201 { name, url, short, views: 0 }
//                                   409 when the name is a link already or
//                                   a page of the site, 400 when either
//                                   field can't be one.
//
// A name left out is made up (five letters and digits). Links can't be
// changed or deleted from here: a name is kept for good once it is made.
// Anyone who can open /links/ can make one; the Fetch Metadata gate keeps
// another site's page from making them in a visitor's name.

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

function shortUrl(req: Request, name: string): string {
  return `${new URL(req.url).origin}/${name}`;
}

/**
 * Does the site already answer /<name> with something other than a 404? A
 * short link only answers where the site has nothing (main.ts), so a name
 * the site uses would never open the link.
 */
async function siteUses(req: Request, name: string): Promise<boolean> {
  const res = await fetch(new URL(`/${name}`, req.url), {
    method: "HEAD",
    redirect: "manual",
    headers: { "user-agent": "codemonkey-links-check (bot)" },
    signal: AbortSignal.timeout(8000),
  });
  await res.body?.cancel();
  return res.status !== 404;
}

export const handler = define.handlers({
  async GET(ctx) {
    const name = normalizeName(
      new URL(ctx.req.url).searchParams.get("name") ?? "",
    );
    if (!name) return json({ ok: false, error: "no such link" }, 404);
    try {
      const link = await getLink(name);
      if (!link) return json({ ok: false, error: "no such link" }, 404);
      return json({ ok: true, ...link, short: shortUrl(ctx.req, name) });
    } catch (err) {
      console.warn(`[links] read ${name}: ${(err as Error).message}`);
      return json({ ok: false, error: "couldn't reach the database" }, 502);
    }
  },

  async POST(ctx) {
    const blocked = crossSiteGuard(ctx.req);
    if (blocked) return blocked;
    let body: { url?: unknown; name?: unknown };
    try {
      body = await ctx.req.json();
    } catch {
      return json({ ok: false, error: "send JSON: { url, name? }" }, 400);
    }
    const url = normalizeDestination(String(body.url ?? ""));
    if (!url) {
      return json(
        { ok: false, error: "that doesn't look like a web link" },
        400,
      );
    }
    const asked = String(body.name ?? "").trim();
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

    try {
      for (let attempt = 0;; attempt++) {
        if (RESERVED_NAMES.has(name) || await siteUses(ctx.req, name)) {
          if (asked) {
            return json({
              ok: false,
              error: `codemonkey.games/${name} is already taken`,
            }, 409);
          }
        } else if ((await createLink(name, url)) === "created") {
          return json({
            ok: true,
            name,
            url,
            short: shortUrl(ctx.req, name),
            views: 0,
          }, 201);
        } else if (asked) {
          return json({
            ok: false,
            error: `codemonkey.games/${name} is already taken`,
          }, 409);
        }
        if (attempt >= 4) {
          return json({ ok: false, error: "couldn't find a free name" }, 503);
        }
        name = randomName();
      }
    } catch (err) {
      console.warn(`[links] create ${name}: ${(err as Error).message}`);
      return json(
        { ok: false, error: "couldn't save the link, try again" },
        502,
      );
    }
  },
});
