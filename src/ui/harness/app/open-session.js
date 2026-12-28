// @ts-check
// A chat opened: the one shown put away, the other drawn from what the page kept or read, marked as read, and let go of
// again once too many are kept.
import { api } from "../lib/api.js";
import { state, chatOf, putChat, newChatId, draftFor, saveDraft, draftFilesFor, startFolder } from "../state.js";
import { GUEST } from "../lib/visit.js";
import { openedIdle } from "../lib/queue-rules.js";
import { chatReleased, chatsToLet, keptOf, readsOnShow } from "../lib/release.js";
import { hostFolder } from "../lib/host-profile.js";
import { heldInRow } from "../conversation/history.js";

/** @param {import("../app.js").Page} page */
export function createOpenSession(page) {
  const { claimWriting, compactingBetween, composer, errText, find, followElsewhere, headerModule, hydrate, landings,
    letGo, liveRun, movedChains, movingBetween, newChat, newChatModel, opening, paintBrowserLine, paintCatchUp,
    paintCompacting, paintCrafterLine, paintDock, paintMeter, paintSpeed, paintStop, paintWatchLine, paintWriting,
    rail, readSwitch, seenLine, showStanding, sidebar, startOnPack, toast, transcript, viewOnlyPage, views, widgets } = page;

  /** The chats past the few shown last that hold nothing of the page's own leave `state.chats` (lib/release.js). */
  function letChatsGo() {
    const known = new Set((state.sessions || []).map((/** @type {any} */ s) => String(s.id)));
    for (const id of chatsToLet(state.chats.values(), { current: state.currentId, known })) {
      const chat = state.chats.get(id);
      if (!chat) continue;
      const chain = String(chat.chainId);
      letGo.delete(chain);
      letGo.set(chain, keptOf(chat));
      if (letGo.size > 200) letGo.delete(/** @type {string} */ (letGo.keys().next().value));
      state.chats.delete(id);
      chatReleased(chain);
    }
  }

  /** The chat the transcript draws now, and the turns it drew: every whole drawing goes through `drawChat`. */
  let drawnChat = { chat: /** @type {any} */ (null), turns: /** @type {any[] | null} */ (null) };
  /** A chat's transcript drawn whole: every turn's row made again, its markdown read again. @param {any} chat */
  function drawChat(chat) {
    drawnChat = { chat, turns: chat.turns };
    transcript.render(chat);
  }

  /**
   * @param {string} id
   * @param {{ view?: string }} [opts]  `view`: the view it opens on, rather than the one it was left on — Chat, from the
   *   left bar
   */
  function selectChat(id, opts = {}) {
    // A chat of this computer's chosen: another machine's shown in place beside the bar goes (lib/desk-guest.js).
    page.deskGuest?.close();
    state.currentId = id;
    const chat = chatOf(id);
    if (!chat) return;
    if (opts.view) chat.viewTab = opts.view;
    chat.shownAt = Date.now();
    letChatsGo();
    page.storesFollow(chat);
    // The chat on screen chosen again (its row in the left bar, its Now row): the person never left it.
    const again = drawnChat.chat === chat;
    // The find bar's matches are marked in the transcript it searched: another chat's opens without it.
    if (!again) find.close();
    // The chat on screen chosen again — its row in the left bar, a Now row — stands as it is drawn: drawn whole again, up
    // to sixty turns were made anew for nothing. Its turns read anew are drawn whole (`hydrate`).
    if (drawnChat.chat !== chat || drawnChat.turns !== chat.turns) drawChat(chat);
    paintCompacting(chat);
    // A turn ran on its session while another chat was shown (lib/release.js `noteUnseenTurn`): read again and drawn
    // whole, and followed where it runs still — a turn of the harness's by its run (hydrate). A chat being opened is
    // being read.
    if (readsOnShow(chat) && !opening.has(chat)) followElsewhere(chat);
    sidebar.drawOpen();
    rail.setChat(chat);
    views.setChat(chat);
    // A message a card stopped keeps its words as the draft for a refresh: while its row stands they are the row's, not
    // the box's too (`heldInRow`, the owner's of 11-09).
    const kept = draftFor(chat);
    const held = heldInRow(chat.turns, kept) === true;
    const back = held ? "" : kept;
    // Its box as it was left, the files attached in it with its words: another chat's never go with its send.
    composer.setDraft(back, draftFilesFor(chat));
    // A new chat's Start says when its box holds words kept from before (the Designer's second walk of 10-29).
    page.keptBack = chat.chainId ? "" : back;
    transcript.refreshSpace();
    composer.meter();
    // …and the held words stay the draft for a refresh, as the card left them: the box saves what it holds as it is
    // drawn, its empty words over them. Words typed since are the draft from then.
    if (held) saveDraft(chat, kept);
    paintCatchUp();
    paintCrafterLine();
    paintBrowserLine();
    paintWatchLine();
    if (!GUEST) seenLine.show(chat.chainId ? String(chat.chainId) : null);
    // The composer is the SELECTED chat's own: switching chats resets its live face to this chat's state — a run in
    // another chat must not leave its Stop button stuck here. Events since the switch (this chat's own send, a turn of
    // the harness's taking its session) set it again as they happen. Its queue is the chat's own too (HarnessV3-Views
    // V3): what waited for a turn that went on while another chat was shown waits on, paused, for Continue — a switch
    // never sends. The chat on screen chosen again was never left: its queue stands as it was, even where no turn shows
    // as running for a moment (a message waiting on its row, a turn's end before the composer hears it). What waits for a
    // compaction, or for the turn of a move to another engine, goes as that ends.
    if (!again && !chat.live && !(chat.roomWait && compactingBetween(chat)) && !(chat.moveWait && movingBetween(chat))) openedIdle(page.queueOf(chat));
    composer.setQueue(page.queueOf(chat));
    composer.setLive(!!chat.live, liveRun(chat.live));
    paintStop(chat);
    // The meter and the speed gauge are the shown chat's: a turn running here shows its own figures as they stand now,
    // never the chat shown before (AC3-5).
    paintMeter(chat);
    paintSpeed(chat);
    startOnPack(chat);
    if (chat.model) composer.setModel(chat.model);
    // The composer's faces follow the selected chat (D6/D9): a session shows its view; a New task hides the
    // pills and the caret until its own session exists (FC 15).
    composer.setSessionView(chat.view || null, !!chat.chainId);
    // An unborn chat's mode is its own (HS-D48), never the one the switch showed for the chat before.
    showStanding(chat);
    widgets.paint();
    paintDock();
    headerModule.setChat(chat);
    page.setTitle(chat);
    page.refreshStatus(chat);
    // This tab now shows this chat's session (or none): it asks to write it, and lets go of the one it wrote — a chat
    // being opened, once its transcript has landed (openSession).
    if (!opening.has(chat)) claimWriting();
    paintWriting();
    // A narrow page's ← goes by the chat shown now: its view, its panes (lib/narrow-nav.js).
    page.narrowNav?.paint();
    // The address follows, where no screen lies over the chat (`syncAddress`).
    page.syncAddress(chat);
  }

  /**
   * A task is being read: its unread mark, local and persisted, goes — in one write. The sessions list's row says whether
   * it is unread; a chat the list holds no row for says so on the row it was opened from.
   * @param {{ id: string, unread?: boolean }} s  the row opened
   */
  function markRead(s) {
    const chainId = s?.id;
    if (!chainId) return;
    const row = (state.sessions || []).find((/** @type {any} */ x) => x.id === chainId);
    // It moved while nobody looked: the line that offers to catch you up.
    if (row?.unread || state.unreadChains.has(chainId)) movedChains.add(chainId);
    // A view-only device's page keeps its own: the chat's mark is written from a page that may.
    // Opening a chat is no act of writing it: its mark takes nothing over (lib/api.js `taking`).
    if (!viewOnlyPage() && ((row ? row.unread : s.unread) || state.unreadChains.has(chainId))) api(`/sessions/${encodeURIComponent(chainId)}/settings`, { method: "PATCH", body: { patch: { display: { unread: false } } }, take: false }).catch(() => {});
    state.unreadChains.delete(chainId);
    if (row) row.unread = false;
  }

  /**
   * Open a session: the chat IS the chain — its earlier turns come from the server's transcript, read-only, and the
   * next message is the session's next turn. No copy, no second row. A chat already open on that chain is selected.
   * `view` is the view its address named (`#/task/<id>/plan`).
   * @param {{ id: string, title?: string, project?: string, cwd?: string, model?: string }} s @param {{ push?: boolean, view?: string }} [opts]
   */
  async function openSession(s, opts = {}) {
    const open = page.chatByChain(s.id);
    if (open) {
      page.pushNextAddress = !!opts.push;
      selectChat(open.id, { view: opts.view });
      markRead(s);
      return open;
    }
    page.pushNextAddress = !!opts.push;
    markRead(s);
    // A chat the page let go of opens as it was left: its view, where no address names one, and its cards opened.
    const was = letGo.get(String(s.id));
    letGo.delete(String(s.id));
    const chat = putChat({
      id: newChatId(),
      kind: "open",
      chainId: s.id,
      projectId: s.project || null,
      cwd: s.cwd || "",
      model: s.model || "",
      title: s.title || "",
      viewTab: opts.view || was?.viewTab || "chat",
      ...(was?.cardsOpen.length ? { cardsOpen: new Set(was.cardsOpen) } : {}),
      ...(was?.sideQuestions ? { sideQuestions: was.sideQuestions } : {}),
      ...(was?.workflowChoice ? { workflowChoice: was.workflowChoice } : {}),
    });
    opening.add(chat);
    selectChat(chat.id);
    const read = hydrate(chat);
    landings.set(chat, read.then(() => true, () => false));
    try {
      await read;
    } catch (e) {
      // A session that does not exist is said, not swallowed. Its chat goes; an empty one takes its place only while it is
      // the chat on screen — a person who went on to another while it was read stays where they went.
      if (String(/** @type {any} */ (e)?.status) === "404" || /404|no such session/i.test(errText(e))) {
        const shown = chatOf(state.currentId) === chat;
        toast(shown ? `No chat “${s.id}” in the archive: starting an empty one` : `No chat “${s.id}” in the archive`, "err");
        state.chats.delete(chat.id);
        if (shown) newChat();
      } else toast(`The chat's transcript could not be loaded (${errText(e)}): use Reload session before sending`, "err");
    }
    landings.delete(chat);
    opening.delete(chat);
    // What waited for the transcript goes now, for the chat still shown; one switched away from reads it when shown again.
    if (chatOf(state.currentId) === chat) {
      page.refreshStatus(chat);
      claimWriting();
      // A change of its model or effort a running turn may follow, made before the page heard the chat.
      void readSwitch(chat);
      // A turn heard while the read was on its way, which the read may not hold (`noteUnseenTurn`): read now, and
      // followed where it runs still — unless the read follows it already.
      if (readsOnShow(chat)) followElsewhere(chat);
    }
    return chat;
  }

  /**
   * "Load into a new task": a fresh task that receives the session as memory material on its first turn
   * (`x-filament-memory-load`, D11). The chat has no session until its first send, so the source's row and address stay
   * the source's.
   * @param {{ id: string, title?: string, cwd?: string }} s
   */
  function loadIntoNewTask(s) {
    page.pushNextAddress = true;
    const chat = putChat({
      id: newChatId(),
      kind: "new",
      cwd: startFolder(s.cwd || hostFolder() || ""),
      model: newChatModel(),
      load: `${s.id}:chat`,
      title: "",
    });
    chat.loadTitle = s.title || "";
    selectChat(chat.id);
    toast(`“${s.title || s.id}” will be loaded as material into this chat's first turn`);
    return chat;
  }

  return { markRead, drawChat, openSession, selectChat, loadIntoNewTask };
}
