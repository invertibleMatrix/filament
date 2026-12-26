// @ts-check
// The lines and cards over the message box, in their order: what waits for the person, the workers' choices, flows, what
// was missed while away, connectors, the browser in use, letters, and who watches this chat.
import { api } from "../lib/api.js";
import { state, chatOf, atWork } from "../state.js";
import { keepSealed } from "../views/plan.js";
import { createDecisions, dockKeys } from "../conversation/decisions.js";
import { craftLineOf } from "../lib/craft.js";
import { releasesWithChat } from "../lib/release.js";
import { openOut } from "../artifact-acts.js";
import { routeFor } from "../lib/router.js";
import { WATCHERS } from "../space/dashboards.js";
import { chipActions } from "../conversation/tools/layout.js";
import { guideHands } from "../conversation/turn.js";
import { createFlowDock } from "../views/flow.js";
import { createWorkerDock } from "../conversation/worker-choice.js";
import { accountActs } from "../lib/account-acts.js";
import { onBus } from "../lib/bus.js";
import { createCatchUp } from "../conversation/catch-up.js";
import { createMcpRecovery } from "../conversation/mcp-recovery.js";
import { createCrafterLine } from "../conversation/crafter-line.js";
import { browserLineOf, usingWords } from "../conversation/browser-line.js";
import { createBrowserUse } from "../lib/browser-use.js";
import { createEnvelopeLine, envelopeLineOf } from "../conversation/envelope-line.js";
import { createWatchLine, watchLineOf } from "../conversation/watch-line.js";

/** @param {import("../app.js").Page} page */
export function createBoxLines(page) {
  const { POPPED, accountKeeper, browserLine, btwCard, composer, errText, flowCards, flowIO, flowList, opening,
    paintFlows, sendOrQueue, signInTo, subagentStore, toast, useResetCredit, viewOnlyPage, views } = page;

  // ---------------------------------------------------------------------------------------------------
  // The dock's decisions (HarnessV3-Views VW-D1, VW-D6, V3): what waits for the developer stands over the composer, in
  // whichever view shows — the session's own pause, each worker's question on one line.
  // ---------------------------------------------------------------------------------------------------
  const decisions = createDecisions({
    // The session's pause answered in words; none leaves the answer to the composer.
    answer: (chat, text) => { if (text) void sendOrQueue(text); else composer.focus(); },
    // The card's press goes with its message: Allow alone runs the call; Deny's words are the agent's to read. It names
    // the card it was pressed on (`card`), so a press that waits — queued, or behind a turn holding the chat — answers that
    // card or nothing, never one that waits after it.
    permit: (chat, a) => { void sendOrQueue(page.answerWords(a), { allow: a.allow, ...(a.card ? { card: a.card } : {}) }); },
    always: (chat, offer) => { void page.confirmOffer(chat, offer); },
    alwaysInChat: (chat, keeps) => { void page.keepInChat(chat, keeps); },
    workerAnswer: (id, words) => page.answerWorker(id, words),
    workerAlways: (id, offer, ask) => page.alwaysWorker(id, offer, ask),
    reveal: (id) => views.reveal(id),
    agentAnswer: (chat, ask, a) => page.answerAgent(chat, ask, a),
    agentPlan: (chat, ask, x) => page.planAgent(chat, ask, x),
    agentPermission: (chat, ask, x) => { void page.permitAgent(chat, ask, x); },
    agentKeep: (chat, ask, value) => page.keepSecret(chat, ask, value),
    open: (url) => { void openOut(url); },
    // A decision that appears takes the keys while the developer types nothing (HarnessV4_Tasks U1) — on a page that
    // answers: a view-only device's has no dock (paintViewOnly).
    keys: () => viewOnlyPage() ? null : dockKeys({ draft: composer.draft(), modal: !!document.querySelector('[aria-modal="true"]'), active: document.activeElement, body: document.body, box: composer.box }),
  });
  composer.asks.append(decisions.el, btwCard.el);
  const workerAccounts = accountActs({ keeper: accountKeeper, signIn: signInTo, useResetCredit, toast, paint: paintWorkers });
  const workerDock = createWorkerDock({
    accounts: accountKeeper.rows, families: () => state.families, models: () => state.models || [], add: workerAccounts.privateWorkers, signIn: signInTo,
    share: workerAccounts.workerHistory, check: workerAccounts.check, refresh: () => subagentStore.refresh(), call: api, toast, focus: () => composer.box.focus(),
  });
  composer.asks.append(workerDock.el);
  function paintWorkers() {
    const same = chatOf(state.currentId)?.chainId === subagentStore.chainId();
    workerDock.paint(same && !viewOnlyPage() ? subagentStore.workerChoices() : []);
  }
  /** @param {string} id */
  function reviewWorker(id) {
    if (!subagentStore.workerChoices().some((c) => c.id === id) || viewOnlyPage()) return;
    views.show("chat");
    paintWorkers();
    workerDock.show(id);
  }
  accountKeeper.listen(paintWorkers);
  subagentStore.onChange((moved) => {
    if (!moved.list) return;
    paintWorkers();
    if (subagentStore.known() && !viewOnlyPage()) void views.side.refreshWorker(page.chatByChain(subagentStore.chainId()));
  });
  onBus((m) => {
    if (m?.type !== "worker-choice" || !m.choice) return;
    if (["started", "failed", "expired", "cancelled"].includes(m.choice.state))
      views.side.workerEnded(page.chatByChain(m.chainId), m.choice.id, m.choice.agent);
    if (m.chainId !== subagentStore.chainId()) return;
    if (m.choice?.state === "started" && m.choice.catchUp && m.choice.agent) openCatchUp(m.chainId, m.choice.agent);
    if (m.choice?.state === "expired") toast("Worker request expired. Ask for the worker again.");
  });
  // The flows that wait for you stand over the box, a draft whole (HarnessV4_Flow_Plan F5).
  const flowDock = createFlowDock(flowIO, flowCards);
  composer.asks.append(flowDock.el);
  flowList.onChange(() => paintFlows());

  // Catch me up (HarnessV4_Tasks E15 step 7, AG-206 and AG-207): the sessions that moved while nobody looked — marked
  // unread when opened, or a turn of theirs ended while the window was hidden — get a quiet line over the box. Its button
  // opens Catch me up in the Sub Agents tab, the question to the Reviewer in the box: Send asks it, and its card stands open in
  // the chat (a press starts no agent — the owner's word of 10-18).
  /** The sessions that moved while nobody looked. @type {Set<string>} */
  const movedChains = new Set();
  const catchUpLine = createCatchUp({
    onCatchUp: () => catchUp(),
    onDismiss: () => caughtUp(chatOf(state.currentId)?.chainId),
  });
  composer.asks.append(catchUpLine.el);
  const mcpRecovery = createMcpRecovery({
    allowed: () => !POPPED && !viewOnlyPage() && !page.readOnlyNow(),
    onManage: (target) => page.openSetup("may", target),
    onToast: toast,
  });
  composer.asks.append(mcpRecovery.el);
  function followConnectors() {
    const c = chatOf(state.currentId);
    mcpRecovery.setChain(c && !c.remote && !opening.has(c) && page.writing.chainId === c.chainId ? c.chainId : null);
  }
  /** @param {any} chat @param {any} e */
  function connectorNotice(chat, e) {
    if (e?.type === "agent-notice" && chat === chatOf(state.currentId)) void mcpRecovery.refresh();
  }
  function paintCatchUp() {
    const id = chatOf(state.currentId)?.chainId || "";
    catchUpLine.paint(!viewOnlyPage() && !!id && movedChains.has(id));
  }
  /** @param {string} chain @param {string} agent */
  function openCatchUp(chain, agent) {
    caughtUp(chain);
    const chat = chatOf(state.currentId);
    if (chat?.chainId === chain) (chat.cardsOpen ||= new Set()).add(`${agent}:0`);
  }
  /** Someone reads or writes the session: its line goes. @param {string | null | undefined} chainId */
  function caughtUp(chainId) {
    if (!chainId || !movedChains.delete(chainId)) return;
    paintCatchUp();
  }
  // …and a chat let go of or deleted is nobody's to catch up on: opened again unread, it is marked again (`markRead`).
  releasesWithChat(caughtUp);
  /** Catch me up, ready to send: a new thread in the Sub Agents tab on its start, the server's question in the box. */
  function catchUp() {
    if (chatOf(state.currentId)?.chainId) views.side.begin("catchup");
  }
  // Whoever types is caught up.
  composer.box.addEventListener("input", () => caughtUp(chatOf(state.currentId)?.chainId));
  // The crafter's line over the box (the owner's yes of 10-27): in a crafter chat, the way back to the chat /craft was
  // typed in; in that chat, the crafters opened from it while they work or wait for you. From the sessions list, painted
  // with the chat, when the list arrives, and when a run begins or ends.
  const crafterLine = createCrafterLine({ onOpen: (id) => page.openChain(id) });
  composer.asks.append(crafterLine.el);
  function paintCrafterLine() {
    crafterLine.paint(craftLineOf(chatOf(state.currentId)?.chainId, state.sessions || [], {
      working: (id) => state.runningChains.has(id) || state.holders.has(id),
      waiting: (id) => state.pausedChains.has(id),
    }));
  }
  // The browser's line over the box (the owner's of 11-02): while the chat's agents drive its browser, who and what — its
  // button opens the Browser pane, where the page shows live. Each chat's browser as Filament tells it (lib/browser-use.js).
  // Painted with the chat, at each move of its browser, as a run begins or ends, as an agent of its starts or ends, as
  // the page's own turn ends, and once more where it goes unless another call comes; its button goes while the Browser
  // pane is in sight (the panes' onChange).
  composer.asks.append(browserLine.el);
  const browserUse = createBrowserUse({
    read: (chain) => api(`/sessions/${encodeURIComponent(chain)}/browser`),
    onMoved: (chain) => { if (!chain || chatOf(state.currentId)?.chainId === chain) paintBrowserLine(); },
  });
  onBus((msg) => browserUse.heard(msg));
  subagentStore.onChange((moved) => { if (moved.list) paintBrowserLine(); });
  /** @type {ReturnType<typeof setTimeout> | null} */
  let browserLater = null;
  /** When the paint armed is due: armed again only as that moves (the line is asked at each frame of a turn). */
  let browserDue = 0;
  function paintBrowserLine() {
    const chat = chatOf(state.currentId);
    const chain = chat?.chainId || "";
    // At work: its turn, or an agent of its that runs — one in the background after its turn ended drives it too. The
    // list of its agents counts only once it is this chat's and has answered.
    const agents = !!chain && subagentStore.chainId() === chain && subagentStore.known() ? subagentStore.running().length > 0 : null;
    const working = !!chain && (atWork(chain, chat) || agents === true);
    if (chain && !working && agents === false) browserUse.rests(chain);
    if (working) browserUse.want(chain);
    const line = chain ? browserLineOf(browserUse.of(chain), working, Date.now(), browserUse.restedAt(chain)) : null;
    browserLine.paint(line);
    // The header's Browser button out of ⋯ while the line stands and the pane is out of sight (the owner's of 11-10).
    page.paneButtons?.works("browser", line ? usingWords(line) : null);
    const due = line?.until || 0;
    if (due === browserDue) return;
    if (browserLater) clearTimeout(browserLater);
    browserDue = due;
    browserLater = due ? setTimeout(() => { browserLater = null; browserDue = 0; paintBrowserLine(); }, Math.max(0, due - Date.now()) + 50) : null;
  }
  // The envelopes' line over the box (the owner's of 11-02): the envelopes that wait sealed for the chat's agent, gone as
  // it opens them. From the shown chat's list, which Filament says again at each seal and each opening (EN5).
  const envelopeLine = createEnvelopeLine();
  composer.asks.append(envelopeLine.el);
  subagentStore.onChange((moved) => { if (moved.list) envelopeLine.paint(envelopeLineOf(subagentStore.envelopes())); });
  // The Plan's Still open card lists them too (views/plan.js `askedFor`): one sealed or opened asks it again.
  subagentStore.onChange((moved) => { if (moved.list && keepSealed(subagentStore.chainId(), subagentStore.envelopes())) views.pulse(); });
  // The watchers' lines over the box (the plan of 11-11, its w8): a watcher that watches the chat shown, and one that
  // wakes it, each a line with its press — Pause, Resume, or Open where several are behind it. From the chat's list,
  // which its transcript brings and the events feed says whole at each change of its Space's routines (`setWatchers`).
  const watchedLine = createWatchLine({ onPress: watchPress });
  const watchingLine = createWatchLine({ onPress: watchPress });
  composer.asks.append(watchedLine.el, watchingLine.el);
  /** The guidance cards drawn in the chat shown (turn.js `guideCard`), each told when its watchers are said again. @type {Set<() => void>} */
  const watchersHeard = new Set();
  function paintWatchLine() {
    const list = chatOf(state.currentId)?.watchers || [];
    watchedLine.paint(watchLineOf(list, "watched"));
    watchingLine.paint(watchLineOf(list, "watches"));
    for (const heard of [...watchersHeard]) heard();
  }
  /**
   * A line's press, and a guidance card's. Pause and Resume are its watcher's own write, the one its row's switch sends:
   * the feed says the list again once its Space has it, and the line and the cards follow. Open goes to its Space's
   * Watchers.
   * @param {{ press: import("../conversation/watch-line.js").WatchLine["press"], of: { id: string, project: string } }} line
   */
  async function watchPress({ press, of }) {
    if (press === "open") {
      location.hash = routeFor("space", { id: of.project, tab: WATCHERS });
      return;
    }
    try {
      await api(`/space/${encodeURIComponent(of.project)}/routines/${encodeURIComponent(of.id)}/pause`, { method: "POST", body: { paused: press === "pause" } });
    } catch (e) {
      toast(errText(e), "err");
    }
  }
  // A guidance card's hands (turn.js `guideHands`): the shown chat's watchers, as the lines over the box read them, each
  // time they are said again, and the lines' own press for its Pause and Resume.
  guideHands.watchers = () => chatOf(state.currentId)?.watchers ?? null;
  guideHands.watch = (heard) => {
    watchersHeard.add(heard);
    return () => void watchersHeard.delete(heard);
  };
  guideHands.press = watchPress;
  // A card the page says stands open before anyone touched it, kept with its chat.
  chipActions.cardOpen = {
    get: (id, exchange) => chatOf(state.currentId)?.cardsOpen?.has(`${id}:${exchange}`) === true,
    set: (id, exchange, open) => {
      const chat = chatOf(state.currentId);
      if (!chat) return;
      if (open) (chat.cardsOpen ||= new Set()).add(`${id}:${exchange}`);
      else chat.cardsOpen?.delete(`${id}:${exchange}`);
    },
  };

  return { decisions, paintWatchLine, flowDock, reviewWorker, openCatchUp, mcpRecovery, catchUp, paintCrafterLine,
    paintBrowserLine, followConnectors, connectorNotice, paintCatchUp, movedChains, caughtUp, paintWorkers,
    workerAccounts };
}
