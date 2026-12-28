// @ts-check
// What a chat's agent may do, in words, for the page's permission switch (composer/mode.js), its settings and the
// phone's app: the four modes (`MODES`), why a chat only reads (`readingWords`), a rule in force (`ruleWords`, `ruleFrom`),
// and what a switch answers a waiting call with (`switchWords`, `switchAnswer`).

/** The switch's options — the ids of `loop.permissions` in the settings schema; a test pins this list against it. */
export const MODES = [
  { id: "read-only", label: "Read-only", icon: "eye", tone: "var(--color-sys-blue)", warn: false, desc: "Reads, searches and runs commands that only read. Edits and other commands are refused." },
  { id: "edit", label: "Edit automatically", icon: "shieldCheck", tone: "var(--color-sys-green)", warn: false, desc: "Edits files in its folder and runs commands that only read on its own. Asks before other commands, and before writing outside its folder." },
  { id: "ask", label: "Ask before changes", icon: "hand", tone: "var(--color-sys-indigo)", warn: false, desc: "Asks before every edit and every command, except commands that only read." },
  { id: "auto", label: "Full access", icon: "shieldAlert", tone: "var(--color-sys-red)", warn: true, desc: "Edits and runs commands without asking." },
];
/** Read-only's row: the chip's face while the chat only reads (`setReading`). */
export const READ_ONLY = MODES.find((x) => x.id === "read-only") || MODES[0];
/**
 * Why a chat only reads whatever its mode: another agent or a workflow started it as an agent that only reads, by name.
 * @typedef {{ name: string }} Reading
 */

/**
 * Why the chat only reads now, naming the chat's own mode by its label: the chip's tip and the menu's first line, and
 * Ctrl+K's rows for one. @param {Reading} by @param {string} label
 */
export const readingWords = (by, label) =>
  `Another agent or a workflow started this chat as ${by.name} to read only: it changes no files, keeping ${label}'s read scope. Pick another agent here, or Standard agent, and the chat's own mode (${label}) applies.`;

/** Where a rule in force comes from, as its row says it. */
const RULE_FROM = { chat: "From Always allow in this chat", learned: "From Always allow in this project", session: "Set for this session", project: "Set for this project" };
/**
 * Where a rule the thread's lead on another machine keeps it to comes from (sessions/service.js `rulesInForceOf`): that
 * chat holds it while this one is its thread, so its row has no Forget. @param {RuleRow} r
 */
export const ruleFrom = (r) => (r.from === "lead" ? `Kept by its lead${r.on ? ` on ${r.on}` : " on another machine"}` : RULE_FROM[/** @type {keyof typeof RULE_FROM} */ (r.from)] || r.from);

/** The files a rule's pattern names, in words: `*.md` files, files with no extension, any file, else the glob itself. @param {string} p */
const filesOf = (p) => (p === "(no extension)" ? "files with no extension" : p === "*" ? "any file" : /^\*\.[^\\/*?]+$/.test(p) ? `${p} files` : p);

/**
 * One rule in force in words (HarnessV3-AtHome AH-D7): "Runs `npm test` without asking", "Never runs `rm *`", "Asks
 * before writing *.md files". A hand the words do not know is named as the rule names it: `mcp__notes__write_note(*)`.
 * @param {{ tool: string, pattern: string, verdict: string }} r
 */
export function ruleWords(r) {
  const p = String(r.pattern);
  /** [what it does, doing it, the thing] — `Runs`, `running`, the subject. */
  const [does, doing, what] =
    r.tool === "bash" || r.tool === "bash_background" || r.tool === "powershell" ? ["Runs", "running", `\`${p}\``]
    : r.tool === "write" ? ["Writes", "writing", filesOf(p)]
    : r.tool === "edit" ? ["Edits", "editing", filesOf(p)]
    : r.tool === "read" ? ["Reads", "reading", filesOf(p)]
    : r.tool === "web_fetch" ? ["Fetches", "fetching", p === "*" ? "any web page" : p]
    : r.tool === "web_search" ? ["Searches the web for", "searching the web for", p === "*" ? "anything" : p]
    : r.tool === "*" && p === "*" ? ["Runs", "running", "any tool"]
    : ["Runs", "running", `${r.tool}(${p})`];
  if (r.verdict === "deny") return `Never ${does.toLowerCase()} ${what}`;
  // `review`: a rule of before 0.9.98, which asks now (agent/rules.js `rulesFrom`).
  if (r.verdict === "ask" || r.verdict === "review") return `Asks before ${doing} ${what}`;
  return `${does} ${what} without asking`;
}

/**
 * The words a switch answers a waiting call with (HarnessV3-AtHome AH-F1), marked as a switch, so the call is judged
 * again under the mode now in force — it runs, is refused, or asks again: the session's own call, and each worker's
 * (HarnessV3-Views V3). Null for Ask, under which the call would only ask again, and for an unknown mode.
 * @param {string | null | undefined} mode  the mode in force after the switch
 * @returns {string | null}
 */
export function switchWords(mode) {
  const m = MODES.find((x) => x.id === mode);
  return !m || m.id === "ask" ? null : `Switched to ${m.label}`;
}

/**
 * What the switch says when it moves while the session's own permission waits: its words (`switchWords`), sent as the
 * next message. Null when the newest turn waits on no permission — a question is answered in words.
 * @param {any} turn  the chat's newest turn @param {string | null | undefined} mode  the mode in force after the switch
 * @returns {string | null}
 */
export function switchAnswer(turn, mode) {
  return turn?.paused?.kind === "permission" ? switchWords(mode) : null;
}

/** A row of the session's rulesInForce (HarnessV3-AtHome AH-D7). @typedef {{ tool: string, pattern: string, verdict: string, from: string, on?: string }} RuleRow */
