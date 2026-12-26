// @ts-check
// The top bar as its room runs out (the owner's of 12-26: "take a look at Top bar and see if we could improve anything"):
// what it holds stands on one row at every width with nothing cut off at an edge, and gives way one step at a time by the
// room there really is — not at widths written down beforehand, which a third pane button, a machine's name or a flow's
// line outgrew. First what ⋯ holds instead: Help, Open in, Layout. Then words whose glyph stays, their tooltip saying
// them: the linked chat's, the names of the pane buttons out of ⋯ for their work, the other panes' names, the project's,
// the tabs' not shown, the machine's, the shown tab's. Then the buttons of the panes at rest, into ⋯ too. The chat's name
// is cut under `KEEP.title` once none of that is left to give. What gave way comes back in the other order as the room
// does. Beside panes that stand docked, the bar's right half is as wide as they
// are, and each half is fitted on its own: room short over the panes takes nothing from the chat's side. The composer's
// rows are fitted the same way (composer/bar-fit.js); harness.css and views/views.css say what each fold hides.
import { refit, settleFolds } from "./composer/bar-fit.js";

/** The folds of the bar's right half, over the panes, in the order they go: each a class on the bar, `fold-<name>`. */
export const RIGHT_FOLDS = Object.freeze(["help", "editor", "layout", "out", "names", "machine", "rest"]);
/** The folds of its left half, over the chat. */
export const LEFT_FOLDS = Object.freeze(["linked", "project", "tabs", "alltabs"]);
/** Both, where the two halves share the bar's width. */
export const BAR_FOLDS = Object.freeze(["help", "editor", "layout", "linked", "out", "names", "project", "tabs", "machine", "alltabs", "rest"]);

/**
 * The least each cut name keeps, px: the chat's title, the project's leaf, the linked chat's words. `roomy` is the title's
 * while Help or Open in still stands in the bar: those two go into ⋯ before the title is cut that short.
 */
export const KEEP = Object.freeze({ title: 140, roomy: 220, project: 56, linked: 90 });

/** Whether a name is cut under what it keeps: `keep` px, or its whole self where it is shorter; one hidden is not. @param {any} el @param {number} keep */
const isCut = (el, keep) => !!el && el.clientWidth + 1 < Math.min(el.scrollWidth, keep);

/** Whether a half's parts all end inside it; one not laid out holds. @param {any} half */
export function inside(half) {
  const room = half?.getBoundingClientRect?.();
  if (!room?.width) return true;
  const pad = parseFloat(globalThis.getComputedStyle?.(half)?.paddingRight || "") || 0;
  for (const part of Array.from(half.children)) {
    const box = /** @type {any} */ (part).getBoundingClientRect();
    if (box.width && box.right > room.right - pad + 1) return false;
  }
  return true;
}

/**
 * The crumb in the left bar's top row, while that bar shows: the project's name gives way whole, its glyph and its card
 * left, before the chat's name is cut a letter — the list under it names the project, and a row that narrow cut both.
 * @param {any} crumb @param {any} title @param {() => boolean} there  whether it stands in that row now
 * @param {import("./composer/bar-fit.js").FitIO} [io]
 * @returns {{ fit: () => void, stop: () => void }}
 */
export function fitCrumb(crumb, title, there, io = {}) {
  let folds = 0;
  const set = (/** @type {number} */ n) => crumb.classList.toggle("fold-project", n > 0);
  const fit = () => {
    if (there()) folds = settleFolds(folds, 1, set, () => !isCut(title, Infinity)).n;
    else if (folds) set((folds = 0));
  };
  // A new name can take the very width the last one had, cut or not: its words changing always ask for a fit.
  const stop = refit(crumb, Array.from(crumb.children), fit, () => true, io);
  return { fit, stop };
}

/**
 * @param {{ bar: any, left: any, right: any, title: any, project: any, linked: any, parts: any[] }} o  the bar and its two
 *   halves; the names it may cut; `parts`: every part whose size moves what fits
 * @param {{ docked: () => boolean, narrow: () => boolean }} at  whether the panes stand docked, the right half theirs in
 *   width; and whether the page lays out narrow, where the bar holds a name and ⋮ alone and nothing folds
 * @param {import("./composer/bar-fit.js").FitIO} [io]
 * @returns {{ fit: () => void, folded: (name: string) => boolean, stop: () => void }}
 */
export function fitHeader(o, at, io = {}) {
  const has = (/** @type {string} */ f) => o.bar.classList.contains(`fold-${f}`);
  /** @param {readonly string[]} order */
  const setOf = (order) => (/** @type {number} */ n) => order.forEach((f, i) => o.bar.classList.toggle(`fold-${f}`, i < n));
  const rightHolds = () => inside(o.right);
  /** The left half holds its parts, each name as long as it keeps; the crumb may stand in the sidebar's row instead. */
  const leftHolds = () => {
    if (!inside(o.left)) return false;
    if (isCut(o.linked, KEEP.linked)) return false;
    if (!o.bar.contains(o.title)) return true;
    const roomy = !at.docked() && !(has("help") && has("editor"));
    return !isCut(o.title, roomy ? KEEP.roomy : KEEP.title) && !isCut(o.project, KEEP.project);
  };
  let was = "";
  /** The folds each row stands at. */
  const stands = { left: 0, right: 0, both: 0 };
  const fit = () => {
    const mode = at.narrow() ? "narrow" : at.docked() ? "docked" : "one";
    if (mode !== was) {
      was = mode;
      Object.assign(stands, { left: 0, right: 0, both: 0 });
      setOf(BAR_FOLDS)(0);
    }
    if (mode === "docked") {
      stands.right = settleFolds(stands.right, RIGHT_FOLDS.length, setOf(RIGHT_FOLDS), rightHolds).n;
      stands.left = settleFolds(stands.left, LEFT_FOLDS.length, setOf(LEFT_FOLDS), leftHolds).n;
    } else if (mode === "one") {
      stands.both = settleFolds(stands.both, BAR_FOLDS.length, setOf(BAR_FOLDS), () => rightHolds() && leftHolds()).n;
    }
  };
  const stop = refit(o.bar, o.parts, fit, () => true, io);
  fit();
  return { fit, folded: has, stop };
}
