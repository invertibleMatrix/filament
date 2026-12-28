// @ts-check
// A compaction under way, in plain words (HarnessV4_Tasks U3-5, UX-8), for the page's Compacting row and for the
// phone's app. Nothing is made up: a percent only where the slice pass knows one, tokens as an estimate said as one, and
// no silence said while the stream flows.
import { fmt } from "../../lib/format.js";

/**
 * A running compaction as the server says it.
 * @typedef {{ door?: string, since: number, step?: string | null, percent?: number | null, calls?: { running?: number, done?: number, planned?: number },
 *   thinkingChars?: number, textChars?: number, lastByteAt?: number | null, own?: boolean, stoppable?: boolean }} CompactionProgress
 */

/** How long nothing has come before the row says so: under it the stream is flowing. */
export const QUIET_MS = 5000;

/** The time run, as a clock: "0:42", "1:12", an hour's as "1:02:07". @param {number} ms */
export function ranFor(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
}

/**
 * A running compaction in words, in order: who writes (the compactor's step), what has been written — its thinking
 * until it writes, then what it wrote after the thinking it did, so the figure never falls back as if the call began
 * again —, a slice pass's calls of the total it planned before it began ("2 of about 8": the pass may add a
 * call or two as it reads) and its percent, the time run, and the time since the last byte once that is a silence (or
 * that its call has said nothing yet). With no total planned, the calls done and running are said, never a total made
 * of the calls begun so far.
 * @param {CompactionProgress} p @param {number} now  the page's clock
 * @returns {string[]}
 */
export function compactingParts(p, now) {
  const parts = [p.step || (p.own ? "the agent compacts its own session" : "getting ready")];
  if (p.door === "switch") parts.unshift("for a model switch");
  const text = Number(p.textChars) || 0;
  const thinking = Number(p.thinkingChars) || 0;
  if (text > 0) parts.push(`≈${fmt.n(fmt.tokens(text))} tokens written${thinking > 0 ? ` after ≈${fmt.n(fmt.tokens(thinking))} of thinking` : ""}`);
  else if (thinking > 0) parts.push(`thinking, ≈${fmt.n(fmt.tokens(thinking))} tokens so far`);
  const running = Number(p.calls?.running) || 0;
  const done = Number(p.calls?.done) || 0;
  const planned = Number(p.calls?.planned) || 0;
  if (planned > 1) parts.push(`${done} of about ${Math.max(planned, running + done)} calls done`);
  else if (running + done > 1) parts.push(`${done} done, ${running} running`);
  if (p.percent != null && Number.isFinite(Number(p.percent))) parts.push(`${Math.round(Number(p.percent))}%`);
  parts.push(ranFor(now - Number(p.since)));
  const last = Number(p.lastByteAt) || 0;
  const quiet = now - last;
  if (last > 0 && quiet >= QUIET_MS) parts.push(`last byte ${quiet < 60_000 ? `${Math.floor(quiet / 1000)} s` : ranFor(quiet)} ago`);
  else if (!last && running > 0) parts.push("waiting for the first byte");
  return parts;
}
