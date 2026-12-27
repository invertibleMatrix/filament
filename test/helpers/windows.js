// @ts-check
// What stood in an agent's window, read from what a fake agent logged of all it was handed (FAKE_ACP_SEEN,
// FAKE_CODEX_SEEN): a window begins as a session opens and anew at each compaction, and holds every word that reached
// the agent's model since — its prompts, what Filament said beside them, its hooks' words, Filament's tools' answers.
import { callsIn } from "./fake-calls.js";
import { estimateTokens } from "../../src/core/tokens.js";

/** @typedef {{ what: string, text: string }} Part  one thing the agent was handed, as it was: `prompt`, `beside`, `history`, `hook`, `answer` */
/** @typedef {{ session: string, after: "open" | "compacted", parts: Part[] }} Window */

/** The windows of the sessions in a fake's log, in the order they began. @param {string} file @returns {Window[]} */
export function windowsIn(file) {
  /** @type {Window[]} */
  const all = [];
  /** @type {Map<string, Window>} */
  const now = new Map();
  /** @param {string} session @param {"open" | "compacted"} after */
  const begin = (session, after) => {
    const w = { session, after, parts: [] };
    now.set(session, w);
    all.push(w);
    return w;
  };
  for (const l of callsIn(file)) {
    const session = String(l.sessionId);
    if (l.what === "open" || l.what === "compacted") begin(session, l.what);
    else if (["prompt", "beside", "history", "hook", "answer"].includes(l.what) && l.text)
      (now.get(session) || begin(session, "open")).parts.push({ what: l.what, text: String(l.text) });
  }
  return all;
}

/** Words shorter than this may stand twice: a heading, a list's own line. */
const LEAST = 60;

/**
 * The lines that stand more than once in a window, each with how many more times than once.
 * @param {Window} w @returns {{ line: string, more: number, tokens: number }[]}
 */
export function saidTwice(w) {
  /** @type {Map<string, number>} */
  const times = new Map();
  for (const p of w.parts) for (const line of p.text.split("\n").map((s) => s.trim())) if (line.length >= LEAST) times.set(line, (times.get(line) || 0) + 1);
  return [...times].filter(([, n]) => n > 1).map(([line, n]) => ({ line, more: n - 1, tokens: (n - 1) * estimateTokens(line) })).sort((a, b) => b.tokens - a.tokens);
}

/** What a part weighs, estimated. @param {Part} p */
export const weightOf = (p) => estimateTokens(p.text);
