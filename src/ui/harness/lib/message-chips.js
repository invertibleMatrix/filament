// @ts-check
// A message's words as every place on the page draws them — your bubble, one you sent while the agent worked, one that
// waits in the queue: plain text, with `@file` / `/command` / `#session` / `$skill` and a tagged chat as chips. Copy and
// Edit keep the message's own text.
import { h } from "../../lib/dom.js";
import { chipActions } from "../conversation/tools/layout.js";
import { chatLinkEl } from "./chat-open.js";
import { ICONS } from "./icons.js";
import { referenceChips } from "./labels.js";

const REF_ICONS = /** @type {Record<string, string>} */ ({ "@": ICONS.file, "/": ICONS.terminal, "$": ICONS.wandSparkles, "#": ICONS.messageCircle });

/** The chip for an `@word` that named an agent or a team for the main agent to use: theirs, not a file's. @param {string} word @param {{ name: string, team: boolean }} who */
export const namedChip = (word, who) =>
  h("span", { class: "ref-chip is-named", "data-ref": `@${word}`, title: `${who.team ? `the ${who.name} team` : who.name}, named with @ for your agent to use` },
    h("span", { class: "ref-ic", html: who.team ? ICONS.users : ICONS.atSign }),
    word);

/**
 * @param {string} text
 * @param {Map<string, { name: string, team: boolean }>} [named]  whom its message named with an `@`, by the word lowered
 */
export function messageChips(text, named = new Map()) {
  return referenceChips(text).map((part) => {
    if (part.kind === "text") return part.text;
    if (part.kind === "chat") return chatLinkEl(part.title, part.id, { "data-ref": `chat:${part.id}` });
    const who = part.mark === "@" ? named.get(String(part.name).toLowerCase()) : undefined;
    if (who) return namedChip(part.name, who);
    const ic = h("span", { class: "ref-ic", html: part.file?.endsWith("/") ? ICONS.folder : REF_ICONS[part.mark] || ICONS.file });
    // A project file opens beside the chat, at its lines where the tag names them. A folder's opens none.
    const file = part.file && !part.file.endsWith("/") && chipActions.open ? part.file : "";
    if (file)
      return h("button", {
        class: "ref-chip is-file", type: "button", "data-ref": `@${part.name}`, title: `${part.name} — open it beside the chat`,
        onclick: (/** @type {Event} */ e) => { e.stopPropagation(); chipActions.open?.(file, part.range || ""); },
      }, ic, part.name);
    return h("span", { class: "ref-chip", "data-ref": `${part.mark}${part.name}`, title: `${part.mark}${part.name}` }, ic, part.name);
  });
}
