// @ts-check
// Compact, reset and undo, as the person asks for them: at rest or in the middle of a turn, with words of theirs; where the
// new window's row stands in the conversation; and a compaction taken back.
import { fmt } from "../../lib/format.js";
import { api, VIEW_ONLY_REFUSED } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { VIEW_ONLY_WORDS } from "../composer/composer.js";
import { sessionMethod } from "../widgets/compaction.js";
import { repaintContextHow } from "../how-sheet.js";
import { compactionWords, compactionFacts } from "../lib/labels.js";
import { holdsRow, afterCompactionUndo, completeCompaction, newerCompaction, withCopy, turnNumbered } from "../conversation/history.js";
import { onBus } from "../lib/bus.js";

/** @param {import("../app.js").Page} page */
export function createCompact(page) {
  const { bustPreview, errText, paintMeter, roomMade, roomNotMade, sidebar, toast, transcript, viewOnlyPage, widgets } = page;

  /**
   * Compact while a turn runs (BUG-21): an agent turn takes a `compact` steer and folds its older rounds at the loop's
   * next step, by the line's own machinery, the newest rounds whole; the session's archive compaction still waits for
   * the turn to end. A turn whose run id is not known yet says so. Answers false: nothing was archived.
   * @param {any} chat @param {string | null} method
   */
  async function compactMidTurn(chat, method) {
    await steerCompact(chat, method);
    return false;
  }

  /**
   * The `compact` steer into a running turn of Filament's loop (BUG-21): its older rounds fold into one summary at the
   * loop's next step, the newest whole — in an Instant-fold chat with no model call (I2 J10). Each outcome is said in a
   * toast; answers whether the turn took it.
   * @param {any} chat @param {string | null} [method]  a method asked for, which applies between turns only
   * @returns {Promise<boolean>}
   */
  async function steerCompact(chat, method = null) {
    const live = chat.live;
    // A coding agent compacts its own context as it works: the fold is the loop's (HarnessV3-ACP AC1-5); Filament makes
    // room in an agent's session between its turns (AC5). The turn's own engine once its run is known: the chat's model
    // may have moved since it started (the owner's of 12-05).
    if (live && (live.runKind ? live.runKind === "coding-agent" : page.codingAgentModel(chat.model))) {
      toast("A coding agent compacts its own context as it works — compact this session once its turn ends");
      return false;
    }
    // The turn's first moment: its run id rides the reply's head a beat after the send. Wait a little for it rather
    // than refuse a Compact that works a second later (the UI/UX review, 2026-09-30).
    for (let i = 0; i < 30 && live && chat.live === live && !live.runId; i++) await new Promise((r) => setTimeout(r, 100));
    if (live && chat.live === live && live.runId) {
      try {
        await api(`/runs/${encodeURIComponent(live.runId)}/steer`, { method: "POST", body: { kind: "compact", text: "", from: "harness" } });
        const said = sessionMethod(chat.view) === "fold" ? "Folding at the loop's next step: this turn's older rounds fold with no model call, the newest stays whole"
          : "Compacting at the loop's next step — this turn's older rounds fold into one summary, the newest stay whole";
        toast(`${said}${method ? " (a method choice applies to a compaction between turns)" : ""}`);
        return true;
      } catch (e) {
        toast(errText(e), "err");
        return false;
      }
    }
    toast(
      chat.live !== live ? "The turn just ended — press Compact again to compact the session"
        : "The turn hasn't opened its run yet — try Compact again in a few seconds",
    );
    return false;
  }

  /**
   * Compact now — the Context and Compaction widgets' action and the banner's remedy: make room by the session's
   * compaction method — in a coding agent's session, its way — or `method` or the agent's `way` for this once
   * (HarnessV3-Compaction; HarnessV3-ACP AC5-8). The boundary row lands after the turn the compaction ends on, when this
   * page holds it, with Undo on it until the next message. While an agent turn runs, the loop folds that turn's older
   * rounds at its next step instead (compactMidTurn). Answers whether the compaction was written.
   * `once`: the writer chosen for this compaction alone — the same model, or a side model (the card that asks before a
   * message: `choiceCompaction`); `sending`: the card's Compact and send, whose message goes on once room is made
   * (compactNow).
   * @param {any} chat @param {string | null} [method] @param {"own" | "self" | "ours" | null} [way]
   * @param {{ writer?: "session" | "model", model?: string } | null} [once] @param {{ sending?: boolean, message?: any[] | null }} [o]
   */
  async function compactSession(chat, method = null, way = null, once = null, { sending = false, message = null } = {}) {
    if (chat.live) return compactMidTurn(chat, method);
    return compactNow(chat, { method, way, once, sending, message });
  }

  /**
   * The compaction, asked of the server and placed on the page. `onceTurnEnds` is Stop and compact's (`stopAndCompact`):
   * the server waits for the session's running turn to end, with no clock, then compacts. `sending`: the card's Compact
   * and send (HarnessV4_Tasks U11) — its message goes on at once, so the toast says room was made and what it came to,
   * and that the message is on its way where its chat is shown (another chat shown, the message may wait in its own
   * chat's queue, or be refused there, said in that queue); one that could not answers the words of why, for the card to
   * say, in place of a toast. `by: "last"`: written as the model that answered the chat's last turn — a switch's handoff.
   * `message`: the content that send carries (`againContent`), which the server weighs in the room a summary may take.
   * @param {any} chat @param {{ method?: string | null, way?: "own" | "self" | "ours" | null, onceTurnEnds?: boolean, once?: { writer?: "session" | "model", model?: string } | null, sending?: boolean, by?: "last" | null, message?: any[] | null }} [o]
   * @returns {Promise<true | false | string>}
   */
  async function compactNow(chat, { method = null, way = null, onceTurnEnds = false, once = null, sending = false, by = null, message = null } = {}) {
    if (viewOnlyPage()) {
      if (sending) return VIEW_ONLY_WORDS;
      toast(VIEW_ONLY_REFUSED, "err");
      return false;
    }
    // What is sent meanwhile waits for it from now (`compactingBetween`), and goes, or waits paused, as it ends.
    chat.compactAsked = (Number(chat.compactAsked) || 0) + 1;
    // The left bar's Now lists it under Working from the ask (`compactingChats`): the server's first word comes after.
    sidebar.refreshNow();
    /** @type {boolean | string} */
    let made = false;
    try {
      return (made = await compactAsk(chat, { method, way, onceTurnEnds, once, sending, by, message }));
    } finally {
      chat.compactAsked = Math.max(0, (Number(chat.compactAsked) || 1) - 1);
      sidebar.refreshNow();
      if (made === true) roomMade(chat);
      else roomNotMade(chat);
    }
  }

  /** `compactNow`'s ask, and what its answer says. @param {any} chat @param {{ method: string | null, way: string | null, onceTurnEnds: boolean, once: any, sending: boolean, by?: string | null, message?: any[] | null }} o */
  async function compactAsk(chat, { method, way, onceTurnEnds, once, sending, by = null, message = null }) {
    try {
      // `sending`: the server holds the chat's wakes for the message (the owner's of 11-09), which goes first.
      const r = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/compact`, { method: "POST", body: { ...(method ? { method } : {}), ...(way ? { way } : {}), ...(method && once ? { once } : {}), ...(onceTurnEnds ? { onceTurnEnds: true } : {}), ...(by ? { by } : {}), ...(sending ? { sending: true, ...(message ? { message } : {}) } : {}) } });
      toast(sending
        ? `Room made${compactionFacts(r.compaction)}${chatOf(state.currentId) === chat ? " — your message is on its way" : ""}`
        : `${compactionWords(r.compaction)}${compactionFacts(r.compaction) || (r.compaction.chars ? ` (${fmt.n(r.compaction.chars)} chars)` : "")} — Undo is on its row until you send`);
      placeCompaction(chat, r.boundary);
      widgets.paint();
      repaintContextHow(true);
      // The meter reads the next request as the server composes it now, not the last request's figure (LD-D6, F20).
      if (chatOf(state.currentId) === chat) paintMeter(chat);
      return true;
    } catch (e) {
      // Stopped from its row (U3-5), or from the card: the person's word, not a failure.
      const stopped = /** @type {any} */ (e)?.body?.stopped === true;
      // Room made already for the message — a Compact and send's, or a handoff's summary, whose press made it and whose send
      // after was refused —: every turn is under it, and the message goes on from it (the hunt of 11-09: the second press
      // was refused as nothing to compact, for good).
      if (sending && /** @type {any} */ (e)?.body?.covered === true) return true;
      if (sending) return stopped ? "Stopped: nothing was compacted, and your message waits here." : `Room was not made: ${errText(e)}. Your message waits here.`;
      if (stopped) toast("Compaction stopped: nothing was written");
      else toast(errText(e), "err");
      return false;
    }
  }

  /**
   * Reset (`POST /sessions/:id/reset`, the owner's of 12-19): the coding agent's next turn starts a fresh session from
   * Filament's copy, by a handoff's order. What is sent meanwhile waits for it, as for Compact now, and a compaction it
   * made is placed on the page with its Undo.
   * @param {any} chat
   */
  async function resetSession(chat) {
    if (viewOnlyPage()) return void toast(VIEW_ONLY_REFUSED, "err");
    chat.compactAsked = (Number(chat.compactAsked) || 0) + 1;
    sidebar.refreshNow();
    let made = false;
    try {
      const r = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/reset`, { method: "POST", body: {} });
      toast(`Reset: ${r.note}`);
      if (r.boundary) placeCompaction(chat, r.boundary);
      else bustPreview();
      widgets.paint();
      repaintContextHow(true);
      if (chatOf(state.currentId) === chat) paintMeter(chat);
      made = true;
    } catch (e) {
      toast(errText(e), "err");
    } finally {
      chat.compactAsked = Math.max(0, (Number(chat.compactAsked) || 1) - 1);
      sidebar.refreshNow();
      if (made) roomMade(chat);
      else roomNotMade(chat);
    }
  }

  // A worktree template's copy (HarnessV4_Four_Plan FO-D37): its row where this page holds the chat, running, then
  // done. One told before this page knew the chat's id is read with its first turn's end (`turn.copies`).
  onBus((msg) => {
    if (msg?.type !== "worktree-copy" || !msg.chainId || !msg.boundary) return;
    const chat = page.chatByChain(String(msg.chainId));
    if (chat) placeCopy(chat, msg.boundary);
  });

  /** A copy's row onto the chat's turns, in the place of the same copy's. @param {any} chat @param {any} b */
  function placeCopy(chat, b) {
    const home = withCopy(chat.turns, b);
    if (home && chatOf(state.currentId) === chat) transcript.drawBoundaries(home);
  }

  /**
   * A compaction the server just wrote, placed on the page — Compact now's, and a command's that compacted inside its own
   * turn (`/compact`, `/autofit`: HarnessV3-Launch RD-D4). Its row lands after the turn it ends on, when this page holds
   * that turn, with the Undo the server gave it.
   * @param {any} chat @param {any} boundary
   */
  function placeCompaction(chat, boundary) {
    // A compaction moves neither the settings hash nor the turn count — the epoch is what tells the compose cache
    // the conversation changed (the head card and the tally must not quote the world before the summary).
    bustPreview();
    // A read that landed first — as the turn finished, another page's turn followed, the feed back — holds it already,
    // with its Undo as the server gave it; one an Undo was heard for, here or in another tab, stays gone.
    if (chat.undoneIds?.has(Number(boundary.id))) return;
    if (holdsRow(chat.turns, boundary)) {
      if (boundary.partial) return;
      const home = completeCompaction(chat.turns, boundary);
      if (!home) return;
      (chat.rowsHeard ||= []).push({ at: Date.now(), row: boundary });
      if (chatOf(state.currentId) === chat) transcript.drawBoundaries(home);
      return true;
    }
    // A read asked before it lacks it, and is told it (`hydrate`).
    (chat.rowsHeard ||= []).push({ at: Date.now(), row: boundary });
    // One older than a compaction the page holds takes no Undo from it.
    const stale = newerCompaction(chat.turns, boundary.id);
    undoOnlyOn(chat, boundary);
    const after = turnNumbered(chat.turns, boundary.afterTurn);
    if (after) {
      after.boundariesAfter = [...(after.boundariesAfter || []), { ...boundary, at: boundary.at || Date.now(), ...(stale && boundary.undoable ? { undoable: false } : {}) }];
      if (chatOf(state.currentId) === chat) transcript.drawBoundaries(after);
    }
    return true;
  }

  /**
   * Only the newest compaction can be undone: of the chat's compaction rows, `row`'s copy alone offers Undo — the rows
   * before it lose theirs. One of Filament's copy alone moved no session and takes no Undo from another, and one older
   * than a compaction the page holds — a read that was asked first, landing last — takes none from that one.
   * @param {any} chat @param {any} row
   */
  function undoOnlyOn(chat, row) {
    if (row.detail?.copy || newerCompaction(chat.turns, row.id)) return;
    for (const t of chat.turns) {
      let moved = false;
      for (const b of [...(t.boundaries || []), ...(t.boundariesAfter || [])]) {
        if (b.type !== "compaction") continue;
        const on = b.id != null && row.id != null && Number(b.id) === Number(row.id);
        if (!!b.undoable === on) continue;
        b.undoable = on;
        moved = true;
      }
      if (moved && chatOf(state.currentId) === chat) transcript.drawBoundaries(t);
    }
  }

  /**
   * Undo a compaction (the timeline row's and the Compaction widget's Undo): the server takes the row and its marks
   * back, or refuses in words (a turn since, not the newest). The row leaves the transcript, the compaction now on top
   * offers its Undo as the server names it, the preview composes afresh, and every widget repaints. Answers whether it
   * was undone.
   * @param {any} chat @param {number} id
   */
  async function undoCompactionIn(chat, id) {
    try {
      const r = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/compactions/${encodeURIComponent(String(id))}/undo`, { method: "POST", body: {} });
      toast(`Undone: turns ${r.undone.fromTurn}–${r.undone.toTurn} are back as they were`);
      compactionUndone(chat, id, r.undoable == null ? null : Number(r.undoable));
      return true;
    } catch (e) {
      toast(errText(e), "err");
      return false;
    }
  }

  /**
   * A compaction undone, by this page or in another tab (`compaction-undone` on the feed): its row leaves the
   * transcript, the compaction now on top offers its Undo as the server names it (`next`; null for none), the compose
   * preview is read afresh — the one cached is of the history before the Undo, the chat shown or not — and the open
   * chat's widgets repaint. The word is kept on the chat (`undoneHeard`): a transcript read asked before it holds the
   * compaction still, and is told it again (`hydrate`); and its id (`undoneIds`, never used again), which no row the page
   * places after takes back (`placeCompaction`, a turn's end). @param {any} chat @param {number} id @param {number | null} next
   */
  function compactionUndone(chat, id, next) {
    (chat.undoneHeard ||= []).push({ at: Date.now(), id, next });
    (chat.undoneIds ||= new Set()).add(Number(id));
    const open = chatOf(state.currentId) === chat;
    for (const t of afterCompactionUndo(chat.turns, id, next)) if (open) transcript.drawBoundaries(t);
    bustPreview();
    if (!open) return;
    widgets.paint();
    repaintContextHow(true);
    // The history is back as the last request sent it: so is the meter's figure, unless an older compaction stands.
    paintMeter(chat);
  }

  return { compactSession, compactNow, steerCompact, undoCompactionIn, resetSession, compactionUndone,
    placeCompaction, placeCopy, undoOnlyOn };
}
