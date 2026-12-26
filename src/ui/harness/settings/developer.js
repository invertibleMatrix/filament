// @ts-check
// Developer mode (the owner's of 12-26: "this is not something an end user will need so put it in the developer mode"):
// one switch in Settings › General, off by default, over what shows how Filament works inside — each model call with
// all that was sent, every setting and its file, the Feature board. Off, Settings lists none of them nor finds them in
// its search, and a chat offers no way to a call's request; an address that names one opens a page that says so, with
// the switch. Kept for the data folder (`ui.developerMode`), so every window and the command line agree.
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { button } from "../lib/ui.js";
import { configMoved, onConfigMoved, state } from "../state.js";
import { row, switchControl } from "./rows.js";

/** The sections of Settings that show in developer mode alone. */
export const DEVELOPER_SECTIONS = Object.freeze(["requests", "features", "all"]);

/** The switch's row, as General draws it and the settings search finds it. */
export const DEVELOPER_ROW = Object.freeze({
  label: "Developer mode",
  desc: "Shows how Filament works inside. Settings gains Requests, every model call with all that was sent; All settings, each one there is and the file they are kept in; and the Feature board. A chat's tool calls offer the prompt that made them.",
  words: "requests traffic all settings edit as text config.json feature board prompt advanced debug inspect",
});

export const developerOn = () => state.config?.ui?.developerMode === true;

/** Where what Filament has to tell stands (alerts.js): over every model call, else over what the calls came to. */
export const alertsSection = () => (developerOn() ? "requests" : "usage");

/**
 * Developer mode turned on or off, for the data folder: what hears the configuration hears it (`onConfigMoved`).
 * @param {boolean} on @param {{ onToast?: (msg: string, kind?: string) => void }} [cb] @param {{ api?: typeof api }} [io]
 * @returns {Promise<boolean>} whether it was kept
 */
export async function setDeveloper(on, cb = {}, io = {}) {
  try {
    await (io.api || api)("/config/fields", { method: "PATCH", body: { set: { "ui.developerMode": on } } });
  } catch (/** @type {any} */ e) {
    cb.onToast?.(`Not kept: ${e?.message || e}`, "err");
    return false;
  }
  state.config = { ...(state.config || {}), ui: { ...(state.config?.ui || {}), developerMode: on } };
  configMoved();
  return true;
}

/** General's row. @param {Parameters<typeof setDeveloper>[1]} [cb] @param {Parameters<typeof setDeveloper>[2]} [io] */
export function developerRow(cb = {}, io = {}) {
  const sw = switchControl({
    checked: developerOn(),
    label: DEVELOPER_ROW.label,
    onChange: async (on) => {
      if (await setDeveloper(on, cb, io)) return;
      sw.classList.toggle("on", !on);
      sw.setAttribute("aria-checked", on ? "false" : "true");
    },
  });
  return row(DEVELOPER_ROW.label, DEVELOPER_ROW.desc, sw);
}

/**
 * What stands in a section's place while developer mode is off: a link, an alert or an old bookmark led there.
 * @param {HTMLElement} body @param {string} name  the section's @param {Parameters<typeof setDeveloper>[1]} [cb] @param {Parameters<typeof setDeveloper>[2]} [io]
 */
export function developerGate(body, name, cb = {}, io = {}) {
  body.replaceChildren(
    h("p", { class: "nset-note" }, `${name} shows in developer mode, which is off. It stays on once turned on; the switch is in General.`),
    h("div", { "data-writes": "" }, button({ label: "Turn on developer mode", variant: "outline", size: "sm", onClick: () => void setDeveloper(true, cb, io) })));
}

/** The page's root says whether developer mode is on, which a tool call's way to its request goes by (conversation.css). */
export function followDeveloper() {
  const mark = () => void document.documentElement.toggleAttribute("data-developer", developerOn());
  mark();
  return onConfigMoved(mark);
}
