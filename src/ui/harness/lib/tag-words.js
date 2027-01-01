// @ts-check
// Which saved agents a draft names with an `@` (HarnessV4_Tasks E15, HarnessV4_OneAgent_Plan OA2), of its words and the
// cards alone, for the page (read through agent-cards.js) and for the phone's app: those it starts with, which it is
// then for (`leadingTags`, `addressed`), and those further on, for the main agent to use (`usesIn`).
import { CHAT_LINK } from "./labels.js";

/** @typedef {import("./agent-cards.js").AgentCard} AgentCard */

/**
 * A range named in a draft: the one token `since:<ref>` at the start of what follows the tags (AG-81) —
 * `@security since:v1.2 what broke?`. Anything else is the question's own text.
 * @param {string} question @returns {{ changes: string | null, question: string }}
 */
export function leadingRange(question) {
  const m = /^(since:[A-Za-z0-9_@][A-Za-z0-9_.\/@^~{}-]*)(?:\s+|$)/.exec(String(question || ""));
  return m ? { changes: m[1], question: String(question).slice(m[0].length) } : { changes: null, question: String(question || "") };
}

/** A tag at the start of what is left of a draft: `@` and 2 to 24 letters, digits and dashes — never a path, which has a dot or a slash. */
const TAG_AT_START = /^@([A-Za-z][A-Za-z0-9-]{1,23})[,:]?(?=\s|$)/;

/**
 * The `@words` a draft starts with, one after another, as typed (each once), and what follows them. A word later in
 * the message is the message's own text.
 * @param {string} text @returns {{ words: string[], question: string }}
 */
export function leadingTags(text) {
  let rest = String(text || "").replace(/^\s+/, "");
  /** @type {string[]} */
  const words = [];
  for (;;) {
    const m = TAG_AT_START.exec(rest);
    if (!m) break;
    if (!words.some((w) => w.toLowerCase() === m[1].toLowerCase())) words.push(m[1]);
    rest = rest.slice(m[0].length).replace(/^\s+/, "");
  }
  return { words, question: rest };
}

/**
 * The draft as the + menu's Ask an agent leaves it, and where the caret goes: an `@` at its start for the agent to
 * pick — or, where its leading tags already address saved agents, after the last of them, so the draft stays theirs
 * and the one picked joins them (the 9 plausible of 10-19: "@ " before "@pm …" made the draft the main agent's).
 * @param {string} value @param {boolean} tagged  whether its leading tags address saved agents
 * @returns {{ value: string, caret: number }}
 */
export function askDraft(value, tagged) {
  const v = String(value || "").replace(/^\s+/, "");
  // `question` is what follows the leading tags: the end of the draft as it was written.
  const rest = tagged ? leadingTags(v).question : v;
  const head = tagged ? v.slice(0, v.length - rest.length).replace(/\s*$/, " ") : "";
  return { value: `${head}@${rest ? ` ${rest}` : ""}`, caret: head.length + 1 };
}

/**
 * Whom a draft is for. `to`: the saved agents it starts by naming, where every leading `@word` names one — the
 * message is then theirs, and the main agent hears nothing. `unknown`: leading `@words` that name no agent, as typed;
 * with any, the message is not the agents'. `question`: the draft without its leading tags — and, where it is the
 * agents', without the range it names first (`since:v1.2`), which is `changes`: the change each is handed as a patch.
 * @param {string} text @param {readonly AgentCard[]} cards
 * @returns {{ to: AgentCard[], unknown: string[], question: string, changes: string | null }}
 */
export function addressed(text, cards) {
  const { words, question } = leadingTags(text);
  /** @type {AgentCard[]} */
  const to = [];
  /** @type {string[]} */
  const unknown = [];
  for (const w of words) {
    const card = cards.find((c) => c.tag === w.toLowerCase());
    if (card) to.push(card);
    else unknown.push(w);
  }
  if (unknown.length || !to.length) return { to: [], unknown, question, changes: null };
  const range = leadingRange(question);
  return { to, unknown, question: range.question, changes: range.changes };
}

/**
 * A tag past a draft's start: `@` after a space, an opening bracket or a quote — never in an address (`a@b.dev`) — and
 * never followed by what makes it a path (`@src/app.js`, `@notes.md`). A sentence's full stop after it is no path.
 */
const TAG_IN_TEXT = /(^|[\s([{"'“‘])@([A-Za-z0-9][A-Za-z0-9-]{1,23})(?![A-Za-z0-9_/\\-]|\.[A-Za-z0-9])/g;
/** Code in a draft — a fence, or a span in backticks — whose `@words` are code, not tags. */
const CODE_IN_TEXT = /```[\s\S]*?(?:```|$)|`[^`\n]*`/g;

/**
 * The saved agents a draft to the main agent names with an `@` past its start (HarnessV4_OneAgent_Plan OA2, L27):
 * each once, in the draft's order. Nothing starts at Send: the message goes to the main agent with Filament's line
 * telling it to use them, and the line over the box says so ("For your agent to use"). None for a draft that is the
 * agents' own (`addressed`) or a command, and none in code.
 * @param {string} text @param {readonly AgentCard[]} cards
 * @returns {AgentCard[]}
 */
export function usesIn(text, cards) {
  /** @type {AgentCard[]} */
  const out = [];
  for (const typed of tagsPast(text, cards)) {
    const word = typed.toLowerCase();
    const card = cards.find((c) => c.tag === word);
    if (card && !out.includes(card)) out.push(card);
  }
  return out;
}

/**
 * The `@words` past a draft's start that name no saved agent (HarnessV4_OneAgent_Plan OA-D11, L4: "QA doesn't exist
 * yet"): each once, as typed, in the draft's order — the composer holds such a draft once, and Enter again sends it as
 * written. Where `usesIn` finds none, as it finds none.
 * @param {string} text @param {readonly AgentCard[]} cards @returns {string[]}
 */
export function unknownTagsPast(text, cards) {
  /** @type {string[]} */
  const out = [];
  for (const typed of tagsPast(text, cards)) {
    const word = typed.toLowerCase();
    if (!cards.some((c) => c.tag === word) && !out.some((w) => w.toLowerCase() === word)) out.push(typed);
  }
  return out;
}

/**
 * The `@words` a draft to the main agent holds past its start, as typed, in order — none in code, in a command, or in
 * a draft that is the agents' own (`addressed`).
 * @param {string} text @param {readonly AgentCard[]} cards @returns {string[]}
 */
function tagsPast(text, cards) {
  const draft = String(text || "").trim();
  if (!draft || draft.startsWith("/") || addressed(draft, cards).to.length) return [];
  // Code's `@words` are code, and a tagged chat's title is its name (labels.js `CHAT_LINK`): neither names an agent.
  const words = leadingTags(draft).question.replace(CODE_IN_TEXT, " ").replace(CHAT_LINK, " ");
  return [...words.matchAll(TAG_IN_TEXT)].map((m) => m[2]);
}
