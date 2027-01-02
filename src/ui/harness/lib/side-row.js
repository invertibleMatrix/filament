// @ts-check
// A thread's row in words, wherever it is listed: the Agents tab (lib/side.js), Now (lib/now.js) and the phone's app.
// Whether it is a coding agent's own, whether it waits for you, its glyph, its one line of facts and who started it, and
// the list by what each needs of you. Without a document.
import { formatWorkedFor } from "./labels.js";
import { askWords, machineWords, teamWords, waitLine, whoOf, yourAsk } from "./agent-words.js";
import { cardIcon } from "./card-look.js";

/**
 * @typedef {import("./subagents.js").SubagentRow} SubagentRow
 * @typedef {import("./subagents.js").GuestRow} GuestRow
 */

/** Whether a row is one of a coding agent's own agents (AG-157). @param {SubagentRow | GuestRow} r @returns {r is GuestRow} */
export const isGuest = (r) => /** @type {any} */ (r).guest === true;

/**
 * Whether a thread waits for you (U12-D3): its agent asks you, or its changes wait for Apply. A coding agent's own never does: it is its agent's.
 * @param {SubagentRow | GuestRow} r
 */
export const needsYou = (r) => !isGuest(r) && (r.status === "running" ? !!yourAsk(r.progress) : (Number(r.work?.pending) || 0) > 0);

/**
 * A row's glyph (U12-D4): a team's worker its member's, any other agent of Filament's its card's, a coding agent's own
 * the bot.
 * @param {SubagentRow | GuestRow} r
 */
export const rowIcon = (r) => (isGuest(r) ? "bot" : r.team?.role ? whoOf(r).icon : cardIcon(r.card));

/**
 * A call in its one line, as a row and the strip say what an agent does now: "Read src/core/pool.js", cut at 60.
 * @param {{ name: string, args: string } | null | undefined} tool
 */
export function callWords(tool) {
  const call = tool ? `${tool.name} ${String(tool.args || "").split("\n")[0]}`.trim() : "";
  return call.length > 60 ? `${call.slice(0, 59)}…` : call;
}

/**
 * What an agent that asks you wants, in its row's few words: "wants to run npm test", cut at 60.
 * @param {NonNullable<ReturnType<typeof yourAsk>>} asking
 */
const askLine = (asking) => {
  const w = askWords(asking);
  const line = `${w.verb}${w.what ? ` ${String(w.what).split("\n")[0]}` : ""}`;
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
};

/**
 * What an agent's newest work spent and how long it has run or took, as its row says them: "$0.004", "2m 41s".
 * @param {SubagentRow} r @param {number} now
 */
export const rowFigures = (r, now) => {
  const last = r.exchanges.at(-1) || null;
  const running = r.status === "running";
  const end = last ? (last.endedAt ?? (running ? now : null)) : null;
  const ms = last && end != null ? Math.max(0, end - Number(last.startedAt)) : null;
  const spent = running ? r.progress?.spent : last?.spentUsd;
  return { usd: typeof spent === "number" && spent > 0 ? `$${spent.toFixed(spent < 0.1 ? 3 : 2)}` : "", took: ms != null ? formatWorkedFor(ms) : "" };
};

/**
 * A row of the list: the card's name, the first words of what it was asked, the one fact that matters most now — while
 * it works, the call it is in (U12-D3) — and on the right what it cost and how long it has run or took; `where`, the
 * machine one launched on another works on ("on Workstation"), for such a one alone.
 * @param {SubagentRow} r @param {number} now
 * @returns {{ name: string, task: string, fact: string, tone: "works" | "asks" | "ok" | "apply" | "warn" | "error", where?: string, right: string }}
 */
export function sideRow(r, now) {
  const last = r.exchanges.at(-1) || null;
  const running = r.status === "running";
  const pending = Number(r.work?.pending) || 0;
  const asking = running ? yourAsk(r.progress) : null;
  /** @type {[string, "works" | "asks" | "ok" | "apply" | "warn" | "error"]} */
  const [fact, tone] = running
    ? asking ? [askLine(asking), "asks"] : [waitLine(r) || callWords(r.progress?.tool) || "working", "works"]
    : r.status === "failed" ? ["failed", "error"]
    : r.status === "aborted" ? ["cut off", "error"]
    : pending ? [`${pending} file${pending === 1 ? "" : "s"} to apply`, "apply"]
    : r.status === "stopped" || r.status === "budget-stopped" ? ["stopped", "warn"]
    : last?.delivery === "sent" || last?.delivery === "auto" ? ["sent", "ok"]
    : ["answered", "ok"];
  const { usd, took } = rowFigures(r, now);
  // One on another machine says where, beside its state (the remote-agents plan's s-ui).
  const where = machineWords(r);
  return { name: r.card?.name || r.description, task: taskOf(r), fact, tone, ...(where ? { where } : {}), right: [usd, took].filter(Boolean).join(" · ") };
}

/**
 * What an agent works on, as its row and its thread's head lead with it: its newest exchange's words, else the task it
 * was launched with. @param {Pick<SubagentRow, "exchanges" | "description">} r
 */
export const taskOf = (r) => String(r.exchanges.at(-1)?.description || r.description || "");

/**
 * When an agent began its newest work: its newest exchange, else its start.
 * @param {{ startedAt?: number, exchanges?: readonly { startedAt: number }[] }} r
 */
export const rowAt = (r) => Number(r.exchanges?.at(-1)?.startedAt ?? r.startedAt) || 0;

/**
 * Running first, then by when the newest exchange began, newest first.
 * @template {{ status: string, startedAt: number, exchanges?: readonly { startedAt: number }[] }} T
 * @param {readonly T[]} rows @returns {T[]}
 */
const ordered = (rows) => [...rows].sort((a, b) => Number(b.status === "running") - Number(a.status === "running") || rowAt(b) - rowAt(a));

/**
 * The session's agents by what they need of you (HarnessV4_Tasks U12-D3): Needs you, Working, Done — newest first in
 * each. Every agent of the session stands in one: yours, the main agent's, a team's workers and the graph's (U12-D2),
 * those that start by themselves, and the coding agents' own, which Filament did not launch (AG-158). Who started each
 * is its row's tag (`whoTag`). A group with nobody in it is left out.
 * @param {readonly SubagentRow[]} rows @param {readonly GuestRow[]} [own]  the coding agents' own agents
 * @returns {{ id: "needs" | "works" | "done", title: string, rows: (SubagentRow | GuestRow)[] }[]}
 */
export function sideGroups(rows, own = []) {
  /** @type {(SubagentRow | GuestRow)[]} */
  const all = ordered([...rows, ...own]);
  const needs = new Set(all.filter(needsYou));
  return [
    { id: /** @type {const} */ ("needs"), title: "Needs you", rows: all.filter((r) => needs.has(r)) },
    { id: /** @type {const} */ ("works"), title: "Working", rows: all.filter((r) => r.status === "running" && !needs.has(r)) },
    { id: /** @type {const} */ ("done"), title: "Done", rows: all.filter((r) => r.status !== "running" && !needs.has(r)) },
  ].filter((g) => g.rows.length);
}

/**
 * Who started a thread, as the small tag on its row says it (U12-D2): yours, the main agent, a team's worker by its
 * team, a task of the graph, one that started by itself, a coding agent's own by whose it is.
 * @param {SubagentRow | GuestRow} r
 */
export function whoTag(r) {
  if (isGuest(r)) return `${r.of || "the coding agent"}'s own`;
  const team = String(r.team?.name || "").trim();
  if (team) return teamWords(team);
  if (r.task) return `task ${r.task}`;
  // (§10: "your agent", never "the main agent"; U13 revised: one your agent sent on a card you named says so)
  return r.origin === "self" ? "by itself" : r.origin === "agent" ? (/** @type {any} */ (r).heard ? "your agent — you named it" : "your agent") : "yours";
}
