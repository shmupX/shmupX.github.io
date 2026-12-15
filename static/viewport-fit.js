// viewport-fit.js — the "HTML override" for a browser zoomed in a long way.
//
// Chrome's own zoom (a Pixel 9 at about 300%) leaves a page only ~137x308
// CSS pixels to lay out in, so every button is drawn huge. A page can't turn
// the browser's zoom off, but it can ask for a wider layout viewport: when
// the screen is narrower than a normal phone, this sets the viewport meta to
// width=390 (portrait) or to a width that gives 360 of height (landscape),
// and the browser scales that layout down to fit. Pinch zoom still works.
// Where the browser won't widen the layout (Chrome's own page zoom), it
// shrinks the page with CSS zoom on <html> to the same size instead.
//
// Load it as a plain (non-module) script in <head>, after the viewport meta,
// so it runs before the first layout:
//   <script src="/viewport-fit.js"></script>
// ?vpfit=0 turns it off; ?vpfit=zoom forces the CSS zoom route.
(() => {
  const MODE = new URLSearchParams(location.search).get("vpfit");
  if (MODE === "0") return;
  const FORCE_ZOOM = MODE === "zoom";
  const MIN_W = 390; // a normal phone, portrait (CSS px)
  const MIN_H = 360; // and in landscape
  let meta = document.querySelector('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "viewport";
    document.head.appendChild(meta);
  }
  const NATIVE = "width=device-width, initial-scale=1, viewport-fit=cover";

  function fit() {
    // Measure the real (device-width) viewport first, then decide.
    const root = document.documentElement;
    root.style.zoom = "";
    Z = 1;
    meta.setAttribute("content", NATIVE);
    const w = window.innerWidth;
    const h = window.innerHeight;
    let width = 0;
    let scale = 1;
    if (w < h && w < MIN_W - 30) { width = MIN_W; scale = w / MIN_W; }
    else if (w >= h && h < MIN_H - 60) { width = Math.ceil((w * MIN_H) / h); scale = h / MIN_H; }
    root.dataset.vpfit = width ? String(width) : "";
    if (!width) return;
    meta.setAttribute("content", `width=${width}, viewport-fit=cover`);
    // Chrome's own page zoom (Settings > Accessibility > Zoom) keeps the
    // layout narrow whatever the meta asks for, so check once the browser has
    // had its say, and if it's still narrow, shrink the page itself instead.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (FORCE_ZOOM ? false : window.innerWidth >= width - 2) return;
      meta.setAttribute("content", NATIVE);
      root.style.zoom = String(scale);
      root.dataset.vpfit = "zoom";
      shim(scale);
    }));
  }

  // Under CSS zoom, Chrome reports pointer positions and element boxes in
  // screen pixels while CSS lengths stay in page pixels, so a timeline that
  // turns (clientX - box.left) into seconds lands short by the zoom. Report
  // them in page pixels instead, the way an unzoomed page would.
  let shimmed = false;
  let Z = 1;
  function shim(scale) {
    Z = scale;
    if (shimmed) return;
    shimmed = true;
    const scaleGet = (proto, names) => {
      for (const name of names) {
        const d = Object.getOwnPropertyDescriptor(proto, name);
        if (!d?.get) continue;
        Object.defineProperty(proto, name, {
          configurable: true,
          enumerable: d.enumerable,
          get() { return Z === 1 ? d.get.call(this) : d.get.call(this) / Z; },
        });
      }
    };
    scaleGet(MouseEvent.prototype, ["clientX", "clientY", "pageX", "pageY", "offsetX", "offsetY", "x", "y", "movementX", "movementY"]);
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const r = rect.call(this);
      return Z === 1 ? r : new DOMRect(r.x / Z, r.y / Z, r.width / Z, r.height / Z);
    };
  }

  fit();
  // A turn of the phone changes which side is short; measure again.
  if (screen.orientation?.addEventListener) screen.orientation.addEventListener("change", fit);
  else window.addEventListener("orientationchange", fit);
})();
