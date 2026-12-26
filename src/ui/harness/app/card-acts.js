// @ts-check
// What a press on a card in the conversation does: the acts the cards' own modules name (conversation/tools, the side,
// held and routine cards), given what the page knows of the chat shown.
import { api } from "../lib/api.js";
import { viewOnlyNow } from "../../lib/api.js";
import { state, chatOf } from "../state.js";
import { deskRoute } from "../lib/desk.js";
import { releasesWithChat } from "../lib/release.js";
import { guestOf } from "../lib/guest-thread.js";
import { reviewAgent } from "../panes/changes.js";
import { isReceipt, threadsLinked } from "../lib/labels.js";
import { routeFor } from "../lib/router.js";
import { openChatThere, setThereWay } from "../lib/chat-open.js";
import { ROUTINES, WATCHERS } from "../space/dashboards.js";
import { placeBoundary, unsent } from "../conversation/history.js";
import { chipActions } from "../conversation/tools/layout.js";
import { drewIn, drewKept, madeIn, subagentRoutes } from "../lib/subagents.js";
import { sideActions } from "../conversation/side-offer.js";
import { heldActions, heldGone } from "../conversation/held-launch.js";
import { routineActions } from "../conversation/routine-card.js";
import { onBus } from "../lib/bus.js";
import { listenerSet } from "../../lib/listeners.js";
import { cardMarksKept } from "../lib/agent-cards.js";

/** @param {import("../app.js").Page} page */
export function createCardActs(page) {
  const { baseModelOf, errText, openBeside, openSubagent, rail, stopSubagent, subagentStore, toast } = page;

  // An agent's row, card or mark in the chat opens its thread on the right, as the left bar's rows do. One the list has no
  // row of was launched a moment ago, or is held no longer: the server says which.
  chipActions.openSubagent = async (id) => {
    const chainId = subagentStore.chainId();
    if (!chainId) return;
    if (!guestOf(id) && !subagentStore.row(id)) {
      try {
        await subagentRoutes(chainId).card(id);
      } catch (e) {
        const gone = /** @type {any} */ (e)?.status === 404;
        return void toast(gone ? "This agent has been cleaned up: Filament keeps only a chat's newest agents" : errText(e), gone ? "" : "err");
      }
      if (subagentStore.chainId() !== chainId) return;
    }
    openBeside(id);
  };
  chipActions.stopSubagent = stopSubagent;
  // A saved agent's card: the two marks the open chat holds of it, its answer whole where the chat holds only the list's
  // clipped one, and Ask again — in its own thread while Filament holds it, else anew by its tag from the box.
  // Every card drawn reads its marks as the agents' list moves: the chat's are read once for all of them, each hearing.
  chipActions.cardMarks = (id, exchange) => {
    const chat = chatOf(state.currentId);
    return subagentStore.shared("cardMarks", () => cardMarksKept(chat))(id, exchange);
  };
  chipActions.cardAnswer = async (id, exchange) => {
    const chainId = subagentStore.chainId();
    if (!chainId) return "";
    const whole = await subagentRoutes(chainId).detail(id);
    return String(whole?.exchanges?.[exchange]?.report || "");
  };
  chipActions.askAgain = (id, tag, question) => {
    if (subagentStore.row(id)) return openSubagent(id, { followUp: true });
    if (page.composer.draft().trim() || page.composer.files().length) return void toast("Your message box holds a draft: send or clear it, then ask again");
    page.composer.fill(`@${tag} ${question}`);
  };
  // Who writes this session's turns, when it is not Filament's own page: a report can be queued only for turns Filament's
  // session turn makes, so an answer is copied over to such a client by hand.
  chipActions.outsideClient = () => {
    const last = chatOf(state.currentId)?.turns.findLast((/** @type {any} */ t) => !t.past && !unsent(t));
    return last?.client && last.client !== "harness" ? String(last.clientLabel || last.client) : null;
  };
  // A running command sent to the background (HarnessV4_Four_Plan E21): the card ends as the call's end lands; what
  // kept it from moving is said in a toast, and the card's button is pressable again.
  chipActions.toBackground = async (runId, callId) => {
    try {
      await api(`/runs/${encodeURIComponent(runId)}/calls/${encodeURIComponent(callId)}/background`, { method: "POST", body: {} });
      return null;
    } catch (e) {
      const why = errText(e);
      toast(`Not sent to the background: ${why}`, "err");
      return why;
    }
  };
  /**
   * An overrule went out with the developer's words: the agent's thread says so at once, as the session's record will after a
   * reload. @param {any} chat @param {readonly { agentId: string, exchange: number }[]} list @param {string} words
   */
  function noteOverruled(chat, list, words) {
    if (!list.length) return;
    const line = String(words || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
    for (const o of list) (chat.subagentOverruled ||= new Map()).set(`${o.agentId}:${Number(o.exchange) || 0}`, { words: line });
    subagentStore.touch();
  }
  // A report the developer kept aside: its transcript row reads the exchange's delivery from the store, sends it on and
  // follows the store until it is sent. A sub-agent the registry forgot (a restart) is known only by the session's
  // record of the reports sent on (the transcript's `subagentSent`) and of the ones it still keeps (`subagentHeld`).
  /**
   * Whether a store that follows one chat at a time holds the chat on screen. A switch moves the stores before it draws
   * (`storesFollow`), but a chat being opened, or one with no session yet, they hold nothing of: a row that read another
   * chat's list there, answered without this chat's sub-agent, said it was gone, and let go of the files it still had
   * waiting, for good (the review of 11-30). Until the store holds the chat, what it says of it is not known.
   * @param {{ chainId: () => string | null | undefined }} store
   */
  const holdsShown = (store) => {
    const chat = chatOf(state.currentId);
    return !!chat?.chainId && String(store.chainId() ?? "") === String(chat.chainId);
  };
  chipActions.subagentDelivery = (id, exchange) => {
    const row = holdsShown(subagentStore) ? subagentStore.row(id) : null;
    if (row) return row.exchanges[exchange]?.delivery ?? null;
    const chat = chatOf(state.currentId);
    const key = `${id}:${exchange}`;
    return chat?.subagentSent?.has(key) ? "sent" : chat?.subagentHeld?.has(key) ? "held" : undefined;
  };
  chipActions.sendSubagent = async (id, exchange) => {
    const chainId = subagentStore.chainId();
    if (!chainId) return;
    try {
      const out = await subagentRoutes(chainId).send(id, exchange);
      const chat = chatOf(state.currentId);
      if (chat?.chainId === chainId) {
        (chat.subagentSent ||= new Set()).add(`${id}:${exchange}`);
        chat.subagentHeld?.delete(`${id}:${exchange}`);
      }
      toast(out.into === "turn" ? "Sent — the running turn reads it at its next step" : "Sent — it opens the main agent's next turn");
      await subagentStore.refresh();
    } catch (e) {
      toast(errText(e), "err");
      throw e;
    }
  };
  chipActions.watchSubagents = (fn) => subagentStore.onChange(fn);
  // A sub-agent's row, for the card of a call whose run stopped hearing of it: its end is the list's.
  chipActions.subagentRow = (id) => (holdsShown(subagentStore) ? subagentStore.row(id) : null);
  // What a helper drew in one exchange, for its card's "Drew" line (HarnessV4_Visuals_Plan VS-D50): the page's list says
  // it while Filament holds the agent; else the session's record of where each is kept — on the turn that launched it,
  // or on the session itself.
  chipActions.drewOf = (id, exchange) => {
    const chat = chatOf(state.currentId);
    return chat?.chainId ? { chain: chat.chainId, drew: drewIn(subagentStore.row(id), chat, id, exchange, subagentStore.shared("drewKept", () => drewKept(chat))) } : null;
  };
  // …and a picture opened under that card: its ask and its Tell write into the message box (VS-D51).
  chipActions.visualWords = (text) => void page.intoBox(text);
  // What a helper published in one exchange, for its card's "Made" line (HarnessV4_Artifacts_Plan AFC-100); one named
  // there opens in its own side-pane tab.
  chipActions.madeOf = (id, exchange) => madeIn(subagentStore.row(id), chatOf(state.currentId) || {}, id, exchange);
  chipActions.openArtifact = (name) => rail.openArtifactTab(name);
  // An envelope's card (HarnessV4_Envelopes_Plan EN5): whether the session's envelope of that number is still sealed, as
  // the store says, and the later turn of the open chat whose run opened it; Open goes to whoever sent it — a flow, or the
  // chat that wrote it (a past team's too).
  chipActions.envelopeState = (n) => {
    const chat = chatOf(state.currentId);
    for (const t of chat?.turns || []) {
      const at = t.aligned?.opened?.get?.(n);
      if (at) return { sealed: false, later: { turn: Number(t.n) || 0, round: at.round, by: at.by } };
    }
    return { sealed: holdsShown(subagentStore) ? subagentStore.sealed(n) : null, later: null };
  };
  chipActions.openFlow = (id) => page.openFlowRow(id);
  // …and the chat that wrote a letter (app/letters.js); the open chat's lead on another machine, by the key its letters
  // here go by (the transcript's `threads.from.key`), is that chat on its machine — never a chat of this one's.
  chipActions.openChat = (chain) => page.openChain(chain);
  chipActions.chatThere = (from) => {
    const chat = chatOf(state.currentId);
    const lead = threadsLinked(chat?.chainId, chat?.threads, state.sessions || []).from;
    return lead?.machine && lead.key && lead.key === from ? { chat: lead.id, title: lead.title, machine: lead.machine } : null;
  };
  /**
   * How a chat on another machine named on this page opens — a thread's lead there (lib/chat-open.js `chatThereEl`): the
   * app's own page shows it as a row of that machine's would, where the window keeps that machine; another machine's page
   * the app shows asks the app (machine-preload.cjs `openOn`), which opens it on This computer or a machine it keeps.
   * None in a browser: such a chat is named in words.
   * @param {any} g  the page's globals
   * @returns {import("../lib/chat-open.js").ThereWay | null}
   */
  function thereWayOf(g) {
    const route = (/** @type {string} */ chat) => deskRoute({ chain: chat, thread: null });
    if (typeof g.filamentApp?.openOn === "function")
      return (m, chat) => {
        if (!page.sidebar.deskEvery().some((x) => x.id === m.id)) return Promise.resolve(g.filamentApp.openOn(m.id, route(chat))).then((ok) => ok !== false);
        page.sidebar.openOnMachine(m, route(chat));
        return true;
      };
    if (typeof g.filamentMachines?.openOn === "function") return (m, chat) => Promise.resolve(g.filamentMachines.openOn(m.id, route(chat))).then((ok) => ok === true);
    return null;
  }
  const thereWay = thereWayOf(globalThis);
  setThereWay(thereWay);
  // …and a chat on another machine named on this page — a sub-agent's there (s2e), a thread's there (rt3a) —, by the
  // page's way (`thereWayOf`): in place beside the bar where the app's own page can, else that machine's whole page, or
  // through the app from another machine's page; where it opens nowhere, a toast says so (lib/chat-open.js
  // `openChatThere`). None in a browser.
  chipActions.openOnMachine = thereWay ? (m, chat, title = "its chat") => void openChatThere(m, chat, title) : null;
  // …and whether that list was answered: only then is a sub-agent it has no row of one Filament holds no longer.
  chipActions.subagentsKnown = () => holdsShown(subagentStore) && subagentStore.known();
  // …and how such a one ended, as its own run's log says.
  chipActions.subagentLogged = (sub) => subagentStore.logged(sub);
  // …and an answer the list carries as a head, in its agent's cards' form.
  chipActions.subagentCard = (id, exchange) => subagentStore.card(id, exchange);
  // A sub-agent's own worktree: what the store says waits to be applied (null when the registry forgot it — the
  // repository still holds the work, so Apply goes on working). Its Apply is in Changes' agents band and its thread.
  chipActions.subagentWork = (id) => {
    const w = holdsShown(subagentStore) ? subagentStore.row(id)?.work : null;
    return w ? { pending: w.pending, applied: w.applied, hand: !!w.lastApplied?.hand, found: !!w.lastApplied?.hand && w.lastApplied.by === "found", undo: !!w.lastApplied?.undo } : null;
  };
  // A card's or a mark's "Review ›": the agent's row in Changes, open on its Apply (the Designer's of 10-27).
  chipActions.reviewSubagent = (id) => {
    reviewAgent(`sub:${id}`);
    rail.openTab("changes");
  };
  onBus((msg) => {
    if (msg?.type !== "subagent-mark" || msg.mark?.event !== "overruled") return;
    // The session recorded an overrule — this page's, or another's on the same session: its thread says so.
    for (const chat of state.chats.values())
      if (chat.chainId && chat.chainId === msg.chainId) (chat.subagentOverruled ||= new Map()).set(`${msg.mark.agentId}:${Number(msg.mark.exchange) || 0}`, { words: String(msg.mark.words || "") });
    subagentStore.touch();
  });
  onBus(markHeard);
  /**
   * The developer's sub-agent sent off or back: the session recorded it, and the transcript draws it where it stands at
   * once (a reload draws it from the transcript's boundaries). A chat the page keeps but does not show takes it too, drawn
   * as it is shown: one whose turn runs is not read again until its turn ends, and its cards, short of their answer's
   * mark, waited on the agents' list at each showing.
   * @param {any} msg
   */
  function markHeard(msg) {
    if (msg?.type !== "subagent-mark" || !["dispatch", "arrival", "worker", "check"].includes(msg.mark?.event)) return;
    const chat = msg.chainId ? page.chatByChain(String(msg.chainId)) : null;
    if (!chat?.chainId) return;
    const mark = { ...msg.mark, type: "subagent" };
    if (!chat.turns.length) {
      // Asked before the chat's first turn (AG-24): the cards stand where that turn will.
      const same = (/** @type {any} */ x) => x.agentId === mark.agentId && x.exchange === mark.exchange && x.event === mark.event;
      if (!(chat.asked ||= []).some(same)) chat.asked.push(mark);
      page.transcript.drawAsked(chat);
    } else {
      const home = placeBoundary(chat.turns, mark);
      if (home && isReceipt(mark)) page.transcript.threadCardsMoved(home);
      else if (home) page.transcript.drawBoundaries(home);
    }
    // A saved agent's card reads its answer from the mark it came back with: the cards drawn look again.
    if (mark.asked) subagentStore.touch();
  }

  // The side-by-side card (Phase 5): the graph's, after the turn whose end offered it. It reads the chat's graph as the
  // page last heard it, and its Accept and Ignore answer with the graph, which the page takes at once.
  /** Each graph the page takes, heard by the cards drawn. @type {ReturnType<typeof listenerSet<void>>} */
  const graphHeard = listenerSet();
  sideActions.offer = (chainId) => {
    const g = page.chatByChain(chainId)?.graphLive || null;
    return { known: !!g, at: g?.offer?.at ?? null };
  };
  sideActions.watch = (fn) => graphHeard.on(() => fn());
  // The chat's own model, as the side-run sheet's picker starts on it: the shown chat with none takes the box's.
  sideActions.model = (chainId) => {
    const chat = page.chatByChain(chainId);
    return baseModelOf(chat?.model || (chat && chat === chatOf(state.currentId) ? page.composer.modelName() : "") || "");
  };
  sideActions.facts = (chainId) => api(`/sessions/${encodeURIComponent(chainId)}/graph/side-run`);
  sideActions.accept = async (chainId, body) => {
    const out = await api(`/sessions/${encodeURIComponent(chainId)}/graph/side-run`, { method: "POST", body });
    const chat = page.chatByChain(chainId);
    if (chat && out?.graph) page.takeGraph(chat, out.graph);
    return out;
  };
  sideActions.ignore = async (chainId, at) => {
    const out = await api(`/sessions/${encodeURIComponent(chainId)}/graph/side-offer/ignore`, { method: "POST", body: { at } });
    const chat = page.chatByChain(chainId);
    if (chat && out?.graph) page.takeGraph(chat, out.graph);
    return out;
  };
  sideActions.said = (words) => toast(words);

  // The card for sub-agents that change files (the owner's of 11-14): while Parallelize tasks is off, a launch of one waits
  // on it. The page keeps each card as it last heard it — the feed's `held`, or the transcript's read where the feed said
  // nothing newer — with when it heard it, by its own clock: the card counts down from the time left the server said.
  /** The cards heard, by chat and card, the one heard last last. @type {Map<string, { hold: any, heard: number }>} */
  const heldHeard = new Map();
  /** How many cards the page keeps as heard: the feed tells of every chat's, the page's own or not. */
  const HELD_KEPT = 200;
  /** The cards drawn hear each word of one. @type {ReturnType<typeof listenerSet<void>>} */
  const heldMoved = listenerSet();
  // A card answered moves up from under its turn to where its agent asked (timeline.js `heldMoved`).
  heldMoved.on(() => page.transcript.heldMoved());
  /**
   * A card's word, kept unless the page holds a later one (an answered card is never taken back to waiting).
   * @param {any} hold @returns {boolean} whether it was kept
   */
  function takeHeld(hold) {
    if (!hold?.id || !hold.chainId) return false;
    const key = `${hold.chainId}\n${hold.id}`;
    const had = heldHeard.get(key);
    if (had && had.hold.state !== "waiting" && hold.state === "waiting") return false;
    heldHeard.delete(key);
    heldHeard.set(key, { hold, heard: Date.now() });
    // Past the most it keeps, the card heard longest ago goes: drawn, it reads its turn's copy again.
    if (heldHeard.size > HELD_KEPT) heldHeard.delete(/** @type {string} */ (heldHeard.keys().next().value));
    return true;
  }
  /** A chat let go of or deleted: the cards heard of it go with it (lib/release.js). @param {string} chain */
  function heldLetGo(chain) {
    for (const key of [...heldHeard.keys()]) if (key.startsWith(`${chain}\n`)) heldHeard.delete(key);
  }
  releasesWithChat(heldLetGo);
  heldActions.view = (chainId, id) => heldHeard.get(`${chainId}\n${id}`) || null;
  heldActions.watch = (fn) => heldMoved.on(() => fn());
  heldActions.answer = async (chainId, id, said) => {
    const out = await api(`/sessions/${encodeURIComponent(chainId)}/held-launches/${encodeURIComponent(id)}`, { method: "POST", body: { answer: said } });
    if (takeHeld(out?.hold)) heldMoved.hand();
    // Always accept in this chat switched the chat's own Parallelize tasks on: its settings read again, so the Agents
    // tab's gear shows it with its way back.
    const chat = said === "always" ? page.chatByChain(chainId) : null;
    if (chat) { await page.refreshSessionDoc(chat); page.views.side.paint(); }
    return out;
  };
  heldActions.said = (words) => toast(words);
  // The chat's cards read again — after a refusal, or a clock run out with no word —: each as the server has it, and one
  // the page still holds waiting that the server no longer has (a restart forgot it, its turn with it) stands answered,
  // nothing started. Only a card heard before the read asked: one the feed brought while it was under way is newer than
  // the read's answer.
  heldActions.refresh = async (chainId) => {
    const asked = Date.now();
    const out = await api(`/sessions/${encodeURIComponent(chainId)}/held-launches`).catch(() => null);
    if (!Array.isArray(out?.holds)) return;
    const has = new Set(out.holds.map((/** @type {any} */ h) => h?.id));
    for (const h of out.holds) takeHeld(h);
    for (const [key, gone] of heldGone(heldHeard, chainId, has, asked, Date.now())) heldHeard.set(key, gone);
    heldMoved.hand();
  };
  onBus((msg) => {
    if (msg?.type !== "held" || !msg.hold) return;
    if (!takeHeld(msg.hold)) return;
    // A new card stands in its chat's transcript at once; one heard again repaints where it is drawn.
    const chat = page.chatByChain(String(msg.chainId || msg.hold.chainId));
    if (chat?.turns?.length) {
      // A card whose turn the archive did not number stands after the newest turn on record.
      const home = placeBoundary(chat.turns, { ...msg.hold, type: "held", afterTurn: msg.hold.turn ?? Infinity });
      if (home && chat === chatOf(state.currentId)) page.transcript.drawBoundaries(home);
    }
    heldMoved.hand();
  });

  // A routine or a watcher an agent proposed, proposed right in its chat (the owner's of 11-12): the card under the call
  // reads its one routine, follows its Space on the feed, and writes as the Space's sheet does — a refusal said in a toast.
  const routinePath = (/** @type {string} */ project, /** @type {string} */ id) => `/space/${encodeURIComponent(project)}/routines/${encodeURIComponent(id)}`;
  routineActions.here = () => {
    const chat = chatOf(state.currentId);
    return { chain: chat?.chainId || null, project: page.projectOfChat(chat) };
  };
  routineActions.read = async (project, id) => {
    try {
      return await api(routinePath(project, id));
    } catch (e) {
      const err = /** @type {any} */ (e);
      if (err?.status === 404) return { gone: err.body?.none ? "Its project has no Space now: what it proposed went with it." : "It is no longer in its Space." };
      throw e;
    }
  };
  routineActions.watch = (project, fn) => onBus((m) => {
    if (m?.type === "space" && (m.project === project || m.project === "*")) fn();
  });
  routineActions.write = async (project, id, method, path, body) => {
    try {
      return (await api(`${routinePath(project, id)}${path}`, { method, ...(body === undefined ? {} : { body }) })) || {};
    } catch (e) {
      toast(errText(e), "err");
      return null;
    }
  };
  routineActions.askChat = (chain, words) => page.askInChat(chain, words);
  routineActions.openChat = (chain) => page.openChain(chain);
  routineActions.openSpace = (project, watcher) => { location.hash = routeFor("space", { id: project, tab: watcher ? WATCHERS : ROUTINES }); };
  routineActions.viewOnly = () => viewOnlyNow();

  return { thereWay, graphHeard, takeHeld, noteOverruled };
}
