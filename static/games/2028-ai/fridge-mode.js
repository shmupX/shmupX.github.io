/*
 * FRIDGE MODE for 2028.Ai (routes/games/2028-ai.tsx).
 *
 * Loaded synchronously from <head>, before the deferred game bundle, so it can
 * decide the mode before the bundle reads the query string.
 *
 * Turns on when:
 *   - the URL says so: ?fridge=1 / ?Fridge=1 / ?FRIDGE=on, or a bare ?fridge
 *     (name and value are case-insensitive). ?fridge=0 / ?fridge=off forces it
 *     off. The choice is remembered in localStorage.
 *   - the secret touch: tap the four screen corners clockwise starting at the
 *     top-left (each within 80 px of the corner) within 3 seconds. Toggles
 *     fridge mode on/off on any device and remembers the choice.
 *   - otherwise, when detectOddDevice() says this is not a normal phone,
 *     tablet, laptop or desktop (e.g. a Samsung Family Hub fridge).
 *
 * In fridge mode the 256x480 game is letterboxed in a frosted stainless
 * fridge-door frame at whole-pixel scale, with a magnet label, fridge magnets,
 * a cold glow and big on-screen controls for a tall portrait touchscreen. The
 * boss shimmer is forced to its plain shadow (?reflect=0) to spare weak GPUs.
 */
(function () {
  "use strict";

  var STORE_KEY = "cmg2028FridgeMode";
  var CORNER_PX = 80;
  var SEQUENCE_MS = 3000;
  var GW = 256, GH = 480;

  // ---------------------------------------------------------------- query
  // Case-insensitive on both the name and the value. Returns true (on),
  // false (off) or null (not present).
  function fridgeQuery() {
    var search = "";
    try { search = window.location.search || ""; } catch (e) { return null; }
    var pairs = search.replace(/^\?/, "").split("&");
    var found = null;
    for (var i = 0; i < pairs.length; i++) {
      if (!pairs[i]) continue;
      var eq = pairs[i].indexOf("=");
      var name = eq < 0 ? pairs[i] : pairs[i].slice(0, eq);
      var value = eq < 0 ? "" : pairs[i].slice(eq + 1);
      try { name = decodeURIComponent(name); value = decodeURIComponent(value); } catch (e) {}
      if (name.trim().toLowerCase() !== "fridge") continue;
      value = value.trim().toLowerCase();
      // bare ?fridge, =1, =on, =true, =yes -> on; =0, =off, =false, =no -> off
      if (value === "" || value === "1" || value === "on" || value === "true" || value === "yes") found = true;
      else if (value === "0" || value === "off" || value === "false" || value === "no") found = false;
    }
    return found;
  }

  function storedChoice() {
    try {
      var v = window.localStorage.getItem(STORE_KEY);
      if (v === "1") return true;
      if (v === "0") return false;
    } catch (e) {}
    return null;
  }

  function storeChoice(on) {
    try { window.localStorage.setItem(STORE_KEY, on ? "1" : "0"); } catch (e) {}
  }

  // ------------------------------------------------------------ detection
  /**
   * Is this an odd, off-the-shelf browser: not a normal Android phone/tablet,
   * iPhone/iPad, or laptop/desktop browser?
   * Returns a short reason string when it is odd, or null when it is normal.
   */
  function detectOddDevice(nav, scr) {
    nav = nav || {};
    scr = scr || {};
    var ua = String(nav.userAgent || "");
    var touch = (nav.maxTouchPoints || 0) > 0;

    // 1. Known appliance / TV / car / console / e-reader tokens. Checked
    //    first because some of them (Family Hub, Fire TV) also say "Mobile"
    //    or "Android".
    var ODD = [
      [/family\s*hub/i, "Samsung Family Hub fridge"],
      [/tizen/i, "Tizen (Samsung fridge / TV / watch)"],
      [/smart-?tv|smarttv|hbbtv|netcast|viera|bravia|web0s|webos|googletv|appletv|roku|dtv|philipstv|hisense|vidaa|titanos|inettvbrowser/i, "smart TV"],
      [/\bAFT[A-Z0-9]*\b|fire\s?tv/i, "Fire TV"],
      [/crkey|chromecast/i, "Chromecast"],
      [/tesla|qtcarbrowser|\bcarplay\b|android auto/i, "car browser"],
      [/playstation|\bPS[345]\b|xbox|nintendo|switch\b.*nintendo/i, "game console"],
      [/kindle|\bsilk\b|kobo|nook/i, "e-reader"],
      [/refrigerator|\bfridge\b/i, "refrigerator"],
    ];
    for (var i = 0; i < ODD.length; i++) {
      if (ODD[i][0].test(ua)) return ODD[i][1];
    }

    // 2. Normal devices.
    var iOS = /iPhone|iPad|iPod/i.test(ua) ||
      (nav.platform === "MacIntel" && (nav.maxTouchPoints || 0) > 1); // iPadOS desktop UA
    if (iOS) return null;
    if (/Android/i.test(ua)) return null; // Android phones and tablets (incl. Samsung Internet)
    var desktop = /Windows NT|Macintosh|Mac OS X|CrOS|X11|Linux x86_64|Linux i686|FreeBSD/i.test(ua);
    if (desktop) return null;

    // 3. Feature hint: a big portrait touch panel (about 1080x1920) whose UA
    //    carries no mobile token looks like a fridge door or a kiosk.
    var w = Math.min(scr.width || 0, scr.height || 0);
    var h = Math.max(scr.width || 0, scr.height || 0);
    if (touch && w >= 1000 && h >= 1800 && !/Mobile/i.test(ua)) {
      return "large portrait touch panel " + w + "x" + h;
    }

    // 4. Anything else that is none of the normal browsers above.
    return "unrecognised browser";
  }

  // ------------------------------------------------------------- decision
  var q = fridgeQuery();
  var stored = storedChoice();
  var oddReason = null;
  try { oddReason = detectOddDevice(window.navigator, window.screen); } catch (e) {}
  var on, why;
  if (q !== null) {
    on = q; why = "query ?fridge";
    storeChoice(q);
  } else if (stored !== null) {
    on = stored; why = "remembered choice";
  } else {
    on = oddReason !== null; why = oddReason ? "detected: " + oddReason : "normal device";
  }

  var api = {
    on: on,
    reason: why,
    oddReason: oddReason,
    detectOddDevice: detectOddDevice,
    fridgeQuery: fridgeQuery,
  };
  window.__fridgeMode = api;
  try {
    console.log("[2028 fridge] mode: " + (on ? "FRIDGE" : "normal") + " (" + why + ")" +
      (oddReason ? "" : "; UA looks normal") + "; UA: " + (navigator.userAgent || ""));
  } catch (e) {}

  // Cheap rendering: the boss shimmer's plain shadow (?reflect=0), forced by
  // answering "0" for "reflect" when the bundle reads the query string. The
  // address bar is left alone, and shimmer code is not touched.
  if (on) {
    try {
      var origGet = URLSearchParams.prototype.get;
      URLSearchParams.prototype.get = function (name) {
        if (String(name).toLowerCase() === "reflect") return "0";
        return origGet.call(this, name);
      };
    } catch (e) {}
  }

  // ------------------------------------------------------------ utilities
  function isRotated() {
    var t = window.getComputedStyle(document.documentElement).transform;
    return !!t && t !== "none";
  }

  // Viewport size in the page's own (possibly rotated) coordinates.
  function pageSize() {
    var vw = window.innerWidth, vh = window.innerHeight;
    if (isRotated() && vw > vh) { var t = vw; vw = vh; vh = t; }
    return { w: vw, h: vh };
  }

  function toast(text) {
    var el = document.getElementById("fridge-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "fridge-toast";
      (document.body || document.documentElement).appendChild(el);
    }
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove("show"); }, 1800);
  }

  function setMode(next, source) {
    storeChoice(next);
    toast(next ? "FRIDGE MODE ON" : "FRIDGE MODE OFF");
    try { console.log("[2028 fridge] " + (next ? "on" : "off") + " via " + source); } catch (e) {}
    // Reload so the layout, controls and ?reflect=0 are applied (or removed)
    // cleanly from boot.
    setTimeout(function () {
      // A ?fridge=... in the URL would win over the stored choice on reload,
      // so rewrite it to the new state (case-insensitively).
      var href = window.location.href;
      try {
        var url = new URL(href);
        var changed = false;
        var names = [];
        url.searchParams.forEach(function (_v, k) { if (k.trim().toLowerCase() === "fridge") names.push(k); });
        names.forEach(function (k) { url.searchParams.set(k, next ? "1" : "0"); changed = true; });
        if (changed) href = url.pathname + url.search + url.hash;
      } catch (e) {}
      window.location.replace(href);
    }, 700);
  }

  // --------------------------------------------------------- secret touch
  // Four corners clockwise from top-left, within 3 s, each within 80 px.
  var CORNERS = ["tl", "tr", "br", "bl"];
  var step = 0;
  var startedAt = 0;

  function cornerOf(x, y) {
    var w = window.innerWidth, h = window.innerHeight;
    var left = x <= CORNER_PX, right = x >= w - CORNER_PX;
    var top = y <= CORNER_PX, bottom = y >= h - CORNER_PX;
    if (top && left) return "tl";
    if (top && right) return "tr";
    if (bottom && right) return "br";
    if (bottom && left) return "bl";
    return null;
  }

  function onCornerTap(e) {
    if (e.isPrimary === false) return;
    var c = cornerOf(e.clientX, e.clientY);
    var now = Date.now();
    if (step > 0 && now - startedAt > SEQUENCE_MS) step = 0;
    if (c === null) { step = 0; return; }
    if (c === CORNERS[step]) {
      if (step === 0) startedAt = now;
      step++;
      if (step === CORNERS.length) {
        step = 0;
        setMode(!api.on, "secret corner touch");
      }
      return;
    }
    // Wrong corner: a top-left tap starts a fresh attempt.
    step = c === "tl" ? 1 : 0;
    if (step === 1) startedAt = now;
  }
  // Capture phase on window, passive: never blocks or rewrites game input.
  window.addEventListener("pointerdown", onCornerTap, { capture: true, passive: true });

  if (!on) return;

  // ======================================================= fridge layout
  var root = document.documentElement;
  root.classList.add("fridge-mode");

  var CSS = [
    "html.fridge-mode, html.fridge-mode body { background: #9aa3ab; }",
    "html.fridge-mode body {",
    "  background:",
    "    radial-gradient(ellipse at 50% 40%, rgba(210,240,255,0.55), rgba(210,240,255,0) 60%),",
    "    repeating-linear-gradient(90deg, rgba(255,255,255,0.10) 0 2px, rgba(0,0,0,0.05) 2px 4px, rgba(255,255,255,0) 4px 7px),",
    "    linear-gradient(90deg, #7d868e 0%, #c9d1d7 18%, #eef3f6 38%, #b7c0c7 62%, #dfe5e9 82%, #7a838b 100%);",
    "}",
    /* the door frame: frosted steel bezel with a cold inner glow */
    "#fridge-frame { position: absolute; box-sizing: border-box; pointer-events: none; z-index: 2;",
    "  border-radius: 26px;",
    "  background: linear-gradient(135deg, #f4f8fa 0%, #b9c3ca 30%, #e6ecef 55%, #9aa5ad 80%, #d5dde2 100%);",
    "  box-shadow: 0 0 0 3px #6d777f, 0 10px 0 #5c656c, 0 18px 30px rgba(20,40,60,0.35),",
    "    inset 0 0 0 6px rgba(255,255,255,0.55), inset 0 0 28px rgba(150,215,255,0.9);",
    "}",
    "#fridge-frame .frost { position: absolute; inset: 10px; border-radius: 18px; pointer-events: none;",
    "  box-shadow: inset 0 0 22px 8px rgba(225,246,255,0.95), inset 0 0 4px 2px rgba(255,255,255,0.9); }",
    "html.fridge-mode #phaser-canvas { position: relative; z-index: 3; display: block; padding: 0; }",
    "html.fridge-mode #phaser-canvas canvas { position: absolute; margin: 0; box-shadow: 0 0 0 3px #2b3338, 0 0 18px rgba(160,225,255,0.8); }",
    /* absolute children are placed against the padding box, i.e. the html's
       own coordinates, which are the visual ones even when the landscape
       fallback rotates the page */
    "html.fridge-mode #fridge-frame, html.fridge-mode .fridge-magnet-label, html.fridge-mode .fridge-magnet, html.fridge-mode #fridge-controls, html.fridge-mode #fridge-hint { position: absolute; }",
    "html.fridge-mode #fridge-toast, #fridge-toast.fridge-rot { }",
    /* magnet label */
    ".fridge-magnet-label { position: absolute; z-index: 4; pointer-events: none; white-space: nowrap;",
    "  font-family: 'Orbitron', 'Arial Black', Arial, sans-serif; font-weight: 900; letter-spacing: 0.12em;",
    "  color: #fff; text-align: center; border-radius: 14px; transform: rotate(-3deg);",
    "  background: linear-gradient(180deg, #ff3df2, #ff2d55);",
    "  border: 4px solid #fff; box-shadow: 0 5px 0 rgba(40,10,40,0.45), 0 8px 14px rgba(0,0,0,0.35);",
    "  text-shadow: 2px 2px 0 #3b0b8f; }",
    /* little magnets */
    ".fridge-magnet { position: absolute; z-index: 4; pointer-events: none; display: flex; align-items: center; justify-content: center;",
    "  font-family: 'Orbitron', Arial, sans-serif; font-weight: 900; color: #fff; border: 3px solid rgba(255,255,255,0.85);",
    "  box-shadow: 2px 4px 6px rgba(0,0,0,0.35), inset 0 -4px 0 rgba(0,0,0,0.18), inset 0 3px 0 rgba(255,255,255,0.35); }",
    ".fridge-magnet.round { border-radius: 50%; }",
    ".fridge-magnet.square { border-radius: 10px; }",
    ".fridge-magnet.note { border-radius: 3px; color: #202020; border-color: rgba(0,0,0,0.08); font-family: 'athenaFont', monospace; }",
    /* on-screen controls */
    "#fridge-controls { position: absolute; left: 0; right: 0; z-index: 5; display: flex; align-items: center;",
    "  justify-content: space-between; box-sizing: border-box; pointer-events: none; }",
    "#fridge-controls .pad { position: relative; pointer-events: auto; touch-action: none; }",
    "#fridge-controls .btn { position: absolute; display: flex; align-items: center; justify-content: center;",
    "  border-radius: 18px; font-family: 'Orbitron', Arial, sans-serif; font-weight: 900; color: #eaf6ff;",
    "  background: linear-gradient(180deg, #4b565e, #232a2f); border: 3px solid #cfd8de;",
    "  box-shadow: 0 6px 0 #11161a, inset 0 2px 0 rgba(255,255,255,0.25); user-select: none; -webkit-user-select: none;",
    "  touch-action: none; }",
    "#fridge-controls .btn.held { transform: translateY(4px); box-shadow: 0 2px 0 #11161a; background: #00a6c4; }",
    "#fridge-controls .actions { position: relative; pointer-events: auto; touch-action: none; }",
    "#fridge-controls .btn.round { border-radius: 50%; }",
    "#fridge-controls .btn.bomb { background: linear-gradient(180deg, #ff5a7a, #c4123a); }",
    "#fridge-controls .btn.charge { background: linear-gradient(180deg, #ffe066, #e0a800); color: #3b0b8f; }",
    "#fridge-controls .btn.opt { background: linear-gradient(180deg, #5cf0ff, #0096b8); color: #062a33; }",
    "#fridge-hint { position: absolute; z-index: 4; left: 0; right: 0; text-align: center; pointer-events: none;",
    "  font-family: 'athenaFont', monospace; color: #2b3338; opacity: 0.75; }",
  ].join("\n");

  var TOAST_CSS = "";
  function addStyle(css) {
    var s = document.createElement("style");
    s.textContent = css;
    (document.head || root).appendChild(s);
  }

  var ui = null;

  function magnet(cls, text, color) {
    var m = document.createElement("div");
    m.className = "fridge-magnet " + cls;
    m.textContent = text;
    if (color) m.style.background = color;
    return m;
  }

  function buildUI() {
    if (ui || !document.body) return;
    addStyle(CSS);
    var frame = document.createElement("div");
    frame.id = "fridge-frame";
    var frost = document.createElement("div");
    frost.className = "frost";
    frame.appendChild(frost);
    document.body.appendChild(frame);

    var label = document.createElement("div");
    label.className = "fridge-magnet-label";
    label.textContent = "FRIDGE MODE";
    document.body.appendChild(label);

    var magnets = [
      magnet("round", "\u2605", "#ffd24a"),
      magnet("square", "2028", "#00e5ff"),
      magnet("note", "MILK\nEGGS\nSHMUP", "#fff7a8"),
      magnet("round", "\u2744", "#7fd8ff"),
      magnet("square", "shmupX", "#3b0b8f"),
      magnet("round", "\u2665", "#ff2d55"),
    ];
    magnets[2].style.whiteSpace = "pre";
    magnets[2].style.lineHeight = "1.25";
    magnets[2].style.transform = "rotate(4deg)";
    magnets[4].style.transform = "rotate(-6deg)";
    magnets[0].style.transform = "rotate(8deg)";
    for (var i = 0; i < magnets.length; i++) document.body.appendChild(magnets[i]);

    var hint = document.createElement("div");
    hint.id = "fridge-hint";
    hint.textContent = "secret: tap corners top-left, top-right, bottom-right, bottom-left to leave fridge mode";
    document.body.appendChild(hint);

    var controls = document.createElement("div");
    controls.id = "fridge-controls";
    controls.innerHTML =
      '<div class="pad">' +
      '<div class="btn" data-key="ArrowUp" data-code="38">\u25B2</div>' +
      '<div class="btn" data-key="ArrowLeft" data-code="37">\u25C0</div>' +
      '<div class="btn" data-key="ArrowRight" data-code="39">\u25B6</div>' +
      '<div class="btn" data-key="ArrowDown" data-code="40">\u25BC</div>' +
      "</div>" +
      '<div class="actions">' +
      '<div class="btn round bomb" data-key=" " data-code="32">BOMB</div>' +
      '<div class="btn round charge" data-key="Shift" data-code="16">CHARGE</div>' +
      '<div class="btn round opt" data-key="z" data-code="90">OPT</div>' +
      "</div>";
    document.body.appendChild(controls);
    wireControls(controls);

    ui = { frame: frame, label: label, magnets: magnets, controls: controls, hint: hint };
    layout();
  }

  // ------------------------------------------------------ keyboard synth
  function sendKey(type, key, code) {
    var ev;
    try {
      ev = new KeyboardEvent(type, { key: key, bubbles: true, cancelable: true });
    } catch (e) {
      ev = document.createEvent("Event");
      ev.initEvent(type, true, true);
    }
    // Phaser reads keyCode; it can't be set through the constructor.
    try {
      Object.defineProperty(ev, "keyCode", { get: function () { return code; } });
      Object.defineProperty(ev, "which", { get: function () { return code; } });
    } catch (e) {}
    (window.__fridgeMode.keyTarget || window).dispatchEvent(ev);
  }

  function wireControls(controls) {
    var held = {};
    function press(btn) {
      var k = btn.getAttribute("data-key");
      if (held[k]) return;
      held[k] = btn;
      btn.classList.add("held");
      sendKey("keydown", k, Number(btn.getAttribute("data-code")));
    }
    function release(btn) {
      var k = btn.getAttribute("data-key");
      if (!held[k]) return;
      delete held[k];
      btn.classList.remove("held");
      sendKey("keyup", k, Number(btn.getAttribute("data-code")));
    }
    function btnFrom(t) {
      while (t && t !== controls) {
        if (t.classList && t.classList.contains("btn")) return t;
        t = t.parentNode;
      }
      return null;
    }
    controls.addEventListener("pointerdown", function (e) {
      var b = btnFrom(e.target);
      if (!b) return;
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch (x) {}
      press(b);
    });
    function up(e) {
      var b = btnFrom(e.target);
      if (b) release(b);
    }
    controls.addEventListener("pointerup", up);
    controls.addEventListener("pointercancel", up);
    controls.addEventListener("lostpointercapture", up);
    // keep Phaser / the page from seeing these as game taps
    ["touchstart", "touchend", "mousedown", "mouseup", "click"].forEach(function (t) {
      controls.addEventListener(t, function (e) { e.stopPropagation(); });
    });
    window.addEventListener("blur", function () {
      Object.keys(held).forEach(function (k) { release(held[k]); });
    });
  }

  // ------------------------------------------------------------- layout
  // Whole-pixel scale, leaving room for the label on top and controls below
  // on a tall screen (or beside the game when the screen is wide).
  function layout() {
    if (!ui) return;
    var size = pageSize();
    var W = size.w, H = size.h;
    var unit = Math.max(8, Math.round(Math.min(W, H) / 36));
    var tall = H >= W * 1.25;

    var labelH = Math.round(unit * 2.2);
    var topBand = labelH + Math.round(unit * 1.6);
    var ctrlBand = tall ? Math.round(Math.min(H * 0.24, unit * 9)) : 0;
    var sideBand = tall ? 0 : Math.round(unit * 8);
    var framePad = Math.max(10, Math.round(unit * 0.7));

    var availW = W - sideBand * 2 - framePad * 2 - unit;
    var availH = H - topBand - ctrlBand - framePad * 2 - unit * 0.3;
    var scale = Math.floor(Math.min(availW / GW, availH / GH));
    var cssW, cssH;
    if (scale >= 1) {
      cssW = GW * scale; cssH = GH * scale;
    } else {
      var s = Math.min(availW / GW, availH / GH);
      cssW = Math.floor(GW * s); cssH = Math.floor(GH * s);
    }

    var areaTop = topBand;
    var areaH = H - topBand - ctrlBand;
    var cx = Math.round(W / 2 + (tall ? 0 : 0));
    var cy = Math.round(areaTop + areaH / 2);
    var left = Math.round(cx - cssW / 2);
    var top = Math.round(cy - cssH / 2);

    var pc = document.querySelector("#phaser-canvas canvas");
    if (pc) {
      pc.style.left = left + "px";
      pc.style.top = top + "px";
      if (pc.style.width !== cssW + "px" || pc.style.height !== cssH + "px") {
        pc.style.width = cssW + "px";
        pc.style.height = cssH + "px";
        var g = window.__PHASER_4_GAME__;
        if (g && g.scale) {
          if (!isRotated() && typeof g.scale.refresh === "function") g.scale.refresh();
          else if (typeof g.scale.updateBounds === "function") g.scale.updateBounds();
        }
      }
    }

    var f = ui.frame.style;
    f.left = (left - framePad) + "px";
    f.top = (top - framePad) + "px";
    f.width = (cssW + framePad * 2) + "px";
    f.height = (cssH + framePad * 2) + "px";

    var lab = ui.label;
    lab.style.fontSize = Math.round(labelH * 0.5) + "px";
    lab.style.padding = Math.round(labelH * 0.18) + "px " + Math.round(labelH * 0.5) + "px";
    lab.style.top = Math.round(unit * 0.6) + "px";
    lab.style.left = "50%";
    lab.style.marginLeft = "0";
    lab.style.transform = "translateX(-50%) rotate(-3deg)";

    // magnets: sides of the frame on tall screens, otherwise corners
    var ms = Math.round(unit * 2.1);
    var spots;
    var frameL = left - framePad, frameR = left + cssW + framePad;
    if (tall && frameL > ms * 0.9) {
      var gap = frameL;
      var msize = Math.min(ms, Math.round(gap * 0.8));
      spots = [
        [gap / 2, top + cssH * 0.12, msize],
        [W - gap / 2, top + cssH * 0.2, msize * 1.1],
        [gap / 2, top + cssH * 0.45, msize * 1.15],
        [W - gap / 2, top + cssH * 0.52, msize],
        [gap / 2, top + cssH * 0.78, msize * 1.2],
        [W - gap / 2, top + cssH * 0.84, msize],
      ];
    } else {
      spots = [
        [unit * 1.6, unit * 1.6, ms * 0.8],
        [W - unit * 1.6, unit * 1.6, ms * 0.9],
        [unit * 1.6, H - unit * 1.8, ms],
        [W - unit * 1.6, H - unit * 1.8, ms * 0.8],
        [W * 0.3, unit * 1.2, ms * 0.9],
        [W * 0.7, unit * 1.2, ms * 0.8],
      ];
    }
    for (var i = 0; i < ui.magnets.length; i++) {
      var sp = spots[i], m = ui.magnets[i], sz = Math.round(sp[2]);
      m.style.width = sz + "px";
      m.style.height = (m.classList.contains("note") ? Math.round(sz * 1.1) : sz) + "px";
      m.style.left = Math.round(sp[0] - sz / 2) + "px";
      m.style.top = Math.round(sp[1] - sz / 2) + "px";
      m.style.fontSize = Math.max(8, Math.round(sz * (m.textContent.length > 2 ? 0.24 : 0.5))) + "px";
    }

    // controls
    var c = ui.controls.style;
    var pad, btn;
    if (tall) {
      c.top = (H - ctrlBand) + "px";
      c.height = ctrlBand + "px";
      c.bottom = "auto";
      pad = Math.round(Math.min(ctrlBand * 0.92, W * 0.46));
      btn = Math.round(pad / 3.1);
      c.paddingLeft = Math.round(W * 0.04) + "px";
      c.paddingRight = Math.round(W * 0.04) + "px";
    } else {
      c.top = Math.round(H * 0.5 - Math.min(H * 0.4, sideBand * 1.6)) + "px";
      c.height = Math.round(Math.min(H * 0.8, sideBand * 3.2)) + "px";
      pad = Math.round(Math.min(sideBand * 2.6, H * 0.7));
      btn = Math.round(pad / 3.1);
      c.paddingLeft = Math.max(4, Math.round((sideBand - pad) / 2) + framePad) + "px";
      c.paddingRight = c.paddingLeft;
    }
    var padEl = ui.controls.querySelector(".pad");
    padEl.style.width = pad + "px";
    padEl.style.height = pad + "px";
    var dirs = { ArrowUp: [1, 0], ArrowLeft: [0, 1], ArrowRight: [2, 1], ArrowDown: [1, 2] };
    var btns = padEl.querySelectorAll(".btn");
    for (var j = 0; j < btns.length; j++) {
      var d = dirs[btns[j].getAttribute("data-key")];
      var cell = pad / 3;
      btns[j].style.width = Math.round(cell * 0.92) + "px";
      btns[j].style.height = Math.round(cell * 0.92) + "px";
      btns[j].style.left = Math.round(d[0] * cell + cell * 0.04) + "px";
      btns[j].style.top = Math.round(d[1] * cell + cell * 0.04) + "px";
      btns[j].style.fontSize = Math.round(cell * 0.4) + "px";
    }
    var act = ui.controls.querySelector(".actions");
    var big = Math.round(btn * 1.55);
    act.style.width = Math.round(big * 2.3) + "px";
    act.style.height = pad + "px";
    var bomb = act.querySelector(".bomb"), charge = act.querySelector(".charge"), opt = act.querySelector(".opt");
    function place(el, x, y, sz) {
      el.style.width = sz + "px"; el.style.height = sz + "px";
      el.style.left = Math.round(x) + "px"; el.style.top = Math.round(y) + "px";
      el.style.fontSize = Math.max(9, Math.round(sz * 0.2)) + "px";
    }
    place(bomb, big * 1.2, pad * 0.42, big);
    place(charge, 0, pad * 0.05, Math.round(big * 0.8));
    place(opt, 0, pad * 0.62, Math.round(big * 0.72));

    ui.hint.style.fontSize = Math.max(8, Math.round(unit * 0.42)) + "px";
    ui.hint.style.top = (H - ctrlBand - Math.round(unit * 0.7)) + "px";
    ui.hint.style.display = "none"; // the frame reaches into the controls band on tall screens

    api.scale = scale;
    api.canvas = { width: cssW, height: cssH, left: left, top: top };
  }
  api.layout = layout;

  // The page's own fitCanvas runs on resize and on canvas insertion and sets
  // a fractional size; re-apply the whole-pixel size right after it.
  function refitSoon() {
    layout();
    requestAnimationFrame(layout);
    setTimeout(layout, 80);
    setTimeout(layout, 400);
  }
  window.addEventListener("resize", refitSoon);
  window.addEventListener("orientationchange", function () { setTimeout(refitSoon, 80); });

  function boot() {
    buildUI();
    var container = document.getElementById("phaser-canvas");
    if (container) {
      new MutationObserver(refitSoon).observe(container, { childList: true });
    }
    // The page fit also runs from its own timers; keep our size authoritative
    // cheaply by checking a few times a second only when it drifted.
    setInterval(function () {
      var pc = document.querySelector("#phaser-canvas canvas");
      if (!pc || !api.canvas) return;
      if (pc.style.width !== api.canvas.width + "px" || pc.style.height !== api.canvas.height + "px" ||
        pc.style.left !== api.canvas.left + "px" || pc.style.top !== api.canvas.top + "px") layout();
    }, 500);
    refitSoon();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

/* toast style is global so it shows on normal devices too */
(function () {
  var s = document.createElement("style");
  s.textContent = "#fridge-toast{position:fixed;left:50%;top:12%;transform:translateX(-50%);z-index:2147483647;" +
    "padding:12px 22px;border-radius:12px;background:#ff2d55;color:#fff;border:4px solid #fff;" +
    "font:900 22px 'Orbitron',Arial,sans-serif;letter-spacing:.1em;box-shadow:0 5px 0 rgba(0,0,0,.4);" +
    "opacity:0;transition:opacity .15s;pointer-events:none}#fridge-toast.show{opacity:1}";
  (document.head || document.documentElement).appendChild(s);
})();
