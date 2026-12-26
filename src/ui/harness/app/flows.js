// @ts-check
// The flows of the person's agents and the chat's task graph, as the page keeps them: the flow cards in the conversation
// and over the box, the Working pane, the graph as it moves, and a task sent back.
import { api } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { asksYou, carryOnWords, sentBackWords } from "../lib/agent-words.js";
import { placeBoundary, newestOnRecord } from "../conversation/history.js";
import { subagentRoutes } from "../lib/subagents.js";
import { createFlowList, createSavedFlows, flowItem, flowRoutes } from "../lib/flow.js";
import { createFlowCards, createFlowPane } from "../views/flow.js";
import { createWorkPane } from "../views/agent-work.js";
import { workOf } from "../lib/agent-work.js";
import { openBoxSheet, openSaveSheet } from "../views/flow-sheet.js";
import { onBus } from "../lib/bus.js";

/** @param {import("../app.js").Page} page */
export function createFlows(page) {
  const { agentCards, errText, graphHeard, subagentStore, toast } = page;

  // ---------------------------------------------------------------------------------------------------
  // Flows beside the chat (HarnessV4_Flow_Plan F5, F6; HarnessV4_OneAgent_Plan OA3): the person's agents and orchestrators
  // in steps. `/flow <words>` asks the main agent to design one (OA-D6); its draft stands over the box — Start is the one
  // press that runs it — and so does what a flow waits for; each flow is a row of the Agents tab; its line is in the
  // header. The main agent hears of a flow at its Start and at its end (OA-D8, FL-D10).
  // ---------------------------------------------------------------------------------------------------
  const flowList = createFlowList();
  onBus((msg) => flowList.heard(msg));
  // Run as a flow (OA6): the main agent offered it in the turn that runs — its end draws the button under the reply.
  onBus((msg) => {
    if (msg?.type !== "flow-offer") return;
    const turn = page.chatByChain(String(msg.chainId || ""))?.live?.turn;
    if (turn) turn.flowOffer = true;
  });
  // A plan offered first (the owner's plan mode of 11-06): its agent offered it in the turn that runs — its end draws the
  // card under the reply.
  onBus((msg) => {
    if (msg?.type !== "plan-offer") return;
    const turn = page.chatByChain(String(msg.chainId || ""))?.live?.turn;
    if (turn) turn.planOffer = { depth: String(msg.depth || "standard"), side: msg.side === true };
  });
  // The chat's move to another machine, offered so too, or put away: the person's Not now, or their yes to a move of it.
  onBus((msg) => {
    if (msg?.type !== "move-offer") return;
    const chat = page.chatByChain(String(msg.chainId || ""));
    if (!chat) return;
    if (msg.to) {
      if (chat.live?.turn) chat.live.turn.moveOffer = { to: msg.to, ...(msg.branch ? { branch: msg.branch } : {}) };
    } else {
      for (const turn of [...chat.turns, chat.live?.turn]) if (turn) turn.moveOffer = null;
      if (chat === chatOf(state.currentId)) page.transcript.offersAgain();
    }
  });
  const savedFlows = createSavedFlows(() => flowRoutes(flowList.chainId() || "").saved(), () => {
    page.views.side.paint();
    page.commandCenter.refresh();
  });
  /**
   * A flow's press, through its route: the flow it answers stands in the list at once; a refusal is said in its words.
   * @param {(r: import("../lib/flow.js").FlowRoutes) => Promise<any>} fn @returns {Promise<any>}
   */
  async function flowPress(fn) {
    const chain = flowList.chainId();
    if (!chain) return null;
    try {
      const out = await fn(flowRoutes(chain));
      if (out?.flow) flowList.put(out.flow);
      else void flowList.refresh();
      return out ?? { ok: true };
    } catch (e) {
      toast(errText(e), "err");
      return null;
    }
  }
  /** The Agents tab on a flow's row. @param {string} id */
  const openFlowRow = (id) => page.views.side.open(flowItem(id));
  /** Worker agents and orchestrators selectable as boxes in a Flow. */
  const flowCardsList = () => [...agentCards.all(), ...agentCards.orchestrators()];
  /** What a flow's cards read and do (views/flow.js). @type {import("../views/flow.js").FlowIO} */
  const flowIO = {
    rows: () => flowList.rows(),
    cards: flowCardsList,
    // What moved in a flow a moment ago, played on its card; what a box at work does now (the Designer's of 10-28).
    changes: (id) => flowList.changes(id),
    live: (b) => {
      const p = b.run?.sub ? subagentStore.row(b.run.sub)?.progress : null;
      return p ? { round: Number(p.round) || 0, tool: p.tool || null, words: String(p.words || "") } : null;
    },
    seats: () => Number(subagentStore.seats()?.max) || null,
    uncommitted: () => flowList.uncommitted(),
    recount: () => flowList.recount(),
    press: flowPress,
    editBox: (f, step, index) => {
      openBoxSheet({
        flow: f, step, index, cards: flowCardsList,
        models: () => state.models || [],
        families: () => state.families || [],
        accounts: () => state.accounts || [],
        write: async (steps) => !!(await flowPress((r) => r.edit(f.id, { steps }))),
      });
    },
    save: (f) => {
      openSaveSheet({
        name: f.title,
        copy: f.canCopy,
        save: async (name, copy) => {
          const out = await flowPress((r) => r.keep(f.id, { name, ...(copy ? { copy: true } : {}) }));
          if (!out?.saved) return false;
          void savedFlows.load(true);
          toast(`Saved as a workflow: ${out.saved.name}. Agents › Workflows starts it on other words`);
          return true;
        },
      });
    },
    openThread: (id) => page.views.side.open(id),
    // An orchestrator box's chat (a past team box's too), linked under this one.
    openChat: (id) => page.openChain(id),
    openFlow: openFlowRow,
    // Discard puts the words back in the box where it is empty: nothing typed is lost.
    putBack: (words) => { if (!page.composer.draft().trim()) page.composer.fill(words); },
    saved: savedFlows.rows,
    loadSaved: savedFlows.load,
    savedFailed: savedFlows.failed,
    created: (f) => {
      if (f.chainId === flowList.chainId() && page.views.shows("side") && flowPane.el.getClientRects().length) openFlowRow(f.id);
    },
  };
  const flowCards = createFlowCards(flowIO);
  const flowPane = createFlowPane(flowIO, flowCards);
  // A box at work says what its agent does now, in place: as the agents' lists move, and each second for its clock (the
  // cards' own, which runs while a box at work is drawn).
  subagentStore.onChange(() => flowCards.live());
  /**
   * Your agent's own work, drawn as a flow (HarnessV4_OneAgent_Plan L47): the open chat's threads and its coding agent's own
   * agents, a step per reply of your agent; your messages name the replies.
   */
  const workPane = createWorkPane({
    work: () => workOf({ rows: subagentStore.rows(), own: subagentStore.own(), turns: page.sessionChat()?.turns || [] }),
    cards: () => agentCards.all(),
    openThread: (id) => page.views.side.open(id),
    // A box whose words the list carries as heads: its thread's exchanges in the cards' form, as the list carried them
    // before — never the context it was handed, which the box does not show.
    whole: async (thread) => {
      const chainId = subagentStore.chainId();
      const sa = chainId ? await subagentRoutes(chainId).card(thread) : null;
      return sa ? sa.exchanges.map((x) => ({ asked: String(x.prompt || ""), answer: String(x.report || "") })) : null;
    },
  });
  /**
   * The flows painted where they show: over the box, in the header, on the Agents tab. Called only once the dock and the
   * header's line stand (the list's listener is added after them).
   */
  function paintFlows() {
    const chat = chatOf(state.currentId);
    const mine = !!chat?.chainId && flowList.chainId() === String(chat.chainId);
    flowCards.keep(flowList.rows());
    page.flowDock.paint(mine ? chat : null);
    page.flowStatus.paint(mine ? flowList.rows() : [], String(chat?.chainId || ""));
    page.views.drawAgents();
  }
  // A box picked, or edit mode turned on: the card shows it at once.
  flowCards.onStale(() => paintFlows());
  // Each change to a session's task graph rides the feed with its rev (HarnessV3-TaskGraph G2-10): the chat keeps the
  // newest, so a change between turns draws live and an older one never draws over a newer one.
  onBus((msg) => {
    if (msg?.type !== "graph" || !msg.chainId || !msg.graph) return;
    for (const chat of state.chats.values()) if (chat.chainId === msg.chainId) takeGraph(chat, msg.graph);
  });
  /**
   * A session's task graph as it now stands, onto its chat — never an older one over a newer one. The side-by-side card
   * it offers (Phase 5) stands after the turn that offered it, and the cards drawn hear it.
   * @param {any} chat @param {any} graph
   */
  function takeGraph(chat, graph) {
    if (chat.graphLive && (Number(chat.graphLive.rev) || 0) >= (Number(graph.rev) || 0)) return;
    chat.graphLive = graph;
    const shown = chat === chatOf(state.currentId);
    if (graph.offer && chat.turns?.length) {
      const home = placeBoundary(chat.turns, { type: "side", ...graph.offer, afterTurn: graph.offer.turn });
      if (home && shown) page.transcript.drawBoundaries(home);
    }
    graphHeard.hand();
    if (shown) page.views.pulse();
  }
  /** The graph tasks whose send-back is on its way: a second click waits for the first's answer. @type {Set<string>} */
  const sendingBack = new Set();
  /**
   * The developer's own send-back of a failed graph task (HarnessV4_Tasks U1), or their start of one they stopped
   * (HarnessV4_Tasks B4): its last worker goes on with it, or —
   * `fresh` — a new one takes it. The graph's work starts under a turn alone, so where none runs the planner's next
   * turn goes out with it, in the developer's words; a held graph is left to them.
   * @param {string} id @param {boolean} fresh
   */
  async function sendTaskBack(id, fresh) {
    const chat = page.sessionChat();
    const chainId = chat?.chainId;
    const key = `${chainId}\n${id}`;
    if (!chainId || sendingBack.has(key)) return;
    sendingBack.add(key);
    try {
      const out = await api(`/sessions/${encodeURIComponent(chainId)}/graph/tasks/${encodeURIComponent(id)}/start`, { method: "POST", body: fresh ? { fresh: true } : {} });
      if (out.graph) takeGraph(chat, out.graph);
      const carries = out.waits === "turn" && chatOf(state.currentId) === chat && !page.composer.live().streaming && !asksYou(newestOnRecord(chat.turns));
      toast(sentBackWords(id, { fresh, waits: carries ? null : out.waits, resumes: out.resumes || null }));
      if (carries) void page.sendOrQueue(carryOnWords(id, { resumes: out.resumes || null, again: out.again === true }), { ours: true });
    } catch (e) {
      toast(errText(e), "err");
    } finally {
      sendingBack.delete(key);
    }
  }

  return { flowList, openFlowRow, takeGraph, sendTaskBack, flowPane, workPane, flowIO, flowCards, paintFlows,
    savedFlows };
}
