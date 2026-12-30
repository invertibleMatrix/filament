// @ts-check
// The page's addresses: which chat, view, settings page or library page a hash names, the address kept as the person goes,
// and the way back from a screen.
import { state, chatOf, saveDraftFiles } from "../state.js";
import { GUEST } from "../lib/visit.js";
import { topOf, viewOf } from "../views/host.js";
import { chatReleased } from "../lib/release.js";
import { hostFolder } from "../lib/host-profile.js";
import { renderArtifactView } from "../artifact-view.js";
import { renderArtifactsPage } from "../artifacts-page.js";
import { copyText } from "../lib/clipboard.js";
import { isScreen, libraryOf, newChatFolder, onScreen, onShare, parseRoute, routeFor } from "../lib/router.js";
import { leaving } from "../lib/leave-guard.js";
import { renderSettings } from "../settings/page.js";
import { renderLibrary } from "../library/page.js";
import { leaveSpace, renderSpace } from "../space/space.js";
import { renderYourSpace } from "../space/your-space.js";

/** @param {import("../app.js").Page} page */
export function createRouter(page) {
  const { ALONE, POPPED, VIEW_CHAT_ONLY_WORDS, accountKeeper, accountWord, actOn, agentsKeeper, alertKeeper,
    askInChat, composer, continueChat, fullPage, goToCrafter, handFromSpace, installAgent, kept, modelNameOf, newChat,
    openAgentOf, openOverviewAt, openSession, openTour, outOfSight, projectOfChat, refreshSessionDoc, reproduceIn, sayChat, selectChat, shell,
    sidebar, signInTo, spaceCallbacks, spaceModels, startWithWords, toast, transcript, useResetCredit, viewOnlyPage,
    views, wstore } = page;

  function syncAddress(chat) {
    // A full-frame screen (Settings, a control room) is an overlay over the conversation, and owns the address while it
    // is on: the chat's is written as the screen goes (`backTo`). Rewritten under it, a direct link to the screen is lost
    // on load, and its Back to chat finds no new address to go to (the review of 12-11: a view's shortcut on Settings).
    if (onScreen(location.hash)) {
      page.pushNextAddress = false;
      return;
    }
    const hash = chat?.chainId ? routeFor("task", { id: chat.chainId, view: chat.viewTab }) : routeFor("home");
    // A popped pane that follows the main window goes with it (BS4).
    sayChat(false, chat);
    if (page.pushNextAddress && location.hash !== hash) {
      history.pushState(null, "", hash);
      page.pushNextAddress = false;
      return;
    }
    page.pushNextAddress = false;
    if (location.hash !== hash) history.replaceState(null, "", hash);
  }

  /** The chat already open on a chain, if any. @param {string} chainId */
  function chatByChain(chainId) {
    return [...state.chats.values()].find((c) => c.chainId === chainId) || null;
  }

  /**
   * A chat deleted here: the page's chat on its session goes with it — the one on screen makes way for a new chat, as one
   * the archive has no session for does — so nothing more is sent into a session that is gone, and the left bar draws no
   * row for it from the page's copy. What waited to be sent into it goes too: its waiting send and the tab's copy of it,
   * and the files its box kept.
   * @param {string} chainId
   */
  function leaveDeleted(chainId) {
    // What the page's parts keep by its session goes, whether or not the page still held the chat.
    chatReleased(String(chainId));
    const chat = chatByChain(chainId);
    if (!chat) return;
    chat.waiting?.cancel();
    chat.waiting = null;
    wstore.clear(String(chainId));
    kept.keep(String(chainId), []);
    saveDraftFiles(chat, []);
    state.chats.delete(chat.id);
    if (state.currentId === chat.id) newChat();
  }

  /** Where an overlay returns to: the task underneath it, or home when that chat has no chain yet. */
  function backTo() {
    const chat = chatOf(state.currentId);
    return chat?.chainId ? routeFor("task", { id: chat.chainId, view: chat.viewTab }) : routeFor("home");
  }

  /** A task the person opened — from the sidebar, Ctrl+K, a page's link — while a full-frame screen is on: the screen
   *  lies over the conversation, so the task would open unseen. The address goes to the task, and the screen with it;
   *  compact, the chat is the page shown, not the chats (lib/narrow-nav.js `toChat`). What opens it is done inside
   *  `leaving`, which asks a page that holds unsaved work first: here it is too late to keep the chat underneath. */
  function leaveScreen() {
    if (onScreen(location.hash)) location.hash = backTo();
    page.narrowNav?.toChat();
  }

  /** Whether the open artifact's full view was opened from the Artifacts page, which its Back goes to. */
  let artifactFromList = false;

  /**
   * A chat named somewhere on the page — a link to it, Ctrl+K's row, the Artifacts page's — opened over the screen, which
   * leaves for it once the page lets go (`leaving`): where it runs, as its row in the left bar opens it.
   * @param {string} chain @returns {Promise<boolean>} whether it opened here, with its box
   */
  function openChain(chain) {
    if (sidebar.openLive(chain)) return Promise.resolve(false);
    const row = (state.sessions || []).find((/** @type {any} */ s) => s.id === chain) || { id: chain, title: "", cwd: "" };
    return leaving(() => {
      openSession(row, { push: true });
      leaveScreen();
    });
  }
  /**
   * Words meant for the box of a chat that runs on another machine: the chat opened there, or its copy here while that
   * machine does not answer, and the words copied, as this page writes in no box of that machine's. False for a chat whose
   * box is here. @param {string} chain @param {string} words @param {boolean} [files]  a task's files were to go with them
   */
  function wordsThere(chain, words, files = false) {
    const on = sidebar.machineOf(chain);
    if (!on) return false;
    // Copied first: that machine's page takes the keys as it opens, and a page without them may not copy.
    void copyText(words, { what: "your words", next: `this chat runs on ${on}, so paste them into its message box there${files ? ". The task's files stay on its card" : ""}` })
      .finally(() => openChain(chain));
    return true;
  }
  /**
   * Words of the page's — a quote, an artifact's or a visual's — into the open chat's message box, below what it holds;
   * one that runs on another machine takes them there (`wordsThere`). → whether they are in the box here.
   * @param {string} words @param {{ select?: boolean }} [how]
   */
  function intoBox(words, how) {
    const chain = chatOf(state.currentId)?.chainId;
    if (chain && wordsThere(String(chain), words)) return false;
    composer.add(words, how);
    return true;
  }
  /** What Library › Agents opens on, once: a Settings page the Library took over names its start (`libraryOf`). */
  let agentsStart = /** @type {string | null} */ (null);
  /** The Agents page's start, taken: the next visit opens on the list. */
  const takeAgentsStart = () => {
    const s = agentsStart;
    agentsStart = null;
    return s;
  };

  /** @param {ReturnType<typeof parseRoute>} route */
  function applyRoute(route) {
    // A popped pane's window shows its pane for a chat, never a full-frame screen (a shortcut to Settings there).
    if (POPPED && (isScreen(route.kind) || route.kind === "context")) {
      location.replace(backTo());
      return;
    }
    // The chat alone shows no screen either: this machine's whole page opens at it where the desk can open one, else it
    // says where one is, and the chat stays as it was. The Context page is the chat's own Overview there, as ever.
    if (ALONE && isScreen(route.kind)) {
      if (fullPage) fullPage(routeFor(route));
      else if (!GUEST) toast(VIEW_CHAT_ONLY_WORDS);
      location.replace(backTo());
      return;
    }
    // The room tears itself down when its element goes, but only if it was removed from the parent it was mounted in.
    // Settings renders into the same frame, so the room must go first or it stays mounted over the settings page.
    const frame = shell.mainFrame;
    if (route.kind !== "settings") frame.querySelector(":scope > .settings")?.remove();
    if (route.kind !== "library") frame.querySelector(":scope > .library")?.remove();
    // A Space left keeps your look now, not at its next tick: one opened again at once reads it (the Hunter on S1).
    if (route.kind !== "space") {
      leaveSpace();
      frame.querySelector(":scope > .space:not(.your-space)")?.remove();
    }
    if (route.kind !== "your-space") frame.querySelector(":scope > .your-space")?.remove();
    if (route.kind !== "artifact") frame.querySelector(":scope > .artifact-view")?.remove();
    if (route.kind !== "artifacts") frame.querySelector(":scope > .artifacts-page")?.remove();
    // Only an open made from the Artifacts page's own list goes back to it; any other route ends that.
    if (route.kind !== "artifact") artifactFromList = false;
    // A full-frame screen owns the frame, the header and the panes with it: they wait under it as they are — a pane's
    // page keeps what it holds, and the window's room fits them meanwhile — until the chat returns.
    shell.setScreen(isScreen(route.kind));
    outOfSight(isScreen(route.kind), "screen");
    sidebar.atLibrary(route.kind === "library" ? route.page : route.kind === "artifacts" || route.kind === "artifact" ? "artifacts" : null);
    sidebar.atSpace(route.kind === "space" ? route.id : null, route.kind === "space" ? route.tab : null);
    sidebar.atYourSpace(route.kind === "your-space");
    // A Settings page the Library took over keeps its address: it opens there, as the page it became.
    const moved = route.kind === "settings" ? libraryOf(route.section) : null;
    if (moved) {
      if (moved.start && !agentsStart) agentsStart = moved.start;
      location.replace(routeFor("library", { page: moved.page }));
      return;
    }
    if (route.kind === "library") {
      renderLibrary(frame, route, {
        onClose: () => { location.hash = backTo(); },
        onToast: toast,
        getChain: () => chatOf(state.currentId)?.chainId || "",
        // An agent or an orchestrator changed: the open session's Agents tab and widgets show it now.
        onChanged: () => { const c = chatOf(state.currentId); if (c) refreshSessionDoc(c); },
        start: route.page === "agents" ? takeAgentsStart() : null,
        // A made skill's Craft in a chat… (the owner's word of 10-27): the crafter chat its page made or found, gone to.
        onCrafter: (r, cwd) => void goToCrafter(r, cwd),
        // Accounts & limits (ui-limits): the accounts and agents as Settings › Coding agents reads them, what spends
        // each (Now's rows), and its Check all, which says only a check that came to nothing, by its account's name.
        accounts: {
          accounts: accountKeeper,
          agents: agentsKeeper,
          signIn: (upstream) => signInTo(upstream),
          install: installAgent,
          useResetCredit: (upstream) => useResetCredit(upstream),
          check: (r, many) => (many ? accountWord(r.upstream, "check", r) : accountKeeper.check(r.upstream)),
          now: () => sidebar.nowGroups(),
          openNow: (r) => sidebar.openNow(r),
          viewOnly: () => viewOnlyPage(),
        },
      });
      return;
    }
    if (route.kind === "space") {
      renderSpace(frame, route, spaceCallbacks());
      return;
    }
    if (route.kind === "your-space") {
      renderYourSpace(frame, {
        now: () => sidebar.nowGroups(),
        openRow: (r) => sidebar.openNow(r),
        openSpace: (id, tab) => { location.hash = routeFor("space", { id, tab }); },
        // A routine's run (S6): its chat.
        openChat: (id) => openChain(id),
        startWith: (cwd, words) => startWithWords(cwd, words),
        handOff: (from, cwd, words) => void handFromSpace(from, cwd, words),
        // Reproduce… on a row of every project's Needs you (S7-D1).
        reproduce: (cwd, report) => reproduceIn(cwd, report),
        askChat: (chain, words) => askInChat(chain, words),
        catalogue: spaceModels,
        modelName: modelNameOf,
        onClose: () => { location.hash = backTo(); },
      });
      return;
    }
    if (route.kind === "settings") {
      renderSettings(frame, route.section, {
        onClose: () => { location.hash = backTo(); },
        onToast: toast,
        getChain: () => chatOf(state.currentId)?.chainId || "",
        getProject: () => {
          const chat = chatOf(state.currentId);
          const cwd = String(chat?.cwd || "");
          const id = projectOfChat(chat);
          return cwd ? { cwd, name: (state.projects || []).find((/** @type {any} */ x) => x.id === id)?.name || cwd.split(/[\\/]+/).filter(Boolean).at(-1) || cwd } : null;
        },
        chatTitle: (chain) => sidebar.chatNow(chain).title,
        alerts: alertKeeper,
        // An agent or an orchestrator changed: the open session's Agents tab and widgets show it now.
        onChanged: () => { const c = chatOf(state.currentId); if (c) refreshSessionDoc(c); },
        // An import brought chats in: they are sessions now, and the sidebar lists them.
        onSessions: () => { sidebar.load(); },
        // General's Welcome tour: the tour over the page.
        onWelcome: () => openTour(),
        accounts: accountKeeper,
        agents: agentsKeeper,
        signIn: (upstream) => signInTo(upstream),
        install: installAgent,
        useResetCredit: (upstream) => useResetCredit(upstream),
      });
      return;
    }
    if (route.kind === "context") {
      // The Session inspector's old address (R1): the open chat's Overview, at the sheet that holds what the tab held.
      const c = chatOf(state.currentId);
      location.replace(c?.chainId ? routeFor("task", { id: c.chainId, view: "overview" }) : backTo());
      if (c?.chainId) openOverviewAt(route.tab);
      return;
    }
    if (route.kind === "artifacts") {
      renderArtifactsPage(frame, {
        onClose: () => { location.hash = backTo(); },
        onOpen: (name) => { artifactFromList = true; location.hash = routeFor("artifact", { id: name }); },
        // A tile's words in a new task's message box (AFC-45): the person finishes the sentence and sends.
        onNew: (words) => void leaving(() => { page.pushNextAddress = true; newChat(); leaveScreen(); composer.fill(words); }),
        onSession: openChain,
      });
      return;
    }
    if (route.kind === "artifact") {
      renderArtifactView(frame, route.id, {
        fromList: artifactFromList,
        onClose: () => { location.hash = artifactFromList ? routeFor("artifacts") : backTo(); },
        // Its failure's words go into the open chat's message box (AFC-25); only the person sends.
        onTell: (text) => { location.hash = backTo(); void intoBox(text); },
        // A change asked for goes into the message box of the chat that made it, or a new task's (AF-D16, AFC-84).
        onAsk: (chain, words) => {
          if (chain && wordsThere(chain, words)) return;
          void (chain ? openChain(chain) : leaving(() => { page.pushNextAddress = true; newChat(); leaveScreen(); })).then((went) => { if (went) composer.add(words); });
        },
        onSession: openChain,
      });
      return;
    }
    if (route.kind === "task") {
      // An item of its menu, pressed once: the address then is the chat's own.
      if (route.act) {
        history.replaceState(null, "", routeFor("task", { id: route.id }));
        void (route.act === "move" ? continueChat(`${route.id}/on-`) : actOn(route.id, route.act));
      }
      const row = (state.sessions || []).find((s) => s.id === route.id) || { id: route.id, title: "", cwd: "" };
      // A sub-agent of it, as a row of another machine's list, a notification or the tray's card names it: opened as the
      // bar's own row opens one. The address is the chat's own after, so the same row pressed again opens it again.
      if (route.agent) {
        history.replaceState(null, "", routeFor("task", { id: route.id }));
        page.narrowNav?.toChat();
        openAgentOf(row, route.agent);
        return;
      }
      const open = chatByChain(route.id);
      if (open && open.id === state.currentId) {
        // A pane on top has the chat's address (UX10): coming back to it — from Settings, say — keeps the pane.
        if (!(route.view === "chat" && topOf(viewOf(open)))) views.show(route.view);
        return;
      }
      // Another chat than the one shown — a link to it, Back to it —: compact shows it, not the chats.
      page.narrowNav?.toChat();
      if (open) {
        open.viewTab = route.view;
        selectChat(open.id);
        return;
      }
      openSession(row, { view: route.view });
      return;
    }
    // A new chat in a folder named by its address — this page opened from another machine's new-chat menu (pk-list) —:
    // its Start in that folder, the address taken over by home's, so Back does not open it again. Only a project this
    // Filament knows, never a share: a link in a chat's words can name any folder, and the page asks none unbidden (the
    // review of pk-list). The folder an IDE's window holds too, which its plugin made a project, once the server confirmed
    // it (lib/host-profile.js `hostFolder`, read with the bar's first load, before any route runs). Any other folder opens
    // a plain new chat, and says why.
    if (route.kind === "home" && route.folder) {
      const known = newChatFolder(route.folder, state.projects, hostFolder());
      if (known) newChat({ cwd: known });
      else {
        newChat();
        toast(
          onShare(route.folder)
            ? `${route.folder} is on another computer's share or in WSL, where Filament starts no chat yet: open the project from a folder on this computer`
            : `No project at ${route.folder} on this machine: a new chat opens at an address only in one of its projects`,
          "err",
        );
      }
      // The new chat is the page shown next (`leaveScreen`), save as the page starts: the panel an IDE opens at its
      // folder's address starts on its chats (lib/narrow-nav.js).
      if (page.booted) leaveScreen();
      return;
    }
    // A new chat whose folder is picked here (`#/new-folder`) — another machine's Start menu shows this page so, for a new
    // project on this machine (the owner's of 12-02) —: its Start, with Open folder over it, as the chooser's row opens it;
    // nothing is asked of the disk until a folder is browsed or opened. The address is taken over by home's.
    if (route.kind === "home" && route.openFolder) {
      newChat();
      if (page.booted) leaveScreen();
      transcript.openFolder();
      return;
    }
    // home, settings: the conversation view (the settings screen arrives later).
    const current = chatOf(state.currentId);
    if (!current || current.turns.some((t) => !t.past) || current.live) {
      if (!current) newChat();
      return;
    }
    if (current.chainId) newChat(); // a finished task's chat does not squat the home route
  }

  return { leaveScreen, backTo, intoBox, openChain, chatByChain, syncAddress, wordsThere, leaveDeleted, applyRoute };
}
