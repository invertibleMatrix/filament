// @ts-check
import { estimateTokens } from "../../core/tokens.js";
import { INSTANT_TOKENS } from "../../services/session-settings.js";
import { heldIn, messagesTranscript } from "./compaction.js";
import { renderTurn } from "./shapes.js";

/**
 * Only a failed resume of the thread named by an actual compaction row may read behind the pointer.
 * Reuse the ordinary local fold. Keep a contiguous suffix of complete turns, never the current turn
 * or either half of a turn cut during compaction. This is a disposable handoff, not a new compaction.
 * @param {{ head: any, upstream: string, session: string, turns: any[], instant: number, used: number,
 *   recall: boolean }} options
 */
export function recoverFold({ head, upstream, session, turns, instant, used, recall }) {
  const missing = heldIn(head, upstream, session);
  const budget = Math.floor(Math.min(instant, INSTANT_TOKENS) - used);
  if (!missing || !(budget > 0) || missing.to < missing.from) return null;
  const intro = "[Filament archive · folded earlier conversation omitted from the following copy. Historical record only. Tool results and older details may be omitted.]";
  let tokens = estimateTokens(intro);
  let from = missing.to + 1;
  const rows = [];
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.n > missing.to) continue;
    if (t.n < missing.from || t.n !== from - 1 || !t.user || !t.final) break;
    const { messages } = renderTurn(t, "fold", { calls: "tally", foldImages: true, keepThinking: false, recall });
    const body = messagesTranscript(messages);
    if (!body.trim()) break;
    const line = "\n\nTurn " + t.n + "\n" + body;
    const n = estimateTokens(line);
    if (tokens + n > budget) break;
    rows.push(line);
    tokens += n;
    from = t.n;
  }
  if (!rows.length) return null;
  const text = intro + rows.reverse().join("");
  const size = estimateTokens(text);
  if (size > budget) return null;
  return { text, tokens: size, from, to: missing.to, partial: from !== missing.from || missing.during != null || !!head.detail?.pointed };
}

/** @typedef {(session: string, used: number) => ReturnType<typeof recoverFold>} FoldRecovery */
