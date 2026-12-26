// @ts-check
// What stands beside the chat shown, in the header and the status panel: its terminals, its goal, its branch and changes,
// read as it opens and as each is told to have moved.
import { api, apiShared } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { inFolder } from "../lib/commands.js";
import { waitingOn } from "../conversation/waiting-on.js";
import { turnNow } from "../lib/overview.js";
import { planRead } from "../views/plan.js";
import { confirmDialog } from "../lib/ui.js";
import { threadsWaiting } from "../lib/thread-letters.js";
import { unsent } from "../conversation/history.js";
import { onBus } from "../lib/bus.js";
import { gitMovedFor } from "../lib/git-moved.js";

/** @param {import("../app.js").Page} page */
export function createStatus(page) {
  const { POPPED, agentOf, coderNameOf, errText, flowList, folderIn, followConnectors, headerModule, opening,
    overview, sendOrQueue, sessionChat, statusCapsule, statusPanel, stopCheck, stopCommand, subagentName,
    subagentStore, toast, transcript, viewOnlyPage } = page;

  function paintStatus(chat) {
    // The header's status is the open chat's alone (the owner's 10-26: a fork showed its source's "Working · step 42",
    // there for a few seconds and gone, again and again): a turn this page runs in another chat paints at each of its
    // frames, and the open chat's own paint took it away.
    if (chat !== chatOf(state.currentId)) return;
    // Whose tasks they are: the coding agent a running turn runs on, by its run; else the one the chat last sent to, which
    // left them (the setting may have moved off it since, the owner's of 12-05).
    const agentTasks = chat?.agentTasks?.length ? { who: (chat.live?.runKind === "coding-agent" ? coderNameOf(chat) : agentOf(chat.model)?.agentName) || "The agent", tasks: chat.agentTasks } : null;
    const coder = coderNameOf(chat);
    /** @type {import("../conversation/status-panel.js").StatusModel} */
    const model = {
      ...(chat ? planRead(chat) : {}), subagents: subagentStore.rows(), subagentsQueued: subagentStore.queued(), agentTasks, goal: chat?.goal || null, git: chat?.git || null, terminals: (state.terminals || []).filter((t) => !chat?.cwd || inFolder(t.cwd, chat.cwd)),
      turn: chat ? turnNow(chat) : null,
      compacting: chat?.chainId ? state.compacting.get(String(chat.chainId)) || null : null,
      coder: coder ? { name: coder, sentAt: Number(chat?.live?.turn?.aligned?.sentAt) || null } : null,
      // The commands its agents run in the background (HarnessV4_Background_Plan E38), a sub-agent's under its name.
      commands: chat?.chainId ? state.commands.get(String(chat.chainId)) || [] : [],
      cwd: chat?.cwd || "",
      nameOf: (agent) => subagentName(agent),
      // The come-back its agent set, while it waits (the Designer's of 10-27).
      comeBack: chat?.chainId ? state.comeBacks.get(String(chat.chainId)) || null : null,
      // Filament's check-in on its agent idle while its command runs (the owner's of 11-08).
      idleWake: chat?.chainId ? state.idleWakes.get(String(chat.chainId)) || null : null,
      // Filament's try again at a turn of its own that failed (sessions/wake.js), as the rows say it.
      wakeAgain: chat?.chainId ? state.wakesAgain.get(String(chat.chainId)) || null : null,
    };
    page.statusShown = model;
    statusPanel.set(model);
    statusCapsule.set(model);
    // Overview's This turn says the same model: its live tiles once in the next frame, where the page shows.
    overview.paintLive();
    // The turn is over and its work goes on (conversation/waiting-on.js, the owner's of 10-29): said after the last turn,
    // where the eye is, so the chat never reads as done while what its agent waits on runs — and whether the person's
    // Stop left it to their next message.
    const newest = [...(chat?.turns || [])].reverse().find((t) => t && !t.rewound && !unsent(t));
    transcript.waitingOn(chat?.chainId ? waitingOn({
      phase: model.turn?.phase || "none",
      compacting: !!model.compacting,
      commands: model.commands || [],
      agents: (model.subagents || []).filter((r) => r.status === "running").length,
      comeBack: model.comeBack || null,
      check: state.stretches.get(String(chat.chainId))?.waits?.check || null,
      stopped: newest?.status === "stopped" || !!newest?.stopped,
    }) : null, { onStop: (id, command) => void stopCommand(id, command), onStopCheck: () => void stopCheck() });
    // …and the threads its agent started that it waits on while it rests (the owner's design of 11-30, screen 6): a letter
    // of theirs wakes it.
    transcript.threadsWaiting(chat?.chainId ? threadsWaiting({
      phase: model.turn?.phase || "none",
      compacting: !!model.compacting,
      stopped: newest?.status === "stopped" || !!newest?.stopped,
      waits: state.threadWaits.get(String(chat.chainId)),
    }) : 0);
  }

  /**
   * The lists that follow one chat at a time — its sub-agents, its flows — moved to the chat on
   * screen. A switch moves them before it draws anything of the chat (selectChat), so no row, card or line drawn for it
   * reads the chat shown before. A chat being opened lets go of the lists of the chat shown before at once, and reads its
   * own once its transcript has landed (openSession). @param {any} chat
   */
  function storesFollow(chat) {
    if (!chat || chat.id !== state.currentId) return;
    const chain = opening.has(chat) ? null : chat.chainId || null;
    followConnectors();
    subagentStore.setChain(chain);
    flowList.setChain(chain, chat.cwd);
  }

  /** The status panel for a chat, and the looks that keep it true. @param {any} chat */
  function refreshStatus(chat) {
    const held = !!chat && opening.has(chat);
    storesFollow(chat);
    paintStatus(chat);
    // The looks wait for its transcript too; a popped pane's window shows no status panel, and looks for none.
    if (held || POPPED) return;
    loadTerminals();
    if (chat?.chainId) loadGoal(chat);
    const folder = chat?.cwd || folderIn.value.trim();
    if (folder) loadGit(chat, folder);
  }

  /** Terminals live on the server, not the chat: fetched on a quiet timer so the panel's Terminals section stays
   *  true while a pane is closed. Nothing is fetched when the last look found none and nobody opened one since. */
  let termSeq = 0;
  let termAt = 0;
  async function loadTerminals() {
    // A popped pane's window shows no status panel: its Terminals pane reads its own. A view-only device reads none.
    if (POPPED || viewOnlyPage()) return;
    // While terminals run the panel must see them end; with none, a look every 10 s is plenty and a busy stream
    // never turns into a poll.
    if (Date.now() - termAt < ((state.terminals || []).length ? 5000 : 10000)) return;
    termAt = Date.now();
    const seq = ++termSeq;
    try {
      const r = await api("/terminal");
      if (seq !== termSeq) return;
      state.terminals = (r.terminals || []).filter((/** @type {any} */ t) => !t.exited);
      paintStatus(chatOf(state.currentId));
    } catch {}
  }

  /** Send the action without replacing a draft. Confirm closing the goal on the same chat.
   * @param {any} chat @param {string} command */
  async function goalAction(chat, command) {
    if (!chat || chat !== sessionChat()) return;
    if (command.startsWith("/goal abandon ")) {
      const chain = chat.chainId;
      const yes = await confirmDialog({
        title: "Abandon this goal?",
        description: "This ends the goal and stops future rounds. The conversation stays in your history.",
        confirmLabel: "Abandon goal",
        destructive: true,
      });
      if (!yes || chat !== sessionChat() || chain !== chat.chainId) return;
    }
    await sendOrQueue(command);
  }

  /** The goal is the session's, not the turn's — looked up once a moment, and afresh at each turn's end (where a /goal
   *  reply lands). Never per event: every run event repaints the panel, and a look per event was a session read and a
   *  request on the page's six connections for each one — hundreds in a long turn. @param {any} chat */
  async function loadGoal(chat) {
    if (chat.goalAt && Date.now() - chat.goalAt < 5000) return;
    const chainId = chat.chainId;
    const read = (chat.goalRead || 0) + 1;
    chat.goalRead = read;
    chat.goalAt = Date.now();
    try {
      // The goal's own read: the session's whole row was read for it, once every five seconds while the chat was open.
      const since = chat.pinChangedAt;
      const truth = await apiShared(`/sessions/${encodeURIComponent(chainId)}/goal`, { since: chat.goalAt });
      if (chat.goalRead !== read || chat.chainId !== chainId) return;
      // A pin saved while this read was in flight is newer than its answer.
      if (chat.pinChangedAt === since) chat.pinned = !!truth?.pinned;
      // Whether it is archived: the header's menu offers Unarchive then.
      chat.archived = !!truth?.archived;
      const goal = truth?.goal || null;
      if (!goal && !chat.goal) return;
      chat.goal = goal ? {
        ...goal,
        // Its drive (core/goal-drive.js): its round, or why it halted — never what it spent.
        drive: goal.drive ? { words: String(goal.drive.words || ""), halted: !!goal.drive.halted } : null,
      } : null;
      if (chat.id !== state.currentId) return; // switched away while the truth was in flight
      paintStatus(chat);
    } catch {}
  }

  /**
   * Hold the chat's driving goal at once (core/goal-drive.js): the round under way ends, and no other starts by itself
   * until `/goal go`. Said in a toast; the panel reads the goal again.
   * @param {any} chat @param {string} [revision]
   */
  async function holdGoalNow(chat, revision) {
    if (!chat?.chainId) return;
    try {
      const r = await api(`/sessions/${encodeURIComponent(chat.chainId)}/goal/hold`, { method: "POST", body: { revision } });
      toast(r?.drive ? `Goal held at round ${r.drive.round}: no round starts by itself until /goal go` : "The goal starts no round by itself now");
    } catch (/** @type {any} */ e) {
      toast(errText(e), e?.status === 409 ? undefined : "err");
    }
    chat.goalAt = 0;
    void loadGoal(chat);
  }
  // A driving goal halted — the agent's mark, a Stop, a hold, its cap (core/goal-drive.js): the panel reads it again now,
  // past the read's five seconds.
  onBus((msg) => {
    if (msg?.type !== "goal" || !msg.chainId) return;
    for (const chat of state.chats.values()) {
      if (chat.chainId !== msg.chainId) continue;
      chat.goalAt = 0;
      if (chat.id === state.currentId) void loadGoal(chat);
    }
  });

  /**
   * Where the chat works, for the panel's Git section: its folder's place and every place its agents wrote in, as the
   * header reads them (`/git/place`, HarnessV4_Git_Plan GW-D55). Fetched once a moment, never per event. `since`: when
   * the feed said the place moved — a read on its way that began before is not the answer; the newest read alone draws.
   * @param {any} chat @param {string} folder @param {{ since?: number }} [o]
   */
  async function loadGit(chat, folder, { since = 0 } = {}) {
    // The panel is the shown chat's: a chat not shown is read once it is shown, never read and its answer dropped.
    if (chat.id !== state.currentId) return;
    if (chat.gitAt && Date.now() - chat.gitAt < 8000) return;
    chat.gitAt = Date.now();
    const mine = (chat.gitSeq = (chat.gitSeq || 0) + 1);
    try {
      const chain = chat.chainId ? `&chain=${encodeURIComponent(chat.chainId)}` : "";
      // The header's read of the same place, where one is on its way (`apiShared`).
      const p = await apiShared(`/git/place?cwd=${encodeURIComponent(folder)}${chain}`, { since });
      if (chat.id !== state.currentId || mine !== chat.gitSeq) return;
      chat.git = p || null;
      refreshStatus(chat);
    } catch { if (mine === chat.gitSeq) chat.git = null; }
  }
  // A git mark read again behind the answer the page was given moved (`git-moved`, the slowness of 11-02): the header's
  // chip, the panel's Git section and a new chat's Works in ask again where they show that place, answered at once.
  onBus((msg) => {
    if (msg?.type !== "git-moved") return;
    headerModule.gitMoved(msg);
    transcript.placesMoved(msg);
    const chat = chatOf(state.currentId);
    const folder = chat?.cwd || folderIn.value.trim();
    if (!chat || !folder || !gitMovedFor(msg, "place", [folder, ...(/** @type {any} */ (chat.git)?.also || []).flatMap((/** @type {any} */ x) => [x.cwd, x.place])])) return;
    chat.gitAt = 0;
    void loadGit(chat, folder, { since: Date.now() });
  });

  return { paintStatus, goalAction, holdGoalNow, refreshStatus, storesFollow, loadTerminals };
}
