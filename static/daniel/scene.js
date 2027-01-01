// Daniel signature scene: idle AZ Legend visualizer + typed contact lines.
// No audio. Keyboard / touch / gamepad replay the intro and sparkle crowns.
(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var sig = document.getElementById("sig");
  var banner = document.getElementById("banner");
  var contact = document.getElementById("contact");
  var lines = contact ? Array.prototype.slice.call(contact.querySelectorAll(".line")) : [];
  var typing = false;
  var typeToken = 0;

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function clearLines() {
    lines.forEach(function (el) {
      el.textContent = "";
      delete el.dataset.done;
    });
  }

  function fillLineInstant(el) {
    var text = el.getAttribute("data-text") || "";
    var mail = el.getAttribute("data-mailto");
    el.textContent = "";
    if (mail) {
      var a = document.createElement("a");
      a.href = "mailto:" + mail;
      a.textContent = text;
      el.appendChild(a);
    } else {
      el.textContent = text;
    }
    el.dataset.done = "1";
  }

  function typeLine(el, token) {
    return new Promise(function (resolve) {
      var text = el.getAttribute("data-text") || "";
      var mail = el.getAttribute("data-mailto");
      var i = 0;
      el.textContent = "";
      var caret = document.createElement("span");
      caret.className = "caret";
      caret.setAttribute("aria-hidden", "true");

      var target;
      if (mail) {
        target = document.createElement("a");
        target.href = "mailto:" + mail;
        el.appendChild(target);
      } else {
        target = el;
      }
      el.appendChild(caret);

      function step() {
        if (token !== typeToken) {
          resolve();
          return;
        }
        if (i >= text.length) {
          if (caret.parentNode) caret.parentNode.removeChild(caret);
          el.dataset.done = "1";
          resolve();
          return;
        }
        target.textContent += text.charAt(i);
        i += 1;
        var delay = 16 + (text.charAt(i - 1) === " " ? 24 : 0);
        setTimeout(step, delay);
      }
      step();
    });
  }

  async function runTypewriter() {
    typing = true;
    typeToken += 1;
    var token = typeToken;
    clearLines();
    if (reduceMotion) {
      lines.forEach(fillLineInstant);
      typing = false;
      if (sig) sig.classList.add("done");
      return;
    }
    await sleep(720);
    for (var n = 0; n < lines.length; n += 1) {
      if (token !== typeToken) break;
      await typeLine(lines[n], token);
      await sleep(120);
    }
    typing = false;
    if (sig && token === typeToken) sig.classList.add("done");
  }

  function sparkle() {
    if (!sig) return;
    sig.classList.remove("sparkle");
    // Retrigger CSS animation.
    void sig.offsetWidth;
    sig.classList.add("sparkle");
    setTimeout(function () {
      sig.classList.remove("sparkle");
    }, 950);
  }

  function replay() {
    if (!sig) return;
    sig.classList.remove("ready", "done", "sparkle");
    void sig.offsetWidth;
    clearLines();
    requestAnimationFrame(function () {
      sig.classList.add("ready");
      sparkle();
      runTypewriter();
    });
  }

  function onActivate(event) {
    if (event) {
      var tag = (event.target && event.target.tagName) || "";
      if (tag === "A") return;
      if (event.type === "keydown") {
        var key = event.key;
        if (key !== " " && key !== "Enter" && key !== "r" && key !== "R") return;
        event.preventDefault();
      } else if (event.cancelable) {
        event.preventDefault();
      }
    }
    if (typing) {
      sparkle();
      return;
    }
    replay();
  }

  // ---- AZ Legend visualizer (idle, no audio) -------------------------------
  function startVisualizer() {
    var canvas = document.getElementById("visualizer");
    if (!canvas || typeof window.AudioPartyVisualizer !== "function") return;

    var viz = new window.AudioPartyVisualizer(canvas, {
      assetBase: "/music-player/images/audio-party",
    });

    // Cap backing-store resolution for mobile GPUs.
    var narrow = window.matchMedia("(max-width: 720px)").matches;
    var maxRatio = narrow ? 1 : 1.5;
    viz.resize = function () {
      var width = Math.max(1, Math.floor(canvas.clientWidth || window.innerWidth));
      var height = Math.max(1, Math.floor(canvas.clientHeight || window.innerHeight));
      if (width === viz.lastWidth && height === viz.lastHeight) return;
      viz.lastWidth = width;
      viz.lastHeight = height;
      var ratio = Math.min(window.devicePixelRatio || 1, maxRatio);
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      viz.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    // Soft idle bands — no AudioContext, no autoplay audio.
    viz.data = new Uint8Array(32);
    viz.analyser = {
      getByteFrequencyData: function (out) {
        var t = performance.now() / 1000;
        for (var i = 0; i < out.length; i += 1) {
          var wave =
            40 +
            36 * Math.sin(t * 1.2 + i * 0.38) +
            22 * Math.sin(t * 0.5 + i * 0.11);
          out[i] = Math.max(0, Math.min(255, wave));
        }
      },
    };
    viz.audio = { paused: false };

    // Drop expensive canvas filters on narrow viewports; keep the same art.
    if (narrow) {
      var plainBg = viz.drawBackground.bind(viz);
      viz.drawBackground = function (ctx, width, height, now, bass, pulse) {
        var filter = ctx.filter;
        ctx.filter = "none";
        plainBg(ctx, width, height, now, bass, pulse);
        ctx.filter = filter;
      };
      var plainStars = viz.drawStars.bind(viz);
      viz.drawStars = function (ctx, width, height, now, bass, mid, high) {
        var filter = ctx.filter;
        ctx.filter = "none";
        plainStars(ctx, width, height, now, bass, mid, high);
        ctx.filter = filter;
      };
      var plainLights = viz.drawLights.bind(viz);
      viz.drawLights = function (ctx, width, height, now, mid, pulse) {
        var filter = ctx.filter;
        ctx.filter = "none";
        var frame = plainLights(ctx, width, height, now, mid, pulse);
        ctx.filter = filter;
        return frame;
      };
    }

    if (reduceMotion) {
      // Still load one frame of atmosphere, then stop the rAF loop after paint.
      viz.load().then(function () {
        viz.running = false;
      });
      return;
    }

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        viz.audio.paused = true;
      } else {
        viz.audio.paused = false;
        viz.start();
      }
    });

    viz.load();
  }

  // Gamepad A / Cross (button 0) or Start (9).
  var padPressed = false;
  function pollPad() {
    var pads = navigator.getGamepads ? navigator.getGamepads() : [];
    var down = false;
    for (var i = 0; i < pads.length; i += 1) {
      var p = pads[i];
      if (!p) continue;
      if ((p.buttons[0] && p.buttons[0].pressed) || (p.buttons[9] && p.buttons[9].pressed)) {
        down = true;
        break;
      }
    }
    if (down && !padPressed) onActivate();
    padPressed = down;
    requestAnimationFrame(pollPad);
  }

  if (banner) {
    banner.addEventListener("click", onActivate);
    banner.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") onActivate(event);
    });
  }
  window.addEventListener("keydown", onActivate);
  window.addEventListener("gamepadconnected", function () {
    requestAnimationFrame(pollPad);
  });
  // Some browsers only expose pads after a gesture; kick a quiet poll anyway.
  requestAnimationFrame(pollPad);

  startVisualizer();
  if (sig) {
    requestAnimationFrame(function () {
      sig.classList.add("ready");
      sparkle();
      runTypewriter();
    });
  }
})();
