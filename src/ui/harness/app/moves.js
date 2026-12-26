// @ts-check
// A chat that moves: to another folder, or to another machine with its project and back (Continue on, Bring back). The
// sheets that ask, how far it is, what stands meanwhile, and what opens the chat where it went.
import { api, newSendId, VIEW_ONLY_REFUSED } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { watchItem, worktreeItem } from "../lib/chat-menu.js";
import { GUEST } from "../lib/visit.js";
import { atField, createMoveFollow } from "../lib/move-follow.js";
import { viewOf } from "../views/host.js";
import { chipStanding } from "../session-start.js";
import { dialog, confirmDialog } from "../lib/ui.js";
import { chatTagWords, placeName } from "../lib/labels.js";
import { moveSheet } from "../move-sheet.js";
import { moveOnSheet } from "../move-on-sheet.js";
import { bringBackSheet } from "../bring-back-sheet.js";
import { bringCalls } from "../lib/bring-back.js";
import { clockWords } from "../lib/space-dashboards.js";
import { comingOf, comingWords, endsOf, isUnderWay, moveCalls, moveCardOf } from "../lib/move-on.js";
import { createMoveCard } from "../conversation/move-card.js";
import { createSeenLine, madeName } from "../conversation/seen-line.js";
import { visualCard } from "../conversation/visual.js";
import { firstLine } from "../conversation/agent-card.js";
import { onScreen, routeFor } from "../lib/router.js";
import { withoutMove } from "../conversation/history.js";
import { onBus } from "../lib/bus.js";

/** @param {import("../app.js").Page} page */
export function createMoves(page) {
  const { baseModelOf, composer, errText, folderIn, headerModule, hydrate, landings, movingMark, rail, shell, sidebar,
    toast, transcript, viewOnlyPage, views, watchAsk, watchableOf } = page;

  /**
   * The chat in the place it moved to, or back to (HarnessV4_Git_Plan §12): its folder is the server's answer, and the
   * transcript, the header's chips and the panes are read again from there. The move this page asked for ends here, its
   * mark with it (`movingMark`).
   * @param {any} chat @param {string} cwd @param {string} said @param {{ done: () => void }} mark
   */
  async function movedTo(chat, cwd, said, mark) {
    chat.cwd = cwd;
    try {
      await hydrate(chat);
    } catch (e) {
      toast(errText(e), "err");
      // The read that tells the header the chat failed: its chip says the folder the chat moved to all the same — the old
      // one there would be read as a folder chosen for a new chat (`readySession`).
      if (chatOf(state.currentId) === chat) headerModule.setChat(chat);
    }
    mark.done();
    // The folder's own change: its leaf, the tool cards' paths and the git chips follow it.
    if (chatOf(state.currentId) === chat) folderIn.dispatchEvent(new Event("change"));
    sidebar.load();
    toast(said);
  }

  /**
   * Move the chat to a worktree, from its sheet (HarnessV4_Git_Plan §12, GW-D74): each move the sheet posts is this page's
   * from Move's press, by its own mark, until its own end has read the chat (`movedTo`) or the server refused it.
   * @param {any} c
   */
  function openMoveSheet(c) {
    /** The mark of the move the sheet posted last: its answer is the one `onMoved` hears. @type {{ done: () => void }} */
    let mark = { done: () => {} };
    moveSheet({
      chat: c,
      title: page.chatTitle(c),
      onToast: (msg, kind) => toast(msg, kind),
      hear: onBus,
      onMoving: (move) => {
        const own = (mark = movingMark(c));
        move.catch(() => own.done());
      },
      onMoved: (done) => {
        const running = (done.running || []).map((/** @type {any} */ s) => s.command);
        void movedTo(c, done.cwd, `Moved to ${placeName(done.cwd)}${running.length ? ` — still running in the old folder: ${running.join(", ")}` : ""}`, mark);
      },
    });
  }

  /** Continue on another machine: its calls, by the desktop app where this page is its window's own (lib/move-on.js). */
  const moveOn = moveCalls({ api, bridge: /** @type {any} */ (globalThis).filamentMachines?.move });
  /** The moves that say something over a box (lib/move-on.js `moveCardOf`), each by its transfer, as the feed says it. @type {Map<string, any>} */
  const movesNow = new Map();
  /** Those with a press of their card under way. @type {Set<string>} */
  const movesPressed = new Set();
  const moveCard = createMoveCard({ onAct: (act) => void moveAct(act) });
  /** The chat on screen stays on screen as it moves between machines (lib/move-follow.js). */
  const moveFollow = createMoveFollow({
    here: () => {
      const chat = page.deskGuest?.showing() || onScreen(location.hash) ? null : chatOf(state.currentId);
      if (!chat?.chainId) return null;
      return { chain: String(chat.chainId), free: viewOf(chat) === "chat" && chat.following !== false && !atField(document, shell.contentCol, shell.dock) };
    },
    there: () => {
      const on = onScreen(location.hash) ? null : page.deskGuest?.showing();
      return on ? { ...on, free: page.deskGuest?.view() === "chat" } : null;
    },
    openThere: (chain) => {
      const to = sidebar.liveRoute(chain);
      return to && page.deskGuest ? page.deskGuest.follow(to.machine, to.route) : null;
    },
    openHere: (chain) => void page.openSession((state.sessions || []).find((/** @type {any} */ s) => s.id === chain) || { id: chain, title: "", cwd: "" }, { push: true, view: "chat" }),
  });
  composer.asks.append(moveCard.el);
  // What the chat made and what its agent looked at, over all of its turns (conversation/seen-line.js): the last line over
  // the box, its lists opening above it. Asked of Filament as the chat is shown, and again as something is made or looked
  // at, as a turn ends, and as another window marks it.
  const seenLine = createSeenLine({
    ask: (chain) => api(`/sessions/${encodeURIComponent(chain)}/made`),
    send: (chain, change) => api(`/sessions/${encodeURIComponent(chain)}/made`, { method: "POST", body: change }),
    words: (n) => {
      const t = chatOf(state.currentId)?.turns?.find((/** @type {any} */ x) => x.n === n);
      return firstLine(chatTagWords(t?.brief ? String(t.brief.text || "") : t?.userText || ""));
    },
    onOpen: (name) => rail.openArtifactTab(name),
    onView: (x) => viewDrawn(x),
    onShow: (x) => {
      views.show("chat");
      void transcript.showMade(x).then((there) => { if (!there) toast("Where it was made is not in the chat now."); });
    },
    onError: (e) => toast(errText(e), "err"),
  });
  // A visitor's page has no list: what a chat made is told to the person whose chat it is.
  if (!GUEST) composer.asks.append(seenLine.el);
  /** The chat shown's line, or something of it moved: `chainId`, the chat it moved in. @param {string} chainId */
  function seenMoved(chainId) {
    const shown = chatOf(state.currentId)?.chainId;
    if (GUEST || !shown || String(shown) !== chainId) return;
    seenLine.show(String(shown));
    seenLine.soon();
  }
  /** What a run said, heard for the line: a call that handed the agent pictures, a picture drawn, an artifact. @param {any} chat @param {any[]} landed */
  function seenIn(chat, landed) {
    if (chat?.chainId && landed.some((e) => e.type === "visual" || (e.images?.length && (e.type === "tool-end" || e.type === "subagent-tool-end")))) seenMoved(String(chat.chainId));
  }
  onBus((msg) => {
    if (msg?.chainId && (msg.type === "made" || msg.type === "artifact" || (msg.type === "turn" && !msg.holder))) seenMoved(String(msg.chainId));
    // One another chat or the person published again, renamed, deleted or brought back is on this chat's list by its name.
    if (msg?.type === "hello" || (msg?.type === "artifact" && msg.change !== "data" && seenLine.has(String(msg.name)))) seenLine.soon();
  });
  /** A picture an agent drew, whole over the page: its card, as the chat draws it. @param {import("../conversation/seen-line.js").MadePicture} x */
  function viewDrawn(x) {
    const say = (/** @type {string} */ text) => {
      d.close();
      void page.intoBox(text);
    };
    const card = visualCard({ id: x.id, title: x.title }, { onAsk: say, onTell: say });
    const d = dialog({ title: madeName(x), body: card.el, wide: true, cls: "is-drawn" });
    card.show({ chain: chatOf(state.currentId)?.chainId || null, n: x.turn, session: x.own, title: x.title });
  }
  /** The newest move the chat goes with, its own or its lead's. @param {any} chat */
  const moveWith = (chat) => [...movesNow.values()].filter((m) => m.chats?.includes(String(chat?.chainId))).sort((a, b) => b.at - a.at)[0] ?? null;
  /** @param {any} chat */
  function paintMove(chat) {
    const move = chat?.chainId ? moveWith(chat) : null;
    moveCard.paint(moveCardOf(move), !!move && movesPressed.has(move.transfer));
    if (chat?.away) page.paintStandIn(chat);
  }
  /** What the bar's rows say of the chats on their way here, in a word. */
  const comingKey = () => JSON.stringify([...movesNow.values()].filter((m) => m.here).map((m) => [m.transfer, comingWords(m)]));
  let comingDrawn = "[]";
  function paintComing() {
    const key = comingKey();
    if (key === comingDrawn) return;
    comingDrawn = key;
    sidebar.comingMoved();
  }
  /** How the coming here of a chat ended, for a person who looks at another. @param {any} move */
  function saidComing(move) {
    const machine = String(move.of.id).toLowerCase();
    const there = page.deskGuest?.showing();
    if (chatOf(state.currentId)?.chainId === move.chat || (there?.machine === machine && there.chain === move.chat)) return;
    const name = sidebar.deskChat(machine, move.chat)?.title || sidebar.chatNow(move.chat).title;
    const chat = name ? `“${name}”` : "The chat";
    if (move.state === "done") toast(`${chat} is on this computer now`);
    if (move.state === "failed") toast(`${chat} did not come from ${move.of.name}: ${move.error?.words || "it could not go on"}`, "err");
  }
  /** A move as Filament says it now: kept while its card says something. @param {any} move */
  function moveHeard(move) {
    if (move.here && isUnderWay(movesNow.get(move.transfer)) && !isUnderWay(move)) saidComing(move);
    if (moveCardOf(move)) movesNow.set(move.transfer, move);
    else movesNow.delete(move.transfer);
    paintMove(chatOf(state.currentId));
    paintComing();
    moveFollow.heard(move);
  }
  onBus((msg) => {
    if (msg?.type === "chat-move") moveHeard(msg.move);
    // What the feed said of them while it was down, or before this page heard it.
    if (msg?.type === "hello") void api("/moves").then((/** @type {any} */ r) => {
      const said = new Set(r.moves.map((/** @type {any} */ m) => m.transfer));
      for (const transfer of [...movesNow.keys()]) if (!said.has(transfer)) movesNow.delete(transfer);
      for (const move of r.moves) moveHeard(move);
      paintComing();
    }).catch(() => {});
  });
  /** A press on a move's card, or its row's menu. @param {"cancel" | "again" | "dismiss"} act @param {any} [move]  the shown chat's, where none is named */
  async function moveAct(act, move = moveWith(chatOf(state.currentId))) {
    if (!move || movesPressed.has(move.transfer)) return;
    const left = move.state === "cancelled";
    // One already taken back has nothing to end: its card goes, and what is left over there stays.
    if (act === "dismiss" && left) return moveHeard({ ...move, error: null });
    movesPressed.add(move.transfer);
    paintMove(chatOf(state.currentId));
    const at = { machine: endsOf(move).other.id, transfer: move.transfer, comes: !!move.here };
    try {
      moveHeard(await (act === "again" && !left ? moveOn.again(at) : moveOn.cancel({ ...at, left })));
    } catch (e) {
      toast(errText(e), "err");
    }
    movesPressed.delete(move.transfer);
    paintMove(chatOf(state.currentId));
  }
  /** A chat open here, as its sheet takes it. @param {any} c */
  const moverOf = (c) => ({ id: String(c.chainId), title: page.chatTitle(c), model: baseModelOf(c.model || ""), live: state.runningChains.has(String(c.chainId)) });
  /**
   * Its sheet, for a chat open here or not; `comes`, for one that is on that machine and is to continue here.
   * @param {{ id: string, title: string, model: string, live: boolean }} chat @param {{ id: string, name: string } | null} [comes]
   * @param {string} [first]  the machine it was asked to go on on @param {string} [branch]  a new branch asked for there
   */
  function openMoveOn(chat, comes = null, first = "", branch = "") {
    moveOnSheet({
      chat,
      comes,
      first,
      branch,
      calls: moveOn,
      newTransfer: newSendId,
      hear: onBus,
      onGoing: (move) => {
        moveHeard(move);
        if (chatOf(state.currentId)?.chainId !== chat.id) toast(`${chat.title ? `“${chat.title}”` : "The chat"} is on its way ${comes ? "here" : `to ${move.to.name}`}`);
      },
      onPair: () => void (location.hash = routeFor("settings", { section: "machines" })),
    });
  }

  /** Those that wait for the left bar's list to hold a chat (`whenListed`), heard as it is read. @type {Set<() => void>} */
  const listWaits = new Set();
  /** How long the list has to hold it. */
  const LISTED_MS = 10_000;
  /** What only the list does for a chat, once it lists it; null where it does not in time. @param {string} id @returns {Promise<ReturnType<typeof sidebar.listActs>>} */
  const whenListed = (id) => new Promise((resolve) => {
    const done = (/** @type {ReturnType<typeof sidebar.listActs>} */ acts) => {
      clearTimeout(timer);
      listWaits.delete(look);
      resolve(acts);
    };
    const look = () => {
      const acts = sidebar.listActs(id);
      if (acts) done(acts);
    };
    const timer = setTimeout(() => done(null), LISTED_MS);
    listWaits.add(look);
    look();
  });
  /**
   * An item of a chat's menu its address asks for (lib/router.js `TASK_ACTS`), as another machine's left bar presses it:
   * the chat read, the item as its own menu here has it — off, why is said. @param {string} id @param {import("../lib/router.js").TaskAct} act
   */
  async function actOn(id, act) {
    if (viewOnlyPage()) return void toast(VIEW_ONLY_REFUSED, "err");
    const acts = await whenListed(id);
    const chat = page.chatByChain(id);
    if (chat) await landings.get(chat);
    if (!chat || chatOf(state.currentId) !== chat) return;
    if (act === "fork") return page.forkHere();
    if (act === "watch") return watchHere(chat);
    const item = act === "project"
      ? acts?.moves?.find((/** @type {any} */ i) => i.label === "Move to project…") ?? { disabled: true, desc: "This chat goes to no other project" }
      : worktreeItem(true, !!chat.live, () => openMoveSheet(chat));
    if (item.disabled) toast(item.desc);
    else item.onClick();
  }
  /** Watch this chat…, asked for by the chat's address: a project's Space it would make is asked about first, as its menu says it beside the item. @param {any} chat */
  async function watchHere(chat) {
    const can = watchableOf(chat);
    const item = watchItem({ has: true, pinned: false, archived: false, thread: false, live: false, viewOnly: false }, { can, run: () => void watchAsk() });
    if (item.disabled) return toast(item.desc);
    if (can === "make" && !(await confirmDialog({ title: "Create a Space for this project?", description: "A watcher lives in its chat's project's Space, and this one has none yet. The request for the watcher is drafted in the message box, for you to send.", confirmLabel: "Create" }))) return;
    item.onClick();
  }

  /** The sheet of another machine's chat that is to go on here, as its row, its own menu in place and Ctrl+K ask for it. @param {string} machine  as the app keeps it @param {string} chain */
  async function takeHere(machine, chain) {
    // One the window's list does not tell is asked for among those this Filament reaches itself.
    const of = sidebar.deskEvery().find((m) => m.id === machine) ?? (await moveOn.places().catch(() => [])).find((m) => m.id.toLowerCase() === machine);
    if (!of) return void toast("No machine that is paired here has that chat", "err");
    const c = sidebar.deskChat(machine, chain);
    openMoveOn({ id: chain, title: c?.title || "", model: "", live: !!c?.live }, { id: of.id, name: of.name });
  }
  /** The machines' loads are being asked for, for a press of an overloaded machine's Move…. */
  let moveOffAsks = false;
  /**
   * A chat that takes much of an overloaded machine, to go on elsewhere: one of this machine's by its sheet, which picks
   * the machine that suits it best; one of another's here — or, where this machine runs short itself and a third does
   * not, by its sheet there. A press while the last one still asks for the machines' loads, or over a dialog, is that one's.
   * @param {string} machine  "" for this one @param {string} chain
   */
  async function moveOff(machine, chain) {
    if (moveOffAsks || document.querySelector(".zc-dialog-overlay")) return;
    if (!machine) return continueChat(`${chain}/on-`);
    moveOffAsks = true;
    const loads = await Promise.resolve(/** @type {any} */ (globalThis).filamentMachines?.machineLoads?.()).catch(() => null);
    moveOffAsks = false;
    if (document.querySelector(".zc-dialog-overlay")) return;
    /** @param {string} id */
    const gauges = (id) => /** @type {{ short: boolean }[] | null | undefined} */ (loads?.[id]?.gauges);
    const roomy = (/** @type {string} */ id) => !!gauges(id) && !gauges(id)?.some((g) => g.short);
    const m = sidebar.deskEvery().find((x) => x.id === machine);
    if (m && gauges("local")?.some((g) => g.short) && sidebar.deskEvery().some((x) => x.id !== machine && roomy(x.id))) return void sidebar.openAt(m, routeFor("task", { id: chain, act: "move" }));
    return takeHere(machine, chain);
  }
  /** The chat shown in place, where it can be taken here: that machine's own, no thread of another, not on its way already. */
  function takeable() {
    const on = onScreen(location.hash) ? null : page.deskGuest?.showing();
    if (!on?.chain) return null;
    const c = sidebar.deskChat(on.machine, on.chain);
    return c?.thread || c?.away || comingOf(movesNow.values(), on.machine, on.chain) ? null : { machine: on.machine, chain: on.chain };
  }

  /**
   * The machine to ask for a chat this computer's list says is another's: the one that has it now, where it moved on from
   * the first and this window keeps that one too. @param {string} id @param {{ id: string, name: string }} to
   */
  function machineToAsk(id, to) {
    const live = sidebar.liveOf(id);
    return live && !live.away ? { id: live.machine.id, name: live.machine.name } : to;
  }
  /** Whether two machines are one, by their ids. @param {{ id: string }} a @param {{ id: string }} b */
  const sameMachine = (a, b) => String(a.id).toLowerCase() === String(b.id).toLowerCase();

  /**
   * What a chat another machine has takes from its menu here (lib/chat-menu.js); nothing for one this computer has, or
   * that is on its way there. @param {string} id @param {() => void} [copy]  its copy here opened
   */
  function elsewhereActs(id, copy) {
    const row = (state.sessions || []).find((/** @type {any} */ s) => s.id === id);
    if (row?.away?.standing !== "given") return {};
    const rests = !isUnderWay(moveWith({ chainId: id })) && !sidebar.liveOf(id)?.away;
    const on = machineToAsk(id, row.away.to);
    return { elsewhere: {
      here: rests ? () => openMoveOn({ id, title: String(row.title || row.preview || ""), model: baseModelOf(row.model || ""), live: false }, on) : null,
      // What changed is read by the move that took the chat from here: of the machine that one went to.
      bring: rests && sameMachine(on, row.away.to) ? () => openBringBack(row.away, String(row.cwd || "")) : null,
      ...(copy ? { copy } : {}),
    } };
  }

  /**
   * What the command line gave a link for, the yes to it being the person's press (cli/continue-tools.js): the sheet of
   * that chat, as its own menu and bar open it. @param {string} ref
   */
  async function continueChat(ref) {
    const [id, act] = ref.split("/");
    // One of another machine's, which may never have been here.
    if (act.startsWith("here-")) return void takeHere(act.slice(5).toLowerCase(), id);
    /** @type {any} */
    let row;
    try {
      row = (await api(`/memory/sessions?kind=interactive,fork&ids=${encodeURIComponent(id)}`)).sessions?.find((/** @type {any} */ s) => s.id === id);
    } catch (e) {
      return void toast(errText(e), "err");
    }
    if (!row) return void toast("That chat is not here any more", "err");
    const chat = { id, title: String(row.title || row.preview || ""), model: baseModelOf(row.model || ""), live: state.runningChains.has(id) };
    if (act.startsWith("on-")) return row.away ? void toast(`It is ${row.away.to.name}'s: move it on from there`) : openMoveOn(chat, null, act.slice(3));
    if (row.away?.standing !== "given") return void toast("That chat is on this machine");
    if (act === "here") openMoveOn(chat, machineToAsk(id, row.away.to));
    else openBringBack(row.away, String(row.cwd || ""));
  }

  /** Bring back changes, from a chat that is on another machine now (app/bring-back.js): what the server says of each move's, by its transfer. */
  const bringing = bringCalls({ api, bridge: /** @type {any} */ (globalThis).filamentMachines?.move });
  /** @type {Map<string, { now: any, last: any } | null>} */
  const brings = new Map();
  /** @param {{ of: string, now: any, last: any }} b */
  function bringHeard(b) {
    const had = brings.get(b.of);
    brings.set(b.of, b);
    const chat = chatOf(state.currentId);
    if (chat?.away?.transfer !== b.of) return;
    page.paintStandIn(chat);
    // Files came into the project, or left it.
    if (had && b.last && (b.last.bring !== had.last?.bring || b.last.state !== had.last.state)) headerModule.refreshGit();
  }
  /** Read once for a chat shown, then heard. @param {string} transfer */
  function readBrings(transfer) {
    if (brings.has(transfer)) return;
    brings.set(transfer, null);
    void bringing.get(transfer).then(bringHeard, () => brings.delete(transfer));
  }
  onBus((msg) => {
    if (msg?.type === "chat-bring") bringHeard(msg.bring);
    if (msg?.type !== "hello") return;
    brings.clear();
    const away = chatOf(state.currentId)?.away;
    if (away?.standing === "given") readBrings(away.transfer);
  });
  /** A moment that may be days ago, as a chat's bar says it. @param {number} at */
  const dayClock = (at) => clockWords(at, Date.now());
  /** @param {any} away @param {string} folder */
  const openBringBack = (away, folder) =>
    bringBackSheet({ transfer: away.transfer, machine: away.to, since: dayClock(away.at), folder: placeName(folder), calls: bringing, newBring: newSendId, clock: dayClock, hear: onBus, onDone: (said) => toast(said) });
  /** The last bring gone on with, or taken back. @param {"put" | "undo"} what @param {string} transfer @param {string} bring */
  async function bringAct(what, transfer, bring) {
    try {
      bringHeard(await bringing[what](transfer, bring));
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  /** Take the chat's newest move back, from its row (HarnessV4_Git_Plan GW-D79). @param {any} chat @param {any} b */
  async function moveBackIn(chat, b) {
    // The move is this page's from the press, by its own mark: the feed's release of it reads nothing beside its own end.
    const mark = movingMark(chat);
    try {
      const r = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/move/back`, { method: "POST", body: { id: String(b.id) } });
      // The row goes with the move: a turn this page keeps its own copy of would hold it through the hydrate.
      withoutMove(chat.turns, String(b.id));
      await movedTo(chat, r.cwd, `Moved back to ${placeName(r.cwd)}${r.left ? ` — ${r.left}` : ""}`, mark);
    } catch (e) {
      mark.done();
      toast(errText(e), "err");
    }
  }

  /**
   * Show on an unborn chat's switch what it stands on (D15, HarnessV4_Settings_Plan HS-D48; `chipStanding`), and
   * nothing for a chat that is not on screen.
   * @param {import("../state.js").Chat} chat
   */
  function showStanding(chat) {
    if (chat.chainId || chat.id !== state.currentId) return;
    const { mode, note } = chipStanding(chat, state.newChatMode);
    composer.setPermissionMode(mode);
    composer.setPermissionNote(note);
  }

  return { openMoveSheet, openMoveOn, moverOf, elsewhereActs, moveOn, sameMachine, moveHeard, moveBackIn,
    showStanding, takeable, takeHere, movesNow, movesPressed, comingKey, moveAct, moveFollow, listWaits, moveOff,
    seenIn, seenLine, paintMove, readBrings, brings, dayClock, moveWith, machineToAsk, bringAct, openBringBack,
    seenMoved, continueChat, actOn };
}
