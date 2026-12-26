// @ts-check
// What Filament comes to find the person about (the owner's of 12-26: the old console's banner, in the app): a day's
// spend past its line, a request a backup answered, a cache written again and again, a routine that went wrong, memory's
// engine. Each is said once as it comes, a kind at most every few minutes; it stands over Settings › Requests in
// developer mode, else over Usage stats — memory's over Settings › Memory too — until it is dismissed, with a mark on the gear meanwhile. The server keeps the list.
import { h } from "../lib/dom.js";
import { ICONS } from "./lib/icons.js";

/** How long a kind of alert, once said, is not said again: the list says the rest. */
const QUIET_MS = 5 * 60_000;
/** What each kind is about. */
const ABOUT = /** @type {Record<string, string>} */ ({ budget: "Spend", failover: "A backup answered", cache: "The cache", flow: "A routine or a flow", memory: "Memory" });

/** @typedef {{ id: string, at: string, kind: string, text: string }} Alert */
/** @typedef {ReturnType<typeof createAlerts>} AlertKeeper */

/**
 * The alerts by what they are about, the newest first, each kind's others counted under its newest.
 * @param {readonly Alert[]} list
 * @returns {{ kind: string, about: string, text: string, at: string, ids: string[] }[]}
 */
export function alertGroups(list) {
  /** @type {Map<string, Alert[]>} */
  const by = new Map();
  for (const a of [...list].reverse()) by.set(a.kind, [...(by.get(a.kind) || []), a]);
  return [...by].map(([kind, all]) => ({ kind, about: ABOUT[kind] || "Filament", text: all[0].text, at: all[0].at, ids: all.map((a) => a.id) }));
}

/**
 * @param {{ api: (path: string, o?: any) => Promise<any>, bus: (fn: (msg: any) => void) => () => void,
 *   toast: (msg: string, kind?: string, o?: { action?: { label: string, onClick: () => void }, ms?: number }) => void, open: (section: string) => void, now?: () => number }} io
 *   `open`: Settings opened at memory's section, or where the others stand ("")
 */
export function createAlerts({ api, bus, toast, open, now = Date.now }) {
  /** @type {Alert[]} */
  let list = [];
  /** @type {Map<string, number>} */
  const said = new Map();
  /** @type {Set<() => void>} */
  const watching = new Set();
  const moved = () => {
    for (const fn of [...watching]) fn();
  };
  const read = async () => {
    try {
      list = (await api("/alerts")).alerts || [];
      moved();
    } catch {
      // A page that may not read them, or a server away: the next hello reads them again.
    }
  };
  bus((msg) => {
    if (msg?.type === "hello") return void read();
    if (msg?.type === "alerts-read") {
      list = msg.ids ? list.filter((a) => !msg.ids.includes(a.id)) : [];
      return moved();
    }
    if (msg?.type !== "alert" || !msg.alert || list.some((a) => a.id === msg.alert.id)) return;
    list = [...list, msg.alert];
    moved();
    const { kind, text } = msg.alert;
    if (now() - (said.get(kind) ?? -Infinity) < QUIET_MS) return;
    said.set(kind, now());
    toast(text.charAt(0).toUpperCase() + text.slice(1), "", { ms: 9000, action: { label: "Open", onClick: () => open(kind === "memory" ? "memory" : "") } });
  });
  return {
    /** @param {string} [kind] */
    list: (kind) => (kind ? list.filter((a) => a.kind === kind) : list),
    read,
    /** Those dismissed go everywhere at once: every page hears it. @param {readonly string[]} ids */
    async dismiss(ids) {
      try {
        await api("/alerts/ack", { method: "POST", body: { ids } });
        list = list.filter((a) => !ids.includes(a.id));
        moved();
      } catch (/** @type {any} */ e) {
        toast(String(e?.message || e), "err");
      }
    },
    /** @param {() => void} fn */
    watch: (fn) => (watching.add(fn), () => void watching.delete(fn)),
  };
}

/**
 * The alerts standing, over a page, drawn again as they come and go; nothing where there is none.
 * @param {AlertKeeper | null | undefined} keeper @param {{ kind?: string, h?: typeof h, now?: () => number }} [o]  `kind`: one kind's alone
 * @returns {HTMLElement}
 */
export function alertStrip(keeper, o = {}) {
  const m = o.h || h;
  const el = m("div", { class: "al-strip" });
  const draw = () => {
    const groups = alertGroups(keeper?.list(o.kind) || []);
    el.replaceChildren(...groups.map((g) => m("div", { class: "al-row", role: "status" },
      m("span", { class: "al-ic", html: ICONS.warning }),
      m("div", { class: "al-words" },
        m("b", {}, g.about), m("span", { class: "al-at" }, new Date(g.at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })),
        m("p", {}, g.text.charAt(0).toUpperCase() + g.text.slice(1), g.ids.length > 1 ? m("span", { class: "al-more" }, ` · and ${g.ids.length - 1} like it before`) : null)),
      m("button", { class: "pt-x", type: "button", "data-writes": "", title: "Dismiss: it does not come back, a new one does", "aria-label": `Dismiss: ${g.about}`, html: ICONS.x, onclick: () => void keeper?.dismiss(g.ids) }))));
  };
  const off = keeper?.watch(() => (el.isConnected === false ? off?.() : draw()));
  draw();
  return el;
}
