// @ts-check
// A chat's queue, apart from its panel (composer/queue.js), for the page and for the phone's app: the messages typed
// while a run is live, what each carries, and what a turn's end, a send's refusal, an opened chat and a page loaded
// afresh do to them. A queue drains in order, one message per run end; a stop or an error pauses it, and so does a send
// the page refuses, said in the send's own words. Every rule is pure but for the queue it is handed, which it changes.
import { nextWords } from "./fallback-words.js";

/**
 * A message typed with files while a turn ran (the worktree plan's Phase 3 item 3): it waits whole, since a steer
 * carries words only. A message of words alone is its text. `overrules`: whose answers it overrules (HarnessV4_Tasks
 * E15 step 3) — they go with it whenever it goes. `sendAsIs`, `carry`: what a card answered for a message it stopped
 * (app.js `sendAsked`) — past the card's question, and the form a switch's session carries the turns in —, and
 * `modeSwitch`, a permission switch's words answering a waiting call (a message that waited on its row, app.js
 * `armWaiting`), and `allow`, the press of Allow (true) or Deny (false) on a waiting call's card, go with it too.
 * `via`: the row of the ⌄ menu it was sent by while a turn ran, and how (`SendVia`) — the turn it starts says it.
 * @typedef {{ text: string, files: any[], orderAgent?: string, overrules?: import("./overrules.js").Overruling[], sendAsIs?: boolean, carry?: string, modeSwitch?: boolean, allow?: boolean, via?: SendVia }} QueuedMessage
 */

/**
 * The way a message went while a turn ran (the owner's of 11-09): the row of the ⌄ menu — `next-step`, `interrupt`,
 * `stop-and-send`, `when-done`, `aside` —, the queue panel's own send on a row (`queue-next-step`), or a note
 * the turn ended before reading, which Filament sends again as the next message (`unread-note`); and whether the person
 * pressed a key (the send key), clicked (the button, the row), or pressed nothing for this send (`auto`:
 * the unread note, whose first send said its own). The steer says it to the run, which keeps it on its `steer` event;
 * the turn a queued or stopped-and-sent message starts says it in its request's head (api.js `postTurn`).
 * `send`: the name an unread note's send goes by, the same in every window (`noteSendId`).
 * @typedef {{ row: string, by: "key" | "click" | "auto", send?: string }} SendVia
 */

/**
 * The name of a send that carries on a message its run never read: the same in every window that follows the run, so
 * the server takes it once (sessions/service.js `sentOnce`).
 * @param {string} runId @param {string} noteId
 */
export const noteSendId = (runId, noteId) => `note-${noteId}-${runId}`.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 64);

/**
 * The head that says how a turn's message went while the turn before it ran (the owner's of 11-09), for the server to
 * keep with the turn's record:
 *
 *   x-filament-via: row=<row>; by=<by>
 *
 * `<row>`: one word of lowercase letters and dashes, at most 40 — `when-done` (the ⌄ menu's Send when it's done, or
 * the send key where it does that), `stop-and-send` (Stop and send), `next-step` (Send at its next step, where the message
 * went as the next one instead: its run took none, or the turn ended before a run was known), `unread-note` (a note the turn ended before reading, sent again as the next message),
 * `queue-next-step` (the queue panel's send on a row), and the menu's other rows as their steers name them (`interrupt`, `aside`). `<by>`: `key` (the send key), `click` (the button, a row) or `auto` (no press:
 * Filament sent it again by itself). Exactly one space after the `;`, the fields in that order. No head at all for a
 * message typed between turns, or anything not of that form — a reader takes its absence as "not said".
 * @param {{ row: string, by: string } | null | undefined} via @returns {{ "x-filament-via"?: string }}
 */
export const viaHeader = (via) =>
  via && /^[a-z][a-z-]{0,39}$/.test(String(via.row)) && (via.by === "key" || via.by === "click" || via.by === "auto") ? { "x-filament-via": `row=${via.row}; by=${via.by}` } : {};

/**
 * One chat's queue: its messages; whether the drain waits, and why — said under the head, so a paused queue never
 * reads as stuck (the UI/UX review, 2026-09-30); what the send said where it refused the next message (`said`:
 * HarnessV4_Tasks U4) and whether Continue can send that message as it is (`again`: false where the send refused the
 * message itself — what it says, what it answers — which only an edit or a removal lifts); a Stop and send whose stop is on
 * its way; how the chat's last turn ended as the send saw it, which its record may correct (`turnSettled`); and the
 * switch the Fallback order asks about before that message goes (`question`: the send's `fallbackQuestion`).
 * @typedef {{ items: (string | QueuedMessage)[], paused: boolean, why: "stopped" | "error" | "away" | "refused" | "reloaded" | null, said: string, again: boolean, now: boolean, ended: string, question?: any }} QueueState
 */

/** @returns {QueueState} */
export const queueState = () => ({ items: [], paused: false, why: null, said: "", again: true, now: false, ended: "done" });

/** What a paused queue says under its head. */
const WHY = {
  stopped: "Paused — the last turn was stopped. Continue sends the next message.",
  error: "Paused — the last turn failed. Continue sends the next message.",
  away: "Paused — you were in another chat. Continue sends the next message.",
  reloaded: "Paused — the page loaded afresh. Continue sends the next message.",
};

/**
 * A paused queue's line. A send that refused is said in its own words where it gave any: its toast has passed by the
 * time the queue is read. Continue is offered as a try again only where it could send the message as it is: a refusal
 * of the message itself says in its own words what to do instead. @param {QueueState} st
 * @param {any} names  who the rows of the order are (fallback-words.js `rowNames`)
 */
export const whyWords = (st, names) => {
  if (st.why !== "refused") return WHY[st.why || "stopped"];
  if (st.question) return `Paused — ${nextWords(st.question, names)}`;
  const said = String(st.said || "").trim().replace(/\.$/, "");
  return `Paused — the next message was not sent${said ? `: ${said}` : ""}.${st.again === false ? "" : " Continue tries again."}`;
};

/**
 * A turn of the queue's chat ended, as the send saw it: true when the next message goes now. The message Stop and send put
 * first goes, whatever ended the turn; a stop or an error pauses the drain until Continue. A message that waits for the
 * chat on its row (app.js `armWaiting`) ended no turn: the chat is held still, and the queue waits behind it for the
 * end of the turn that message starts. Pure.
 * @param {QueueState} st @param {"done" | "stopped" | "error" | "paused" | "waiting"} endedBy
 */
export function turnEnded(st, endedBy) {
  if (endedBy === "waiting") return false;
  st.ended = endedBy;
  if (st.now) {
    st.now = false;
    st.paused = false;
    st.why = null;
    st.said = "";
    return true;
  }
  if (endedBy !== "stopped" && endedBy !== "error") return true;
  if (st.items.length) {
    st.paused = true;
    st.why = endedBy;
  }
  return false;
}

/**
 * The turn's record settled how it ended (BUG-07's reconciliation): a stop the loop never read — the turn had finished
 * first — makes a done turn, so the queue that stop paused goes on; a paused queue beside a footer that says the turn
 * finished read as a contradiction (the UI/UX review, 2026-09-30). True when the next message goes now. Pure.
 * @param {QueueState} st @param {string} status
 */
export function turnSettled(st, status) {
  if (st.ended !== "stopped" || status !== "done") return false;
  st.ended = "done";
  if (!st.paused || st.why !== "stopped") return false;
  st.paused = false;
  st.why = null;
  return true;
}

/**
 * The chat is opened with no turn of its own running: what its queue still holds waited for a turn that went on while
 * another chat was shown. It waits, paused, for Continue, and a Stop and send's stop has landed. Pure.
 * @param {QueueState} st
 */
export function openedIdle(st) {
  st.now = false;
  if (!st.items.length || st.paused) return;
  st.paused = true;
  st.why = "away";
}

/**
 * Messages kept while the page loaded afresh (kept-queue.js; HarnessV4_Tasks U4) come back first, in order, and wait,
 * paused, for Continue: a page that loads afresh never sends by itself, whatever turn it finds running. True when any
 * came back. Pure.
 * @param {QueueState} st @param {(string | QueuedMessage)[]} items
 */
export function queueRestored(st, items) {
  const back = items.filter((it) => queuedText(it).trim() || queuedFiles(it).length);
  if (!back.length) return false;
  st.items.unshift(...back);
  st.paused = true;
  st.why = "reloaded";
  st.said = "";
  return true;
}

/**
 * Messages for after the running turn, in order; a blank one is no message. Pure.
 * @param {QueueState} st @param {(string | QueuedMessage)[]} items
 */
export function queueAdd(st, items) {
  for (const it of items) {
    if (!queuedText(it).trim() && !queuedFiles(it).length) continue;
    const whole = queuedFiles(it).length || queuedOverrules(it).length || Object.keys(queuedAnswer(it)).length || Object.keys(queuedVia(it)).length;
    st.items.push(typeof it === "string" || whole ? it : queuedText(it));
  }
}

/**
 * Notes a turn ended before its agent read them (app.js `agentUnheard`): its next messages, whatever ended the turn, as
 * the one Stop and send put first goes — sent into the turn, they are not the queue's that a stop pauses (the hunt of
 * 11-09: they waited for Continue while the toast said they went) —, ahead of what waits for the turn's end and behind
 * Stop and send's. `ended`: the turn has ended already, its run having said so after its end: true when the first goes
 * now, the pause lifted as that end's would have been. Pure.
 * @param {QueueState} st @param {(string | QueuedMessage)[]} items @param {boolean} ended
 */
export function queueUnheard(st, items, ended) {
  const notes = items.filter((it) => queuedText(it).trim() || queuedFiles(it).length);
  if (!notes.length) return false;
  st.items.splice(st.now ? 1 : 0, 0, ...notes);
  if (!ended) {
    st.now = true;
    return false;
  }
  st.paused = false;
  st.why = null;
  st.said = "";
  return true;
}

/**
 * The next message of a chat not shown, its own turn ended done (the owner's of 10-30): taken out, one per turn end;
 * null where its queue is empty or a pause holds it. Pure.
 * @param {QueueState} st @returns {string | QueuedMessage | null}
 */
export function awayNext(st) {
  if (st.paused || !st.items.length) return null;
  return st.items.shift() ?? null;
}

/**
 * A message `awayNext` took that its send did not: back first — for the end of a turn that runs after all, or, with
 * `said`, paused in the send's own words, as the panel's `refused` does (`again`: whether Continue can send it as it
 * is; `question`: the switch it waits on). Pure.
 * @param {QueueState} st @param {string | QueuedMessage} it @param {string | null} [said] @param {boolean} [again] @param {any} [question]
 */
export function awayBack(st, it, said = null, again = true, question = null) {
  st.items.unshift(it);
  if (said == null) return;
  st.paused = true;
  st.why = "refused";
  st.said = String(said);
  st.again = again;
  st.question = question;
}

/** A queued message's words. @param {string | QueuedMessage} it */
export const queuedText = (it) => (typeof it === "string" ? it : String(it?.text || ""));
/** A queued message's files: none for words alone. @param {string | QueuedMessage} it */
export const queuedFiles = (it) => (typeof it === "string" ? [] : Array.isArray(it?.files) ? it.files : []);
/** Whose answers a queued message overrules: nobody's, for most. @param {string | QueuedMessage} it @returns {import("./overrules.js").Overruling[]} */
export const queuedOverrules = (it) => (typeof it === "string" || !Array.isArray(it?.overrules) ? [] : it.overrules);
/**
 * What a queued message answers, as its send takes it — a card's question (`sendAsIs`, a switch's `carry`), a waiting
 * call's permission switch (`modeSwitch`) or its card's press (`allow`), with the call that card waits on (`card`):
 * nothing, for most. Read from a message, a waiting row's options, or what a reload kept.
 * @param {string | Record<string, any>} it @returns {{ orderAgent?: string, sendAsIs?: true, carry?: string, modeSwitch?: true, allow?: boolean, card?: string }}
 */
export const queuedAnswer = (it) =>
  typeof it === "string" ? {} : {
    ...(typeof it?.orderAgent === "string" && it.orderAgent ? { orderAgent: it.orderAgent } : {}),
    ...(it?.sendAsIs === true ? { sendAsIs: true } : {}),
    ...(typeof it?.carry === "string" && it.carry ? { carry: it.carry } : {}),
    ...(it?.modeSwitch === true ? { modeSwitch: true } : {}),
    ...(typeof it?.allow === "boolean" ? { allow: it.allow, ...(typeof it?.card === "string" && it.card ? { card: it.card } : {}) } : {}),
  };
/**
 * The row a queued message was sent by, as its send takes it — read from a message, or what a reload kept: none for a
 * message typed between turns, nor for words Filament queued of its own. @param {string | Record<string, any>} it
 * @returns {{ via?: SendVia }}
 */
export const queuedVia = (it) =>
  typeof it !== "string" && typeof it?.via?.row === "string" && (it.via.by === "key" || it.via.by === "click" || it.via.by === "auto") ? { via: { row: it.via.row, by: it.via.by, ...(typeof it.via.send === "string" && it.via.send ? { send: it.via.send } : {}) } } : {};
