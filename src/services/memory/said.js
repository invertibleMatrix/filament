// @ts-check
// What a past session's turn said, as recall quotes it (F5: past words, listed apart from claims): the one sentence of
// the turn's text that holds the most of what was searched for, whole, or nothing at all. The full-text index finds a
// turn by a word wherever the word stands — in a path, a link's target, a JSON string, a command — and its window of a
// dozen words around the hit cut through those: "…Razer/.[gemini/antigravity-acp/mcp/filament]/[tasks.json]) * [`[
// envelope.json]`](file:///C…" told the reader nothing (the owner's of 12-02). Structural, no word list, in any script:
// a sentence is one where, its code spans, links' targets, addresses and paths set aside, what is left is words —
// letters make up most of it, and there are enough of them; a fenced block, a line of JSON and a table's row hold none.
import { namedPaths } from "./anchors.js";
import { segmentCounts, segmentsOf } from "./words.js";

/** The fewest words a sentence holds, its code and paths aside, to say something: "it runs on 8080" holds four. */
export const SENTENCE_WORDS = 4;
/** The least share of what is left of a sentence, its code and paths and spaces aside, that letters make up. */
const LETTER_SHARE = 0.6;

const FENCED = /```[\s\S]*?(?:```|$)/g;
const CODE_SPAN = /`[^`\n]*`/g;
const LINK_TARGET = /\]\([^)\n]*\)/g;
const ADDRESS = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
/** A line that is data: a JSON object's key, an array or object opening it, a table's row. */
const DATA_LINE = /"[^"\n]{1,80}"\s*:|^\s*[{[|]/;
/** What opens a line of markdown before its words: a heading's hashes, a quote's mark, a list's bullet or number. */
const MARKER = /^\s*(?:#{1,6}\s+|>\s*|[-*+•]\s+|\d{1,3}[.)]\s+)+/u;
/** Where a sentence ends: . ! ? before a space, and the ideographic 。！？ wherever they stand. */
const SENTENCE_END = /(?<=[.!?])\s+|(?<=[。！？])/u;

/**
 * Whether a sentence reads as one (see the head): with its code spans, links' targets, addresses and paths set aside,
 * `SENTENCE_WORDS` words or more, and letters most of what is left. @param {string} s
 */
export function readsAsSentence(s) {
  let rest = String(s).replace(CODE_SPAN, " ").replace(LINK_TARGET, "] ").replace(ADDRESS, " ");
  for (const p of namedPaths(rest)) rest = rest.split(p).join(" ");
  const visible = rest.replace(/\s+/g, "");
  if (!visible) return false;
  const letters = (visible.match(/[\p{L}\p{M}]/gu) || []).length;
  return letters / visible.length >= LETTER_SHARE && segmentsOf(rest).filter((w) => /\p{L}/u.test(w)).length >= SENTENCE_WORDS;
}

/**
 * The sentences of a text, in order, as a reader meets them: a fenced block, a line of data (`DATA_LINE`) and a
 * sentence that does not read as one left out; each with its line's markdown marker set aside and its spaces one.
 * @param {string} text @returns {string[]}
 */
export function sentencesOf(text) {
  const out = [];
  for (const line of String(text ?? "").replace(FENCED, "\n").split(/\r?\n/)) {
    if (DATA_LINE.test(line)) continue;
    for (const part of line.replace(MARKER, "").split(SENTENCE_END)) {
      const s = part.replace(/\s+/g, " ").trim();
      if (s && readsAsSentence(s)) out.push(s);
    }
  }
  return out;
}

/**
 * A sentence within `max` characters: whole where it fits, else the stretch of it around its first word `terms` holds,
 * cut at spaces, each cut end marked "…". @param {string} s @param {string[]} terms @param {number} max
 */
function around(s, terms, max) {
  if (s.length <= max) return s;
  const low = s.toLowerCase();
  const found = terms.map((t) => low.indexOf(t)).filter((i) => i >= 0);
  const at = found.length ? Math.min(...found) : 0;
  const from = at > max / 3 ? s.lastIndexOf(" ", at - Math.floor(max / 3)) + 1 : 0;
  let to = from + max - (from ? 2 : 1);
  if (to >= s.length) to = s.length;
  else {
    const space = s.lastIndexOf(" ", to);
    if (space > from) to = space;
  }
  return `${from ? "…" : ""}${s.slice(from, to).trim()}${to < s.length ? "…" : ""}`;
}

/**
 * What a turn's text said of a search (`query`, its words as recall searched by them): the sentence that holds the most
 * of the query's words — the first of those that hold as many — within `max` characters; "" where no sentence holds
 * one, so the words matched only inside a path, a command, a link or data, and no quote is shown.
 * @param {string} text @param {string} query @param {number} [max]
 */
export function saidSentence(text, query, max = 220) {
  const terms = [...new Set(segmentsOf(query).filter(segmentCounts))];
  if (!terms.length) return "";
  /** @type {{ s: string, hits: number } | null} */
  let best = null;
  for (const s of sentencesOf(text)) {
    const has = new Set(segmentsOf(s));
    const hits = terms.filter((t) => has.has(t)).length;
    if (hits && (!best || hits > best.hits)) best = { s, hits };
  }
  return best ? around(best.s, terms, max) : "";
}
