// @ts-check
// Where a turn's answer begins. An agent ends its turn on its report; Filament may send it back then — tasks left
// running, an envelope still sealed — and it ends again on a line of its own. The archive keeps that last message alone
// as the turn's `final`, and the report among its work (the owner's of 2027-01-02: a report seen as the turn ended, gone
// from the page a second later). Every reader of a turn's answer reads the messages before its last through here.
import { isModelMessage, resultsOf, toolsOfTurn } from "./tool-vocab.js";
import { FILAMENT_HEAD } from "./relay-words.js";

/** How far back from a turn's end its answer is looked for, in messages of its work: a stretch of work no longer than this past a page's end rides with that page. */
export const ANSWER_REACH = 60;

/** The task graph's calls that only keep its record, by their cards' titles; the page's own copy is lib/labels/folds.js `RECORD_TASK_TITLES`. */
const RECORD_TASK_TITLES = new Set(["Add a task", "Add tasks", "Pause a task", "Mark a task done", "Change a task", "Change tasks", "Drop a task", "Drop tasks", "Close the task graph", "Read the task graph", "Keep it with the graph", "Read what the graph keeps", "Find in the task graph"]);

/**
 * Whether a call only keeps the turn's own record: its plan ticked, its task graph's record moved, a memory noted. The
 * page tells them alike (lib/labels/folds.js `keepsRecord`, held to this one by test/turn-answer.test.js).
 * @param {{ name?: string, card?: { kind?: string, title?: string } | null } | null | undefined} call
 */
export function keepsRecord(call) {
  const kind = call?.card?.kind;
  if (kind === "todo") return true;
  if (kind === "tasks") return RECORD_TASK_TITLES.has(String(call?.card?.title || ""));
  return [call?.name, kind === "other" ? call?.card?.title : ""].some((n) => /^filament_memory_(remember|correct|confirm|close|forget)$/.test(String(n || "").replace(/^mcp__filament__/, "")));
}

/** A message's texts, whatever its shape. @param {any} m @returns {string[]} */
const textsOf = (m) => (typeof m?.content === "string" ? [m.content] : Array.isArray(m?.content) ? m.content.filter((/** @type {any} */ b) => b?.type === "text" || b?.type === "output_text").map((/** @type {any} */ b) => String(b.text || "")) : []).filter((/** @type {string} */ t) => t.trim());

/** Words Filament put to the agent itself, never the person's nor another agent's. @param {string} text */
const filamentSaid = (text) => text.startsWith("[Filament") || text.startsWith(FILAMENT_HEAD);

/**
 * Where a turn's answer begins among its work: the first of the messages right before its last one that said words, with
 * nothing between but thinking, calls that keep the turn's own record and what those returned, and Filament's own words.
 * The work's length where the last message is the whole answer. Messages are read from the end, and no further than the
 * first that did work.
 * @param {number} total  how many messages the work has @param {(i: number) => any} read  one of them
 * @param {"anthropic" | "openai"} format
 */
export function answerStart(total, read, format) {
  let from = total;
  for (let i = total - 1; i >= 0 && i >= total - ANSWER_REACH; i--) {
    const m = read(i);
    if (!m) break;
    const said = textsOf(m);
    if (!isModelMessage(m)) {
      if (!said.every(filamentSaid) || (!said.length && !resultsOf(m, format).length)) break;
      continue;
    }
    const made = (Array.isArray(m.content) ? m.content : []).filter((/** @type {any} */ b) => b?.type === "tool_use" || b?.type === "server_tool_use").length + (Array.isArray(m.tool_calls) ? m.tool_calls.length : 0);
    const calls = toolsOfTurn([m], format);
    if (m.type === "function_call" || calls.length !== made || !calls.every(keepsRecord)) break;
    if (said.length) from = i;
  }
  return from;
}

/**
 * A turn's answer in words: what it said from `answerStart` on, then its last message.
 * @param {readonly any[]} work  its work, or the end of it @param {any} final  its last message, or that message's blocks
 * @param {"anthropic" | "openai"} [format]
 */
export function answerText(work, final, format = "anthropic") {
  const before = work.slice(answerStart(work.length, (i) => work[i], format)).filter(isModelMessage);
  return [...before, Array.isArray(final) ? { content: final } : final].map((m) => textsOf(m).join("\n").trim()).filter(Boolean).join("\n\n");
}
