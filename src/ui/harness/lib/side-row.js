// @ts-check
// A thread's row in words, wherever it is listed: the Agents tab (lib/side.js), Now (lib/now.js) and the phone's app.
// Whether it is a coding agent's own, whether it waits for you, its glyph, and its one line of facts. Without a document.
import { formatWorkedFor } from "./labels.js";
import { askWords, machineWords, waitLine, whoOf, yourAsk } from "./agent-words.js";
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
