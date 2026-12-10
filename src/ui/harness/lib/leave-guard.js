// @ts-check
// What a page holds that leaving it would throw away — a skill's SKILL.md being written (library/skill-page.js) —: the
// page holds it here while it is unsaved, and the harness asks before a new route replaces the page (app.js's
// hashchange, `routeMayApply`) or the window goes (its beforeunload, `leaveHeld`; the desktop app asks that as a browser
// does, desktop/main.js). Each holder asks in its own words, on its page, which stays until it is answered.

/**
 * Unsaved work a page holds: `holds`, whether it does now; `ask`, its question, answered true once it may go.
 * @typedef {{ holds: () => boolean, ask: () => Promise<boolean> }} Held
 */

/** @type {Set<Held>} */
const held = new Set();

/** A page's unsaved work, held until the function it returns lets it go. @param {Held} h @returns {() => void} */
export function holdLeave(h) {
  held.add(h);
  return () => void held.delete(h);
}

/** Whether a page holds unsaved work now. */
export function leaveHeld() {
  return [...held].some((h) => h.holds());
}

/** Each holder that holds asked in turn: true once every one has let its work go, false at the first that keeps it. */
export async function mayLeave() {
  for (const h of [...held]) if (h.holds() && !(await h.ask())) return false;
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
 * A new route, as the window's hashchange says it: where a page holds unsaved work, the address is put back to the page
 * still shown, its holders are asked, and the route is taken again once they let go — a newer route asked meanwhile
 * answers the question before it, as the page's own does. → whether the route applies now.
 * @param {{ oldURL: string, newURL: string }} e
 * @param {{ replace?: (url: string) => void, go?: (hash: string) => void }} [io]  `replace`: the address put back without a
 *   route (history.replaceState); `go`: the route taken again (location.hash)
 */
export function routeMayApply(e, io = {}) {
  if (!leaveHeld()) return true;
  const replace = io.replace || ((url) => history.replaceState(history.state, "", url));
  const go = io.go || ((hash) => { location.hash = hash; });
  replace(e.oldURL);
  void mayLeave().then((ok) => {
    if (ok) go(new URL(e.newURL).hash || "#");
  });
  return false;
}
