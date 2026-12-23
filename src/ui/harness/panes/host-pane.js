// @ts-check
// The tab a website fills in the right bar of the whole of Filament (docs/GUIDE.md, "Your website shows the chat"): an
// empty stage, named by the website's word (lib/visit.js `SITE_TAB`). The website lays its own page over it, so it is
// told where the stage stands in this frame, and what of Filament's own lies over it — a menu, a dialog, a tab being
// dragged —, by the Browser pane's rule (panes/browser.js `stageSeen`, `stagePlace`).
import { h } from "../../lib/dom.js";
import { COVERS, PLACE_MS, stagePlace, stageSeen } from "./browser.js";

/** The pane's id among the panes. */
export const SITE_PANE = "site";
/** Where a dragged tab would land, over the tiles (tile-drag.js), covers it too. */
const SITE_COVERS = `${COVERS}, .tile-drop:not(.hidden), .tile-ghost`;
/** The stage is followed each frame for this long after it last moved: a divider dragged, the bar folding. */
const MOVING_MS = 400;

/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */
/**
 * @typedef {{ shown: false } | ({ shown: true, covered: boolean, over: Rect[] } & Rect)} Slot
 *   the stage in this frame's own pixels; `over`: what lies over it, each cut to the stage; `covered`: something does
 */

/** @param {Rect} r @returns {Rect} */
const whole = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });

/** Where the stage stands. @param {any} stage @param {any} doc @returns {Slot} */
export function slotOf(stage, doc) {
  if (!stage?.isConnected || !stageSeen(stage, doc)) return { shown: false };
  const { rect, over, covered } = stagePlace(stage, doc, SITE_COVERS);
  const r = whole(rect);
  if (r.width < 8 || r.height < 8) return { shown: false };
  if (covered && !over.length) return { shown: true, ...r, covered, over: [r] };
  const cut = over.map(whole).map((o) => {
    const x = Math.max(o.x, r.x);
    const y = Math.max(o.y, r.y);
    return { x, y, width: Math.min(o.x + o.width, r.x + r.width) - x, height: Math.min(o.y + o.height, r.y + r.height) - y };
  });
  return { shown: true, ...r, covered, over: cut.filter((o) => o.width > 0 && o.height > 0) };
}

/**
 * The website's tab: `render` draws it for the panes, `check` looks where it stands once the frame is drawn, and `say`
 * hears each place, told again only as it moves (lib/site-talk.js `says`).
 * @param {{ say: (slot: Slot) => void, w?: any }} o
 */
export function createSitePane({ say, w = globalThis }) {
  const doc = w.document;
  /** @type {any} */
  let stage = null;
  let last = "";
  let movedAt = 0;
  /** @type {number} */
  let frame = 0;
  /** @type {any} */
  let timer = null;
  /** @type {any} */
  let sizes = null;
  const now = () => w.performance.now();
  const look = () => {
    frame = 0;
    const slot = slotOf(stage, doc);
    const key = JSON.stringify(slot);
    if (key !== last) {
      last = key;
      movedAt = now();
      say(slot);
    }
    if (now() - movedAt < MOVING_MS && slot.shown) check();
  };
  function check() {
    frame ||= w.requestAnimationFrame(look);
  }
  // A menu, a dialog or a tooltip is put at the body's end: seen before it is painted. What only turns visible is found
  // by the timer.
  const watch = () => {
    if (timer) return;
    timer = w.setInterval(() => { if (doc.visibilityState !== "hidden") check(); }, PLACE_MS);
    if (w.MutationObserver) new w.MutationObserver(check).observe(doc.body, { childList: true });
    if (w.ResizeObserver) sizes = new w.ResizeObserver(check);
  };
  return {
    /** @param {HTMLElement} body */
    render(body) {
      watch();
      if (stage) sizes?.unobserve(stage);
      const place = h("div", { class: "site-stage" });
      stage = place;
      body.replaceChildren(place);
      sizes?.observe(place);
      check();
    },
    check,
    /** The website asks anew, its page loaded again: the place is told whether it moved or not. */
    again() {
      last = "";
      check();
    },
  };
}
