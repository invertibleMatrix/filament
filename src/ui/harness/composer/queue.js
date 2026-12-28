// @ts-check
// The queue panel (AgentPlanUX §5.5.3, `ConversationQueuePanel.tsx`): messages typed while a run is live, drained
// in order when it ends — one per run end, each run's end sending the next. A stop or an error pauses the drain,
// and so does a send the page refuses, said in the send's own words; **Continue** resumes it. Rows can be reordered by
// their grip, steered now, edited back into the composer, or removed.
// Each chat keeps its own queue (`queueState`), and the panel draws the shown chat's, which the composer drains. A chat
// not shown sends its own next message when its own turn — this page's — ends done (`awayNext`, the page's
// `drainElsewhere`; the owner's of 10-30: a message queued in a chat whose turn ended while they were in another
// waited there for Continue); a turn that went on elsewhere — another tab's, a wake — leaves its queue paused for
// Continue, and opening a chat never sends.
import { h } from "../../lib/dom.js";
import { goOnWords, rowNames } from "../lib/fallback-words.js";
import { ICONS } from "../lib/icons.js";
import { messageChips } from "../lib/message-chips.js";
import { awayBack, queueAdd, queuedFiles, queuedOverrules, queuedText, queueState, queueUnheard, turnEnded, turnSettled, whyWords } from "../lib/queue-rules.js";
import { button } from "../lib/ui.js";
import { overruleMark } from "../lib/overrules.js";

/** @typedef {import("../lib/queue-rules.js").QueuedMessage} QueuedMessage */
/** @typedef {import("../lib/queue-rules.js").QueueState} QueueState */

/**
 * The panel: it draws the queue it is shown (`bind`), and every change below is that queue's.
 * @param {{ onSteer: (it: string | QueuedMessage) => void, onEdit: (it: string | QueuedMessage) => void, onContinue: () => void, namesOf?: (question: any) => any, onGoOn?: (question: any) => void }} cb
 */
export function createQueue(cb) {
  let st = queueState();
  /** @type {number | null} */
  let dragFrom = null;
  /** Whether the running turn takes a steer: a coding agent's only where its run says so (HarnessV3-ACP AC3-1). */
  let steerOk = true;
  /** Whether a turn runs: a row's send goes at its next step then, and as a message of its own between turns. */
  let running = false;
  const el = h("div", { class: "queue hidden" });

  const goes = () => { st.paused = false; st.why = null; st.said = ""; draw(); };
  const draw = () => {
    const items = st.items;
    const asked = st.paused && st.why === "refused" ? st.question : null;
    const names = asked ? cb.namesOf?.(asked) || rowNames({ accounts: [] }) : null;
    el.classList.toggle("hidden", !items.length);
    el.replaceChildren(
      h("div", { class: "queue-head" },
        h("span", {}, `Queued messages (${items.length})`),
        asked ? button({ variant: "secondary", size: "xs", label: goOnWords(asked, names), title: "Send the next message there", onClick: () => cb.onGoOn?.(asked) }) : null,
        st.paused ? button({ variant: asked ? "ghost" : "secondary", size: "xs", label: "Continue", title: asked ? "Check again and send" : "Resume sending the queue", onClick: () => { goes(); cb.onContinue(); } }) : null),
      ...(st.paused ? [h("div", { class: "queue-why muted small" }, whyWords(st, names))] : []),
      ...items.map((it, i) => {
        const text = queuedText(it);
        const files = queuedFiles(it).length;
        const over = queuedOverrules(it);
        const row = h("div", { class: "queue-row", draggable: "true" },
          h("span", { class: "queue-grip", html: ICONS.gripVertical, title: "Drag to reorder" }),
          h("span", { class: "queue-text" }, ...(text ? messageChips(text) : ["(attachments)"])),
          files ? h("span", { class: "queue-files muted small" }, `${files} file${files === 1 ? "" : "s"}`) : null,
          over.length ? h("span", { class: "queue-overrules small" }, overruleMark(over)) : null,
          // A steer carries words only: a message with files waits for the turn's end. While a turn runs the row's send
          // is the ⌄ menu's Send at its next step, by its name (the owner's of 11-09).
          steerOk && !files ? h("button", { class: "ghost icon", type: "button", title: running ? "Send at its next step" : "Send", "aria-label": running ? "Send at its next step" : "Send", html: ICONS.arrowUpFromLine, onclick: () => { items.splice(i, 1); draw(); cb.onSteer(it); } }) : null,
          h("button", { class: "ghost icon", type: "button", title: "Edit", "aria-label": "Edit", html: ICONS.pencil, onclick: () => { items.splice(i, 1); draw(); cb.onEdit(it); } }),
          h("button", { class: "ghost icon", type: "button", title: "Remove", "aria-label": "Remove", html: ICONS.trash2, onclick: () => { items.splice(i, 1); draw(); } }));
        row.addEventListener("dragstart", () => { dragFrom = i; row.classList.add("dragging"); });
        row.addEventListener("dragend", () => { dragFrom = null; row.classList.remove("dragging"); });
        row.addEventListener("dragover", (e) => { e.preventDefault(); });
        row.addEventListener("drop", (e) => {
          e.preventDefault();
          if (dragFrom == null || dragFrom === i) return;
          const [moved] = items.splice(dragFrom, 1);
          items.splice(i, 0, moved);
          dragFrom = null;
          draw();
        });
        return row;
      }));
  };

  return {
    el,
    /** Show a chat's queue (HarnessV3-Views V3). @param {QueueState} next */
    bind(next) { st = next; dragFrom = null; draw(); },
    /** Whether a row may steer the running turn: where a coding agent's takes no words mid-turn, its rows only wait.
     *  `live`: whether a turn runs, which the row's send is named by. @param {boolean} on @param {boolean} [live] */
    steers(on, live = false) { if (steerOk === on && running === live) return; steerOk = on; running = live; draw(); },
    /** @param {string | QueuedMessage} it */
    push(it) { st.items.push(it); draw(); },
    /** @param {(string | QueuedMessage)[]} list */
    add(list) { queueAdd(st, list); draw(); },
    /** Stop and send: the message goes first, the moment the turn its stop ends is over.
     *  @param {string | QueuedMessage} it */
    sendNow(it) { st.items.unshift(it); st.now = true; draw(); },
    /** Notes the turn ended before reading them (`queueUnheard`): true when the first goes now.
     *  @param {(string | QueuedMessage)[]} list @param {boolean} ended */
    unheard(list, ended) { const go = queueUnheard(st, list, ended); draw(); return go; },
    /** Take the oldest message, leaving the rest for the next run's end. @returns {string | QueuedMessage} */
    shift() { const first = st.items.shift(); draw(); return first || ""; },
    /** The queue shown now, for a send that may answer once another chat's is. @returns {QueueState} */
    shown: () => st,
    /** A message taken out that a running turn could not take goes back first, for that turn's end, into the queue it
     *  came `from`. @param {string | QueuedMessage} it @param {QueueState} [from] */
    putBack(it, from = st) { awayBack(from, it); draw(); },
    /** A message the drain took that the send refused (HarnessV4_Tasks U4): back first, and the queue waits, paused,
     *  saying why — no turn runs whose end would send it. `again`: whether Continue can send it as it is; `question`:
     *  the switch it waits on; `from`: the queue it came from. @param {string | QueuedMessage} it @param {string} said
     *  @param {boolean} [again] @param {any} [question] @param {QueueState} [from] */
    refused(it, said, again = true, question = null, from = st) { awayBack(from, it, String(said || ""), again, question); draw(); },
    /** The person's word on the switch the queue waits on: true where it still waits on that one, and goes now.
     *  @param {any} question */
    answers(question) { if (!st.paused || st.why !== "refused" || st.question !== question) return false; goes(); return true; },
    size: () => st.items.length,
    paused: () => st.paused,
    /** @param {"done" | "stopped" | "error" | "paused" | "waiting"} endedBy */
    ended(endedBy) { const go = turnEnded(st, endedBy); draw(); return go; },
    /** @param {string} status */
    settled(status) { const go = turnSettled(st, status); draw(); return go; },
  };
}
