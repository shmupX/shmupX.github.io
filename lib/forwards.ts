// Short links: codemonkey.games/<name> forwarded to an address somewhere else.
//
// main.ts answers these ahead of everything else, GET and HEAD only. A 302
// rather than a 301, so a browser never caches the hop and a target can be
// changed here later. Nothing under static/ or routes/ may share a name with
// one: tests/forwards_test.ts fails if a forward would shadow a real page.
// No Vite parity is needed: nothing in static/ answers these paths, so in dev
// the request reaches the Fresh app and this same middleware.
export const FORWARDS: Readonly<Record<string, string>> = {
  "/dp": "https://easierbycode.com/dp.png",
  "/switch2": "https://easierbycode.com/switch2",
};

/**
 * Where `pathname` forwards to, or null if it is not a short link. A trailing
 * slash is forgiven (/dp/ goes where /dp does).
 */
export function forwardFor(pathname: string): string | null {
  const key = pathname.length > 1 && pathname.endsWith("/")
    ? pathname.slice(0, -1)
    : pathname;
  return Object.hasOwn(FORWARDS, key) ? FORWARDS[key] : null;
}
