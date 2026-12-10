// @ts-check
// An IDE on this computer asks to press as this window does, at the sidebar's foot (services/ide-asks.js; the owner's
// of 12-11: who tries Filament in a JetBrains IDE comes to the app after, and that must not break them): while the app
// holds its key, the IDE's Filament page answers no ask until the person lets it here — one press, the app's. Any
// program here could ask under an IDE's name, so the card offers three numbers and the IDE shows one: pressing the one
// it shows is the Allow; another turns the ask away. Shown in the app's window alone (its bridge hands the page the
// key: ui/lib/api.js `pressBridge`), which alone reads and answers the asks; read as the page opens and as an ask comes
// or goes (the feed's `ide-asks`, and its `hello` after a gap).
import { h, setHtml } from "../../lib/dom.js";
import { pressBridge } from "../../lib/api.js";
import { ICONS } from "./icons.js";

/**
 * The card's words for an ask: the IDE by its name, what letting it in lets it do, and how — said so the person knows a
 * program that is no IDE of theirs from one that is.
 * @param {{ name: string, paired: boolean }} ask @param {number} more  how many others wait beside it
 */
export function ideAskWords(ask, more = 0) {
  const name = String(ask?.name || "An IDE");
  return {
    title: `Allow ${name}?`,
    sub: `${name}'s Filament panel on this computer asks to ${ask?.paired ? "" : "sign in and "}answer asks and approve what chats run, as this window does. Press the number ${name} shows.${more ? ` ${more} more waiting.` : ""}`,
  };
}

/**
 * @param {{ api: (path: string, o?: any) => Promise<any>, hear: (fn: (msg: any) => void) => unknown, inApp?: () => boolean }} o
 *   `hear`: the events feed (lib/bus.js `onBus`); `inApp`: whether this page presses with the app's key
 * @returns {{ el: HTMLElement, look: () => Promise<void> }}
 */
export function ideNotice({ api, hear, inApp = () => !!pressBridge() }) {
  const el = /** @type {HTMLElement} */ (h("div", { class: "upd-notice is-available ide-notice", role: "alert" }));
  el.hidden = true;
  if (!inApp()) return { el, look: async () => {} };
  let busy = false;
  /** The ask shown and how many waited, as drawn: "" for none. */
  let shown = "";
  /** What the last answer was told, shown under the card until the next is drawn. */
  let said = "";
  /** @param {{ id: string }} ask @param {{ pick: number } | { allow: false }} body */
  const answer = async (ask, body) => {
    if (busy) return;
    busy = true;
    try {
      await api(`/remote/ide-asks/${encodeURIComponent(ask.id)}`, { method: "POST", body });
      said = "";
    } catch (/** @type {any} */ e) {
      said = String(e?.message || "The answer did not reach Filament.");
    } finally {
      busy = false;
      shown = "";
      void look();
    }
  };
  /** @param {any[]} asks */
  const paint = (asks) => {
    const ask = asks[0];
    const key = ask ? `${ask.id}:${asks.length}` : `none:${said}`;
    if (shown === key) return;
    shown = key;
    el.hidden = !ask && !said;
    if (el.hidden) return;
    const icon = h("span", { class: "upd-ic", "aria-hidden": "true" });
    setHtml(icon, ICONS.shieldCheck);
    const told = said ? [h("div", { class: "upd-sub ide-said", role: "status" }, said)] : [];
    if (!ask) {
      el.replaceChildren(icon, h("div", { class: "upd-body" }, ...told, h("div", { class: "upd-acts" }, h("button", { class: "ghost sm upd-later", type: "button", onclick: () => ((said = ""), paint([])) }, "OK"))));
      return;
    }
    const words = ideAskWords(ask, asks.length - 1);
    const numbers = (Array.isArray(ask.choices) ? ask.choices : []).map((/** @type {number} */ n) =>
      h("button", { class: "primary sm upd-go", type: "button", title: `Allow it, where ${ask.name} shows ${n}`, onclick: () => void answer(ask, { pick: n }) }, String(n)));
    el.replaceChildren(
      icon,
      h("div", { class: "upd-body" },
        h("div", { class: "upd-title" }, words.title),
        h("div", { class: "upd-sub" }, words.sub),
        ...told,
        h("div", { class: "upd-acts" },
          ...numbers,
          h("button", { class: "ghost sm upd-later", type: "button", title: `${ask.name} asks again on your word there`, onclick: () => void answer(ask, { allow: false }) }, "Not now"))),
    );
  };
  const look = async () => {
    try {
      const v = await api("/remote/ide-asks");
      paint(Array.isArray(v?.asks) ? v.asks : []);
    } catch {}
  };
  void look();
  hear((/** @type {any} */ msg) => {
    if (msg?.type === "ide-asks" || msg?.type === "hello") void look();
  });
  return { el, look };
}
