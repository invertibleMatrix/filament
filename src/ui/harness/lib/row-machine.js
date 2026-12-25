// @ts-check
// The machine a chat runs on, at the end of its title's line in the left bar (the owner's of 12-25: one line a row, and
// the same bar on every machine): its icon in its colour beside the age, so the icons stand in one column, and its name
// before it where the title leaves room for the whole of it — a title is never cut for a name. Only what runs elsewhere
// says a machine: a row without one runs on the machine whose bar it is. A thread on the machine of the chat it stands
// under says the icon alone.

import { glyphOf } from "./icons.js";

/**
 * A row's machine: its name as rows say it, its icon and colour ("" for a machine this computer keeps none for), and
 * whether the chat is on its way there (`going`), the machine is that of the chat above (`quiet`) and it does not answer
 * now (`off`).
 * @typedef {{ id: string, name: string, icon: string, color: string, going?: boolean, quiet?: boolean, off?: boolean }} RowMachine
 */

/** @param {any} mk  what draws its elements (dom.js `h`, or a test's) @param {RowMachine | null | undefined} on */
export function rowMachine(mk, on) {
  if (!on) return null;
  const name = `${on.going ? "to " : ""}${on.name}`;
  return mk("span", { class: `row-on${on.color ? ` c-${on.color}` : ""}${on.off ? " is-off" : ""}`, role: "img", "aria-label": `${on.going ? "going to" : "on"} ${on.name}${on.off ? ", which does not answer now" : ""}` },
    mk("span", { class: "row-on-ic", html: glyphOf(on.icon) }), on.quiet ? null : mk("span", { class: "row-on-name" }, name));
}
