// @ts-check
// What the right side's panes are told of the chat shown: its changes and the branch line over them, its agents, what it
// made, its folder, its terminals, its threads with their button's count, and the coding agent's next request.
import { api } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { familyName, locate, prettyModel } from "../lib/families.js";
import { paintBand } from "../panes/changes.js";
import { agentsMark } from "../panes/agents-band.js";
import { watchThread } from "../panes/thread-view.js";
import { holdArchived, threadsLine, threadsMark, threadsUnder } from "../lib/threads-pane.js";
import { renderNextRequest, refreshNextRequest } from "../panes/next-request.js";
import { renderAgentWindow, refreshAgentWindow } from "../panes/agent-window.js";
import { routeFor } from "../lib/router.js";
import { chipActions } from "../conversation/tools/layout.js";
import { applyFailure, rebaseFailure, subagentRoutes } from "../lib/subagents.js";
import { store } from "../../lib/store.js";

/** @param {import("../app.js").Page} page */
export function createPaneData(page) {
  const { POPPED, baseModelOf, errText, folderIn, headerModule, toast, windowsLine } = page;

  /**
   * What the Changes pane reads beside the host's context (the Designer's of 10-29): the chat's sub-agents and the door to
   * one's view, its agent's model, and the band's doors for a copy's Apply.
   * @param {any} ctx @returns {import("../panes/changes.js").ChangesCtx}
   */
  function changesCtx(ctx) {
    return {
      ...ctx,
      subagents: () => (ctx.chat?.chainId && page.subagentStore.chainId() === String(ctx.chat.chainId) ? page.subagentStore.rows() : []),
      openSubagent: (/** @type {string} */ id) => page.openSubagent(id),
      model: (/** @type {any} */ chat) => baseModelOf(chat?.model || page.composer.modelName() || ""),
      agent: (/** @type {string} */ model) => page.agentOf(model)?.agent || null,
      band: (/** @type {any} */ chat) => bandCtx(chat),
    };
  }

  /** A model's name as the families say it, else as it reads. @param {string} id */
  const modelWords = (id) => {
    const at = locate(state.families, id);
    return at ? familyName(at.family) : prettyModel(id);
  };

  /**
   * What the agents band does (agents-band.js, the Designer's of 10-27; its parts drawn in the Changes pane's copy blocks
   * since 10-29): a sub-agent's thread, its stop, its waiting diff, its Apply's dry run and the Apply, which says what it
   * did. The chat's chain is read at each use: a new chat's first send gives it one.
   * @param {any} chat @returns {import("../panes/agents-band.js").BandDoors}
   */
  function bandCtx(chat) {
    const chainOf = () => String(chat?.chainId || "");
    const routes = () => subagentRoutes(chainOf());
    return {
      openSubagent: (id) => page.openSubagent(id),
      openChat: (c) => page.openChain(c),
      stopSubagent: (id) => page.stopSubagent(id),
      diffOf: (id, path) => routes().changes(id, path),
      preview: (id, choices) => routes().preview(id, choices),
      apply: async (id, choices, yours) => {
        try {
          await routes().apply(id, choices, yours);
          await page.subagentStore.refresh();
          return { ok: true };
        } catch (e) {
          return { ok: false, error: applyFailure(e), conflicts: /** @type {any} */ (e)?.body?.conflicts, yours: /** @type {any} */ (e)?.body?.yours };
        }
      },
      compare: (id, path) => routes().compare(id, path),
      // Send back to rebase (the Designer's of 10-27): its row works again at once.
      rebase: async (id) => {
        try {
          await routes().rebase(id);
          await page.subagentStore.refresh();
          return { ok: true };
        } catch (e) {
          return { ok: false, error: rebaseFailure(e) };
        }
      },
      // Mark as applied and its undo (10-29): its row says so, or waits again, at once.
      markApplied: (id) => markThenRead(() => routes().markApplied(id)),
      unmarkApplied: (id) => markThenRead(() => routes().unmarkApplied(id)),
      reread: () => (page.subagentStore.chainId() === chainOf() ? page.subagentStore.refresh() : Promise.resolve()),
      modelName: (id) => modelWords(id),
    };
  }

  /**
   * A mark as applied, or its undo, then the list read again; a refusal in its own words.
   * @param {() => Promise<unknown>} act @returns {Promise<{ ok: true } | { ok: false, error: string }>}
   */
  async function markThenRead(act) {
    try {
      await act();
      await page.subagentStore.refresh();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(/** @type {any} */ (e)?.message || e) };
    }
  }

  /**
   * The agents band drawn again where it shows, and the Changes tab's mark while a sub-agent of the chat shown has work
   * waiting in its copy, asks you something, or left a file with conflict markers that still has them.
   */
  function paintAgents() {
    paintBand();
    const chat = chatOf(state.currentId);
    const chain = String(chat?.chainId || "");
    const words = agentsMark(chain && page.subagentStore.chainId() === chain ? page.subagentStore.rows() : []);
    page.rail.mark("changes", words);
    page.paneButtons?.mark("changes", words);
  }

  /**
   * What the Outputs pane reads beside the host's context (HarnessV4_Four_Plan E20): the chat's sub-agents, to name a
   * helper, and Show in folder.
   * @param {any} ctx
   */
  function outputsCtx(ctx) {
    return {
      ...ctx,
      subagents: () => (ctx.chat?.chainId && page.subagentStore.chainId() === String(ctx.chat.chainId) ? page.subagentStore.rows() : []),
      reveal: (/** @type {string} */ path) => revealFile(path),
    };
  }

  /** You closed Outputs yourself: it is not put back by itself (HarnessV4_Four_Plan FO-D28). */
  const OUTPUTS_CLOSED = "harness.outputs.closed";
  /** Outputs opened and shown, from a Show line: put back by itself again from here on. */
  function openOutputs() {
    store.set(OUTPUTS_CLOSED, "0");
    page.rail.openTab("outputs");
  }
  /** A chat showed a file written outside git: Outputs joins the tabs, the view where it was (FO-D28). */
  function offerOutputs() {
    if (store.get(OUTPUTS_CLOSED) !== "1") page.rail.addTab("outputs");
  }
  /**
   * Show in folder (FO-D25), and a folder opened in the file manager (the header's Open in): what kept the file manager
   * from opening is said in a toast, after the words for what did not happen.
   * @param {string} path @param {string} [failed]
   */
  async function revealFile(path, failed = "Not shown in its folder") {
    try {
      await api("/files/reveal", { method: "POST", body: { path } });
    } catch (e) {
      toast(`${failed}: ${errText(e)}`, "err");
    }
  }
  /** The chat the main window shows, as it was last said on the line. */
  let saidChat = "";
  /**
   * The main window says its chat on the line, once each time it moves — or again, asked.
   * @param {boolean} [again] @param {any} [chat]  the chat it shows now
   */
  function sayChat(again = false, chat = chatOf(state.currentId)) {
    if (POPPED) return;
    const route = page.popRoute(chat);
    if (!again && route === saidChat) return;
    saidChat = route;
    windowsLine.post({ type: "chat", route });
  }
  /**
   * The coding agent a chat runs on, by name, where one does — its parts Filament cannot shape are greyed with why — else
   * "": while a turn runs whose run is known, the one that turn runs on (the owner's of 12-05: a change of the chat's
   * model made meanwhile moves the settings at once, the turn at its next step or its end); else the settings'.
   * @param {any} chat
   */
  function coderNameOf(chat) {
    const live = chat?.live;
    if (live?.runKind) return live.runKind === "coding-agent" ? page.runAgentOf(live)?.agentName || live.agent || "The coding agent" : "";
    return chat?.view?.settings?.engine?.coder ? page.chosenAgent()?.agentName || "The coding agent" : "";
  }
  /**
   * What the Threads pane reads beside the host's context: the admin API, each chat as the left bar knows it now (sidebar
   * `chatNow`), what names who runs a thread, Open — the thread's chat shown —, what follows an Archive there, and the
   * page's toasts.
   * @param {any} ctx @returns {import("../panes/threads-pane.js").ThreadsCtx}
   */
  function threadsCtx(ctx) {
    return {
      ...ctx,
      api,
      now: (chain) => page.sidebar.chatNow(chain),
      known: () => ({ accounts: state.accounts, models: state.models, upstreams: state.config?.upstreams }),
      open: (chain) => { location.hash = routeFor("task", { id: chain }); },
      openOn: chipActions.openOnMachine,
      watch: page.viewerHost ? (id, there) => watchThread(api, page.viewerHost, id, there, page.thereWay) : null,
      archived: (chains) => threadArchived(chains),
      away: () => page.linkedOf(ctx.chat).archived,
      onToast: toast,
    };
  }
  /**
   * Threads archived from their lead's Threads pane — one, or one with those under it: the page's chats that name them
   * hold them archived (`threadArchivedNow`), and the left bar's list is read again, which leaves them out too, as after
   * the left bar's own Archive.
   * @param {readonly string[]} chains
   */
  function threadArchived(chains) {
    for (const chain of chains) threadArchivedNow(chain, true);
    void page.sidebar.load();
  }
  /**
   * A chat archived or brought back, however it was — the Threads pane's Archive, the left bar's or the header's,
   * Settings › Archived, its lead brought back with it, another window —, as the page heard it: the page's chats that name
   * it among their threads hold it so now (lib/threads-pane.js `holdArchived`) — their Threads pane and button leave it
   * out, or list it again, and the header's chip counts so (`paintThreads`).
   * @param {string} chain @param {boolean} archived
   */
  function threadArchivedNow(chain, archived) {
    if (holdArchived(/** @type {any} */ (state.chats.values()), chain, archived)) page.paintThreads(chatOf(state.currentId));
  }
  /** A paint of the Threads button asked for, made once for each run of asks (`threadsSoon`). */
  let threadsAsked = false;
  /** The Threads button painted once Now's moves, the chat's paint and the list's arrival have settled. */
  function threadsSoon() {
    if (threadsAsked) return;
    threadsAsked = true;
    queueMicrotask(paintThreadsButton);
  }
  /**
   * The header's Threads button (the owner's answer of 12-02): shown while the chat shown has threads — every one its
   * agent started and theirs, an archived one not (lib/threads-pane.js `threadsUnder`) —, and a dot on it, and on the
   * pane's tab, while one needs you, in words that name it (`threadsMark`); the pane drawn again in place where it shows.
   * The Agents tab points to the same threads in a line (`threadsLine`), painted again where what it says moved.
   */
  function paintThreadsButton() {
    threadsAsked = false;
    const chat = /** @type {any} */ (chatOf(state.currentId));
    const lead = String(chat?.chainId || "");
    const now = (/** @type {string} */ c) => page.sidebar.chatNow(c);
    const under = lead ? threadsUnder(lead, chat?.threads, now) : [];
    const words = threadsMark(under.map((t) => now(t.id)));
    page.paneButtons?.shows("threads", under.length > 0, under.length);
    headerModule.threadsCounted(!!page.paneButtons?.offers("threads"));
    page.paneButtons?.mark("threads", words);
    page.rail.mark("threads", words);
    page.rail.refreshTab("threads");
    const line = threadsLine(under.map((t) => now(t.id)));
    if (lead !== page.threadsLineOn.chain || JSON.stringify(line) !== JSON.stringify(page.threadsLineOn.line)) {
      page.threadsLineOn = { chain: lead, line };
      page.views.side.paint();
    }
  }
  /** What the Files pane reads beside the host's context: Add to chat, which writes the file's `@path` into the message box. @param {any} ctx */
  function filesCtx(ctx) {
    return { ...ctx, onInsert: (/** @type {string} */ text) => page.composer.fill(page.composer.draft() + text) };
  }
  /** What the Terminal pane reads beside the host's context: its toasts, and the folder a new terminal opens in. @param {any} ctx */
  function terminalCtx(ctx) {
    return { ...ctx, onToast: toast, getFolder: () => chatOf(state.currentId)?.cwd || folderIn.value.trim(), inSight: () => page.rail.front().includes("terminal") };
  }
  /** What the Run pane reads beside the pane's own: the page's configuration, and the chat's coding agent. @param {any} ctx */
  function runCtx(ctx) {
    return { ...ctx, config: state.config, coder: () => coderNameOf(ctx.chat) };
  }
  /** What each drawn Next request pane shows: a coding agent's window, or the loop's next request. @type {WeakMap<HTMLElement, boolean>} */
  const nextRequestOfCoder = new WeakMap();
  /**
   * The Next request pane drawn, or read again in place: a coding agent's chat shows what its window holds. The chat's
   * settings, which say who runs it, may land after the pane: it is drawn anew then, its tab named again.
   * @param {HTMLElement} body @param {any} ctx @param {boolean} [fresh]
   */
  function paintNextRequest(body, ctx, fresh = false) {
    const coder = !!coderNameOf(ctx.chat);
    const again = !fresh && nextRequestOfCoder.get(body) === coder;
    if (!again && !fresh) body.replaceChildren();
    nextRequestOfCoder.set(body, coder);
    (coder ? (again ? refreshAgentWindow : renderAgentWindow) : again ? refreshNextRequest : renderNextRequest)(body, nextRequestCtx(ctx));
    if (!again) queueMicrotask(() => page.rail.paintHeads());
  }
  /** What the Next request pane reads: the page's cached compose answer, your draft, and the way to read the chat again. @param {any} ctx */
  function nextRequestCtx(ctx) {
    return {
      chat: ctx.chat,
      preview: () => page.plainPreview(),
      draft: () => page.composer.draft(),
      onToast: (/** @type {string} */ msg, /** @type {string | undefined} */ kind) => toast(msg, kind),
      reload: () => { const c = page.sessionChat(); if (c) void page.refreshSessionDoc(c); },
      coder: () => coderNameOf(ctx.chat),
      goToTurn: (/** @type {number} */ n) => { page.views.show("chat"); page.transcript.scrollToTurn(n); },
    };
  }

  return { revealFile, changesCtx, outputsCtx, filesCtx, terminalCtx, runCtx, coderNameOf, paintNextRequest,
    threadsCtx, OUTPUTS_CLOSED, sayChat, paintAgents, openOutputs, offerOutputs, threadsSoon, threadArchivedNow };
}
