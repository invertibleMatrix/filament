// @ts-check
// A message sent: checked, laid into the conversation, posted, its stream drawn as it comes, and settled as the run ends,
// is cut or is lost; one steered into a running turn; and the next that waits.
import { api, postTurn, newSendId, followRun } from "../lib/api.js";
import { waitingToast } from "../waiting.js";
import { state, chatOf, applySessionView, draftFor, saveDraft } from "../state.js";
import { picturesSent } from "../lib/site-talk.js";
import { GUEST } from "../lib/visit.js";
import { LIVE_LOST_WORDS } from "../conversation/timeline.js";
import { withoutAsked } from "../conversation/interaction.js";
import { VIEW_ONLY_WORDS } from "../composer/composer.js";
import { messageContent } from "../composer/attachments.js";
import { queueState, queueAdd, turnEnded, turnSettled, queueRestored, awayNext, awayBack, queuedText, queuedFiles, queuedOverrules, queuedAnswer, queuedVia } from "../composer/queue.js";
import { keptLostWords } from "../composer/kept-queue.js";
import { offeredId, prettyModel } from "../lib/families.js";
import { noteUnseenTurn } from "../lib/release.js";
import { toast as noticeToast } from "../lib/ui.js";
import { agentQueuesWords, agentTakesWords, steerForkOf, STEER_FORK_USAGE, steerForkRefusal } from "../lib/labels.js";
import { watchLive, LIVE_QUIET_MS } from "../lib/live-watch.js";
import { pageSaid } from "../lib/page-said.js";
import { createRunDraw } from "../lib/run-draw.js";
import { createHeldSteers } from "../lib/held-steers.js";
import { SENT_TYPES } from "../lib/picture-view.js";
import { routeFor } from "../lib/router.js";
import { takeAccountReceipt, placeBoundary, holdsRow, newerCompaction, runningOn, endedOn, unsent, stoppedToAsk, nextNumber, renumbered, turnNumbered, newestOnRecord } from "../conversation/history.js";
import { FLOW_USAGE, flowWordsOf } from "../lib/flow.js";
import { planWordsOf } from "../lib/plan-ask.js";
import { holdWhileShown } from "../../lib/put-away.js";
import { usesIn } from "../lib/agent-cards.js";
import { overrulesSent } from "../composer/overrule-line.js";

/** @param {import("../app.js").Page} page */
export function createSend(page) {
  const { BRIEF_AGAIN_LATER, againMark, agentCards, agentUnheard, armWaiting, browserHears, caughtUp, claimWriting,
    coderNameOf, compactingBetween, composePreview, composer, connectorNotice, cursorOf, drawChat, endWord, errText,
    folderIn, followElsewhere, followLiveTurn, followsStill, headerModule, hydrate, keepQueues, kept, measureNow,
    measureReply, meterHears, movedChains, movingBetween, newChat, noRefusal, noteOverruled, opening, opensElsewhere,
    ownAgentMoved, paintBrowserLine, paintCatchUp, paintMeter, placeCompaction, placeCopy, rail, readOnlyWords,
    readTurnMemory, readyAway, readySession, refreshSessionDoc, refuserOf, runKnown, runLookup, runOnFirst, sayEnded,
    seenIn, setTitle, settleSpeed, sidebar, toast, transcript, undoOnlyOn, viewOnlyPage, views, widgets, wstore } = page;

  /**
   * @param {string} text @param {any[]} attachments @param {string} [modifier]
   * @param {{ allow?: boolean | null, card?: string | null, modeSwitch?: boolean, sendAsIs?: boolean, queued?: boolean, orderAgent?: string, overrules?: import("../composer/overrule-line.js").Overruling[], carry?: string | null, fallback?: any, replaces?: any, chat?: any, goes?: (() => void) | null, went?: (() => void) | null, boxed?: boolean, ours?: boolean, fresh?: boolean, via?: import("../composer/queue.js").SendVia | null, brief?: { block: string, view?: any } | null, continues?: number | null, why?: import("./waiting.js").Refusal }} [o]  `allow`:
   *   the person's press on the card of the call the turn waits on — Allow (true) or Deny (false), none for words; `card`:
   *   the call that card waits on, which the press answers or nothing (sessions/service.js); `modeSwitch`:
   *   the message is the permission switch answering a waiting call; `sendAsIs`: it goes past the cold-cache question, the card's answer (HarnessV4_Tasks C26); `queued`: the queue
   *   sent it, and takes it back where the send refuses it (HarnessV4_Tasks U4, V4-D192); `overrules`: the saved agents'
   *   answers the message overrules (HarnessV4_Tasks E15 step 3) — they go with it as a turn, as a note into the
   *   running turn, or held with it for a run not known yet; `carry`: the form a switch's fresh agent session carries
   *   the earlier turns in, the switch card's answer (HarnessV4_Tasks A7); `replaces`: the turn whose message this sends
   *   again — one a card stopped before it was sent, or a waiting row's, gives its row to this one (`withoutAsked`); `chat`: a chat not shown
   *   whose queue sends its next message (`drainElsewhere`), or whose card's answer sends its message again (`sendsIn`)
   *   — its own model and folder, the transcript, the composer and the title left to the chat shown; `goes`: told the
   *   moment the message goes out as a turn of its own, its row drawn and its request on its way — the waiting row it
   *   waited on is spent then (`armWaiting`), not at the end of the turn it starts; `went`: told at that same moment, and
   *   nothing more — an answer on a row learns its message went, where the send answers only at its turn's end
   *   (`sendAsked`); `boxed`: the box sent it, and takes it
   *   back where the send refuses it (composer.js) — no other way of sending does; `ours`: words Filament wrote (a task's
   *   carry-on, Resume's "continue", a switch's answer), which a refusal asks nothing of the person to send again;
   *   `fresh`: the person's new message, typed in the box and sent from it (not the queue's) — the one send the header's
   *   other folder takes to a new chat (`readySession`'s `opens`); `via`: the row of the box's ⌄ menu it went by while a
   *   turn ran, and how it was pressed (the owner's of 11-09) — the steer carries it to the run's log, and the turn it
   *   starts says it in its request's head; `brief`: a thread's brief sent again as the brief it was (`sendAgain`) — its
   *   `block` is the message, with no words (`text` is "") and nothing attached, its row drawn as the brief's (`view`),
   *   and the server takes it as its starter's agent's (`postTurn`'s `thread`); it is no note into a running turn and
   *   waits in no queue, so where a message would, it is refused in words; `continues`: the failed turn whose message
   *   this sends again (`sendAgain`), which goes on from where it failed where it can (`postTurn`'s `continues`); `why`: where
   *   the send refuses, why, kept for the caller that hands it (waiting.js `Refusal`)
   */
  async function sendMessage(text, attachments, modifier, { allow = null, card = null, modeSwitch = false, sendAsIs = false, queued = false, orderAgent: requestedOrder, overrules = [], carry = null, fallback = null, replaces = null, chat: away = null, goes = null, went = null, boxed = false, ours = false, fresh = false, via = null, brief = null, continues = null, why = noRefusal() } = {}) {
    const refuse = refuserOf(why);
    // A view-only device's page sends nothing: a send that reaches here from a door left standing is refused in its words.
    if (viewOnlyPage()) return refuse(VIEW_ONLY_WORDS, !away);
    // A message its queue sends is out of the tab's copy before it goes: a page whose process goes down before the next
    // second's look never brings it back to send twice (`keepQueues`).
    if (queued) keepQueues();
    const typed = text;
    if (boxed) page.siteTalk?.tell("sent", { chat: chatOf(state.currentId)?.chainId || null, pictures: page.siteTalk.framed ? picturesSent(attachments || []) : [] });
    // A visitor's words go as they are typed: none of them is a command, nor names an agent.
    const plain = GUEST;
    // `/flow <words>` (HarnessV4_OneAgent_Plan OA3, OA-D6, L22): the words go to the main agent as its message, with
    // Filament's line asking it to design a flow from them. The word alone says what to type after it; a turn waiting for
    // your answer is answered first; while a turn runs it waits in the queue, whole, and
    // goes as a message of its own at the turn's end — never a note into the turn.
    const flowAsk = plain ? null : flowWordsOf(text);
    if (flowAsk != null) {
      // A chat not shown is judged as itself, and its refusal is said in its queue.
      if (!flowAsk) return refuse(FLOW_USAGE, !away, false);
      const at = away || chatOf(state.currentId);
      if (at?.live?.turn?.paused) return refuse("Your agent's turn waits for your answer: answer it first, then type /workflow", !away);
      if (at?.live) {
        toast("/workflow waits in the queue: it goes to your agent as a message of its own once this turn ends");
        return "queue";
      }
      text = flowAsk;
    }
    // `/plan [words]` (the owner's of 11-05): the message goes to the main agent as typed, with Filament's line asking it to
    // plan the work whole before any of it starts — the checklist for a short job, the task graph for complex work —; the
    // card after its reply opens the Plan. A turn waiting for your answer is answered first; while a turn runs it waits in
    // the queue, whole, and goes as a message of its own at the turn's end.
    const planAsk = flowAsk == null && !plain ? planWordsOf(text) : null;
    if (planAsk != null) {
      const at = away || chatOf(state.currentId);
      if (at?.live?.turn?.paused) return refuse("Your agent's turn waits for your answer: answer it first, then type /plan", !away);
      if (at?.live) {
        toast("/plan waits in the queue: it goes to your agent as a message of its own once this turn ends");
        return "queue";
      }
    }
    // `/goal …` while a turn runs (core/goal-drive.js): `/goal hold` holds the goal at once — never a note into the round
    // it would stop —, and any other waits in the queue for the turn's end, as a command of its own.
    const goalAsk = flowAsk == null && planAsk == null && !plain ? /^\/goal(?:\s+([\s\S]*))?$/i.exec(String(text || "").trim()) : null;
    if (goalAsk) {
      const at = away || chatOf(state.currentId);
      const hold = /^(?:hold(?:\s+@([a-f0-9]{24}))?|pause)$/i.exec(String(goalAsk[1] || "").trim());
      if (at?.live && hold) {
        void page.holdGoalNow(at, hold[1]);
        return;
      }
      if (at?.live && !at.live.turn?.paused) {
        toast("/goal waits in the queue: Filament answers it once this turn ends");
        return "queue";
      }
    }
    // `/steer-fork <message>` (the owner's of 11-05): the message goes into the running turn as the ⌄ menu's Weigh aside
    // first sends it — a fork of the turn weighs it before the agent reads it. One a queue sends went in it as its turn
    // ran (Send when it's done, a turn followed with no run yet): that turn has ended, and its words go as the next message.
    const forkAsk = flowAsk == null && planAsk == null && !goalAsk && !plain ? steerForkOf(text) : null;
    if (forkAsk != null) {
      if (!forkAsk) return refuse(STEER_FORK_USAGE, !away, false);
      text = forkAsk;
      if (!queued && !away) modifier = "fork";
    }
    // The saved agents the message names with an `@` past its start (HarnessV4_OneAgent_Plan OA2, L27: "there should be
    // a process mid way instead of it immediately going to tagged agent"): nothing starts at Send. They go with it — as a
    // turn, as a note into the running turn, or held with it for a run not known yet — and Filament tells the main agent
    // to use them.
    let chat = away || chatOf(state.currentId);
    // A send goes where the field it was typed under says.
    if (!chat) chat = newChat({ cwd: folderIn.value.trim() });
    // A /flow's names are the flow's: none is for the agent to use now.
    const useCards = flowAsk || plain ? [] : usesIn(text, agentCards.all());
    const useTags = useCards.map((c) => c.tag);
    // Read-only is the chat shown's: a chat not shown that another tab writes refuses its send at the server, in words.
    if (!away && followsStill()) return refuse(readOnlyWords());
    // Whoever sends is caught up.
    caughtUp(chat.chainId);
    // A thread's brief again (`brief`) is no note into a running turn and waits in no queue, whose messages go as the
    // person's: refused in words where a message would take either way.
    if (brief && (chat.live || chat.waiting || compactingBetween(chat))) return refuse(BRIEF_AGAIN_LATER, !away);
    // A coding agent's turn (HarnessV3-ACP AC3-1): what is typed goes into its running turn, or in at its next step
    // (AC-D6), where its agent takes words so, as a note — its run says so — and waits in the queue for the turn's end
    // where it doesn't. Until the run is known it is held, as for the loop.
    const agentTurn = !!chat.live && !chat.live.turn.paused && (chat.live.runKind === "coding-agent" || (!chat.live.runKind && codingAgentModel(chat.model)));
    // A message to weigh aside first: a running turn of Filament's own agent forks, and a coding agent's whose run says a
    // fork of its session weighs one (k16); the message comes back to the box, saying why, where none does. Held until a
    // coding agent's run is known, as for the loop: the run that takes it says whether a fork weighed it.
    const weigh = modifier === "fork";
    if (weigh && ((agentTurn && chat.live.runKind && !chat.live.weighs) || !chat.live || chat.live.turn.paused)) return refuse(steerForkRefusal(agentTurn ? "agent" : chat.live ? "paused" : "idle"), !away, false);
    if (agentTurn && chat.live.runKind && !agentTakesWords(chat.live.steer)) {
      toast(agentQueuesWords(chat.live.own));
      return "queue";
    }
    // A live run: the composer is the mailbox — Enter a note, Ctrl+Enter a veto. The answer to a PAUSED turn
    // is an ordinary next message (the loop resumes from it), so a pause is not steering.
    if (chat.live && chat.live.runId && !chat.live.turn.paused) {
      // A veto goes to the loop, and to an agent whose run says it hears one (k2); another agent's turn takes a note.
      const kind = modifier === "veto" && (!agentTurn || chat.live.vetoes === true) ? "veto" : "note";
      // An agent that queues what is typed (HarnessV3-FailurePoints §7.2), or takes it only with Filament's next tool
      // answer to it (`tail`): the bubble says where the note waits, from the first moment — a veto waits in Filament for
      // the agent's next call. Interrupt and send (FP-D8) is the menu's, and only where the run says it can be interrupted.
      const interrupt = modifier === "interrupt" && agentTurn && chat.live.interrupts === true;
      const how = agentTurn && kind === "note" && chat.live.steer === "queued" ? { queuedAt: chat.live.agent || "the agent", ...(interrupt ? { interrupt: true } : {}) }
        : agentTurn && kind === "note" && chat.live.steer === "tail" ? { tailAt: chat.live.agent || "the agent" }
        : {};
      // Pictures go into a run that reads them, with the words (the composer sends them here only then); any other
      // file, or a run that reads none, and the message goes back to the box whole.
      if (attachments.length && !(chat.live.pictures && attachments.every((a) => a.kind === "image")))
        return refuse("This turn takes words only while it runs — your message is back in the box with its files");
      const images = attachments.map((a) => ({ name: String(a.name || "picture"), mediaType: String(a.type || "image/png"), data: a.data }));
      // The bubble draws them from the page's own bytes until the run's log names each by its ref (V4-D303).
      const files = images.length ? { files: images.map((p) => p.name), shots: images.map((p) => (SENT_TYPES.has(p.mediaType) ? { src: `data:${p.mediaType};base64,${p.data}` } : null)) } : {};
      // Whose answers the note overrules: the bubble says so, and the cards.
      const over = overrules.length ? { overrules: overrules.map((o) => ({ name: o.name })) } : {};
      const source = chat.live.turn;
      try {
        const out = await steerPost(chat.live.runId, { kind, text, ...(interrupt ? { interrupt: true } : {}), ...(images.length ? { images } : {}), ...(overrules.length ? { overrules } : {}), ...(kind === "note" && useTags.length ? { use: useTags } : {}), ...(weigh ? { weigh: true } : {}), ...(via ? { via } : {}) });
        transcript.addSteer(source, { id: out?.message?.id || `local-${Date.now()}`, kind, text, read: false, unread: false, ...(out?.message?.destination ? { destination: out.message.destination } : {}), ...how, ...files, ...over });
        // It named some with an `@` for the turn to use: the turn's end says which it did not (OA-D12).
        if (out?.use?.length) source.useNoted = true;
        noteOverruled(chat, overrules, text);
      } catch (e) {
        // A 409 means no loop is listening: the message would never be heard. Say so on the bubble, not only in a toast.
        transcript.addSteer(source, { id: `local-${Date.now()}`, kind, text, read: false, unread: false, undelivered: true, ...files });
        return refuse(/409/.test(errText(e)) ? "No run is listening — the message was not delivered" : errText(e));
      }
      return;
    }
    // A turn followed from elsewhere with no run to follow (HarnessV4_Tasks U4): nothing can take a note, so the
    // message waits in the queue for the turn's end, as the composer says.
    if (chat.live?.unfollowed && !chat.live.runId && !chat.live.turn.paused) return "queue";
    if (chat.live && !chat.live.turn.paused) {
      // No run to steer yet (HarnessV3-CodebasePass decision 2): the turn is still composing, compacting at its line or
      // reading memory. The message is held, drawn as waiting for the run, and sent the moment the run is known.
      const kind = modifier === "veto" && !agentTurn ? "veto" : "note";
      const m = chat.live.held.hold(kind, text, overrules, { ...(kind === "note" ? { use: useTags } : {}), weigh });
      // The row it went by goes with it to the run (`steerPost`).
      if (via) Object.assign(m, { via });
      transcript.addSteer(chat.live.turn, { id: m.id, kind, text, held: true, read: false, unread: false, ...(overrules.length ? { overrules: overrules.map((o) => ({ name: o.name })) } : {}) });
      return;
    }
    // A message waits for the chat on its row (`armWaiting`): the chat has one such row. What is typed meanwhile waits in
    // the chat's queue behind it, and goes as the turn that message starts ends; a card's answer, or a way on's, goes once
    // that message has gone — the queue would send it as words alone — and a switch's answer goes as none: the message
    // that waits goes under the mode in force. The row's own send goes.
    if (chat.waiting && replaces?.status !== "waiting") {
      if (modeSwitch) return;
      if (replaces || sendAsIs || carry) return refuse("A message already waits for this chat: send this once that one has gone", !away);
      if (!queued && !away) toast("Queued behind the message waiting for this chat");
      return "queue";
    }
    // A compaction written between the chat's turns — Compact now's, a card's Compact, another tab's — has not made its
    // room yet: a message sent meanwhile met the context as it was, and the card that asks before a message stood again
    // over the compaction at work (the owner's of 11-05). It waits in the chat's queue and goes once the room is made
    // (`roomMade`), or waits paused where none was (`roomNotMade`). A card's own message goes as it is (`sendAsIs`, a
    // switch's `carry`): the compaction was its answer; the card's other answers and Retry are refused in words meanwhile
    // (`turnRunsIn`). A new message that opens a new chat in the header's other folder goes there (`opensElsewhere`).
    if (!sendAsIs && !carry && !modeSwitch && compactingBetween(chat) && !(fresh && opensElsewhere(chat))) {
      chat.roomWait = true;
      if (!queued && !away) toast(queueOf(chat).paused ? "A compaction is being written for this chat — your message waits in the queue, paused: Continue sends it once the compaction is done" : "A compaction is being written for this chat — your message waits in the queue, and goes once it is done");
      return "queue";
    }
    // The chat moves to another engine (the owner's of 12-05): the turn Filament starts there goes first, and what is sent
    // meanwhile waits in the chat's queue until that turn has ended (`moveMade`), or paused, saying why, where none went on
    // (`moveNotMade`). A card's own message goes as it is, as it does past a compaction.
    if (!sendAsIs && !carry && !modeSwitch && movingBetween(chat) && !(fresh && opensElsewhere(chat))) {
      chat.moveWait = true;
      const to = prettyModel(chat.switching.move.name);
      if (!queued && !away) toast(queueOf(chat).paused ? `The chat moves to ${to} first — your message waits in the queue, paused: Continue sends it once that turn has ended` : `The chat moves to ${to} first — your message waits in the queue, and goes once that turn has ended`);
      return "queue";
    }
    // Run on another machine (the remote desk's s2c): a new chat's first message from the box starts its chat there and
    // opens it in place; nothing is made here. It goes as plain words: what this page would make of a command, a brief or
    // the agents it names is not sent there.
    if (!away && fresh && !chat.chainId && !chat.making && (chat.runOn || chat.runOnBusy)) {
      if (brief || flowAsk != null || planAsk != null || goalAsk || forkAsk != null || useCards.length)
        return refuse("Run on sends plain words as the chat's first message: once the chat opens there, send /workflow, /plan, /goal, /steer-fork or @names in it", true, false);
      return runOnFirst(chat, text, attachments, why);
    }
    const orderAgent = requestedOrder || (away || chat.chainId ? chat.view?.settings?.orderAgent : composer.orderAgent());
    const ready = away ? readyAway(chat, why) : await readySession(chat, { opens: fresh, why });
    if (!ready) return false;
    chat = ready.chat;
    // A turn began in the chat while it was made ready — the send whose session this one waited for (`ensureSession`):
    // the message waits in the chat's queue for that turn's end, as no second turn beside it. A "queue" answer goes to the
    // box's queue, the chat shown's: where another chat is shown by now, the chat's own queue takes it here, whole — its
    // words as typed, what went with them, what it answers — and the send answers that it is taken. A brief waits in none.
    if (brief && chat.live) return refuse(BRIEF_AGAIN_LATER, !away);
    if (chat.live && !chat.live.turn.paused) {
      if (chatOf(state.currentId) !== chat) {
        queueAdd(queueOf(chat), [{ text: typed, files: attachments, ...(overrules.length ? { overrules } : {}), ...queuedAnswer({ sendAsIs, carry, modeSwitch, allow, card, orderAgent }) }]);
        return;
      }
      if (!queued && !away) toast("A turn began in this chat meanwhile — your message waits in the queue, and goes when it ends");
      return "queue";
    }
    // The message a card stopped goes now: its row and card give way to this turn, before it takes a number — in the
    // row's own place, the chat not drawn again around it (HarnessV4_Tasks U11: the card used to vanish in a redraw).
    const unasked = withoutAsked(chat.turns, replaces);
    if (unasked) {
      chat.turns = unasked;
      transcript.dropTurn(replaces);
    }
    // Where the send goes nowhere (a turn of the harness's own, a client's chat), the row comes back with its message: a
    // waiting row's own send is armed on its row again (`armWaiting`), any other row stands again as it was.
    const gaveWay = unasked && !goes ? replaces : null;
    // A Retry of the chat's newest turn, failed in Filament's own loop (`continues`): the session may go on in that turn's
    // row, where its message is not sent again, and its reply's head says whether it did (`goesOn`, timeline.js
    // `goesOnSaid`). A coding agent's turn, or one that is not the newest, never goes on in its row.
    const failedRow = Number.isInteger(continues) ? turnNumbered(chat.turns, continues) : null;
    const goesOnFrom = failedRow?.status === "error" && newestOnRecord(chat.turns) === failedRow && !coderNameOf(chat) ? failedRow : null;

    // A thread's brief again: Filament's one block is the message whole.
    const content = messageContent(text, attachments, brief?.block ?? null);
    // The chat's first message carries its load: a message on no record before it (`unsent`) was not the first.
    const first = !chat.turns.some((t) => !t.past && !unsent(t));
    /** @type {any} */
    const turn = {
      // Numbered after the newest turn on record (`nextNumber`), a guess the session's own number replaces as the head
      // names it (`renumbered`); a message on none (`unsent`) numbers none, and one still waiting is numbered again as
      // it goes.
      n: nextNumber(chat.turns),
      userText: brief ? brief.block : text || "(attachments)",
      // A thread's brief again: its row is the brief's, as the record's turn draws it (history.js `briefTurn`), and a
      // Retry of this one sends the same block (`againOf`).
      ...(brief ? { by: "thread", brief: brief.view || { from: null, title: "", text: "" }, briefBlock: brief.block } : {}),
      // The send's own name, which the turn it begins or goes on in keeps: a read knows the turn by it where the reply's
      // head never came (`servedAs`).
      sendId: via?.send || newSendId(),
      attachments: attachments.map((a) => ({ name: a.name, size: a.size, kind: a.kind })),
      // What went with the words, whole: a way on sends it again with them (`againOf`).
      sent: [...attachments],
      // What was typed, where Filament's words went in its place (a /flow's): a message a card stopped goes back to the box
      // as it was typed (`takeBackAsked`).
      ...(typed !== text ? { typed } : {}),
      userContent: content,
      blocks: [],
      steers: [],
      status: "streaming",
      segments: [],
      requestId: null,
      runId: null,
      boundaries: [],
      boundariesAfter: [],
      // Whose answers the message overrules, whole: its row says them by name, and a message a card stopped goes back to
      // the box with them (`takeBackAsked`).
      ...(overrules.length ? { overrules: [...overrules] } : {}),
      // A message a card stopped, gone again in this turn's place: the left bar's Now says it at work until the server's
      // word of the turn comes (`askedChats`).
      ...(unasked ? { again: againMark(replaces) } : {}),
      // The failed turn it goes on from: a card that stops it keeps it, and the card's answer sends it again so (`sendAgain`).
      ...(Number.isInteger(continues) ? { continues } : {}),
      // …and whether it went on in that turn's row, unsaid until its reply's head (`goesOnSaid`).
      ...(goesOnFrom ? { goesOn: { from: goesOnFrom, went: null } } : {}),
    };
    // The next message goes out: a compaction before it answers this turn now, and can no longer be undone.
    for (const t of chat.turns)
      if ([...(t.boundaries || []), ...(t.boundariesAfter || [])].some((b) => b.type === "compaction" && b.undoable)) {
        for (const b of [...(t.boundaries || []), ...(t.boundariesAfter || [])]) if (b.type === "compaction") b.undoable = false;
        transcript.drawBoundaries(t);
      }
    // …and a read asked before it, landing after, is told so (`hydrate`).
    (chat.rowsHeard ||= []).push({ at: Date.now(), sent: true });
    chat.turns.push(turn);
    transcript.startTurn(turn);
    // The title and the composer are the chat shown's: a queued message a chat not shown sends leaves them be.
    if (chatOf(state.currentId) === chat) {
      setTitle(chat);
      composer.setLive(true, null);
      composer.meter();
    }

    const aborter = new AbortController();
    /** @type {any} */
    const live = { turn, aborter, reply: null, runId: null, follower: null, events: [], stopSent: false, meterRaf: 0, usedAt: Date.now(), held: createHeldSteers({ post: steerPost }) };
    chat.live = live;
    // Its chat named first: the transcript attaches the live reply of the chat it shows alone, and draws a chat not
    // shown once it is opened (its render's `startLive`).
    live.chat = chat;
    transcript.startLive(live);
    sidebar.drawOpen();
    nowIn(chat);
    if (chatOf(state.currentId) === chat) composer.setUsedAt(live.usedAt);

    /** The send done, its turn ended and its run's end drawn: the turn keeps its log's alignment alone, its sub-agents'
     *  calls apart (timeline.js `letGoOfRun`), as an ended turn the transcript read does. A log whose newest event is no
     *  `run-end` may bring more, and a paused turn has not ended: either keeps its log, as one with a hole does. */
    const letGoOfRun = () => {
      if (chat.live === live || live.holed || !turn.alignCache || live.events[live.events.length - 1]?.type !== "run-end") return;
      if (turn.status === "done" || turn.status === "error" || turn.status === "stopped") transcript.letGoOfRun(chat, turn, live.events);
    };
    /** A gap said in the log, by any of its reads: the turn keeps its log, and a later reading reads it again. */
    const holedLog = () => void (live.holed = true);
    /** The turn drawn from its run's whole log. `landed`, the events since the last draw: what they say to the composer is
     *  said once they are drawn, since a steer the log carries first is the turn's only then. @param {any[]} landed */
    const drawRun = (landed) => {
      transcript.applyEvents(turn, live.events);
      for (const e of landed) agentUnheard(chat, live, e);
      seenIn(chat, landed);
      letGoOfRun(); // a run that outlived its reply ends here
      nowIn(chat);
      const shown = chatOf(state.currentId) === chat;
      // The panes, the views and the status panel are the shown chat's: a turn running in a chat not shown refreshed them
      // for nothing, and read its goal and its place for a panel that drew neither. The terminals are the server's, shown
      // whatever chat is; the goal and the place are read again as the chat is shown.
      if (shown) {
        rail.pulse();
        views.pulse();
      }
      if (shown) page.refreshStatus(chat);
      else {
        page.loadTerminals();
        chat.goalAt = 0;
        chat.gitAt = 0;
      }
    };
    // Once a frame, however many events land (the bug report's X1).
    const runDraw = createRunDraw(drawRun);
    /** One of the turn's run events — carried by the reply itself (R3), or from a follow of the run. @param {any} e */
    const onRunEvent = (e) => {
      live.watch?.heard();
      if (e?.type === "speed") return meterHears(chat, live, e); // of the moment alone: the turn keeps none
      const newest = live.events[live.events.length - 1];
      if (e?.n != null && newest?.n != null && e.n <= newest.n) return; // a follow that overlaps what the reply carried
      live.events.push(e);
      ownAgentMoved(chat, e);
      meterHears(chat, live, e);
      browserHears(chat, e);
      connectorNotice(chat, e);
      runDraw.add(e);
    };
    let detected = false;
    // The reply carries the run's events (its head says so, R3): no lookup and no second stream while it lasts — the
    // page's connections to Filament are six, and a turn used to take two of them.
    let carried = false;
    // The head names a run to look up (LD-D13): a command Filament answered itself has none, and a lookup was a 404.
    let hasRun = false;
    let runEnded = false;
    /** @param {any} e */
    const carriedEvent = (e) => {
      if (e?.type === "run-start" && e.kind) runKnown(chat, live, e);
      if (!detected) {
        detected = true;
        live.runId = turn.requestId;
        turn.runId = turn.requestId;
        deliverHeld(chat, live);
      }
      if (e?.type === "run-end") runEnded = true;
      onRunEvent(e);
    };
    const detectRun = async (requestId, attempt = 0) => {
      // An agent turn's run shares the request id. No run → the chat is a pure transcript. A run
      // that ended before this answer came back (a fast loop, a permission ask on round one) is replayed from the
      // persisted events — the cards never depend on the race between the reply and this lookup (§4.5 replay).
      if (detected) return;
      let runInfo = null;
      try {
        runInfo = await api(`/runs/${encodeURIComponent(requestId)}`);
      } catch (e) {
        // The loop publishes run-start as it begins; a lookup that lands first sees a 404 for a moment.
        if (/404/.test(errText(e)) && attempt < 3 && chat.live === live) { setTimeout(() => detectRun(requestId, attempt + 1), 400); return; }
        return;
      }
      if (!runInfo?.run || detected) return;
      detected = true;
      live.runId = requestId;
      turn.runId = requestId;
      runKnown(chat, live, runInfo.run);
      deliverHeld(chat, live);
      const ended = !!runInfo.run.endedAt || runInfo.run.status !== "running";
      if (ended && chat.live !== live) {
        // The reply is over and so is the run: one page of events is the whole story.
        try {
          const page = await api(`/runs/${encodeURIComponent(requestId)}/events?since=0&limit=5000`);
          if (page?.gap) holedLog();
          live.events = page?.events || [];
          drawRun([]);
        } catch {}
        return;
      }
      live.follower = followRun(requestId, {
        since: 0,
        onEvent: onRunEvent,
        onGap: (gap) => {
          holedLog();
          toast(`The run log dropped events ${gap.requested + 1}–${gap.firstAvailable - 1} (the ring filled); the transcript shows what it has`, "err");
        },
        onDone: () => {},
      });
    };
    // The watchdog (F3 item 16, BUG-25): a live view that heard no run event for 30 s while the run's log grew follows
    // the run again from the cursor (the reply keeps its own read; the two overlap by number only), and is said to be
    // lost, under the newest work, only where a look later finds it behind still (HarnessV4_Tasks B15). A reply that
    // carries the run's events and still says anything, its ping included, is no silent stream: every event before its
    // last word has arrived with it. A run that ended while the reply stays silent after a follow again (decision 14):
    // the reply is the one thing stuck — the page stops reading it and draws the turn from the transcript.
    live.replyAt = Date.now();
    const followAgain = () => {
      live.lostOnce = true;
      live.follower?.stop();
      live.follower = followRun(String(live.runId), { since: cursorOf(live), onEvent: carriedEvent, onGap: holedLog, onDone: () => {} });
    };
    live.watch = watchLive({
      runId: () => (chat.live === live ? live.runId : null),
      cursor: () => cursorOf(live),
      lookup: runLookup,
      aliveAt: () => (carried ? live.replyAt : 0),
      onBehind: followAgain,
      onLost: () => {
        if (!turn.liveLost) pageSaid("status", LIVE_LOST_WORDS, String(chat.chainId || ""));
        transcript.liveLost(turn, true);
        followAgain();
      },
      onBack: () => transcript.liveLost(turn, false),
      onEnded: () => {
        if (chat.live !== live || !live.lostOnce || Date.now() - live.replyAt < LIVE_QUIET_MS) return;
        live.replyLost = true;
        aborter.abort();
      },
    });
    /**
     * The page lets go of this send's live view before its end — the turn it shows runs on at the server, where the page
     * follows it again: what landed is drawn, the watch and any follow end, and a message held for the run goes out as
     * the next one, said so. @param {string} said
     */
    const letLiveGo = (said) => {
      runDraw.now();
      transcript.flushBlocks(live);
      live.watch.stop();
      live.follower?.stop();
      if (live.meterRaf) cancelAnimationFrame(live.meterRaf);
      requeueHeld(chat, live, live.held.release(), said);
      chat.live = null;
      nowIn(chat);
    };
    /** The harness's own running turn, when it refused this send (its 409's holder). @type {any} */
    let ownTurn = null;
    /** An outside client's chat refused this send: its 409's words, and the fork that goes on from it. @type {any} */
    let clientsOwn = null;
    /** Another window of the chat sent this unread message on already. */
    let sentBefore = false;
    let accountUnavailable = false;
    let fallbackQuestion;
    let outOfRoom;
    let goalRefused = false;

    // The words a card stopped go out now, by its answer: they are no draft any more.
    if (draftFor(chat) === typed) saveDraft(chat, "");
    // The message goes out now: a waiting row it went from is spent (`armWaiting`).
    goes?.();
    went?.();
    // Put away mid-turn (the back/forward cache), the page lets the reply go (ui/lib/put-away.js): the turn runs on, the
    // server's (HarnessV2 D1), and the page brought back loads afresh and follows it as any reload does.
    const letGo = holdWhileShown(() => {
      live.putAway = true;
      aborter.abort();
    });
    try {
      const r = await postTurn({
        chainId: String(chat.chainId),
        content,
        sendId: turn.sendId,
        orderAgent,
        allow,
        card,
        modeSwitch,
        sendAsIs,
        overrules: overrulesSent(overrules),
        carry, fallback,
        use: useTags,
        flow: flowAsk != null,
        plan: planAsk != null,
        thread: !!brief,
        continues,
        // Parallelize tasks rides no message: the session reads Settings › Experimental's switch for a /plan, and the agent's prompt says the rest once (the owner's of 11-09; the review of 11-09).
        load: first && chat.load ? chat.load : null,
        via,
        signal: aborter.signal,
        onHeaders: (id, marks) => {
          turn.requestId = id;
          // The number the session gave the turn, where another tab's turn took the one this send guessed: the turn takes
          // it, and its end reads the turns the page does not hold.
          if (renumbered(chat.turns, turn, marks.turn)) chat.hydrateAfterSend = true;
          // A Retry the session went on with in its failed turn's row (taken: an error's head says nothing went on): drawn
          // as that row's work going on, the turn's number the row's, and its end reads the row whole, the try's work and
          // its own under the message (history.js `pageCopies`); or as its message again.
          if (turn.goesOn) {
            const went = marks.status === 200 && marks.goesOn === turn.goesOn.from.n;
            if (went) {
              renumbered(chat.turns, turn, marks.goesOn);
              chat.hydrateAfterSend = true;
            }
            transcript.goesOnSaid(turn, went);
          }
          // The turn was taken: the session records the overrule with it, and the cards say so now.
          if (marks.status === 200) noteOverruled(chat, overrules, text);
          // Whom its words named with an `@` for the main agent to use (HarnessV4_OneAgent_Plan OA2): its row says so now.
          if (marks.use) turn.use = useCards.map((c) => ({ tag: c.tag, name: c.name }));
          // A /flow's message (OA3): Filament's line asking for a flow rode ahead of it; its row says so now.
          if (marks.flow) turn.flow = true;
          // A /plan's message: Filament's line asking for a plan rode ahead of it; its row says so now.
          if (marks.plan) turn.plan = true;
          if (marks.planCard) turn.planCard = true;
          // The box's side by side line rode ahead of it (11-06): one of its deliveries, no agent's message.
          if (marks.side) turn.side = true;
          // The flows you started beside the chat, told to the main agent with this message (OA-D8).
          if (marks.flowStarts) turn.flowStarts = marks.flowStarts;
          // The word of a flow it drives In place that waited for this message (OA4).
          if (marks.flowNews) turn.flowNews = marks.flowNews;
          // The letters that rode open with it, whole from the queue: said as letters.
          if (marks.letters) turn.letters = marks.letters;
          // A rewind's line rode with it; and the rewind's Undo ended with this message (rewind.js).
          if (marks.rewindNote) turn.rewindNote = true;
          // The line on why the goal's drive halted rode with it (core/goal-drive.js `haltLine`).
          if (marks.goalHalt) turn.goalHalt = true;
          if (goalAsk && marks.goalRefused) goalRefused = true;
          if (marks.status === 200 && chat.rewind) {
            chat.rewind = null;
            chat.rewindDraft = null;
            transcript.rewindEnded(chat);
          }
          // A command answer names its card in the headers (Facade D4): the text blocks stay unpainted — the card
          // draws them at the end, and doubled text would flash for the whole stream.
          if (marks.cardKind) turn.cardKind = marks.cardKind;
          // What rode ahead of the message — sub-agents' messages, background shells' exits — as the server took it
          // (HarnessV3-Readiness RD1 c): said under the message now, as the transcript says it after a reload.
          if (marks.deliveries) {
            turn.deliveries = marks.deliveries;
            if (marks.asking) turn.asking = marks.asking;
            if (marks.shellExits) turn.shellExits = marks.shellExits;
            if (marks.shellWatch) turn.shellWatch = marks.shellWatch;
            if (marks.shellWake) turn.shellWake = marks.shellWake;
            if (marks.shellIdle) turn.shellIdle = marks.shellIdle;
            if (marks.shellCancel) turn.shellCancel = marks.shellCancel;
            if (marks.shellNote) turn.shellNote = marks.shellNote;
            transcript.drawDelivered(turn);
          }
          if (marks.settingsHash) applySessionView(chat, { settings: { hash: marks.settingsHash } });
          // The settings document changed since the last turn: the boundary row sits above this turn.
          if (marks.boundary && marks.settingsHash && marks.boundary !== (chat.view?.settings?.hash || null)) {
            turn.boundaries.push({ type: "settings", beforeTurn: turn.n, from: marks.boundary, to: marks.settingsHash, at: Date.now() });
            transcript.drawBoundaries(turn);
          }
          hasRun = marks.run;
          if (id) {
            if (marks.runEvents) carried = true;
            else if (marks.run) detectRun(id);
          }
        },
        onRunEvent: carriedEvent,
        onEvent: (j, reply) => {
          live.replyAt = Date.now();
          live.reply = reply;
          transcript.drawBlocks(live);
          measureReply(chat, live);
        },
      });
      // Something else holds the chat (Step 3 D14) — its move, a coding agent's turn of its own: the message waits with
      // the chat and sends itself when that ends. The row keeps the message; the queue's line updates under it. A second
      // send queues alongside, never cancels an older one — waiting sends go out in order, and the row survives a reload
      // (sessionStorage). A thread's brief again (`brief`) waits on no row, which sends its message as the person's: its
      // turn says the refusal, to Retry.
      const holder = r.reply?.httpStatus === 409 ? r.reply.errorBody?.holder || null : null;
      // An outside client's chat is its client's alone: nothing holds it to wait for, and the harness goes on in a fork of
      // it (its 409's `fork`, where it has a finished turn) — below.
      if (r.reply?.httpStatus === 409 && (r.reply.errorBody?.accountUnavailable === true || r.reply.errorBody?.fallbackQuestion) &&
          !brief && (goes || (!replaces && (boxed || queued)))) {
        fallbackQuestion = r.reply.errorBody.fallbackQuestion;
        outOfRoom = r.reply.errorBody.fallback?.out;
        accountUnavailable = true;
      }
      else if (r.reply?.httpStatus === 409 && r.reply.errorBody?.sent === true) sentBefore = true;
      else if (r.reply?.httpStatus === 409 && r.reply.errorBody?.client === true) clientsOwn = r.reply.errorBody;
      // The harness's own turn holds it: this page had lost its own running turn (a reload before the turn's message
      // landed — its agent compacting first, minutes at a time). Not a queue's row, whose guess of the next turn's number
      // would be the running turn's own: the page follows that turn again below, and the message goes back to the box.
      else if (holder?.window === "harness" && !holder.own) ownTurn = holder;
      else if (holder && !brief) {
        applySessionView(chat, { holder });
        turn.status = "waiting";
        turn.error = null;
        // It waits as it was sent: its words as typed (a /flow's are Filament's once it goes), and what went with them.
        const opts = { ...(orderAgent ? { orderAgent } : {}), ...(typeof allow === "boolean" ? { allow, ...(card ? { card } : {}) } : {}), ...(modeSwitch ? { modeSwitch } : {}), ...(sendAsIs ? { sendAsIs } : {}), ...(overrules.length ? { overrules } : {}), ...(carry ? { carry } : {}), ...(Number.isInteger(continues) ? { continues } : {}) };
        const waits = { text: typed, attachments, holder, opts };
        wstore.save(String(chat.chainId), waits);
        armWaiting(chat, turn, waits);
        if (!away) toast(waitingToast(holder));
      } else {
        turn.reply = r.reply;
        if (r.reply.errorBody?.error?.accountRecovery) takeAccountReceipt(turn, r.reply.errorBody.error);
        // When a card stopped it, as the left bar's Now says how long it has waited for you (`askedChats`).
        if (stoppedToAsk(r.reply)) turn.askedAt = Date.now();
        turn.cardKind = r.cardKind || turn.cardKind || null;
        // A message a card stopped before it was sent (HarnessV4_Tasks C33) is on no record: its words are kept as the
        // session's draft, so a refresh, which shows no card, has them in the box. Words typed since stay the draft.
        if (stoppedToAsk(r.reply) && !brief && !attachments.length && !(chatOf(state.currentId) === chat && composer.draft())) saveDraft(chat, text);
        // A stop steer never aborts the read (the loop ends the turn in its words): a turn the developer stopped from
        // here is stopped all the same, and the queue waits (BUG-07); the record confirms it when the turn is drawn.
        turn.status = r.reply.error ? "error" : aborter.signal.aborted || live.stopSent ? "stopped" : "done";
        turn.error = r.reply.error;
        // Refused in words because another tab writes the session: this page's view of it was stale.
        if (r.reply.errorBody?.readOnly === true) claimWriting("peek");
        if (turn.paused) turn.status = "paused";
      }
    } catch (/** @type {any} */ e) {
      if (live.putAway) return;
      if (e?.name === "AbortError" && live.replyLost) {
        // The watchdog gave up a silent reply after the run ended: the turn is drawn from the transcript, as a reload draws it.
        turn.status = "done";
        turn.fromTranscript = true;
        chat.hydrateAfterSend = true;
      } else if (e?.name === "AbortError") {
        turn.status = "stopped";
      } else {
        turn.status = "error";
        turn.error = String(e?.message || e);
        // A connection that broke ends nothing at the server, where the turn runs on (HarnessV2 D1): asked below.
        live.dropped = !!chat.chainId;
      }
      if (live.reply) transcript.drawBlocks(live);
    } finally {
      letGo();
    }
    // The error the page drew on the turn is kept with the chat (Phase 4b): a connection that broke is the page's alone.
    if (turn.status === "error" && turn.error) pageSaid("error", turn.error, String(chat.chainId || ""));
    if (accountUnavailable) {
      const said = "No eligible account. Review accounts or choose another model before sending again.";
      letLiveGo(said);
      chat.turns = chat.turns.filter((t) => t !== turn);
      if (queued) why.question = fallbackQuestion || null;
      else chat.accountStop = fallbackQuestion ? { ...fallbackQuestion, text: typed, files: attachments } : { out: outOfRoom };
      sidebar.drawOpen();
      if (chat.hydrateAfterSend) {
        chat.hydrateAfterSend = false;
        hydrate(chat).catch(() => {});
      }
      if (chatOf(state.currentId) === chat) {
        drawChat(chat);
        setTitle(chat);
      }
      if (chatOf(state.currentId) === chat) composer.setLive(false, null);
      else if (!queued) {
        noticeToast("No eligible account. Your message was kept in the other chat.", "err", {
          action: { label: "Open draft", onClick: () => void (location.hash = routeFor("task", { id: chat.chainId })) },
        });
      }
      if (goes) {
        composer.backInBox(typed, attachments, overrules, chat);
        return true;
      }
      return refuse(said, false);
    }
    // This chat's own turn refused the send: the row the send drew goes, the page follows that turn again — as a reload
    // does once the turn's message lands (followElsewhere) — and the message goes back where it came from (the box, the
    // queue, its waiting row), nothing lost: sent again, it steers the turn, or starts the next one if the turn has ended.
    if (ownTurn) {
      letLiveGo("A turn was already running in this chat — the message goes out as the next one");
      chat.turns = [...chat.turns.filter((t) => t !== turn), ...(gaveWay ? [gaveWay] : [])];
      // Drawn where it shows; switched away from meanwhile, it is drawn whole when shown again.
      if (chatOf(state.currentId) === chat) drawChat(chat);
      if (chatOf(state.currentId) === chat) setTitle(chat);
      applySessionView(chat, { holder: ownTurn });
      if (chatOf(state.currentId) === chat) composer.setLive(false, null);
      // A chat not shown says it in its queue's paused line (`why`), not in a toast over the chat shown. A waiting row's
      // message is back on its row (`armWaiting`), which sends it itself.
      if (!away)
        toast(
          queued
            ? "This chat's turn is still running — following it now. Your message is back in the queue: Continue sends it when the turn ends."
            : goes
              ? "This chat's turn is still running — following it now. Your message waits on its row again, and sends itself when the turn ends."
              : gaveWay
                ? "This chat's turn is still running — following it now. Your message stays on its row: send it again once the turn ends."
                : boxed
                  ? "This chat's turn is still running — following it now. Your message is back in the box: send it at its next step, or when it's done."
                  : ours
                    ? "This chat's turn is still running — following it now. Nothing was sent."
                    : "This chat's turn is still running — following it now. Your message was not sent: send it again once the turn ends.",
        );
      // A chat whose first read is on its way is followed once that read has landed, where it did not hold the turn
      // (`noteUnseenTurn`, openSession): a read beside it would draw the turn twice.
      if (opening.has(chat)) noteUnseenTurn(chat, null, Date.now());
      else followElsewhere(chat);
      return refuse("A turn was already running in this chat", false);
    }
    // Its message is on record from another window: the row this one drew goes, and the page reads the turn that has it.
    if (sentBefore) {
      letLiveGo("Another window of this chat sent it already");
      chat.turns = [...chat.turns.filter((t) => t !== turn), ...(gaveWay ? [gaveWay] : [])];
      if (chatOf(state.currentId) === chat) drawChat(chat);
      if (chatOf(state.currentId) === chat) composer.setLive(false, null, "done");
      else endedElsewhere(chat, "done");
      void followElsewhere(chat);
      return true;
    }
    // An outside client's chat refused the send: the row the send drew goes — nothing of it is on record — and the message
    // goes back where it came from. Where the chat has a finished turn, the fork the server names is offered at it, the
    // message going with it into the fork's box.
    if (clientsOwn) {
      letLiveGo("This chat is its client's: the message goes nowhere");
      chat.turns = [...chat.turns.filter((t) => t !== turn), ...(gaveWay ? [gaveWay] : [])];
      if (chatOf(state.currentId) === chat) drawChat(chat);
      if (chatOf(state.currentId) === chat) composer.setLive(false, null);
      const said = String(clientsOwn.error || "this chat is its client's");
      const fork = clientsOwn.fork && Number(clientsOwn.fork.atTurn) >= 1 ? clientsOwn.fork : null;
      if (!away) {
        const where = gaveWay ? "Your message stays on its row" : queued ? "Your message is back in the queue" : goes ? "Your message waits on its row" : boxed ? "Your message is back in the box" : ours ? "Nothing was sent" : "Your message was not sent";
        toast(`${said[0].toUpperCase()}${said.slice(1)}. ${where}${fork ? `, and goes with a fork of turn ${fork.atTurn}` : ""}.`, "err");
        if (fork && chatOf(state.currentId) === chat) page.forkModal(chat, { n: Number(fork.atTurn) }, { prefill: text });
      }
      refuse("This chat is its client's", false);
      // Its client's turn may have ended while this send waited on the refusal (`clientTurnEnded`): the read it owes.
      if (chat.hydrateAfterSend) {
        chat.hydrateAfterSend = false;
        hydrate(chat).catch(() => {});
        sidebar.chatsMoved([chat.chainId]);
      }
      return false;
    }
    // A turn that still runs at the server after its connection broke (a network blip, a laptop waking) is followed
    // again, as a reload follows it: the server's turn now (`past`), drawn afresh and followed from its run's start,
    // words and all (`followLiveTurn`, whose end draws the transcript's copy and tells the queue).
    const head = live.dropped ? await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/transcript?work=0&limit=1`).catch(() => null) : null;
    const runsOn = head ? runningOn(head, chat.turns, turn) : null;
    if (runsOn) {
      letLiveGo("The connection dropped before the run could read your message — it goes out as the next one");
      Object.assign(turn, { past: true, status: "streaming", error: null, blocks: [], segments: [], liveLost: false });
      if (chatOf(state.currentId) === chat) drawChat(chat);
      if (!away) toast("The connection dropped — the turn runs on, and this page follows it again");
      followLiveTurn(chat, runsOn, true);
      return;
    }
    // No turn of this send's left running: one that ended while the connection was down is drawn from the transcript, and
    // one the server never took stays the error it is (keptPageTurns).
    if (live.dropped) {
      turn.fromTranscript = true;
      chat.hydrateAfterSend = true;
      // One that finished at the server while the connection was down is no failure (HarnessV4_Tasks U4): the broken
      // connection was the page's alone, so the turn ends as done and the queue goes on instead of pausing as "failed".
      if (endedOn(head, chat.turns, turn) === "done") {
        turn.status = "done";
        turn.error = null;
      }
    }
    runDraw.now(); // what landed last is drawn before the end reads what the turn drew and said
    turn.reply = turn.reply || live.reply;
    for (const b of live.reply?.blocks || []) if (!turn.blocks.includes(b)) turn.blocks.push(b);
    live.watch.stop();
    if (turn.liveLost) transcript.liveLost(turn, false);
    chat.live = null;
    letGoOfRun();
    if (chat.chainId && turn.reply?.errorBody?.resumeQuestion?.why === "cold") void composePreview(chat).catch(() => {});
    // A frame left pending past the end: the stream stopped, so it measures now, for the speed the reply settles to.
    if (live.meterRaf) { cancelAnimationFrame(live.meterRaf); live.meterRaf = 0; measureNow(chat, live); }
    // A reply that carried the run's events but closed before its run-end (a dropped connection): the rest comes from
    // the run's log, from the last event the reply brought.
    if (carried && detected && !runEnded && turn.requestId) {
      live.follower?.stop(); // the watchdog's follow, if it ran: one follow at a time
      live.follower = followRun(turn.requestId, { since: Number(live.events[live.events.length - 1]?.n) || 0, onEvent: onRunEvent, onGap: holedLog, onDone: () => {} });
    }
    // The follower closes itself at run-end; a run that outlives the reply by a moment still gets its last events.
    // Stopping it here was the race that lost every card of a fast turn. A hard stop stays as a 30 s safety net.
    if (live.follower) setTimeout(() => live.follower?.stop(), 30_000);
    // A run this reply belongs to may not have been detected yet (the lookup lost the race with a fast reply):
    // ask once more now that the id is certain, so the cards come from the persisted events.
    if (turn.requestId && hasRun && !detected) await detectRun(turn.requestId);
    // A message still held now never met a run that could read it: it goes out as the next message (decision 2).
    requeueHeld(chat, live, live.held.release());
    // A send that met the chat held waits on its row (`armWaiting`): no turn of the chat's ended, and its queue waits on.
    const endedBy = turn.status === "waiting" ? "waiting" : turn.status === "stopped" ? "stopped" : turn.status === "error" ? "error" : turn.paused ? "paused" : "done";
    // The composer is the shown chat's: a turn that ends while another chat is shown leaves its queue to that chat.
    if (chatOf(state.currentId) === chat) composer.setLive(false, null, endedBy);
    else endedElsewhere(chat, endedBy);
    // The live dot in the tab title belongs to a running turn only — the shown chat's: a turn that ends in another chat
    // (a crafter pausing for a yes while its source chat is shown, the drive of 10-27) leaves the header's title alone.
    if (chatOf(state.currentId) === chat) setTitle(chat);
    await transcript.finish(live, turn.status === "paused" ? "done" : turn.status);
    // The number its record says, where the head named none: a command's turn is numbered as it ends.
    if (renumbered(chat.turns, turn, turn.rec?.memory?.turn)) chat.hydrateAfterSend = true;
    // finish() read the record: a stop the loop never read reads done now, and the queue it paused goes on.
    if (chatOf(state.currentId) === chat) composer.settled(turn.status);
    else if (turnSettled(queueOf(chat), turn.status)) void drainElsewhere(chat);
    // It read what the turn was, too: a model's reply settles its speed, Filament's own answer to a command does not.
    settleSpeed(chat, live, !turn.command);
    // A message gone out since this turn — the queue's next, drained as it ended — ended every Undo: the rows its end
    // places take none, whatever a read served before that message took the session said.
    const sentSince = newestOnRecord(chat.turns) !== turn;
    // A compaction a command wrote inside its own turn (`/compact`, `/autofit` — HarnessV3-Launch RD-D4), with its Undo,
    // or one a coding agent made of its own context during the turn (C28): finish() read it from the transcript, and it
    // lands on its row now, as Compact now's does — not with the next message.
    if (turn.compactions?.length) {
      for (const b of turn.compactions) placeCompaction(chat, sentSince && b.undoable ? { ...b, undoable: false } : b);
      widgets.paint();
    }
    for (const b of turn.copies || []) placeCopy(chat, b);
    // The read this send's end owes (`hydrateAfterSend`): its turn is drawn from the transcript's copy — a silent reply
    // given up, a connection that dropped — or the events feed came back while it ran. Its row is read below.
    if (chat.hydrateAfterSend) {
      chat.hydrateAfterSend = false;
      hydrate(chat).catch(() => {});
    }
    // The view follows the turn (D7): the newest finished turn's facts, and the settings document, refetched — a
    // command may have turned knobs, and every model turn moved the ledger (`usage`, Step 6 §2.3) that Spend and
    // Cache read, as a compaction on the way moved the window.
    if (turn.facts) applySessionView(chat, { facts: turn.facts });
    refreshSessionDoc(chat);
    readTurnMemory(chat);
    // The panes follow the turn in place, each reading again what it moved: drawn anew, they put new elements under a
    // resting pointer at each turn's end (the owner's of 11-01).
    rail.refresh();
    views.draw();
    if (turn.paused) transcript.pause(turn);
    if (document.hidden) sayEnded(chat, endWord(turn));
    if (document.hidden && chat.chainId) {
      movedChains.add(chat.chainId);
      paintCatchUp();
    }
    chat.goalAt = 0; // the turn may have set, spent or met the goal: the panel looks again now
    page.refreshStatus(chat);
    // Each compaction the composer made for this turn — at its line, for a seed its coding agent refused, in the middle of
    // it — is a boundary row after the turn it ended on (a fold leaves the newest turns whole), where a read places it
    // (`placeBoundary`): finish() read the rows by the ids the turn's record names (`composedCompactions`). A read that
    // landed as the turn finished (another page's message following on, the feed back) holds them already; one undone
    // since that read — here or in another tab (`undoneIds`) — stays gone; the Undo is the newest's, as that read gave it,
    // and nobody's once a message has gone since (`sentSince`).
    const undone = chat.undoneIds || new Set();
    for (const row of turn.composedCompactions || []) {
      if (undone.has(Number(row.id))) continue;
      if (row.undoable && !sentSince) undoOnlyOn(chat, row);
      const placed = row.undoable && (sentSince || newerCompaction(chat.turns, row.id)) ? { ...row, undoable: false } : row;
      // A read asked before it lacks it, and is told it (`hydrate`) — one this page holds already too: a read keeps no
      // compaction row it lacks (history.js `mergedTurns`).
      (chat.rowsHeard ||= []).push({ at: Date.now(), row: placed, asRead: true });
      if (holdsRow(chat.turns, row)) continue;
      const home = placeBoundary(chat.turns, placed);
      if (home) transcript.drawBoundaries(home);
    }
    if (chatOf(state.currentId) === chat) paintMeter(chat);
    // Its row where it stands now, its chat alone read (the performance pass of 11-30: the whole list was).
    sidebar.chatsMoved([chat.chainId]);
    nowIn(chat);
    // The turn may have written in a new place or moved a branch (HarnessV4_Git_Plan GWC-59), and its branch's count with
    // them: the strip's `+N −N` is the place's.
    if (chatOf(state.currentId) === chat) headerModule.refreshGit();
    if (goalRefused) return refuse("The goal could not be changed. Review the reply and edit your message.", false, false);
  }

  /**
   * Where the shown chat's agent works now, on the header (HarnessV4_Git_Plan GW-D65): its running turn's newest
   * `place`; nothing once the turn ended.
   * @param {any} chat
   */
  function nowIn(chat) {
    if (chatOf(state.currentId) !== chat) return;
    headerModule.setNow(chat.live?.turn?.aligned?.place || null);
    // The browser's line goes as the turn ends: the runs list may have moved before it did.
    paintBrowserLine();
  }

  /** One message into a run's mailbox (the composer's Enter and Ctrl+Enter; `interrupt`: the menu's Interrupt and send, a
   *  note that interrupts its coding agent; `images`: the pictures it carries into a run that reads them).
   *  `overrules`: the saved agents' answers a note overrules (HarnessV4_Tasks E15 step 3) — Filament tells the agent
   *  whose, with the note. `use`: the agents' tags the note's words name with an `@` past their start
   *  (HarnessV4_OneAgent_Plan OA2): nothing starts — the running turn reads Filament's line beside the note,
   *  telling it to use them, and the answer names them (`use`).
   *  `weigh`: the person asked that a fork of the turn weigh the note first (the ⌄ menu's Weigh aside first, `/steer-fork`).
   *  `via`: the row of the ⌄ menu it went by, and whether by a key or a click (the owner's of 11-09): its steer event keeps it.
   *  @param {string} runId @param {{ kind: string, text: string, interrupt?: boolean, images?: { name: string, mediaType: string, data: string }[], overrules?: import("../composer/overrule-line.js").Overruling[], use?: string[], weigh?: boolean, via?: import("../composer/queue.js").SendVia }} m */
  const steerPost = (runId, m) =>
    api(`/runs/${encodeURIComponent(runId)}/steer`, { method: "POST", body: { kind: m.kind, text: m.text, from: "harness", ...(m.interrupt ? { interrupt: true } : {}), ...(m.images?.length ? { images: m.images } : {}), ...(m.overrules?.length ? { overrules: overrulesSent(m.overrules) } : {}), ...(m.use?.length ? { use: m.use } : {}), ...(m.weigh ? { weigh: true } : {}), ...(m.via ? { via: m.via } : {}) } });

  /** A model a coding agent serves: its turns run no loop of Filament's; its run says whether it takes words mid-turn.
   *  @param {string} name */
  const codingAgentModel = (name) => {
    const id = offeredId(state.models, name);
    return !!id && !!state.models.find((/** @type {any} */ m) => m?.id === id)?.codingAgent;
  };

  /**
   * The run is known: the messages held for it go to its mailbox in the order typed, each bubble swapped for the one
   * the mailbox answered with (the event log matches that id). One the run refused — it had already ended — goes out as
   * the next message instead (HarnessV3-CodebasePass decision 2); so do all of them where the run is a coding agent's
   * that takes no words mid-turn (HarnessV3-ACP AC3-1).
   * @param {any} chat @param {any} live
   */
  async function deliverHeld(chat, live) {
    if (!live.held.size()) return;
    if (live.runKind === "coding-agent" && !agentTakesWords(live.steer)) return requeueHeld(chat, live, live.held.release(), agentQueuesWords(live.own));
    const refused = [];
    for (const r of await live.held.flush(String(live.runId))) {
      live.turn.steers = live.turn.steers.filter((/** @type {any} */ s) => s.id !== r.held.id);
      if (r.out) {
        transcript.addSteer(live.turn, { id: r.out?.message?.id || r.held.id, kind: r.held.kind, text: r.held.text, read: false, unread: false, ...(r.out.message?.destination ? { destination: r.out.message.destination } : {}), ...(r.held.overrules?.length ? { overrules: r.held.overrules.map((/** @type {any} */ o) => ({ name: o.name })) } : {}) });
        noteOverruled(chat, r.held.overrules || [], r.held.text);
        if (r.out?.use?.length) live.turn.useNoted = true;
      } else refused.push(r.held);
    }
    transcript.markSteers(live.turn);
    requeueHeld(chat, live, refused);
  }

  /**
   * Held messages no run will read: off the turn, into the chat's queue (`queueNext`), so the next turn sends them, and
   * says so. No run heard the row one was sent by (`via`, the owner's of 11-09): the turn it starts says it.
   * @param {any} chat @param {any} live @param {{ id: string, text: string, overrules?: any[], via?: import("../composer/queue.js").SendVia }[]} list
   * @param {string} [said]  why, for the toast: by default, the turn ended before its run read them
   */
  function requeueHeld(chat, live, list, said) {
    if (!list.length) return;
    const gone = new Set(list.map((m) => m.id));
    live.turn.steers = live.turn.steers.filter((/** @type {any} */ s) => !gone.has(s.id));
    transcript.markSteers(live.turn);
    const queued = list.map((m) => (m.overrules?.length || m.via ? { text: m.text, files: [], ...(m.overrules?.length ? { overrules: m.overrules } : {}), ...queuedVia(m) } : m.text));
    queueNext(chat, queued, said || (list.length === 1 ? "The turn ended before its run could read your message — it goes out as the next one" : `The turn ended before its run could read ${list.length} messages — they go out next, in order`));
  }

  /**
   * Messages for the next turn, into the chat's queue: sent as the next message when the turn ends, or kept there while
   * a stop or an error has paused the queue. Another chat shown, they wait in their own chat's queue, which says so when
   * it is opened again.
   * @param {any} chat @param {(string | import("../composer/queue.js").QueuedMessage)[]} texts @param {string} said  why, for the toast
   */
  function queueNext(chat, texts, said) {
    if (chatOf(state.currentId) !== chat) return queueAdd(queueOf(chat), texts);
    composer.enqueue(texts);
    toast(said);
  }

  /**
   * The chat's own queue (HarnessV3-Views V3), made the first time it is asked for — and taking back, then, what it held
   * when the page last went away (HarnessV4_Tasks U4): first, in order, paused for Continue.
   * @param {any} chat @returns {import("../composer/queue.js").QueueState}
   */
  /**
   * A chat not shown whose own turn ended done sends its next queued message (the owner's of 10-30: one queued in a chat
   * whose turn ended while they were in another waited there, paused, for Continue): as the composer's drain sends the
   * shown chat's, one per turn end — the turn it starts sends the next as it ends — but as the chat's own send, its
   * model and folder, never into the chat shown. A turn of its own that runs after all, or a send it refused, puts the
   * message back first, the refusal paused in its words. A turn that went on elsewhere sends nothing: its queue waits.
   * @param {any} chat
   */
  async function drainElsewhere(chat) {
    if (chat.live || chatOf(state.currentId) === chat) return;
    const st = queueOf(chat);
    const next = awayNext(st);
    if (!next) return;
    const why = noRefusal();
    const ok = await sendMessage(queuedText(next), queuedFiles(next), "normal", { queued: true, overrules: queuedOverrules(next), ...queuedAnswer(next), ...queuedVia(next), chat, why });
    if (ok === "queue") awayBack(st, next);
    else if (ok === false) awayBack(st, next, why.said, why.again, why.question);
  }

  /**
   * A turn of this page's ended in a chat not shown — its send's, or that send followed again after its connection
   * dropped: its queue hears the ending, and sends its next message where the turn ended done, and the one Stop and send put
   * first whatever ended it, as the shown composer's queue does (the bug hunt of 10-30). A stop or a failure pauses it,
   * saying so; a question keeps it for the person, whom opening the chat tells they were away. A send that met the chat
   * held waits on its row (`waiting`), and its queue waits behind it.
   * @param {any} chat @param {"done" | "stopped" | "error" | "paused" | "waiting"} endedBy
   */
  function endedElsewhere(chat, endedBy) {
    const st = queueOf(chat);
    const now = st.now;
    if (turnEnded(st, endedBy) && (now || endedBy === "done")) void drainElsewhere(chat);
  }

  function queueOf(chat) {
    if (chat.queue) return chat.queue;
    const st = (chat.queue = queueState());
    // A chat with no session yet has nothing kept: its first send makes the session.
    if (!chat.chainId) return st;
    const back = kept.take(String(chat.chainId));
    queueRestored(st, back.items);
    // Taken back, it is kept again at once: the page's process going down before the next second's look would lose the
    // queue the crash notice says waits (Fable 5.2's review of 11-17).
    if (back.items.length) kept.keep(String(chat.chainId), [...st.items]);
    if (back.lost.length) toast(keptLostWords(back.lost), "err");
    return st;
  }

  return { sendMessage, codingAgentModel, queueNext, queueOf, drainElsewhere, steerPost, nowIn, requeueHeld,
    endedElsewhere, deliverHeld };
}
