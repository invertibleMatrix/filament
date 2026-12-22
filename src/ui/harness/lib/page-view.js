// @ts-check
// How much of Filament a window shows: the full view, or the chat view — the messages and the message box alone, no left
// bar, header or panes. `ui.view` says what windows open on; `/full`, `/chat` and Ctrl+K switch the open window alone,
// which keeps its choice over a reload.
import { store } from "../../lib/store.js";

/** @typedef {"full" | "chat"} View */
export const VIEWS = /** @type {readonly View[]} */ (Object.freeze(["full", "chat"]));

const KEY = "filament.harness.view";
/** The data folder's choice as last read: a page draws before it hears `ui.view`. */
const LAST = "harness.viewDefault";

/** @param {unknown} v @returns {View | null} */
const asView = (v) => (v === "full" || v === "chat" ? v : null);

/** The view a typed message asks for, else null: `/full` or `/chat`, alone. @param {string} text @returns {View | null} */
export const viewCommandOf = (text) => asView(/^\/(full|chat)\s*$/i.exec(String(text || "").trim())?.[1]?.toLowerCase());

/** The view the page's address asks for (`?view=`). @param {string} search @returns {View | null} */
export function viewInAddress(search) {
  try {
    return asView(new URLSearchParams(search).get("view"));
  } catch {
    return null;
  }
}

/** This window's own storage; null in a browser that refuses it. */
const ownStore = () => {
  try {
    return /** @type {any} */ (globalThis).sessionStorage || null;
  } catch {
    return null;
  }
};

/** The view this window was switched to, else null. @returns {View | null} */
export function chosenView() {
  try {
    return asView(ownStore()?.getItem(KEY));
  } catch {
    return null;
  }
}

/** Keeps the view this window was switched to. @param {View} v */
export function chooseView(v) {
  try {
    ownStore()?.setItem(KEY, v);
  } catch {}
}

/** The view a window opens on: its own choice, its address's, then the data folder's. @param {string} [search] @returns {View} */
export function openingView(search = String(/** @type {any} */ (globalThis).location?.search || "")) {
  return chosenView() || viewInAddress(search) || asView(store.get(LAST)) || "full";
}

/**
 * The view once the data folder's setting is read, kept for the next window's first paint.
 * @param {unknown} setting  `ui.view` @param {string} [search] @returns {View}
 */
export function settledView(setting, search = String(/** @type {any} */ (globalThis).location?.search || "")) {
  const v = asView(setting) || "full";
  store.set(LAST, v);
  return chosenView() || viewInAddress(search) || v;
}
