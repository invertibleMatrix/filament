// @ts-check
// What the events feed tells the page of its chats: runs let go, turns that began or ended elsewhere, names, moves, spend,
// watchers, reviews, a compaction as it goes on and lands.
import { api } from "../lib/api.js";
import { MOVE_WINDOW } from "../waiting.js";
import { state, chatOf, applySessionView } from "../state.js";
import { isClientView } from "../widgets/compaction.js";
import { NAMED_MS } from "../sidebar.js";
import { noteUnseenTurn } from "../lib/release.js";
import { pageShown } from "../lib/page-shown.js";
import { repaintContextHow } from "../how-sheet.js";
import { paintBand } from "../panes/changes.js";
import { threadCardsHeard } from "../panes/threads-pane.js";
import { afterCompactionCost } from "../conversation/history.js";
import { onBus } from "../lib/bus.js";

/** @param {import("../app.js").Page} page */
export function createHeard(page) {
  const { bustPreview, commandCenter, folderIn, headerModule, hydrate, mcpRecovery, movesHere, movingHeard, opening,
    paintMeter, rail, readThreadCards, setAgentTasks, setComeBack, setCommands, setIdleWake, setReviews,
    setThreadWaits, setWatchers, sidebar, threadArchivedNow, titleEl, toast, transcript, views, widgets } = page;

  /**
   * The open chat's session was let go — the events feed's release, or the holders resync's for one the feed dropped —
   * after a holder whose work the page drew none of as it ran: a chat's move another page asked for (`MOVE_WINDOW`: its
   * "Moved to …" row and its change rounds are the transcript's; the move this page asked for reads the chat at its own
   * end, `movedTo`). The chat is read again now, in the folder it moved to (`movedAt`), and the left bar with it. The
   * chat's own send, should one run meanwhile, reads it at its end. A harness turn is followed by its run, and its release
   * reads nothing more.
   * @param {any} chat @param {any} was  the holder the view had
   */
  function sessionLetGo(chat, was) {
    if (was?.window !== MOVE_WINDOW || was.projectMove || movesHere(chat)) return;
    chat.movedAt = Date.now();
    if (chat.live) {
      chat.hydrateAfterSend = true;
      return;
    }
    hydrate(chat).catch(() => {});
    sidebar.load();
  }
  /**
   * The open chat is an outside client's, whose turn ended — the events feed's word with no holder, as no lock holds a
   * client's chat (the server hears it of memory): the turn its client sent is on record now, and the chat is read again.
   * The chat's own send, should one run meanwhile, reads it at its end; the left bar reads its list on the same word.
   * @param {any} chat
   */
  function clientTurnEnded(chat) {
    if (chat.live) {
      chat.hydrateAfterSend = true;
      return;
    }
    // Out of sight, the read waits for the page to show again (`catchUpOnShow`).
    if (!pageShown()) return void page.catchUpOnShow();
    hydrate(chat).catch(() => {});
  }
  /**
   * The open chat's view after the five-second holders read (D11), where the feed dropped a holder change: set right as
   * the feed's own `turn` would have — a take (the queue waits, another harness tab's turn is drawn) or a release (the
   * queue is freed, and a move the page drew none of is read, `sessionLetGo`). The read keeps no holder older than the
   * feed's word (sidebar.js `loadHolders`); a chat whose own turn runs has its holder from that turn. A chat being opened
   * is being read: its read sets its view, and another harness tab's turn that holds it is read once that read has
   * landed, where the read did not follow it (`noteUnseenTurn`, openSession) — never by a read beside it, which drew the
   * turn twice.
   * A chat whose own turn runs keeps its holder from that turn, but its phase follows the read: a phase's end the feed
   * dropped left the live line saying "compacting first" while the turn went on for minutes (the owner's GLM chat of
   * 11-26).
   * @param {any} c  the chat shown
   */
  function resyncHolder(c) {
    // A move's turn taking the chat, or its end, that the feed dropped.
    if (c?.chainId) page.moveHolder(c, state.holders.get(String(c.chainId)) || null);
    if (c?.chainId && c.live) {
      const held = state.holders.get(String(c.chainId)) || null;
      const phase = held?.window === "harness" ? held.phase || null : null;
      if (JSON.stringify(c.live.turn?.phase || null) !== JSON.stringify(phase)) transcript.phase(c.live.turn, phase);
      return;
    }
    if (!c?.chainId) return;
    const held = state.holders.get(String(c.chainId)) || null;
    if (opening.has(c)) return void (held?.window === "harness" && noteUnseenTurn(c, null, Date.now()));
    const was = c.view?.holder || null;
    if ((held?.window || null) === (was?.window || null) && held?.projectMove === was?.projectMove) return;
    applySessionView(c, { holder: held });
    if (held?.window === "harness") page.followElsewhere(c);
    else sessionLetGo(c, was);
  }
  // A chat's running commands, the whole list at each start and end (HarnessV4_Background_Plan E38-D4): the open chat's
  // status draws them; the left bar's Now reads the same list.
  onBus((msg) => {
    if (msg?.type === "commands" && msg.chainId) setCommands(String(msg.chainId), msg.commands);
  });
  // A chat's come-back at each set, replace, Cancel, Stop and its time coming (the Designer's of 10-27): the open chat's
  // status says it; the left bar's Now reads the same map.
  onBus((msg) => {
    if (msg?.type === "come-back" && msg.chainId) setComeBack(String(msg.chainId), msg.comeBack);
    if (msg?.type === "idle-wake" && msg.chainId) setIdleWake(String(msg.chainId), msg.idleWake);
  });
  // A chat's threads (the owner's design of 11-30): the ones it waits on, as a turn of it or of one of them takes or lets
  // go of its chat; a letter kept between a thread and its lead, or a thread started, read again for each chat of the
  // two the page holds; and a thread archived or brought back, however it was, which the chats naming it hold so.
  onBus((msg) => {
    if (msg?.type === "waits" && msg.chainId) setThreadWaits(String(msg.chainId), msg.waits);
    if (msg?.type === "there" && msg.chainId) page.thereHeard(String(msg.chainId), msg.there || null);
    if (msg?.type === "settings" && msg.chainId && (msg.archived === true || msg.unarchived === true)) {
      threadArchivedNow(String(msg.chainId), msg.archived === true);
      const shown = page.chatByChain(String(msg.chainId));
      if (shown) shown.archived = msg.archived === true;
    }
    if (msg?.type === "thread-cards" && Array.isArray(msg.chainIds)) for (const id of new Set(msg.chainIds.map(String))) void readThreadCards(page.chatByChain(id));
    // The lists a thread's agents run on until it sets its own are those of the chats above it: one written is read again.
    if (msg?.type === "settings" && msg.chainId) {
      const chat = chatOf(state.currentId);
      if (chat?.view?.settings?.leadLists?.above?.includes(String(msg.chainId))) void page.refreshSessionDoc(chat);
    }
    // The Threads pane on screen reads its cards of them again too: a thread's last letter, one started.
    if (msg?.type === "thread-cards" && Array.isArray(msg.chainIds)) threadCardsHeard(msg.chainIds.map(String));
  });
  // A chat named by the side model (Settings › Experimental): its name now, which the header writes in where it shows.
  onBus((msg) => {
    if (msg?.type !== "named" || !msg.chainId || !msg.title) return;
    const chat = page.chatByChain(String(msg.chainId));
    if (!chat) return;
    chat.title = String(msg.title);
    if (chat !== chatOf(state.currentId)) return;
    page.setTitle(chat);
    titleEl.classList.add("is-named");
    setTimeout(() => titleEl.classList.remove("is-named"), NAMED_MS);
  });
  /** Refile the chat in place. Its turns, draft and scroll have not changed.
   * @param {any} chat @param {string} project @param {string} cwd */
  function projectMoved(chat, project, cwd) {
    if (!project || !cwd || chat.projectId === project) return;
    chat.projectId = project;
    chat.cwd = cwd;
    chat.gitAt = 0;
    if (chatOf(state.currentId) !== chat) return;
    headerModule.setChat(chat);
    folderIn.dispatchEvent(new Event("change"));
    rail.refreshInPlace();
    views.draw();
    paintBand();
  }

  // The chats the list moved (`sessions-moved`: deleted, moved, forked, a thread detached from its lead): the open chat
  // among them reads its linked chats again — the transcript's `threads`, beside one turn — which its header's chip and
  // thread words read before the list, so a detached thread's lead and threads go from them on every page.
  onBus((msg) => {
    if (msg?.type !== "sessions-moved" || !Array.isArray(msg.chainIds)) return;
    refreshMoved(msg.chainIds);
  });

  // A reply to this page's move can arrive after another window's Undo. Read the current project for both.
  // The newest read alone updates the header, whether the feed or this page asked for it.
  /** @param {string[]} chains */
  function refreshMoved(chains) {
    const ids = new Set(chains.map(String));
    for (const chat of state.chats.values()) {
      if (!chat.chainId || !ids.has(String(chat.chainId))) continue;
      const read = chat.projectRead = (chat.projectRead || 0) + 1;
      const gave = chat.away?.standing === "given";
      void api(`/sessions/${encodeURIComponent(String(chat.chainId))}/transcript?work=0&limit=1`)
        .then((/** @type {any} */ head) => {
          if (read !== chat.projectRead) return;
          projectMoved(chat, head?.projectId, head?.cwd);
          chat.threads = head?.threads || null;
          chat.away = head?.away || null;
          chat.cameFrom = head?.cameFrom || null;
          if (chatOf(state.currentId) === chat) {
            page.paintThreads(chat);
            commandCenter.refresh();
          }
          // It came back here, with every turn it had over there: read whole, for none of them was written here since.
          if (gave && !chat.away) hydrate(chat, { whole: true }).catch(() => {});
        })
        .catch(() => {});
    }
    const shown = chatOf(state.currentId);
    if (!shown?.chainId || !ids.has(String(shown.chainId))) commandCenter.refresh();
  }
  // A chat's coding agent's own tasks, the whole list at every change (HarnessV4_Tasks U1): the chat's status lists them.
  onBus((msg) => {
    if (msg?.type === "agent-tasks" && msg.chainId) setAgentTasks(String(msg.chainId), msg.tasks);
  });
  // A chat's watchers, the whole list at each change of its Space's routines: the lines over its box say them.
  onBus((msg) => {
    if (msg?.type === "watchers" && msg.chainId) setWatchers(String(msg.chainId), msg.watchers);
  });
  // …and the turns of a chat its watchers reviewed, the whole map at each review: the chip under each turn says them.
  onBus((msg) => {
    if (msg?.type === "reviews" && msg.chainId) setReviews(String(msg.chainId), msg.reviews);
  });
  // Every holder change, for every session, rides the events feed (Facade D11): it is where the open chat's view hears
  // its holder — the release included, which the waiting queue sends on.
  /**
   * A holder the feed said of a chat the page keeps, shown or not: a move's take is kept (`movingHeard`), and its release
   * marks the move — the chat's next read has it in the folder it moved to (`movedAt`, hydrate). Another holder ends it.
   * @param {any} chat @param {any} holder
   */
  function heardMove(chat, holder) {
    if (!chat) return;
    if (holder?.window === MOVE_WINDOW && !holder.projectMove) return void movingHeard.add(chat);
    if (movingHeard.delete(chat) && !holder && !movesHere(chat)) chat.movedAt = Date.now();
  }
  onBus((msg) => {
    if (msg?.type !== "turn") return;
    if (msg.chainId) heardMove(page.chatByChain(String(msg.chainId)), msg.holder || null);
    // A chat whose turn moved to another engine: the turn Filament starts there takes it, and gives it back.
    if (msg.chainId) page.moveHolder(page.chatByChain(String(msg.chainId)), msg.holder || null);
    const shown = chatOf(state.currentId);
    // The chat shown follows its turns as they come once its first read has landed (openSession).
    const chat = shown && !opening.has(shown) ? shown : null;
    if (!chat?.chainId || chat.chainId !== msg.chainId) {
      // A chat the page keeps but does not show: its turn (a wake, a resume, another tab's) is read when it is shown. The
      // chat being opened reads it once its first read has landed, where that read did not hold it — never by a read
      // beside it, which drew the turn twice.
      if (msg.chainId) noteUnseenTurn(page.chatByChain(String(msg.chainId)), chat, Date.now());
      return;
    }
    const was = chat.view?.holder || null;
    applySessionView(chat, { holder: msg.holder || null });
    // The page's own turn compacting before its request (decision 1 of the codebase pass): said on the live fold.
    if (chat.live && (msg.holder?.window === "harness" || !msg.holder)) transcript.phase(chat.live.turn, msg.holder?.phase || null);
    // Another harness tab's turn (the tab that writes the session, decision 22): drawn here as it runs.
    if (msg.holder?.window === "harness" && !chat.live) page.followElsewhere(chat);
    if (!msg.holder) sessionLetGo(chat, was);
    if (!msg.holder) void mcpRecovery.refresh();
    // An outside client's chat, which nothing held: its client's turn ended.
    if (!msg.holder && !was && isClientView(chat.view)) clientTurnEnded(chat);
  });

  // Each running compaction, for every session, rides the events feed with its session's id (HarnessV4_Tasks U3-5):
  // its step, what its calls have written, the last byte — then its end (`progress: null`). The open chat's is the
  // Compacting row after its last turn; another chat's is kept for when it is opened.
  onBus((msg) => {
    if (msg?.type !== "compaction-progress" || !msg.chainId) return;
    state.compactingHeard.set(String(msg.chainId), Date.now());
    page.noteCompacting(String(msg.chainId), msg.progress || null);
  });

  // A change of a chat's model or effort made while its turn runs, for every chat the page keeps (the owner's of 12-05):
  // the change, the answer given in any tab, the turn's end and a move it ends for (`switchHeard`). The open chat's card
  // is drawn from it; another's is kept for when it is shown.
  onBus((msg) => {
    if (msg?.type !== "switch" || !msg.chainId) return;
    const chat = page.chatByChain(String(msg.chainId));
    if (chat) page.switchHeard(chat, msg);
  });

  // A chat's queued move to another project that waits for something beside its turn, or was called off
  // (sessions/project-move.js): said where the person is; the chat's menu says it after.
  onBus((msg) => {
    if (msg?.type !== "project-move" || !msg.chainId || !(msg.waits || msg.off)) return;
    const id = String(msg.chainId);
    const row = (state.sessions || []).find((/** @type {any} */ s) => String(s.id) === id);
    const named = row?.title || page.chatByChain(id)?.title;
    const chat = named ? `“${named}”` : "The chat";
    const to = msg.name ? ` to ${msg.name}` : "";
    if (msg.off) toast(`${chat} stays where it is: its move${to} was called off. ${msg.off}`, "err");
    else toast(`${chat} moves${to} later. For now, ${msg.waits}.`);
  });

  // What a compaction cost reaches its row a beat after the row is drawn (HarnessV4_Tasks U3-11): its calls' records
  // finish after its summary lands, and the server says the sum on the same feed. The row takes it where this page holds
  // the chat; the Compactions list reads it with its rows.
  onBus((msg) => {
    if (msg?.type !== "compaction-cost" || !msg.chainId || !msg.cost) return;
    const chat = page.chatByChain(String(msg.chainId));
    if (!chat) return;
    const open = chatOf(state.currentId) === chat;
    for (const t of afterCompactionCost(chat.turns, Number(msg.id), msg.cost)) if (open) transcript.drawBoundaries(t);
    if (!open) return;
    bustPreview();
    repaintContextHow(true);
  });

  // A compaction undone in another tab (`compaction-undone`): its row leaves this page's transcript too, and the Undo
  // moves to the compaction the server names, as the tab that undid it draws them; that tab hears it too, which changes
  // nothing there (`afterCompactionUndo` holds).
  onBus((msg) => {
    if (msg?.type !== "compaction-undone" || !msg.chainId) return;
    const chat = page.chatByChain(String(msg.chainId));
    if (chat) page.compactionUndone(chat, Number(msg.id), msg.undoable == null ? null : Number(msg.undoable));
  });

  // Each request a session books moves its ledger (`spend`): the Spend and Cache read it from the view, so a running
  // turn's cost follows its model calls rather than waiting for the turn's end. Another chat's view is read when it is
  // opened.
  onBus((msg) => {
    if (msg?.type !== "spend" || !msg.chainId || !msg.usage) return;
    const chat = page.chatByChain(String(msg.chainId));
    if (chat?.view?.settings) applySessionView(chat, { settings: { usage: msg.usage } });
  });

  // A summary Filament wrote for its copy of a coding agent's chat, in the background (HarnessV4_Tasks C29): nobody asked
  // for it, so its row comes on the feed — drawn where this page holds the chat — or the reason it was not written.
  onBus((msg) => {
    if (msg?.type !== "compaction-landed" || !msg.chainId) return;
    const chat = page.chatByChain(String(msg.chainId));
    if (!chat) return;
    const open = chatOf(state.currentId) === chat;
    if (msg.error) return void (open && toast(String(msg.error), "err"));
    if (!msg.boundary || !page.placeCompaction(chat, msg.boundary)) return;
    if (!open) return;
    paintMeter(chat);
    if (msg.boundary.partial && !chat.compactAsked && !chat.live) hydrate(chat).catch(() => {});
    widgets.paint();
    repaintContextHow(true);
  });

  return { refreshMoved, resyncHolder };
}
