// pan.js — a desktop you can move around on a zoomed-in phone.
//
// A browser zoomed in a long way (Chrome's page zoom at ~300% leaves a
// Pixel about 137x308 CSS px) only shows a corner of the desktop. Rather
// than shrink it, the desktop keeps that big, readable size and is laid
// out as a normal phone would see it (390 wide in portrait, 390 tall in
// landscape, same shape as the screen). The page then scrolls over it:
//
//   - one finger on the wallpaper, an icon or a window's body scrolls it
//     natively (a tap that turns into a scroll opens nothing);
//   - two fingers anywhere outside an iframe move it, title bars included,
//     and never zoom it.
//
// Off with ?pan=0. Normal phones, tablets and desktops never get pan mode.
// Runs as a classic script in <head> so the window manager sees the full
// desktop size from its first measurement.
(() => {
  if (new URLSearchParams(location.search).get("pan") === "0") return;
  const root = document.documentElement;
  const NORMAL = 390; // a normal phone's short side, in CSS px

  function fit() {
    const w = innerWidth, h = innerHeight;
    let ww = 0, wh = 0;
    if (w < h && w < 340) {
      ww = NORMAL;
      wh = Math.round((h * NORMAL) / w);
    } else if (w >= h && h < 300) {
      wh = NORMAL;
      ww = Math.round((w * NORMAL) / h);
    }
    if (!ww) {
      root.classList.remove("pan");
      root.style.removeProperty("--world-w");
      root.style.removeProperty("--world-h");
      return;
    }
    root.classList.add("pan");
    root.style.setProperty("--world-w", `${ww}px`);
    root.style.setProperty("--world-h", `${wh}px`);
  }
  fit();
  // Registered before the window manager's own resize listener, so it
  // reflows windows into the new desktop size, not the old one.
  addEventListener("resize", fit);

  // Two-finger pan. Native scrolling would turn two fingers into a pinch
  // zoom, so the gesture is ours: its midpoint drags the page. A gesture the
  // browser has already claimed (uncancelable) is left to the browser.
  let mid = null;
  const midpoint = (t) => ({
    x: (t[0].clientX + t[1].clientX) / 2,
    y: (t[0].clientY + t[1].clientY) / 2,
  });
  const end = () => {
    mid = null;
    delete root.dataset.panning;
  };
  addEventListener("touchstart", (e) => {
    if (!root.classList.contains("pan") || e.touches.length < 2) return;
    mid = midpoint(e.touches);
    // The window manager pauses a title-bar drag the first finger started.
    root.dataset.panning = "1";
  }, { passive: true, capture: true });
  addEventListener("touchmove", (e) => {
    if (!mid || e.touches.length < 2) return;
    if (e.cancelable) e.preventDefault();
    const m = midpoint(e.touches);
    scrollBy(mid.x - m.x, mid.y - m.y);
    mid = m;
  }, { passive: false, capture: true });
  addEventListener("touchend", (e) => {
    if (e.touches.length < 2) end();
  }, { capture: true });
  addEventListener("touchcancel", end, { capture: true });

  // A window that opens somewhere off screen is brought into view by its
  // title bar, so a tap on an icon never seems to do nothing.
  const reveal = (win) => {
    if (!root.classList.contains("pan")) return;
    const bar = win.querySelector(".win-titlebar") ?? win;
    const r = bar.getBoundingClientRect();
    const inView = r.left >= 0 && r.top >= 0 && r.left < innerWidth - 40 && r.bottom <= innerHeight;
    if (inView) return;
    scrollTo({ left: scrollX + r.left - 8, top: scrollY + r.top - 8 });
  };
  addEventListener("DOMContentLoaded", () => {
    const desk = document.getElementById("desktop");
    if (!desk) return;
    new MutationObserver((list) => {
      for (const m of list) {
        for (const n of m.addedNodes) {
          if (n.nodeType === 1 && n.classList.contains("win")) {
            requestAnimationFrame(() => reveal(n));
          }
        }
      }
    }).observe(desk, { childList: true });
  });
})();
