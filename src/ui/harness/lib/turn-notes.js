// @ts-check
// The lines that stand among a turn's work and between turns, in words: a compaction, a hook, an agent sent off and
// back, what the agent read of others' work, who answers now, a rewind, what memory told it. The conversation
// (conversation/timeline.js and the parts it draws with) and the phone's app draw them; neither says a word of its own.
// Pure.
import { unsent } from "../conversation/history.js";
import { PLACE_ICONS, cardState, handedWords, memberIcon, taskNote, whoOf, whoOfTask } from "./agent-words.js";
import { prettyModel } from "./families.js";
import { compactionFacts, compactionWords, formatWorkedFor, possessive, shellExitWords, subagentViewFact } from "./labels.js";

/**
 * A compaction's row in words: what it did, its kind where it is not plain, then its figures (before → after, who
 * wrote it), else its summary's size. `here`: on the turn it fell in (compactionWords).
 * @param {any} b @param {{ here?: boolean }} [o]
 */
export const compactionRowWords = (b, o) =>
  `⌁ ${compactionWords(b, o)}${b.kind && b.kind !== "plain" ? ` (${b.kind})` : ""}${compactionFacts(b) || (b.chars ? ` · ${b.chars >= 1000 ? `${Math.round(b.chars / 1000)}k` : b.chars} chars` : "")}`;

/**
 * A hook in a line: the event and tool, the command, the verdict with the exit code or the timeout, and the first of
 * the note it left. A builtin (loop.verify) is named as Filament's own. @param {any} k  a `hook` run event
 */
export function hookWords(k) {
  const where = `${k.on}${k.tool ? `(${k.tool})` : ""}`;
  const how = k.timedOut ? "timed out" : k.exit == null ? "did not run" : `exit ${k.exit}`;
  const verdict = k.verdict === "block" ? "blocked" : k.rewrote ? "allowed, input rewritten" : "allowed";
  const note = k.note ? String(k.note).split("\n")[0].slice(0, 200) : "";
  return `hook ${where}: ${k.builtin ? `Filament's ${k.builtin}` : String(k.command || "").slice(0, 80)} → ${verdict} (${how}, ${k.ms ?? 0} ms)${note ? ` — ${note}` : ""}`;
}

/**
 * What joined the conversation before a round, in words (labels.js `alignEvents`' `reports`; each kind is said where the
 * desktop draws it, timeline.js `reportNote`). `mark`: a sign of its own before it, "" for a plain line; `opens`: the
 * sub-agent's conversation opens from it; `filament`: Filament's own word.
 * @param {any} r @param {boolean} lead  a team's lead answered the turn
 * @param {{ card?: { name?: string } | null, status?: string, asked?: unknown, origin?: string } | null} [known]  the agent as the session's list has it
 * @returns {{ mark: string, tone: string, words: string, opens: boolean, filament?: boolean }}
 */
export function reportSaid(r, lead, known = null) {
  const who = r.description ? `“${r.description}”` : r.agentId;
  const plain = (/** @type {string} */ words, opens = true) => ({ mark: "", tone: "", words, opens });
  // A background shell that ended unread (TL-D24): the shell, its command and its code, and that the agent was told.
  if (r.kind === "shell") return plain(shellExitWords(r).replace(/^↳ /, ""), false);
  // Your overrule of a saved agent's answer (HarnessV4_Tasks E15 step 3): where the main agent read whose answer
  // your words stand over.
  if (r.kind === "overrule") return { mark: "↳", tone: "", words: `The main agent read here that you overrule ${r.description || "a saved agent"}'s answer`, opens: false };
  // Filament's own notice — a flow's start, or the word of a flow it drives In place (HarnessV4_OneAgent_Plan OA3, OA4):
  // no agent of yours to open.
  if (r.kind === "notice" && !r.agentId) return { ...plain(`The main agent read Filament's word here: ${r.description || "a notice"}`, false), filament: true };
  if (r.kind === "notice") return plain(`The main agent heard of your agent ${who} before this step`);
  // Your apply of a sub-agent's changes (HarnessV4_Tasks E15 step 5, BW-8): where the main agent read which files
  // changed under it.
  if (r.kind === "applied") return plain(`The main agent read here that you applied the changes of ${who}`);
  // The folder's verdict after the lead's apply, where its call answered first (TG2-D55): where the lead read it.
  if (r.kind === "check") return plain(`The lead read here how Filament's check of the folder went with ${who}'s change`);
  // Your words to one of its workers, past it (HarnessV4_Tasks decision 10): where the lead read what you told it.
  if (r.kind === "told") return plain(`${lead ? "The lead" : "The main agent"} read here what you told ${who}`);
  // A team's result or a flow's end (EN4): its card beside the chat is where it opens, not an agent of yours.
  if (r.kind === "result") return { mark: "✓", tone: "ok", words: `The result of ${r.description || "a team beside this chat"} joined the conversation here`, opens: false };
  // The task graph's words reached whoever plans here (HarnessV3-TaskGraph G2-11, G3-7): a task's end — done, failed,
  // or stopped and waiting again, its work or its review — with Open for the sub-agent or worker that ran it; or the
  // tasks Filament started.
  if (r.kind === "task") {
    const w = taskNote(r, who, lead);
    return { mark: w.ic, tone: w.tone, words: w.text, opens: !!r.agentId };
  }
  // A report reaching the main agent is an arrival, drawn as one — the green check of the arrival rows — not the faint
  // line of a hook or a snapshot note (the owner "did not see a chip"; the UI/UX review, 2026-09-30). While Filament
  // holds the agent it is said by its card's name (HarnessV4_Tasks E15): one you asked by its tag answered, any other
  // reported.
  const name = known?.card?.name || "";
  const failed = known?.status === "failed";
  const words = failed
    ? `${name || "Agent"} ${who} failed — its error joined the conversation here`
    : known?.asked && known.origin !== "agent"
    ? r.sent ? `${name}'s answer, which you sent on, joined the conversation here` : `${name} answered — its answer joined the conversation here`
    : r.sent ? `The report of ${name || "agent"} ${who} you sent on joined the conversation here` : `${name || "Agent"} ${who} reported — its report joined the conversation here`;
  return { mark: failed ? "✗" : "✓", tone: failed ? "error" : "ok", words, opens: true };
}

/** A sub-agent the main agent waited on, sent to the background: where its report goes. @param {{ agentId: string, report: boolean, description: string }} d */
export const detachWords = (d) =>
  `You sent ${d.description ? `“${d.description}”` : d.agentId} to the background — it keeps running; its report ${d.report ? "joins the conversation when it finishes" : "comes to you"}`;

// ---- a sub-agent of the person's own, sent off and back (conversation/subagent-marks.js `SubagentMark`)
/** @typedef {import("../conversation/subagent-marks.js").SubagentMark} SubagentMark */

/** How an exchange ended, as the verb after the sub-agent's name. @type {Readonly<Record<string, string>>} */
const ENDED_VERBS = Object.freeze({ done: "reported", failed: "failed", stopped: "was stopped", aborted: "was cut off", "budget-stopped": "stopped at a budget" });
/** @param {SubagentMark} m */
const nameOf = (m) => `${m.card?.name || "Agent"} ${m.description ? `“${m.description}”` : m.agentId}`;

/** One sent off: whom, and what it was sent with. @param {SubagentMark} m @returns {{ words: string, facts: string[] }} */
export const dispatchSaid = (m) => ({
  words: m.followUp ? `You asked ${nameOf(m)} again` : `You sent ${nameOf(m)} off`,
  facts: [
    m.model || "",
    subagentViewFact(m.view),
    m.may === "read" ? "read-only" : m.may === "copy" ? "in its own copy, nothing kept" : "",
    handedWords(m.handed),
    m.memory ? "memory brief" : "",
    m.pause ? "the main agent waits for it" : "",
    m.inform ? (m.told ? "the main agent was told" : "the main agent is told") : "",
    m.deliver === false ? "report kept for you" : "",
  ].filter(Boolean),
});

/** One back: how it ended, and what it took. @param {SubagentMark} m @returns {{ words: string, facts: string[] }} */
export function arrivalSaid(m) {
  const status = m.status || "done";
  return {
    words: `${nameOf(m)} ${ENDED_VERBS[status] || status}`,
    facts: [m.ms ? formatWorkedFor(m.ms) : "", m.rounds ? `${m.rounds} round${m.rounds === 1 ? "" : "s"}` : "", m.toolCalls ? `${m.toolCalls} tool call${m.toolCalls === 1 ? "" : "s"}` : ""].filter(Boolean),
  };
}

/**
 * Where an arriving report went, after the sub-agent's name, for a report not kept aside: read at a step of the turn
 * it arrived in, or between turns with the next turn — "goes" until the turn that carried it is recorded, then "went"
 * (decision 23).
 * @param {SubagentMark} m @param {boolean} between
 */
export function arrivalWhere(m, between) {
  return m.read === "here" ? " — its report joined the conversation here"
    : typeof m.read === "number" ? ` — the main agent read it before round ${m.read}`
    : between && typeof m.carriedBy === "number" ? ` — its report went with ${m.carriedBy === Number(m.afterTurn) + 1 ? "the next turn" : `turn ${m.carriedBy}`}`
    : between ? " — its report goes with the main agent's next turn"
    : " — the main agent reads it at its next step";
}

/** A worker the graph started: who, and what it runs on. @param {SubagentMark} m */
export function workerSaid(m) {
  const [who, ...rest] = String(m.description).split(" started on ");
  const kept = m.history === "shared" ? ", shown in the Codex app" : "";
  return { who, where: m.account ? `${m.account} · ${prettyModel(m.model) || m.model}${kept}` : rest.join(" started on ") };
}

/** Filament's check of a task's work. @param {SubagentMark} m @returns {{ tone: "ok" | "bad" | "warn", head: string, words: string }} */
export const checkSaid = (m) => ({
  tone: m.status?.startsWith("passed") ? "ok" : m.status === "failed" ? "bad" : "warn",
  head: `Check ${m.status}`,
  words: `${m.description}${m.ms ? ` · ${formatWorkedFor(m.ms)}` : ""}`,
});

/** The mark a team sent beside the chat left. @param {{ event?: string }} m */
export const teamMarkWords = (m) => (m?.event === "fired" ? "A team was sent on the side of this chat" : "A team on the side of this chat finished");

/** The settings that moved before a turn (labels.js `settingsRowWords`), on one line. @param {string[]} words */
export const settingsLine = (words) => `${words.slice(0, 3).join(" · ")}${words.length > 3 ? ` · ${words.length - 3} more` : ""}`;

// ---- a rewound line
/** Turns in a phrase: "turn 5", "turns 5–7". @param {any} from @param {any} to */
export const turnsWords = (from, to) => (Number(to) > Number(from) ? `turns ${from}–${to}` : `turn ${from}`);

/**
 * The rewind's line, by who rewound and what went back: the person's own here, either way; another window's.
 * @param {{ from?: any, to?: any, by?: string, what?: string, kept?: number, clientLabel?: string }} r @param {number} n  the turn the line stands at
 */
export function lineWords(r, n) {
  const span = turnsWords(r.from ?? n, r.to ?? r.from ?? n);
  if (r.by !== "harness") return `↺ ${span[0].toUpperCase()}${span.slice(1)} ${Number(r.to) > Number(r.from ?? n) ? "were" : "was"} rewound in ${r.clientLabel || "another window"}`;
  if (r.kept) return `↺ You rewound ${span} · ${r.kept === 1 ? "1 file stayed" : `${r.kept} files stayed`} as ${r.kept === 1 ? "it was" : "they were"}`;
  return r.what === "conversation" ? `↺ You rewound ${span} · the files kept their changes` : `↺ You rewound ${span} and their files`;
}

// ---- who answers
/** @typedef {{ to: "team" | "agent", key?: string, name?: string, words: string, after?: number }} Divider */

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
 * @typedef {{ id: string, agentId: string, role: string, word: string, icon: string, task: string,
 *   state: import("./agent-words.js").CardState }} OrderRow
 */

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

/** A few seconds / N seconds — the finished label's duration words. @param {number} ms */
export function thoughtDuration(ms) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 5) return "a few seconds";
  return s === 1 ? "1 second" : `${s} seconds`;
}

/**
 * What memory told the agent as the turn began (the turn's facts, `memory.related`), on one line; null for nothing.
 * `told`: how many memories the briefing named (the user's rules, the project's dossier, the related ones); where the
 * cue counts none, the related ones (`items`).
 * @param {any} related  { items?, told?, sessions?: [{ id, title, date?, continues? }] } @returns {{ line: string, sessions: any[], told: number } | null}
 */
export function memorySaid(related) {
  const sessions = Array.isArray(related?.sessions) ? related.sessions : [];
  const told = Number(related?.told) || Number(related?.items) || 0;
  if (!sessions.length && !told) return null;
  // The chats this one continues (its lineage), then the latest ones of its folder.
  const arc = sessions.filter((/** @type {any} */ s) => s.continues).length;
  const recent = sessions.length - arc;
  const before = arc ? (arc === 1 ? "the chat this continues" : `the ${arc} chats this continues`) : "";
  const chats = recent ? (recent === 1 ? "your latest chat here" : `your ${recent} latest chats here`) : "";
  const kept = told ? `${told} ${told === 1 ? "memory" : "memories"}` : "";
  return { line: `Memory briefed the agent: ${[before, chats, kept].filter(Boolean).join(", ")}`, sessions, told };
}
