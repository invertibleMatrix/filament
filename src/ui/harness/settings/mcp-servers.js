// @ts-check
// Library › Connectors (HarnessV4_Settings_Plan HS-1; Settings › MCP servers until the owner's word of 10-26), the
// Connectors tab of Library › Plugins & Connectors since the owner's of 11-09 (library/plugins.js): tools from other
// programs, for every engine a chat runs on — your MCP servers, and the ones your plugins bring where they are on. Show
// for (lib/show-for.js, Product's redesign of 12-10) picks the place the list shows — All chats, a Space of yours or a
// project —, a view: each row's Where button says where it is on and switches it at any place. Beside it the count
// line ("6 connectors · 1 needs you · 2 not working", or how many are on at the place shown); under it, for a place,
// the strip says what it changed of what it gets, with Undo <place>'s changes…. The list is that place's
// (lib/mcp-list.js), the same part a chat's own settings show, here with Add and Import on the page's title row and the
// first visit's block where you have none. Built with an injected `h`, `api`, menu and the list's own parts, so it
// runs on the fake DOM.
import { h } from "../../lib/dom.js";
import { countWords, createMcpList } from "../lib/mcp-list.js";
import { showFor } from "../lib/show-for.js";
import { openEventAccess } from "./mcp-events.js";

/** "a", "a and b", "a, b and c". @param {readonly string[]} xs */
const joined = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/**
 * What the place shown changed of what it gets, in the strip's quiet words (Product's redesign of 12-10): "2 connectors
 * added for it and 1 switched off.", or that it changed nothing yet.
 * @param {any[]} rows @param {string} at  the place's layer
 */
export function changesWords(rows, at) {
  const theirs = rows.filter((r) => !r.own && !r.orphan);
  const added = rows.filter((r) => r.own && !r.orphan).length;
  const off = theirs.filter((r) => r.switchedHere && !r.on).length;
  const on = theirs.filter((r) => r.switchedHere && r.on).length;
  const picked = theirs.filter((r) => !r.switchedHere && (r.pickedHere || r.loadHere || r.noteAt === at)).length;
  const left = rows.filter((r) => r.orphan).length;
  const parts = [
    added ? `${added} connector${added === 1 ? "" : "s"} added for it` : "",
    off ? `${off} switched off` : "",
    on ? `${on} switched on` : "",
    picked ? `${picked} with settings of its own` : "",
    left ? `${left} switch${left === 1 ? "" : "es"} left from a connector removed beneath` : "",
  ].filter(Boolean);
  return parts.length ? `${joined(parts)}.` : "Nothing changed for it yet.";
}

/**
 * @param {HTMLElement} body
 * @param {{ onToast?: (msg: string, kind?: string) => void, start?: string | null, finish?: { plugin: string, title: string } | null,
 *   openPlugin?: (id: string) => void, onRows?: (rows: any[], held: any[]) => void, onList?: () => void, setUp?: (place: string, plugin: string, title: string) => void }} [cb]
 *   `start`: "project:<id>" opens the page on that project (a Space's Connectors and Project settings), else on All
 *   chats; `finish`: a plugin just installed or turned on there, whose setup — a sign-in, a test — opens over its list;
 *   `openPlugin`, `onRows`: the list's (lib/mcp-list.js) — a plugin's sheet from its server's row, the rows as drawn;
 *   `onList`: another place's list is drawn (the page's Add says its place); `setUp`: the page's way to a plugin's setup,
 *   which Add connector's Add… goes on to once its plugin is installed
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, menu?: any, list?: Parameters<typeof createMcpList>[1], events?: Parameters<typeof openEventAccess>[1] }} [io]
 * @returns {{ refresh: () => void, list: () => ReturnType<typeof createMcpList> | null }}  `refresh`: the list of the
 *   place shown, read again (a plugin turned on or off beside it); `list`: that list, its Add and Import
 */
export function renderMcpServers(body, cb = {}, io = {}) {
  const m = io.h || h;
  const host = m("div", { class: "mcps-host" });
  const count = m("span", { class: "lib-count" });
  /** The setup to open, once, on the list of the place it was turned on for. */
  let finish = cb.finish || null;
  /** Add connector's catalogue to open again, once, on the place its For ▾ moved the page to, with its search. @type {{ scope: string, q: string } | null} */
  let reopen = null;
  /** The list of the place shown now. @type {ReturnType<typeof createMcpList> | null} */
  let list = null;
  /** For ▾ in Add connector's head: the page shows that place, and its catalogue opens there. @param {string} scope @param {string} q */
  const movePlace = (scope, q) => {
    reopen = { scope, q };
    void lens.start(scope === "all" ? null : scope.slice("project:".length));
  };
  const lens = showFor({
    gets: "your connectors",
    onToast: cb.onToast,
    onPick: (scope, place) => {
      const mine = finish && scope === (cb.start || "all") ? finish : null;
      if (mine) finish = null;
      const again = reopen?.scope === scope ? reopen : null;
      reopen = null;
      count.replaceChildren();
      const made = createMcpList({
        scope, at: scope === "all" ? "global" : "project", onToast: cb.onToast, imports: true, pluginsPage: true, addAbove: true, whereButtons: true, welcome: true,
        ...(mine ? { finish: mine } : {}), ...(again ? { adding: { q: again.q } } : {}), ...(cb.openPlugin ? { openPlugin: cb.openPlugin } : {}),
        movePlace, ...(cb.setUp ? { setUp: cb.setUp } : {}),
        showPlace: (at) => void lens.start(at.slice("project:".length)),
        onRows: (rows, held) => {
          if (list !== made) return;
          paintCount(rows, place?.name || null, held.length);
          if (place) paintStrip(rows, place.name);
          cb.onRows?.(rows, held);
        },
      }, io.list);
      list = made;
      host.replaceChildren(made.el);
      cb.onList?.();
    },
  }, io);

  /** The count line beside Show for. @param {any[]} rows @param {string | null} place @param {number} apart */
  function paintCount(rows, place, apart) {
    const parts = countWords(rows, place, Date.now(), apart);
    count.replaceChildren(...parts.flatMap((p, i) => [...(i ? [" · "] : []), p.cls ? m("span", { class: `is-${p.cls}` }, p.text) : p.text]));
  }
  /**
   * The strip's words for the place shown, and Undo <place>'s changes… where it holds a word of its own: its servers
   * and every switch it set, taken away after asking (the list's `reset`).
   * @param {any[]} rows @param {string} place
   */
  function paintStrip(rows, place) {
    const held = !!list?.data()?.held;
    const possessive = /s$/.test(place) ? `${place}'` : `${place}'s`;
    lens.say(changesWords(rows, "project"), held ? [m("button", { class: "lib-strip-back", type: "button", "data-writes": "", onclick: () => void list?.reset() }, `Undo ${possessive} changes…`)] : []);
  }

  const access = m("button", { type: "button", class: "lib-strip-back", "data-writes": "",
    onclick: () => openEventAccess(lens.picked(), { h: m, api: io.api, ...io.events }) }, "Event access…");
  body.replaceChildren(m("div", { class: "lib-toolbar mcps-toolbar" }, lens.el, m("span", { class: "lib-gap" }), count, access), lens.strip, host);
  lens.start(/^project:/.test(String(cb.start || "")) ? String(cb.start).slice("project:".length) : null);
  return { refresh: () => void list?.refresh(), list: () => list };
}
