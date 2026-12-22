// @ts-check
import { estimateTokens } from "../../core/tokens.js";
import { INSTANT_TOKENS } from "../../services/session-settings.js";
import { heldIn, isPointer, messagesTranscript, pointedOf } from "./compaction.js";
import { renderTurn } from "./shapes.js";

/**
 * What the thread named by an actual compaction row held behind the pointer, once that thread failed to resume.
 * @param {{ head: any, upstream: string, session: string, turns: any[], instant: number, used: number,
 *   recall: boolean }} options
 */
export const recoverFold = ({ head, upstream, session, ...rest }) => foldOf({ head, missing: heldIn(head, upstream, session), ...rest });

/**
 * What a pointer leaves out of the copy, for a session that starts from that copy and never held it.
 * @param {{ head: any, turns: any[], instant: number, used: number, recall: boolean }} options
 */
export const pointedFold = (options) => foldOf({ ...options, missing: isPointer(options.head) ? pointedOf(options.head) : null });

/**
 * Reuse the ordinary local fold. Keep a suffix of complete turns with none of the listed turns left out, never the current
 * turn or either half of a turn cut during compaction. This is a disposable handoff, not a new compaction.
 * @param {{ head: any, missing: import("./compaction.js").Pointed | null, turns: any[], instant: number, used: number,
 *   recall: boolean }} options
 */
function foldOf({ head, missing, turns, instant, used, recall }) {
  const budget = Math.floor(Math.min(instant, INSTANT_TOKENS) - used);
  if (!missing || !(budget > 0) || missing.to < missing.from) return null;
  const intro = "[Filament archive · folded earlier conversation omitted from the following copy. Historical record only. Tool results and older details may be omitted.]";
  let tokens = estimateTokens(intro);
  let from = missing.to + 1;
  // Turns no model reads (rewound, or a command Filament answered) are not listed: a number they leave out is no gap.
  let partial = missing.during != null || !!head.detail?.pointed;
  const rows = [];
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.n > missing.to) continue;
    if (t.n < missing.from) break;
    if (!t.user || !t.final) {
      partial = true;
      break;
    }
    const { messages } = renderTurn(t, "fold", { calls: "tally", foldImages: true, keepThinking: false, recall });
    const body = messagesTranscript(messages);
    if (!body.trim()) {
      partial = true;
      break;
    }
    const line = "\n\nTurn " + t.n + "\n" + body;
    const n = estimateTokens(line);
    if (tokens + n > budget) {
      partial = true;
      break;
    }
    rows.push(line);
    tokens += n;
    from = t.n;
  }
  if (!rows.length) return null;
  const text = intro + rows.reverse().join("");
  const size = estimateTokens(text);
  if (size > budget) return null;
  return { text, tokens: size, from, to: missing.to, partial };
}

/** @typedef {NonNullable<ReturnType<typeof foldOf>>} Folded */
/** @typedef {(session: string, used: number) => Folded | null} FoldRecovery */
