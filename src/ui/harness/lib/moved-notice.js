// @ts-check
// The cards at the sidebar's foot that each say once what an update moved: the update's and the tour's kind of card,
// one for each kind `MOVED_NOTICES` lists, shown while its `ui.notices.<key>` holds lines — what the move handed it
// (app/teams-moved.js `teamsNotice`: each team of yours now an orchestrator in Library › Agents, the chats teams led on
// their orchestrators; app/cursor-moved.js `cursorNotice`: your Cursor connection, chats and agents on Grok Build /
// Cursor; and what could not move), read from the page's copy of the configuration. Its button opens the page the move
// names and leaves the card where it is; Don't show again empties its lines for the data folder.
import { h, setHtml } from "../../lib/dom.js";
import { ICONS } from "./icons.js";
import { AGENTS_PAGE } from "../../lib/agents-page.js";

/**
 * @typedef {{ key: "teamsMoved" | "cursorMoved", title: string, icon: string, page: string, stays: string }} MovedKind
 *   `key`: its lines' field under `ui.notices`; `page`: the page its Open opens; `stays`: Don't show again's hint
 */

/** @type {readonly MovedKind[]} the moves the left bar can say, in the order their cards stand */
export const MOVED_NOTICES = Object.freeze([
  { key: "teamsMoved", title: "Teams became orchestrators", icon: "crown", page: AGENTS_PAGE, stays: `Your orchestrators stay in ${AGENTS_PAGE}` },
  { key: "cursorMoved", title: "Cursor became Grok Build / Cursor", icon: "terminal", page: "Settings › Coding agents", stays: "Grok Build / Cursor stays in Settings › Coding agents" },
]);

/** How many of its lines a card shows before saying how many more. */
const SHOWN = 3;

/**
 * The lines the configuration holds for a kind's card: none before it is read, so a card let go never shows for a moment.
 * @param {any} config @param {MovedKind["key"]} key @returns {string[]}
 */
export const movedLines = (config, key) => {
  const lines = config?.ui?.notices?.[key];
  return Array.isArray(lines) ? lines.map(String).filter(Boolean) : [];
};

/**
 * @param {{ kind: MovedKind, lines: () => string[], open: () => void, letGo: () => unknown }} o
 *   `lines`: what it says now (none: it is hidden); `open`: its page opened; `letGo`: Don't show again, kept for the
 *   data folder
 * @returns {{ el: HTMLElement, paint: () => void }}  `paint`: drawn again as the configuration moves
 */
export function movedNotice({ kind, lines, open, letGo }) {
  const el = /** @type {HTMLElement} */ (h("div", { class: "upd-notice is-available moved-notice", role: "status", "aria-live": "polite" }));
  /** Don't show again pressed: it shows no more on this page, whatever a read says before the write lands. */
  let gone = false;
  const icon = h("span", { class: "upd-ic", "aria-hidden": "true" });
  setHtml(icon, ICONS[kind.icon] || ICONS.crown);
  const sub = h("div", { class: "upd-sub" });
  el.replaceChildren(
    icon,
    h("div", { class: "upd-body" },
      h("div", { class: "upd-title" }, kind.title),
      sub,
      h("div", { class: "upd-acts" },
        h("button", { class: "primary sm upd-go", type: "button", title: `Open ${kind.page}`, "aria-label": `Open ${kind.page}`, onclick: () => open() }, "Open"),
        h("button", { class: "ghost sm upd-later", type: "button", title: kind.stays, onclick: () => {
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
