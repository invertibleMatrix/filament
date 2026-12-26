// @ts-check
// The messages that wait: kept on this computer until each is sent, armed for the end of the turn they wait on, refused with
// why, and the session made ready ahead of the first.
import { createWaitingQueue, waitingStore, holderFromView } from "../waiting.js";
import { state, chatOf, rememberFolder, lastModel, rememberModel, onSessionView } from "../state.js";
import { GUEST } from "../lib/visit.js";
import { messageContent } from "../composer/attachments.js";
import { queuedAnswer } from "../composer/queue.js";
import { keptQueues } from "../composer/kept-queue.js";
import { nextNumber } from "../conversation/history.js";

/**
 * What a send said where it refused (HarnessV4_Tasks U4): the queue's pause repeats it under its head, since a toast
 * passes. Each send keeps its own, on the one its caller hands it (`sendMessage`'s `why`), so two sends on their way at
 * once never answer with each other's. `said` is empty where the send was taken, or refused without a word of its own;
 * `again`: whether Continue can send the refused message as it is — false where the send refused the message itself;
 * `question`: the switch the Fallback order asks about first.
 * @typedef {{ said: string, again: boolean, question?: any }} Refusal
 */

/** @param {import("../app.js").Page} page */
export function createWaiting(page) {
  const { baseModelOf, composer, ensureSession, errText, folderIn, followElsewhere, hydrate, landings, newChat,
    pickProjectFolder, readOnlyNow, toast, transcript, writeSessionSettings } = page;

  /** The waiting-send store (D14): a queued message survives a reload of the page. */
  const wstore = waitingStore(sessionStorage);
  /** Where a chat's waiting messages are kept while the page loads afresh (HarnessV4_Tasks U4): the tab's own storage. */
  const kept = keptQueues(sessionStorage);
  /** What the tab holds of each chat's waiting messages, as this page last wrote it. @type {WeakMap<object, any[]>} */
  const keptNow = new WeakMap();
  /** How often the page looks whether a chat's waiting messages changed since it last kept them. */
  const QUEUE_KEEP_MS = 1000;
  /**
   * What waits in the page alone is kept with the tab: each chat's queue, and the messages held for a run the page has
   * not learned yet, in the order they would have gone. The chat's queue takes them back when it is made (`queueOf`).
   * Written afresh as the page goes away — a reload, the browser putting it away, the tab closed —, so a copy never
   * outlives its queue, and each second where it changed: a page whose process crashes runs no pagehide, and Filament
   * loads it again (lib/crash-notice.js). A chat this page never opened is left alone — its copy is the one the page
   * before made. @param {boolean} [always] written whether or not it changed
   */
  function keepQueues(always = false) {
    for (const chat of state.chats.values()) {
      const held = chat.live?.held.texts() || [];
      if (!chat.chainId || (!chat.queue && !held.length)) continue;
      const items = [...page.queueOf(chat).items, ...held];
      const was = keptNow.get(chat);
      if (!always && was && was.length === items.length && was.every((it, i) => it === items[i])) continue;
      kept.keep(String(chat.chainId), items);
      keptNow.set(chat, items);
    }
  }
  addEventListener("pagehide", () => keepQueues(true));
  // The desktop app about to read the tab's storage, the page moving to a better way to its machine (desktop/lib/rail.js
  // `READ_PAGE`): written now, not up to a second late.
  addEventListener("filament:keep", () => keepQueues(true));
  setInterval(() => keepQueues(), QUEUE_KEEP_MS);


  /**
   * The harness queue (Step 3 D14): arm a turn row that waits while the chat is held — its move, a coding agent's turn
   * of its own — the line, Cancel, the send-by-itself, and Stop while the turn that holds the session is a coding agent's
   * own. The row is spent, and its copy kept for a reload cleared, the moment its message goes (`sendMessage`'s `goes`),
   * not at the end of the turn it starts; where a turn running in the chat takes no words as it would go, the message
   * joins the chat's queue and the row gives way to it, as it does where the message goes as a note into that turn. The
   * message goes as it was sent: its words as typed, and what went with them (`opts`: a switch's answer, a card's, the
   * answers it overrules). Used by the 409 path and by the reload restore.
   * @param {any} chat @param {any} turn
   * @param {{ text: string, attachments?: any[], holder: any, opts?: { orderAgent?: string, allow?: boolean, card?: string, modeSwitch?: boolean, sendAsIs?: boolean, overrules?: import("../composer/overrule-line.js").Overruling[], carry?: string | null } }} payload
   */
  function armWaiting(chat, turn, payload) {
    const { text, attachments = [], holder, opts = {} } = payload;
    const content = messageContent(text, attachments);
    /** Lets go of the session view the row's Stop follows (`offerStop`). */
    let unwatch = () => {};
    /** The row is spent — its message went, or was cancelled: its line and buttons go, where they are drawn. */
    const spent = () => {
      unwatch();
      turn.waitingText = null;
      turn.cancelWait = null;
      turn.stopIt = null;
      transcript.drawFoot(turn);
    };
    /** Whether its message has gone: the page may still give it back (`send`). */
    let gone = false;
    /** Whether a coding agent's turn of its own held the chat while it waited: that turn is on record by the time it goes. */
    let ownRan = !!holder?.own;
    /**
     * The message goes: as a turn of its own — or, another holder having taken the session first (the two-tabs rule),
     * waiting again on a row of its own, whose queue is the chat's then. This row is spent the moment it goes, and its
     * copy kept for a reload goes with it: a reload while its turn runs sends nothing again.
     */
    const goes = () => {
      gone = true;
      if (chat.waiting === q) {
        wstore.clear(String(chat.chainId));
        chat.waiting = null;
      }
      turn.status = "done";
      spent();
    };
    /**
     * The message went another way than as a turn of its own — into the chat's queue, or as a note into the chat's running
     * turn: its row gives way, and its copy kept for a reload goes with it.
     */
    const gaveWay = () => {
      unwatch();
      if (chat.waiting === q) {
        wstore.clear(String(chat.chainId));
        chat.waiting = null;
      }
      chat.turns = chat.turns.filter((/** @type {any} */ t) => t !== turn);
      transcript.dropTurn(turn);
    };
    /**
     * A turn runs in the chat that takes no words as the message would go — its own send's, or one followed here
     * (`sendMessage`'s "queue"): the message joins the chat's queue whole, as every message told so does, and goes as that
     * turn ends — first, ahead of what was sent while it waited, which was sent after it; the queue keeps its own copy. It
     * waits as it was sent: its files, the answers it overrules, and what it answers (`queuedAnswer`: a card's question, a
     * switch's form, a waiting call's permission switch) go with it; words alone, as words.
     */
    const queued = () => {
      gaveWay();
      const kept = { ...(opts.overrules?.length ? { overrules: opts.overrules } : {}), ...queuedAnswer(opts) };
      composer.enqueueFirst(attachments.length || Object.keys(kept).length ? { text, files: attachments, ...kept } : text);
    };
    const q = createWaitingQueue({
      content,
      holder,
      shown: () => chatOf(state.currentId) === chat,
      // The view's holder is the one source (D7): the events feed keeps it current — its release to null included,
      // which must reach the queue as it is — and the holders resync corrects a release the feed dropped. The captured
      // holder only covers a chat whose view was never applied.
      free: async () => {
        const held = holderFromView(chat, holder);
        // A harness turn holds the chat — another tab's, or a coding agent's own: drawn here as it runs, as the feed's word
        // draws it (`followElsewhere`). A word heard while this page's own send was out found the chat live, and drew none.
        if (held?.window === "harness" && !chat.live && chatOf(state.currentId) === chat) void followElsewhere(chat);
        return held;
      },
      send: async () => {
        if (readOnlyNow()) return holder; // another tab writes the session now: wait, quietly, until this one does
        // The turn it waited on is over: nothing of it is left to stop as the message goes. Its turn is drawn in this
        // row's place, numbered after the turns before it (`replaces`): one row for the message, as a reload shows it.
        offerStop(null);
        // A coding agent's own turn ran while it waited: the chat is read first, so the turn this message starts is
        // numbered after that one (`mergedTurns`), not as it.
        if (ownRan) {
          ownRan = false;
          await hydrate(chat).catch(() => {});
          // The read took its time: a row cancelled meanwhile sends nothing, and one whose chat is no longer shown waits
          // to be shown again — the queue sends into the chat on screen alone — and reads it again then: a hidden chat's
          // view hears no holder change, and another turn of the agent's own may run meanwhile.
          if (turn.status !== "waiting") return null;
          if (chatOf(state.currentId) !== chat) {
            ownRan = true;
            return holder;
          }
        }
        const sent = await page.sendMessage(text, attachments, undefined, { ...opts, goes, replaces: turn });
        if (sent === false) {
          // The page refused it — before it went (its own live guard), or once it had: a turn of the harness's own held
          // the session, and the row its send drew is gone again. It waits again here.
          if (gone) back();
          return holder;
        }
        if (sent === "queue") {
          queued();
          return null;
        }
        // An answer with no row of its own (a note into the chat's running turn): its row gives way to it.
        if (!gone) gaveWay();
        return null;
      },
      onTick: (t) => {
        // The line's minutes and idle seconds move on: its words change in place, the footer — its Cancel under the
        // pointer — standing as drawn. The composer waits with the row, unless a turn followed here runs in the chat (`free`):
        // the composer is that turn's, its Stop and what is typed meanwhile.
        if (turn.waitingText !== t) {
          turn.waitingText = t;
          transcript.waitingLine(turn);
        }
        if (chatOf(state.currentId) === chat && !chat.live) composer.setLive(false, null, "waiting");
      },
    });
    const stopOwn = () =>
      q.stop(`/sessions/${encodeURIComponent(String(chat.chainId))}/stop`, (why) =>
        toast(`The turn could not be stopped${why ? ` — ${String(why).slice(0, 200)}` : ""}`, "err"),
      );
    /**
     * A coding agent's turn of its own (HarnessV3-ACP AC3-9) is the harness's to stop, and the message then goes first;
     * a chat's move goes on to its end, and the message waits it out. Looked at again as the session view hears the
     * holder change — the events feed's every change, the holders resync's —: the row is drawn again where what it offers
     * changed.
     * @param {any} held
     */
    const offerStop = (held) => {
      if (held?.own) ownRan = true;
      const next = held?.own ? stopOwn : null;
      if (turn.stopIt === next) return;
      turn.stopIt = next;
      transcript.drawFoot(turn);
    };
    const cancel = () => {
      q.cancel();
      if (chat.waiting === q) chat.waiting = null;
      wstore.clear(String(chat.chainId));
      turn.status = "stopped";
      // Withdrawn before it went: on no record, as it waited (history.js `unsent`).
      turn.withdrawn = true;
      spent();
      // What was sent behind it waits in the chat's queue (`sendMessage`): it goes on now, meeting the chat as this
      // message would have.
      if (chatOf(state.currentId) === chat) composer.goOn();
    };
    /** The row waits: the chat's queue is this one, its line and Cancel stand, and its Stop follows the view's holder. */
    const arm = () => {
      chat.waiting = q;
      turn.waitingText = q.text;
      turn.cancelWait = cancel;
      turn.stopIt = holderFromView(chat, holder)?.own ? stopOwn : null;
      unwatch = onSessionView(chat, () => offerStop(holderFromView(chat, holder)));
    };
    /**
     * Given back once it had gone: the row waits again as it was armed, kept for a reload again — drawn again where it
     * gave way to the row its send drew, which the refusal took away.
     */
    const back = () => {
      gone = false;
      wstore.save(String(chat.chainId), payload);
      turn.status = "waiting";
      if (!chat.turns.includes(turn)) {
        // After the chat's turns on record as they stand now (`nextNumber`): a turn that took the chat meanwhile may hold
        // the number it had.
        turn.n = nextNumber(chat.turns);
        chat.turns.push(turn);
        transcript.startTurn(turn);
      }
      arm();
      transcript.drawFoot(turn);
    };
    arm();
  }

  /** @returns {Refusal} */
  const noRefusal = () => ({ said: "", again: true });
  /**
   * A refusal in words, said now unless the page already shows why. @param {string} words @param {boolean} [shown]
   * @returns {false}
   */
  const refuse = (words, shown = true) => {
    if (shown) toast(words, "err");
    return false;
  };
  /**
   * A send's refusal (`refuse`), kept on `why` for its caller too. `again`: false where what is refused is the message
   * itself — what it says, what it answers —, which only an edit or a removal lifts. @param {Refusal} why
   */
  const refuserOf = (why) => /** @param {string} words @param {boolean} [shown] @param {boolean} [again] */ (words, shown = true, again = true) => {
    why.said = words;
    why.again = again;
    return refuse(words, shown);
  };

  /**
   * Waits for a chat being opened to have its transcript, and with it its own model: until then the box shows that of the
   * chat before. "unread" where the read failed, "away" where another chat is shown by then.
   * Null at once for a chat that is read already.
   * @param {any} chat @returns {Promise<"unread" | "away" | null> | null}
   */
  function whenLanded(chat) {
    return landings.get(chat)?.then((read) => (!read ? "unread" : chatOf(state.currentId) === chat ? null : "away")) ?? null;
  }

  /**
   * A chat made ready for a message: a model that can answer, the project's folder, and the session itself — made here
   * when the message is the chat's first. Answers the chat that takes the message and its model; null once it has said
   * why not (`refuse`). A chat with no session — none being made for it either — and no turn of its own takes the folder
   * the header holds. `opens`: the person's new message from the box — where the header holds another folder than a chat
   * with a session (or a turn of its own), it opens a new chat there: the session works where it was made. Any other send
   * answers this chat (the queue's next message, a card's or a decision's answer, Resume's "continue") and goes in it, in
   * its own folder. `title` names a session made here; without one the server names it by its first message. `why`: the
   * send's refusal, which its refusals are.
   * @param {import("../state.js").Chat} chat @param {{ title?: string, opens?: boolean, why?: Refusal }} [o]
   * @returns {Promise<{ chat: import("../state.js").Chat, model: string } | null>}
   */
  async function readySession(chat, { title = "", opens = false, why = noRefusal() } = {}) {
    const refuse = refuserOf(why);
    /** @param {string} words @param {boolean} [shown] */
    const no = (words, shown = true) => {
      refuse(words, shown);
      return null;
    };
    const landing = whenLanded(chat);
    const landed = landing && (await landing);
    if (landed === "unread") return no("The chat could not be read: use Reload session, then send again");
    if (landed === "away") return readyAway(chat, why);
    // The model before the folder (HarnessV3-Launch LD-D4): a send no model can take is said at once, not after the
    // folder's modal. The folder never changes the model: a new task the header's folder starts keeps the same one.
    const model = composer.modelName() || chat.model || lastModel();
    // A visitor's chat runs as its website's pack says, which its page is not told.
    if (!model && !GUEST) {
      // With no model at all, the picker opens on its Connect a model (LD-D4).
      composer.openModel?.();
      return no(state.models.length ? "Choose a model first" : "No model can answer yet: connect one from the model picker");
    }
    const chip = folderIn.value.trim();
    if (chip && chip !== chat.cwd) {
      if (!chat.chainId && !chat.making && !chat.turns.some((/** @type {any} */ t) => !t.past)) chat.cwd = chip;
      else if (opens) chat = newChat({ cwd: chip, model: composer.modelName() || chat.model });
    }
    // The box's permission mode and effort, read before anything is waited for: a chat switched to while Everything is
    // made, or a folder picked, has a box of its own.
    const perm = composer.permissionMode?.() || "";
    const effort = composer.effortValue();
    if (chat.cwd) rememberFolder(chat.cwd);
    // The remembered default is the base model — unless the id only LOOKS suffixed (`qwen-max`), in which case the
    // whole id is the model and remembering a stripped form would name one that does not exist.
    rememberModel(baseModelOf(model));
    chat.following = true; // a new turn re-arms the tail follow, whatever the last read did
    // The session exists before its first turn; a model or permission mode picked since the last turn travels as a
    // settings change — the document is the one truth of what the loop may do (D10), never a per-turn override.
    const born = !chat.chainId;
    try {
      await ensureSession(chat, model, perm, effort, title);
    } catch (e) {
      if (!chat.cwd) {
        if (chatOf(state.currentId) === chat) transcript.refreshFolder();
        return no(`Could not start a chat in No Project. ${errText(e)}`);
      }
      // A typed folder that is not on this machine (a name where a path was meant): the picker recovers the send
      // in place instead of dead-ending it — one picker for the chat: a send that met the same folder waits for the one
      // the first was given (`chat.picking`).
      if (chat.worksIn?.repositories && chatOf(state.currentId) === chat) transcript.refreshFolder();
      if (!chat.worksIn?.repositories && /the folder does not exist/.test(errText(e))) {
        const picked = await (chat.picking ||= pickProjectFolder().finally(() => {
          chat.picking = null;
        }));
        if (!picked) return no("No project folder was chosen", false);
        // The chip is the chat shown's.
        if (chatOf(state.currentId) === chat) {
          folderIn.value = picked;
          folderIn.dispatchEvent(new Event("input"));
        }
        chat.cwd = picked;
        rememberFolder(picked);
        try {
          await ensureSession(chat, model, perm, effort, title);
        } catch (e2) {
          return no(`the session could not be created: ${errText(e2)}`);
        }
      } else {
        return no(`the session could not be created: ${errText(e)}`);
      }
    }
    // A session that names no model (a chat an import brought: the other agent's model is no route of Filament's): its
    // first message here takes the composer's, written as the session's setting like a choice of the picker.
    if (!GUEST && !chat.model && !(await writeSessionSettings(chat, { patch: { model: { name: model } } }))) return null;
    // The document is the one truth (D6): the controls wrote the model, the effort and the mode at once, so the
    // send carries no settings of its own. A session this send created keeps the model the server gave it (`row.model`:
    // a held orchestrator's backing model, health-checked, where the create named none).
    if (!born || !chat.model) chat.model = model;
    return { chat, model };
  }

  /**
   * A chat not shown made ready for its queued message (the owner's of 10-30), or for the message a card's answer sends
   * again once the person has opened another chat (`sendsIn`): its session, its model and its folder as its turn just
   * left them — none of the box's, which are the chat shown's. Null once it has said why not, in words
   * its queue's pause repeats (no toast: the chat shown is another), kept on the send's `why`.
   * @param {import("../state.js").Chat} chat @param {Refusal} why
   * @returns {{ chat: import("../state.js").Chat, model: string } | null}
   */
  function readyAway(chat, why) {
    const refuse = refuserOf(why);
    if (!chat.chainId) return (refuse("this chat has no session yet", false), null);
    if (!chat.model && !GUEST) return (refuse("this chat has no model. Open the chat and choose one in its message box", false), null);
    if (!chat.cwd && !GUEST) return (refuse("this chat has no project folder", false), null);
    chat.following = true;
    return { chat, model: chat.model };
  }

  return { noRefusal, refuserOf, refuse, readySession, wstore, kept, armWaiting, keepQueues, readyAway };
}
