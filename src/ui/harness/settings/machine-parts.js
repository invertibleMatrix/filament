// @ts-check
// The parts Settings › Machines' details are made of: a section's title, a card of rows, a row with its words and what
// it ends with, one that opens for more, a name with its value, a line said quietly, a banner, a text with its Copy.
import { ICONS } from "../lib/icons.js";
import { pill, switchRow } from "../lib/parts.js";

/** @typedef {typeof import("../../lib/dom.js").h} H */

/** @param {H} m @param {keyof typeof ICONS} name */
const mark = (m, name) => m("span", { class: "mch-ic", "aria-hidden": "true", html: ICONS[name] });
/** A row's words: its label, and a quiet line under it. @param {H} m @param {any} label @param {any} [sub] @param {boolean} [warn] */
const said = (m, label, sub, warn = false) => m("span", { class: "pt-grow" }, m("span", { class: "mch-l" }, label), sub ? m("span", { class: `pt-d${warn ? " is-warn" : ""}` }, sub) : null);

/** @param {H} m @param {string} title */
export const sec = (m, title) => m("h3", { class: "mch-sec" }, title);
/** Rows in one inset list. @param {H} m @param {...any} rows */
export const card = (m, ...rows) => m("div", { class: "mch-card" }, ...rows.flat());

/**
 * A row: its icon, its words, and what it ends with. `wide`: what it holds in place of words. `path`: the setting it is,
 * which Settings search finds it by.
 * @param {H} m @param {{ label?: any, sub?: any, end?: any, wide?: any[], icon?: keyof typeof ICONS, title?: string, cls?: string, path?: string, warn?: boolean }} o
 */
export const row = (m, o) =>
  m("div", { class: ["mch-r", o.cls].filter(Boolean).join(" "), ...(o.title ? { title: o.title } : {}), ...(o.path ? { "data-path": o.path } : {}) },
    o.icon ? mark(m, o.icon) : null, o.wide ? m("div", { class: "pt-grow" }, ...o.wide) : said(m, o.label, o.sub, o.warn), ...[o.end].flat());

/** A row that switches one thing, said by `name`, which tells whose it is. @param {H} m @param {Omit<Parameters<typeof switchRow>[1], "label"> & { label: string, name: string }} o */
export const switched = (m, o) => switchRow(m, { ...o, label: m("span", { class: "mch-l" }, o.label) });

/**
 * A row that opens for more under it, by a press on its words; what it ends with is a control of its own.
 * @param {H} m @param {{ label: any, sub?: any, warn?: boolean, end?: any, icon?: keyof typeof ICONS, path?: string, open: boolean, toggle: () => void, more: () => any[] }} o
 */
export const fold = (m, o) => [
  m("div", { class: "mch-r is-fold", ...(o.path ? { "data-path": o.path } : {}) },
    m("button", { class: "mch-fold", type: "button", "aria-expanded": String(o.open), onclick: o.toggle }, o.icon ? mark(m, o.icon) : null, said(m, o.label, o.sub, o.warn), m("span", { class: "mch-chev", "aria-hidden": "true", html: ICONS.chevronRight })),
    ...[o.end].flat()),
  o.open ? m("div", { class: "mch-more" }, ...o.more()) : null,
];

/** A row that is one press, whole. @param {H} m @param {string} label @param {string} sub @param {() => void} press @param {{ icon?: keyof typeof ICONS }} [o] */
export const go = (m, label, sub, press, o = {}) =>
  m("button", { class: "mch-r is-go", type: "button", onclick: press }, o.icon ? m("span", { class: "mch-tile", "aria-hidden": "true", html: ICONS[o.icon] }) : null, said(m, label, sub), m("span", { class: "mch-chev", "aria-hidden": "true", html: ICONS.chevronRight }));

/** A name and its value under a row that opened. @param {H} m @param {string} name @param {any} value @param {{ end?: any, path?: string, title?: string }} [o] */
export const kv = (m, name, value, o = {}) =>
  m("div", { class: "mch-kv", ...(o.path ? { "data-path": o.path } : {}), ...(o.title ? { title: o.title } : {}) }, m("span", { class: "mch-k mch-l" }, name), m("div", { class: "pt-grow" }, ...[value].flat()), ...[o.end].flat());

/** A line said quietly among the rows. @param {H} m @param {any} words @param {any} [end] @param {string} [cls]  "is-warn" */
export const note = (m, words, end = null, cls = "") => m("div", { class: "mch-r" }, m("span", { class: `pt-grow pt-d${cls ? ` ${cls}` : ""}` }, words), ...[end].flat());

/** What the person is to know first, over the details, with what mends it. @param {H} m @param {any} words @param {any} [end] @param {boolean} [offer]  an offer, no trouble */
export const banner = (m, words, end = null, offer = false) =>
  m("div", { class: `mch-banner${offer ? " is-offer" : ""}`, role: "note" }, offer ? null : mark(m, "warning"), m("span", { class: "pt-grow" }, words), ...[end].flat());

/** Text with its Copy; `whole` where it is there to be compared, and none of it is cut. @param {H} m @param {string} text @param {string} what  as a sentence names it: "the link" @param {import("../lib/clipboard.js").Copier} copy @param {boolean} [whole] */
export const copyable = (m, text, what, copy, whole = false) =>
  m("div", { class: `mch-copy${whole ? " is-whole" : ""}` }, m("code", { class: "cset-code" }, text),
    m("button", { class: "pt-x", type: "button", title: `Copy ${what}`, "aria-label": `Copy ${what}`, html: ICONS.copy, onclick: (/** @type {Event} */ e) => void copy(text, { what, el: /** @type {Element} */ (e.currentTarget), instead: "select it instead" }) }));

/** What a detail is of: its mark, its name, how it is, and a press. @param {H} m @param {{ icon: keyof typeof ICONS, name: string, me?: boolean, dot?: string, words: string, end?: any }} o */
export const head = (m, o) =>
  m("div", { class: "mch-hd" }, m("span", { class: `mch-tile is-big${o.me ? " is-me" : ""}`, "aria-hidden": "true", html: ICONS[o.icon] }),
    m("div", { class: "pt-grow" }, m("h2", {}, o.name), m("p", {}, o.dot ? m("i", { class: `mch-dot is-${o.dot}`, "aria-hidden": "true" }) : null, m("span", {}, o.words))), ...[o.end].flat());

/** A sheet's head: its title and Close. @param {H} m @param {string} title @param {() => void} close */
export const sheetHead = (m, title, close) => m("div", { class: "mch-sheet-head" }, m("h2", {}, title), m("button", { class: "pt-x", type: "button", "aria-label": "Close", html: ICONS.x, onclick: close }));

/** The presses under a detail; what is falsy is left out. @param {H} m @param {...any} acts */
export const foot = (m, ...acts) => (acts.flat().some(Boolean) ? m("div", { class: "mch-foot" }, ...acts.flat()) : null);
/** One of them; `red` where it ends something. @param {H} m @param {string} text @param {() => void} act @param {{ red?: boolean, bare?: boolean, label?: string, disabled?: boolean, title?: string, act?: string }} [o] */
export const press = (m, text, act, o = {}) => pill(m, text, act, { class: o.red ? "is-red" : o.bare ? "is-ghost" : "", label: o.label, disabled: o.disabled, title: o.title, attrs: o.act ? { "data-act": o.act } : {} });
