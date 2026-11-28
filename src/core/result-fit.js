// @ts-check
// What of a tool's answer reaches a model (s6 g-results): whole where it fits the budget its reader keeps whole — an
// agent's program's, as a probe measured it (core/tool-limits.js `results`) —, else its head and Filament's pointer to
// the whole, kept by Filament (app/result-store.js), which `filament_recall` reads back a part at a time, each part
// within the same budget, so the parts join to every character of it. Pure.

import { shortHash } from "./hash.js";
import { headBytes } from "./text.js";

/**
 * How much of a probed limit a budget takes: the probe's sweep found the cut between two lengths, and an agent that
 * counts its own way (Codex: tokens as bytes / 4) cuts denser words sooner than its plain ones, which bytes measure.
 */
const MARGIN = 0.9;
/** Room a head or a part keeps for Filament's line after it. */
export const LINE_ROOM = 400;
/** The least budget a part is read in, its line's room beside it: every read moves on. */
export const LEAST_BUDGET = 2_000;

/** A whole answer's pointer: the first eight hex digits of its text's hash (sessions/shapes.js `resultRef`). @param {string} text */
export const pointerOf = (text) => shortHash(String(text ?? ""), 8);

/**
 * The bytes of an answer an agent's program hands its model whole, a margin under what its probe measured; null where
 * none was measured or it cut none. @param {{ results?: { wholeUpTo: number | null, past: string | null } } | null | undefined} limits
 */
export function resultBudget(limits) {
  const r = limits?.results;
  return r && typeof r.wholeUpTo === "number" && r.wholeUpTo > 0 && r.past ? Math.max(LEAST_BUDGET, Math.floor(r.wholeUpTo * MARGIN)) : null;
}

/** The call that reads a kept answer on from a place, as the model writes it. @param {string} ref @param {number} from */
export const recallCall = (ref, from) => `filament_recall({ result: "r:${ref}", from: ${from} })`;

/**
 * As much of `text` from its start as `budget` bytes hold (LEAST_BUDGET's less its line's room at least, so never
 * none), ended after a line where one ends in its last fifth: a part reads as lines where it can.
 * @param {string} text @param {number} budget
 */
function partFrom(text, budget) {
  // Its first `budget` characters hold at least `budget` bytes (a character is one or more): the rest of a long answer
  // is never encoded to take a part of it. Never cut inside a pair.
  const end = Math.max(0, Math.floor(budget));
  const c = text.charCodeAt(end - 1);
  const most = headBytes(text.length > end ? text.slice(0, c >= 0xd800 && c <= 0xdbff ? end + 1 : end) : text, budget);
  if (most.length === text.length) return most;
  const nl = most.lastIndexOf("\n");
  return nl >= Math.floor(most.length * 0.8) ? most.slice(0, nl + 1) : most;
}

/** @param {number} n */
const count = (n) => n.toLocaleString("en-US");

/**
 * An answer within `budget` bytes: whole where it fits, else its head and the line that says how much more is kept and
 * the call that reads on from where the head ends. `ref`: the whole's pointer, kept by the caller; null where it could
 * not be kept, the line then saying so and `why`.
 * @param {string} text @param {number} budget @param {string | null} ref @param {string} [why]
 * @returns {{ text: string, cut: boolean }}
 */
export function fitAnswer(text, budget, ref, why = "") {
  if (Buffer.byteLength(text) <= budget) return { text, cut: false };
  const head = partFrom(text, Math.max(LEAST_BUDGET, budget) - LINE_ROOM);
  const more = `${count(text.length - head.length)} more characters of this answer (${count(text.length)} in all)`;
  const line = ref ? `${more} are kept whole; ${recallCall(ref, head.length)} reads on from here, a part at a time` : `${more} could not be kept${why ? ` (${String(why).slice(0, 160)})` : ""}: ask the tool for less of it`;
  return { text: `${head}\n…[Filament: ${line}]`, cut: true };
}

/** A part an agent's program hands its model as words: a text part, or a resource's text. @param {any} c */
const isWords = (c) => (c?.type === "text" && typeof c.text === "string") || (c?.type === "resource" && typeof c.resource?.text === "string");

/** A part's words: a resource's after the line naming it. @param {any} c @returns {string} */
const wordsOf = (c) => (c.type === "text" ? c.text : `${c.resource.uri ? `[${c.resource.uri}]\n` : ""}${c.resource.text}`);

/**
 * The words of an MCP tool's answer: its text parts and its resources' texts, joined as an agent's program joins them;
 * its structured content where it said nothing else. @param {any} result
 */
export const answerText = (result) => {
  const words = (Array.isArray(result?.content) ? result.content : []).filter(isWords);
  if (words.length) return words.map(wordsOf).join("\n");
  return result?.structuredContent != null ? JSON.stringify(result.structuredContent) : "";
};

/**
 * An MCP tool's answer whose words are past `budget`: their head and the pointer to them whole (`ref`, kept by the
 * caller; null where they could not be kept, with `why`) in one text part, its other parts after it as they were; its
 * structured content, which says the same whole, left out with them.
 * @param {any} result @param {number} budget @param {string | null} ref @param {string} [why]
 */
export function fittedResult(result, budget, ref, why = "") {
  const { structuredContent: _whole, ...rest } = result;
  const parts = Array.isArray(result?.content) ? result.content : [];
  return { ...rest, content: [{ type: "text", text: fitAnswer(answerText(result), budget, ref, why).text }, ...parts.filter((/** @type {any} */ c) => !isWords(c))] };
}

/**
 * A part of a kept answer from character `from`, within `budget` bytes with the line after it, on a line of its own
 * (`partText` takes it off): where the next part starts and the call that reads it, or that it is the answer's end. A
 * `from` past the end reads none.
 * @param {string} text @param {number} from @param {number} budget @param {string} ref
 * @returns {{ text: string, from: number, to: number, chars: number }}
 */
export function partOf(text, from, budget, ref) {
  let start = Math.max(0, Math.min(text.length, Math.floor(Number(from) || 0)));
  // Never inside a character: a low half of a pair starts with its high one.
  const c = text.charCodeAt(start);
  if (start > 0 && c >= 0xdc00 && c <= 0xdfff) start--;
  if (start >= text.length) return { text: `[Filament: the answer has ${count(text.length)} characters; nothing is past ${count(start)}]`, from: start, to: start, chars: text.length };
  const part = partFrom(text.slice(start), Math.max(LEAST_BUDGET, budget) - LINE_ROOM);
  const to = start + part.length;
  const line = to >= text.length
    ? `[Filament: characters ${count(start)} to ${count(to)} of ${count(text.length)}: the answer's end]`
    : `…[Filament: characters ${count(start)} to ${count(to)} of ${count(text.length)}; ${recallCall(ref, to)} reads the next part]`;
  return { text: `${part}\n${line}`, from: start, to, chars: text.length };
}

/**
 * What a head or a part holds of the answer, its line after it taken off: the parts of one, joined, are the whole.
 * @param {string} text
 */
export function partText(text) {
  const at = Math.max(text.lastIndexOf("\n…[Filament: "), text.lastIndexOf("\n[Filament: characters "));
  return at >= 0 ? text.slice(0, at) : text;
}
