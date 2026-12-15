// viewport-fit.js — the "HTML override" for a browser zoomed in a long way.
//
// Chrome's own zoom (a Pixel 9 at about 300%) leaves a page only ~137x308
// CSS pixels to lay out in, so every button is drawn huge. A page can't turn
// the browser's zoom off, but it can ask for a wider layout viewport: when
// the screen is narrower than a normal phone, this sets the viewport meta to
// width=390 (portrait) or to a width that gives 360 of height (landscape),
// and the browser scales that layout down to fit. Pinch zoom still works.
//
// Load it as a plain (non-module) script in <head>, after the viewport meta,
// so it runs before the first layout:
//   <script src="/viewport-fit.js"></script>
// ?vpfit=0 turns it off.
(() => {
  if (new URLSearchParams(location.search).get("vpfit") === "0") return;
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
    meta.setAttribute("content", NATIVE);
    const w = window.innerWidth;
    const h = window.innerHeight;
    let width = 0;
    if (w < h && w < MIN_W - 30) width = MIN_W;
    else if (w >= h && h < MIN_H - 60) width = Math.ceil((w * MIN_H) / h);
    meta.setAttribute("content", width ? `width=${width}, viewport-fit=cover` : NATIVE);
    document.documentElement.dataset.vpfit = width ? String(width) : "";
  }

  fit();
  // A turn of the phone changes which side is short; measure again.
  if (screen.orientation?.addEventListener) screen.orientation.addEventListener("change", fit);
  else window.addEventListener("orientationchange", fit);
})();
