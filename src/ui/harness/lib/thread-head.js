// @ts-check
// What a thread says of itself (core/threads.js; the owner's design of 12-01, "Left bar, limits and threads", screen 7:
// inside one): its header tags it "Thread" after its name and says the model it runs on and the plan window its account
// spends; its brief's card says at its foot how it asks — its mode, "same as its lead" while its lead's is the same —,
// the branch it works on, and that it writes to its lead by letter; its box, while nothing runs in it, says the person's
// words come before the brief. A chat that is no thread says none of it. DOM-free: the header, the brief's card and the
// box draw them.
import { fullestOf, gaugeOf, glanceOf, othersOf, readsAs } from "../../lib/accounts.js";
import { LEVELS, levelWords } from "./families.js";
import { makerOf } from "./makers.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/**
 * The account a thread's turns spend, as its header's pill says it: the account's name, its fullest window at a glance,
 * the tone that reads in, and its gauge's share (null with nothing to read) and how its window reads (`readsAs`).
 * @typedef {{ name: string, glance: string, tone: "" | "warn" | "error", share: number | null, reads: string }} AccountPill
 */
/**
 * A thread's own words: its model's maker and the model with its effort ("GPT-5.5 · high"), its account's pill (null
 * where none says who it runs as), and its brief's foot — how it asks, its branch ("" where git names none), its letters.
 * A thread on another machine's stand-in says where it runs instead of its model and account (`there`: "Runs on
 * Studio", "" for a thread here), its branch the one its work comes back onto here.
 * @typedef {{ maker: import("./makers.js").Maker, model: string, account: AccountPill | null, asks: string, branch: string, letters: string, there?: string }} ThreadHead
 */

/** A thread's tag in its header, after its name. */
export const THREAD_TAG = "Thread";
/** What a thread's box says while nothing runs in it. */
export const THREAD_HINT = "Write in this thread. What you write counts before the lead's brief.";
/** How a thread reaches its lead, at its brief's foot. */
export const THREAD_LETTERS = "Writes to the lead by letter";

/**
 * What a thread on another machine's stand-in says in its box's bar: where it runs and its state there, and where it is
 * written in — there, and by its lead's agent's letters. @param {{ machine: { name: string }, state: string, why?: string | null }} t
 */
export function standInWords(t) {
  const on = t.machine.name;
  const state =
    t.state === "away"
      ? `; ${on} does not answer now${t.why ? ` (${t.why})` : ""}`
      : t.state === "ended"
        ? `; it is out of reach${t.why ? `: ${t.why}` : ""}`
        : t.state === "asks"
          ? "; it asks you there"
          : t.state === "works"
            ? "; it is at work there"
            : "";
  return `This thread runs on ${on}${state}. Write in it there; its lead's agent writes to it by letter.`;
}

/** Each permission mode (`loop.permissions`) in a word, as a thread's brief's foot names its own. */
const MODE_WORDS = Object.freeze({ "read-only": "Read-only", ask: "Ask", edit: "Edit", auto: "Full access" });

/**
 * A permission mode in a word, as a thread's brief's foot and the card of the threads a turn started name it; "" for
 * a mode not known. @param {string | null | undefined} mode
 */
export const modeWord = (mode) => (mode ? /** @type {Record<string, string>} */ (MODE_WORDS)[mode] || "" : "");

/**
 * How a thread asks, at its brief's foot: its mode in a word, and "same as its lead" where its lead's mode in force is
 * the same ("Edit, same as its lead"); the word alone where its lead's differs or is not known; "" for a mode not known.
 * @param {string | null | undefined} mode  the thread's `loop.permissions` in force @param {string | null | undefined} lead  its lead's
 */
export function threadAsksWords(mode, lead) {
  const word = modeWord(mode);
  return word && mode === lead ? `${word}, same as its lead` : word;
}

/**
 * The account a thread's turns spend, as its header's pill says it (`AccountPill`): named by its agent ("Codex") where
 * that agent has this one account on, by its own name ("Default", "Work") where it has more; its fullest window as
 * the chat's hover card says it (lib/chat-card.js: `glanceOf`, "5h 22%"). Null where the agent has not said who it runs
 * as, or nobody is signed in — an API key's chat, a model no coding agent runs.
 * @param {AgentRow | null | undefined} row @param {AgentRow[]} rows  every account the page keeps
 * @returns {AccountPill | null}
 */
export function accountPillOf(row, rows) {
  const a = row?.account;
  if (!row || !a?.identity || a.signedOut || a.identity.kind === "none") return null;
  const g = glanceOf(a);
  return {
    name: othersOf(rows || [], row).length ? row.label || "Default" : row.agentName,
    glance: [g.tag, g.figure].filter(Boolean).join(" "),
    tone: g.tone,
    share: gaugeOf(a),
    reads: readsAs(a, fullestOf(a)),
  };
}

/**
 * What a thread says of itself (`ThreadHead`); null for a chat that is no thread (`from`: the chat whose agent started
 * it, labels.js `threadsLinked`). Its model's maker reads the model it runs on and its coding agent; the model in words is
 * the model chip's, its effort after it where one is set.
 * @param {{ from: { id: string } | null, model: string, agent?: string | null, words: string, effort?: string | null,
 *   account: AgentRow | null, rows: AgentRow[], mode?: string | null, lead?: string | null, branch?: string,
 *   there?: { machine: { name: string }, branch: string | null } | null }} x
 *   `mode`: the thread's `loop.permissions` in force; `lead`: its lead's; `branch`: the branch its folder is on;
 *   `there`: a thread on another machine's, by its stand-in (the transcript's `remote`)
 * @returns {ThreadHead | null}
 */
export function threadHeadOf(x) {
  if (!x.from) return null;
  const maker = makerOf({ model: x.model, agent: x.agent || null });
  // Its model, its mode and its account are that machine's: its foot says where it runs.
  if (x.there) return { maker, model: "", account: null, asks: "", branch: String(x.there.branch || ""), letters: THREAD_LETTERS, there: `Runs on ${x.there.machine.name}` };
  const effort = x.effort && Object.hasOwn(LEVELS, x.effort) ? levelWords(x.effort).toLowerCase() : "";
  return {
    maker,
    model: [x.words || maker.model, effort].filter(Boolean).join(" · "),
    account: accountPillOf(x.account, x.rows),
    asks: threadAsksWords(x.mode, x.lead),
    branch: String(x.branch || ""),
    letters: THREAD_LETTERS,
  };
}
