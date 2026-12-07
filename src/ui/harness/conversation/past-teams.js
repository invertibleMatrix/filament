// @ts-check
// What an older chat holds from Teams, drawn as it was (the plan's p8: Teams became orchestrators, and the chats they
// led stay readable): a divider where its turns' engine changed — "Builders's lead took over this chat", "Your agent has
// this chat again" (VW-D8) —, the lead's launches as order rows under its reply, the lead's signature at the head of its
// reply and its tag in the footer, and the mark a team sent beside the chat left. Nothing here is offered to a chat now:
// these read the stamps and marks its turns kept.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { messageTimeLabel, possessive } from "../lib/labels.js";
import { PLACE_ICONS, STATE_WORDS, cardState, leadLook, memberIcon, whoOf, whoOfTask } from "../lib/agent-words.js";
import { unsent } from "./history.js";
import { chipActions } from "./tools/layout.js";

/** @param {string} key */
const teamIcon = (key) => leadLook(key).icon;
/** @param {string} key */
const teamTone = (key) => leadLook(key).tone;
/** @param {string} name */
const icon = (name) => ICONS[/** @type {keyof typeof ICONS} */ (name)] || "";

/**
 * @typedef {{ to: "team" | "agent", key?: string, name?: string, words: string, after?: number }} Divider
 * @typedef {{ id: string, agentId: string, role: string, word: string, icon: string, task: string,
 *   state: import("../lib/agent-words.js").CardState }} OrderRow
 */

/** A switch of who answered, as the transcript marked it. @param {any} b */
const isEngineMark = (b) => b?.type === "engine";

/**
 * Where an older chat's engine changed, from each turn's stamp (HarnessV3-AtHome AH-O7): before a team's first turn
 * after your agent's, "<Name>'s lead took over this chat", with the turns it took over (team_v2_plan §10 O4); before your
 * agent's first after a team's, "Your agent has this chat again"; from one team to another, the new one's. A chat whose
 * first turn was a team's opens with "<Name>'s lead leads this chat". A turn no loop ran is your agent's; Filament's
 * answer to a command changes nothing. A chat handed away and back between two turns of one team (its `engine` marks)
 * is taken over again (Bug Hunter #13).
 * @param {any[]} turns  oldest first
 * @returns {Map<any, Divider>}  by the turn it stands before
 */
export function engineDividers(turns) {
  /** @type {Map<any, Divider>} */
  const out = new Map();
  /** @type {string | null | undefined} the team that led the turn before (null: your agent; undefined: no turn yet) */
  let was;
  let seen = 0;
  /** The switches since the turn before. @type {any[]} */
  let gap = [];
  for (const t of turns) {
    gap.push(...(t.boundaries || []).filter(isEngineMark));
    // Filament's answer to a command is no one's turn, nor is a message on no record (history.js `unsent`).
    if (t.command || unsent(t)) {
      gap.push(...(t.boundariesAfter || []).filter(isEngineMark));
      continue;
    }
    const team = t.engine?.kind === "team" ? String(t.engine.team || "") : null;
    const name = String(t.engine?.name || team || "");
    const away = gap.some((m) => (m.to ?? null) !== (was ?? null));
    if (was === undefined) {
      if (team) out.set(t, { to: "team", key: team, name, words: `${possessive(name)} lead leads this chat` });
    } else if (team && (team !== was || away)) out.set(t, { to: "team", key: team, name, words: `${possessive(name)} lead took over this chat`, after: seen });
    else if (!team && was) out.set(t, { to: "agent", words: "Your agent has this chat again" });
    was = team;
    seen += 1;
    gap = (t.boundariesAfter || []).filter(isEngineMark);
  }
  return out;
}

/**
 * A team lead's launches in an older turn's run (VW-D8), as the order rows under its reply: each `agent` call that
 * started a team's worker, in the order the calls were made, with the worker's state now where the chat's list has it,
 * else as the run's events left it.
 * @param {any} aligned  the turn's alignEvents answer @param {any[]} rows  the chat's sub-agents
 * @returns {OrderRow[]}
 */
export function orderRows(aligned, rows) {
  /** @type {OrderRow[]} */
  const out = [];
  for (const r of [...(aligned?.byRound?.keys() || [])].sort((a, b) => a - b)) {
    const c = aligned.byRound.get(r);
    for (const id of c.order) {
      const sub = c.tools.get(id)?.sub;
      if (!sub?.role || !sub.agentId) continue;
      const row = rows.find((x) => x.id === sub.agentId);
      const state = row ? cardState(row) : sub.state === "running" ? "running" : sub.state === "done" ? "done" : sub.state === "failed" ? "failed" : "stopped";
      const stamped = !!row?.team?.role;
      const who = stamped ? whoOf(row) : whoOfTask(sub.role);
      const word = stamped ? who.word : String(sub.seat || sub.card?.name || who.word);
      const glyph = !stamped && sub.card?.tag && Object.hasOwn(PLACE_ICONS, sub.card.tag) ? memberIcon({ place: sub.card.tag }) : who.icon;
      out.push({ id: String(id), agentId: String(sub.agentId), role: String(sub.role), word, icon: glyph, task: String(sub.description || ""), state });
    }
  }
  return out;
}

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
  const words = m?.event === "fired" ? "A team was sent on the side of this chat" : "A team on the side of this chat finished";
  return h("div", { class: "tool-note bes-mark is-past" },
    h("div", { class: "bes-mark-body" },
      h("span", { class: "team-tile is-xs", "aria-hidden": "true", html: icon("users") }),
      h("span", { class: "bes-mark-words" }, words),
      id ? h("button", { class: "subagent-open", type: "button", title: "Its chat, as it ended", onclick: () => chipActions.openChat?.(id) }, "Open its chat") : null));
}
