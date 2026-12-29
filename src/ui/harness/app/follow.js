// @ts-check
// A turn that runs while this page did not send it: found and followed to its end, steers given and taken back, who writes
// in the chat when it is open twice, and what a gap in the feed missed.
import { api, noteSendId, followRun, whenReadOnly } from "../lib/api.js";
import { applyWords } from "../lib/stream.js";
import { TAB_ID, acting, whenShown, writerClaim } from "../lib/tab.js";
import { createInSight } from "../lib/in-sight.js";
import { settingsFollower } from "../live-topic.js";
import { state, chatOf, draftFor, saveDraft, draftFilesFor, saveDraftFiles } from "../state.js";
import { LIVE_LOST_WORDS } from "../conversation/timeline.js";
import { notifyRunEnded, ensureNotificationPermission } from "../notify.js";
import { queueUnheard } from "../lib/queue-rules.js";
import { noteUnseenTurn } from "../lib/release.js";
import { pageShown, whenPageShown } from "../lib/page-shown.js";
import { watchLive } from "../lib/live-watch.js";
import { pageSaid } from "../lib/page-said.js";
import { createRunDraw } from "../lib/run-draw.js";
import { createReplayHold } from "../lib/replay-hold.js";
import { createHeldSteers } from "../lib/held-steers.js";
import { pictureUrl } from "../lib/picture-view.js";
import { stoppedToAsk, turnNumbered, newestOnRecord } from "../conversation/history.js";
import { onBus } from "../lib/bus.js";

/** @param {import("../app.js").Page} page */
export function createFollow(page) {
  const { POPPED, browserHears, coach, coachRead, composer, connectorNotice, errText, followConnectors, hydrate,
    mcpRecovery, measureNow, measureReply, meterHears, movesHere, movingHeard, opening, ownAgentMoved, packAgain,
    rail, readSwitch, settleSpeed, sidebar, toast, tours, transcript, viewOnlyPage, views } = page;

  /** How many failed reads running a catch-up tries before it leaves the transcript as drawn: about 12 s of backing off. */
  const FOLLOW_TRIES = 8;
  /**
   * Another tab's turn on the open session, drawn here live (decision 22: a following tab draws everything) — and, as the
   * chat is shown again, a turn that ran on it while another chat was shown (`readsOnShow`). Its holder
   * rides the feed the moment the turn takes the session, a beat before the turn's message is in the transcript: the
   * transcript is read until it shows the open turn (the hydrate then follows its run, and settles it at the end) or the
   * turn is over (the last read drew it whole), backing off to two seconds between reads. One catch-up per chat. Out of
   * sight it reads nothing (the owner's Mac of 11-14: a page kept hidden read a long chat's transcript every two seconds
   * while another window's turn held it): the chat shown is read once as the page shows again (`catchUpOnShow`). A turn
   * its coding agent began by itself is followed out of sight still: the page that follows it says its end out loud.
   * @param {any} chat
   */
  async function followElsewhere(chat) {
    if (chat.catchingUp) return;
    chat.catchingUp = true;
    try {
      let failed = 0;
      for (let wait = 250; ; wait = Math.min(2000, wait * 2)) {
        if (chat.live || chatOf(state.currentId) !== chat) return;
        if (!pageShown() && !chat.view?.holder?.own) return void catchUpOnShow();
        try {
          await hydrate(chat);
          if (chat.live || chat.view?.holder?.window !== "harness") return;
          failed = 0;
        } catch (e) {
          // A failed read is read again, backing off as these reads do, while the chat is shown — as a turn's run is polled
          // again (followLiveTurn): a turn that ends elsewhere asks for no read here, so nothing else would draw it. A
          // session that does not exist is read no more, and a failure FOLLOW_TRIES reads running leaves the transcript as
          // drawn, for the next holder change to ask again.
          if (String(/** @type {any} */ (e)?.status) === "404" || /404|no such session/i.test(errText(e))) return;
          if (++failed >= FOLLOW_TRIES) return;
        }
        await new Promise((r) => setTimeout(r, wait));
      }
    } finally {
      chat.catchingUp = false;
    }
  }
  /**
   * The chat on screen read again once the page shows again, where a read of it waited while the page was out of sight
   * (lib/page-shown.js): what ran on it meanwhile is drawn, and a turn another window still runs on it is followed from
   * there (`followElsewhere`). However many reads waited, it is one. A chat being opened reads itself (openSession).
   */
  function catchUpOnShow() {
    whenPageShown("the chat shown", () => {
      const c = chatOf(state.currentId);
      if (c?.chainId && !c.live && !opening.has(c)) void followElsewhere(c);
    });
  }
  // The open chat's settings document moved elsewhere (another tab, a `/set`): the feed says so with the
  // new hash, the view reads the document again unless it holds that hash, and every widget repaints from it (BUG-10
  // P9). Another chat's view is read when it is opened.
  onBus((msg) => {
    if (msg?.type !== "settings") return;
    const chat = chatOf(state.currentId);
    if (!chat?.chainId || chat.chainId !== msg.chainId) return;
    chat.settingsFollow ||= settingsFollower({ held: () => chat.view?.settings?.hash || null, read: () => page.refreshSessionDoc(chat) });
    chat.settingsFollow(msg.hash);
    if (mcpRecovery.el.childElementCount) void mcpRecovery.refresh();
  });
  /** Where this page is, as the server last said it: this computer, or a paired machine. @type {any} */
  let writingHere = null;
  // What a write made as the person acts here takes over: the chat on screen alone (lib/tab.js `takeNow`).
  whenShown(() => chatOf(state.currentId)?.chainId || null);
  /** Whether the chat on screen is in the person's sight, said with each ask for it and as it moves. */
  const inSight = createInSight({ onMove: () => { if (chatOf(state.currentId)?.chainId) claimWriting("peek"); } });
  /** When the page last said which chat it shows. */
  let saidAt = 0;
  /** How long ago it left that chat, as another came on screen: a chat opened is said once it has landed (open-session.js). */
  const leftMs = () => {
    const since = Math.min(...[...state.chats.values()].map((c) => Number(c.shownAt) || 0).filter((at) => at > saidAt));
    return Number.isFinite(since) ? Date.now() - since : 0;
  };
  const claim = writerClaim({
    send: (chainId, how) => {
      const body = { chainId, ...(how === "take" ? { take: true } : how === "peek" ? { peek: true } : {}), ...inSight.said(), leftMs: leftMs() };
      const at = Date.now();
      return api("/tabs/open", { method: "PUT", body }).then((/** @type {any} */ answer) => {
        saidAt = at;
        return answer;
      });
    },
    onAnswer: (answer) => {
      page.writing = { chainId: answer?.chainId ?? null, you: answer?.you === true, writer: answer?.writer ?? null, where: answer?.where ?? null };
      if (answer?.here) writingHere = answer.here;
      paintWriting();
    },
  });
  /**
   * Ask for the session on screen: to write it if none does (`open`), to take it (`take`), or only who writes it (`peek`).
   * @param {"peek" | "open" | "take"} [how]
   */
  function claimWriting(how = "open") {
    // A popped pane's window is no tab of its own (BS4): the main window writes its chat. A view-only device's page
    // writes none, and claims none (the server refuses it the claim).
    if (POPPED || viewOnlyPage()) return;
    claim(chatOf(state.currentId)?.chainId || null, how);
  }
  /** Another tab writes the open session: this one follows it. */
  function readOnlyNow() {
    const chainId = chatOf(state.currentId)?.chainId || null;
    return !!chainId && page.writing.chainId === chainId && !page.writing.you && !!page.writing.writer;
  }
  /**
   * Whether what this window would write now waits or is refused: another tab writes the open session and the person is
   * not acting here. The person acting here takes it over, and the write goes (its request takes it at the server too).
   */
  function followsStill() {
    if (!readOnlyNow()) return false;
    if (!acting()) return true;
    claimWriting("take");
    return false;
  }
  /** Where the open session is written from, in words: on another machine by its name, else in another window. */
  const openWhere = () => (page.writing.where?.name && page.writing.where.key !== writingHere?.key ? `on ${page.writing.where.name}` : "in another window");
  /** What a write refused here is told, where the person did not act. */
  const readOnlyWords = () => `This chat is open ${openWhere()} — type or send here to take it over`;
  function paintWriting() {
    followConnectors();
    composer.setReadOnly(readOnlyNow(), `Open ${openWhere()} — type here to take it over`);
  }
  /** The events feed's first hello is the page's start; each after it, a reconnect (a sleep, Filament restarting). */
  let feedHeard = false;
  /**
   * The events feed came back: what it said while it was down was never heard — a turn that ran, a wake, a resume after a
   * restart, a coding agent's tasks that changed (`setAgentTasks`). The chats the page keeps are read again as they are
   * shown (lib/release.js `noteUnseenTurn`), the open one now, where nothing of its own runs — or, while its first read is
   * on its way, once that read has landed (openSession); one whose own turn runs is read at that turn's end
   * (`hydrateAfterSend`).
   */
  function afterFeedGap() {
    void mcpRecovery.refresh();
    void packAgain();
    const shown = chatOf(state.currentId);
    const drawing = shown && !opening.has(shown) ? shown : null;
    const at = Date.now();
    for (const c of state.chats.values()) {
      // A move the feed told of may have ended while it was down: its chat's next read has it where it moved.
      if (movingHeard.has(c) && !movesHere(c)) c.movedAt = at;
      // So may a change of its model or effort the page keeps, what a running turn runs on, or a move to another engine:
      // read again, the move kept where the server says it is still on its way (`readSwitch`).
      if (c.chainId && (c === drawing || c.switching?.move || c.switching?.pending || c.switching?.on)) void readSwitch(c, { gap: true });
      if (c.live) c.hydrateAfterSend = true;
      else noteUnseenTurn(c, drawing, at);
    }
    if (drawing?.chainId && !drawing.live) followElsewhere(drawing);
    // Filament may have started again: the tips' file is read anew, and replays where it says so.
    if (tours()) void coach.reload().then(coachRead);
  }
  onBus((msg) => {
    if (msg?.type === "hello") {
      // The page's start asks for the chat it shows. A reconnect asks again for one this window wrote — the server let
      // it go as the stream closed —, and only who writes any other: a window nobody uses never takes a chat back.
      const wrote = !feedHeard || (page.writing.you && page.writing.chainId === (chatOf(state.currentId)?.chainId || null));
      if (feedHeard) afterFeedGap();
      feedHeard = true;
      return claimWriting(wrote ? "open" : "peek");
    }
    if (msg?.type !== "writer") return;
    const chainId = chatOf(state.currentId)?.chainId || null;
    if (!chainId || chainId !== msg.chainId) return;
    // Let go (no tab): the session is free, and this window takes it only as the person writes in it.
    page.writing = { chainId, you: !!msg.tab && msg.tab === TAB_ID, writer: msg.tab || null, where: msg.tab ? msg.where ?? null : null };
    paintWriting();
  });
  whenReadOnly(() => claimWriting("peek"));

  /** The run log's word on a run, for the live view's watchdog: its meta, or null when the log knows no such run.
   *  @param {string} id */
  const runLookup = (id) => api(`/runs/${encodeURIComponent(id)}`).then((r) => r?.run || null, (e) => {
    if (/404/.test(errText(e))) return null;
    throw e;
  });
  /** The newest run event a live turn has heard. @param {any} live */
  const cursorOf = (live) => Number(live.events[live.events.length - 1]?.n) || 0;

  /**
   * A live turn's run is known: a message sent from now on steers it (sendMessage), and the composer says so while the
   * turn's chat is the one shown. A chat switched back to finds the kind on its live turn (selectChat). A coding
   * agent's run says whether its agent takes words into its running turn (HarnessV3-ACP AC3-1) or at its next step
   * (AC-D6) or queues them as Claude Code does (HarnessV3-FailurePoints §7.2), whether a note can interrupt it instead
   * (FP-D8), and names the agent — the one a queued note waits at, and the one whose own turn a message waits behind
   * (AC3-9).
   * @param {any} chat @param {any} live @param {{ kind: string, meta?: any }} run  the run's start: its kind and meta
   */
  function runKnown(chat, live, run) {
    live.runKind = run.kind;
    live.steer = run.meta?.steer || null;
    live.pictures = run.meta?.steerImages === true;
    live.interrupts = run.meta?.interrupts === true;
    live.weighs = run.meta?.weighs === true;
    live.agent = run.meta?.agent ? String(run.meta.agent) : null;
    live.upstream = run.meta?.upstream ? String(run.meta.upstream) : null;
    live.model = run.meta?.model ? String(run.meta.model) : live.model || null;
    live.own = run.meta?.own?.agent || null;
    live.unfollowed = false;
    if (chat.live === live && chatOf(state.currentId) === chat) {
      composer.setLive(true, liveRun(live));
      paintStop(chat);
      composer.setRunWindow(live.window || null);
    }
  }

  /** The Stop button of a turn already asked to stop, and Force stop once it is offered: the box forgets both when it shows a chat anew. @param {any} chat */
  function paintStop(chat) {
    const live = chat.live;
    if (!live?.stopSent) return;
    composer.setStopping(true, !!chat.compactAfter);
    if (live.forceOffered && !live.forceSent) composer.offerForce(true);
  }

  /**
   * The coding agent a live turn's run runs on, its account as the page keeps it (by the run's upstream); null for
   * Filament's loop, and where the page keeps no account of it. @param {any} live
   */
  const runAgentOf = (live) => (live?.runKind === "coding-agent" && live.upstream ? state.accounts.find((r) => r.upstream === live.upstream) || null : null);

  /**
   * What the composer is told of a live turn's run: none until it is known — or, for a turn followed from elsewhere
   * whose run the server does not hold, that there is none to follow (HarnessV4_Tasks U4). @param {any} live
   */
  const liveRun = (live) => (live?.runKind ? { kind: live.runKind, steer: live.steer || null, own: live.own || null, interrupts: !!live.interrupts, pictures: !!live.pictures, weighs: !!live.weighs } : live?.unfollowed ? { kind: "", unfollowed: true } : null);

  /**
   * Notes a turn ended before its agent took them — a coding agent's (HarnessV3-ACP AC3-1), and Filament's loop's, whose
   * notes a stop left unread were only marked so and never sent (the owner's of 11-09): they go out as the next message,
   * in the order sent, and their bubbles say so. A compact left
   * unread was about the turn that ended, and goes nowhere; nor does a note the person did not type. The tab that writes
   * the session sends them; one that follows it leaves them to that tab.
   * @param {any} chat @param {any} live @param {any} e  the run's `steer-unread`
   */
  function agentUnheard(chat, live, e) {
    if (e?.type !== "steer-unread" || (live.runKind !== "coding-agent" && live.runKind !== "agent-turn") || (page.writing.chainId === chat.chainId && !page.writing.you)) return;
    const ids = new Set(e.ids || []);
    // Only what the person typed: a note with a sender (`from`: a watcher's guidance, Filament's own word) is none of
    // their messages, and never goes out as one — a watcher's guidance Filament sends on itself (app/watchers/guidance.js).
    const list = live.turn.steers.filter((/** @type {any} */ s) => ids.has(s.id) && s.kind === "note" && !s.next && !s.destination && !s.delivery && !s.from);
    if (!list.length) return;
    for (const s of list) s.next = true;
    transcript.markSteers(live.turn);
    const said = list.length === 1 ? "The turn ended before the agent took your message — it goes out as the next one" : `The turn ended before the agent took ${list.length} messages — they go out next, in order`;
    // The turn each starts says it is a note sent again, which nobody pressed for (`via`, the owner's of 11-09): its first
    // send's row is on the run's `steer` event already.
    const via = (/** @type {any} */ s) => ({ row: "unread-note", by: /** @type {const} */ ("auto"), ...(live.runId ? { send: noteSendId(live.runId, s.id) } : {}) });
    // Its pictures go with it (HarnessV4_Tasks C22).
    if (!list.some((/** @type {any} */ s) => s.files?.length)) return unheardNext(chat, list.map((/** @type {any} */ s) => ({ text: s.text, files: [], via: via(s) })), said);
    void Promise.all(list.map(steerFiles)).then((files) => unheardNext(chat, list.map((/** @type {any} */ s, i) => ({ text: s.text, files: files[i], via: via(s) })), said));
  }

  /**
   * Notes the turn ended before its agent read them, into the chat's queue as its next messages (lib/queue-rules.js `queueUnheard`):
   * they go whatever ended the turn, a stop's too — they were sent into it, and their toast says they go (the hunt of
   * 11-09: a stop's pause held them for Continue) —, and at once where the run said so only after the turn's end. Another
   * chat shown, they wait in their own chat's queue, which sends them as `endedElsewhere` would.
   * @param {any} chat @param {import("../lib/queue-rules.js").QueuedMessage[]} texts @param {string} said  why, for the toast
   */
  function unheardNext(chat, texts, said) {
    if (chatOf(state.currentId) !== chat) {
      if (queueUnheard(page.queueOf(chat), texts, !chat.live)) void page.drainElsewhere(chat);
      return;
    }
    composer.enqueueUnheard(texts);
    toast(said);
  }

  /**
   * A steered message's pictures as the box attaches them: the page's own bytes, or — kept beside the run's log by their
   * ref (V4-D303) — read back from there. One neither holds is left out.
   * @param {any} s  its bubble @returns {Promise<any[]>}
   */
  async function steerFiles(s) {
    const names = Array.isArray(s.files) ? s.files : [];
    const out = [];
    for (const [i, name] of names.entries()) {
      const shot = s.shots?.[i];
      const own = /^data:([^;]+);base64,(.+)$/s.exec(String(shot?.src || ""));
      if (own) {
        out.push({ kind: "image", name: String(name), type: own[1], data: own[2], size: Math.floor((own[2].length * 3) / 4) });
        continue;
      }
      if (!shot?.ref) continue;
      try {
        const res = await fetch(pictureUrl(String(shot.ref)));
        if (!res.ok) continue;
        const blob = await res.blob();
        const data = await new Promise((resolve, reject) => {
          const rd = new FileReader();
          rd.onload = () => resolve(String(rd.result).split(",")[1] || "");
          rd.onerror = () => reject(rd.error);
          rd.readAsDataURL(blob);
        });
        if (data) out.push({ kind: "image", name: String(name), type: blob.type || "image/png", data, size: blob.size });
      } catch {}
    }
    return out;
  }

  /**
   * A message taken back from the running turn before its run took it (HarnessV4_Tasks C34): the run lets it go and its
   * bubble leaves; for Edit its words and pictures are back in the box, before what the box held, to change and send
   * again. One the run took meanwhile stays, and the run's words say why.
   * @param {any} turn @param {any} s  its bubble @param {boolean | "copy"} edit
   */
  async function takeBackSteer(turn, s, edit) {
    const chat = chatOf(state.currentId);
    const live = chat?.live;
    if (live?.turn !== turn && !chat?.turns?.includes(turn)) return;
    if (followsStill()) return void page.refuse(readOnlyWords());
    // Read before it is let go: the run's copy of a kept picture outlives the message, the page's own bytes are the bubble's.
    const files = edit ? await steerFiles(s) : [];
    if (files.length < (s.files?.length || 0) && edit && (s.destination || s.delivery))
      return void toast("A picture could not be recovered. Your draft and the original message are unchanged.", "err");
    if (edit !== "copy") {
      if (!live || live.turn !== turn || !live.runId) return void toast("The turn has ended: nothing waits on it any more", "err");
      try {
        await api(`/runs/${encodeURIComponent(live.runId)}/steer/${encodeURIComponent(String(s.id))}`, { method: "DELETE" });
      } catch (e) {
        return void toast(errText(e), "err");
      }
      turn.steers = turn.steers.filter((/** @type {any} */ x) => x.id !== s.id);
      transcript.markSteers(turn);
      if (!edit) return;
    }
    const text = String(s.text || "");
    if (chatOf(state.currentId) === chat) composer.takeBack(text, files);
    else {
      // The person went on to another chat meanwhile: back in this chat's own box, its draft, before what it holds.
      const had = draftFor(chat);
      saveDraft(chat, had ? `${text}\n\n${had}` : text);
      if (files.length) saveDraftFiles(chat, [...files, ...draftFilesFor(chat)]);
    }
    if (files.length < (s.files?.length || 0)) toast("A picture of it could not be read back — attach it again", "err");
  }

  /**
   * A turn that runs on another socket (a second tab, or this page after a reload mid-run): its run is followed
   * from the ring so the cards arrive live, and its words beside them (HarnessV3-Launch LD-D16), drawn as the sending
   * page draws its reply; when the run ends the transcript is fetched again for the final text. Its run is known once
   * the stream names it, as a send's own turn learns it: a message sent before then is held for it, one sent after
   * steers it. A turn still composing has no request yet: the poll that watches for its end follows its run once the
   * transcript names the request. A turn with no run (a plain model) is polled until the server no longer names it
   * live, and what was held for it goes out as the next message.
   * @param {any} chat @param {{ requestId: string | null, startedAt: number }} liveInfo
   */
  /**
   * The word a turn's end is said in out of sight (`sayEnded`): a question or a yes it paused on, else how it ended — but
   * a message a card stopped waits for your answer, as a question does: nothing ran, so it neither completed nor failed
   * (the owner's of 11-01). @param {any} turn @returns {"done" | "error" | "paused" | "question"}
   */
  function endWord(turn) {
    if (turn.paused) return turn.paused.kind === "question" ? "question" : "paused";
    if (stoppedToAsk(turn.reply)) return "question";
    return turn.status === "error" ? "error" : "done";
  }
  /**
   * A turn that ended while the tab was hidden, said out loud: the notification, its chime.
   * @param {any} chat @param {string} status  done, error, paused or question
   */
  function sayEnded(chat, status) {
    notifyRunEnded({
      title: page.chatTitle(chat),
      status,
      onFocus: () => { if (chat.chainId) page.openSession({ id: chat.chainId, title: page.chatTitle(chat), cwd: chat.cwd }); },
    });
    ensureNotificationPermission();
  }

  /**
   * @param {any} chat @param {any} liveInfo
   * @param {boolean} [mine] this page's own send, followed again after its connection dropped: its end in a chat not shown
   *   sends that chat's next queued message, as the send's own end does; a turn found as a chat is read leaves its queue paused
   */
  function followLiveTurn(chat, liveInfo, mine = false) {
    const turn = newestOnRecord(chat.turns);
    if (!turn || !turn.past) return;
    turn.status = "streaming";
    turn.requestId = liveInfo.requestId || turn.requestId;
    turn.elsewhere = true;
    // Its run's log is read by the follow below, from its first event: the timeline's read of a past turn's cards would
    // read the same log again beside it, and each copy aligned onto the turn started the other's alignment over. A turn
    // whose run the live state names no run for yet — a reply asked for whole names it only as it ends — is the
    // timeline's to read meanwhile, as a past turn's cards are, and followed once the poll names it.
    if (liveInfo.requestId) turn.runRead = Promise.resolve();
    const aborter = new AbortController();
    /** @type {any} */
    const live = { turn, aborter, reply: null, runId: null, follower: null, events: [], stopSent: false, chat, elsewhere: true, usedAt: Number(liveInfo.startedAt) || Date.now(), held: createHeldSteers({ post: page.steerPost }) };
    chat.live = live;
    // Its first row says who took the chat over (lib/turn-words.js): the line at the foot goes.
    if (turn.by === "switch") transcript.drawSwitching(chat);
    transcript.startLive(live);
    if (chatOf(state.currentId) === chat) composer.setLive(true, null);
    page.nowIn(chat);
    if (chatOf(state.currentId) === chat) composer.setUsedAt(live.usedAt);
    // The turn drawn from its run's whole log, once a frame however many events land (the bug report's X1). What the
    // events say to the composer is said once they are drawn: a steer the log carries first is the turn's only then.
    const runDraw = createRunDraw((landed) => {
      transcript.applyEvents(turn, live.events);
      for (const e of landed) agentUnheard(chat, live, e);
      page.seenIn(chat, landed);
      page.nowIn(chat);
      // The panes and the views are the shown chat's: a turn running in a chat not shown leaves them as they are (a
      // switch draws them).
      if (chatOf(state.currentId) === chat) {
        rail.pulse();
        views.pulse();
      }
    });
    // Followed from its first event, a long run's replay passes every step it took: the turn's draws and its words wait
    // out of sight until it is in, then land at once (lib/replay-hold.js; the owner's of 11-16, tool calls "rapidly
    // showing up and hiding" under the newest words). Its words are drawn first, as a follow's first frame draws them.
    const replay = createReplayHold({
      onHold: () => {
        runDraw.hold();
        transcript.loading(turn, true);
      },
      onEnd: () => {
        if (chat.live === live && live.reply) transcript.drawBlocks(live, { redraw: true });
        transcript.loading(turn, false);
        runDraw.release();
        runDraw.now();
      },
    });
    const settle = async () => {
      if (chat.live !== live) return;
      runDraw.now(); // what landed last is drawn while the turn is live, as the rest was
      transcript.flushBlocks(live); // and the reply's last words, which its pace may hold back
      replay.end(); // and the words a replay still passing held back, drawn whole
      // Its follow heard the run's end: its log is all here and aligned, and the turn keeps the alignment alone, its
      // sub-agents' calls apart as a read of its run leaves them (timeline.js `letGoOfRun`), which the reading below takes
      // for the turn it makes anew (lib/turn-reads.js) rather than reading the log a third time.
      if (live.whole && !live.holed) transcript.letGoOfRun(chat, turn, live.events);
      chat.live = null;
      live.watch?.stop();
      page.nowIn(chat);
      // The words stopped: a frame still pending measures them now, for the speed the reply settles to.
      if (live.meterRaf) { cancelAnimationFrame(live.meterRaf); live.meterRaf = 0; measureNow(chat, live); }
      if (turn.liveLost) transcript.liveLost(turn, false);
      // The read a turn's end owes (`hydrateAfterSend`: its reply drawn from the transcript's copy, the feed came back
      // meanwhile) is the one below, asked once the turn is over.
      chat.hydrateAfterSend = false;
      // Where it ends: shown, the composer hears it; else its own queue does. Once the transcript says how it ended: a
      // stopped turn's queue waits for Continue.
      const unshown = chatOf(state.currentId) !== chat;
      // A message still held never met a run that could read it: it goes out as the next one (decision 2).
      page.requeueHeld(chat, live, live.held.release());
      if (chatOf(state.currentId) === chat) composer.setLive(false);
      let read = true;
      try { await hydrate(chat); } catch { read = false; }
      const endedAs = read ? turnNumbered(chat.turns, turn.n)?.status : live.stopSent ? "stopped" : "done";
      const endedBy = chat.paused ? "paused" : endedAs === "error" || endedAs === "stopped" ? endedAs : "done";
      if (chatOf(state.currentId) === chat && !chat.live) composer.setLive(false, null, endedBy);
      else if (mine || !unshown) page.endedElsewhere(chat, endedBy);
      // The transcript says what the turn was: Filament's own answer to a command keeps the speed of the reply before it.
      settleSpeed(chat, live, !newestOnRecord(chat.turns)?.command);
      // A turn its agent began by itself (HarnessV3-ACP AC3-9) is no tab's send: the tab that writes the session says
      // its end out loud, as a send's own end is said.
      if (turn.own && document.hidden && !(page.writing.chainId === chat.chainId && !page.writing.you)) {
        sayEnded(chat, turnNumbered(chat.turns, turn.n)?.status === "error" ? "error" : "done");
      }
      sidebar.chatsMoved([chat.chainId]);
    };
    /** @param {string} runId */
    const followTheRun = (runId) => {
      turn.requestId = runId;
      live.watch?.stop();
      /** The stream named the run: the composer says what a message does to it, and what was held goes to it. @param {any} run */
      const onRun = (run) => {
        if (chat.live === live) replay.begin(run?.events, cursorOf(live));
        if (live.runId || chat.live !== live) return;
        live.runId = runId;
        turn.runId = runId;
        runKnown(chat, live, run);
        page.deliverHeld(chat, live);
      };
      // The server holds no such run (it is not registered yet, or its log was swept; HarnessV4_Tasks U4, fable51's F4):
      // the follow is let go, so the poll follows again once the transcript names the turn's request, and the composer
      // stops saying the turn is starting — what is typed waits for its end.
      const onMissing = () => {
        if (chat.live !== live || live.runId) return;
        live.watch?.stop();
        live.watch = null;
        live.follower = null;
        live.unfollowed = true;
        if (chatOf(state.currentId) === chat) composer.setLive(true, liveRun(live));
      };
      /** @param {any} e */
      const onEvent = (e) => {
        live.watch?.heard();
        if (e?.type === "speed") return meterHears(chat, live, e); // of the moment alone: the turn keeps none
        const newest = live.events[live.events.length - 1];
        if (e?.n != null && newest?.n != null && e.n <= newest.n) return; // a follow again overlaps the last one's tail
        live.events.push(e);
        ownAgentMoved(chat, e);
        meterHears(chat, live, e);
        browserHears(chat, e);
        connectorNotice(chat, e);
        runDraw.add(e);
        replay.heard(e?.n);
      };
      // The words so far, then each piece. A whole set lands on the blocks already drawn, any of which it may have grown;
      // while a replay passes, they wait with its draws.
      const onWords = (/** @type {any} */ w) => {
        live.reply = applyWords(live.reply, w);
        replay.brought();
        if (!replay.holding) transcript.drawBlocks(live, { redraw: Array.isArray(w.blocks) });
        measureReply(chat, live);
      };
      const onRunEnd = () => {
        if (chat.live === live) live.whole = true;
        settle();
      };
      // A log with a hole is no whole log: the turn keeps it, and a later reading reads it again.
      const onGap = () => void (live.holed = true);
      const follow = (/** @type {number} */ since) => followRun(runId, { since, words: true, onRun, onEvent, onWords, onGap, onMissing, onRunEnd, onDone: () => {} });
      live.follower = follow(0);
      // The watchdog (F3 item 16): a view that heard nothing while the run's log grew follows the run again from its
      // cursor, and is said to be lost only where a look later finds it behind still (HarnessV4_Tasks B15).
      const followAgain = () => {
        live.follower?.stop();
        live.follower = follow(cursorOf(live));
      };
      live.watch = watchLive({
        runId: () => (chat.live === live ? runId : null),
        cursor: () => cursorOf(live),
        lookup: runLookup,
        onBehind: followAgain,
        onLost: () => {
          if (!turn.liveLost) pageSaid("status", LIVE_LOST_WORDS, String(chat.chainId || ""));
          transcript.liveLost(turn, true);
          followAgain();
        },
        onBack: () => transcript.liveLost(turn, false),
      });
    };
    if (liveInfo.requestId) followTheRun(liveInfo.requestId);
    // The run may end without an event this page sees (no run at all, or the ring swept): the session is the truth. Its
    // live state alone is read, the turn the transcript says runs: the transcript's newest turn came with it, unread.
    const poll = async () => {
      if (chat.live !== live) return;
      try {
        const st = await api(`/sessions/${encodeURIComponent(chat.chainId)}/live-state`);
        if (!st.live) return settle();
        if (!live.follower && st.live.requestId) followTheRun(String(st.live.requestId));
      } catch {}
      setTimeout(poll, 2500);
    };
    setTimeout(poll, 2500);
  }

  /** The header's Reload session: fetch the session's transcript again. */
  async function reloadSession() {
    const c = chatOf(state.currentId);
    if (!c?.chainId) { toast("Send a message first: this chat has no session yet"); return; }
    try {
      await hydrate(c, { whole: true });
      toast("Session reloaded");
    } catch (e) {
      toast(errText(e), "err");
    }
  }

  return { reloadSession, runAgentOf, readOnlyNow, takeBackSteer, claimWriting, outOfSight: inSight.outOfSight, followsStill, readOnlyWords,
    followLiveTurn, catchUpOnShow, followElsewhere, liveRun, paintStop, paintWriting, agentUnheard, runKnown,
    cursorOf, runLookup, sayEnded, endWord };
}
