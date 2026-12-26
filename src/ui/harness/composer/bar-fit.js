// @ts-check
// The typing row as its room runs out (the owner's of 11-14, the composer on a narrow, upright screen: "if there is no
// space then simply collapse the button into small button" — the permission chip first, then the plan's usage, the
// Context, the model, the effort): the row holds on one line, each pill at its own width, never squeezed under the
// next; while what it shows is wider than it, one pill more folds to its glyph, in that order, and as room comes back
// they unfold, the last folded first. Nothing folds while it all fits. A folded pill keeps its name for a screen reader
// and its tooltip whole (aqua.css says what each fold hides). Past the last fold, the widgets' part of the row gives
// way (`is-squeezed`), so nothing covers Send. The strip under the box folds the same way, with folds of its own
// (`STRIP_FOLDS`).

/** The folds, in the order they go: each a class on the row, `fold-<name>`. */
export const FOLDS = Object.freeze(["mode", "usage", "context", "model", "effort"]);

/** The strip folds to glyphs from left to right. The branch's diff and Cache's remaining time fold before their labels. */
export const STRIP_FOLDS = Object.freeze(["status", "diff", "place", "speed", "more", "cache", "spend"]);

/** The least time between two fits a folded row's changed words ask for. */
export const AGAIN_MS = 400;

/**
 * The fewest folds with which the row holds what it shows — `fits(n)` lays it out with the first `n` folded and says
 * whether it fits — every fold where none does.
 * @param {(n: number) => boolean} fits @param {number} [most]
 */
export function foldsNeeded(fits, most = FOLDS.length) {
  for (let n = 0; n < most; n++) if (fits(n)) return n;
  return most;
}

/**
 * Whether the row holds its parts: none of their boxes ends past its own, give or take a rounding. Their boxes, not the
 * row's scrollWidth, which counts what is drawn around a part — Stop's ring, 4 px past its edge while a turn runs —
 * and would fold every pill for the length of a turn. A row with no layout to read (hidden, none drawn yet) holds.
 * @param {any} bar
 */
export function holds(bar) {
  const room = bar.getBoundingClientRect?.();
  if (!room?.width) return true;
  for (const part of Array.from(bar.children || [])) {
    const box = /** @type {any} */ (part).getBoundingClientRect?.();
    if (box?.width && box.right > room.right + 1) return false;
  }
  return true;
}

/**
 * The fewest folds that fit, found from the level the row stands at — a steady row checks one or two layouts, not one
 * a fold — and left set. Each fold more only ever makes a fit easier.
 * @param {number} folds  the level set now @param {number} most
 * @param {(n: number) => void} set  sets a level @param {() => boolean} fits  whether the level set holds
 * @returns {{ n: number, held: boolean }}  `held`: false where not even every fold is enough
 */
export function settleFolds(folds, most, set, fits) {
  if (fits()) {
    if (folds === 0) return { n: 0, held: true };
    // One fold fewer does not fit: the level it stands at is the least already.
    set(folds - 1);
    if (!fits()) {
      set(folds);
      return { n: folds, held: true };
    }
    let lo = 0;
    let hi = folds - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      set(mid);
      if (fits()) hi = mid;
      else lo = mid + 1;
    }
    set(lo);
    return { n: lo, held: true };
  }
  let lo = folds + 1;
  let hi = most;
  let held = false;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    set(mid);
    if (fits()) {
      held = true;
      hi = mid - 1;
    } else lo = mid + 1;
  }
  const n = held ? lo : most;
  set(n);
  return { n, held };
}

/**
 * @typedef {{ Observer?: any, Mutations?: any, frame?: (fn: () => void) => any, wait?: (fn: () => void, ms: number) => any }} FitIO
 *   the ResizeObserver and MutationObserver to watch with, the frame and the timer to wait for: the page's by default;
 *   with no frame to wait for, a fit at once
 */

/**
 * Fit a bar again each time it or one of its parts changes size: the bar at once, a part that moved alone at the next
 * frame — a fold moves its neighbours, which the observer would otherwise hand on as a loop it gives up on. And while
 * something is folded, the words it hides move no size, so the bar's words changing fit it again, no more than once in
 * `AGAIN_MS`: an unfold can wait, a reply's stream won't.
 * @param {any} bar @param {any[]} parts @param {() => void} fit @param {() => boolean} folded @param {FitIO} [io]
 * @returns {() => void}  stops it
 */
export function refit(bar, parts, fit, folded, io = {}) {
  const frame = "frame" in io ? io.frame : globalThis.requestAnimationFrame?.bind(globalThis);
  let waiting = false;
  const later = () => {
    if (typeof frame !== "function") return void fit();
    if (waiting) return;
    waiting = true;
    frame(() => {
      waiting = false;
      fit();
    });
  };
  const Observer = "Observer" in io ? io.Observer : globalThis.ResizeObserver;
  const seen = typeof Observer === "function"
    ? new Observer((/** @type {{ target: any }[]} */ moved) => (moved.some((m) => m.target === bar) ? fit() : later()))
    : null;
  for (const part of [bar, ...parts]) seen?.observe(part);
  const wait = "wait" in io ? io.wait : globalThis.setTimeout?.bind(globalThis);
  let soon = /** @type {any} */ (null);
  const Mutations = "Mutations" in io ? io.Mutations : globalThis.MutationObserver;
  const said = typeof Mutations === "function" && typeof wait === "function"
    ? new Mutations(() => {
      if (!folded() || soon) return;
      soon = wait(() => {
        soon = null;
        fit();
      }, AGAIN_MS);
    })
    : null;
  // Its words and its parts, not its classes: a fit's own folds are no change to answer.
  said?.observe(bar, { subtree: true, childList: true, characterData: true });
  return () => {
    seen?.disconnect();
    said?.disconnect();
    if (soon) globalThis.clearTimeout?.(soon);
  };
}

/**
 * Keep a row folded as its room needs: now, and each time it or one of its parts changes size (a window narrowed, a
 * pill's words grown, a widget shown in its slot) — its parts too, for a pill can grow while the spring that takes the
 * room left over has none left to give, and the row itself stays as wide — or its words change while one is folded:
 * Context's figure back down, a shorter model's name (`refit`). A row not laid out (hidden) fits as it is, and fits
 * again once shown.
 * @param {any} bar  the row: its parts are the ones it holds now
 * @param {FitIO & { folds?: readonly string[] }} [io]  `folds`: the row's own, in their order (the typing row's,
 *   `FOLDS`, by default)
 * @returns {{ fit: () => number, stop: () => void }}  `fit` folds it now and says how many folds it took
 */
export function foldToFit(bar, io = {}) {
  const order = io.folds || FOLDS;
  const set = (/** @type {number} */ n) => order.forEach((f, i) => bar.classList.toggle(`fold-${f}`, i < n));
  let folds = 0;
  const fit = () => {
    bar.classList.remove("is-squeezed");
    const { n, held } = settleFolds(folds, order.length, set, () => holds(bar));
    if (!held) bar.classList.add("is-squeezed");
    return (folds = n);
  };
  const stop = refit(bar, Array.from(bar.children || []), fit, () => folds > 0, io);
  fit();
  return { fit, stop };
}
