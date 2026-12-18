#!/usr/bin/env -S deno run -A
// scripts/ios-inspect/inject.ts — puts a Chii remote-DevTools listener into
// the web app inside an unpacked iOS .app (or any folder holding a web app).
//
//   deno run -A scripts/ios-inspect/inject.ts <App.app> https://chii.example.com
//   deno run -A scripts/ios-inspect/inject.ts <App.app> https://chii.example.com --embedded
//
// It finds the app's start page (www/index.html for Cordova, public/index.html
// for Capacitor, else the shallowest index.html), adds
//   <script src="https://chii.example.com/target.js"></script>
// as the first thing in <head>, so the listener is up before the game's own
// scripts run and catches their console output, and widens a
// Content-Security-Policy <meta>, if the page has one, just enough for that
// script and its websocket. Running it twice changes nothing the second time.
//
// Everything that decides something is pure and exported, and is held to
// tests/ios_inspect_test.ts; the CLI at the bottom is the only part that
// touches the disk. scripts/ios-inspect/inspectable-ipa.sh calls it between
// unzipping the .ipa and re-signing it.

/** The Chii server as given, reduced to what the page needs. */
export interface ChiiTarget {
  /** e.g. https://chii.example.com/target.js */
  scriptSrc: string;
  /** e.g. https://chii.example.com — for script-src */
  origin: string;
  /** e.g. wss://chii.example.com — for connect-src */
  socketOrigin: string;
  /** http:// servers need App Transport Security relaxed for web content. */
  insecure: boolean;
}

/**
 * Reads the server address the way a person types it: with or without
 * /target.js, with or without a base path, never protocol-relative (a
 * Cordova page is served from app:// or file://, where //host means nothing).
 */
export function parseChiiUrl(raw: string): ChiiTarget {
  const text = raw.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(
      `"${text}" is not a full address. Give the Chii server as https://host[:port][/base], not //host or host:port.`,
    );
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(
      `The Chii server has to be http:// or https://, not ${url.protocol}`,
    );
  }
  let path = url.pathname.replace(/\/+$/, "");
  if (!path.endsWith("/target.js")) path += "/target.js";
  const origin = url.origin;
  const socketOrigin = origin.replace(/^http/, "ws");
  return {
    scriptSrc: `${origin}${path}`,
    origin,
    socketOrigin,
    insecure: url.protocol === "http:",
  };
}

/**
 * Picks the web app's start page from the files under the .app, given as
 * paths relative to it with forward slashes. Cordova's www/ first, then
 * Capacitor's public/, then the shallowest index.html anywhere, so a
 * framework's own bundled pages (Frameworks/…/index.html) lose to the app's.
 */
export function pickIndexHtml(paths: string[]): string | null {
  const pages = paths.filter((p) => /(^|\/)index\.html?$/i.test(p));
  if (pages.length === 0) return null;
  for (const preferred of ["www/index.html", "public/index.html"]) {
    const hit = pages.find((p) => p.toLowerCase() === preferred);
    if (hit) return hit;
  }
  const outsideFrameworks = pages.filter((p) =>
    !/^(Frameworks|PlugIns|Watch)\//.test(p)
  );
  const pool = outsideFrameworks.length ? outsideFrameworks : pages;
  return [...pool].sort((a, b) =>
    a.split("/").length - b.split("/").length || a.localeCompare(b)
  )[0];
}

const CSP_META =
  /<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi;

function addSources(value: string, sources: string[]): string {
  const have = value.split(/\s+/).filter(Boolean);
  // 'none' alone means nothing is allowed; adding a source to it is invalid.
  const kept = have.filter((s) => s !== "'none'");
  for (const s of sources) if (!kept.includes(s)) kept.push(s);
  return kept.join(" ");
}

/**
 * Widens one CSP policy string so the target script can load and talk to its
 * server. script-src and connect-src get the origins; when either is absent
 * it is created from default-src (which is what the browser would have used)
 * plus the origins, so nothing else the page allowed is taken away.
 */
export function widenCsp(policy: string, target: ChiiTarget): string {
  const directives = policy.split(";").map((d) => d.trim()).filter(Boolean);
  const byName = new Map<string, string>();
  const order: string[] = [];
  for (const d of directives) {
    const [name, ...rest] = d.split(/\s+/);
    const key = name.toLowerCase();
    if (!byName.has(key)) order.push(key);
    byName.set(key, rest.join(" "));
  }
  const fallback = byName.get("default-src");
  const wants: Record<string, string[]> = {
    "script-src": [target.origin],
    "connect-src": [target.origin, target.socketOrigin],
  };
  for (const [name, sources] of Object.entries(wants)) {
    if (byName.has(name)) {
      byName.set(name, addSources(byName.get(name)!, sources));
    } else if (fallback !== undefined) {
      byName.set(name, addSources(fallback, sources));
      order.push(name);
    }
    // No directive and no default-src: that kind of load is already allowed.
  }
  // script-src-elem, when present, wins over script-src for <script src>.
  if (byName.has("script-src-elem")) {
    byName.set(
      "script-src-elem",
      addSources(byName.get("script-src-elem")!, [target.origin]),
    );
  }
  return order.map((k) => `${k} ${byName.get(k)}`.trim()).join("; ");
}

export interface InjectResult {
  html: string;
  /** false when the page already had this exact listener. */
  changed: boolean;
  /** How many CSP <meta> tags were widened. */
  cspWidened: number;
}

/** Adds the listener to a page's HTML. Pure; the CLI does the file. */
export function injectChii(
  html: string,
  target: ChiiTarget,
  opts: { embedded?: boolean } = {},
): InjectResult {
  if (html.includes(target.scriptSrc)) {
    return { html, changed: false, cspWidened: 0 };
  }

  let cspWidened = 0;
  let out = html.replace(CSP_META, (tag) => {
    const m = tag.match(/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i);
    if (!m) return tag;
    cspWidened++;
    // The page's own quote character wraps the value; CSP keywords use single
    // quotes, so a single-quoted attribute is rewritten double-quoted.
    const widened = widenCsp(m[2], target).replace(/"/g, "&quot;");
    return tag.replace(m[0], `content="${widened}"`);
  });

  const tag = `<script src="${target.scriptSrc}"${
    opts.embedded ? ' embedded="true"' : ""
  }></script>`;
  const head = out.match(/<head\b[^>]*>/i);
  if (head && head.index !== undefined) {
    // After a <meta charset>/CSP if they lead the head, so those keep working:
    // the CSP must be parsed before the script it now allows.
    let at = head.index + head[0].length;
    const lead = /^(\s*(<meta\b[^>]*>|<!--[\s\S]*?-->))+/i.exec(out.slice(at));
    if (lead) at += lead[0].length;
    out = `${out.slice(0, at)}\n    ${tag}${out.slice(at)}`;
  } else {
    const firstScript = out.search(/<script\b/i);
    out = firstScript >= 0
      ? `${out.slice(0, firstScript)}${tag}\n${out.slice(firstScript)}`
      : `${tag}\n${out}`;
  }
  return { html: out, changed: true, cspWidened };
}

// ── CLI ──────────────────────────────────────────────────────────────────

async function listFiles(root: string, rel = ""): Promise<string[]> {
  const out: string[] = [];
  for await (const e of Deno.readDir(rel ? `${root}/${rel}` : root)) {
    const path = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory) {
      // Signature folders and compiled storyboards never hold the page.
      if (e.name === "_CodeSignature" || e.name.endsWith(".storyboardc")) {
        continue;
      }
      out.push(...await listFiles(root, path));
    } else if (e.isFile) out.push(path);
  }
  return out;
}

if (import.meta.main) {
  const args = Deno.args.filter((a) => !a.startsWith("--"));
  const embedded = Deno.args.includes("--embedded");
  const [appDir, chii] = args;
  if (!appDir || !chii) {
    console.error(
      "usage: inject.ts <App.app or web folder> <https://chii-server> [--embedded]",
    );
    Deno.exit(2);
  }
  const target = parseChiiUrl(chii);
  const page = pickIndexHtml(await listFiles(appDir));
  if (!page) {
    console.error(
      `No index.html anywhere under ${appDir}. This does not look like a Cordova/Capacitor (web) app.`,
    );
    Deno.exit(1);
  }
  const file = `${appDir}/${page}`;
  const result = injectChii(await Deno.readTextFile(file), target, {
    embedded,
  });
  if (result.changed) await Deno.writeTextFile(file, result.html);
  console.log(JSON.stringify({
    page,
    script: target.scriptSrc,
    changed: result.changed,
    cspWidened: result.cspWidened,
    insecure: target.insecure,
  }));
}
