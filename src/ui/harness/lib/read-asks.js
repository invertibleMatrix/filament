// @ts-check
// A chat's waiting asks as a card that shows them small reads them (`GET /sessions/:id/asks`, http/admin/sessions.js
// `Ask`): each field checked — ids by their pattern, words clipped, answers capped —, and one a card could show only a
// part of — a plan, a form, a link, a secret, an edit's changes, a command too long — answered in its chat alone.

/** An ask's id (http/admin/sessions.js `asksIn`): its request's, or its run's or sub-agent's, a dot and its own. */
const ASK_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;
/** An answer's id: words — a coding agent's are its labels —, no control characters. */
const CHOICE_MOST = 500;
const choiceOk = (/** @type {unknown} */ v) => typeof v === "string" && v.length > 0 && v.length <= CHOICE_MOST && !/[\u0000-\u001f\u007f]/.test(v);
/** The most asks kept of a chat, and answers of an ask: more than any waits. */
const ASKS_MOST = 20;
const OPTIONS_MOST = 12;
/** The longest words kept: a question, an answer's label. */
const QUESTION_MOST = 2000;
const LABEL_MOST = 200;
/** The longest command shown: the server's own cap (http/admin/sessions.js, adapters/agents/asks.js). One longer is answered in its chat alone. */
const COMMAND_MOST = 20000;
/**
 * The mark a command cut within that cap ends with (core/redact.js `redactAndCap`): a command so cut is a part, however
 * long what is left, and Allow would answer the whole.
 */
const CUT_MARK = /…\[truncated \d+ chars\]$/;
/** How soon a chat's asks are read again after an answer went: it has settled by then. */
export const AGAIN_MS = 1500;
/** A read that failed goes again after this. */
export const RETRY_MS = 5000;

/**
 * An ask waiting in a chat, as a card reads it: its id, what it is, its words, the command it would run, and the answers
 * that answer it (each pressed as its `choice`). `apart`: why it is answered in its chat alone, "" where the card
 * answers it — never one that shows a part of what it answers.
 * @typedef {{ id: string, kind: "permission" | "question" | "other", question: string, command: string,
 *   options: { id: string, label: string }[], apart: string }} AskRead
 */

/** Words as kept: a string, its control characters but newlines gone, `most` at most. @param {unknown} v @param {number} most */
const words = (v, most) => (typeof v === "string" ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").slice(0, most).trim() : "");

/** Why an ask is answered in its chat alone, "" for one a card answers. @param {any} a @param {AskRead["kind"]} kind @param {boolean} cut */
const apartOf = (a, kind, cut) => {
  if (a.loopOnly) return "It waits for Filament's agent: switch its chat back to answer it";
  if (kind === "other") return a.kind === "plan" || a.kind === "proposal" ? "Its plan is read whole in its chat" : "Answer it in its chat";
  if (cut) return "Its command is too long to show here";
  if (a.form?.kind === "secret" || a.form?.questions?.some?.((/** @type {any} */ q) => q?.words === "secret")) return "It asks for a secret: answer it in its chat";
  // A permission is answered on a card by the command it shows: an edit's — its diff its chat's alone —, or a tool's with
  // none to show, is answered where its card is whole.
  const judged = a.form?.judged || a.judged;
  if (kind === "permission" && (typeof a.command !== "string" || !a.command.trim() || (Array.isArray(judged?.changes) && judged.changes.length) || Number(judged?.changesLeft) > 0))
    return "Its changes are shown in its chat";
  return "";
};

/**
 * A chat's asks as they were answered (`GET /sessions/:id/asks`), each field checked or dropped; none for what is no
 * list. @param {unknown} json @returns {AskRead[]}
 */
export function readAsks(json) {
  const list = /** @type {any} */ (json)?.asks;
  if (!Array.isArray(list)) return [];
  /** @type {AskRead[]} */
  const out = [];
  for (const a of list.slice(0, ASKS_MOST)) {
    if (!a || typeof a !== "object" || typeof a.id !== "string" || !ASK_ID.test(a.id) || out.some((x) => x.id === a.id)) continue;
    /** @type {AskRead["kind"]} */
    const kind = a.kind === "permission" || a.kind === "question" ? a.kind : "other";
    const raw = Array.isArray(a.options) ? a.options : [];
    const options = raw.slice(0, OPTIONS_MOST).filter((/** @type {any} */ o) => o && choiceOk(o.id)).map((/** @type {any} */ o) => ({ id: o.id, label: words(o.label, LABEL_MOST) || words(o.id, LABEL_MOST) }));
    const command = typeof a.command === "string" ? a.command : "";
    const apart = apartOf(a, kind, command.length > COMMAND_MOST || CUT_MARK.test(command));
    // An answer it says that cannot be sent, or more than a card holds, leaves it no answers at all: a card never shows
    // some of them.
    const whole = options.length === raw.length;
    out.push({
      id: a.id, kind, question: words(a.question, QUESTION_MOST), command: words(command, COMMAND_MOST),
      options: apart || !whole ? [] : options, apart: apart || (whole ? "" : "Answer it in its chat"),
    });
  }
  return out;
}
