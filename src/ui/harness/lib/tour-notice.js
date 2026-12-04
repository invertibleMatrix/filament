// @ts-check
// The ask to open the welcome tour at the sidebar's foot, the update's and the star's kind of card (the owner's of 12-05:
// it stays until someone presses Don't show again): shown while `ui.welcome.card` is on, read from the page's copy of
// the configuration, which Don't show again turns off for the data folder, in the app and a browser alike. Open opens
// it and leaves the card where it is. Never where the tour cannot open (a view-only device's page, a pane's
// own window, the chat alone another machine's desk shows): the page's `shows` says so.
import { h, setHtml } from "../../lib/dom.js";
import { ICONS } from "./icons.js";

/** The card's words. */
export const TOUR_NOTICE = Object.freeze({
  title: "The welcome tour",
  sub: "Set Filament up in a few minutes and see what it does. Every step can be skipped.",
});

/**
 * Whether the configuration asks for the card: the server's carries every default, on until Don't show again turns it
 * off; the page's copy before it is read (`{}`) asks for none, so a card let go never shows for a moment as a page opens.
 * @param {any} config
 */
export const tourCardShows = (config) => config?.ui?.welcome?.card === true;

/**
 * @param {{ shows: () => boolean, open: () => void, letGo: () => unknown }} o
 *   `shows`: whether it shows now (the configuration read asks for it, on a page the tour opens on); `open`: the tour
 *   opened; `letGo`: Don't show again, kept for the data folder
 * @returns {{ el: HTMLElement, paint: () => void }}  `paint`: drawn again as the configuration moves
 */
export function tourNotice({ shows, open, letGo }) {
  const el = /** @type {HTMLElement} */ (h("div", { class: "upd-notice is-available tour-notice", role: "status", "aria-live": "polite" }));
  /** Don't show again pressed: it shows no more on this page, whatever a read says before the write lands. */
  let gone = false;
  const paint = () => void (el.hidden = gone || !shows());
  const icon = h("span", { class: "upd-ic", "aria-hidden": "true" });
  setHtml(icon, ICONS.map);
  el.replaceChildren(
    icon,
    h("div", { class: "upd-body" },
      h("div", { class: "upd-title" }, TOUR_NOTICE.title),
      h("div", { class: "upd-sub" }, TOUR_NOTICE.sub),
      h("div", { class: "upd-acts" },
        h("button", { class: "primary sm upd-go", type: "button", title: "Open the welcome tour", "aria-label": "Open the welcome tour", onclick: () => open() }, "Open"),
        h("button", { class: "ghost sm upd-later", type: "button", title: "Settings › General's Open the tour, the command center and /welcome still open it", onclick: () => {
          gone = true;
          paint();
          void letGo();
        } }, "Don't show again"))),
  );
  paint();
  return { el, paint };
}
