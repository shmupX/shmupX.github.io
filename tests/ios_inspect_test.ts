// scripts/ios-inspect/inject.ts — the part of the inspectable-.ipa pipeline
// that edits the game's page. The re-signing half (inspectable-ipa.sh) needs
// a Mac and Apple's tools and is run by .github/workflows/ios-inspect.yml;
// everything here is the pure HTML and CSP work, held to exact output.
//
//   deno test -A tests/ios_inspect_test.ts

import {
  assert,
  assertEquals,
  assertFalse,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import {
  injectChii,
  parseChiiUrl,
  pickIndexHtml,
  widenCsp,
} from "../scripts/ios-inspect/inject.ts";

const chii = parseChiiUrl("https://chii.example.com/");

Deno.test("parseChiiUrl: a bare https server gets /target.js and a wss origin", () => {
  assertEquals(chii, {
    scriptSrc: "https://chii.example.com/target.js",
    origin: "https://chii.example.com",
    socketOrigin: "wss://chii.example.com",
    insecure: false,
  });
});

Deno.test("parseChiiUrl: a base path and an explicit target.js are kept; http is flagged", () => {
  const t = parseChiiUrl("http://192.168.1.5:8080/chii/target.js");
  assertEquals(t.scriptSrc, "http://192.168.1.5:8080/chii/target.js");
  assertEquals(t.socketOrigin, "ws://192.168.1.5:8080");
  assert(t.insecure);
});

Deno.test("parseChiiUrl: protocol-relative and bare host:port are refused", () => {
  // A Cordova page lives on app:// or file://, where //host resolves to nothing.
  assertThrows(() => parseChiiUrl("//host:8080"), Error, "not a full address");
  assertThrows(() => parseChiiUrl("ftp://host"), Error, "http:// or https://");
});

Deno.test("pickIndexHtml: Cordova's www, then Capacitor's public, then the shallowest outside Frameworks", () => {
  assertEquals(
    pickIndexHtml([
      "Frameworks/X.framework/index.html",
      "www/plugins/a/index.html",
      "www/index.html",
    ]),
    "www/index.html",
  );
  assertEquals(
    pickIndexHtml(["Frameworks/X.framework/index.html", "public/index.html"]),
    "public/index.html",
  );
  assertEquals(
    pickIndexHtml([
      "Frameworks/X.framework/index.html",
      "dist/game/index.html",
      "a/index.html",
    ]),
    "a/index.html",
  );
  assertEquals(pickIndexHtml(["Info.plist", "main.jsbundle"]), null);
});

Deno.test("widenCsp: script-src and connect-src are made from default-src plus the server", () => {
  assertEquals(
    widenCsp(
      "default-src 'self' data: gap: 'unsafe-eval'; style-src 'self' 'unsafe-inline'",
      chii,
    ),
    "default-src 'self' data: gap: 'unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
      "script-src 'self' data: gap: 'unsafe-eval' https://chii.example.com; " +
      "connect-src 'self' data: gap: 'unsafe-eval' https://chii.example.com wss://chii.example.com",
  );
});

Deno.test("widenCsp: existing directives are extended, 'none' is replaced, nothing else changes", () => {
  assertEquals(
    widenCsp("script-src 'none'; connect-src 'self'; img-src *", chii),
    "script-src https://chii.example.com; connect-src 'self' https://chii.example.com wss://chii.example.com; img-src *",
  );
  // No default-src and no script-src: scripts are already unrestricted.
  assertEquals(widenCsp("img-src *", chii), "img-src *");
});

const CORDOVA_PAGE = `<!DOCTYPE html>
<html>
  <head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'self' gap: 'unsafe-inline'">
    <meta charset="utf-8">
    <title>2028</title>
    <script src="cordova.js"></script>
  </head><body></body></html>`;

Deno.test("injectChii: the listener goes after the leading metas, before the game's scripts", () => {
  const r = injectChii(CORDOVA_PAGE, chii);
  assert(r.changed);
  assertEquals(r.cspWidened, 1);
  const at = r.html.indexOf(
    '<script src="https://chii.example.com/target.js"></script>',
  );
  assert(at > r.html.indexOf("<meta charset"));
  assert(at < r.html.indexOf("cordova.js"));
  assertStringIncludes(
    r.html,
    "connect-src 'self' gap: 'unsafe-inline' https://chii.example.com wss://chii.example.com",
  );
});

Deno.test("injectChii: running it twice changes nothing", () => {
  const once = injectChii(CORDOVA_PAGE, chii).html;
  const twice = injectChii(once, chii);
  assertFalse(twice.changed);
  assertEquals(twice.html, once);
});

Deno.test("injectChii: no <head> means before the first script; embedded adds the attribute", () => {
  assertEquals(
    injectChii("<script src=a.js></script>", chii, { embedded: true }).html,
    '<script src="https://chii.example.com/target.js" embedded="true"></script>\n<script src=a.js></script>',
  );
});

Deno.test("injectChii: a single-quoted CSP attribute is rewritten safely", () => {
  const r = injectChii(
    `<head><meta http-equiv='Content-Security-Policy' content='default-src "self"'></head>`,
    chii,
  );
  assertStringIncludes(
    r.html,
    'content="default-src &quot;self&quot;; script-src &quot;self&quot; https://chii.example.com;',
  );
});
