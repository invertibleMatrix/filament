// @ts-check
// What an older chat holds from Teams, drawn as it was (the plan's p8: Teams became orchestrators, and the chats they
// led stay readable): a divider where its turns' engine changed — "Builders's lead took over this chat", "Your agent has
// this chat again" (VW-D8) —, the lead's launches as order rows under its reply, the lead's signature at the head of its
// reply and its tag in the footer, and the mark a team sent beside the chat left. Nothing here is offered to a chat now:
// these read the stamps and marks its turns kept.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { messageTimeLabel, possessive } from "../lib/labels.js";
import { STATE_WORDS, leadLook } from "../lib/agent-words.js";
import { teamMarkWords } from "../lib/turn-notes.js";
export { engineDividers, orderRows } from "../lib/turn-notes.js";
import { chipActions } from "./tools/layout.js";

/** @param {string} key */
const teamIcon = (key) => leadLook(key).icon;
/** @param {string} key */
const teamTone = (key) => leadLook(key).tone;
/** @param {string} name */
const icon = (name) => ICONS[/** @type {keyof typeof ICONS} */ (name)] || "";

/**
 * @typedef {import("../lib/turn-notes.js").Divider} Divider
 * @typedef {import("../lib/turn-notes.js").OrderRow} OrderRow
 */

/**
 * The divider before the turn the engine changed at, with the turns a team's lead took over and the time that turn
 * began. @param {Divider} d @param {number | null | undefined} at @param {typeof h} [mk]
 */
export function engineDivider(d, at, mk = h) {
  const time = at ? messageTimeLabel(at) : "";
  const after = d.after ? `after ${d.after} ${d.after === 1 ? "turn" : "turns"}` : "";
  const facts = [after, time].filter(Boolean).join(" · ");
  return mk("div", { class: `eng-divider${d.to === "agent" ? " is-agent" : ""}`, role: "separator", "aria-label": facts ? `${d.words}, ${facts}` : d.words },
    mk("span", { class: "eng-divider-pill" },
      d.to === "team" ? mk("span", { class: "team-tile is-xs", html: icon(teamIcon(String(d.key || ""))) }) : null,
      d.words,
      facts ? mk("span", { class: "eng-divider-time" }, facts) : null));
}

/** The lead's orders under its reply, one row each. @param {OrderRow[]} orders @param {(agentId: string) => void} onOpen @param {typeof h} [mk] */
export function orderRowsEl(orders, onOpen, mk = h) {
  return mk("div", { class: "od-rows", role: "group", "aria-label": "The lead's orders" }, ...orders.map((o) =>
    mk("button", { class: `od-row is-${o.state}`, type: "button", title: `${o.agentId}: its card on the Agents tab`, onclick: () => onOpen(o.agentId) },
      mk("span", { class: "role-tile is-sm", html: icon(o.icon) }),
      mk("span", { class: "od-role" }, o.word),
      mk("span", { class: "od-name" }, o.task),
      mk("span", { class: `tg-badge is-${o.state}` }, STATE_WORDS[o.state]))));
}

/** A team lead's signature at the head of its reply (U13-D6, W3); nothing for your agent. @param {any} engine  the turn's stamp @param {typeof h} [mk] */
export function engineSig(engine, mk = h) {
  if (engine?.kind !== "team") return null;
  const key = String(engine.team || "");
  const name = String(engine.name || key);
  return mk("div", { class: "a-sig", title: `${possessive(name)} lead answered in this chat while its team was in charge` },
    mk("span", { class: `pf s24 t-${teamTone(key)}`, "aria-hidden": "true" },
      mk("span", { class: "pf-ic", html: icon(teamIcon(key)) }),
      mk("span", { class: "pf-crown", html: ICONS.crown })),
    mk("b", { class: "a-sig-name" }, name),
    mk("span", { class: "a-sig-role" }, "· lead"));
}

/** Who answered a turn, for its footer: a team's lead, named; nothing for your agent. @param {any} engine @param {typeof h} [mk] */
export function engineTag(engine, mk = h) {
  if (engine?.kind !== "team") return null;
  const name = String(engine.name || engine.team || "");
  return mk("span", { class: "eng-tag", title: `Answered by the ${name} team's lead` },
    mk("span", { class: "team-tile is-xxs", html: icon(teamIcon(String(engine.team || ""))) }),
    `${possessive(name)} lead`);
}

/**
 * The mark a team sent beside the chat left (`fired`, `result`), as one plain row: what happened, and its chat to open,
 * which stays readable. @param {{ event?: string, id?: string }} m
 */
export function teamMarkRow(m) {
  const id = String(m?.id || "");
  return h("div", { class: "tool-note bes-mark is-past" },
    h("div", { class: "bes-mark-body" },
      h("span", { class: "team-tile is-xs", "aria-hidden": "true", html: icon("users") }),
      h("span", { class: "bes-mark-words" }, teamMarkWords(m)),
      id ? h("button", { class: "subagent-open", type: "button", title: "Its chat, as it ended", onclick: () => chipActions.openChat?.(id) }, "Open its chat") : null));
}
