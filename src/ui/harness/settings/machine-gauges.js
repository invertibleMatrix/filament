// @ts-check
// How loaded a machine is, on its card in Settings › Machines: the gauges the desktop app reads (`machineLoads`,
// desktop/lib/loads.js), set in their place as they move. The machines menu draws the same in its own page
// (desktop/rail-page.js `drawLoads`), a classic script that shares no module with this one.
import { h } from "../../lib/dom.js";

/** How often the app is asked while the page shows, as the machines menu asks. */
export const LOOK_MS = 3000;
/** How long figures kept while no gauge shows may still be shown, as the app keeps its own (desktop/lib/loads.js). */
export const NEW_MS = 10_000;

/**
 * @typedef {{ id: string, name: string, value: string, used: number | null, short: boolean, title: string }} Gauge
 * @typedef {{ system: string, gauges: Gauge[] | null, words: string }} LoadView  a machine's load as the app says it (desktop/lib/loads.js)
 */

/** The place of a machine's gauges on its card. @param {typeof h} m @param {string} id @param {LoadView | undefined} load */
export const gaugePlace = (m, id, load) => m("div", { class: "mnet-gauges", "data-load": id }, ...parts(m, load));

/** What stands in it: its gauges; else why there are none to have. @param {typeof h} m @param {LoadView | undefined} load */
const parts = (m, load) =>
  load?.gauges?.length
    ? load.gauges.map((g) => m("div", { class: `mnet-g${g.short ? " is-short" : ""}`, "data-gauge": g.id, role: "meter", title: g.title, "aria-label": g.title, "aria-valuenow": String(full(g)) },
        m("span", { class: "mnet-g-name" }, g.name), m("span", { class: "mnet-g-value" }, g.value), m("i", { class: "mnet-g-bar" }, m("i", { style: `width:${full(g)}%` }))))
    : load?.words ? [m("span", { class: "mnet-g-words" }, load.words)] : [];
/** @param {Gauge} g */
const full = (g) => Math.round(Math.max(0, Math.min(100, Number(g.used) || 0)));

/**
 * The gauges of every card on the page moved to what the machines say now; the same gauges stay the same elements, so
 * their bars glide. @param {ParentNode} page @param {Record<string, LoadView>} loads
 */
export function moveGauges(page, loads) {
  for (const place of /** @type {HTMLElement[]} */ (Array.from(page.querySelectorAll("[data-load]")))) {
    const load = loads[String(place.getAttribute("data-load"))];
    const had = Array.from(place.children);
    const gauges = load?.gauges ?? [];
    if (!gauges.length || had.length !== gauges.length || had.some((el, i) => el.getAttribute("data-gauge") !== gauges[i].id)) {
      place.replaceChildren(...parts(h, load));
      continue;
    }
    had.forEach((el, i) => {
      const g = gauges[i];
      el.classList.toggle("is-short", g.short);
      el.setAttribute("title", g.title);
      el.setAttribute("aria-label", g.title);
      el.setAttribute("aria-valuenow", String(full(g)));
      const [name, value, bar] = Array.from(el.children);
      name.textContent = g.name;
      value.textContent = g.value;
      /** @type {HTMLElement} */ (bar.children[0]).style.width = `${full(g)}%`;
    });
  }
}
