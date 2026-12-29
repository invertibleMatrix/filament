// @ts-check
// Between two turns: a compaction under way, a chat moving to another model or account with what the person may still say to
// it, and a move of its folder; each shown on the chat, and undone where it was not made.
import { api } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { switchNowCard } from "../conversation/interaction.js";
import { waitsForYou } from "../lib/overview.js";
import { VIEW_ONLY_WORDS } from "../composer/composer.js";
import { turnEnded } from "../lib/queue-rules.js";
import { prettyModel } from "../lib/families.js";
import { movesTo } from "../lib/switch-ask.js";
import { takeAccountReceipt, newestOnRecord } from "../conversation/history.js";

/** @param {import("../app.js").Page} page */
export function createSwitches(page) {
  const { armResume, composer, errText, folderIn, hydrate, runMoved, sidebar, toast, transcript, viewOnlyPage,
    writerPickerFor } = page;

  /**
   * What the server says of a session's compaction now; null when none runs. @param {string} chainId @param {any} progress
   */
  function noteCompacting(chainId, progress) {
    const began = !state.compacting.has(chainId);
    if (progress) state.compacting.set(chainId, progress);
    else if (!state.compacting.delete(chainId)) return;
    // Begun or over, the left bar's Now moves the chat (`compactingChats`); its progress between moves nothing there.
    if (began || !progress) sidebar.refreshNow();
    const chat = chatOf(state.currentId);
    if (chat?.chainId && String(chat.chainId) === chainId) {
      paintCompacting(chat);
      page.paintStatus(chat);
    }
    if (!progress) roomMade(page.chatByChain(chainId));
  }

  /**
   * A compaction is being written for the chat between its turns (`state.compacting`), or this page asked for one and its
   * answer is on its way (`compactAsked`, `compactNow`: the feed's first word of it comes after the server's claim): a
   * message sent now would meet the context before it. The summary of Filament's copy alone (C29) is none such — the
   * agent's session goes on as it is, and the next message goes whether it has landed or not. @param {any} chat
   */
  function compactingBetween(chat) {
    if (!chat?.chainId || chat.live) return false;
    if (Number(chat.compactAsked) > 0) return true;
    const p = state.compacting?.get(String(chat.chainId));
    return !!p && p.door !== "copy";
  }

  /**
   * The header's folder is another than the chat's, which has begun: the person's new message from the box opens a new
   * chat there (`readySession`'s `opens`), and no compaction of this chat's holds it. @param {any} chat
   */
  function opensElsewhere(chat) {
    const chip = String(folderIn?.value || "").trim();
    return !!chip && chip !== chat.cwd && !!(chat.chainId || chat.making || chat.turns?.some((/** @type {any} */ t) => !t.past));
  }

  /**
   * The room is made (`noteCompacting`'s end, the summoned card's Compact): what was sent while the compaction was written
   * and waits in the chat's queue for it (`sendMessage`'s `roomWait`) goes now — the shown chat's from its box's queue,
   * another's from its own. A message the page sends itself once the room is made goes first, and the queue at its turn's
   * end: a card's Compact and send (`makingRoom`), the summoned card's Compact (`work`), a turn begun meanwhile.
   * @param {any} chat
   */
  function roomMade(chat) {
    if (!chat?.roomWait || compactingBetween(chat) || chat.turns?.some((/** @type {any} */ t) => t.makingRoom) || chat.summoned?.work) return;
    chat.roomWait = false;
    if (chat.live) return;
    if (chatOf(state.currentId) === chat) composer.goOn();
    else void page.drainElsewhere(chat);
  }

  /**
   * This page's compaction did not make the room — it failed, or was stopped (the review of bf2fbda19: what waited for it
   * stood in a queue nothing would send): what was sent meanwhile waits, paused, saying so, for Continue — sent now, it
   * would meet the card that asks before a message. @param {any} chat
   */
  function roomNotMade(chat) {
    // Another compaction is still written (one asked beside it, another tab's): what waited waits for that one.
    if (!chat?.roomWait || compactingBetween(chat)) return;
    chat.roomWait = false;
    const st = page.queueOf(chat);
    if (!st.items.length) return;
    st.paused = true;
    st.why = "refused";
    st.said = "The compaction did not make room: what you sent meanwhile waits here";
    st.again = true;
    if (chatOf(state.currentId) === chat) composer.setQueue(st);
  }

  /**
   * A chat's switch as the page keeps it (lib/switch-ask.js `SwitchState`), with what its card keeps for the change it asks
   * about (`kept`, for `keptFor`), how many words of it the page heard (`heard`), which a read that left before one of them
   * lets go of, and its card as last drawn (`card`, for `cardFor`: the words heard and the move's phase it was drawn at).
   * @typedef {import("../lib/switch-ask.js").SwitchState & { kept?: import("../lib/switch-ask.js").SwitchNowKept,
   *   keptFor?: number | null, heard?: number, card?: HTMLElement | null, cardFor?: string }} ChatSwitch
   */

  /** The name of the side a move goes to, where the server says one. @param {any} m @returns {{ title?: string }} */
  const titleOf = (m) => (m.title ? { title: String(m.title) } : {});

  /**
   * What the events feed said of a chat's switch (`switch`; sessions/service.js, the owner's of 12-05: "i should be able
   * to switch models and efforts in a running turn"), or a read or an answer of it: the view as it stands — what the
   * running turn runs on and the change it may follow, the person's answer in any tab —; the move to another engine the
   * turn ends at its step for (`moving`, from the step its engine said so), with what it carries, or, read between that
   * turn's end and the turn Filament starts there, the move owed (`owed`); the turn's end, with the move it owes
   * (`moves`) or none, which a move said earlier and never owed then never made (the turn stopped or failed first); and a
   * move whose turn did not go on (`fellThrough`). What waited for a move that did not go on waits paused, saying why
   * (`moveNotMade`). The open chat's card and the pickers' line are drawn again, and its settings read again where the
   * turn took the change (`switched`).
   * @param {any} chat @param {any} msg
   */
  function switchHeard(chat, msg) {
    if (msg.accountRecovery) {
      const turn = chat.turns.findLast((/** @type {any} */ t) =>
        (msg.sourceTurn != null && t.turnId === msg.sourceTurn) || (msg.sourceRequest && t.requestId === msg.sourceRequest));
      if (turn) {
        takeAccountReceipt(turn, msg);
        if (chat.resume?.source === turn) armResume(chat, null);
        transcript.drawFoot(turn);
      }
      return;
    }
    // Delivery can finish after another switch card appears. Only the original bubbles change.
    if (msg.steerMove) {
      const receipt = msg.steerMove;
      const turn = chat.turns.findLast((/** @type {any} */ t) =>
        (msg.sourceTurn != null && t.turnId === msg.sourceTurn) || t.steers?.some((/** @type {any} */ s) => receipt.ids.includes(s.id)));
      if (turn && (!turn.steerMove || (turn.steerMove.status === "pending" && receipt.status !== "pending"))) {
        turn.steerMove = receipt;
        transcript.markSteers(turn);
      }
      return;
    }
    /** @type {ChatSwitch} */
    const sw = (chat.switching ||= { on: null, pending: null, move: null });
    sw.heard = (sw.heard || 0) + 1;
    sw.switchFrom = msg.switchFrom || msg.moves?.switchFrom || msg.owed?.switchFrom || null;
    if (msg.fellThrough) {
      const name = sw.move?.name ? movesTo(sw.move) : prettyModel(msg.fellThrough.name);
      sw.move = null;
      moveNotMade(chat, `The chat did not go on on ${name}: ${String(msg.fellThrough.why || "its turn was not started")}`);
    } else if (msg.ended) {
      const was = sw.move;
      sw.on = null;
      sw.takes = null;
      sw.pending = null;
      if (msg.moves) sw.move = { name: String(msg.moves.name || ""), ...titleOf(msg.moves), carry: was?.carry ?? null, ...(was?.sideModel ? { sideModel: was.sideModel } : {}), ...(was?.loop ? { loop: true } : {}), phase: was?.phase === "free" ? "free" : "owed", ended: true };
      else if (was && !was.ended) {
        sw.move = null;
        moveNotMade(chat, `The chat did not move to ${movesTo(was)}: its turn was stopped or failed before it moved`);
      }
    } else {
      // A move said at its step: the turn that goes on after a move taken may itself move again.
      if (msg.moving && (!sw.move || sw.move.phase === "taken")) sw.move = { name: String(msg.moving.name || ""), ...titleOf(msg.moving), carry: msg.moving.carry ?? null, ...(msg.moving.sideModel ? { sideModel: String(msg.moving.sideModel) } : {}), ...(msg.moving.loop ? { loop: true } : {}), phase: "moving" };
      // A move a read says is owed: where the page's own words had it further on, it stays there. Else it stands by who
      // holds the chat as the page heard it: nothing, free; a turn of the harness's that took the chat since the move was
      // owed (`at`), the one that goes on there, which no other takes it before; another, the moved turn letting go.
      if (msg.owed) {
        const m = sw.move;
        const h = state.holders.get(String(chat.chainId));
        const goesOn = !!h && h.window === "harness" && !h.own && Number(h.since) >= Number(msg.owed.at);
        if (m && m.phase !== "moving") m.ended = true;
        else sw.move = { name: String(msg.owed.name || ""), ...titleOf(msg.owed), carry: msg.owed.carry ?? null, ...(msg.owed.sideModel ? { sideModel: String(msg.owed.sideModel) } : {}), ...(msg.owed.loop ? { loop: true } : {}), phase: !h ? "free" : goesOn ? "taken" : "owed", ended: true };
      }
      sw.on = msg.on || null;
      sw.takes = Array.isArray(msg.takes) ? msg.takes : null;
      sw.pending = msg.pending || null;
    }
    if (chatOf(state.currentId) !== chat) return;
    transcript.drawSwitching(chat);
    runMoved();
    // The turn took the change at its step: where its next request goes moved, which the Cache card reads off the
    // settings (`cache.same`, the running turn's while one runs).
    if (msg.switched) void page.refreshSessionDoc(chat);
  }

  /**
   * A chat's switch read afresh (GET /sessions/:id/switch): as it opens, and as the events feed comes back (`gap`) — what
   * the feed said while the page was not listening was never heard. A word the feed said while the read was on its way,
   * or a move's phase its holders moved meanwhile, is newer: the read's answer is let go then. A move the page keeps the
   * server says still on its way (`moving`, `owed`), or taken by the turn that runs now; after a gap, a move taken whose
   * turn no longer runs ended unheard, and goes on as one heard ending (`moveMade`); one it says nothing of ended unheard,
   * which way no read says: what waited for it waits paused, for Continue (`moveNotMade`).
   * @param {any} chat @param {{ gap?: boolean }} [o]
   */
  async function readSwitch(chat, { gap = false } = {}) {
    if (!chat?.chainId || viewOnlyPage()) return;
    const saidNow = () => `${chat.switching?.heard || 0}:${chat.switching?.move?.phase || ""}`;
    const at = saidNow();
    /** @type {any} */
    let r;
    try {
      r = (await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/switch`))?.switch || null;
    } catch {
      r = undefined;
    }
    if (saidNow() !== at) return;
    /** @type {ChatSwitch | null} */
    const sw = chat.switching || null;
    const m = sw?.move;
    if (gap && sw && m && m.phase !== "ending" && !r?.moving && !r?.owed) {
      if (r?.on) {
        // A turn runs: no other takes the chat before the one a move owes (sessions/service.js `moveOn`).
        if (m.phase !== "taken") {
          m.phase = "taken";
          m.ended = true;
        }
      } else if (m.phase === "taken") {
        if (r !== undefined) void moveMade(chat, m);
      } else {
        sw.move = null;
        moveNotMade(chat, `Filament's events were cut off while the chat moved to ${movesTo(m)}`);
      }
    }
    if (r === undefined) return;
    switchHeard(chat, { switchFrom: r?.switchFrom, on: r?.on || null, takes: r?.takes ?? null, pending: r?.pending || null, moving: r?.moving || null, owed: r?.owed || null });
  }

  /**
   * The card for a chat's switch (interaction.js `switchNowCard`), from its `switching`: none on a view-only device's
   * page, which answers nothing. The card on screen stays as drawn until the page hears more of the switch or the move's
   * phase moves; each card drawn reads its figures (`switchWeightsOf`), as the turn stands then. When the next step comes
   * is read from the running turn (`switchWaitsOf`), and its answer goes to the server (`answerSwitchNow`).
   * @param {any} chat @returns {HTMLElement | null}
   */
  function switchNowOf(chat) {
    /** @type {ChatSwitch | null} */
    const sw = chat?.switching || null;
    if (!sw || !chat.chainId || viewOnlyPage()) return null;
    // The turn that goes on is drawn, its first row saying who took over.
    const told = chat.live?.turn?.by === "switch";
    const drawnFor = `${sw.heard || 0}:${sw.move?.phase || ""}:${told}`;
    if (sw.card?.isConnected && sw.cardFor === drawnFor) return sw.card;
    const id = sw.pending?.id ?? null;
    if (sw.keptFor !== id || !sw.kept) {
      sw.kept = {};
      sw.keptFor = id;
    }
    sw.card = switchNowCard(sw, {
      weights: () => switchWeightsOf(chat, id),
      waits: () => switchWaitsOf(chat),
      onAnswer: (when, carry, sideModel) => answerSwitchNow(chat, id, when, carry, sideModel),
      writerPicker: writerPickerFor,
      kept: sw.kept,
      told,
    });
    sw.cardFor = drawnFor;
    return sw.card;
  }

  /**
   * What a chat's change waiting for an answer weighs (GET /sessions/:id/switch/weights), as the turn stands now: none
   * where the server weighed another change, newer than the card's.
   * @param {any} chat @param {number | null} id
   * @returns {Promise<import("../lib/switch-ask.js").SwitchWeightsView | null>}
   */
  function switchWeightsOf(chat, id) {
    if (id == null || !chat?.chainId) return Promise.resolve(null);
    return api(`/sessions/${encodeURIComponent(String(chat.chainId))}/switch/weights`).then((r) => (r?.weights && String(r.weights.id) === String(id) ? r.weights : null), () => null);
  }

  /**
   * What the chat's running turn does now, for when its next step comes: it waits for the person's answer, a call of its
   * runs, or it thinks. Null where no turn of the page's runs in it. @param {any} chat
   * @returns {import("../lib/switch-ask.js").SwitchWaits | null}
   */
  function switchWaitsOf(chat) {
    const turn = chat?.live?.turn;
    if (!turn) return null;
    if (waitsForYou(turn)) return "asks";
    return String(turn.aligned?.turnState?.to || "") === "acting" ? "acting" : "thinking";
  }

  /**
   * The person's answer on the card (POST /sessions/:id/switch): the turn follows the change at its next step, carrying
   * `carry` on a move (a side model's summary by `sideModel`, the one picked on the card), or it waits for its next
   * turn. → true once the server took it (the feed draws the card again in every tab of the chat), else the words of
   * why, for the card to say.
   * @param {any} chat @param {number | null} id @param {"step" | "next"} when @param {string | null} carry
   * @param {string | null} [sideModel]
   * @returns {Promise<true | string>}
   */
  async function answerSwitchNow(chat, id, when, carry, sideModel = null) {
    if (viewOnlyPage()) return VIEW_ONLY_WORDS;
    if (chatOf(state.currentId) === chat && page.followsStill()) return page.readOnlyWords();
    try {
      const r = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/switch`, { method: "POST", body: { when, ...(id != null ? { id } : {}), ...(carry ? { carry } : {}), ...(sideModel ? { sideModel } : {}) } });
      switchHeard(chat, { on: r?.switch?.on || null, takes: r?.switch?.takes ?? null, pending: r?.switch?.pending || null });
      return true;
    } catch (e) {
      return errText(e);
    }
  }

  /**
   * The chat moves to another engine (the owner's of 12-05): its turn ended at its step for the move, or is about to, and
   * the turn Filament starts there has not ended yet (`switching.move`). A message sent now would run before that turn, or
   * meet it holding the chat: it waits in the chat's queue, and goes once that turn has ended (`moveMade`), or waits
   * paused, saying why, where none went on (`moveNotMade`). A turn of the page's own running in the chat takes what is
   * sent as it always does. @param {any} chat
   */
  function movingBetween(chat) {
    return !!chat?.switching?.move && !chat.live;
  }

  /**
   * A holder the feed said of a chat whose turn moved to another engine (`switching.move`): the moved turn gives the chat
   * back (`free`), the turn Filament starts there takes it (`taken`: the first turn of the harness's to hold it after,
   * as the server lets no other first), and that turn's end lets what waited for it go (`moveMade`).
   * @param {any} chat @param {any} holder
   */
  function moveHolder(chat, holder) {
    /** @type {ChatSwitch | null} */
    const sw = chat?.switching || null;
    const m = sw?.move;
    if (!sw || !m) return;
    if (!holder) {
      if (m.phase === "taken") return void moveMade(chat, m);
      if (m.phase === "free" || m.phase === "ending") return;
      m.phase = "free";
    } else if (m.phase === "free" && holder.window === "harness" && !holder.own) m.phase = "taken";
    else return;
    if (chatOf(state.currentId) === chat) transcript.drawSwitching(chat);
  }

  /**
   * The turn the chat moved to has ended (`moveHolder`): the move is over once the page read how that turn ended (`ending`
   * meanwhile, what is sent still waiting behind what waited before). What was sent while it moved and waits in the
   * chat's queue for it (`sendMessage`'s `moveWait`) hears how that turn ended, as the record says once the chat is read,
   * as a queue hears its own turn's end (`endedElsewhere`): after a turn that finished it goes, as the room made lets what
   * waited for it go (`roomMade`), the shown chat's from its box's queue, another's from its own; a stop or a failure
   * pauses it, saying so, and a question the turn asks keeps it for the person. A turn of the page's running in the chat
   * sends it as that turn ends, and a compaction being written meanwhile once it is done.
   * @param {any} chat @param {NonNullable<ChatSwitch["move"]>} m  the move that turn went on for
   */
  async function moveMade(chat, m) {
    /** @type {ChatSwitch | null} */
    const sw = chat?.switching || null;
    if (!sw || sw.move !== m || m.phase === "ending") return;
    m.phase = "ending";
    if (chat.moveWait && !chat.live && !compactingBetween(chat)) {
      try {
        await hydrate(chat);
      } catch {}
    }
    if (sw.move === m) sw.move = null;
    if (chatOf(state.currentId) === chat) transcript.drawSwitching(chat);
    if (!chat.moveWait) return;
    chat.moveWait = false;
    if (compactingBetween(chat)) return void (chat.roomWait = true);
    if (chat.live) return;
    const endedAs = newestOnRecord(chat.turns)?.status;
    const endedBy = chat.paused ? "paused" : endedAs === "error" || endedAs === "stopped" ? endedAs : "done";
    const st = page.queueOf(chat);
    turnEnded(st, endedBy);
    const shown = chatOf(state.currentId) === chat;
    if (endedBy !== "done") return void (shown && composer.setQueue(st));
    if (shown) composer.goOn();
    else void page.drainElsewhere(chat);
  }

  /**
   * A move that did not go on (`switchHeard`): said where the chat is shown, and what was sent while it moved waits,
   * paused, saying why, for Continue — sent now, it would run where the chat's settings say, its switch's card asking.
   * @param {any} chat @param {string} said
   */
  function moveNotMade(chat, said) {
    const shown = chatOf(state.currentId) === chat;
    if (shown) toast(said, "err");
    if (!chat?.moveWait) return;
    chat.moveWait = false;
    const st = page.queueOf(chat);
    if (!st.items.length) return;
    st.paused = true;
    st.why = "refused";
    st.said = `${said}. What you sent meanwhile waits here`;
    st.again = true;
    if (shown) composer.setQueue(st);
  }

  /**
   * The compactions running now, as the five-second resync read them (`GET /sessions/holders`): a start or an end the
   * feed dropped is corrected here, so no row stands for a compaction that is over. @param {any} r  the route's answer
   */
  function syncCompacting(r) {
    if (!r || !Array.isArray(r.compacting)) return;
    const running = new Map(r.compacting.map((/** @type {any} */ c) => [String(c.chainId), c.progress]));
    for (const id of [...state.compacting.keys()]) if (!running.has(id)) noteCompacting(id, null);
    for (const [id, progress] of running) noteCompacting(id, progress);
  }

  /**
   * The open chat's Compacting row (UX-8), with its stop: the compaction's own where the server says it has one
   * (Compact's, /autofit's), else the turn's it runs in — a turn at its line, a typed command — which stops with it.
   * @param {any} chat
   */
  function paintCompacting(chat) {
    const p = chat?.chainId ? state.compacting.get(String(chat.chainId)) || null : null;
    if (!p) return transcript.compacting(null);
    // The summary of Filament's copy alone (C29): stopped, the copy stays as it is until the agent next compacts.
    if (p.stoppable && p.door === "copy") return transcript.compacting(p, { onStop: () => stopCompaction(chat), stopTitle: "Stop writing: Filament's copy keeps its turns as they are, until the agent next compacts" });
    if (p.stoppable) return transcript.compacting(p, { onStop: () => stopCompaction(chat), stopTitle: "Stop writing: nothing is compacted" });
    if (chat.live) return transcript.compacting(p, { onStop: () => page.stopCurrent(), stopTitle: "Stop the turn: its compaction stops with it, and your message is not sent" });
    transcript.compacting(p);
  }

  /** Stop the compaction being written for a chat outside a turn: the Compact that asked for it answers that it was stopped. @param {any} chat */
  async function stopCompaction(chat) {
    try {
      const r = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/compact/stop`, { method: "POST", body: {} });
      // Nobody waits on the summary of Filament's copy: its stop is answered here.
      if (r?.copy) toast("Stopped: Filament's copy keeps its turns as they are, until the agent next compacts");
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  return { roomMade, compactingBetween, roomNotMade, switchNowOf, noteCompacting, moveHolder, switchHeard, readSwitch,
    paintCompacting, movingBetween, opensElsewhere, syncCompacting };
}
