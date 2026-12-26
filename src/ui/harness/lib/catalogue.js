// @ts-check
// The model picker's catalogue, kept fresh (HarnessV3 §15 item 93). What each model can do (its reasoning levels, fast mode and what it costs,
// its context windows) is tuned on Settings › Providers; a save there reaches the page as the bus's
// config-changed, and the keeper decides when that — or a tab coming back, or a copy simply growing old — re-reads.

import { holdJump } from "../settings/search.js";
import { routeFor } from "./router.js";

/**
 * With no model in it, the way to connect one (HarnessV3-Launch LD-D4): Settings › Providers, with Add a provider open.
 * @param {typeof import("../../lib/dom.js").h} mk @param {string} cls @param {any[]} words
 * @param {() => void} [onLeave]  what the link stands in closes
 */
export const connectLink = (mk, cls, words, onLeave = () => {}) =>
  mk("a", { class: cls, href: routeFor("settings", { section: "providers" }), onclick: () => { holdJump({ section: "providers", start: "add" }); onLeave(); } }, ...words);

/**
 * @param {{
 *   read: () => Promise<any>,
 *   paint: (catalogue: any) => void,
 *   before?: () => unknown,
 *   now?: () => number,
 *   wait?: number,
 * }} o `read` fetches the catalogue, `paint` shows it, `before` runs ahead of a refresh's read (its failure never keeps
 *   the read from happening), `wait` is the quiet time a burst of refreshes is folded into (ms). A read the server
 *   refused (a 4xx: a view-only device's page is refused the catalogue) is asked again by no age, only by a `refresh`.
 */
export function createCatalogueKeeper(o) {
  const now = o.now || Date.now;
  // A copy that never landed is as stale as it gets.
  let at = -Infinity;
  let seq = 0;
  /** The newest read was refused by the server's answer: one asked again is refused again. */
  let refused = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const load = () => {
    const n = ++seq;
    return o.read().then(
      (catalogue) => {
        // Two reads in flight answer in any order: only the newest is painted.
        if (n !== seq) return catalogue;
        refused = false;
        o.paint(catalogue);
        at = now();
        return catalogue;
      },
      (/** @type {any} */ e) => {
        if (n === seq) refused = Number(e?.status) >= 400 && Number(e?.status) < 500;
        throw e;
      },
    );
  };
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      Promise.resolve().then(() => o.before?.()).catch(() => {}).finally(() => load().catch(() => {}));
    }, o.wait ?? 400);
  };
  const olderThan = (/** @type {number} */ ms) => now() - at > ms;
  const refreshIfOlder = (/** @type {number} */ ms) => {
    if (!refused && olderThan(ms)) refresh();
  };
  return { load, refresh, olderThan, refreshIfOlder };
}
