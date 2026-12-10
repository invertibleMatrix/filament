// @ts-check
// What a page holds that leaving it would throw away — a skill's SKILL.md being written (library/skill-page.js) —: the
// page holds it here while it is unsaved, and the harness asks before a new route replaces the page (app.js's
// hashchange, `routeMayApply`) or the window goes (its beforeunload, `leaveHeld`; the desktop app asks that as a browser
// does, desktop/main.js). Each holder asks in its own words, on its page, which stays until it is answered.

/**
 * Unsaved work a page holds: `holds`, whether it does now; `ask`, its question, answered true once it may go; `page`,
 * the page that holds it — once that has left the document its hold goes with it, let go or not.
 * @typedef {{ holds: () => boolean, ask: () => Promise<boolean>, page?: { isConnected?: boolean } }} Held
 */

/** @type {Set<Held>} */
const held = new Set();

/** The holders whose page still stands; one whose page has gone is let go (the review of 12-10: each Edit left one). */
function standing() {
  for (const h of [...held]) if (h.page?.isConnected === false) held.delete(h);
  return [...held];
}

/** A page's unsaved work, held until the function it returns lets it go. @param {Held} h @returns {() => void} */
export function holdLeave(h) {
  held.add(h);
  return () => void held.delete(h);
}

/** Whether a page holds unsaved work now. */
export function leaveHeld() {
  return standing().some((h) => h.holds());
}

/** Each holder that holds asked in turn: true once every one has let its work go, false at the first that keeps it. */
export async function mayLeave() {
  for (const h of standing()) if (h.holds() && !(await h.ask())) return false;
  return true;
}

/**
 * An act that goes from the page shown without a route of its own first — a chat opened from the left bar or a skill's
 * page over the Library, which then leaves for it (app.js `leaveScreen`) —: done once the page's held work is let go,
 * its holders asked first; nothing is done while one keeps it (the review of 12-10: the chat underneath switched, and
 * Keep editing put the address alone back). Done at once where nothing is held. → whether it was done.
 * @param {() => unknown} act
 */
export async function leaving(act) {
  if (leaveHeld() && !(await mayLeave())) return false;
  act();
  return true;
}

/**
 * How a same-document navigation came, as the window's Navigation API says it as it begins (where the browser has it):
 * `push` (a link, an address set), `replace`, or `traverse` (Back and Forward), with how many entries a traversal went,
 * and where to. A hashchange says neither.
 * @typedef {{ type: string, steps: number, url: string }} NavHow
 */

/** The last one begun. @type {NavHow | null} */
let last = null;
const nav = /** @type {any} */ (globalThis).navigation;
if (nav && typeof nav.addEventListener === "function")
  nav.addEventListener("navigate", (/** @type {any} */ e) => {
    const steps = e.navigationType === "traverse" ? Number(e.destination?.index) - Number(nav.currentEntry?.index) : 0;
    last = { type: String(e.navigationType || ""), steps: Number.isFinite(steps) ? steps : 0, url: String(e.destination?.url || "") };
  });

/** The page's own address, which the guard went back to: the hashchange that brings it is the guard's, heard once. @type {string | null} */
let undoing = null;

/**
 * A new route, as the window's hashchange says it: where a page holds unsaved work, the route is undone the way it
 * came — a new entry stepped back from, Back and Forward stepped again the other way, a replaced one put back — its
 * holders are asked, and the route is taken again the same way once they let go; a newer route asked meanwhile answers
 * the question before it, as the page's own does. The tab's history stays as it was, every entry where it stood (the
 * review of 12-10: the page's address put over the entry Back went to rewrote it, and Discard then pushed a copy). A
 * browser that does not say how puts the page's address back over the entry shown. → whether the route applies now.
 * @param {{ oldURL: string, newURL: string }} e
 * @param {{ replace?: (url: string) => void, go?: (hash: string) => void, step?: (n: number) => void, swap?: (url: string) => void,
 *   how?: () => NavHow | null }} [io]  `replace`: the address put back without a route (history.replaceState); `go`: a
 *   route pushed (location.hash); `step`: entries traversed (history.go); `swap`: the entry shown replaced by a route
 *   (location.replace); `how`: how the navigation came (the Navigation API's word, where it is this one's)
 */
export function routeMayApply(e, io = {}) {
  if (undoing !== null && e.newURL === undoing) {
    undoing = null;
    return false;
  }
  if (!leaveHeld()) return true;
  const replace = io.replace || ((url) => history.replaceState(history.state, "", url));
  const go = io.go || ((hash) => { location.hash = hash; });
  const step = io.step || ((n) => history.go(n));
  const swap = io.swap || ((url) => location.replace(url));
  const how = io.how ? io.how() : last && last.url === e.newURL ? last : null;
  const hash = new URL(e.newURL).hash || "#";
  /** The route taken again once the holders let go. @type {() => void} */
  let again;
  if (how?.type === "traverse" && how.steps) {
    undoing = e.oldURL;
    step(-how.steps);
    again = () => step(how.steps);
  } else if (how?.type === "push") {
    undoing = e.oldURL;
    step(-1);
    again = () => go(hash);
  } else {
    replace(e.oldURL);
    again = how?.type === "replace" ? () => swap(e.newURL) : () => go(hash);
  }
  void mayLeave().then((ok) => {
    if (ok) again();
  });
  return false;
}
