// @ts-check
// A usage read's address: which span it asks for, of which accounts and models, and the name its spreadsheet is saved
// under. Shared by the usage routes and memory's own.
import { readSpan } from "../../core/span.js";
import { SPAN_WORDS, momentOf, readsSpan } from "../../services/usage-span.js";

/**
 * The span an address asks for: `from` and `to`, or `range`, a person's words for them ("since tuesday 14:30") read by
 * this computer's clock — and what is wrong with them, where something is.
 * @param {URLSearchParams} q @param {number} [now]
 * @returns {{ from: string | null, to: string | null, account: string[], model: string[], error: string }}
 */
export function spanAsked(q, now = Date.now()) {
  const of = { account: q.getAll("account").filter(Boolean), model: q.getAll("model").filter(Boolean) };
  const words = (q.get("range") || "").trim();
  if (words) {
    const read = readSpan(words, momentOf(now), Intl.DateTimeFormat().resolvedOptions().timeZone);
    return "error" in read ? { from: null, to: null, ...of, error: read.error } : { ...read, ...of, error: "" };
  }
  const span = { from: q.get("from") || null, to: q.get("to") || null };
  return { ...span, ...of, error: readsSpan(span) ? "" : SPAN_WORDS };
}

/** The header that names a span's CSV: a minute's colon is no letter of a file's name. @param {string} what @param {{ from: string | null, to: string | null }} span */
export const csvName = (what, { from, to }) => {
  const word = (/** @type {string} */ v) => v.replace("T", "-").replace(":", "");
  return `attachment; filename="${what}${from ? `-${word(from)}` : ""}${to ? `-to-${word(to)}` : ""}.csv"`;
};
