// @ts-check
// What stood in an agent's window, read from what a fake agent logged of all it was handed (FAKE_ACP_SEEN,
// FAKE_CODEX_SEEN, FAKE_SDK_LOG): a window begins as a session opens and anew at each compaction, and holds every word
// that reached the agent's model since — its prompts, what Filament said beside them, its hooks' words, Filament's tools'
// answers — and the instructions its session opened with, which every compaction leaves standing.
import { callsIn } from "./fake-calls.js";
import { estimateTokens } from "../../src/core/tokens.js";

/** @typedef {{ what: string, text: string }} Part  one thing the agent was handed, as it was: `prompt`, `beside`, `history`, `hook`, `answer` */
/** @typedef {{ session: string, after: "open" | "compacted", system?: string, parts: Part[] }} Window */

/** The fake Cursor SDK's log in the words of the others': each event that is something its agent was handed. @param {any} l */
const ofCursor = (l) => {
  const what = { create: "open", compacted: "compacted", send: "prompt", ...(l.takes ? { steer: "beside" } : {}), "ctool-answer": "answer" }[String(l.event)];
  return what ? { what, sessionId: l.agentId, text: l.prompt ?? l.text } : {};
};

/** The windows of the sessions in a fake's log, in the order they began. @param {string} file @returns {Window[]} */
export function windowsIn(file) {
  /** @type {Window[]} */
  const all = [];
  /** @type {Map<string, Window>} */
  const now = new Map();
  /** @param {string} session @param {"open" | "compacted"} after @param {string} [system] */
  const begin = (session, after, system = now.get(session)?.system) => {
    const w = { session, after, ...(system ? { system } : {}), parts: [] };
    now.set(session, w);
    all.push(w);
    return w;
  };
  for (const c of callsIn(file)) {
    const l = c.what ? c : ofCursor(c);
    const session = String(l.sessionId);
    if (l.what === "open") begin(session, l.what, [l.system, l.mcpInstructions].filter(Boolean).map(String).join("\n"));
    else if (l.what === "compacted") begin(session, l.what);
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
  for (const text of [w.system || "", ...w.parts.map((p) => p.text)]) {
    const lines = text.split("\n").map((s) => s.trim()).filter(Boolean);
    for (const line of lines) if (line.length >= LEAST) times.set(line, (times.get(line) || 0) + 1);
    // Short lines may each stand twice; three in a row that do are a block said again.
    for (let i = 2; i < lines.length; i++) {
      const three = lines.slice(i - 2, i + 1);
      if (three.every((l) => l.length < LEAST) && three.join("").length >= LEAST) times.set(three.join(" / "), (times.get(three.join(" / ")) || 0) + 1);
    }
  }
  return [...times].filter(([, n]) => n > 1).map(([line, n]) => ({ line, more: n - 1, tokens: (n - 1) * estimateTokens(line) })).sort((a, b) => b.tokens - a.tokens);
}

/** What these parts weigh together, estimated. @param {readonly Part[]} parts */
export const weightOf = (parts) => parts.reduce((n, p) => n + estimateTokens(p.text), 0);
