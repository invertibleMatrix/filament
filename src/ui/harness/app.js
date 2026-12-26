// @ts-check
// The harness application: the shell's frames filled with the three regions, the hash router (`#/` a new task,
// `#/task/<chainId>` a session — `/plan` or `/side` after it, its view; settings and the control room
// arrive with their screens and render the conversation meanwhile), and the turn's conductor — send (a plain message, a
// resume, or a steer into a live run's mailbox), the stream into the transcript, the run's events onto the
// same turn, the footer from the record, stop, fork, open. A task is a native session (HarnessV2 §3): the
// server holds the transcript and composes every request from it; the chat here is a view — created at the
// first send, hydrated from `/transcript` on open and on reload. The conductor owns every async edge; the
// regions own only their DOM; the shell owns the window.
import { h } from "../lib/dom.js";
import { switchWay } from "../lib/card-picks.js";
import { api, newSendId, setRemotePage, setViewOnlyApi, VIEW_ONLY_REFUSED } from "./lib/api.js";
import { sourceNames } from "../lib/providers.js";
import { browseFolder, pathExample } from "./lib/folder-browse.js";
import { state, chatOf, recentFolders, rememberFolder, forgetFolder, lastModel, letGoOwnNewChatModel, startModel, applySessionView, saveDraft, startFolder, startKept, configMoved } from "./state.js";
import { settingsRead, viewSettingsOf } from "./view-settings.js";
import { watchTheme, hintTheme } from "./theme.js";
import { DESK_KEYS, chatOnlyOf, comeHereOf, deskKeyOf, fullPageOf, themeHintOf } from "./lib/chat-only.js";
import { chooseView, openingView, settledView } from "./lib/page-view.js";
import { createSiteTalk } from "./lib/site-talk.js";
import { GUEST, NOT_A_VISITORS, SITE_TAB, VISIT } from "./lib/visit.js";
import { createDeskGuest } from "./lib/desk-guest.js";
import { createShell } from "./shell.js";
import { createTimeline } from "./conversation/timeline.js";
import { carryChoices, switchChoices, withoutAsked } from "./conversation/interaction.js";
import { createStatusCapsule, createStatusPanel } from "./conversation/status-panel.js";
import { setTitleLead } from "./notify.js";
import { createPopped, followSwitch, followable, mainLine, popBridgeOf, popTabOf } from "./panes/pop-out.js";
import { createComposer, VIEW_ONLY_WORDS } from "./composer/composer.js";
import { awayBack } from "./composer/queue.js";
import { switchAnswer } from "./composer/mode.js";
import { mountWidgets } from "./widgets/host.js";
import { askChoices, choiceCompaction, sessionKind } from "./widgets/compaction.js";
import { createModelSelect, machinesOf } from "./composer/model.js";
import { group, row, tok, usd } from "./widgets/kit.js";
import { createSidebar } from "./sidebar.js";
import { createAlerts } from "./alerts.js";
import { clockOf } from "./panes/changes-data.js";
import { createPaneHost } from "./panes/pane-host.js";
import { ARRANGE_WORDS, PANE_KEYS, PLACE_WORDS, createPaneButtons } from "./panes/pane-buttons.js";
import { ARRANGES, PLACES } from "./panes/tiles.js";
import { createViews, topOf, viewOf } from "./views/host.js";
import { createPlanWatch } from "./lib/plan-watch.js";
import { askOpenAgain, chooseTask, planOf } from "./views/plan.js";
import { asksYou, ownLast } from "./lib/agent-words.js";
import { familyName, locate, prettyModel, priceLine } from "./lib/families.js";
import { BTW_STOPPED, isGuest, ownGearPaths, rowIcon, taskOf } from "./lib/side.js";
import { keptOf } from "./lib/release.js";
import { pageShown, whenPageShown, stillWhileHidden } from "./lib/page-shown.js";
import { startMarkClock } from "./lib/mark-clock.js";
import { repaintContextHow } from "./how-sheet.js";
import { chatDeleted, paintBand, renderChanges, refreshChanges, showChanges } from "./panes/changes.js";
import { renderOutputs, refreshOutputs } from "./panes/outputs.js";
import { renderThreadsPane, refreshThreadsPane } from "./panes/threads-pane.js";
import { refreshTerminal, renderTerminal, setTerminalsViewOnly } from "./panes/terminal.js";
import { refreshBrowser, renderBrowser, setBrowserViewOnly } from "./panes/browser.js";
import { SITE_PANE, createSitePane } from "./panes/host-pane.js";
import { renderRun, refreshRun, showRunPart } from "./panes/run-pane.js";
import { draftMoved } from "./panes/next-request.js";
import { showWindowView } from "./panes/agent-window.js";
import { agentWindowOf } from "./lib/agent-window.js";
import { refreshFiles, renderFiles } from "./panes/files.js";
import { fileTabId, fileWhere, parseThreadTabId, threadTabId, wholePathOf } from "./panes/pane-data.js";
import { HOST, attentionInHost, composedIn, hostCall, hostFolder, openInHost } from "./lib/host-profile.js";
import { touchPage } from "./lib/layout.js";
import { watchHostLook } from "./lib/host-look.js";
import { createHostSync } from "./lib/host-sync.js";
import { showLines } from "./panes/code-viewer.js";
import { renderThreadPane, threadOnceListed } from "./panes/thread.js";
import { artifactFrame, artifactsPlaced, artifactsPlacedAgain, passArtifactLinks } from "./artifact-frame.js";
import { artifactsAgain } from "./artifacts-live.js";
import { sessionStartBody } from "./session-start.js";
import { dialog, closeOverlays, confirmDialog, toast as noticeToast } from "./lib/ui.js";
import { createNarrowNav } from "./lib/narrow-nav.js";
import { copyText } from "./lib/clipboard.js";
import { crashNoticeOf, addressWithoutCrash, CRASH_NOTICE_MS } from "./lib/crash-notice.js";
import { againOf, canResumeLimit, rowMoment } from "./lib/labels.js";
import { moveLook } from "./lib/move-look.js";
import { comingOf, comingWords, moveCardOf } from "./lib/move-on.js";
import { keepPageSaid, toastSaid } from "./lib/page-said.js";
import { parseRoute, placeOfOld, routeFor } from "./lib/router.js";
import { docNamed, openDocs } from "./views/docs-reader.js";
import { leaveHeld, leaving, routeMayApply } from "./lib/leave-guard.js";
import { chatLinks } from "./lib/chat-open.js";
import { createCatalogueKeeper } from "./lib/catalogue.js";
import { placesFirst, spaceForAsk } from "./space/space.js";
import { WATCH_CHAT_WORDS } from "./lib/space-view.js";
import { holdJump } from "./settings/search.js";
import { startHourlySweep } from "./settings/general.js";
import { openModelPricing } from "./lib/model-rows.js";
import { createOverview } from "./views/overview.js";
import { chatState } from "./lib/chat-reads.js";
import { prefs } from "./prefs.js";
import { createInspectorCallbacks } from "./context-callbacks.js";
import { openDryRun } from "./panes/inspector/inspector.js";
import { lastReplySpeed, carryMarks, nextNumber, newestOnRecord } from "./conversation/history.js";
import { createFind } from "./find.js";
import { chipActions } from "./conversation/tools/layout.js";
import { createSubagentStore, subagentRoutes } from "./lib/subagents.js";
import { FLOW_WORD } from "./lib/flow.js";
import { sideQuestionCard } from "./views/side-question.js";
import { createFlowStatus } from "./views/flow.js";
import { routineActions } from "./conversation/routine-card.js";
import { JUST_DO_TEXT, PLAN_GO_TEXT, planSendText } from "./lib/plan-ask.js";
import { poolRows } from "./lib/pool.js";
import { onBus } from "./lib/bus.js";
import { followEngine } from "../lib/engine.js";
import { resetOutcomeWords } from "../lib/accounts.js";
import { openSshSetup } from "./ssh-setup.js";
import { tourOpensItself } from "./views/welcome.js";
import { tourCardShows } from "./lib/tour-notice.js";
import { MOVED_NOTICES, movedLines } from "./lib/moved-notice.js";
import { createAgentCardList } from "./lib/agent-cards.js";
import { createHeldAsks } from "./lib/held-asks.js";
import { store } from "../lib/store.js";
import { createClosedCards } from "./lib/closed-cards.js";
import { MAY_ASK_SUB, mayAskOff } from "./widgets/may-ask.js";
import { createBrowserLine } from "./conversation/browser-line.js";
import { renderExplain } from "./conversation/explain.js";
import { createSiteVisit } from "./app/site-visit.js";
import { createPaneData } from "./app/pane-data.js";
import { createAgentActs } from "./app/agent-acts.js";
import { createCardActs } from "./app/card-acts.js";
import { createFlows } from "./app/flows.js";
import { createAccounts } from "./app/accounts.js";
import { createGoOn } from "./app/go-on.js";
import { createTours } from "./app/tours.js";
import { createRunOn } from "./app/run-on.js";
import { createOrchestrators } from "./app/orchestrators.js";
import { createAskAgents } from "./app/ask-agents.js";
import { createBoxLines } from "./app/box-lines.js";
import { createAnswers } from "./app/answers.js";
import { createNextRequest } from "./app/next-request.js";
import { createCommands } from "./app/commands.js";
import { createNewTask } from "./app/new-task.js";
import { createHydrate } from "./app/hydrate.js";
import { createMeter } from "./app/meter.js";
import { createHeard } from "./app/heard.js";
import { createSwitches } from "./app/switches.js";
import { createFollow } from "./app/follow.js";
import { createSessionSettings } from "./app/session-settings.js";
import { createCompact } from "./app/compact.js";
import { createMoves } from "./app/moves.js";
import { createNewChat } from "./app/new-chat.js";
import { createStandIns } from "./app/stand-ins.js";
import { createOpenSession } from "./app/open-session.js";
import { createWaiting } from "./app/waiting.js";
import { createSend } from "./app/send.js";
import { createStop } from "./app/stop.js";
import { createRewind } from "./app/rewind.js";
import { createStatus } from "./app/status.js";
import { createRouter } from "./app/router.js";

/**
 * What the chats the page let go of take back when they open again, by their session (lib/release.js): the view each
 * showed and the cards opened on it. @type {Map<string, ReturnType<typeof keptOf>>}
 */
const letGo = new Map();

/**
 * The chats opened whose transcript is on its way (openSession). Its transcript is the first request out: the page has
 * six connections to Filament, and the status's looks, the agents' lists and the writing claim went out first and held
 * it behind them. Until it lands they wait, and nothing weighs a next request for turns not read yet.
 * @type {WeakSet<any>}
 */
const opening = new WeakSet();
/** A chat being opened → its transcript's read: true once it landed, false where it did not. @type {WeakMap<any, Promise<boolean>>} */
const landings = new WeakMap();

/**
 * The moves to another folder this page asked for (the sheet's Move, a row's Move back), by their chat: each its own mark
 * (`movingMark`), from the press until the move's own end has read the chat (`movedTo`) or the server refused it. While
 * one stands, the feed's release of the chat's move reads nothing beside that end; a move another page asked for is read
 * at its release (`sessionLetGo`).
 * @type {WeakMap<any, Set<object>>}
 */
const movingHere = new WeakMap();
/** A move this page asks for, marked on its chat until it is `done`. @param {any} chat */
function movingMark(chat) {
  const mark = {};
  movingHere.set(chat, (movingHere.get(chat) || new Set()).add(mark));
  return { done: () => void movingHere.get(chat)?.delete(mark) };
}
/** Whether a move this page asked for is on its way for the chat. @param {any} chat */
const movesHere = (chat) => !!movingHere.get(chat)?.size;
/**
 * The chats whose move to another folder the events feed told of, until its release: shown or not, the release has the
 * chat's next read in the folder it moved to (`movedAt`, `heardMove`). A move this page asked for is read at its own end.
 * @type {WeakSet<any>}
 */
const movingHeard = new WeakSet();

/** The page's elements, or a boot-time failure that says which one is missing. @param {string} id */
function must(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`harness: #${id} is missing from harness.html`);
  return /** @type {any} */ (el);
}

const toastEl = /** @type {HTMLElement} */ (must("toast"));
let toastTimer = null;
/** @param {string} msg @param {string} [kind] */
function toast(msg, kind = "") {
  // What a visitor's page has no way to ask was never offered them: nothing is said of it.
  if (GUEST && String(msg).includes(NOT_A_VISITORS)) return;
  toastEl.textContent = msg;
  toastEl.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.className = "toast"), kind === "err" ? 6000 : 3200);
  toastSaid(msg, kind);
}
// What the page tells the person in words is kept with the chat it concerns (the filament-agent plan's Phase 4b).
if (!GUEST) keepPageSaid({
  chainNow: () => {
    const id = chatOf(state.currentId)?.chainId;
    return id ? String(id) : null;
  },
  post: (chainId, lines) => api(`/sessions/${encodeURIComponent(chainId)}/page`, { method: "POST", body: { lines } }),
  store: sessionStorage,
});

// ---------------------------------------------------------------------------------------------------
// Pop out (HarnessV4_BrowserSize_Plan BS4): this page in a window of its own shows one pane alone (`?pane=`) — the
// whole window, no sidebar, header or chat — for the chat it opened at, or the main window's while it follows it. It
// names no tab (lib/tab.js): the main window's hold on its chat stays. The main window says its chat on the line
// between them, and opens what a popped pane hands it (a file from Files).
// ---------------------------------------------------------------------------------------------------
/** The tab this window shows alone, popped out of the main window, or "" in the main window. */
const POPPED = popTabOf();
const popBridge = popBridgeOf();
const windowsLine = mainLine();
const follows = POPPED ? followSwitch() : null;
/**
 * The chat alone (`?only=chat`, lib/chat-only.js): another machine's desk shows this page's chat beside its own left
 * bar — no sidebar, no full-frame screen (one asked for opens this machine's whole page there, where the desk can), its
 * look the desk's (`?theme=`), kept nowhere. It is a tab of its own: it writes its chat as any page does.
 */
const CHAT_ONLY = !POPPED && chatOnlyOf();
const fullPage = CHAT_ONLY ? fullPageOf() : null;
/**
 * The page is a chat alone — a desk's, or a website's visitor's (lib/visit.js) —, whose list and screens are elsewhere:
 * it starts nothing of the whole page's by itself.
 */
const ALONE = CHAT_ONLY || GUEST;
if (GUEST) document.documentElement.classList.add("visitor");
/** Whether the page offers the welcome tour and the first-run tips: they are for whose Filament this is, on its whole page. */
const tours = () => !POPPED && !ALONE && !VISIT && !viewOnlyPage();
if (CHAT_ONLY) hintTheme(themeHintOf());
// Inside an IDE, its colours and fonts, followed as its theme changes (lib/host-look.js); and the words its editor
// sends — Ask Filament on a selection, Fix with Filament on a problem — below what the box holds, nothing sent, in
// sight: a screen over the chat goes once it lets go (`leaveScreen`), and the box brings the rest (`toBox`). A screen
// kept for its unsaved work keeps the words in the box under it.
if (HOST.host) {
  watchHostLook(HOST.look);
  window.addEventListener("filamenthost", (e) => {
    const words = composedIn(/** @type {any} */ (e)?.detail);
    if (words) void leaving(leaveScreen).then(() => composer.add(words));
  });
}
/**
 * What the chat alone neither offers in Ctrl+K nor runs by its key, by id: what goes through the sidebar it hides (the
 * chats before and after, what needs you next, the sidebar itself) or leaves the chat for a new one (New chat, Open
 * Workspace, the tour that starts one) — the desk showing it picks its chat — and the tips.
 */
const CHAT_ONLY_OFF = new Set(["view-of-chat", "view-of-all", "new", "new-task", "next-needs", "task-prev", "task-next", "sidebar", "open-workspace", "welcome", "tips"]);
/** Where the desk shows the chat alone, its way to hand the desk a key of its list's (chat-only.js `DESK_KEYS`). */
const toDesk = CHAT_ONLY ? deskKeyOf() : null;
/** …and to ask the computer the person sits at to take the chat. */
const comeHere = CHAT_ONLY ? comeHereOf() : null;
/** What `/welcome` says on the chat alone: the tour starts chats, which the desk's list picks, so it runs on the whole page. */
const TOUR_CHAT_ONLY_WORDS = "The welcome tour runs on this machine's whole page, not on a chat shown alone.";

// A view-only device (the owner's remote Filament of 11-06, p4-view-ui): its page reads this Filament and offers nothing
// the server would refuse it — no Send, New chat, Start or terminal (`paintViewOnly`).
/** The paired device this page is, as /api/state says it; null on this computer's page, or the admin token's.
 *  @type {{ id: string, name: string, scope: string, machine?: string } | null} */
let device = null;
let viewerHost = "";
/** The page is a view-only device's. */
const viewOnlyPage = () => device?.scope === "view";
/** The shortcuts a view-only device's page takes no action on: each opens what writes the chat. */
const VIEW_ONLY_KEYS_OFF = new Set(["model", "mode", "effort", "fork", "subagent"]);

// ---------------------------------------------------------------------------------------------------
// The shell and the regions
// ---------------------------------------------------------------------------------------------------
/** A narrow page's navigation (lib/narrow-nav.js), made once the views are: a pane's change before that paints no ←. @type {ReturnType<typeof createNarrowNav> | null} */
let narrowNav = null;
const shell = createShell(must("app"), {
  chatOnly: CHAT_ONLY,
  // The narrow layouts, where a host asks for them (lib/host-profile.js; the owner's of 12-10) and on a phone or a
  // tablet: the desktop app and a computer's browser lay out as they always have, at every width.
  narrow: HOST.host !== "" || touchPage(),
  ...(fullPage ? { onFullPage: () => fullPage(location.hash || backTo()) } : {}),
  view: POPPED ? "full" : GUEST ? "chat" : openingView(),
  onSidebarReveal: () => shell.setSidebar(true),
  onHeader: {
    onBack: () => narrowNav?.back(),
    onMore: (anchor) => narrowNav?.menu(anchor),
    onFork: () => forkHere(),
    onReload: () => reloadSession(),
    // A view-only device's page: the chat menu copies and reloads alone (p4-view-ui).
    viewOnly: () => viewOnlyPage(),
    // The agents' cards closed in this chat, and bringing them back (E37): each card hears the store and paints again.
    closedCards: () => closedCards.count(chatOf(state.currentId)?.chainId),
    onShowClosedCards: () => {
      if (closedCards.reopen(chatOf(state.currentId)?.chainId)) subagentStore.touch();
    },
    onRenamed: (title, c) => {
      // The chat's own name, which the header and the tab are painted from again (`setTitle`): a send, or a message given
      // back, never brings the old one back.
      c.title = title;
      if (chatOf(state.currentId) === c) titleEl.textContent = title;
      toast("Chat renamed");
      sidebar.load();
    },
    onArchived: () => sidebar.load(),
    onToast: (msg, kind) => toast(msg, kind),
    // The Help menu's Welcome tour: none on the chat alone, as Ctrl+K offers none there.
    ...(ALONE ? {} : { onWelcome: () => openTour() }),
    // The Open in menu's file manager: named by the system Filament runs on, opened by Filament where the folder is.
    platform: () => state.platform,
    onOpenFolder: (path) => revealFile(path, "The folder did not open"),
    getChat: () => chatOf(state.currentId),
    // The branch's `+N −N` under the box and the place card open Changes, where each place the agents wrote in has its
    // group (GW-D22).
    onOpenChanges: () => {
      showChanges({ scope: "turn" });
      rail.openTab("changes");
    },
    // The git card's Commit…, Push… and the like: the ask in the message box, the person's to send.
    onAsk: (words) => void intoBox(words),
    // Changes' place heads say the branch and how far from its base as the header read them: they follow its read, and so
    // does a thread's brief's foot.
    onPlace: () => {
      rail.refreshInPlace();
      paintThreadHead(chatOf(state.currentId));
    },
    onMove: () => {
      const c = chatOf(state.currentId);
      if (c?.chainId) openMoveSheet(c);
    },
    onMoveOn: () => {
      const c = chatOf(state.currentId);
      if (c?.chainId) openMoveOn(moverOf(c));
    },
    ...(comeHere ? { onComeHere: () => {
      const c = chatOf(state.currentId);
      if (c?.chainId) comeHere(String(c.chainId));
    } } : {}),
    at: () => viewerHost,
    // A thread's header pills open the box's own controls (`paintThreadHead`): the model picker, the Account instrument.
    // The linked chats' chip's Show in the Threads pane: offered while the pane lists a thread of the chat, its header
    // button showing (`paintThreadsButton`), and opening it.
    threadsListed: () => !!paneButtons?.offers("threads"),
    onShowThreads: () => rail.openTab("threads"),
    // Watch this chat…: a watcher lives in a project's Space, and a chat's agent is given the space tool only where its
    // project has one, so a chat of no project has none. In a project with no Space yet the press makes it first, as an
    // add on its page does (by need, 11-12: space/space.js `spaceForAsk`) — never where its deleted Space waits, which
    // the row says. The ask goes into the box under what is typed there, for the person to send: the chat's own agent
    // proposes the watcher.
    watchable: () => watchableOf(chatOf(state.currentId)),
    onWatch: () => watchAsk(),
    // Actions that need the sidebar's session for the chat shown.
    listActs: () => {
      const chain = chatOf(state.currentId)?.chainId;
      const acts = chain ? sidebar.listActs(String(chain)) : null;
      return acts && { ...acts, ...elsewhereActs(String(chain)) };
    },
  },
});
/** What `/chat` and `/full` say on the chat alone, which stays as the window showing it asked for it. */
const VIEW_CHAT_ONLY_WORDS = "This page shows one chat alone: open Filament's full page for that";
/** How much of Filament this window shows, switched by the person: kept for this window. @param {import("./lib/page-view.js").View} v */
function switchView(v) {
  if (CHAT_ONLY) {
    if (v === "full" && fullPage) fullPage(location.hash || backTo());
    else toast(VIEW_CHAT_ONLY_WORDS);
    return;
  }
  // The whole of Filament is another visit, which the website's own ticket opens.
  if (GUEST) return void (v === "full" && wantTicket("full", "full"));
  chooseView(v);
  showView(v);
}
/** @param {import("./lib/page-view.js").View} v */
function showView(v) {
  if (v === shell.view()) return;
  if (v === "chat") views.show("chat");
  shell.setView(v);
  siteTalk?.says("view", { view: v });
  offerSiteTab();
}

// The talk with the website that frames this page (lib/site-talk.js), once /api/state names it.
/** @type {ReturnType<typeof createSiteTalk> | null} */
let siteTalk = null;
/** The visit as /api/state says it: its website, until when, and whether one may open the whole of Filament.
 *  @type {{ site: string, until: number, full: boolean } | null} */
let visit = null;

/**
 * The page as its parts (app/*.js) see it: what one asks of another, or of this file, by its name. What is made later,
 * and what changes, is read as it is used.
 * @typedef {typeof page} Page
 */
const page = {
  armResume, baseModelOf, bustPreview, findInTask, floatOrDock, heardDevice, holdResume, moveFocus, movingMark,
  newChatHere, offerSiteTab, openFolder, openNextNeeds, openPaneAt, pickProjectFolder, sendAsked, switchView, toast,
  togglePane, useResetCredit, watchAsk, watchableOf, writerPickerFor,
  get ALONE() { return ALONE; }, get BRIEF_AGAIN_LATER() { return BRIEF_AGAIN_LATER; },
  get CHAT_ONLY() { return CHAT_ONLY; }, get CHAT_ONLY_OFF() { return CHAT_ONLY_OFF; },
  get POPPED() { return POPPED; }, get VIEW_CHAT_ONLY_WORDS() { return VIEW_CHAT_ONLY_WORDS; },
  get VIEW_ONLY_KEYS_OFF() { return VIEW_ONLY_KEYS_OFF; }, get accountKeeper() { return accountKeeper; },
  get accountWord() { return accountWord; }, get accountsHeard() { return accountsHeard; },
  get accountsRead() { return accountsRead; }, set accountsRead(v) { accountsRead = v; },
  get actOn() { return actOn; }, get activeMetaCard() { return activeMetaCard; },
  get activeOrchestrator() { return activeOrchestrator; }, get againMark() { return againMark; },
  get agentCards() { return agentCards; }, get agentOf() { return agentOf; },
  get agentUnheard() { return agentUnheard; }, get agentsKeeper() { return agentsKeeper; },
  get alertKeeper() { return alertKeeper; }, get alwaysWorker() { return alwaysWorker; },
  get answerAgent() { return answerAgent; }, get answerWords() { return answerWords; },
  get answerWorker() { return answerWorker; }, get armSessionView() { return armSessionView; },
  get armWaiting() { return armWaiting; }, get askInChat() { return askInChat; }, get backTo() { return backTo; },
  get besideThreads() { return besideThreads; }, get booted() { return booted; }, get bringAct() { return bringAct; },
  get brings() { return brings; }, get browserHears() { return browserHears; },
  get browserLine() { return browserLine; }, get btwCard() { return btwCard; },
  get catalogueHeard() { return catalogueHeard; }, get catchUp() { return catchUp; },
  get catchUpOnShow() { return catchUpOnShow; }, get caughtUp() { return caughtUp; },
  get chatByChain() { return chatByChain; }, get chatTitle() { return chatTitle; },
  get chosenAgent() { return chosenAgent; }, get claimWriting() { return claimWriting; },
  get coach() { return coach; }, get coachRead() { return coachRead; }, get coderNameOf() { return coderNameOf; },
  get codingAgentModel() { return codingAgentModel; }, get commandCenter() { return commandCenter; },
  get commandIds() { return commandIds; }, get compactNow() { return compactNow; },
  get compactSession() { return compactSession; }, get compactingBetween() { return compactingBetween; },
  get compactionUndone() { return compactionUndone; }, get composePreview() { return composePreview; },
  get composer() { return composer; }, get confirmOffer() { return confirmOffer; },
  get connectorNotice() { return connectorNotice; }, get continueChat() { return continueChat; },
  get cursorOf() { return cursorOf; }, get dayClock() { return dayClock; }, get decisions() { return decisions; },
  get deliverHeld() { return deliverHeld; }, get deskGuest() { return deskGuest; },
  get drainElsewhere() { return drainElsewhere; }, get drawChat() { return drawChat; },
  get effortSaid() { return effortSaid; }, get endWord() { return endWord; },
  get endedElsewhere() { return endedElsewhere; }, get ensureSession() { return ensureSession; },
  get errText() { return errText; }, get find() { return find; }, get flowCards() { return flowCards; },
  get flowDock() { return flowDock; }, get flowIO() { return flowIO; }, get flowList() { return flowList; },
  get flowPane() { return flowPane; }, get flowStatus() { return flowStatus; }, get folderIn() { return folderIn; },
  get followConnectors() { return followConnectors; }, get followElsewhere() { return followElsewhere; },
  get followLiveTurn() { return followLiveTurn; }, get followsStill() { return followsStill; },
  get forkAt() { return forkAt; }, get forkHere() { return forkHere; }, get forkModal() { return forkModal; },
  get fullPage() { return fullPage; }, get goToCrafter() { return goToCrafter; },
  get graphHeard() { return graphHeard; }, get handFromSpace() { return handFromSpace; },
  get headerModule() { return headerModule; }, get holdGoalNow() { return holdGoalNow; },
  get hydrate() { return hydrate; }, get installAgent() { return installAgent; }, get intoBox() { return intoBox; },
  get keepAccount() { return keepAccount; }, get keepInChat() { return keepInChat; },
  get keepQueues() { return keepQueues; }, get keepSecret() { return keepSecret; }, get kept() { return kept; },
  get keptBack() { return keptBack; }, set keptBack(v) { keptBack = v; }, get keptOfTurn() { return keptOfTurn; },
  get landings() { return landings; }, get leaveScreen() { return leaveScreen; }, get letGo() { return letGo; },
  get linkedOf() { return linkedOf; }, get liveRun() { return liveRun; },
  get loadTerminals() { return loadTerminals; }, get machineToAsk() { return machineToAsk; },
  get markRead() { return markRead; }, get mayAskOf() { return mayAskOf; }, get mcpRecovery() { return mcpRecovery; },
  get measureNow() { return measureNow; }, get measureReply() { return measureReply; },
  get metaTagOf() { return metaTagOf; }, get meterFollows() { return meterFollows; },
  get meterHears() { return meterHears; }, get modelNameOf() { return modelNameOf; },
  get modelOn() { return modelOn; }, get moveHolder() { return moveHolder; }, get moveWith() { return moveWith; },
  get movedChains() { return movedChains; }, get movesHere() { return movesHere; },
  get movingBetween() { return movingBetween; }, get movingHeard() { return movingHeard; },
  get narrowNav() { return narrowNav; }, get newChat() { return newChat; },
  get newChatModel() { return newChatModel; }, get noRefusal() { return noRefusal; },
  get noteCompacting() { return noteCompacting; }, get noteOverruled() { return noteOverruled; },
  get nowIn() { return nowIn; }, get openBeside() { return openBeside; },
  get openBringBack() { return openBringBack; }, get openChain() { return openChain; },
  get openFlowRow() { return openFlowRow; }, get openFork() { return openFork; },
  get openMoveOn() { return openMoveOn; }, get openOverviewAt() { return openOverviewAt; },
  get openSession() { return openSession; }, get openSetup() { return openSetup; },
  get openSubagent() { return openSubagent; }, get openTour() { return openTour; }, get opening() { return opening; },
  get opensElsewhere() { return opensElsewhere; }, get overview() { return overview; },
  get ownAgentMoved() { return ownAgentMoved; }, get packAgain() { return packAgain; },
  get packMoved() { return packMoved; }, get paintBrowserLine() { return paintBrowserLine; },
  get paintCatchUp() { return paintCatchUp; }, get paintCompacting() { return paintCompacting; },
  get paintCrafterLine() { return paintCrafterLine; }, get paintDock() { return paintDock; },
  get paintFlows() { return paintFlows; }, get paintMeter() { return paintMeter; },
  get paintMove() { return paintMove; }, get paintSpeed() { return paintSpeed; },
  get paintStandIn() { return paintStandIn; }, get paintStatus() { return paintStatus; },
  get paintStop() { return paintStop; }, get paintThreadHead() { return paintThreadHead; },
  get paintThreads() { return paintThreads; }, get paintWatchLine() { return paintWatchLine; },
  get paintWriting() { return paintWriting; }, get paneActions() { return paneActions; },
  get paneButtons() { return paneButtons; }, get permitAgent() { return permitAgent; },
  get placeCompaction() { return placeCompaction; }, get placeCopy() { return placeCopy; },
  get plainPreview() { return plainPreview; }, get planAgent() { return planAgent; },
  get popRoute() { return popRoute; }, get previewEpoch() { return previewEpoch; },
  get previewKeyOf() { return previewKeyOf; }, get projectOfChat() { return projectOfChat; },
  get pushNextAddress() { return pushNextAddress; }, set pushNextAddress(v) { pushNextAddress = v; },
  get queueNext() { return queueNext; }, get queueOf() { return queueOf; }, get rail() { return rail; },
  get readBrings() { return readBrings; }, get readOnlyNow() { return readOnlyNow; },
  get readOnlyWords() { return readOnlyWords; }, get readSwitch() { return readSwitch; },
  get readThreadCards() { return readThreadCards; }, get readTurnMemory() { return readTurnMemory; },
  get readingOf() { return readingOf; }, get readyAway() { return readyAway; },
  get readySession() { return readySession; }, get refreshSessionDoc() { return refreshSessionDoc; },
  get refreshStatus() { return refreshStatus; }, get refuse() { return refuse; },
  get refuserOf() { return refuserOf; }, get reproduceIn() { return reproduceIn; },
  get requeueHeld() { return requeueHeld; }, get roomMade() { return roomMade; },
  get roomNotMade() { return roomNotMade; }, get runAgentOf() { return runAgentOf; },
  get runKnown() { return runKnown; }, get runLookup() { return runLookup; }, get runMoved() { return runMoved; },
  get runOnFirst() { return runOnFirst; }, get sameMachine() { return sameMachine; },
  get savedFlows() { return savedFlows; }, get sayChat() { return sayChat; }, get sayEnded() { return sayEnded; },
  get sayToSite() { return sayToSite; }, get seenIn() { return seenIn; }, get seenLine() { return seenLine; },
  get seenMoved() { return seenMoved; }, get selectChat() { return selectChat; },
  get sendMessage() { return sendMessage; }, get sendOrQueue() { return sendOrQueue; },
  get sessionChat() { return sessionChat; }, get setAgentTasks() { return setAgentTasks; },
  get setComeBack() { return setComeBack; }, get setCommands() { return setCommands; },
  get setIdleWake() { return setIdleWake; }, get setPath() { return setPath; },
  get setReviews() { return setReviews; }, get setThreadWaits() { return setThreadWaits; },
  get setTitle() { return setTitle; }, get setWatchers() { return setWatchers; },
  get settingsWrites() { return settingsWrites; }, get settleSpeed() { return settleSpeed; },
  get shell() { return shell; }, get showBeside() { return showBeside; }, get showStanding() { return showStanding; },
  get sideStarts() { return sideStarts; }, set sideStarts(v) { sideStarts = v; }, get sidebar() { return sidebar; },
  get signInTo() { return signInTo; }, get sitePane() { return sitePane; },
  get siteTalk() { return siteTalk; }, set siteTalk(v) { siteTalk = v; },
  get spaceCallbacks() { return spaceCallbacks; }, get spaceModels() { return spaceModels; },
  get startChoiceOf() { return startChoiceOf; }, get startOnPack() { return startOnPack; },
  get startPicked() { return startPicked; }, set startPicked(v) { startPicked = v; },
  get startWithWords() { return startWithWords; }, get statusCapsule() { return statusCapsule; },
  get statusPanel() { return statusPanel; },
  get statusShown() { return statusShown; }, set statusShown(v) { statusShown = v; },
  get steerPost() { return steerPost; }, get stopCheck() { return stopCheck; },
  get stopCommand() { return stopCommand; }, get stopCurrent() { return stopCurrent; },
  get stopSubagent() { return stopSubagent; }, get storesFollow() { return storesFollow; },
  get subagentName() { return subagentName; }, get subagentStore() { return subagentStore; },
  get summonCompactionCard() { return summonCompactionCard; }, get switchHeard() { return switchHeard; },
  get syncAddress() { return syncAddress; }, get takeGraph() { return takeGraph; },
  get takeHeld() { return takeHeld; }, get takeHere() { return takeHere; }, get takeable() { return takeable; },
  get thereHeard() { return thereHeard; }, get thereWay() { return thereWay; },
  get threadArchivedNow() { return threadArchivedNow; },
  get threadsLineOn() { return threadsLineOn; }, set threadsLineOn(v) { threadsLineOn = v; },
  get threadsSoon() { return threadsSoon; }, get titleEl() { return titleEl; }, get toDesk() { return toDesk; },
  get tours() { return tours; }, get transcript() { return transcript; }, get turnRunsIn() { return turnRunsIn; },
  get undoOnlyOn() { return undoOnlyOn; }, get viewOnlyPage() { return viewOnlyPage; },
  get viewerHost() { return viewerHost; }, get views() { return views; },
  get visit() { return visit; }, set visit(v) { visit = v; }, get widgetContext() { return widgetContext; },
  get widgets() { return widgets; }, get windowsLine() { return windowsLine; },
  get wordsThere() { return wordsThere; }, get writeSessionSettings() { return writeSessionSettings; },
  get writing() { return writing; }, set writing(v) { writing = v; }, get wstore() { return wstore; },
};

const { wantTicket, sayToSite, draftToSite, heardVisit, siteReady } = createSiteVisit(page);
/** Whether a chat may be watched, as its menu's Watch this chat… says it (header.js). @param {any} chat */
function watchableOf(chat) {
  const p = projectOfChat(chat);
  return !p ? "project" : sidebar.hasSpace(p) ? true : sidebar.spaceWaits(p) ? "deleted" : "make";
}
/** Watch this chat… in the chat shown: the ask put in its box under what is typed there, for the person to send. */
async function watchAsk() {
  const id = state.currentId;
  const p = projectOfChat(chatOf(id));
  // A chat left while its Space was being made keeps its box as it was: the ask is not the next chat's.
  if (p && !sidebar.hasSpace(p) && (!(await spaceForAsk(p)) || state.currentId !== id)) return;
  const draft = composer.draft().trim();
  composer.fill(draft ? `${draft}\n\n${WATCH_CHAT_WORDS}` : WATCH_CHAT_WORDS);
}
// A popped pane's window: the pane alone (panes.css `.pane-window`).
if (POPPED) shell.root.classList.add("pane-window");
const folderIn = shell.folderIn;
const folderLeaf = /** @type {HTMLElement} */ (shell.folderLeaf);
const leafOf = (p) => (p || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p || "No Project";
const drawLeaf = () => {
  folderLeaf.textContent = leafOf(startFolder(folderIn.value.trim()));
};
const titleEl = /** @type {HTMLElement} */ (shell.titleEl);
const headerModule = shell.header;

/** An error's text for a toast: its message when it has one. @param {unknown} e */
const errText = (e) => String(/** @type {any} */ (e)?.message || e);

const {
  revealFile, changesCtx, outputsCtx, filesCtx, terminalCtx, runCtx, coderNameOf, paintNextRequest, threadsCtx,
  OUTPUTS_CLOSED, sayChat, paintAgents, openOutputs, offerOutputs, threadsSoon, threadArchivedNow,
} = createPaneData(page);

// The panes beside the chat (proposal_ux §3.5) hold what sits beside the conversation (HarnessV3-Views VW-D2): the
// work's changes, files and runs first, then the request's anatomy and the developer's tools, each in its colour. The
// plan is a view of its own, and goes beside the chat as a pane when the person puts it there (D12).
/** The header's pane buttons, once the panes are made. @type {ReturnType<typeof createPaneButtons> | null} */
let paneButtons = null;
/** The tabs out in windows of their own, as the app says them (BS4); none in a browser's tab. */
const popped = popBridge ? createPopped(popBridge, () => rail.popMoved()) : null;
/** The Plan's page beside the chat, by the pane body it is drawn in: the run's pulse paints it in place. @type {WeakMap<HTMLElement, { paint: () => void }>} */
const planPanes = new WeakMap();
/** The chat a pane pops out at: the one shown, on its Chat view. @param {any} [c] */
const popRoute = (c = chatOf(state.currentId)) => (c?.chainId ? routeFor("task", { id: c.chainId }) : routeFor("home"));
/** The browser's line over the box (painted with paintBrowserLine): made before the panes, which tell it as they move whether the Browser pane is in sight. */
const browserLine = createBrowserLine({ onOpen: () => rail.openTab("browser") });
/** The tab the website fills, on its visit to the whole of Filament where it named one. */
const sitePane = SITE_TAB ? createSitePane({ say: (slot) => siteTalk?.tell("slot", slot) }) : null;
/** The person closed the website's tab: it stays closed, in every chat, until it is opened again. */
const SITE_TAB_CLOSED = "harness.siteTab.closed";
/** The website's tab stands in each chat's panes, where the window has room, unless the person closed it. */
function offerSiteTab() {
  if (!sitePane || !booted || shell.view() !== "full" || rail.holds(SITE_PANE) || store.get(SITE_TAB_CLOSED) === "1") return;
  rail.openTab(SITE_PANE, { asked: false });
}
const rail = createPaneHost(shell.paneHost, {
  panes: [
    ...(sitePane ? [{ id: SITE_PANE, label: SITE_TAB, icon: "appWindow", tone: "var(--color-sys-purple)", render: (/** @type {HTMLElement} */ body) => sitePane.render(body), refresh: () => sitePane.check() }] : []),
    { id: "changes", label: "Changes", icon: "fileDiff", tone: "var(--color-sys-orange)", render: (body, ctx) => renderChanges(body, changesCtx(ctx)), refresh: (body, ctx) => refreshChanges(body, changesCtx(ctx)) },
    // What the agents wrote that git does not show (HarnessV4_Four_Plan E20): Changes keeps to git's files.
    { id: "outputs", label: "Outputs", icon: "package", tone: "var(--color-sys-teal)", render: (body, ctx) => renderOutputs(body, outputsCtx(ctx)), refresh: (body, ctx) => refreshOutputs(body, outputsCtx(ctx)) },
    // The run's pulse leaves the tree as it stands: the folders open, the filter, Show changed files only.
    { id: "files", label: "Files", icon: "folder", tone: "var(--color-sys-blue)", render: (body, ctx) => renderFiles(body, filesCtx(ctx)), refresh: (body, ctx) => refreshFiles(body, filesCtx(ctx)) },
    // The run's pulse leaves the terminals where they stream, and looks now and then for one started elsewhere.
    { id: "terminal", label: "Terminal", icon: "squareTerminal", tone: "var(--color-sys-green)", render: (body, ctx) => renderTerminal(body, terminalCtx(ctx)), refresh: (body, ctx) => refreshTerminal(body, terminalCtx(ctx)) },
    // The chat's browser (HarnessV4_Browser_Plan BR4): the page the agent works on, live in the desktop app, a picture
    // in a browser tab; the run's pulse reads it again in place, so the page is never put back.
    { id: "browser", label: "Browser", icon: "globe", tone: "var(--color-sys-cyan)", render: (body, ctx) => renderBrowser(body, { ...ctx, onToast: toast }), refresh: (body) => refreshBrowser(body) },
    // This run in three depths (proposal_ux M1, R2): Rounds, Calls (the Prompt pane's, and the newest reply's record the
    // Context pane held), For developers (Devtools, and what Filament did).
    { id: "run", label: "Run", icon: "activity", tone: "var(--color-sys-indigo)", render: (body, ctx) => renderRun(body, runCtx(ctx)), refresh: (body, ctx) => refreshRun(body, runCtx(ctx)) },
    // What the next message sends, part by part and turn by turn (proposal_ux M5): the inspector's Context Map.
    // In a coding agent's chat, what its window holds now and what each of its compactions left (panes/agent-window.js).
    {
      id: "next-request", get label() { return coderNameOf(chatOf(state.currentId)) ? "In the window" : "Next request"; }, icon: "waypoints", tone: "var(--color-sys-pink)",
      render: (body, ctx) => paintNextRequest(body, ctx, true), refresh: (body, ctx) => paintNextRequest(body, ctx),
    },
    // The Plan beside the chat (HarnessV4_TaskGraphPlus_Design D12): the Plan view's page, drawn narrow, staying while
    // you chat; its Pop out button takes it back to its tab, as the Plan tab itself does.
    {
      id: "plan", label: "Plan", icon: "listTodo", tone: "var(--color-sys-blue)",
      render: (body, ctx) => { planPanes.set(body, views.planPane(body, ctx.chat)); },
      refresh: (body) => planPanes.get(body)?.paint(),
      back: { title: "Back to its tab: the plan full size again", run: () => views.planBack() },
    },
    // A lead's threads (the owner's design of 11-30, screen 6): a card each, its request answered in place. Its button is
    // the chat's, shown while it has threads (the owner's answer of 12-02; `paintThreadsButton`), never in ⋯.
    { id: "threads", label: "Threads", icon: "messagesSquare", tone: "var(--color-sys-indigo)", byChat: true, render: (body, ctx) => renderThreadsPane(body, threadsCtx(ctx)), refresh: (body, ctx) => refreshThreadsPane(body, threadsCtx(ctx)) },
    // Inside an IDE that shows the project's files and opens them itself (lib/host-profile.js), its own project view is
    // the Files pane, and a file opens in its editor.
    // A visitor's page opens an agent's thread beside the chat, and no pane of the person's.
  ].filter((p) => !GUEST && (p.id !== "files" || !HOST.has("files"))),
  openFile: HOST.has("files") ? (f) => openInHost(wholePathOf(f)) : null,
  room: () => shell.room(),
  paint: (look) => shell.paintPanes(look),
  dragging: (on) => shell.dragging(on),
  onChange: () => { paneButtons?.paint(); browserLine.inSight(rail.front().includes("browser")); narrowNav?.paint(); sitePane?.check(); },
  // An artifact's tab (HarnessV4_Artifacts_Plan AF-D35): its failure's words, and what its page asks on a click
  // (AF-D8), go into the message box of the chat beside it, selected, never sent; Open full is its full view.
  artifact: { onTell: (text) => void intoBox(text), onAsk: (text) => void intoBox(text), onFull: (name) => { location.hash = routeFor("artifact", { id: name }); } },
  // An agent's thread beside the chat (proposal_ux §4.7): the part the Sub Agents tab draws, in a tile of its own; the
  // tile's head opens the same thread in the tab.
  thread: {
    render: (body, id, head) => {
      /** @type {ReturnType<typeof renderThreadPane> | null} */
      let pane = null;
      // Made once the agents' list is the chat's own (panes/thread.js `threadOnceListed`): asked at each change — at the
      // page's start no chat is chosen yet, and on a chat's open the list is still the chat left's.
      const mine = () => {
        const c = String(chatOf(state.currentId)?.chainId || "");
        return !!c && subagentStore.chainId() === c;
      };
      const held = threadOnceListed(body, {
        id,
        mine,
        onChange: (fn) => subagentStore.onChange(fn),
        make: () => {
          pane = renderThreadPane(body, { chainId: subagentStore.chainId(), id, toast, main: mainDoor, held: heldAsks, onAskSelf: (tag) => views.side.fresh(tag), head, onOpen: () => views.side.open(id), answer: (aid, words) => answerWorker(aid, words), always: (aid, offer, ask) => alwaysWorker(aid, offer, ask), again: (aid) => retrySubagent(aid) });
          besideThreads.set(id, pane);
          return pane;
        },
      });
      return () => {
        held.close();
        if (pane && besideThreads.get(id) === pane) besideThreads.delete(id);
      };
    },
    label: (id) => {
      const r = subagentStore.row(id) || subagentStore.own().find((g) => g.id === id) || null;
      if (!r) return null;
      const name = (isGuest(r) ? r.agent : r.card?.name) || "Agent";
      const task = isGuest(r) ? r.description : taskOf(r);
      return { label: task || name, title: task ? `${name}: ${task}` : `${name}'s thread`, icon: rowIcon(r) };
    },
  },
  onOpened: (id) => { if (id === SITE_PANE) store.set(SITE_TAB_CLOSED, "0"); },
  onClosed: (id) => {
    if (id === "outputs") store.set(OUTPUTS_CLOSED, "1");
    if (id === SITE_PANE) store.set(SITE_TAB_CLOSED, "1");
  },
  // Pop out (BS4): a tab in a window of its own; in a popped window, its one tab, its Follow the main window — turned
  // on, it asks the main window's chat at once — and a tab its pane opens, handed to the main window.
  only: POPPED || undefined,
  pop: popped
    ? {
        has: (id) => popped.has(id),
        out: (id) => popped.out(id, popRoute()),
        back: (id) => popped.back(id),
        ...(follows ? { follow: { get: follows.get, set: (/** @type {boolean} */ on) => { follows.set(on); if (on) windowsLine.post({ type: "ask" }); } } } : {}),
      }
    : null,
  elsewhere: POPPED ? (id) => windowsLine.post({ type: "open", id }) : undefined,
  // Pop out (HarnessV4_DesignPass_Plan UX10): a tab on top of the chat, the views' — its pane full size there.
  top: { show: (id) => views.showTop(id), moved: () => views.topsMoved() },
  // A file's tab (the code viewer): its Add to chat, as the Files pane's.
  onInsert: (text) => composer.fill(composer.draft() + text),
});
if (POPPED) setTitleLead(rail.labelOf(POPPED) || "A pane");
// The line between the windows: the main one answers a popped one's ask with its chat and opens the tab it hands; a
// popped one that follows goes where the main one says.
windowsLine.on((m) => {
  if (!POPPED) {
    if (m?.type === "ask") sayChat(true);
    else if (m?.type === "open" && typeof m.id === "string") rail.openTab(m.id);
    return;
  }
  if (m?.type === "chat" && follows?.get() && followable(m.route) && m.route !== location.hash) location.hash = m.route;
});
/**
 * The Agents tab's line on the chat's threads (lib/threads-pane.js `threadsLine`), for the chat the Threads button last
 * counted them in: the tab reads it at each paint (`chatThreads`), and paints again as it moves.
 * @type {{ chain: string, line: { words: string, title: string } | null }}
 */
let threadsLineOn = { chain: "", line: null };
/**
 * A pane beside the chat, opened at a part (Overview's links): `run:calls` opens the Run pane at its Calls. A pane that
 * shows already is drawn again at that part.
 * @param {string} id
 */
function openPaneAt(id) {
  const [pane, part] = id.split(":");
  if (pane === "run") showRunPart(part || "rounds");
  if (pane === "next-request" && part) showWindowView(String(chatOf(state.currentId)?.chainId || ""), part === "cuts" ? "cuts" : "now");
  rail.openTab(pane);
  if (pane === "run" || part) rail.refreshInPlace();
}
// A window's resize fits the panes first; the sidebar's rule then goes by the chat they leave (shell.js).
shell.onRoom(() => rail.relayout());
paneButtons = createPaneButtons({ host: rail, slot: headerModule.paneSlot, layoutSlot: headerModule.layoutSlot, header: headerModule.el, folded: headerModule.foldedItems });
// A file chip in a tool card opens that file as its own side-pane tab: in the current chat's folder, or, a whole path
// outside it, in its own (HarnessV4_Four_Plan FO-D26). A file's tag with its lines (`#L10-40`) opens it at them. Inside
// an IDE that opens files (lib/host-profile.js), it opens in that IDE's editor at its first line, here where it did not.
chipActions.open = (path, range = "") => {
  const f = fileWhere(chatOf(state.currentId)?.cwd || "", path);
  const here = () => {
    rail.openTab(fileTabId(f.cwd || "", f.path || ""));
    // Asked once its tab shows: a viewer drawn already and shown again scrolls to them at once.
    if (range) showLines(f.cwd, f.path, range);
  };
  if (!HOST.has("files")) return void here();
  void openInHost(wholePathOf(f), Number(/^#L(\d+)/.exec(range)?.[1]) || 0).then((taken) => { if (!taken) here(); });
};
// A file as the files route reads it, where the chip opens it: an image a card shows comes back as a data URL.
chipActions.readFile = (path) => {
  const f = fileWhere(chatOf(state.currentId)?.cwd || "", path);
  return api(`/files/read?cwd=${encodeURIComponent(f.cwd)}&path=${encodeURIComponent(f.path)}`);
};

// The open session's sub-agents (HarnessV3 §15 item 86): one store feeds the status panel, the Agents widget and the
// transcript's chips; each opens a sub-agent's conversation in the viewer.
const subagentStore = createSubagentStore();
// Your saved agents (HarnessV4_Tasks E15 step 2): the `@` panel lists them, a tag at a message's start asks one, and
// the Agents tab beside the chat holds the conversations of those asked in the open session.
const agentCards = createAgentCardList();
// What you type to an agent that still works (HarnessV4_Tasks E15 step 5, AG-101): held, and sent once it answers —
// from its thread in the Sub Agents tab, the Agents tab beside the chat or the sheet, whichever shows it.
const heldAsks = createHeldAsks();
/**
 * Whom the open chat's main agent may ask by itself, as the Sub Agents tab's foot row reads and writes it (HarnessV4_Tasks E15
 * step 3, AG-44): the chat's own list, or its project's, else the ticks on the cards — read here so a tick shows at
 * once. A coding agent's chat has it too: its agent asks through Filament's agent tool. The chat's orchestrator's list
 * (its Worker agents it may use) stands over the project's and the Library's, as the server reads it (subagents.js
 * `asksOf`), and the chat's own over it. Null for a chat not made yet (its Start board has the row).
 * @returns {import("./widgets/may-ask.js").MayAsk | null}
 */
const mayAskOf = () => {
  const chat = chatOf(state.currentId);
  const st = chat?.view?.settings;
  if (!chat?.chainId || !st?.effective) return null;
  const from = String(st.sources?.["subagents.ask"] || "");
  const own = from === "session";
  const kept = Array.isArray(st.flat?.["subagents.ask"]) ? st.flat["subagents.ask"] : [];
  const meta = activeOrchestrator(chat);
  const metaAsk = Array.isArray(meta?.workers?.ask) ? meta.workers.ask : null;
  /** @param {{ patch?: any, unset?: string[] }} change */
  const write = async (change) => {
    await writeSessionSettings(chat, change);
    views.side.paint();
  };
  return {
    tags: own ? kept : metaAsk || (from === "project" ? kept : agentCards.asks()),
    sub: own ? "this chat's own" : metaAsk ? `as ${meta?.name} sets it` : from === "project" ? "this project's own" : MAY_ASK_SUB,
    own,
    cards: agentCards.all(),
    defaults: metaAsk || agentCards.asks(),
    ...(metaAsk ? { defaultBy: `As ${meta?.name} sets it` } : {}),
    off: mayAskOff(st, chipActions.outsideClient?.() || null),
    onChange: (tags) => void write({ patch: setPath("subagents.ask", tags) }),
    onDefault: () => void write({ unset: ["subagents.ask"] }),
  };
};
/** The gear's paths this chat holds of its own (lib/side.js `ownGearPaths`). @param {any} chat @returns {string[]} */
const agentsOwnOf = (chat) => ownGearPaths(chat?.view?.settings?.sources);
/**
 * The chat's own Parallelize tasks, switched on by the card's Always accept in this chat, as the gear's row reads it:
 * on, with its way back — the chat asks first again, as Settings › Experimental says. Null where it is not on.
 * @returns {{ off: () => void } | null}
 */
const chatParallelOf = () => {
  const chat = sessionChat();
  if (!chat?.chainId || chat.view?.settings?.flat?.["subagents.parallelize"] !== true) return null;
  return { off: () => void writeSessionSettings(chat, { unset: ["subagents.parallelize"] }).then(() => views.side.paint()) };
};
/**
 * Each chat's settings write on its way, the newest: the gear's Reset all waits for it — a list whose popover the press
 * closed is written first, and dropped with the rest (the review of 9355b6724).
 * @type {Map<string, Promise<unknown>>}
 */
const settingsWrites = new Map();
/** The gear's Reset all for this chat: every one of them this chat holds, dropped in one write; Library's hold again. */
async function resetChatAgents() {
  const c = sessionChat();
  if (!c?.chainId) return;
  await settingsWrites.get(String(c.chainId));
  const unset = agentsOwnOf(c);
  if (!unset.length) return;
  if (await writeSessionSettings(c, { unset })) toast("This chat's agents run as Library sets them again");
  views.side.paint();
}
/**
 * The session's main agent, for a thread's "Send to main agent" and Overrule (HarnessV4_Tasks E15 step 5, BW-8): what it does now,
 * the outside client that writes its turns where one does, and its turn begun through the page's own send — the one
 * door a turn starts by, so the card that asks before a message is sent shows where it always shows.
 * @type {import("./subagent-viewer.js").MainDoor}
 */
const mainDoor = {
  state: () => {
    const m = mainNow();
    return m.live ? "works" : m.paused ? "asks" : "idle";
  },
  outside: () => chipActions.outsideClient?.() || null,
  start: (line) => {
    views.show("chat");
    void sendOrQueue(line);
  },
  // A picture's words from a thread with no box of its own (HarnessV4_Visuals_Plan VS-D51): into the message box, as
  // the chat's own pictures' go; where that box is not on screen, the toast says where they went.
  write: (text) => {
    if (intoBox(text) && viewOf(chatOf(state.currentId)) !== "chat") toast("Written into the chat's message box: it is sent only when you send it");
  },
  overrule: (o) => {
    views.show("chat");
    if (!composer.overrule(o)) toast("Your draft is for a saved agent — send or clear it, then overrule");
  },
  overruled: (id, exchange) => chatOf(state.currentId)?.subagentOverruled?.get(`${id}:${exchange}`) || null,
};
/** The threads drawn beside the chat now, by their agent's id: a follow-up's box takes the keys there. @type {Map<string, ReturnType<typeof renderThreadPane>>} */
const besideThreads = new Map();
// A thread's tab is named by its agent's card: the heads follow once the list knows it.
subagentStore.onChange(() => { if (rail.front().some((t) => parseThreadTabId(t))) rail.paintHeads(); });

const {
  openSubagent, stopSubagent, retrySubagent, openBeside, detachSubagent, stopAgentTask, stopCommand, readCommands,
  cancelComeBack, dropWakeAgain, removeThread, showBeside, commandIds, setComeBack, setIdleWake, setThreadWaits,
  setCommands, readThreadCards, setAgentTasks, setWatchers, setReviews, ownAgentMoved, subagentName, stopCheck,
} = createAgentActs(page);

const { thereWay, graphHeard, takeHeld, noteOverruled } = createCardActs(page);

const {
  flowList, openFlowRow, takeGraph, sendTaskBack, flowPane, workPane, flowIO, flowCards, paintFlows, savedFlows,
} = createFlows(page);
// A graph task's sub-agent or worker at work: its round, its newest tool and the call it asks you about, for its card's
// live line — never kept in the graph.
onBus((msg) => {
  if (msg?.type !== "subagent-progress" || !msg.task) return;
  const chat = chatOf(state.currentId);
  if (!chat?.chainId || chat.chainId !== msg.chainId) return;
  (chat.taskProgress ||= new Map()).set(String(msg.task), { agent: String(msg.id || ""), round: Number(msg.progress?.round) || 0, tool: msg.progress?.tool || null, asking: msg.progress?.asking || null });
  views.pulse();
});
// A turn carried the messages those marks waited with (HarnessV3-FixRound decision 23): their rows say which turn.
onBus((msg) => {
  if (msg?.type !== "subagent-carried") return;
  const chat = chatOf(state.currentId);
  if (!chat?.chainId || chat.chainId !== msg.chainId) return;
  for (const t of carryMarks(chat.turns, msg)) transcript.drawBoundaries(t);
});
// A connector that chat's lines said was down answers again: each turn that said so has it on its line.
onBus((msg) => {
  if (msg?.type !== "connector-answered") return;
  for (const t of chatByChain(String(msg.chainId))?.turns || []) if (t.runId && msg.runs.includes(t.runId)) void transcript.heardLate(t, msg.event);
});
// Where memory's engine stands (HarnessV3-AtHome AH-D2): the Memory widget's pill shows an install's percent.
followEngine(onBus, { read: () => api("/memory/engine"), onSaid: (now) => { state.memoryEngine = now; widgets.paint(); } });
/** Whether the accounts were read once: a fresh start's model waits for them (`pickFirstModel`). */
let accountsRead = false;
/** The model the page itself put on the unborn chat it opened on (`startModel`, `pickFirstModel`): while the message
 *  box still holds it, the configuration and the catalogue, read later, pick again (`pickStart`). Null once anything
 *  else moved the box's model (the person's pick, another chat opened) or that chat was born: never again the page's. */
let startPicked = /** @type {string | null} */ ("");

const {
  agentOf, chosenAgent, modelOn, accountsHeard, accountWord, keepAccount, catalogueHeard, startMoved, accountsMoved,
  runMoved, runningModelOf, spendsAgent, checkAgent, pageSets, pickStart, pickFirstModel,
} = createAccounts(page);

const {
  sendOrQueue, agentsKeeper, accountKeeper, wakeAgain, SENT_ONCE, BRIEF_AGAIN_LATER, sendAgain, compactAndSend,
  roomAndSend, switchRoom, sendsIn, takeBackAsked, continueOn, stopContinue, signInTo, forkAt, summonCompactionCard,
  switchAccount, askedChats, compactingChats, againMark, installAgent,
} = createGoOn(page);

const { openTour, coach, tourCardOff, movedCardOff, coachRead } = createTours(page);

/** The longest a timer waits (2^31 − 1 ms, about 24.8 days): a reset further off is waited for in steps. */
const LONGEST_WAIT = 2_147_483_647;

/**
 * Resume at the reset (HarnessV3-ACP AC3-6): a second after `at`, "continue" goes out in the chat — at once where it is
 * open and idle, else through its queue (sent when its turn ends, or waiting there until it is opened again). A
 * countdown in this tab only; null lets it go — its card's Cancel, which stops what holds it too (`holdResume`). The
 * chat's limit cards say it as it stands, and once it fires the way it took (`resumeTook`): each offers none again —
 * given back where its "continue" is refused.
 * @param {any} chat @param {number | null} at @param {any} [source]
 */
function armResume(chat, at, source = chat.resume?.source) {
  if (at != null && viewOnlyPage()) return void toast(VIEW_ONLY_REFUSED, "err");
  if (at == null && chat.resume?.held) chat.resume.stop?.();
  if (chat.resume) window.clearTimeout(chat.resume.timer);
  chat.resume = null;
  if (at != null) {
    const wait = at - Date.now() + 1000;
    const pending = { at, source, timer: 0 };
    const fire = () => {
      if (chat.resume !== pending) return;
      if (wait > LONGEST_WAIT) return armResume(chat, at, source);
      chat.resume = null;
      if (source) {
        const turn = chat.turns.find((/** @type {any} */ t) => t === source ||
          (source.requestId && t.requestId === source.requestId) || (source.turnId != null && t.turnId === source.turnId));
        if (!turn?.facts?.limit || turn.limitTaken || !canResumeLimit(turn) ||
            (turn.accountRecovery && (chat.live || turn !== chat.turns.at(-1)))) return transcript.paintResume(chat);
      }
      const here = chatOf(state.currentId) === chat && !chat.live;
      const took = resumeTook(chat, here ? "“continue” went at the reset" : "“continue” goes once this chat's turn ends");
      if (!took.length) return;
      if (!here) return queueNext(chat, ["continue"], "The plan is free again — “continue” goes out when this turn ends");
      void sendOrQueue("continue", { ours: true }).then((sent) => {
        if (sent === false) resumeTook(chat, null, took);
        else if (sent === "queue") resumeTook(chat, "“continue” waits in this chat's queue", took);
      });
    };
    pending.timer = window.setTimeout(fire, Math.max(0, Math.min(LONGEST_WAIT, wait)));
    chat.resume = pending;
  }
  transcript.paintResume(chat);
}

/**
 * The way the chat's countdown took (`armResume`), on its limit cards' turns (`limitTaken`): each card not yet taken
 * says it, in these words, and offers none again; null gives back the ones it took, its "continue" refused. → the turns
 * it took. @param {any} chat @param {string | null} said
 * @param {any[]} [took]  the turns it took: by default, the chat's limit cards' not yet taken
 */
function resumeTook(chat, said, took = (chat.turns || []).filter((/** @type {any} */ t) => t.facts?.limit && !t.limitTaken && canResumeLimit(t))) {
  for (const t of took) if (!t.limitTaken || t.limitTaken.by === "resume") t.limitTaken = said ? { by: "resume", said } : undefined;
  transcript.paintResume(chat);
  return took;
}
/**
 * A countdown held while a Continue on writes the session's model (`continueOn`): it sends nothing meanwhile, and the
 * card still says it — its Cancel lets it go, as an armed one's does, and stops the write that holds it (`stop`): no
 * clock ends that write, the person's Cancel does. @param {any} chat @param {() => void} [stop]
 */
function holdResume(chat, stop = () => {}) {
  if (!chat.resume) return;
  window.clearTimeout(chat.resume.timer);
  chat.resume = { ...chat.resume, timer: 0, held: true, stop };
}

/**
 * One of a Codex account's reset credits, once the person says so on the sheet: Codex's word on it after.
 * @param {string} upstream
 */
async function useResetCredit(upstream) {
  if (viewOnlyPage()) {
    toast(VIEW_ONLY_REFUSED, "err");
    return null;
  }
  const a = state.accounts.find((r) => r.upstream === upstream)?.account;
  const n = a?.resetCredits?.available || 0;
  const yes = await confirmDialog({
    title: "Use a reset credit?",
    description: `It resets ${a?.identity?.label || "the plan"}'s windows now — ${n === 1 ? "it's the last one" : `one of ${n}`}. A credit used can't be taken back.`,
    confirmLabel: "Use a reset credit",
  });
  if (!yes) return null;
  const r = await accountWord(upstream, "reset-credit");
  if (r) toast(resetOutcomeWords(r.outcome));
  return r ? String(r.outcome || "") : null;
}

// What the chat is doing (proposal_ux §4.2, D3): the status capsule in the header, or — Appearance's other choice — the
// panel floating over the chat. Both draw the same sections and do the same things.
/** @type {import("./conversation/status-panel.js").StatusIO} */
const statusIO = {
  onOpenPlan: (task) => {
    const c = chatOf(state.currentId);
    if (task && c) chooseTask(c, task);
    views.show("plan");
  },
  onShowAsk: () => views.show("chat"),
  onOpenChanges: () => rail.openTab("changes"),
  onGoal: (command) => void goalAction(sessionChat(), command),
  // Hold acts at once, mid-round too: the box would steer a typed /goal hold into the running round as a note.
  onGoalHold: (revision) => { const c = chatOf(state.currentId); if (c) void holdGoalNow(c, revision); },
  onOpenTerminal: () => rail.openTab("terminal"),
  onStopTerminal: (id) => api(`/terminal/${encodeURIComponent(id)}/kill`, { method: "POST" }).catch((e) => toast(errText(e), "err")),
  onOpenSubagent: openSubagent,
  onStopSubagent: stopSubagent,
  onDetachSubagent: detachSubagent,
  onStopAgentTask: stopAgentTask,
  onOpenSide: () => views.show("side"),
  onStopCommand: (id, command) => void stopCommand(id, command),
  onCopyCommandOutput: (path) => {
    void copyText(path, { what: "the path of its output's file", instead: `it is ${path}` });
  },
  onCommandsTick: () => void readCommands(chatOf(state.currentId), { tick: true }),
  onCancelComeBack: () => void cancelComeBack(),
  onDropWakeAgain: () => void dropWakeAgain(),
};
const statusPanel = createStatusPanel(statusIO);
const statusCapsule = createStatusCapsule(statusIO);
shell.convFrame.append(statusPanel.el);
// A flow's line in the header (HarnessV4_Flow_Plan §4.8): a press opens the flow on the Agents tab.
const flowStatus = createFlowStatus({ open: openFlowRow });
headerModule.statusSlot.append(flowStatus.el);
// The Changes pane follows a running agent's round (changes.js `subsSig`: its copy's files read as it writes them, the
// file it writes said): it hears every hearing, and draws where one moved. The rest draw no agent's live line — its
// round, its call, what it spent —, only where it stands (its ask): a hearing where only live lines moved goes by them.
subagentStore.onChange((moved) => {
  sayToSite();
  if (!moved.list) {
    for (const s of [statusPanel, statusCapsule]) s.live(subagentStore.rows());
    return void paintBand();
  }
  paintStatus(chatOf(state.currentId));
  paintAgents();
  widgets.paint();
  paintDock();
  transcript.paintOrders();
  transcript.paintAgentEnds();
});
// The list says an agent has answered: what is held for it goes, whichever view shows — one the server refused waits
// for its thread's Send again — and the Sub Agents tab's list and badge follow.
subagentStore.onChange(() => {
  const chain = subagentStore.chainId();
  if (chain) for (const r of subagentStore.rows()) if (r.status !== "running" && heldAsks.of(chain, r.id)?.error === null) void heldAsks.settled(chain, r.id);
  views.pulse();
});

/**
 * A card's answer while a turn runs in its chat, or while a message waits on its row (`armWaiting`) — a card's message
 * goes once that one has gone (`sendMessage`): said, and the card is given back. @param {any} chat
 */
const turnRunsIn = (chat) => {
  if (chat.live) toast("A turn is running in this chat — answer the card once it ends", "err");
  else if (chat.waiting) toast("A message already waits for this chat — answer the card once that one has gone", "err");
  else if (compactingBetween(chat)) toast("A compaction is being written for this chat — answer the card once it is done", "err");
  return !!(chat.live || chat.waiting || compactingBetween(chat));
};

/**
 * A summoned card's message, sent past the card (`/compaction`'s Compact, or Send as it is): the words typed after the
 * word in the box, past the cold question (`sendAsIs`: the card was its answer). A turn running in the chat by the time
 * it goes — one begun while the compaction made room — takes it as no note: it waits for that turn's end in the chat's
 * queue, the card's answer with it, as a stopped message's does (`sendAsked`) — the chat's own queue where the chat is
 * not shown. A send the server refuses — a turn of the chat's own the page did not follow, a client's chat — puts it back
 * in the box it came from; where the chat is not shown, it waits first in that chat's queue, paused with the send's
 * words, never in a box nobody sees. The card is gone; nothing of the message is lost. (The send itself never holds
 * it: a message waiting on the chat's row refuses a Send as it is.)
 * @param {any} chat @param {{ message: string, files: any[] }} s @param {{ chat?: any }} [o]
 */
async function sendSummoned(chat, s, o = {}) {
  const it = { text: s.message, files: s.files, sendAsIs: true };
  if (chat.live) return queueNext(chat, [it], "A turn began in this chat meanwhile — your message waits in the queue, and goes when it ends");
  const why = noRefusal();
  if ((await sendMessage(s.message, s.files, "normal", { sendAsIs: true, ...o, boxed: !o.chat, why })) !== false) return;
  if (chatOf(state.currentId) === chat) composer.takeBack(s.message, s.files);
  else awayBack(queueOf(chat), it, why.said, why.again);
}

/**
 * A turn's message sent again by an answer on its row — a card's (the message it stopped), Retry's (a turn that
 * failed) —, the answer's own wait over where it had one: Compact and send's compaction, a minute and more; the way to
 * stop being asked's write. By then its chat may have moved on, as a card you brought up may have (`sendSummoned`). A
 * turn running in the chat by then — one begun meanwhile from the box, or by Resume — takes it as no note: it waits for
 * that turn's end in the chat's queue, whole, with what the card answered (`sendAsIs`, a switch's `carry`) and the saved
 * agents' answers it overruled, and a row on
 * no record gives way to it — as it does where such a turn begins while the chat is made ready for it. A send refused
 * before it goes — a message waiting on the chat's row, another tab writing the session, the session's model not
 * written for it, nothing of the message kept on the page — answers the words of why, said where the chat is shown, and
 * the row's card or Retry is given back, to be pressed again; one refused once it went (the page had lost its own
 * running turn, a client's chat) stands again on its row, its card with it. The send tells the moment its message goes
 * (`sendMessage`'s `went`); its own answer before then is what it came to. True where the message went or waits.
 * @param {any} chat @param {any} turn @param {{ sendAsIs?: boolean, carry?: string | null }} [o]
 * @returns {Promise<boolean | string>}
 */
async function sendAsked(chat, turn, o = {}) {
  const again = againOf(turn);
  const why = noRefusal();
  const refuse = refuserOf(why);
  // A watcher's wake goes again as its watcher's run, which waits in no queue: Filament says where its chat cannot
  // take it now. A message of Filament's that is never sent again (`once`) says so, whichever answer asked.
  if (again.wake) return (await wakeAgain(chat, again.wake, why)) || why.said;
  if (!again.text && !again.attachments.length && !again.brief) {
    refuse(again.once ? SENT_ONCE : "Nothing of this message can go again from here — what went with it is not kept on the page: send it again from the box", chatOf(state.currentId) === chat);
    return why.said;
  }
  // A thread's brief waits in no queue, whose messages go as the person's: it goes again once the chat's turn has ended.
  if (again.brief && chat.live) {
    refuse(BRIEF_AGAIN_LATER, chatOf(state.currentId) === chat);
    return why.said;
  }
  /** It waits for the running turn's end in the chat's queue — put there here, or by the send itself (`queued`) — and
   *  its row gives way. @param {boolean} queued */
  const waits = (queued) => {
    const unasked = withoutAsked(chat.turns, turn);
    if (unasked) {
      chat.turns = unasked;
      transcript.dropTurn(turn);
    }
    if (!queued) queueNext(chat, [{ text: again.text, files: again.attachments, ...(turn.overrules?.length ? { overrules: turn.overrules } : {}), ...(o.sendAsIs ? { sendAsIs: true } : {}), ...(o.carry ? { carry: o.carry } : {}) }], "A turn began in this chat meanwhile — your message waits in the queue, and goes when it ends");
    return true;
  };
  if (chat.live) return waits(false);
  /** @type {() => void} */
  let went = () => {};
  const going = new Promise((r) => (went = () => r(true)));
  const sending = sendAgain(chat, turn, { ...o, went, why });
  // A send that throws is refused in its words.
  void sending.catch((e) => refuse(errText(e)));
  // The message going out, or the send's answer before it did: refused — the chat made ready or not —, or a turn begun
  // in the chat while it was made ready ("queue"; another chat shown by then, the send queued it in its own chat).
  const first = await Promise.race([going, sending.catch(() => false)]);
  if (first === true) return true;
  if (first === false) return why.said || false;
  return waits(first !== "queue");
}

/** The words a new chat's box was given back from before, as they were: the Start says so until they change. */
let keptBack = "";

const { runOnHooks, alsoOnMachines, runOnFirst } = createRunOn(page);
/** The Space a chat in a folder works in, as the left bar knows it once it is made (`sidebar.spaceFor`). @type {(cwd: string) => { name: string, own: boolean } | null} */
let spaceForFolder = () => null;
const transcript = createTimeline(shell.convFrame, {
  onConnector: POPPED || viewOnlyPage() ? undefined : (owner, target) => {
    if (owner === sessionChat() && !readOnlyNow() && !viewOnlyPage()) openSetup("may", target);
  },
  // The Start says the Space its folder works in (the Designer's walk of 10-29).
  spaceOf: (cwd) => spaceForFolder(cwd),
  // The new chat's menu lists the machines the desktop app keeps, with their projects as the app reads them there; one
  // picked opens that machine's own Start in its folder beside this list, as its chats open from the list (the owner's
  // of 12-02: the window went over to that machine's whole page), else on that page where its Filament shows nothing
  // alone (pk-list, the owner's of 11-10). Only the app's own page has the bridge: a browser's, or another machine's
  // page, lists none.
  ...(typeof /** @type {any} */ (window).filamentApp?.machineProjects === "function"
    ? {
        otherMachines: () => /** @type {any} */ (window).filamentApp.machineProjects(),
        ...(typeof (/** @type {any} */ (window).filamentApp.machineNames) === "function" ? { machineNames: () => /** @type {any} */ (window).filamentApp.machineNames() } : {}),
        openOn: (/** @type {{ id: string, name: string }} */ m, /** @type {string} */ cwd) => sidebar.openOnMachine(m, routeFor("home", { folder: cwd })),
        // A new project there: its Start with its own Open folder, whose list is that machine's folders.
        openFolderOn: (/** @type {{ id: string, name: string }} */ m) => sidebar.openOnMachine(m, routeFor("home", { openFolder: true })),
      }
    : {}),
  // Run on (the remote desk's s2c): where a new chat runs, beside its project — the app's own page alone, whose desk
  // bridge starts a chat on another machine as this window's device there.
  ...(typeof (/** @type {any} */ (globalThis).filamentMachines?.call) === "function" ? { runOn: runOnHooks, alsoOn: (/** @type {string} */ cwd) => alsoOnMachines(cwd) } : {}),
  onFork: (chat, turn, opts) => forkModal(chat, turn, opts),
  // Rewind in place (the Designer's design of 10-27): Rewind on your message's hover and the files card's Undo open
  // the confirm; Undo on the rewind's line takes it back; Show them opens its turns, greyed.
  onRewind: (chat, turn, o) => rewindConfirm(chat, turn, o || {}),
  onUndoRewind: (chat) => void undoRewindIn(chat),
  onShowRewound: (chat, line) => {
    const shown = (chat.rewoundShown ||= new Set());
    if (shown.has(line)) shown.delete(line);
    else shown.add(line);
    drawChat(chat);
  },
  // A rewound line's "Open as a fork" (Step 3 D11): the row the route minted, opened like any other fork.
  onOpenFork: (chat, fork) => {
    openFork(chat, { ...fork, chainId: fork.chainId || fork.id });
  },
  // Retry while this chat's turn runs would go as a note into it, not as a new turn, and while a message waits on its
  // row it goes once that one has gone: said, and the Retry stands — as it does where the send refuses it (`sendAsked`).
  onRetry: (chat, turn) => {
    if (viewOnlyPage()) {
      toast(VIEW_ONLY_WORDS, "err");
      return false;
    }
    if (chat.live) {
      toast("This chat's turn is still running — Retry once it ends.");
      return false;
    }
    if (turnRunsIn(chat)) return false;
    return sendAsked(chat, turn);
  },
  // The card that asks before a message is sent (HarnessV4_Tasks C26; HarnessV3-Compaction §3.3, U3-6). Compact and
  // send: the way chosen on it (`choiceCompaction`) — a coding agent's own ("way:own", "way:self"), or one of the three
  // kinds, which in an agent's session run on Filament's copy — with the side model picked there for this once; then
  // the refused message again, past the cold question: the card was its answer. A switch's form goes with it (`carry`,
  // A7). An answer that could not go answers false, or the words of why — a compaction stopped or failed (U11), a send
  // refused (`sendAsked`) — and the card is given back with them on it.
  onCompact: (chat, turn, choice, once, carry) => compactAndSend(chat, turn, choice, once, carry),
  // A switch's card (HarnessV4_Tasks A7): the form chosen on it goes with the refused message again, and the fresh
  // session carries the turns in it; a send refused gives the card back with why (`sendAsked`). Into a model Filament
  // calls, Send as it is sends it past the card, and the instant fold folds the copy first; on either, the handoff has
  // the model that answered last write its summary first, or the side model, the one picked on the card where one was
  // (`roomAndSend`, the owner's of 11-08 and 12-07).
  // What each answer does is the server's own word for it where no card asks (lib/card-picks.js `switchWay`).
  onSwitch: (chat, turn, form, ask, o) => {
    if (turnRunsIn(chat)) return false;
    const s = ask?.switch;
    const way = switchWay(form, s);
    if ("room" in way) return roomAndSend(chat, turn, way.room === "handoff" && s?.handoff ? switchRoom(s.handoff) : way.room === "side" && s?.side ? switchRoom(s.side, o?.sideModel ?? null) : switchRoom({ way: "fold" }));
    if ("send" in way) return sendAsked(chat, turn, { sendAsIs: true });
    return sendAsked(chat, turn, { carry: way.carry });
  },
  // Use the server's weights for this send. Only older peers need a separate history preview.
  switchOptions: async (chat, ask) => {
    const s = ask.switch;
    if (sessionChat() !== chat || !chat.chainId || ask.kind !== "switched" || !s) return null;
    if (s.loop || s.resumes || ask.forms) return switchChoices(ask, s);
    return composePreview().then((pv) => switchChoices(pv, s), (e) => (toast(errText(e), "err"), null));
  },
  carryOptions: async (chat, ask) => {
    if (sessionChat() !== chat || !chat.chainId || ask.kind !== "lost") return null;
    if (ask.forms) return carryChoices(null, ask);
    return composePreview().then((pv) => carryChoices(pv, ask), (e) => (toast(errText(e), "err"), null));
  },
  // The card's ways: the session's plan — the one cached preview, or one weighed with the side model picked on the
  // card — each way with what it leaves, costs and takes, the one the session chose or the cache favours recommended.
  askOptions: async (chat, ask, once) => {
    if (!chat.chainId || (sessionChat() !== chat && ask.kind !== "cold")) return null;
    /** @type {any} */
    let pv = null;
    try {
      pv = await onceWeighed(chat, once);
    } catch (e) {
      toast(errText(e), "err");
      return null;
    }
    const plan = pv?.compaction;
    if (!plan?.native || !plan.methods) return null;
    // The card is about the message being sent: the agent of the model it goes to, as the composer has it.
    const agentName = (sessionChat() === chat ? chosenAgent()?.agentName : ask.reads?.name) || "The agent";
    return {
      // What the chat sends ahead changed, on its own card or a cold one: a compaction of Filament's is recommended.
      ways: askChoices({ plan, agent: !!plan.agent, agentName, now: Date.now(), chosen: sessionKind(chat.view), changed: ask.kind === "changed" || !!ask.changes?.length, model: ask.kind === "model", fresh: ask.kind === "cold" && !!ask.fresh, small: !!ask.small, allowed: ask.ways ?? (ask.kind === "cold" ? plan.resumeWays : null) }),
      ...(!plan.agent ? { tokens: pv.current?.whole, usable: pv.current?.usable } : {}),
      // The card's sentence names the agent that makes room, or starts fresh from Filament's summary (U11).
      ...(plan.agent ? { agentName } : {}),
      writable: true,
      same: String(plan.writers?.session?.model || ""),
      writer: String(plan.writers?.side?.model || ""),
      // Where the copy starts at a coding agent's own compaction (the lead's X12 D4).
      ...(plan.range ? { range: String(plan.range) } : {}),
    };
  },
  // The card's writer for this once: any model, a coding agent's among them, each under its own source.
  writerPicker: writerPickerFor,
  // Send as it is sends the words again past the cold question. The card's way to stop being asked switches off the
  // question it asked — a cold cache's (`context.compaction.resumeQuestion`), what the chat sends ahead changed
  // (`context.compaction.changeQuestion`), or a message that does not fit, which then makes room by itself
  // (`context.compaction.mode`) — says where to switch it back, and sends the words again once the switch is written,
  // as they are where it asked to send them so: a cold question that said what changed asks nothing more. Each sends
  // through `sendAsked`: a send refused gives the card back with why. A lost session's card sends the form picked on it
  // (`carry`).
  onSendAsIs: (chat, turn, carry) => {
    if (turnRunsIn(chat)) return false;
    return sendAsked(chat, turn, { sendAsIs: true, carry });
  },
  // A lost session's card sends the form picked on it with Just send too (the hunt of carry-card).
  onNeverAsk: async (chat, turn, kind, carry) => {
    const cold = kind === "cold" || kind === "lost";
    const changed = kind === "changed";
    if (turnRunsIn(chat) || !(await writeSessionSettings(chat, { patch: { context: { compaction: changed ? { changeQuestion: false } : cold ? { resumeQuestion: false } : { mode: "auto" } } } }))) return false;
    toast(changed ? "This chat no longer asks when what it sends ahead changed. Switch it back: How earlier turns are kept › After an update" : cold ? "This chat no longer asks when its cache is cold. Switch it back: How earlier turns are kept › Back after a break" : "This chat makes room by itself from now on. Switch it back: How earlier turns are kept › Then");
    return sendAsked(chat, turn, cold || changed ? { sendAsIs: true, carry } : {});
  },
  // The card `/compaction` brought up (the owner's words of 10-18). Compact: the way chosen on it, as the card that asks
  // before a message makes room, then the message it holds, past the cold question — the card was its answer. Send as
  // it is: the message, now. Dismiss: the message back in the box.
  onSummonedCompact: async (chat, choice, once) => {
    const s = chat.summoned;
    if (!s || !chat.chainId) return false;
    // Brought up while a turn ran: the turn folds its older rounds at its next step; one that ended meanwhile is
    // compacted as any chat between turns is, by the way chosen.
    if (s.ask.midTurn && chat.live) {
      if (!(await steerCompact(chat))) return false;
      if (chat.summoned === s) chat.summoned = null;
      transcript.drawSummoned(chat);
      return true;
    }
    // One that paused for your answer meanwhile is answered first: no room is made inside it.
    if (asksYou(newestOnRecord(chat.turns))) return "Your agent's turn waits for your answer: answer it first, then make room";
    if (turnRunsIn(chat)) return false;
    const c = choiceCompaction(choice, once?.model ?? null);
    const made = await compactSession(chat, c.method, c.way, c.once, { sending: s.ask.sends === true });
    if (made !== true) {
      roomNotMade(chat);
      return made || false;
    }
    if (chat.summoned === s) chat.summoned = null;
    transcript.drawSummoned(chat);
    // Its message goes first, and what waited for the room goes at its turn's end, as any queue does.
    if (s.ask.sends) {
      chat.roomWait = false;
      void sendSummoned(chat, s, sendsIn(chat));
    } else roomMade(chat);
    return true;
  },
  onSummonedSend: (chat) => {
    const s = chat.summoned;
    if (!s || turnRunsIn(chat)) return false;
    chat.summoned = null;
    transcript.drawSummoned(chat);
    void sendSummoned(chat, s);
    return true;
  },
  onSummonedDismiss: (chat) => {
    const s = chat.summoned;
    chat.summoned = null;
    transcript.drawSummoned(chat);
    if (s?.ask.sends && chatOf(state.currentId) === chat) composer.takeBack(s.message, s.files);
  },
  // The card for a change of the chat's model or effort made while its turn runs (the owner's of 12-05).
  switchNow: (chat) => switchNowOf(chat),
  // Not now on the card that stopped a message before it was sent: the message back in the box, its row gone.
  onTakeBack: (chat, turn) => takeBackAsked(chat, turn),
  // Send without it (the filament-agent plan's D6, HarnessV3-FailurePoints §5.1 item 3): what the running turn waits
  // on — a summary Filament writes, memory's recall or capture — is let go, and the turn goes on at once. The button
  // leaves with the phase; a refusal says why (the wait ended meanwhile).
  onSkipWait: (chat) => {
    if (!chat.chainId) return;
    api(`/sessions/${encodeURIComponent(String(chat.chainId))}/wait/skip`, { method: "POST" }).catch((e) => toast(errText(e), "err"));
  },
  // A message the developer takes back from the running turn before its run took it (HarnessV4_Tasks C34).
  onSteerBack: (turn, s, edit) => void takeBackSteer(turn, s, edit),
  // A turn its agent's plan stopped (HarnessV3-ACP AC3-6): the limit card's ways on.
  accountRows: () => state.accounts,
  namesOf: (rows) => composer.namesOf(rows),
  onReviewAccounts: (chat, agent) => { if (chat === sessionChat()) composer.openAccounts(agent); },
  // A thread's facts under its brief, which the header keeps current (`paintThreadHead`).
  briefFoot: () => headerModule.briefFoot,
  onContinue: (chat, turn, upstream) => continueOn(chat, turn, upstream),
  onContinueCancel: (chat) => stopContinue(chat),
  resumeAt: (chat) => chat.resume?.at ?? null,
  onResume: (chat, at, turn) => armResume(chat, at, turn),
  onResetCredit: (upstream) => useResetCredit(upstream),
  // A turn its agent's login refused (HarnessV3-ACP AC3-7): signed in on the sheet, the turn goes again from it.
  onSignIn: (upstream, resend) => signInTo(upstream, { label: "Send again", run: resend }),
  // The turn that asked points at the dock, where its decision stands (HarnessV3-Views V3).
  onPauseChange: () => paintDock(),
  onToDecision: () => decisions.focus(),
  // The lead's order rows take their workers' states from the session's list; a row brings its card (VW-D8).
  agentRows: () => subagentStore.rows(),
  agentRowsKnown: () => subagentStore.known(),
  agentLogged: (sub) => subagentStore.logged(sub),
  onRevealAgent: (id) => views.reveal(id),
  onWatchRun: () => {
    rail.openTab("run");
  },
  // A turn's files card opens Changes on that turn, its file open (HarnessV4_Git_Plan GWC-37).
  onChanges: (turn, f) => {
    showChanges({ scope: "turn", turn, file: { path: f.path, place: f.place, agent: f.agent } });
    rail.openTab("changes");
  },
  // What a turn wrote outside any repository is Outputs' (HarnessV4_Four_Plan FO-D27, FO-D28).
  onOutputs: () => openOutputs(),
  onOutsideSeen: () => offerOutputs(),
  // "Explain this request" (HarnessV2 §10.5): the composition report for exactly this reply's request.
  onExplain: async (chat, turn) => {
    if (!turn.requestId) return;
    try {
      const report = await api(`/requests/${encodeURIComponent(turn.requestId)}/composition`);
      const d = dialog({ title: `How request ${turn.requestId} was composed`, wide: true, body: renderExplain(report), actions: [{ label: "Close", variant: "default", onClick: () => d.close() }] });
    } catch (e) {
      toast(errText(e), "err");
    }
  },
  onOpenPlan: () => views.show("plan"),
  // A card button (Facade FB): its command is chat text — the page sends it as the person's next message.
  onCommand: (chat, command) => {
    if (typeof command !== "string" || !command.trim()) return;
    if (/^\/goal\b/.test(command)) void goalAction(chat, command.trim());
    else void sendOrQueue(command.trim());
  },
  // Run as a flow (HarnessV4_OneAgent_Plan OA6): the press is the person's /flow with the words of the message the
  // agent offered it under — while a turn runs it waits in the queue, as a typed /flow does.
  onRunAsFlow: (chat, words) => {
    const text = `${FLOW_WORD} ${String(words || "").trim()}`;
    void sendOrQueue(text);
  },
  // A plan offered first (the owner's plan mode of 11-06): Plan is the person's /plan at the depth the card shows, the
  // message it plans the one right above — never sent again; Just do it, a plain go. The plan's card: Approve lets the
  // plan start, Amend puts /plan in the box for what to change.
  onPlanOffer: (chat, o) => {
    paintDock();
    void sendOrQueue(planSendText(o.depth));
  },
  onJustDo: () => void sendOrQueue(JUST_DO_TEXT),
  // The chat's move to another machine as its agent offered it: read, and gone on with, as its sheet does.
  moveOffer: (chat) => {
    const id = String(chat?.chainId || "");
    if (!id) return null;
    return {
      reads: !viewOnlyPage(),
      reach: async (machine) => {
        const to = (await moveOn.places()).find((m) => sameMachine(m, { id: machine }));
        return to ? { to } : { here: !!comeHere && device?.machine === machine.toLowerCase() };
      },
      look: ({ machine, branch, paint }) => {
        const look = moveLook({ chat: id, machine, branch, calls: moveOn, newTransfer: newSendId, paint, onGoing: moveHeard });
        return Object.assign(look, { off: onBus(look.heard) });
      },
      onDetails: (machine, branch) => openMoveOn(moverOf(chat), null, machine, branch),
      onHere: () => comeHere?.(id),
      onNotNow: () => void api(`/sessions/${encodeURIComponent(id)}/move-offer`, { method: "DELETE" }).catch((/** @type {any} */ e) => toast(errText(e), "err")),
    };
  },
  onApprovePlan: () => void sendOrQueue(PLAN_GO_TEXT),
  onAmendPlan: () => {
    const draft = composer.draft().trimStart();
    composer.fill(/^\/plan\b/.test(draft) ? draft : `/plan ${draft}`);
  },
  // A chat the memory note names, as the sessions list holds it: its summary is the list's, never the record's.
  sessionRow: (id) => (state.sessions || []).find((/** @type {any} */ s) => s.id === id) || null,
  onAddLine: (line) => addLine(line),
  onUndoCompaction: (chat, b) => { undoCompactionIn(chat, Number(b.id)); },
  onMoveBack: (chat, b) => { void moveBackIn(chat, b); },
  // The Session inspector's place is Overview now (R1); a row that names its tab opens the sheet that holds it.
  onInspector: (chat, tab) => openOverviewAt(tab),
  getFolder: () => folderIn.value.trim(),
  setFolder: (p) => setChooserFolder(p),
  // The Start board (D15, HarnessV3-NewTask): the choice is held on the current, unborn chat until its first send.
  chatOf: () => chatOf(state.currentId),
  // The live line's "the turn reached Claude Code 17m ago" (proposal_ux §4.3): the chat's coding agent, by name.
  coderName: () => coderNameOf(chatOf(state.currentId)),
  onHeld: ({ patch }) => {
    const chat = chatOf(state.currentId);
    if (!chat || chat.chainId) return;
    const before = chat.held?.["model.fallbackOrder"];
    chat.held = patch || {};
    if (before !== chat.held["model.fallbackOrder"]) composer.setAccounts(state.accounts);
    // The picker shows the held changes' own mode — display only; with none, "New chats start in".
    const perm = chat.held["loop.permissions"];
    chat.heldPerm = typeof perm === "string" && perm ? perm : null;
    showStanding(chat);
  },
  onQuote: (text, kind) => void intoBox(`> ${kind}: ${text}\n\n`, { select: false }),
  // A visual's button, and its failure's Tell the agent (HarnessV4_Visuals_Plan VS-D7, VS-D8): the words go into the
  // message box, under what is there; only the person sends.
  onVisualAsk: (text) => void intoBox(text),
  onVisualTell: (text) => void intoBox(text),
  // A page the agent published opens in the side pane, in a tab of its own (HarnessV4_Artifacts_Plan AF-D35).
  onOpenArtifact: (name) => rail.openArtifactTab(name),
  onToast: (msg) => toast(msg),
  onPrompt: () => openPaneAt("run:calls"),
  // The Start board's view of the page (HarnessV3-NewTask NT-D6): the create body the first send would carry — the
  // same `sessionStartBody` ensureSession posts, over the folder chip and the composer's held choices — so the board
  // weighs exactly the session the send will create. With no folder chosen the send works in Everything (readySession),
  // and the board's ask says so (`outside`): the server weighs that folder without making it.
  start: {
    body: () => {
      const chat = chatOf(state.currentId);
      const folder = startFolder(folderIn.value.trim() || chat?.cwd || "");
      if (!chat || chat.chainId) return null;
      const body = sessionStartBody(startChoiceOf(chat), folder, composer.modelName() || chat.model || lastModel(), "", composer.permissionMode?.() || "", composer.effortValue(), composer.heldSettings());
      return folder ? body : { ...body, outside: true };
    },
    text: () => composer.draft(),
    kept: () => !!keptBack && composer.draft() === keptBack,
    clearKept: () => {
      const c = chatOf(state.currentId);
      composer.setDraft("");
      if (c) saveDraft(c, "");
      keptBack = "";
    },
    viewOnly: () => viewOnlyPage(),
    placed: () => GUEST || (!!VISIT && !!chatOf(state.currentId)?.chainId),
    permission: () => composer.permissionMode?.() || "",
    setPermission: (id) => {
      const chat = chatOf(state.currentId);
      composer.setPermissionMode(id);
      composer.setPermissionNote(null);
      // The picker's touch (D15), made from the board.
      if (chat && !chat.chainId) { chat.permTouched = true; chat.pickedPerm = id; }
    },
    models: () => state.models || [],
    families: () => state.families || [],
    ready: () => composer.checkRepositories(),
    mainModel: () => composer.modelName() || chatOf(state.currentId)?.model || "",
    modelWords: () => composer.modelWords(),
    agentName: () => chosenAgent()?.agentName || "",
    // A task not started has no session: its rows are read over no running agent, with the model it would start on.
    poolFacts: (rows) => poolFactsOf(chatOf(state.currentId), rows),
    agents: () => ({ cards: agentCards.all(), asks: agentCards.asks(), find: (tag) => agentCards.find(tag) }),
    manageAgents: () => { location.hash = routeFor("library", { page: "agents" }); },
    manageMcp: () => { location.hash = routeFor("library", { page: "connectors" }); },
    manageSkills: () => { location.hash = routeFor("library", { page: "skills" }); },
  },
});

/** Overview's layout as you left it (prefs), or null for the default's. */
function overviewSaved() {
  try {
    const v = JSON.parse(String(prefs.get("overviewLayout") || "{}"));
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}
// Overview (proposal_ux §4.6): the chat's widgets as tiles in three bands, laid out as you left them — one layout for
// every chat. It draws once the widget context is built (`attach`, after the widgets mount).
const overview = createOverview({
  saved: overviewSaved,
  keep: (next) => { prefs.set("overviewLayout", JSON.stringify(next || {})); },
});

// The session's views (HarnessV3-Views VW-D1): the tabs in the header, and the Overview, Plan and Agents views in the
// frame after the transcript — a task's run log is the Run pane.
const btwCard = sideQuestionCard({
  quote: (text) => void intoBox(text),
  ask: () => {
    if (!composer.draft().trim()) composer.fill("/btw ");
    else { composer.focus(); toast("Keep your draft or clear it to ask another side question."); }
  },
  focus: () => composer.focus(),
  open: (id) => views.side.open(id),
});
const views = createViews({
  frame: shell.convFrame,
  slot: shell.header.viewsSlot,
  overview,
  openAgent: (id) => openSubagent(id),
  // A side run's change kept for the developer's Apply: its row in Changes, open on its Apply (10-28).
  reviewAgent: (id) => chipActions.reviewSubagent?.(id),
  // A chat being opened: the session's row waits for its transcript, which `hydrate` draws the views again after.
  opening: (c) => opening.has(c),
  openRunLog: () => rail.openTab("run"),
  // The Plan page's Run them in parallel (E41 P4 case 19): the person's own sentence, a steer while a turn runs —
  // queued where the turn takes no words now, as every send of the page's own is.
  send: (text) => { void sendOrQueue(text); },
  // Continue in a new chat (the owner's plan mode of 11-06, piece E): the chat forked at its newest turn, the plan
  // carried; and the chat a carried plan went on in.
  carryPlan: (chat, tasks) => {
    const turn = forkAt(chat);
    // The plan goes on from the chat's newest turn on record, as the session judges it (the review of 58cfe9b31): one
    // that failed or still runs has no answer to fork at.
    if (!turn || Number(turn.n) !== nextNumber(chat.turns) - 1) return toast("Nothing to fork yet: continue in a new chat once the chat's newest turn has its answer", "err");
    forkModal(chat, turn, { plan: tasks });
  },
  openChain: (id) => openChain(id),
  // Beside the chat (D12): the Plan as a pane in the right bar, one place at a time — held by the layout however the
  // panes stand, shown or hidden; in sight where it is on screen — in front in its tile, or the pane shown on top.
  besidePlan: {
    open: (o) => rail.openTab("plan", o),
    close: () => rail.close("plan"),
    shown: () => rail.holds("plan"),
    inSight: () => rail.front().includes("plan"),
    refresh: () => rail.refreshTab("plan"),
  },
  // The chat's task graph, live (the owner's of 11-04): its first graph opens the Plan beside the chat, a task done shows.
  planWatch: createPlanWatch(),
  // Work under way on the plan (the owner's of 11-10): the header's Plan button out of ⋯ while the Plan is out of sight.
  planWork: (words) => paneButtons?.works("plan", words),
  onShow: (chat) => { syncAddress(chat); paintDock(); narrowNav?.paint(); },
  loadRun: (turn) => transcript.loadRun(turn),
  onPainted: (c) => { if (c === chatOf(state.currentId)) paintStatus(c); },
  // The Agents tab's parts beside its threads: the graph's tasks sent back, the chat's flows, each a row with the pane
  // a flow's row shows (HarnessV4_Flow_Plan F5), and your agent's own work, drawn as a flow: its foot row and its pane (L47).
  parts: {
    rows: () => subagentStore.rows(),
    sendBack: (id, fresh) => { sendTaskBack(id, fresh); },
    flows: () => flowList.rows(),
    flow: flowPane,
    work: workPane,
  },
  // The Sub Agents tab (HarnessV4_Tasks E15 step 5, U12): a thread is one agent asked by its tag, every choice of its
  // chips named.
  side: {
    questionsChanged: () => btwCard.paint(chatOf(state.currentId)),
    rows: () => subagentStore.rows(),
    own: () => subagentStore.own(),
    chainId: () => subagentStore.chainId(),
    workerChoices: () => viewOnlyPage() ? [] : subagentStore.workerChoices(),
    reviewWorker: (id) => reviewWorker(id),
    confirmResend: () => confirmDialog({
      title: "Send the worker request again?",
      description: "Filament couldn’t confirm whether the worker started. Check Agents first. Sending again could run the same work twice.",
      confirmLabel: "Send again",
    }),
    workerResult: async (chain, id) => {
      const { choices } = await api(`/sessions/${encodeURIComponent(chain)}/worker-choices`);
      const result = choices.find((/** @type {any} */ c) => c.id === id && c.chainId === chain);
      if (result?.state === "started" && result.catchUp && result.agent) openCatchUp(chain, result.agent);
      return result || null;
    },
    cards: () => agentCards.all(),
    starts: () => sideStarts,
    facts: () => sideFacts(),
    readSizes: (patches) => readSideSizes(patches),
    // An agent runs on the agent loop, or as a coding agent: every model is one it can run on.
    models: () => state.models || [],
    families: () => state.families || [],
    accounts: () => state.accounts || [],
    pool: () => sidePoolOf(),
    poolFacts: (rows) => poolFactsOf(sessionChat(), rows),
    setPool: (rows) => { void writeSidePool(rows); },
    whoRuns: () => runsOnOf(),
    priceOf: (model) => {
      const at = locate(state.families, model);
      return at ? priceLine(at.family) : "";
    },
    // Said only once the chat's settings are read: before, nothing is known of its list (settingsRead).
    fallsToMain: () => {
      const s = chatOf(state.currentId)?.view?.settings;
      return settingsRead(s) && !poolRows(s.effective.subagents?.pool)[0].model;
    },
    btw: (chain, body, signal) => api(`/sessions/${encodeURIComponent(chain)}/btw`, { method: "POST", body, signal }),
    launch: async (body) => {
      const chain = subagentStore.chainId();
      const result = await subagentRoutes(chain).request(body);
      if ("choice" in result) {
        await subagentStore.refresh();
        return result;
      }
      const row = result.subagent;
      if ("start" in body && sideStarts.some((s) => s.id === body.start && s.task)) openCatchUp(chain, row.id);
      await subagentStore.refresh();
      return row;
    },
    enhance: (prompt, o) => subagentRoutes(subagentStore.chainId()).enhance(prompt, o),
    retry: (id) => retrySubagent(id),
    cache: () => subagentStore.cache(),
    modelProblem: async (model) => {
      const r = await api(`/subagents/model-problem?model=${encodeURIComponent(model)}`);
      return String(r?.problem || r?.workerProblem || "") || null;
    },
    answer: (id, words) => answerWorker(id, words),
    always: (id, offer, ask) => alwaysWorker(id, offer, ask),
    mainDoor,
    beside: () => rail.front().map(parseThreadTabId).filter((x) => x != null),
    opened: (row) => chipActions.cardClosed?.openedThread?.(row),
    openBeside,
    stop: (id) => stopSubagent(id),
    remove: (d) => removeThread(d),
    mayAsk: () => mayAskOf(),
    chatParallel: () => chatParallelOf(),
    agentsOwn: () => agentsOwnOf(sessionChat()).length > 0,
    resetAgents: () => void resetChatAgents(),
    openLibrary: () => { location.hash = routeFor("library", { page: "agents" }); },
    // The threads the chat started, as its Threads button counts them (`paintThreadsButton`): the chat shown's alone.
    chatThreads: () => (threadsLineOn.chain && threadsLineOn.chain === String(chatOf(state.currentId)?.chainId || "") ? threadsLineOn.line : null),
    openChatThreads: () => rail.openTab("threads"),
    held: heldAsks,
    toast,
    offered: { seen: () => store.get(SIDE_OFFERED) === "on", mark: () => store.set(SIDE_OFFERED, "on") },
  },
  // A done task's Hunt for bugs on the Plan tab (HarnessV4_DesignPass_Plan UX9), and the Reviewers sent to hunt from the
  // chat's tasks as the open session's list holds them: each task's box counts its own.
  hunt: {
    start: (t, model) => huntTask(t, model),
    hunters: (chainId) => (chainId && chainId === subagentStore.chainId() ? subagentStore.rows().filter((r) => !!r.hunts) : []),
    models: () => state.models || [],
    families: () => state.families || [],
    accounts: () => state.accounts || [],
  },
  // The side-run sheet's picker (10-28): the chat agent's own model first, then the composer's list, coding agents included.
  sideRun: {
    model: () => baseModelOf(chatOf(state.currentId)?.model || composer.modelName() || ""),
    models: () => state.models || [],
    families: () => state.families || [],
    accounts: () => state.accounts || [],
  },
  // The panes popped out on top (UX10): a tab each after Plan, the pane host's to draw.
  top: { el: rail.topFrame, list: () => rail.tops(), show: (id) => rail.showTop(id), back: (id) => rail.fromTop(id) },
});

// A narrow page's navigation (lib/narrow-nav.js): ← a step back, ⋮ the views and panes.
narrowNav = createNarrowNav({ shell, rail, views, chat: () => chatOf(state.currentId) });
shell.onPage(() => narrowNav?.paint());
narrowNav.paint();

// The dock (the composer's grid) mounts into the conversation frame after the transcript's scroller and the views,
// inside the frame, below the scroll region.
shell.convFrame.append(shell.dock);

// A dotted path becomes the patch's nested document, the shape the settings writer takes. @param {string} path @param {any} value */
const setPath = (path, value) => path.split(".").reduceRight((v, k) => ({ [k]: v }), value);

/** The draft moved: its readers hear it — the Next request bar, and an unborn chat's Start board, which weighs the message too (NT-D5). */
function draftChanged() {
  draftMoved();
  draftToSite();
  if (!chatOf(state.currentId)?.chainId) transcript.startChanged();
}

/** What the message box calls of the page's. @type {Parameters<typeof createComposer>[1]} */
const boxCalls = {
  getChat: () => chatOf(state.currentId),
  // A pane on top keeps no box under it (the owner's word of 10-24): words or the keys going to the box bring Chat; on a
  // narrow page, what lies over the chat goes too (lib/narrow-nav.js `toBox`).
  toBox: () => {
    if (topOf(viewOf(chatOf(state.currentId)))) views.show("chat");
    narrowNav?.toBox();
  },
  // A queued message goes with what it answers and nothing more — a card's question, a waiting call's switch its row
  // held (`queuedAnswer`) — and the row it was sent by (`queuedVia`); why the send refused it is kept on its own `why`.
  onSend: (text, attachments, modifier, o) => sendMessage(text, attachments, modifier, { modeSwitch: o?.modeSwitch === true, queued: o?.queued === true, overrules: o?.overrules || [], sendAsIs: o?.sendAsIs === true, carry: o?.carry || null, fallback: o?.fallback || null, orderAgent: o?.orderAgent, boxed: o?.queued !== true, fresh: o?.queued !== true, via: o?.via || null, why: o?.why }),
  onStop: () => stopCurrent(),
  onForceStop: () => forceStopCurrent(),
  agentCards: () => agentCards.all(),
  askFacts: () => askFacts(),
  onAsk: (ask) => askAgents(ask),
  // /btw bypasses the chat's send queue. Returning false restores the draft in the original chat.
  onSide: async ({ question, files }) => {
    try {
      const why = await views.side.ask(question, files);
      if (why === BTW_STOPPED) return true;
      if (why) toast(why, "err");
      return !why;
    } catch (e) {
      toast(`Not asked: ${errText(e)}`, "err");
      return false;
    }
  },
  // `/compaction` (the owner's words of 10-18): the compaction card, brought up now, holding the message after the word.
  onCompactionCard: ({ message, files }) => summonCompactionCard(message, files),
  // `/craft <words>` (the owner's word of 10-27): a crafter chat of its own, in this chat's folder and with its model,
  // opened at once; this chat carries on, a turn running in it or not.
  onCraft: ({ words }) => openCrafter({ words }),
  // `/rewind` and Esc Esc in an empty box: the list of your messages to go back to (the Designer's §1).
  foldQuestion: () => btwCard.fold(),
  onRewind: () => void rewindList(),
  // `/welcome` on the chat alone sends nothing either: it says where the tour runs.
  onWelcome: () => (CHAT_ONLY ? toast(TOUR_CHAT_ONLY_WORDS) : openTour()),
  onView: (v) => switchView(v),
  isFile: (word) => projectFileNamed(word),
  onAskDraft: (on) => { if (on) readAskSizes(); },
  onToast: (msg) => toast(msg),
  onOpenOverview: () => views.show("overview"),
  onLive: () => {
    widgets.paintLive();
    draftChanged();
    sayToSite();
  },
  // The draft changed, its estimate as it was: its readers alone, the live figures as they stand.
  onDraft: () => draftChanged(),
  onHeldChange: () => transcript.startChanged(),
  // A new chat's effort until one is picked in it: your defaults' (`loadNewChatMode`).
  // A new chat holding an orchestrator runs at its effort for the model shown, where it names one (`withMetaBacking`
  // applies it while no effort is picked), else at your defaults'.
  newChatCodexSpeed: () => state.newChatCodexSpeed,
  lastSpeed: (upstream) => lastReplySpeed(chatOf(state.currentId)?.turns || [], upstream),
  newChatEffort: () => heldMetaEffort(chatOf(state.currentId))?.level || state.newChatEffort,
  newChatEffortBy: () => heldMetaEffort(chatOf(state.currentId))?.by || null,
  // The controls are views of the session's settings (Facade D6): a change writes at once through the one
  // writer. A chat with no session yet holds the choice — the composer keeps it, the create call sends it.
  onSettingChange: async (path, value) => {
    const chat = chatOf(state.currentId);
    if (!chat) return;
    if (!chat.chainId) {
      // The picker's touch (D15); its "Use the default" takes the touch back, and the chip shows what the chat
      // stands on again: the held changes' mode, else "New chats start in".
      if (path === "loop.permissions") {
        chat.permTouched = value !== null;
        chat.pickedPerm = value === null ? null : String(value);
        if (value === null) showStanding(chat);
      }
      // The model picked is the chat's, as its chip shows it, so the chat shown again starts on it.
      if (path === "model.name") {
        if (value === null) {
          chat.backingTouched = false;
          const first = cardModel(activeMetaCard(chat));
          if (first) {
            chat.model = first;
            composer.setModel(first);
          }
        } else {
          chat.backingTouched = true;
          chat.model = composer.modelName() || chat.model;
        }
      }
      transcript.startChanged();
      return;
    }
    const wrote = await writeSessionSettings(chat, value === null ? { unset: [path] } : { patch: setPath(path, value) });
    if (!wrote || path !== "loop.permissions" || chatOf(state.currentId) !== chat) return;
    // A permission waits and the switch moved (HarnessV3-AtHome AH-F1): the switch is the answer — the waiting call is
    // judged again under the mode now in force. Not while a turn runs: its next call reads the mode by itself. A
    // worker's waiting call is answered by it too, the turn running or not (HarnessV3-Views V3).
    const mode = chat.view?.settings?.effective?.loop?.permissions;
    const answer = loopSwitchAnswer(chat, mode);
    if (answer) sendMessage(answer, [], "normal", { modeSwitch: true, ours: true });
    switchWorkers(mode);
    switchAgent(chat, mode);
  },
  // A model or tuning choice (HarnessV3 §15 item 92): the name and every setting it moves, as one change.
  onSettingsWrite: async (change) => {
    const chat = chatOf(state.currentId);
    if (!chat?.chainId || !await writeSessionSettings(chat, change)) return false;
    const model = change.patch?.model;
    if (model?.name && model.codexSpeed === "standard" && chatOf(state.currentId) === chat) {
      toast("This model doesn’t offer Fast. Speed set to Standard.");
    }
    return true;
  },
  onPickMeta: (card) => void pickOrchestrator(card),
  onClearMeta: () => void clearOrchestrator(),
  onOpenWorkers: () => {
    const chat = chatOf(state.currentId);
    if (chat?.chainId) views.side.openGear();
    else transcript.showWorkers();
  },
  onTakeOver: () => claimWriting("take"),
  // Whose plan the next turn spends follows the model chosen (HarnessV3-ACP AC3-6).
  onModel: (name) => {
    startMoved(name);
    accountsMoved();
  },
  onPlanDetails: () => widgets.show("account"),
  // The shown chat's turn started, ended or became known, or what it runs on moved (the owner's of 12-05).
  onRunMoved: () => runMoved(),
  // The permission switch's Forget (HarnessV3-AtHome AH-D7): the row as listed goes to the server, which dismisses a
  // remembered permission (kept, never deleted) or takes a written rule off its layer; the answer is the document after.
  onForgetRule: async (rule) => {
    const chat = sessionChat();
    if (!chat) return;
    if (followsStill()) {
      toast(readOnlyWords(), "err");
      return;
    }
    try {
      const doc = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/rules/forget`, { method: "POST", body: rule });
      applySessionView(chat, { settings: viewSettingsOf(doc) });
      toast("Forgotten — the agent asks again next time");
    } catch (e) {
      toast(errText(e), "err");
    }
  },
};
/**
 * The box's calls on a website's visitor's page: what is typed goes as a message, and its one command, where the website
 * may open the whole of Filament, is the one that asks for it.
 */
const visitorCalls = () => {
  const { getChat, toBox, onSend, onStop, onToast, onLive, onDraft, onRunMoved, onTakeOver, onView } = boxCalls;
  return { getChat, toBox, onSend, onStop, onToast, onLive, onDraft, onRunMoved, onTakeOver, onView, visitor: { commands: () => (visit?.full ? [{ command: "/full", summary: "Open the whole of Filament" }] : []) } };
};
const composer = createComposer(shell.dock, GUEST ? visitorCalls() : boxCalls);
// The chat's status capsule, first in the strip under the box: in the header it was easy to miss (the owner's word of
// 10-29).
composer.status.append(statusCapsule.el);
// Where the chat works and what its branch holds that its base lacks, under the box too (the owner's of 10-30): the
// header reads them.
composer.place.append(shell.header.place);

// The cards moved, or the ticks on them: the box's line, the model picker's Orchestrators and Custom tabs, the Agents tab's foot
// rows, and an unborn chat's Start board, which weighs the tool those ticks add.
composer.setOrchestrators(agentCards.orchestrators(), agentCards.read());
composer.setCustom(agentCards.all());
agentCards.onChange(() => {
  composer.setOrchestrators(agentCards.orchestrators(), agentCards.read());
  composer.setCustom(agentCards.all());
  composer.meter();
  paintDock();
  views.side.paint();
  packMoved();
  const chat = chatOf(state.currentId);
  if (!chat?.chainId) transcript.startChanged();
  // What its agent's card holds it to is said with its settings.
  else if (metaTagOf(chat)) void refreshSessionDoc(chat);
});
agentCards.load();

const {
  metaTagOf, activeMetaCard, activeOrchestrator, startChoiceOf, huntTask, heldMetaEffort, cardModel, pickOrchestrator,
  clearOrchestrator, packMoved, packAgain, startOnPack,
} = createOrchestrators(page);

const {
  mainNow, poolFactsOf, sideFacts, readSideSizes, sidePoolOf, writeSidePool, runsOnOf, SIDE_OFFERED, askFacts,
  askAgents, projectFileNamed, readAskSizes,
} = createAskAgents(page);
/** The shortcuts' rows: the same in every session. @type {import("./lib/subagents.js").StartRow[]} */
let sideStarts = [];

const {
  decisions, paintWatchLine, flowDock, reviewWorker, openCatchUp, mcpRecovery, catchUp, paintCrafterLine,
  paintBrowserLine, followConnectors, connectorNotice, paintCatchUp, movedChains, caughtUp, paintWorkers,
  workerAccounts,
} = createBoxLines(page);
// The agents' cards the person hid, kept by this browser per chat (E37); the chat menu brings them back. A card hidden
// is its answer seen: the Agents tab counts it no more (the owner's of 11-01). One whose agent runs again stands, and
// says so: the chat menu's count leaves it out (the Hunter's of 11-01).
const closedCards = createClosedCards(store);
chipActions.cardClosed = {
  has: (id, exchange) => closedCards.has(chatOf(state.currentId)?.chainId, id, exchange),
  close: (id, exchange) => {
    closedCards.close(chatOf(state.currentId)?.chainId, id, exchange);
    views.side.seen(id, exchange);
  },
  standing: (row, id, exchange, on) => closedCards.standing(chatOf(state.currentId)?.chainId, row, id, exchange, on),
  // Its answer reached the main agent: the card leaves the chat once, unseen still — the Agents tab keeps counting it.
  handedOn: (id, exchange) => closedCards.closeOnce(chatOf(state.currentId)?.chainId, id, exchange),
  // A finished agent's thread opened, in the Agents tab or in front beside the chat: the cards of its answers leave the
  // chat once, as one whose answer reached the main agent does, and one the chat menu brought back stays (the owner's of
  // 12-04: "when that sub agent is finished and has ended it's turn and user open's it's thread then this bar should get
  // hidden or removed from the chat"). Only a card the chat holds: the chat menu counts the cards that left it.
  openedThread: (row) => {
    const holds = (/** @type {number} */ i) => { const m = chipActions.cardMarks?.(row.id, i) || {}; return !!(m.dispatch || m.arrival); };
    if (closedCards.closeThread(chatOf(state.currentId)?.chainId, row, holds)) subagentStore.touch();
  },
};

/**
 * The permission switch's words as the answer to the loop's waiting permission (HarnessV3-AtHome AH-F1), or null: none
 * while a turn runs — its next call reads the mode by itself — nor while a coding agent is the chat's model, which
 * answers no question of the loop's. @param {any} chat @param {string} mode
 */
const loopSwitchAnswer = (chat, mode) => (chat.live || coderNameOf(chat) ? null : switchAnswer(newestOnRecord(chat.turns), mode));

const {
  answerWorker, alwaysWorker, paintDock, switchWorkers, switchAgent, answerWords, confirmOffer, keepInChat,
  answerAgent, planAgent, permitAgent, keepSecret, readingOf,
} = createAnswers(page);

// ---------------------------------------------------------------------------------------------------
// The widgets (HarnessV3 Step 4 D8): one context object, and the layout mounted into the slots the composer and the
// header offer. A widget reads the session view, the page's shared lists and the composer's live figures, and acts
// only through this object — it never fetches, and it never holds a chat of its own.
// ---------------------------------------------------------------------------------------------------
/** The open chat when its session exists — every widget action is about that session. */
const sessionChat = () => {
  const c = chatOf(state.currentId);
  return c?.chainId ? c : null;
};

const {
  plainPreview, openSetup, composePreview, onceWeighed, openOverviewAt, windowRead, previewKeyOf, memoryWord,
  changesRead, readTurnMemory,
} = createNextRequest(page);
let previewEpoch = 0;

/**
 * A line put at the top of the message box, once — `@mem load <id>` from a memory note or the Memory widget, as the
 * `/` panel puts a past chat's (composer.js `prefixLine`): nothing is sent, and a turn running now is never steered by
 * it (the bug hunt of 10-27: the press sent the command, which a running turn took as a note to its agent).
 * @param {string} line
 */
function addLine(line) {
  const draft = composer.draft();
  if (!draft.split("\n").includes(line)) composer.fill(`${line}\n${draft.replace(/^\n+/, "")}`);
  composer.focus();
}

function bustPreview() {
  previewEpoch++;
}

/** @type {import("./widgets/registry.js").WidgetContext} */
const widgetContext = {
  view: () => chatOf(state.currentId)?.view || null,
  hasSession: () => !!sessionChat(),
  knobs: () => chatOf(state.currentId)?.view?.settings?.knobs || {},
  models: () => state.models || [],
  live: () => composer.live(),
  turns: () => chatOf(state.currentId)?.turns || [],
  write: (change) => { const c = sessionChat(); if (c) writeSessionSettings(c, change); },
  setWindow: (tokens) => { const c = sessionChat(); if (c) writeSessionWindow(c, tokens); },
  command: (text) => { void sendOrQueue(text); },
  addLine: (line) => addLine(line),
  sessionRow: (id) => (state.sessions || []).find((/** @type {any} */ s) => s.id === id) || null,
  openSettings: (section) => { location.hash = routeFor("settings", { section }); },
  // The open chat's model, a new chat's too, which has one before its first message: the sheet needs no session.
  openModelPricing: (missing) => {
    if (viewOnlyPage()) return void toast(VIEW_ONLY_REFUSED, "err");
    const c = chatOf(state.currentId);
    const modelOf = () => missing?.model || composer.modelName() || c?.model || "";
    const model = modelOf();
    const at = location.hash;
    void openModelPricing({
      model,
      upstream: missing?.upstream,
      models: state.models,
      current: () => chatOf(state.currentId) === c && location.hash === at && modelOf() === model,
      toast,
      onSaved: () => void (c && refreshSessionDoc(c)),
    });
  },
  memoryEngine: () => state.memoryEngine,
  toast: (msg, kind) => toast(msg, kind),
  // Compact now… (proposal_ux D6): the card that asks, with every way and what each leaves; a press never compacts.
  summon: () => { summonCompactionCard("", []); },
  // The instant fold's offer (the owner's rules of 10-31): Fold now, between turns.
  foldNow: () => { const c = sessionChat(); if (c && !c.live) void compactNow(c, { method: "fold" }); },
  // Reset (the owner's of 12-19): a coding agent's next turn starts a fresh session from Filament's copy, between turns.
  reset: () => { const c = sessionChat(); if (c && !c.live) void resetSession(c); },
  openHow: () => openHow(),
  stopAndCompact: () => stopAndCompact(),
  resetSummaryWriter: async () => {
    const chat = sessionChat();
    if (!chat) return;
    try {
      await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/compact/reset-writer`, { method: "POST", body: {} });
      bustPreview();
      if (chat !== sessionChat()) return;
      widgets.paint();
      repaintContextHow(true);
      toast("The same model can write summaries again.");
    } catch (e) {
      toast(errText(e), "err");
    }
  },
  undoCompaction: (id) => { const c = sessionChat(); if (c) undoCompactionIn(c, Number(id)); },
  preview: () => composePreview(),
  agentWindow: () => { const c = sessionChat(); return c?.chainId ? agentWindowOf(String(c.chainId)) : null; },
  agentWindowNow: () => { const c = sessionChat(); return c?.chainId ? windowRead.get(String(c.chainId), chatState(c)) : null; },
  previewKey: () => { const c = sessionChat(); return c ? previewKeyOf(c) : ""; },
  // A turn is in the conversation: the Chat view comes first.
  scrollToTurn: (n) => {
    views.show("chat");
    return transcript.scrollToTurn(Number(n));
  },
  dryRun: () => {
    const c = sessionChat();
    if (!c) return;
    openDryRun(createInspectorCallbacks({ chainIdOf: () => c.chainId, reload: () => refreshSessionDoc(c), onToast: toast, draft: () => composer.draft() }));
  },
  subagents: {
    rows: () => subagentStore.rows(),
    // A sub-agent runs on the agent loop, or as a coding agent (HarnessV3-ACP AC6-1): every model is one it can run on.
    models: () => state.models || [],
    // While a turn runs, what it runs on (`runningModelOf`), which a sub-agent it launches runs on; else the chat's
    // setting as the composer has it.
    sessionModel: () => {
      const c = sessionChat();
      return baseModelOf(runningModelOf(c) || composer.modelName() || c?.model || "");
    },
    cache: () => subagentStore.cache(),
  },
  memory: {
    confirm: (id) => memoryWord(`/memory/items/${encodeURIComponent(String(id).replace(/^i/, ""))}`, { status: "confirmed" }),
    correct: (id, text) => memoryWord(`/memory/items/${encodeURIComponent(String(id).replace(/^i/, ""))}/correct`, { text, reason: "corrected in the harness" }),
    forget: (id) => memoryWord("/memory/forget", { id, reason: "retired in the harness" }),
    answer: (id, answer) => memoryWord(`/memory/inbox/${encodeURIComponent(id)}`, { answer }),
  },
  reading: () => readingOf(sessionChat()),
  accounts: {
    session: () => spendsAgent(),
    check: (upstream) => checkAgent(upstream),
    useResetCredit: (upstream) => useResetCredit(upstream),
    rows: () => state.accounts,
    signIn: (upstream, then) => signInTo(upstream, then),
    switchTo: (upstream) => void switchAccount(upstream),
    manage: () => { location.hash = routeFor("settings", { section: "agents" }); },
  },
  // Overview's doors (proposal_ux §4.6): each opens something; Stop is the one that acts, and it never starts or spends.
  chat: () => chatOf(state.currentId) || null,
  status: () => statusShown,
  openUsage: () => { location.hash = routeFor("settings", { section: "usage" }); },
  checklist: () => { const c = chatOf(state.currentId); return c ? planOf(c, null).plan : []; },
  openView: (id) => views.show(id),
  openPane: (id) => openPaneAt(id),
  openSetup: (id) => openSetup(id),
  stopTurn: () => { void stopCurrent(); },
  chatChanges: () => { const c = sessionChat(); return c ? changesRead.get(String(c.chainId), chatState(c)) : null; },
  mayAsk: () => mayAskOf(),
  showWidget: (id) => widgets.show(id),
  openLibrary: (page, scope) => { location.hash = routeFor("library", { page, scope: scope || "" }); },
};
const widgets = mountWidgets(composer.slots, widgetContext);
overview.attach(widgetContext, widgets.io);
widgets.add(overview);

// Find brings in what it would search: the work of turns far from the screen, then the answers of theirs and of every
// card the list carries as heads, once drawn (the store's `cardsHeard`).
const find = createFind(shell.convFrame, { root: () => shell.convFrame.querySelector(".transcript"), prepare: () => transcript.readWork().then((n) => subagentStore.cardsHeard().then((heard) => n + (heard ? 1 : 0))), reveal: (needle) => transcript.revealWork(needle), letGo: () => transcript.foldWork() });

/**
 * The command center's doors to the panes (proposal_ux §3.5, N1): each pane opened in front, a file or artifact closed
 * lately opened again, and the layout's choices other than the one in force.
 */
const paneActions = () => {
  const panes = rail.panes();
  const tools = new Set(panes.map((p) => p.id));
  return [
    // A pane whose button the chat shows is offered here while its button stands: Threads while the chat has threads.
    ...panes.filter((p) => !p.byChat || !!paneButtons?.offers(p.id)).map((p) => ({ id: `pane-${p.id}`, label: `Open pane: ${p.label}`, icon: p.icon, tone: p.tone, shortcut: PANE_KEYS[p.id], run: () => rail.openTab(p.id) })),
    ...rail.closedTabs().filter((c) => !tools.has(c.id)).map((c) => ({ id: `reopen-${c.id}`, label: `Reopen: ${c.label}`, icon: c.icon, tone: "var(--color-sys-gray)", run: () => rail.openTab(c.id) })),
    ...ARRANGES.filter((a) => a !== rail.arrange).map((a) => ({ id: `arrange-${a}`, label: `Layout: ${ARRANGE_WORDS[a].label}`, icon: ARRANGE_WORDS[a].icon, tone: "var(--color-sys-indigo)", run: () => rail.setArrange(a) })),
    ...PLACES.filter((p) => p !== rail.place).map((p) => ({ id: `place-${p}`, label: `Layout: ${PLACE_WORDS[p].label}`, icon: PLACE_WORDS[p].icon, tone: "var(--color-sys-indigo)", run: () => rail.setPlace(p) })),
  ];
};

const { commandCenter, onShortcutKey } = createCommands(page);

const {
  projectOfChat, askInChat, openHow, newChatIn, startOnTask, startWithWords, handFromSpace, reproduceIn,
} = createNewTask(page);

/**
 * What a Space's sheets offer an agent to run on — a button's second look and check, a routine's runs —, the person's
 * pick there (the owner's word of 10-31): the composer's catalogue, read as it stands.
 * @type {import("./space/model-row.js").Catalogue}
 */
const spaceModels = { models: () => state.models || [], families: () => state.families || [], accounts: () => state.accounts || [] };

/** A model's name as the picker says it ("Opus 5.5"), from the catalogue's families. @param {string} id */
const modelNameOf = (id) => {
  const at = locate(state.families, id);
  return at ? familyName(at.family) : prettyModel(id);
};
// The models a proposal card's Runs on lists, and their names, as the Space's sheet has them.
routineActions.catalogue = spaceModels;
routineActions.modelName = modelNameOf;

/**
 * What a project's Space reads and does (space/space.js): the project, its chats as the left bar knows them, the ways out.
 * The model its agents run on, as its page last read it (`runsOn`, the owner's of 11-04): every chat it starts starts on
 * it — its effort stays the composer's, as for any new chat; what runs by itself runs at the Space's.
 */
const spaceCallbacks = () => {
  /** @type {string | null} */
  let model = null;
  return /** @type {import("./space/space.js").SpaceCallbacks} */ ({
  // A model that cannot run now — a plan used up — is no model to start a chat on: the composer's stands then.
  runsOn: (on) => { model = on?.model && !on.problem ? on.model : null; },
  project: (id) => {
    const p = (state.projects || []).find((/** @type {any} */ x) => String(x.id) === id);
    return p ? { id: String(p.id), name: String(p.name || p.cwd || p.id), cwd: String(p.cwd || "") } : null;
  },
  look: {
    chat: (id) => {
      const s = (state.sessions || []).find((/** @type {any} */ x) => x.id === id);
      return s ? { title: String(s.title || s.preview || ""), when: rowMoment(s), line: String(s.state || s.preview || "") } : null;
    },
    now: (id) => sidebar.nowOf(id),
    failed: (id) => !!state.erroredChains?.has(id),
    modelName: modelNameOf,
  },
  // A Space of your own that shows projects (A7): Project…'s lists, a shown project's chats that ask you, its Space.
  projects: () => (state.projects || []).map((/** @type {any} */ p) => ({ id: String(p.id), name: String(p.name || p.cwd || p.id), cwd: String(p.cwd || "") })),
  ownSpaces: () => sidebar.ownSpaces(),
  asking: (project) => sidebar.nowGroups().needs.filter((r) => (state.sessions || []).find((/** @type {any} */ s) => s.id === r.chain)?.project === project),
  openRow: (r) => sidebar.openNow(r),
  openSpace: (id, tab) => { location.hash = routeFor("space", { id, tab }); },
  openChat: (id) => openChain(id),
  newChat: (cwd, lane) => newChatIn(cwd, lane, model),
  startOn: (project, task, cwd) => startOnTask(project, task, cwd, null, model),
  startWith: (cwd, words, lane) => startWithWords(cwd, words, lane, null, model),
  handOff: (from, cwd, words, task) => void handFromSpace(from, cwd, words, task, model),
  reproduce: (cwd, report) => reproduceIn(cwd, report, model),
  askChat: (chain, words, task) => askInChat(chain, words, task),
  openArtifact: (name) => { location.hash = routeFor("artifact", { id: name }); },
  catalogue: spaceModels,
  // A dashboard's page in its Space's tab: what it asks an agent is the Space page's to do (`more.ask`: its sheet, a run
  // here, or the Start — the owner's of 11-04); its failure's Tell the agent fills the Start in the Space's own folder,
  // where the app lives — a Space of your own asks nowhere else (the owner's of 11-04: Summarize opened a chat that
  // was not the Space's).
  dashboardFrame: (name, title, cwd, onAct, _from, more = {}) => {
    const tell = (/** @type {string} */ text) => startWithWords(cwd, text, false, null, model);
    const ask = more.ask || tell;
    // An app's page is the agent's own code: it never asks Filament to fill the screen (AFC-114) — a game fills it
    // itself, on the person's press, as its frame lets it —, and may stop its running button. A broken version offers
    // the one before it.
    const frame = artifactFrame(name, { title, onTell: tell, onAsk: ask, mayFill: () => !more.app, within: "space", onAct, onStop: more.onStop, app: more.app, back: more.back });
    return { el: frame.el, setTitle: frame.setTitle, again: () => frame.showVersion(null), version: (v) => frame.showVersion(v), repaint: frame.repaint };
  },
  // Project settings (§4.16): the page opens with the project chosen in its Applies to.
  projectSettings: (id, section) => {
    holdJump({ section, start: `project:${id}` });
    location.hash = routeFor("settings", { section });
  },
  onMoved: () => {
    headerModule.refreshGit();
    sidebar.placesMoved();
    askOpenAgain();
  },
  onClose: () => { location.hash = backTo(); },
  // Settings › Space, where every Space's defaults are (the owner's of 11-04).
  spaceDefaults: () => { location.hash = routeFor("settings", { section: "space" }); },
  });
};

/** Pick a folder natively and start a chat in it: Ctrl+O, and the empty left bar's Open folder…. */
function openFolder() {
  // A view-only device's page starts no chat, nor lists this machine's folders for one (p4-view-ui).
  if (viewOnlyPage()) return;
  pickProjectFolder().then((p) => { if (p) void leaving(() => { pushNextAddress = true; newChat({ cwd: p }); leaveScreen(); }); }).catch(() => {});
}

/**
 * A new chat, shown: the left bar's New chat, Ctrl+N and Ctrl+K's — a full-frame screen goes for it, once a page that
 * holds unsaved work lets go (`leaving`; the review of 12-10: Ctrl+N made a chat unseen under the screen) —, its message
 * box taking the keys, so what is typed next is its first message.
 */
function newChatHere() {
  void leaving(() => { pushNextAddress = true; newChat(); leaveScreen(); composer.focus(); });
}

/** Alt+N (proposal_ux §4.1): the newest thing that needs you, opened — the chat, or its thread. */
function openNextNeeds() {
  if (!sidebar.openNext()) toast("Nothing needs you now");
}

/** Another machine's chat shown in place beside the left bar, through the desktop app (lib/desk-guest.js): made once the bar is. @type {ReturnType<typeof createDeskGuest> | null} */
let deskGuest = null;
/**
 * A chat of another machine's opened on its whole page (the app's `openOn`); one the app would not open — that machine
 * gone from the window since the list was drawn — said, not left a press that did nothing.
 * @param {string} machine @param {string} route @param {string} [name]  its name as the press read it
 */
function openWholeOn(machine, route, name = "That machine") {
  const app = /** @type {any} */ (globalThis).filamentApp;
  if (typeof app?.openOn !== "function") return;
  void Promise.resolve(app.openOn(machine, route)).then(
    (ok) => void (ok === false && toast(`${name} is not in this window now: its chat did not open`, "err")),
    () => {},
  );
}
// The app's Add sheet's Set it up over SSH: this page's setup sheet, the host typed there in its field (ssh-setup.js).
/** @type {any} */ (globalThis).filamentApp?.onSshSetup?.((/** @type {{ alias: string }} */ p) => void openSshSetup({ alias: p.alias }));
/** What Filament comes to find the person about: said as it comes, and standing in Settings until dismissed. */
const alertKeeper = createAlerts({ api, bus: onBus, toast, open: (section) => { location.hash = routeFor("settings", { section }); } });
const sidebar = createSidebar(shell.sidebarHost, {
  alerts: alertKeeper,
  coming: {
    of: (machine, chain) => {
      const move = comingOf(movesNow.values(), machine, chain);
      return move && { words: comingWords(move), card: moveCardOf(move), pressed: movesPressed.has(move.transfer) };
    },
    key: () => comingKey(),
    take: (machine, chain) => void takeHere(machine, chain),
    act: (machine, chain, act) => void moveAct(act, comingOf(movesNow.values(), machine, chain)),
  },
  // Another machine's chat opened from the bar: shown in place beside it where the app and that machine can, else on
  // that machine's whole page.
  openThere: (m, route) => void leaving(() => {
    // A full-frame screen goes for it, as for a chat of this computer's (`onSelectChat`).
    leaveScreen();
    if (deskGuest) void deskGuest.open(m, route);
    else openWholeOn(m.id, route, m.name);
  }),
  // A click here that opens a task leaves a full-frame screen (Settings, a control room) for it — and opens on its Chat,
  // whatever tab it was left on (the owner's words of 10-29: "every click should open the chat tab"); an address that
  // names a view, Back and Forward keep theirs. A page that holds unsaved work is asked first (`leaving`): Keep editing
  // leaves the chat under it as it was.
  // A view-only device's page offers no New chat (`paintViewOnly`), and starts none.
  onNew: () => { if (!viewOnlyPage()) newChatHere(); },
  // Its unread mark goes with the open (`markRead`), in one write.
  // Compact, a chat chosen here is the page shown next (lib/narrow-nav.js `toChat`).
  onOpen: (s) => void leaving(() => {
    openSession(s, { push: true, view: "chat" });
    leaveScreen();
  }),
  onSelectChat: (id) => void leaving(() => { selectChat(id, { view: "chat" }); leaveScreen(); }),
  // A row's menu's items that need its chat shown (lib/chat-menu.js): the chat opened as a press on its row opens it,
  // then the header's own hand.
  openActs: (id) => {
    const row = (state.sessions || []).find((/** @type {any} */ x) => x.id === id);
    /** @param {() => unknown} act */
    const shown = (act) => void leaving(async () => {
      if (!row) return;
      await openSession(row, { push: true, view: "chat" });
      leaveScreen();
      if (chatOf(state.currentId)?.chainId === id) await act();
    });
    return {
      worktree: () => shown(() => { const c = chatOf(state.currentId); if (c) openMoveSheet(c); }),
      ...(row ? { moveOn: () => openMoveOn({ id, title: String(row.title || row.preview || ""), model: baseModelOf(row.model || ""), live: state.runningChains.has(id) }) } : {}),
      ...elsewhereActs(id, () => { moveFollow.stays(); shown(() => {}); }),
      watch: { can: watchableOf(chatByChain(id) || { chainId: id, cwd: row?.cwd }), run: () => shown(() => watchAsk()) },
      hidden: { n: closedCards.count(id), show: () => shown(() => { if (closedCards.reopen(id)) subagentStore.touch(); }) },
    };
  },
  // The list was read and drawn (`load`): what of the page reads the list follows — the bar itself is not drawn again.
  onChanged: () => {
    paintImportedFrom(chatOf(state.currentId));
    for (const look of [...listWaits]) look();
    paintFromAgents(chatOf(state.currentId));
    paintCrafterLine();
    drawLeaf();
    // A chat that moved while the window was away is said by the list to be there only now.
    moveFollow.look();
  },
  onReveal: () => shell.setSidebar(true),
  onHide: () => shell.setSidebar(false),
  // A chat deleted takes the page's chat on it; the Changes pane on screen reads again without it.
  onDeleted: (id) => { leaveDeleted(id); chatDeleted(id); },
  movePending: (id) => {
    const c = chatByChain(id);
    return !!(c?.live || c?.waiting || wstore.read(id) || (c?.queue ? c.queue.items.length : kept.has(id)));
  },
  onProjectMove: (r) => refreshMoved([r.id]),
  // A run began or ended, a turn's holder came or went: the views paint again — the Plan tab draws the agent's own task
  // paused once its turn has ended (state.js `atWork`).
  onAtWork: () => { views.pulse(); paintCrafterLine(); paintBrowserLine(); paintAgents(); },
  // A machine came back, or went: the bar of a chat that moved there says so.
  onDesk: () => {
    const chat = chatOf(state.currentId);
    if (chat?.away) paintAway(chat);
    moveFollow.look();
  },
  onSilent: (chain) => moveFollow.asked(chain),
  // Another machine's chat deleted from the bar: it is shown in place no more.
  onDeletedThere: (machine, chain) => {
    const on = deskGuest?.showing();
    if (on?.machine === machine && on.chain === chain) deskGuest?.close();
  },
  // Now's rows moved — a thread waits for you, works or rests —: the Threads button and pane follow them.
  onNow: () => threadsSoon(),
  // Inside an IDE, what needs you in its project marks the IDE's tool window (lib/host-profile.js `attentionInHost`).
  onCount: (needs) => attentionInHost(needs),
  // The Plan's Still open card reads the chat's commands as they stand (views/plan.js `askedFor`).
  onCommands: () => { const c = chatOf(state.currentId); if (c) paintStatus(c); views.pulse(); },
  onComeBacks: () => { const c = chatOf(state.currentId); if (c) paintStatus(c); },
  onStretch: (chain) => { const c = chatOf(state.currentId); if (c && (chain == null || String(c.chainId) === chain)) paintStatus(c); },
  // Which projects have a Space moved: the Start's line on its folder's, said again.
  onSpaces: () => transcript.refreshSpace(),
  onToast: (msg, kind) => toast(msg, kind),
  onAddProject: () => addProjectDialog(),
  // A row's Fork… forks the session at its last turn; the transcript's per-turn fork picks the turn.
  onForkSession: (s) => void leaving(async () => {
    const was = state.currentId;
    await forkSessionRow(s);
    if (state.currentId !== was) leaveScreen();
  }),
  // A fresh task that receives the session as memory material on its first turn (the row itself opens it in place).
  onLoadSession: (s) => void leaving(() => { loadIntoNewTask(s); leaveScreen(); }),
  // A thread a row of Now names: its chat, the thread in its tile beside it — over the chat where the window has no room
  // for the panes —, not the Agents tab (the owner's of 12-07: "clicking any sub agent from the left side bar should
  // open that sub agent on the right side instead of opening the Agents page"). Its tile belongs to the chat just shown
  // (`selectChat` hands the rail its chat at once), and draws the thread once the agents' list is that chat's.
  onOpenThread: (s, id) => void leaving(() => {
    openSession(s, { push: true, view: "chat" });
    rail.openTab(threadTabId(id));
    leaveScreen();
  }),
  onOpenFolder: () => openFolder(),
  viewOnly: () => viewOnlyPage(),
  // The welcome tour's card at the bar's foot (the owner's of 12-05): asked until Don't show again, on a page the tour
  // opens on (`openTour`'s own).
  // A machine overloaded: its chat's Move… (`moveOff`).
  overload: {
    name: () => viewerHost || "This computer",
    elsewhere: async () => sidebar.deskEvery().length > 0 || (await moveOn.places()).length > 0,
    move: (machine, chain) => void moveOff(machine, chain),
  },
  tour: { shows: () => tours() && tourCardShows(state.config), open: () => openTour(), letGo: () => tourCardOff() },
  // What each update's move moved, said once (lib/moved-notice.js `MOVED_NOTICES`), on a page whose Don't show again
  // writes: a view-only device's page shows none, as it shows no tour card.
  moved: MOVED_NOTICES.map((kind) => ({
    kind,
    lines: () => (tours() ? movedLines(state.config, kind.key) : []),
    open: () => { location.hash = kind.route; },
    letGo: () => movedCardOff(kind.key),
  })),
  // The chats whose message a card stopped: Now lists each as needing you (the owner's of 11-01).
  askedChats: () => askedChats(),
  compactingChats: () => compactingChats(),
  onSearch: () => commandCenter.open(),
  onSettings: () => { location.hash = routeFor("settings"); },
  // The Library (proposal_ux §4.1, V4): its pages are Settings' and the Artifacts page until phase 7 gives them theirs.
  onLibrary: (page) => { location.hash = page === "artifacts" ? routeFor("artifacts") : routeFor("library", { page }); },
  // A project's Space (proposal_ux §4.14): its row under the project, or its menu; an app's row under it, that app.
  onSpace: (id, tab) => { location.hash = routeFor("space", { id, tab }); },
  // Its folders and worktrees (the project's menu): on its Space's page, Places open — a project with no Space has them too.
  // Its page on screen, an app's too, the sheet opens over it and the address stays: a new one would close the sheet.
  onSpacePlaces: (id) => {
    placesFirst(id);
    const at = parseRoute(location.hash);
    if (at.kind !== "space" || at.id !== id) location.hash = routeFor("space", { id });
  },
  // Your Space (HarnessV4_Space_Plan S5b): its row at the bar's top, once a Space is extended.
  onYourSpace: () => { location.hash = routeFor("your-space"); },
  // Accounts & limits' row: a bar per coding agent's account and how many can run now (ui-limits).
  limits: accountKeeper,
  // A project was deleted: the recents and the header chip stop pointing at its folder, so the next New task
  // cannot land on the ghost (the empty-state chooser revalidates what it lists on open, for deletions made elsewhere).
  onProjectGone: (cwd) => {
    const gone = String(cwd || "").trim();
    if (!gone) return;
    forgetFolder(gone);
    if (folderIn.value.trim() === gone) setChooserFolder("");
  },
}, shell.collapsedRail);
spaceForFolder = (cwd) => sidebar.spaceFor(cwd);
// Inside an IDE that shows the project's files (lib/host-profile.js), kept in step with the agents' work in that project
// (lib/host-sync.js): a Local History label as a turn starts, what changed on disk taken in while it runs and as it ends.
if (HOST.has("files")) {
  const hostSync = createHostSync({
    inProject: (chain) => sidebar.inScopeChat(chain),
    title: (chain) => sidebar.chatNow(chain).title,
    call: (op, args) => hostCall(op, args),
  });
  onBus((msg) => hostSync.heard(msg));
}
// This computer's page in the desktop app: another machine's chat shows in place over the column beside the bar (the
// remote desk of 11-22); the bar marks its row, and a key of the bar's pressed in it is run here.
if (!ALONE && !POPPED) {
  const machines = /** @type {any} */ (globalThis).filamentMachines;
  deskGuest = createDeskGuest({
    bridge: machines,
    stage: shell.contentCol,
    openWhole: (machine, route, name) => openWholeOn(machine, route, name),
    onMoved: (g) => sidebar.showingThere(g),
    onShown: (s) => shell.setGuest(s),
    say: (words) => toast(words),
  });
  machines?.onKey?.((/** @type {string} */ id) => {
    if (!DESK_KEYS.includes(id)) return;
    onShortcutKey(null, id);
    deskGuest?.handed();
  });
  // Continue here… in the chat's own menu there: asked about on this page, one thing at a time.
  machines?.onContinue?.((/** @type {{ machine: string, chain: string }} */ c) => {
    if (!document.querySelector(".zc-dialog-overlay")) void takeHere(c.machine, c.chain);
  });
}
// The chat's crumb stands in the sidebar's top row while the sidebar shows (the owner's of 11-01).
shell.setCrumbSlot(sidebar.crumbSlot);

/** Show or hide panes (Ctrl+Alt+B): one press shows panes the window's room hid, as it shows hidden ones. */
function togglePane() {
  rail.setOpen(!rail.shown);
}

/**
 * Float or dock the panes (Ctrl+Alt+F): docked, they go over the chat; floating, they dock beside it — on Auto where the
 * chat keeps its room there, else Beside — or the toast says the window is too narrow for that.
 */
function floatOrDock() {
  if (!rail.floating) {
    rail.setPlace("over");
    return;
  }
  for (const where of /** @type {const} */ (["auto", "beside"])) {
    rail.setPlace(where);
    if (!rail.floating) return;
  }
  toast("The window is too narrow to dock the panes beside the chat");
}

/**
 * The focus key (F6, proposal_ux §4.5): the focus moves on from the part of the window holding it — the sidebar, the
 * open tab, each pane shown in turn — and Shift+F6 back. A part takes it on itself, or on the message box in Chat.
 * @param {number} dir
 */
function moveFocus(dir) {
  const stops = /** @type {HTMLElement[]} */ ([shell.sidebarOpen ? shell.sidebarHost : null, shell.convFrame, ...rail.tiles()].filter((x) => !!x));
  const n = stops.length;
  const at = stops.findIndex((el) => el.contains(document.activeElement));
  const next = stops[at < 0 ? (dir > 0 ? 0 : n - 1) : (at + dir + n) % n];
  if (next === shell.convFrame && viewOf(chatOf(state.currentId)) === "chat") {
    composer.focus();
    return;
  }
  if (!next.hasAttribute("tabindex")) next.setAttribute("tabindex", "-1");
  next.focus();
}

/** Find in the task: the words are the conversation's, so the Chat view comes first. */
function findInTask() {
  views.show("chat");
  find.open();
}

/** The sidebar's Add-project: name a folder as a project in the archive — it is a project before any task lands under it. */
function addProjectDialog() {
  const input = h("input", { class: "zc-input", type: "text", placeholder: pathExample(state.platform), spellcheck: "false" });
  const browse = h("button", { class: "ghost sm", type: "button" }, "Browse…");
  const dirs = h("div", { class: "browse-dirs hidden" });
  // The OS dialog first. A cancel stops there; only a dialog that could not open falls back to the inline browser.
  browse.addEventListener("click", () => void browseFolder(input, dirs, (m) => toast(m, "err")));
  const commit = async (d) => {
    const p = input.value.trim();
    if (!p) { input.focus(); return; }
    try {
      // The server checks the folder exists (a typo must not become a project) and answers with the row.
      const row = await api("/memory/projects", { method: "POST", body: { cwd: p } });
      rememberFolder(row?.cwd || p);
      d.close();
      sidebar.load();
      toast(`Project added: ${row?.name || p}`);
    } catch (e) {
      toast(errText(e), "err");
      input.focus();
    }
  };
  const d = dialog({
    title: "Add project",
    description: "The folder appears in Projects; its chats show under it as they happen.",
    body: h("div", { class: "flex flex-col gap-2" }, input, browse, dirs),
    actions: [
      { label: "Cancel", variant: "outline", onClick: () => d.close() },
      { label: "Add", onClick: () => commit(d) },
    ],
  });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(d); } });
  input.focus();
}

/** The first send of a task with no project: the picker modal (recent projects and folders, a path, Browse — the OS
 *  dialog, else the folder list). Resolves with the chosen cwd, or null when dismissed — the composer then restores what
 *  was typed. */
function pickProjectFolder() {
  return new Promise((resolve) => {
    // Resolve BEFORE close(): the dialog's own onClose also resolves, and a close-then-resolve order let its
    // null win the race and drop the pick (the send restored what was typed instead of continuing).
    const done = (/** @type {string | null} */ p) => { resolve(p); try { d.close(); } catch {} };
    const input = h("input", { class: "zc-input", type: "text", placeholder: pathExample(state.platform), spellcheck: "false" });
    const recent = h("div", { class: "pick-recent" });
    // The known projects and the folders this browser remembers, deduped — one click instead of a path.
    api("/memory/projects").then((p) => {
      const cwds = [...new Set([
        ...(p?.projects || []).filter((/** @type {any} */ x) => !x.archived).map((/** @type {any} */ x) => String(x.cwd || "")).filter(Boolean),
        ...recentFolders(),
      ])].slice(0, 8);
      if (!cwds.length) return;
      recent.replaceChildren(h("div", { class: "muted small" }, "Recent"), ...cwds.map((c) =>
        h("button", { class: "ghost sm pick-recent-row", type: "button", title: c, onclick: () => done(c) }, c)));
    }).catch(() => {});
    const browse = h("button", { class: "ghost sm", type: "button" }, "Browse…");
    const dirs = h("div", { class: "browse-dirs hidden" });
    // The OS dialog first; where it cannot open — a server with none, another machine's page — the list in the page.
    browse.addEventListener("click", () => void browseFolder(input, dirs, (m) => toast(m, "err")));
    const commit = () => { const p = input.value.trim(); if (!p) { input.focus(); return; } done(p); };
    const d = dialog({
      title: "This chat needs a project folder",
      description: "Chats run under a project: pick a recent one, browse for a folder, or paste a path.",
      body: h("div", { class: "flex flex-col gap-2" }, input, browse, dirs, recent),
      actions: [
        { label: "Cancel", variant: "outline", onClick: () => done(null) },
        { label: "Use this folder", onClick: commit },
      ],
      onClose: () => resolve(null),
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } });
    input.focus();
  });
}

const { forkSessionRow, hydrate } = createHydrate(page);

const {
  keptOfTurn, paintMeter, measureNow, settleSpeed, meterHears, browserHears, measureReply, meterFollows, paintSpeed,
} = createMeter(page);

const { refreshMoved, resyncHolder } = createHeard(page);

const {
  roomMade, compactingBetween, roomNotMade, switchNowOf, noteCompacting, moveHolder, switchHeard, readSwitch,
  paintCompacting, movingBetween, opensElsewhere, syncCompacting,
} = createSwitches(page);

/**
 * A card's side model for this once (the compaction card's, a switch's): any model, a coding agent's among them, each
 * under its own source. @param {(name: string) => void} onPick
 */
function writerPickerFor(onPick) {
  const sel = createModelSelect({ onChange: onPick });
  sel.setModels(state.models || []);
  return { el: sel.el, set: (/** @type {string} */ name) => sel.set(name), lock: (/** @type {string | null} */ why) => sel.setLocked(why) };
}

const {
  reloadSession, runAgentOf, readOnlyNow, takeBackSteer, claimWriting, followsStill, readOnlyWords, followLiveTurn,
  catchUpOnShow, followElsewhere, liveRun, paintStop, paintWriting, agentUnheard, runKnown, cursorOf, runLookup,
  sayEnded, endWord,
} = createFollow(page);

// Which tab writes the open session (HarnessV3-FixRound decision 22). The server keeps one writing tab per session;
// this page asks for the session it shows and paints the answer — the composer says where it is open, this computer's
// other window or another machine by its name. The writing follows the person (the owner's of 11-14: his PC's chat
// open in his MacBook's window too, "the Take Over button above the composer keeps hopping around on both machines"):
// what the person types, sends or presses here takes it over (lib/tab.js `acting`), and a session another window let
// go is free — nobody's until a window shows it or the person writes in one, so a window nobody uses never takes it. The
// page asks when it shows another session (or none), when its session is born, and when its events stream (re)opens
// (the server let go of whatever it wrote when the stream closed: a window that wrote it asks for it again, any other
// only asks who writes it); and a write of its own refused, it asks who writes it.
/** The server's last answer: the session this tab asked about, the tab that writes it and where that one is, and whether it is this one. */
let writing = { chainId: /** @type {string | null} */ (null), you: true, writer: /** @type {string | null} */ (null), where: /** @type {any} */ (null) };

const { refreshSessionDoc, writeSessionSettings, writeSessionWindow, armSessionView } = createSessionSettings(page);

const {
  compactSession, compactNow, steerCompact, undoCompactionIn, resetSession, compactionUndone, placeCompaction,
  placeCopy, undoOnlyOn,
} = createCompact(page);

const {
  openMoveSheet, openMoveOn, moverOf, elsewhereActs, moveOn, sameMachine, moveHeard, moveBackIn, showStanding,
  takeable, takeHere, movesNow, movesPressed, comingKey, moveAct, moveFollow, listWaits, moveOff, seenIn, seenLine,
  paintMove, readBrings, brings, dayClock, moveWith, machineToAsk, bringAct, openBringBack, seenMoved, continueChat,
  actOn,
} = createMoves(page);

const { newChat, newChatModel, setChooserFolder, effortSaid, ensureSession, loadNewChatMode } = createNewChat(page);

const { markRead, drawChat, openSession, selectChat, loadIntoNewTask } = createOpenSession(page);

const {
  paintThreadHead, linkedOf, paintThreads, setTitle, paintImportedFrom, paintFromAgents, paintAway, thereHeard,
  paintStandIn,
} = createStandIns(page);

// ---------------------------------------------------------------------------------------------------
// The turn's conductor
// ---------------------------------------------------------------------------------------------------
/**
 * A model id minus its effort lane, kept whole when the trailing `-max` is the model's own name (`qwen-max`):
 * judged against the catalogue, so a remembered default never names a model that does not exist.
 * @param {string} id
 */
function baseModelOf(id) {
  const stripped = String(id || "").replace(/-(low|medium|high|xhigh|max)$/, "");
  if (stripped === id) return id;
  const known = (/** @type {any} */ x) => state.models.some((/** @type {any} */ m) => (m?.id ?? m) === x);
  return known(id) && !known(stripped) ? id : stripped;
}

const {
  noRefusal, refuserOf, refuse, readySession, wstore, kept, armWaiting, keepQueues, readyAway,
} = createWaiting(page);

const {
  sendMessage, codingAgentModel, queueNext, queueOf, drainElsewhere, steerPost, nowIn, requeueHeld, endedElsewhere,
  deliverHeld,
} = createSend(page);

const { stopCurrent, forceStopCurrent, openCrafter, stopAndCompact, goToCrafter } = createStop(page);

const { forkHere, chatTitle, forkModal, rewindConfirm, undoRewindIn, openFork, rewindList } = createRewind(page);

// ---------------------------------------------------------------------------------------------------
// The status panel
// ---------------------------------------------------------------------------------------------------
/** The status's model, drawn in the capsule and the floating panel: the plan the Plan tab counts (`planOf`: the live
 *  turn's, or after it the newest turn's that ran), the goal from the session's truth, the session's sub-agents from
 *  the store. The views paint it with their badges (`onPainted`), so a turn this page follows, one that ended and one
 *  read after a reload move it as they move the tab. Its coding agent's own tasks while they run, under that agent's
 *  name (HarnessV4_Tasks U1). The capsule's words read what the turn does now (`turnNow`), the compaction running and
 *  when the running turn reached its coding agent.
 *  @param {any} chat */
/** The open chat's status as last painted, which Overview's This turn reads. @type {import("./conversation/status-panel.js").StatusModel | null} */
let statusShown = null;

const { paintStatus, goalAction, holdGoalNow, refreshStatus, storesFollow, loadTerminals } = createStatus(page);

// ---------------------------------------------------------------------------------------------------
// The hash router: `#/` a new task, `#/task/<chainId>` a session, `#/task/<chainId>/plan` its Plan view. The address
// is the restore: a reload reopens the hashed task on its view. Settings and the control room render the conversation
// until their screens exist.
// ---------------------------------------------------------------------------------------------------
/** The address a chat owns: its chain and view once archived, else home. A user-driven open pushes a history
 * entry (the back button returns to the previous task); internal churn — a switch of view among it — replaces.
 * @param {any} chat */
let pushNextAddress = false;

const {
  leaveScreen, backTo, intoBox, openChain, chatByChain, syncAddress, wordsThere, leaveDeleted, applyRoute,
} = createRouter(page);

/** Whether the start has read the page's lists and applied its first address (`boot`). */
let booted = false;

// A new route is a new page: what floated over the old one (a widget's popover, a menu, a sheet) goes with it — a
// shortcut to Settings left the memory popover open over it (M6-7). A page that holds unsaved work (a SKILL.md being
// written) asks first, and stays while it is asked (lib/leave-guard.js); so does the window's close or reload.
window.addEventListener("hashchange", (e) => {
  if (!routeMayApply(e)) return;
  closeOverlays();
  const route = parseRoute(location.hash);
  // A new chat in a folder, asked while the page starts (the desktop app sends its page there as it opens it), waits
  // for the projects that say whether the folder is one; one whose folder is picked with Open folder, for the state
  // that says whether this page starts any: the start applies the address it then finds.
  if (!booted && route.kind === "home" && (route.folder || route.openFolder)) return;
  applyRoute(route);
});
window.addEventListener("beforeunload", (e) => {
  if (!leaveHeld()) return;
  e.preventDefault();
  // Older browsers ask only where it is set.
  e.returnValue = "";
});
// A tagged chat's link, wherever it shows — the box, a bubble, a reply — opens the chat, or says it is no longer kept.
chatLinks(document, { reviewMove: sidebar.reviewMove, continueChat: (ref) => void continueChat(ref) });

/**
 * The device /api/state says this page is (the owner's remote Filament of 11-06), wherever /state is read: read from
 * another machine, no dialog, file manager or editor is asked of the machine Filament runs on as if it were yours
 * (lib/api.js `remotePage`); a view-only device's page offers nothing that writes (p4-view-ui), painted as it is first
 * heard and wherever it changes. @param {any} st
 */
function heardDevice(st) {
  setRemotePage(st.viewer === "remote" || st.viewer === "guest");
  const was = viewOnlyPage();
  device = st.device || null;
  viewerHost = device?.scope === "view" || device?.scope === "full" ? st.machine?.name || "this machine" : "";
  if (!deviceHeard || viewOnlyPage() !== was) paintViewOnly();
  deviceHeard = true;
  heardVisit(st);
}
/** /api/state has said what this page is. */
let deviceHeard = false;

/**
 * The page as /api/state said it (p4-view-ui): on a view-only device's, the box reads only and sends nothing, the left
 * bar offers no New chat, a new chat's page says it starts none in place of the chooser and the Start, the Terminal
 * pane that it opens none, and the Browser pane that it shows none of the chat's browser; every press in or beside the
 * open chat that acts on it — a reply's Fork and Retry, a message's Rewind, a Stop, a Cancel, an Apply, an answer —
 * carries `data-writes`, which the page's `view-only` class hides (harness.css), live as the scope changes, nothing
 * drawn again for it; the welcome tour opens on none. A full device's and this computer's are as they were. A window
 * that follows the chat while another writes it offers them all: its press takes the chat over (lib/tab.js).
 */
function paintViewOnly() {
  const on = viewOnlyPage();
  document.documentElement.classList.toggle("view-only", on);
  // The page's client asks no write of the server: what a door left standing would ask is refused in the page's words.
  setViewOnlyApi(on);
  composer.setViewOnly(on);
  followConnectors();
  // What waits for an answer over the box is answered from a page that may: none stands on this one.
  decisions.el.style.display = on ? "none" : "";
  flowDock.el.style.display = on ? "none" : "";
  setTerminalsViewOnly(on);
  setBrowserViewOnly(on);
  for (const b of Array.from(document.querySelectorAll(".sess-new, .rail-new"))) b.classList.toggle("hidden", on);
  // The left bar's Add project and the Spaces' +, and its Open folder… and New Space… while it has no chat to list.
  sidebar.draw();
  transcript.refreshFolder();
}

// ---------------------------------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------------------------------
/**
 * A page Filament loaded again because its process went says so, once (lib/crash-notice.js): its words come off the
 * address at once, so a reload of its own says nothing, and are said as the person is next at the window — its first
 * key or pointer — for `CRASH_NOTICE_MS`, so a window that went down unattended still says it when they come back. The
 * chat the load left out is offered back.
 */
function sayCrash() {
  const crashed = crashNoticeOf(location.search);
  if (!crashed) return;
  history.replaceState(history.state, "", addressWithoutCrash(location.href));
  const heard = new AbortController();
  const say = () => {
    heard.abort();
    const away = crashed.away;
    noticeToast(crashed.words, "err", { ms: CRASH_NOTICE_MS, ...(away ? { action: { label: "Open that chat", onClick: () => void (location.hash = routeFor("task", { id: away })) } } : {}) });
  };
  for (const type of ["pointerdown", "pointermove", "keydown"]) addEventListener(type, say, { capture: true, signal: heard.signal });
}

async function boot() {
  sayCrash();
  stillWhileHidden();
  watchTheme();
  startMarkClock();
  // A link to an artifact of this machine's, wherever it is pressed, opens under this page's pass where it needs one.
  passArtifactLinks(document);
  void artifactsPlaced();
  folderIn.value = "";
  folderIn.addEventListener("input", drawLeaf);
  folderIn.addEventListener("change", () => { drawLeaf(); transcript.refreshFolder(); const c = chatOf(state.currentId); if (c) { c.gitAt = 0; refreshStatus(c); } });
  drawLeaf();
  const model = startModel(state.models);
  if (model) pageSets(model);
  // The sessions list paints first and never waits for the rest: a cold model discovery across every upstream took
  // four seconds on the owner's machine (HarnessV2 F16) and the sidebar used to sit behind it. The models land in
  // the composer whenever they arrive; the state and the spend pill likewise.
  const sessionsReady = sidebar.load();
  /** @param {any} st */
  const tookState = (st) => {
    state.config = st.config || {};
    state.platform = String(st.platform || "");
    state.pack = st.pack || null;
    heardDevice(st);
    configMoved();
    // "New chats start on" is the data folder's (state.js): the chat the page opened on, unborn and its model the
    // page's own pick since, starts on it once the configuration says it; a browser's own choice from before is let go
    // where the data folder names one.
    pickStart();
    letGoOwnNewChatModel();
    packMoved();
    if (!POPPED && !ALONE) showView(settledView(state.config?.ui?.view));
    return st;
  };
  /**
   * /api/state read again after a read that failed, a second and then twice as long each time to half a minute, until
   * it lands: until then the page does not know whether it is a view-only device's (the review of p4-view-ui). One the
   * server refuses is asked no more. @param {number} ms
   */
  const stateAgain = (ms) =>
    void setTimeout(() => void api("/state").then(tookState, (/** @type {any} */ e) => {
      const status = Number(e?.status) || 0;
      if (!(status >= 400 && status < 500)) stateAgain(Math.min(ms * 2, 30_000));
    }), ms);
  const stateReady = api("/state")
    .then(tookState)
    .catch(() => stateAgain(1000));
  // The picker's tab labels are the upstream's name as Settings spells it (SpaceX), not its id — two that share a
  // name with their ids beside it (`sourceNames`). The rows are objects kept by reference, so this can run before or
  // after the list lands — the menu reads them live.
  const nameModels = () => {
    const names = sourceNames(state.config?.upstreams);
    for (const m of state.models) if (m?.upstream && names.has(m.upstream)) m.upstreamName = names.get(m.upstream);
  };
  // Another machine's models this Filament keeps (the remote-agents plan's m-ui): the picker's tab for each, before its
  // listing has a model too, from the configuration — which, like the names, can land before or after the list — and
  // what the list said of each listing.
  /** @type {Record<string, any>} */
  let listings = {};
  const nameMachines = () => composer.setMachines(machinesOf(state.config?.upstreams, listings));
  // The catalogue and the families the picker offers (what each model can do, as Settings › Providers tuned it). The
  // selected model and its tuning are the session's, so a re-read changes what is offered, never what is chosen.
  const catalogue = createCatalogueKeeper({
    read: () => api("/models?all=1"),
    // The picker's tab labels follow the upstreams' names, which the same save may have changed.
    before: () => api("/state").then((st) => { state.config = st.config || {}; heardDevice(st); configMoved(); state.pack = st.pack || null; }),
    paint: (models) => {
      state.models = models.models || models.data || [];
      nameModels();
      listings = models.upstreams || {};
      nameMachines();
      composer.setModels(state.models);
      composer.setFamilies(models.families || []);
      transcript.namesMoved(chatOf(state.currentId));
      state.families = models.families || [];
      // A fresh install's model, once the accounts are read too. Only a read that is painted picks.
      pickFirstModel();
      packMoved();
      catalogueHeard.hand(models);
      if (subagentStore.workerChoices().length) paintWorkers();
      // An unborn chat's Start board weighs the model the catalogue gave it, or says none can answer yet (LD-D4).
      if (!chatOf(state.currentId)?.chainId) transcript.startChanged();
    },
  });
  // A save or reload anywhere (Settings › Providers tunes a model's reasoning, fast mode or windows) re-reads it; so does
  // coming back to a tab whose copy is older than 30 s, and — for a tab left open whose stream reconnected and missed
  // a save — any copy older than five minutes. A read that failed counts as stale.
  // A save, or the discovery a save started (Providers P0), changes what the picker offers.
  onBus((msg) => { if (msg?.type === "config-changed" || msg?.type === "models-discovered") catalogue.refresh(); });
  // …and the open chat's window with it (the owner's of 11-10): the session's settings document says the window its
  // Context popover and meter draw, which a model's Tune or a list asked again moves without moving the document's hash.
  onBus((msg) => {
    if (msg?.type !== "config-changed" && msg?.type !== "models-discovered") return;
    const chat = chatOf(state.currentId);
    if (chat?.chainId) void refreshSessionDoc(chat);
  });
  // Your defaults live in the configuration: a save may have changed "New chats start in".
  onBus((msg) => { if (msg?.type === "config-changed") void loadNewChatMode(); });
  void loadNewChatMode();
  // …and where it reads this machine's artifacts: Any program, or the owner key, says whether their addresses carry a pass;
  // a feed that came back may be a Filament started again, its run's pass new (the hunt on x41). Its first hello is
  // the page's start, which read them already.
  let artifactsHello = false;
  onBus((msg) => {
    if (msg?.type === "config-changed") void artifactsPlacedAgain();
    else if (msg?.type === "hello") {
      if (artifactsHello) void artifactsPlacedAgain().then(artifactsAgain);
      artifactsHello = true;
    }
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") catalogue.refreshIfOlder(30_000); });
  window.setInterval(() => { if (document.visibilityState === "visible") catalogue.refreshIfOlder(5 * 60_000); }, 60_000);
  /** How many models answer as the page started (`answers`, the server's own rule: readiness.js), for the welcome tour: null where the read failed. */
  const modelsRead = catalogue.load().then((c) => (c?.models || c?.data || []).filter((/** @type {any} */ m) => m.answers).length, () => null);
  stateReady.then(() => {
    nameModels();
    nameMachines();
  });
  await Promise.all([sessionsReady, stateReady]);
  loadTerminals(); // the status panel's Terminals section is true from boot, not only after a turn
  // General's Auto-archive old chats sweeps from here, at the start and once an hour, Settings open or not (the owner's
  // settings cleanup of 11-09) — not in a pane's own window, nor on a view-only device's page, which may archive nothing,
  // nor on the chat alone another machine's desk shows (this machine's own pages sweep).
  if (!POPPED && !ALONE && !viewOnlyPage()) startHourlySweep({ onToast: toast });
  // A chat exists before any route runs, so a settings overlay always has a conversation underneath it. The route is
  // read first: newChat rewrites the address, and a bookmarked task would be lost if it were read after.
  const old = placeOfOld(location.hash);
  if (old) history.replaceState(history.state, "", old.hash);
  const initial = parseRoute(location.hash);
  // The Start's kept words come back in the folder they were typed for, not the folder used last (state.js startKept).
  // Skip creating a throwaway Start chat when the initial deep link opens its own chat directly.
  const kept = startKept();
  const opensOwnChat = initial.kind === "task" || (initial.kind === "home" && !!(initial.folder || initial.openFolder));
  if (!opensOwnChat && !chatOf(state.currentId)) newChat(kept?.cwd && !hostFolder() ? { cwd: kept.cwd } : {});
  /** Whether the tour opened by itself, asked: the tips wait for it. @type {Promise<unknown>} */
  let tourAsked = Promise.resolve();
  applyRoute(initial);
  if (old?.docs !== undefined) void openDocs(docNamed(old.docs));
  booted = true;
  siteReady();
  // Compact, a page opened at a chat's address — reloaded on it, or sent to it — shows that chat, not the chats.
  if (initial.kind === "task") narrowNav?.toChat();
  // The welcome tour opens by itself while nothing can answer — no coding agent connected, no model listed (the owner's
  // of 11-08) — and once on a data folder with no chat yet, archived ones counted, where the chats were read (the
  // owner's FTUE of 11-05): `tourOpensItself`. A pane's own window and a view-only device's page never open it — nor a
  // page whose state never read, which can't tell it is one; nor the chat alone another machine's desk shows.
  if (tours() && state.config) {
    const toured = state.config?.ui?.welcome?.seen !== false;
    const listed = !toured && state.sessionsLoadedAt && !(state.sessions || []).length;
    tourAsked = Promise.all([
      listed ? api("/memory/sessions?limit=1&kind=interactive,fork&archived=all").then((r) => (r?.sessions || []).length, () => null) : null,
      modelsRead,
      api("/coding-agents").then((l) => (l?.entries || []).filter((/** @type {any} */ e) => e.state === "connected").length, () => null),
    ]).then(([chats, models, connected]) => { if (tourOpensItself({ toured, chats, models, connected })) openTour(); });
    tourAsked = tourAsked.then(async () => {
      if (document.querySelector(".zc-sheet-overlay")) return;
      const start = await stateReady;
      if (start?.codexWorkerUpgrade && start.config?.ui?.welcome?.codexWorkersSeen === false && start.viewer === "local")
        await workerAccounts.workerUpgrade(start, accountsRead ? accountKeeper.rows() : (await api("/agent-accounts")).agents);
    });
  }
  // The first-run tips: on a full page that may write, never a pane's own window — read once the tour has opened or
  // not, so no tip flashes by before it. A tip waits while the tour, or any sheet, covers its control: the Start
  // board's show as the tour hands over to it.
  if (tours()) void tourAsked.catch(() => {}).then(() => coach.start()).then(coachRead);
  // The resync also corrects the open chat's view where the feed dropped a holder change (`resyncHolder`).
  const resyncHolders = () =>
    sidebar.loadHolders().then((r) => {
      syncCompacting(r);
      resyncHolder(chatOf(state.currentId));
    });
  // Read once at the start too: what runs now — a turn elsewhere, a background command (E38) — shows at once, not at
  // the first tick five seconds on (the live look found Now saying "Nothing running" while two commands ran).
  resyncHolders();
  // A live dot refresh, quietly — the pills too, for what time alone changes (the cache going cold). An open popover
  // keeps its own clock and is not repainted under the pointer. The bar's rows say their ages again in place: what
  // else they show is drawn as it moves (a run's mark, a turn's holder), and drawing the bar anew whole every five
  // seconds measured each of its rows twice.
  // Out of sight, the reads wait, and run once as the page shows again (lib/page-shown.js): the runs list waits by
  // itself (sidebar.js `loadRuns`), the holders here; and nothing is painted that nobody sees — shown again, the next
  // tick says the ages and the figures as they stand.
  window.setInterval(() => {
    sidebar.loadRuns();
    whenPageShown("the holders resync", resyncHolders);
    if (!pageShown()) return;
    sidebar.paintAges();
    if (!document.querySelector(".widget-pill.is-open")) widgets.paintLive();
  }, 5000);
  // The speed gauge reads the stream while it pauses too (AH-S1): a reply that stops writing steps back without waiting
  // for its next words.
  window.setInterval(() => {
    const c = chatOf(state.currentId);
    if (c?.live?.speed) paintSpeed(c);
  }, 500);
}

boot();
