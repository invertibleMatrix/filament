// @ts-check
// The card at the sidebar's foot that says once what the update that made Teams orchestrators moved (the plan's p8): the
// update's and the tour's kind of card, shown while `ui.notices.teamsMoved` holds lines — what app/teams-moved.js
// `teamsNotice` handed it: each team of yours now an orchestrator in Library › Agents, the chats teams led on their
// orchestrators, and what could not move —, read from the page's copy of the configuration. Its button opens
// Library › Agents and leaves the card where it is; Don't show again empties the lines for the data folder.
import { h, setHtml } from "../../lib/dom.js";
import { ICONS } from "./icons.js";
import { AGENTS_PAGE } from "../../lib/agents-page.js";

/** The card's title. */
export const MOVED_TITLE = "Teams became orchestrators";
/** How many of its lines the card shows before saying how many more. */
const SHOWN = 3;

/**
 * The lines the configuration holds for the card: none before it is read, so a card let go never shows for a moment.
 * @param {any} config @returns {string[]}
 */
export const movedLines = (config) => {
  const lines = config?.ui?.notices?.teamsMoved;
  return Array.isArray(lines) ? lines.map(String).filter(Boolean) : [];
};

/**
 * @param {{ lines: () => string[], open: () => void, letGo: () => unknown }} o
 *   `lines`: what it says now (none: it is hidden); `open`: Library › Agents opened; `letGo`: Don't show again, kept for
 *   the data folder
 * @returns {{ el: HTMLElement, paint: () => void }}  `paint`: drawn again as the configuration moves
 */
export function movedNotice({ lines, open, letGo }) {
  const el = /** @type {HTMLElement} */ (h("div", { class: "upd-notice is-available moved-notice", role: "status", "aria-live": "polite" }));
  /** Don't show again pressed: it shows no more on this page, whatever a read says before the write lands. */
  let gone = false;
  const icon = h("span", { class: "upd-ic", "aria-hidden": "true" });
  setHtml(icon, ICONS.crown);
  const sub = h("div", { class: "upd-sub" });
  el.replaceChildren(
    icon,
    h("div", { class: "upd-body" },
      h("div", { class: "upd-title" }, MOVED_TITLE),
      sub,
      h("div", { class: "upd-acts" },
        h("button", { class: "primary sm upd-go", type: "button", title: `Open ${AGENTS_PAGE}`, "aria-label": `Open ${AGENTS_PAGE}`, onclick: () => open() }, "Open"),
        h("button", { class: "ghost sm upd-later", type: "button", title: `Your orchestrators stay in ${AGENTS_PAGE}`, onclick: () => {
          gone = true;
          paint();
          void letGo();
        } }, "Don't show again"))),
  );
  function paint() {
    const said = lines();
    el.hidden = gone || !said.length;
    if (el.hidden) return;
    const more = said.length - SHOWN;
    sub.replaceChildren(...said.slice(0, SHOWN).map((line) => h("div", {}, line)), ...(more > 0 ? [h("div", {}, `and ${more} more`)] : []));
    el.title = said.join("\n");
  }
  paint();
  return { el, paint };
}
