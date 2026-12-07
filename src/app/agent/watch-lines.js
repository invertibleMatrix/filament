// @ts-check
// Live one-line status parts of running sub-agents: how long an active model call has run and streamed (`callWords`),
// each running sub-agent's status parts (`watchParts`), and the lines a timed-out wait appends (`runningWatch`). Pure
// over progress snapshots and clock time.
import { aboutTokens, durationWords } from "../../core/text.js";
import { unnoticed } from "../../core/notices.js";
import { checkingWords, sentBackWords } from "./check.js";

/** A count in words, the way the watch says a compaction's. @param {number} n */
const times = (n) => (n === 1 ? "once" : `${n} times`);

/** A call that waits for the developer, as the watch says it. @param {NonNullable<import("./subagents.js").Progress["asking"]>} q */
export const waitsOn = (q) => `may it run ${q.tool} \`${unnoticed(q.args)}\`?`;

/**
 * A worker's running model call in the watch's words (HarnessV3-FailurePoints §5.1 item 1): how long it has run, what
 * has streamed, and how long since its newest byte — "model call 6 min · about 9,800 tokens of thinking so far · last
 * byte 1 s ago". A stuck call reads as one: its last byte long ago.
 * @param {import("./subagents.js").RunningCall} c @param {number} at  the clock that stamped it, now
 */
export function callWords(c, at) {
  const streamed = [c.thinking > 0 ? `${aboutTokens(c.thinking)} of thinking` : "", c.text > 0 ? `${aboutTokens(c.text)} of text` : ""].filter(Boolean).join(" and ");
  return `model call ${durationWords(at - c.began)}${streamed ? ` · ${streamed} so far` : ""} · ${c.lastAt != null ? `last byte ${durationWords(at - c.lastAt)} ago` : "nothing streamed yet"}`;
}

/**
 * How a running sub-agent stands now, part by part: its round (or that it is starting), that Filament sent it back, its
 * check having failed, and Filament's check of its report while that runs (TG2-D45), the developer's answer it waits
 * for — by its question's number, which an answer names (HarnessV3-TaskGraph-v2 TG2-D42) — the wait it is in or its
 * running model call, its newest tool, how full its context window is, its compactions and its newest words — each part
 * only when there is something to say.
 * @param {{ progress: import("./subagents.js").Progress }} sa  the registry's view of it, with its progress
 * @param {number} at  the registry's now
 * @returns {string[]}
 */
export function watchParts(sa, at) {
  const p = sa.progress;
  const c = p.context;
  const last = p.compactions.at(-1);
  const parts = [
    p.round ? `round ${p.round}` : "starting",
    p.bounce && sentBackWords(p.bounce),
    p.check && checkingWords(p.check, at),
    p.asking && `waiting for the developer's answer (ask ${p.asking.n}) — ${waitsOn(p.asking)}`,
    p.wait || (p.call && callWords(p.call, at)),
    p.tool && `last tool ${p.tool.name}${p.tool.args ? ` \`${p.tool.args}\`` : ""}`,
    c && (c.window ? `context ≈${c.tokens.toLocaleString()} of ${c.window.toLocaleString()} tokens (${Math.round((c.tokens / c.window) * 100)}%)` : `context ≈${c.tokens.toLocaleString()} tokens`),
    last && `compacted ${times(p.compactions.length)}, ${p.compactions.length === 1 ? "at" : "the newest at"} round ${last.round} (${last.how})`,
    p.words && `newest words: "${p.words}"`,
  ];
  return /** @type {string[]} */ (parts.filter(Boolean));
}

/**
 * One running sub-agent in a timed-out wait's words: its card tag, id, description, and live progress.
 * @param {{ id: string, description: string, card?: { tag?: string }, progress: import("./subagents.js").Progress }} sa
 * @param {number} at
 */
export function runningLine(sa, at) {
  const who = sa.card?.tag || "sub-agent";
  return `- ${who} ${sa.id} ("${sa.description}"): ${watchParts(sa, at).join(" · ")}`;
}

/**
 * Running sub-agents of a session, in the order given, as appended to a timed-out wait: "" when none is running.
 * @param {readonly { id: string, description: string, card?: { tag?: string }, progress: import("./subagents.js").Progress }[]} running
 * @param {number} at
 */
export function runningWatch(running, at) {
  return running.length ? `Sub-agents still running (${running.length}):\n${running.map((s) => runningLine(s, at)).join("\n")}` : "";
}
