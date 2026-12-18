// Pictures shared to "To shmupX" (codemonkey.games/share, the Android share
// target). /share/sw.js keeps them in codemonkey.games's Cache Storage and
// opens MV Creator with ?shared=N; this fetches them through
// /share/inbox.html in a hidden frame, since MV Creator may be running on
// mv.codemonkey.games, another origin (same site, so the frame reads the
// same storage the worker wrote).

const INBOX_PAGE = "https://codemonkey.games/share/inbox.html";

/** The inbox page for this host: same origin on codemonkey.games and in dev. */
function inboxURL() {
  const { hostname, origin } = location;
  return hostname === "codemonkey.games" || hostname === "localhost" || hostname === "127.0.0.1"
    ? `${origin}/share/inbox.html`
    : INBOX_PAGE;
}

/**
 * Opens the inbox and returns { items, take(keys), close() }. items are
 * [{ key, name, type, blob }]; take(keys) removes those from the inbox.
 */
export function openInbox({ timeout = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const src = inboxURL();
    const origin = new URL(src).origin;
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.src = src;
    let seq = 0;
    const waiting = new Map();
    const timer = setTimeout(() => done(new Error("The share inbox didn't answer.")), timeout);

    function ask(op, extra = {}) {
      const id = ++seq;
      return new Promise((res, rej) => {
        waiting.set(id, { res, rej });
        frame.contentWindow.postMessage({ op, id, ...extra }, origin);
      });
    }

    function close() {
      removeEventListener("message", onMessage);
      frame.remove();
    }

    function done(err) {
      clearTimeout(timer);
      if (err) {
        close();
        reject(err);
      }
    }

    async function onMessage(e) {
      if (e.origin !== origin || e.source !== frame.contentWindow) return;
      const { op, id } = e.data || {};
      if (op === "ready") {
        try {
          const items = await ask("list");
          done();
          resolve({ items, take: (keys) => ask("take", { keys }), close });
        } catch (err) {
          done(err);
        }
        return;
      }
      const w = waiting.get(id);
      if (!w) return;
      waiting.delete(id);
      if (op === "error") w.rej(new Error(e.data.error));
      else w.res(op === "list" ? e.data.items || [] : true);
    }

    addEventListener("message", onMessage);
    document.body.appendChild(frame);
  });
}
