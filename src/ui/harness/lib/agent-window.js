// @ts-check
// What fills a coding agent's window, as the server reads it (src/app/agent-window): the parts as the Context popover
// and the page beside the chat draw them (lib/agent-parts.js), and the newest answer for each chat, kept until the page lets the chat go.
import { api } from "./api.js";
import { releasesWithChat } from "./release.js";
export { DRAWN_PARTS, drawnParts } from "./agent-parts.js";

/**
 * The server's answer, as the page reads it: `Piece`, one piece of the window, `ref` the place its words are asked by
 * and `back` what Filament put back after a compaction; `Cut`, one compaction, with what its first request after it held
 * and what Filament put in since; `WindowNow`, the window, its pieces and compactions where the whole was asked for.
 * @typedef {{ part: string, label: string, tokens: number, ref?: string, says?: string, at?: number, back?: boolean, turn?: number | null }} Piece
 * @typedef {{ at: number, turn: number | null, trigger: string, before: number, after: number, first: Piece[], filament: Piece[] }} Cut
 * @typedef {{
 *   agent: string, source: "file" | "log", at: number, held: number, parts: { part: string, tokens: number, n: number }[],
 *   cuts: number, more: boolean, last: { at: number, turn: number | null, trigger: string, before: number, after: number, back: number, summary: number } | null,
 *   pieces?: Piece[], stretches?: Cut[] }} WindowNow
 */
/** @typedef {{ last: WindowNow | null, at: number, asked: Promise<WindowNow | null> | null }} Kept */
/** @type {Map<string, Kept>} */
const kept = new Map();
releasesWithChat((chain) => void kept.delete(chain));

/** A chat's newest answer, and the way to ask again: one ask at a time. @param {string} chainId */
export function agentWindowOf(chainId) {
  const it = kept.get(chainId) || { last: null, at: 0, asked: null };
  kept.set(chainId, it);
  return {
    get last() {
      return it.last;
    },
    get at() {
      return it.at;
    },
    read() {
      it.asked ||= api(`/sessions/${encodeURIComponent(chainId)}/window`)
        .then((r) => {
          it.last = r?.window || null;
          return it.last;
        }, () => it.last)
        .finally(() => {
          it.at = Date.now();
          it.asked = null;
        });
      return it.asked;
    },
  };
}

/** The whole answer: every piece, and the compactions; `all`, those before the window began too. @param {string} chainId @param {{ all?: boolean }} [o] @returns {Promise<WindowNow | null>} */
export const readWindow = (chainId, { all = false } = {}) => api(`/sessions/${encodeURIComponent(chainId)}/window?full=1${all ? "&all=1" : ""}`).then((r) => r?.window || null);
/** One piece's words. @param {string} chainId @param {string} ref @returns {Promise<string>} */
export const readWords = (chainId, ref) => api(`/sessions/${encodeURIComponent(chainId)}/window/words?ref=${encodeURIComponent(ref)}`).then((r) => String(r?.words ?? ""));

/**
 * Pieces of the same kind as one line: a tool's calls and results, its reminders; each with its size and how many.
 * Filament's and the summary stay as they went in, one line each. @template {Piece} P
 * @param {readonly P[]} pieces @returns {{ key: string, label: string, tokens: number, pieces: P[] }[]}
 */
export function alike(pieces) {
  /** @type {Map<string, { key: string, label: string, tokens: number, pieces: P[] }>} */
  const by = new Map();
  for (const p of pieces) {
    const key = `${p.part}:${p.label}`;
    const g = by.get(key) || { key, label: p.label, tokens: 0, pieces: [] };
    g.tokens += p.tokens;
    g.pieces.push(p);
    by.set(key, g);
  }
  return [...by.values()].sort((a, b) => b.tokens - a.tokens);
}

/**
 * Filament's pieces of a stretch, by when they went in: what stood as it began — its context, its tools —, what came
 * back right after the compaction, and each note since, in order. @template {Piece} P
 * @param {readonly P[]} first  the first request's pieces @param {readonly P[]} since
 */
export function filamentIn(first, since) {
  const ours = first.filter((p) => p.part === "filament");
  return {
    standing: ours.filter((p) => !p.back),
    back: [...ours, ...since].filter((p) => p.back),
    notes: since.filter((p) => !p.back),
  };
}
/** @param {readonly { tokens: number }[]} list */
export const sum = (list) => list.reduce((n, p) => n + p.tokens, 0);
