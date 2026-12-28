// @ts-check
// The line over the composer while your next message overrules what saved agents answered the main agent
// (HarnessV4_Tasks E15 step 3, AG-47): whose answer, its first line, that the message goes to the main agent, and a ×
// that takes the overrule back and leaves the draft. Overrule on an answer's card sets it. The message you then send
// carries it — into the running turn, or as the next turn — and Filament tells the agent whose answer your words stand
// over. The list is the shown chat's: another chat has its own.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { overruleWords } from "../lib/overrules.js";

/** @typedef {import("../lib/overrules.js").Overruling} Overruling */

/**
 * @param {{ list: () => readonly Overruling[], onClear: () => void, mk?: typeof h }} o
 *   `list`: what the shown chat's next message overrules; `onClear`: the × was pressed
 */
export function createOverruleLine({ list, onClear, mk = h }) {
  const el = mk("div", { class: "ask-line over-line hidden", role: "status", "aria-live": "polite" });
  const paint = () => {
    const w = overruleWords(list());
    if (!w) {
      el.className = "ask-line over-line hidden";
      el.replaceChildren();
      return;
    }
    el.className = "ask-line over-line";
    el.replaceChildren(
      mk("span", { class: "ask-to" }, "Overruling "),
      mk("b", { class: "ask-who" }, w.whose),
      mk("span", { class: "ask-facts" }, `${w.quote ? `: “${w.quote}”` : ""} · to the main agent`),
      mk("button", { class: "over-x", type: "button", title: "Do not overrule: your draft stays", "aria-label": "Do not overrule", html: ICONS.x, onclick: onClear }));
  };
  return { el, paint };
}
