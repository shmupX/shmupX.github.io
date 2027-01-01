// Drive DD's home with a gamepad: the d-pad or left stick moves between
// buttons (spatially, by nearest in that direction), A presses, B goes back to
// the first button. Works in every webview that has the Gamepad API.

type Dir = "up" | "down" | "left" | "right";

function pick(from: Element, dir: Dir): HTMLElement | null {
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best: HTMLElement | null = null, bestScore = Infinity;
  for (const el of document.querySelectorAll<HTMLElement>("button:not([disabled])")) {
    if (el === from || el.offsetParent === null) continue;
    const b = el.getBoundingClientRect();
    const dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
    const ok = dir === "up" ? dy < -4 : dir === "down" ? dy > 4 : dir === "left" ? dx < -4 : dx > 4;
    if (!ok) continue;
    const along = dir === "up" || dir === "down" ? Math.abs(dy) : Math.abs(dx);
    const across = dir === "up" || dir === "down" ? Math.abs(dx) : Math.abs(dy);
    const score = along + across * 2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

export function startGamepadNav(): () => void {
  let raf = 0;
  let last = 0;
  const held = new Set<string>();
  const press = (key: string, down: boolean, act: () => void) => {
    if (down && !held.has(key)) act();
    if (down) held.add(key);
    else held.delete(key);
  };
  const move = (dir: Dir) => {
    const from = document.activeElement instanceof HTMLElement && document.activeElement.tagName === "BUTTON"
      ? document.activeElement
      : null;
    const to = from ? pick(from, dir) : document.querySelector<HTMLElement>("button");
    to?.focus();
    to?.scrollIntoView({ block: "nearest" });
  };
  const loop = (t: number) => {
    const pad = [...navigator.getGamepads()].find((p) => p?.connected);
    if (pad) {
      const [lx = 0, ly = 0] = pad.axes;
      const b = (i: number) => pad.buttons[i]?.pressed ?? false;
      const repeat = t - last > 180;
      const dirs: [Dir, boolean][] = [
        ["up", b(12) || ly < -0.6],
        ["down", b(13) || ly > 0.6],
        ["left", b(14) || lx < -0.6],
        ["right", b(15) || lx > 0.6],
      ];
      for (const [d, on] of dirs) {
        if (on && (repeat || !held.has(d))) {
          move(d);
          last = t;
        }
        if (on) held.add(d);
        else held.delete(d);
      }
      press("a", b(0), () => (document.activeElement as HTMLElement | null)?.click());
      press("b", b(1), () => document.querySelector<HTMLElement>("button")?.focus());
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}
