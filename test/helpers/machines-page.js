// @ts-check
// Settings › Machines as a test reads it on the fake DOM (fake-dom.js): the list's entries, one picked, its switches,
// its rows and presses, by what the page says to a screen reader. One place for the page's marks, so a test names what
// a person sees and its classes stand here alone.
import assert from "node:assert/strict";
import { fakeH, textOf, buttonsOf } from "./fake-dom.js";
import { renderMachines } from "../../src/ui/harness/settings/machines.js";

/** What the page waits on, answered. */
export const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

/** Every node under `el` a test picks. @param {any} el @param {(n: any) => boolean} pick @returns {any[]} */
export const every = (el, pick) => {
  /** @type {any[]} */
  const out = [];
  /** @param {any} n */
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (pick(n)) out.push(n);
    for (const k of n.kids || []) walk(k);
  };
  walk(el);
  return out;
};
/** @param {any} n @param {string} cls */
export const hasClass = (n, cls) => String(n.attrs?.class || "").split(/\s+/).includes(cls);
/** @param {any} el @param {string} cls */
export const byClass = (el, cls) => every(el, (n) => hasClass(n, cls));

/**
 * The page over a test's routes, read and drawn: its body, what it said in toasts, and the places it went to.
 * @param {any} io  renderMachines' own `io`, `api` among it; what a test leaves out does nothing
 * @param {any} [cb]  renderMachines' `cb`, `start` among it
 */
export async function openMachines(io, cb = {}) {
  const body = /** @type {any} */ (fakeH("div", {}));
  /** @type {[string, string | undefined][]} */
  const toasts = [];
  /** @type {string[]} */
  const went = [];
  renderMachines(body, { onToast: (/** @type {string} */ msg, /** @type {string | undefined} */ kind) => void toasts.push([msg, kind]), ...cb }, {
    h: fakeH, bus: () => () => {}, copy: async () => {}, confirm: async () => true, now: () => 0, every: () => () => {},
    go: (/** @type {string} */ path) => void went.push(path), app: null, watchers: () => {},
    desk: { hidden: () => new Set(), move: async () => ({ ok: true }) }, ...io,
  });
  await settle();
  return { body, toasts, went };
}

/** The list's groups in their order: each title with its entries' names. @param {any} body @returns {[string, string[]][]} */
export const groupsIn = (body) => {
  /** @type {[string, string[]][]} */
  const out = [];
  for (const n of byClass(body, "mch-groups")[0]?.kids || []) {
    if (hasClass(n, "mch-gh")) out.push([textOf(n), []]);
    else if (hasClass(n, "mch-it")) out.at(-1)?.[1].push(textOf(byClass(n, "mch-nm")[0]));
  }
  return out;
};
/** The list's entries, by their names. @param {any} body @returns {string[]} */
export const listed = (body) => groupsIn(body).flatMap(([, names]) => names);
/** An entry of the list, by its name; none where it is not listed. @param {any} body @param {string} name */
export const entryAt = (body, name) => byClass(body, "mch-it").find((n) => textOf(byClass(n, "mch-nm")[0]) === name) ?? null;
/** An entry's own line in the list, and its dot: "up", "warn", "off", or "" for none. @param {any} body @param {string} name */
export const stateIn = (body, name) => {
  const n = entryAt(body, name);
  assert.ok(n, `"${name}" in the list: ${listed(body).join(", ")}`);
  const dot = byClass(n, "mch-dot")[0];
  return [textOf(byClass(n, "mch-st")[0]), dot ? String(dot.attrs.class).replace(/^.*\bis-/, "") : ""];
};
/** An entry picked, as a press on it does: its details, the page's own again after each draw. @param {any} body @param {string} name */
export const pick = async (body, name) => {
  const n = entryAt(body, name);
  assert.ok(n, `"${name}" in the list: ${listed(body).join(", ")}`);
  n.attrs.onclick();
  await settle();
  return detailOf(body);
};
/** The details of the one picked. @param {any} body */
export const detailOf = (body) => byClass(body, "mch-in")[0];

/** Every switch under `el`, by what it says to a screen reader. @param {any} el @returns {string[]} */
export const switchesIn = (el) => every(el, (n) => n.attrs?.role === "switch").map((n) => n.attrs["aria-label"]);
/** A switch by its name, none where it has none. @param {any} el @param {string} name */
export const switchAt = (el, name) => every(el, (n) => n.attrs?.role === "switch" && n.attrs["aria-label"] === name)[0] ?? null;
/** A switch, that must be there. @param {any} el @param {string} name */
export const switchOf = (el, name) => {
  const s = switchAt(el, name);
  assert.ok(s, `a switch "${name}" in: ${switchesIn(el).join(", ")}`);
  return s;
};
/** Whether a switch is on, and whether it waits. @param {any} s */
export const isOn = (s) => s.attrs["aria-checked"] === "true";
/** @param {any} s */
export const isStill = (s) => s.attrs.disabled !== undefined && s.attrs.disabled !== null;
/** A switch pressed, as a person does: one that is still answers nothing. @param {any} el @param {string} name */
export const flip = async (el, name) => {
  const s = switchOf(el, name);
  if (!isStill(s)) s.attrs.onclick();
  await settle();
};

/** Every row under `el`: a row's, a switch's, a name with its value. @param {any} el */
const rowsIn = (el) => every(el, (n) => ["mch-r", "pt-r", "mch-kv"].some((c) => hasClass(n, c)));
/** The row that holds a node. @param {any} el @param {any} node */
export const rowAround = (el, node) => rowsIn(el).find((r) => every(r, (n) => n === node).length) ?? null;
/** A row by its label, none where it has none. @param {any} el @param {string} label */
export const rowAt = (el, label) =>
  rowsIn(el).find((r) => byClass(r, "mch-l").some((n) => textOf(n) === label) || (hasClass(r, "pt-r") && textOf(byClass(r, "pt-grow")[0]?.kids[0]) === label)) ?? null;
/** The quiet line under a row's words, "" where it has none. @param {any} row */
export const subOf = (row) => textOf(byClass(row, "pt-d")[0]);
/** A row that opens for more, opened. @param {any} body @param {string} label */
export const unfold = async (body, label) => {
  const b = byClass(detailOf(body), "mch-fold").find((n) => textOf(byClass(n, "mch-l")[0]) === label);
  assert.ok(b, `a row "${label}" that opens in: ${byClass(detailOf(body), "mch-fold").map((n) => textOf(byClass(n, "mch-l")[0])).join(", ")}`);
  if (b.attrs["aria-expanded"] !== "true") b.attrs.onclick();
  await settle();
  return detailOf(body);
};
/** What this computer may do on the one picked: the one line that opens, opened. @param {any} body @param {string} name  the one picked @param {string} [me] */
export const unfoldThere = async (body, name, me = "Laptop") => {
  const el = detailOf(body);
  const at = el.kids.findIndex((/** @type {any} */ n) => hasClass(n, "mch-sec") && textOf(n) === `On ${name}, ${me} may`);
  assert.ok(at >= 0, `"On ${name}, ${me} may" among: ${byClass(el, "mch-sec").map((n) => textOf(n)).join(", ")}`);
  const b = byClass(el.kids[at + 1], "mch-fold")[0];
  assert.ok(b, `what ${me} may do on ${name} opens`);
  if (b.attrs["aria-expanded"] !== "true") b.attrs.onclick();
  await settle();
  return sectionOf(body, `On ${name}, ${me} may`);
};
/** What stands under a title of the details: its card. @param {any} body @param {string} title */
export const sectionOf = (body, title) => {
  const el = detailOf(body);
  const at = el.kids.findIndex((/** @type {any} */ n) => hasClass(n, "mch-sec") && textOf(n) === title);
  return at < 0 ? null : el.kids[at + 1];
};
/** The banners over the details, in words. @param {any} body */
export const banners = (body) => byClass(detailOf(body), "mch-banner").map((n) => textOf(n));

/** A press by its words or by what it says to a screen reader, none where it has none. @param {any} el @param {string} words */
export const pressAt = (el, words) => buttonsOf(el).find((b) => textOf(b) === words || b.attrs["aria-label"] === words) ?? null;
/** It pressed. @param {any} el @param {string} words */
export const press = async (el, words) => {
  const b = pressAt(el, words);
  assert.ok(b, `a press "${words}" in: ${buttonsOf(el).map((x) => x.attrs["aria-label"] || textOf(x)).join(", ")}`);
  assert.ok(!isStill(b), `"${words}" is still`);
  b.attrs.onclick({ currentTarget: b });
  await settle();
};
/** An entry picked by its key, where another has its name (machine-cards.js `deviceKey`). @param {any} body @param {string} key */
export const pickKey = async (body, key) => {
  const n = every(body, (x) => x.attrs?.["data-pick"] === key)[0];
  assert.ok(n, `an entry "${key}" in the list`);
  n.attrs.onclick();
  await settle();
  return detailOf(body);
};
/** What the details' head says under the name: how the one picked is, and what it is to the person. @param {any} body */
export const headOf = (body) => textOf(every(byClass(detailOf(body), "mch-hd")[0], (n) => n.tag === "p")[0]);
