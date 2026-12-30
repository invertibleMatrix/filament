// @ts-check
// What the person does to what works beside a chat: a sub-agent shown, tried again or stopped, a thread removed, a
// background command stopped, a come-back or a wake let go; and the lists of those, read and kept as the feed tells them.
import { api } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { DROPPED_AGAIN_WORDS, cancelledWords } from "../lib/come-back.js";
import { threadTabId } from "../panes/pane-data.js";
import { confirmDialog } from "../lib/ui.js";
import { reviewsMoved, placeBoundary } from "../conversation/history.js";
import { subagentRoutes } from "../lib/subagents.js";
import { flowRoutes } from "../lib/flow.js";

/** @param {import("../app.js").Page} page */
export function createAgentActs(page) {
  const { besideThreads, errText, rail, subagentStore, toast } = page;

  /**
   * A saved agent's thread beside the chat (AG-12; proposal_ux §4.7): its own tab, shown where the window has room for
   * the panes. Answers whether it shows there, in front.
   * @param {string} id
   */
  const showBeside = (id) => {
    rail.openTab(threadTabId(id), { asked: false });
    return rail.whereIs(threadTabId(id)) === "front";
  };
  /**
   * A failed thread's Retry goes on in that thread (the owner's word of 10-24), from the Agents tab or its tile beside the
   * chat. @param {string} id
   */
  const retrySubagent = async (id) => {
    const row = await subagentRoutes(subagentStore.chainId()).retry(id);
    await subagentStore.refresh();
    return row;
  };
  /**
   * "Open beside", pressed: the thread in its own tab beside the chat — over it where the window has no room. Where it
   * shows beside, the chat comes into the view it left, the Agents tab, so the main agent's chat and the thread are seen
   * side by side, not the one thread twice (the owner's of 11-19: "it should open the Chat window as well so that the sub
   * agent pane shows beside the main agent"). On top, the view is the thread's. @param {string} id
   */
  const openBeside = (id) => {
    if (!subagentStore.chainId()) return;
    rail.openTab(threadTabId(id));
    if (rail.whereIs(threadTabId(id)) === "front") page.views.show("chat");
  };
  /**
   * An agent of a chat, opened from a list of every chat's — a row of Now, on this machine or another, a notification, the
   * tray's card —: its chat, the agent in its tile beside it, over the chat where the window has no room for the panes,
   * not the Agents tab (the owner's of 12-07: "clicking any sub agent from the left side bar should open that sub agent on
   * the right side instead of opening the Agents page"). Its tile belongs to the chat just shown (`selectChat` hands the
   * rail its chat at once), and draws the agent once the agents' list is that chat's.
   * @param {{ id: string, title?: string, cwd?: string }} s  its chat @param {string} id @param {{ push?: boolean }} [o]
   */
  const openAgentOf = (s, id, { push = false } = {}) => {
    page.openSession(s, { push, view: "chat" });
    rail.openTab(threadTabId(id));
  };
  /**
   * An agent's conversation, asked for outside the chat's own rows (AG-104). A saved agent you asked opens beside the
   * chat where the window has room for the pane; any other, and that one in a narrower window, as its thread in the
   * Sub Agents tab. Nothing opens over the page. `followUp`: its box to ask again takes the keys.
   * @param {string} id @param {{ followUp?: boolean }} [o]
   */
  const openSubagent = (id, { followUp = false } = {}) => {
    if (!subagentStore.chainId()) return;
    if (subagentStore.row(id)?.asked && showBeside(id)) {
      if (followUp) besideThreads.get(id)?.focusFollowUp();
      return;
    }
    page.views.side.open(id, { followUp });
  };
  /** What a run says of a coding agent's own agent that its row shows: it began, made a call, holds more, ended. */
  const OWN_AGENT_MOVES = new Set(["subagent-start", "subagent-tool-start", "subagent-held", "subagent-end"]);
  /**
   * One of the open session's coding agent's own agents moved, as its running turn's run says (a sub-agent event that
   * names no agent of Filament's): the list that holds their rows is read again, once for a burst (HarnessV4_Tasks E15
   * step 5).
   * @param {any} chat @param {any} e
   */
  const ownAgentMoved = (chat, e) => {
    if (OWN_AGENT_MOVES.has(e?.type) && !e.agentId && chat?.chainId === subagentStore.chainId()) subagentStore.soon();
  };
  /** @param {string} id */
  const stopSubagent = (id) => {
    const chainId = subagentStore.chainId();
    if (!chainId) return;
    subagentRoutes(chainId).stop(id).then(() => subagentStore.refresh(), (e) => toast(errText(e), "err"));
  };
  /**
   * A row of the Agents tab deleted, the person asked once (the owner's ask of 10-23: "right click threads in Agents tab
   * and be able to delete those for cleanup"): an agent's thread, or a flow with what it ran.
   * Its list is read again. → whether it went.
   * @param {import("../lib/side.js").ThreadDrop} d
   */
  async function removeThread(d) {
    const chainId = page.sessionChat()?.chainId;
    if (!chainId || d.busy) return false;
    const yes = await confirmDialog({ title: d.title, description: d.description, confirmLabel: "Delete", destructive: true });
    if (!yes) return false;
    try {
      if (d.kind === "agent") await subagentRoutes(chainId).remove(d.id);
      else await flowRoutes(chainId).remove(d.id, { runs: true });
    } catch (e) {
      toast(errText(e), "err");
      return false;
    }
    if (d.kind === "agent") subagentStore.refresh();
    else {
      page.flowList.drop(d.id);
      subagentStore.refresh();
    }
    toast(d.done);
    return true;
  }
  /**
   * Stop one of the coding agent's own tasks from the status panel (HarnessV4_Tasks E6): a sub-agent its agent lets
   * Filament stop alone. Its row goes when the agent says it ended. @param {string} id
   */
  const stopAgentTask = (id) => {
    const chat = chatOf(state.currentId);
    if (!chat?.chainId) return;
    api(`/sessions/${encodeURIComponent(chat.chainId)}/agent-tasks/${encodeURIComponent(id)}/stop`, { method: "POST" }).then(
      () => toast("Stopping that sub-agent. The main agent and its other work go on"),
      (e) => toast(errText(e), "err"),
    );
  };
  /**
   * A sub-agent of the open chat by the name its card gives it ("Reviewer"), from the agent a command names
   * (`subagent:<id>`); "" where the store holds none of that id. @param {string} agent
   */
  function subagentName(agent) {
    const id = String(agent || "").replace(/^subagent:/, "");
    const r = subagentStore.rows().find((/** @type {any} */ x) => String(x.id) === id);
    return r ? String(r.card?.name || r.description || "").replace(/\s+/g, " ").trim().slice(0, 40) : "";
  }
  /** Which commands a chat runs, as one word to compare: Now is drawn again where it changes (E38). @param {any[] | undefined} list */
  const commandIds = (list) => (list || []).map((c) => c.id).join(",");
  /**
   * A chat's running commands as the server says them (HarnessV4_Background_Plan E38-D4): kept, and the open chat's
   * status drawn again — at the 2 s re-read (`tick`), their moving words alone where the same commands show, so a press
   * on Stop never lands on a row just drawn again (E38's live look). @param {string} chainId @param {unknown} list
   * @param {{ tick?: boolean }} [o]
   */
  function setCommands(chainId, list, { tick = false } = {}) {
    const rows = Array.isArray(list) ? list : [];
    const was = commandIds(state.commands.get(chainId));
    if (rows.length) state.commands.set(chainId, rows);
    else state.commands.delete(chainId);
    // Now says them too: drawn again where one started or ended.
    if (commandIds(rows) !== was) page.sidebar.refreshNow();
    const chat = chatOf(state.currentId);
    if (chat?.chainId !== chainId) return;
    if (!tick) return page.paintStatus(chat);
    page.statusPanel.commands(rows);
    page.statusCapsule.commands(rows);
  }
  /**
   * Their newest lines read again while the status shows them (E38-D4), and after a Stop. @param {any} chat
   * @param {{ tick?: boolean }} [o]
   */
  async function readCommands(chat, { tick = false } = {}) {
    if (!chat?.chainId) return;
    const chainId = String(chat.chainId);
    try {
      const r = await api(`/sessions/${encodeURIComponent(chainId)}/commands`);
      setCommands(chainId, r?.commands, { tick });
    } catch {} // the next tick reads again; the feed says each start and end
  }
  /** The person's Stop on a check Filament runs after the turn (conversation/waiting-on.js): the check alone. */
  async function stopCheck() {
    const chat = chatOf(state.currentId);
    if (!chat?.chainId) return;
    try {
      const done = await api(`/sessions/${encodeURIComponent(chat.chainId)}/stop`, { method: "POST", body: { check: true } });
      toast(done?.checks ? "Check stopped. Its agent hears it with its next turn." : "The check had ended already.");
    } catch (e) {
      toast(errText(e), "err");
    }
  }
  /**
   * The person's Stop on a running command (E38-D3): asked first, as Pause all is; its agent is told with its next turn.
   * Its row goes as the feed says it ended. @param {string} id @param {string} command
   */
  async function stopCommand(id, command) {
    const chat = chatOf(state.currentId);
    if (!chat?.chainId) return;
    const yes = await confirmDialog({
      title: `Stop “${command}”?`,
      description: "It stops now, with everything it started. Its agent is told you stopped it, with its next turn; it is not woken for it.",
      confirmLabel: "Stop",
      destructive: true,
    });
    if (!yes) return;
    try {
      await api(`/sessions/${encodeURIComponent(chat.chainId)}/commands/${encodeURIComponent(id)}/stop`, { method: "POST" });
      toast(`Stopped “${command}”`);
    } catch (e) {
      toast(errText(e), "err");
    }
    void readCommands(chat);
  }
  /**
   * A chat's come-back as the server says it (the Designer's of 10-27), null once none waits: kept, Now drawn again where
   * it changed, and the open chat's status drawn again. @param {string} chainId @param {any} comeBack
   */
  function setComeBack(chainId, comeBack) {
    const c = comeBack && Number(comeBack.at) > 0 ? { at: Number(comeBack.at), note: String(comeBack.note || "") } : null;
    const was = JSON.stringify(state.comeBacks.get(chainId) || null);
    if (c) state.comeBacks.set(chainId, c);
    else state.comeBacks.delete(chainId);
    if (JSON.stringify(c) !== was) page.sidebar.refreshNow();
    const chat = chatOf(state.currentId);
    if (chat?.chainId === chainId) page.paintStatus(chat);
  }
  /**
   * A chat's check-in on its agent idle while its command runs, as the server says it (app/sessions/idle-wake.js, the
   * owner's of 11-08), null once none is due: kept as a come-back is. @param {string} chainId @param {any} wake
   */
  function setIdleWake(chainId, wake) {
    const w = wake && Number(wake.at) > 0 ? { at: Number(wake.at), commands: Array.isArray(wake.commands) ? wake.commands : [] } : null;
    const was = JSON.stringify(state.idleWakes.get(chainId) || null);
    if (w) state.idleWakes.set(chainId, w);
    else state.idleWakes.delete(chainId);
    if (JSON.stringify(w) !== was) page.sidebar.refreshNow();
    const chat = chatOf(state.currentId);
    if (chat?.chainId === chainId) page.paintStatus(chat);
  }
  /**
   * The threads a chat waits on while it rests, as the server says them (sessions/service.js `threadsWaited`; the owner's
   * design of 11-30, screen 6), none for no list: kept, and the open chat's line after its last turn drawn again.
   * @param {string} chainId @param {unknown} waits
   */
  function setThreadWaits(chainId, waits) {
    const ids = Array.isArray(waits) ? waits.map(String) : [];
    if (ids.length) state.threadWaits.set(chainId, ids);
    else state.threadWaits.delete(chainId);
    const chat = chatOf(state.currentId);
    if (chat?.chainId === chainId) page.paintStatus(chat);
  }
  /**
   * A chat's cards of its threads read again (sessions/service.js `threadCards`), as the feed says a letter of its was
   * kept or its agent started a thread: each placed on the turn it happened in, once — one that stands already and is the
   * same draws nothing (history.js `placeBoundary`) —, and drawn in that turn's work where it happened, else after it
   * (timeline.js `threadCardsMoved`). A chat with no turn yet has nowhere to place them: its first read of its transcript
   * brings them.
   * @param {any} chat
   */
  async function readThreadCards(chat) {
    if (!chat?.chainId || !chat.turns?.length) return;
    /** @type {any} */
    let cards;
    try {
      cards = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/thread-cards`);
    } catch {
      return;
    }
    for (const b of [...(cards?.started || []), ...(cards?.letters || [])]) {
      const home = placeBoundary(chat.turns, b);
      if (home) page.transcript.threadCardsMoved(home);
    }
  }
  /**
   * A chat's coding agent's own tasks as the server says them (HarnessV4_Tasks U1), the whole list at every change, on the
   * events feed with the chat's id — whoever holds its session: this page's turn, another tab's, its move, or none while
   * a task the agent left runs on. Kept on the page's chat on that session, when it was heard with it (a read of the
   * transcript asked before then holds an older list, `hydrate`), and the status drawn again where it is the chat
   * shown. They ride the feed: a page holds no stream for the chat it shows (HarnessV3-Responsiveness R3) — one held idle
   * there would be one of the six connections a browser gives this host.
   * @param {string} chainId @param {unknown} list
   */
  function setAgentTasks(chainId, list) {
    const chat = page.chatByChain(chainId);
    if (!chat) return;
    chat.agentTasks = Array.isArray(list) ? list : [];
    chat.agentTasksAt = Date.now();
    if (chatOf(state.currentId) === chat) page.paintStatus(chat);
  }
  /**
   * A chat's watchers as the server says them (the plan of 11-11, its w8) — those that watch it and those that wake it —,
   * the whole list at each change of its Space's routines, on the events feed with the chat's id. Kept on the page's
   * chat, when it was heard with it (a read of the transcript asked before then holds an older list, `hydrate`), and the
   * lines over the box drawn again where it is the chat shown.
   * @param {string} chainId @param {unknown} list
   */
  function setWatchers(chainId, list) {
    const chat = page.chatByChain(chainId);
    if (!chat) return;
    chat.watchers = Array.isArray(list) ? list : [];
    chat.watchersAt = Date.now();
    if (chatOf(state.currentId) === chat) page.paintWatchLine();
  }
  /**
   * The turns of a chat its watchers reviewed, as the server says them by their numbers (the plan of 11-11, its w8): the
   * whole map at each change, on the events feed with the chat's id — a review lands when its watcher's run ends, after
   * the turn it read. Kept on the page's chat, when it was heard with it (a read of the transcript asked before then
   * holds an older map, `hydrate`), and put on its turns: where it is the chat shown, each turn whose reviews moved has
   * its chip drawn in the footer that stands, and no other row is touched.
   * @param {string} chainId @param {unknown} byTurn
   */
  function setReviews(chainId, byTurn) {
    const chat = page.chatByChain(chainId);
    if (!chat) return;
    chat.reviews = /** @type {Record<string, any[]>} */ (byTurn && typeof byTurn === "object" ? byTurn : {});
    chat.reviewsAt = Date.now();
    const moved = reviewsMoved(chat.turns || [], chat.reviews);
    if (chatOf(state.currentId) === chat) for (const t of moved) page.transcript.drawReviews(t);
  }
  /**
   * The person's Cancel on the open chat's come-back (the Designer's of 10-27): one press, no question — its title says
   * what it does. Its agent is told with its next turn; the toast names the time cancelled.
   */
  async function cancelComeBack() {
    const chat = chatOf(state.currentId);
    if (!chat?.chainId) return;
    const chainId = String(chat.chainId);
    try {
      const r = await api(`/sessions/${encodeURIComponent(chainId)}/come-back/cancel`, { method: "POST" });
      if (r?.comeBack) toast(cancelledWords(r.comeBack));
      setComeBack(chainId, null);
    } catch (e) {
      toast(errText(e), "err");
      // None was set any more — its time came, or another window cancelled it — so the page's word was stale; a tab that
      // follows the chat read-only is refused with the come-back still set.
      const err = /** @type {any} */ (e);
      if (err?.status === 409 && err.body?.readOnly !== true) setComeBack(chainId, null);
    }
  }
  /**
   * The person's Don't try again on Filament's try again at the open chat's failed turn: the chat's Stop (sessions.js
   * `stopChat`), which lets go of the wake that waits (sessions/wake.js `letGo`) — one press, no question, its title saying
   * what it does. The words leave the chat's status and its rows as the stop's answer lands, the feed's word after it
   * changing nothing.
   */
  async function dropWakeAgain() {
    const chat = chatOf(state.currentId);
    if (!chat?.chainId) return;
    const chainId = String(chat.chainId);
    try {
      await api(`/sessions/${encodeURIComponent(chainId)}/stop`, { method: "POST" });
      page.sidebar.wakeAgainSaid(chainId, null);
      toast(DROPPED_AGAIN_WORDS);
    } catch (e) {
      toast(errText(e), "err");
    }
  }
  /** Run in background from the status panel (BUG-12's Detach, renamed on the owner's word of 10-27): the main agent goes
   *  on; the sub-agent's report reaches it when it finishes. The window keeps the other choice (report to me). @param {string} id */
  const detachSubagent = (id) => {
    const chainId = subagentStore.chainId();
    if (!chainId) return;
    subagentRoutes(chainId).detach(id, true).then(() => {
      toast("In the background now — the main agent carries on; this agent keeps running and its report reaches the main agent when it finishes (the turn waits for that report before it ends)");
      subagentStore.refresh();
    }, (e) => toast(errText(e), "err"));
  };

  return { openSubagent, openAgentOf, stopSubagent, retrySubagent, openBeside, detachSubagent, stopAgentTask, stopCommand,
    readCommands, cancelComeBack, dropWakeAgain, removeThread, showBeside, commandIds, setComeBack, setIdleWake,
    setThreadWaits, setCommands, readThreadCards, setAgentTasks, setWatchers, setReviews, ownAgentMoved, subagentName,
    stopCheck };
}
