// @ts-check
// A chat read from the server: its transcript, settings, runs and what stands beside them, laid into the page's own view
// of it.
import { api } from "../lib/api.js";
import { waitingOwes } from "../waiting.js";
import { state, chatOf, applySessionView } from "../state.js";
import { attachmentBlock } from "../composer/attachments.js";
import { readSince } from "../lib/release.js";
import { withReadRuns } from "../lib/turn-reads.js";
import { transcriptWhole, writtenSince } from "../../rules/transcript-since.js";
import { pauseOf } from "../lib/labels.js";
import { transcriptTurns, reviewsMoved, withReadWork, mergedTurns, afterCompactionUndo, afterCompactionPlaced, undoEnded, nextNumber, newestOnRecord } from "../conversation/history.js";

/** @param {import("../app.js").Page} page */
export function createHydrate(page) {
  const { commandIds, composer, errText, folderIn, forkAt, headerModule, opening, paintWatchLine, rail,
    readTurnMemory, setComeBack, setIdleWake, setThreadWaits, sidebar, takeHeld, toast, transcript, views, widgets } = page;

  /**
   * Fork… on a chat's row: at the chat's newest turn the session forks at, as the header's Fork (`forkAt`), read from
   * its transcript — the row's count of finished turns is no turn's number once a turn failed between them.
   * @param {{ id: string, title?: string, cwd?: string, turns?: number }} s
   */
  async function forkSessionRow(s) {
    if (!Number(s?.turns)) { toast("That chat has no finished turn to fork from", "err"); return; }
    try {
      const at = forkAt({ turns: transcriptTurns(await api(`/sessions/${encodeURIComponent(s.id)}/transcript?work=0`)) });
      if (!at) { toast("That chat has no finished turn to fork from", "err"); return; }
      const fork = await api(`/sessions/${encodeURIComponent(s.id)}/fork`, { method: "POST", body: { atTurn: Number(at.n) } });
      page.openFork({ cwd: s.cwd || "", model: "", title: s.title || "", turns: [] }, fork);
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  /**
   * The session as the server has it: its turns (the archived user message, the work, the final answer — read-only
   * here), the boundaries between them, the settings in force, a parked question, a turn running elsewhere. Replaces
   * the chat's earlier turns in place; the turns sent from this page stay.
   * @param {any} chat @param {{ whole?: boolean }} [o]  `whole`: every turn read again (Reload), not those written since
   */
  async function hydrate(chat, { whole = false } = {}) {
    if (!chat.chainId) return;
    // The transcript alone (Facade FB): a turn's numbers and notes come from its facts (D2), its card rides beside
    // it — no request records are fetched for the footers.
    const asked = Date.now();
    // Reads of one chat can be on their way at once (it opens as another tab's turn is heard, a turn's end reads it as
    // Reload does): one asked before the read drawn last holds less than that one, and draws nothing over it.
    const mine = (chat.readsAsked = (chat.readsAsked || 0) + 1);
    const projectRead = chat.projectRead;
    // Each turn's work is held back (a long session's is hundreds of megabytes): the timeline reads a turn's as its
    // row nears the screen, and what this page had read of a turn stays with it. The turns the chat holds are sent again
    // only where written since (rules/transcript-since.js): a long chat's whole read is megabytes, at each turn's end.
    const chainId = String(chat.chainId);
    const held = whole ? null : chat.served;
    const sent = await api(`/sessions/${encodeURIComponent(chainId)}/transcript?work=held${writtenSince(held, chainId)}`);
    if ((chat.readDrawn || 0) > mine) return;
    // A read drawn while this one was on its way (one asked before it, a Reload's) holds the turns on screen: the turns
    // written since are put in among those, never among the ones this read was asked with, which they replaced.
    const base = held && chat.served;
    const read = transcriptWhole(sent, base, chainId);
    // One that cannot be put together with those is read again past them; one that cannot with the turns it was asked
    // with, whole.
    if (!read) return hydrate(chat, { whole: base === held });
    chat.readDrawn = mine;
    chat.served = read.served;
    const tr = read.tr;
    opening.delete(chat);
    // An ended turn the reading holds unchanged is the page's own, as read and drawn (`transcriptTurns`); one it makes
    // anew takes what the page had read of its run, its changes and the meter's record (lib/turn-reads.js), which it would
    // read all again. The way a limit card took goes with them (`keptOfTurn`).
    const turns = withReadRuns(withReadWork(transcriptTurns(tr, chat.turns), chat.turns), chat.turns, page.keptOfTurn);
    // A question the session holds is put on its newest turn from this read (below): one a kept turn held is over.
    for (const t of turns) if (t.paused) t.paused = null;
    // The compaction running for it now (HarnessV4_Tasks U3-5): a page opened while one runs draws it at once. The
    // feed's word, where it came after this read was asked, is the newer one.
    if ((state.compactingHeard.get(String(chat.chainId)) || 0) < asked) page.noteCompacting(String(chat.chainId), tr.compacting || null);
    // What its coding agent runs now beside its work (HarnessV4_Tasks U1): the events feed says each change after
    // (`setAgentTasks`), and its word, where it came after this read was asked, is the newer list.
    if ((Number(chat.agentTasksAt) || 0) < asked) chat.agentTasks = Array.isArray(tr.agentTasks) ? tr.agentTasks : [];
    // The watchers that watch it or wake it (the plan of 11-11, its w8): the feed says the list again at each change of
    // its Space's routines (`setWatchers`), and its word, where it came after this read was asked, is the newer list.
    if ((Number(chat.watchersAt) || 0) < asked) chat.watchers = Array.isArray(tr.watchers) ? tr.watchers : [];
    if (chatOf(state.currentId) === chat) paintWatchLine();
    // The turns its watchers reviewed, by their numbers: the feed says the map again where it moves (`setReviews`), and
    // its word, where it came after this read was asked, is the newer one. Put on the turns once they are merged.
    if ((Number(chat.reviewsAt) || 0) < asked) chat.reviews = tr.reviews || {};
    // The commands its agents run in the background now (HarnessV4_Background_Plan E38): the feed says each change after.
    if (Array.isArray(tr.commands)) {
      const was = commandIds(state.commands.get(String(chat.chainId)));
      if (tr.commands.length) state.commands.set(String(chat.chainId), tr.commands);
      else state.commands.delete(String(chat.chainId));
      // Now says them too: the holders read that follows sees nothing new (E38's live look, after a reload).
      if (commandIds(tr.commands) !== was) sidebar.refreshNow();
    }
    // The come-back its agent set, while it waits (the Designer's of 10-27): the feed says each change after.
    if ("comeBack" in tr) setComeBack(String(chat.chainId), tr.comeBack);
    // …and Filament's check-in on its agent idle while its command runs (the owner's of 11-08).
    if ("idleWake" in tr) setIdleWake(String(chat.chainId), tr.idleWake);
    chat.subagentSent = new Set(Array.isArray(tr.subagentSent) ? tr.subagentSent : []);
    chat.subagentHeld = new Set(Array.isArray(tr.subagentHeld) ? tr.subagentHeld : []);
    // The answers the developer overruled, each with the first line of their words (HarnessV4_Tasks E15 step 3).
    chat.subagentOverruled = new Map(Object.entries(tr.subagentOverruled || {}).map(([key, v]) => [key, { words: String(/** @type {any} */ (v)?.words || "") }]));
    // The pictures its helpers drew that no turn launched (HarnessV4_Visuals_Plan VS-D48): the session keeps them.
    chat.visuals = Array.isArray(tr.visuals) ? tr.visuals : [];
    // The pages its agent published, each by its call (HarnessV4_Artifacts_Plan AF-D38): a turn read from its archived
    // work finds each card's place by them.
    chat.made = Array.isArray(tr.artifacts) ? tr.artifacts : [];
    // …and its helpers', by helper and exchange (AFC-100): a card names them after Filament has let its helper go.
    chat.helpersMade = Array.isArray(tr.helpersMade) ? tr.helpersMade : [];
    // The chats linked to it as threads, named (core/threads.js): the header's chip reads them (`paintThreads`).
    chat.threads = tr.threads || null;
    // A thread on another machine's stand-in: that machine, its chat there, its branch here and its state there; the
    // feed's `there` says each move after (`thereHeard`).
    chat.remote = tr.remote || null;
    // …and those it waits on while it rests (the owner's design of 11-30): the feed says each change after.
    setThreadWaits(String(chat.chainId), tr.waits);
    // Another machine's chat now, or on its way there: kept to read here (`paintAway`). Or the one it came here from.
    chat.away = tr.away || null;
    chat.cameFrom = tr.cameFrom || null;
    // A team's own chat, kept to read since Teams became orchestrators: the chat it worked for (`paintKept`).
    chat.pastTeam = tr.pastTeam || null;
    // The agents asked in a session that has no turn yet (AG-24): with a turn, the turns hold their marks.
    chat.asked = turns.length ? [] : (Array.isArray(tr.boundaries) ? tr.boundaries : []).filter((/** @type {any} */ b) => b?.type === "subagent");
    // The cards for sub-agents that change files, as the read says them, where the feed said nothing later.
    for (const b of Array.isArray(tr.boundaries) ? tr.boundaries : []) if (b?.type === "held") takeHeld({ ...b, chainId: b.chainId || chat.chainId });
    // A turn this page sent is already on screen with its live blocks; the server's copy of it is the same turn — but
    // a turn whose reply the page gave up is drawn from the server's copy (keptPageTurns). In turn order: another
    // tab's turns can come after this page's (mergedTurns).
    chat.turns = mergedTurns(chat.turns, turns);
    reviewsMoved(chat.turns, chat.reviews);
    // What this page heard after this read was asked — an Undo (`compactionUndone`), whose compaction the read holds
    // still; a compaction it placed (`placeCompaction`, a turn's end), which the read lacks; a message it sent, which ended
    // every Undo (`sendMessage`) — is told it again, in the order heard. One heard before it is in the read; no read drawn
    // later was asked before this one.
    chat.undoneHeard = (chat.undoneHeard || []).filter((/** @type {any} */ u) => u.at >= asked);
    chat.rowsHeard = (chat.rowsHeard || []).filter((/** @type {any} */ p) => p.at >= asked);
    for (const h of [...chat.rowsHeard, ...chat.undoneHeard].sort((a, b) => a.at - b.at)) {
      if (h.sent) undoEnded(chat.turns);
      else if (h.row) afterCompactionPlaced(chat.turns, h.row, { asRead: !!h.asRead });
      else afterCompactionUndo(chat.turns, h.id, h.next);
    }
    chat.title = tr.title || "";
    // A move another page asked for, heard at its release (`sessionLetGo`): a read asked since has the chat in the
    // transcript's folder, the one it moved to, as the page that asked has it (`movedTo`). Any other read keeps the folder
    // the page holds.
    const moved = !!chat.movedAt && chat.movedAt <= asked;
    if (moved) chat.movedAt = 0;
    const cwdWas = chat.cwd;
    const filed = tr.projectId && projectRead === chat.projectRead && tr.projectId !== chat.projectId;
    if (filed) chat.projectId = tr.projectId;
    chat.cwd = ((moved || filed) && tr.cwd) || chat.cwd || tr.cwd || "";
    chat.model = chat.model || tr.model || "";
    chat.paused = tr.paused || null;
    // The rewind that stands, while its Undo can take it back (the Designer's rewind in place): its line draws it.
    chat.rewind = tr.rewind || null;
    // The session view (Facade D7): the hydrate is one of its updaters. Settings come from the settings document
    // (the registry rides along), windows and the holder from the transcript — nothing keeps a
    // second copy of what the view holds.
    applySessionView(chat, {
      windows: tr.windows || [],
      // The transcript's live holder carries `startedAt`, the view's contract is `since` — normalized here, so
      // the queue's line and the chip's "working for" read a real figure until the events feed's next holder lands.
      holder: tr.live?.window ? { ...tr.live, since: tr.live.since ?? tr.live.startedAt } : null,
    });
    // The newest finished turn's facts ride the hydrate too (D7): the widgets' Now section survives a reload.
    const newestFacts = [...turns].reverse().find((t) => t.facts)?.facts;
    if (newestFacts) applySessionView(chat, { facts: newestFacts });
    readTurnMemory(chat);
    // A turn running elsewhere (another tab, a reload mid-run) is painted live from the start — the open fold with its
    // timer — never as an unanswered turn; then a turn of the harness's is followed here by its run. A message on no record
    // comes after it (`newestOnRecord`).
    const last = newestOnRecord(chat.turns);
    const following = !!(tr.live && !chat.live && last?.past && last.status === "open");
    if (following) {
      last.status = "streaming";
      last.startedAt = tr.live.startedAt || last.startedAt;
    }
    // The read holds every turn heard before it was asked (lib/release.js `readSince`) — except one of this harness's that
    // has taken the session and not yet written its message: still to be read, as followElsewhere reads again.
    if (!(tr.live?.window === "harness" && !following && !chat.live)) readSince(chat, asked);
    // Drawn where it shows: a chat read while another is shown (its turn ended in the background) is drawn when it is
    // shown again, as its run's events are — drawn here, it took the transcript over from the chat on screen.
    if (chatOf(state.currentId) === chat) page.drawChat(chat);
    // The folder came with the transcript: the header follows the chat shown, drawn there before it came.
    if (chat.id === state.currentId) headerModule.setChat(chat);
    // A move's folder, the folder's own change: its leaf, the tool cards' paths and the git chips follow it (`movedTo`).
    if (chat.cwd !== cwdWas && (moved || filed) && chat.id === state.currentId) folderIn.dispatchEvent(new Event("change"));
    // The harness queue across a reload (D14): a waiting send saved before the reload comes back as its row — with
    // the queue re-armed while the chat is still held (its move, a coding agent's own turn), or sent at once when that
    // has ended.
    if (chat.chainId && !chat.waiting) {
      const owes = waitingOwes(page.wstore.read(String(chat.chainId)), tr.live);
      if (owes && !chat.turns.some((t) => t.status === "waiting")) {
        const payload = owes.payload;
        const files = payload.attachments || [];
        /** @type {any} */
        const turn = {
          n: nextNumber(chat.turns),
          userText: payload.text || "(attachments)",
          // The message whole, as its send drew it: its pictures and chips, and what a way on sends again (`againOf`).
          attachments: files.map((/** @type {any} */ a) => ({ name: a.name, size: a.size, kind: a.kind })),
          sent: [...files],
          userContent: [...files.map((/** @type {any} */ a) => attachmentBlock(a)), ...(payload.text ? [{ type: "text", text: payload.text }] : [])],
          blocks: [],
          steers: [],
          status: "waiting",
          segments: [],
          requestId: null,
          runId: null,
          boundaries: [],
          boundariesAfter: [],
        };
        chat.turns.push(turn);
        transcript.startTurn(turn);
        page.armWaiting(chat, turn, payload);
        // Its footer, once armed: the queue's line, Cancel, and Stop it and go first where it waits on a coding agent's own
        // turn.
        transcript.drawFoot(turn);
      }
    }
    // Only the transcript's open tail is followed: a turn that has taken the session but not yet written its message
    // has no row of its own here, and the run must not draw onto the turn before it (followElsewhere reads again).
    if (following && (!tr.live.window || tr.live.window === "harness")) page.followLiveTurn(chat, tr.live);
    else if (!tr.live && chat.paused) {
      const last = newestOnRecord(chat.turns);
      if (last && last.past) {
        // A waiting question comes back named, with its choices (TL-D11); a permission with its tool, the words it
        // asked in — the card says them, and the reply's copy of them is left out (LD-D7) — and the always-allow
        // waiting for its shape (HarnessV3-Views V3) and a command whole with the reason it asks (V6-9).
        last.paused = pauseOf(chat.paused);
        transcript.pause(last);
      }
    }
    // The view's arming (D7): the subscription that repaints the composer's faces, and the settings document.
    page.armSessionView(chat);
    if (chatOf(state.currentId) === chat) {
      page.setTitle(chat);
      if (chat.model) composer.setModel(chat.model);
      composer.setSessionView(chat.view, !!chat.chainId);
      widgets.paint();
      page.paintMeter(chat);
      views.draw();
      // The side pane follows the turns read: Changes' Turn shows the newest, which a pane drawn before they came lacked.
      rail.refreshInPlace();
    }
  }

  return { forkSessionRow, hydrate };
}
