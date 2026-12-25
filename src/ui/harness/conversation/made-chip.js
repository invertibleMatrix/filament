// @ts-check
// What a turn made, folded into one chip (the owner's of 12-08: "make it such that those are folded and user can expand
// and see"; "the streaming transcript in a full page is important the way it currently happens"). The artifacts its
// agent and its helpers published and the pictures they drew stand where each was made, and go up the page as the
// work goes on: in a turn the person did not watch, out of sight. "Made 2" stands at the far end of a settled turn's
// footer; pressed, it lists them: an artifact opens beside the chat, a picture comes into view, lit. Nothing is added to
// the transcript. What the whole chat made, its running turn too, is the line's over the box (seen-line.js).
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { menu } from "../lib/ui.js";
import { markOf, typeWord } from "../lib/artifacts.js";
import { chipActions } from "./tools/layout.js";

/**
 * A thing a turn made: an artifact, by its name, or a picture, by the card it stands on, found as it is picked (a turn
 * drawn anew draws its cards anew): the agent's own, by its call's id (`id`), or a helper's, under the card that
 * launched or asked the helper (`agent`, its id and exchange as that card names them).
 * @typedef {{ kind: "artifact", key: string, title: string, name: string, icon?: string, type?: string }
 *   | { kind: "picture", key: string, title: string, id: string, agent: string | null }} MadeItem
 */

/**
 * What a turn made, from what it draws: its segments' pictures and artifacts in the order made, then what its helpers
 * drew and published, by its calls that launched or asked one. An artifact published again in the turn is one thing,
 * named as it was last published.
 * @param {any[] | null | undefined} segments  the turn's, as the timeline lays them out (`kind`, `id`, and a picture's
 *   `title`, an artifact's `name`, `title`, `icon` and `type`)
 * @param {any[]} [calls]  the turn's calls: a helper's carries its `sub` (`agentId`, `exchange`)
 * @returns {MadeItem[]}
 */
export function madeItems(segments, calls = []) {
  /** @type {MadeItem[]} */
  const items = [];
  /** @type {Map<string, number>} each item's place by its key */
  const at = new Map();
  /** @param {MadeItem} item */
  const add = (item) => {
    const i = at.get(item.key);
    if (i == null) {
      at.set(item.key, items.length);
      items.push(item);
    } else items[i] = item;
  };
  /** @param {any} x */
  const artifact = (x) =>
    add({ kind: "artifact", key: `artifact:${x.name}`, title: String(x.title || x.name), name: String(x.name), ...(x.icon ? { icon: String(x.icon) } : {}), ...(x.type ? { type: String(x.type) } : {}) });
  for (const s of segments || []) {
    if (s?.kind === "visual" && s.id) add({ kind: "picture", key: `picture:${s.id}`, title: String(s.title || "A picture"), id: String(s.id), agent: null });
    else if (s?.kind === "artifact" && s.name) artifact(s);
  }
  for (const t of calls) {
    const id = t?.sub?.agentId;
    if (!id) continue;
    const exchange = Number(t.sub.exchange) || 0;
    const agent = `${id}:${exchange}`;
    for (const d of chipActions.drewOf?.(String(id), exchange)?.drew || []) add({ kind: "picture", key: `picture:${agent}:${d.id}`, title: String(d.title || "A picture"), id: String(d.id), agent });
    for (const m of chipActions.madeOf?.(String(id), exchange) || []) if (m?.name) artifact(m);
  }
  return items;
}

/**
 * The chip's words: "Made 2", and on hover what that is ("This turn made 1 artifact and 1 picture").
 * @param {MadeItem[]} items
 */
export function madeWords(items) {
  const artifacts = items.filter((x) => x.kind === "artifact").length;
  const pictures = items.length - artifacts;
  const what = [
    artifacts ? `${artifacts} artifact${artifacts === 1 ? "" : "s"}` : "",
    pictures ? `${pictures} picture${pictures === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" and ");
  return { text: `Made ${items.length}`, title: what ? `This turn made ${what}: press to list them` : "" };
}

/**
 * The list a press opens, as the page's menu takes it: each thing by its title, with what picking it does.
 * @param {MadeItem[]} items @param {(item: MadeItem) => void} onPick
 */
export function madeList(items, onPick) {
  return items.map((x) => ({
    key: x.key,
    label: x.title,
    icon: x.kind === "artifact" ? markOf(x.icon) : "palette",
    desc: x.kind === "artifact" ? `${x.type ? typeWord(x.type) : "Artifact"}: opens beside the chat` : x.agent ? "A helper's picture: its card comes into view" : "A picture: comes into view in the chat",
    onClick: () => onPick(x),
  }));
}

/**
 * The chip, hidden while the turn has made nothing. Its press reads what the turn made then and where a pick goes
 * (`open`): a chip kept on the page through a redraw lists what is made now, and a list opened for one turn picks for
 * that turn, whatever the chip says by then. `paintMadeChip` says its words anew in place.
 * @param {() => { items: MadeItem[], pick: (item: MadeItem) => void }} open
 * @returns {HTMLElement}
 */
export function madeChip(open) {
  const el = h("button", {
    class: "made-chip hidden", type: "button", "data-key": "made", "aria-haspopup": "menu",
    onclick: (/** @type {MouseEvent} */ e) => {
      // In a footer: the press opens the list and nothing under it.
      e.preventDefault();
      e.stopPropagation();
      const { items, pick } = open();
      if (items.length) menu(madeList(items, pick), { anchor: /** @type {HTMLElement} */ (e.currentTarget), side: "top", align: "start", width: 300 });
    },
  },
    h("span", { class: "made-chip-ic", "aria-hidden": "true", html: ICONS.sparkles }),
    h("span", { class: "made-chip-words" }),
    h("span", { class: "made-chip-chev", "aria-hidden": "true", html: ICONS.chevronRight }));
  paintMadeChip(el, open().items);
  return el;
}

/**
 * The chip's words said anew in place: hidden while nothing is made. @param {Element} el @param {MadeItem[]} items
 */
export function paintMadeChip(el, items) {
  const w = madeWords(items);
  el.classList.toggle("hidden", !items.length);
  const words = el.querySelector(".made-chip-words");
  if (words && words.textContent !== w.text) words.textContent = w.text;
  if (el.getAttribute("title") !== w.title) {
    el.setAttribute("title", w.title);
    el.setAttribute("aria-label", w.title || w.text);
  }
}
