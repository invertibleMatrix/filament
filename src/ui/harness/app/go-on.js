// @ts-check
// A chat that goes on elsewhere or again: on another account or model, a message sent again once a limit is over, room made
// before a switch, a compaction asked for with what comes after it, a sign-in, an agent installed.
import { api, VIEW_ONLY_REFUSED } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { askOf, askQuestion, withoutAsked } from "../conversation/interaction.js";
import { messageContent } from "../composer/attachments.js";
import { queuedAnswer } from "../composer/queue.js";
import { choiceCompaction, isClientView } from "../widgets/compaction.js";
import { windowFace } from "../widgets/context.js";
import { asksYou } from "../lib/agent-words.js";
import { againOf, sentOnce } from "../lib/labels.js";
import { forkable, newestOnRecord } from "../conversation/history.js";
import { onBus } from "../lib/bus.js";
import { accountName } from "../../lib/accounts.js";
import { openSignIn } from "../sign-in.js";
import { openInstall } from "../install-sheet.js";
import { keepCodingAgents } from "../lib/coding-agents.js";

/** @param {import("../app.js").Page} page */
export function createGoOn(page) {
  const { accountWord, accountsHeard, armResume, errText, holdResume, keepAccount, modelOn, sendAsked, toast,
    viewOnlyPage } = page;

  /**
   * Go on with a turn its plan stopped on another agent upstream (HarnessV3-ACP AC3-6): the session's model becomes the
   * same model on that upstream (`modelOn`); the agent's new session is seeded from Filament's copy, and the turn's words
   * go again. False where they do not go — a turn runs in the chat or a message waits for it, before the model is written
   * or after, the model could not be written, one Continue on is under way already, or the turn has nothing to send
   * again —: the card gives itself back. One under way is the chat's `continuing`, its write's stop: the card's Cancel
   * stops it (`stopContinue`), or the countdown's where one is armed. A countdown armed (`armResume`) is held while the
   * model is written, sending nothing: where the words go it is let go, else it stands again. A send refused before its
   * first wait (the tab turned read-only meanwhile, a chat switched away from could not be readied) is a way not taken;
   * one refused later (the chat could not be readied, the page had lost its own running turn, the chat is its client's)
   * arms the countdown again and gives the card back (`limitBack`). Either way it is armed only where its time is still
   * to come: one that passed meanwhile would send "continue" at once in place of the way taken — into what refused the
   * words or the model's write, or behind the turn the card is to be answered after —, and the card is the way on; a card
   * dismissed meanwhile takes the countdown with it. A model written stays the session's: a refusal after it says so,
   * with the send's own words (its `why`) — the toast holds one message —, and a send that throws is refused in its words.
   * @param {any} chat @param {any} turn @param {string} upstream @returns {Promise<boolean>}
   */
  async function continueOn(chat, turn, upstream) {
    if (chatOf(state.currentId) !== chat || chat.continuing || page.turnRunsIn(chat)) return false;
    const again = againOf(turn);
    if (!again.text && !again.attachments.length && !again.brief) {
      toast(again.wake || again.once ? SENT_ONCE : "Nothing of this message can go again from here — what went with it is not kept on the page: send it again from the box", "err");
      return false;
    }
    const name = modelOn(upstream);
    if (!name) return false;
    // A Cancel stops the write — the countdown's where one is armed, else the card's own (`stopContinue`): no clock ends
    // it, and a Continue on stopped is a way not taken.
    const stop = new AbortController();
    holdResume(chat, () => stop.abort());
    chat.continuing = stop;
    const written = await page.writeSessionSettings(chat, { patch: { model: { name } } }, { signal: stop.signal }).catch((e) => (toast(errText(e), "err"), false));
    chat.continuing = null;
    /** Nothing went: the countdown held stands again, where its card does and its time is still to come. */
    const standAgain = () => {
      if (chat.resume?.held) armResume(chat, turn.shimDismissed || chat.resume.at <= Date.now() ? null : chat.resume.at);
    };
    if (!written) return (standAgain(), false);
    if (chat.live || chat.waiting) {
      toast(`The session runs on ${name} now, but ${chat.live ? "a turn began in this chat meanwhile — answer the card once it ends" : "a message waits for this chat now — answer the card once that one has gone"}`, "err");
      return (standAgain(), false);
    }
    /** Why the message did not go, where it did not: this send's own (waiting.js `Refusal`). */
    const why = page.noRefusal();
    const moved = () => (why.said ? toast(`The session runs on ${name} now, but the message did not go: ${why.said}`, "err") : toast(`The session runs on ${name} now`));
    const sending = sendAgain(chat, turn, { why });
    const sent = sending.catch((e) => page.refuserOf(why)(errText(e)));
    // A send refused before it went has answered already: of the two, the race takes the one settled first.
    if ((await Promise.race([sending, null]).catch(() => false)) === false) return (moved(), standAgain(), false);
    const held = chat.resume?.held ? chat.resume.at : null;
    armResume(chat, null);
    void sent.then((s) => {
      if (s !== false) return;
      moved();
      if (held != null && held > Date.now() && !chat.resume && !turn.shimDismissed && !sentOnce(turn)) armResume(chat, held, turn);
      page.transcript.limitBack(turn);
    });
    return true;
  }
  /**
   * The limit card's Cancel of a Continue on under way where no countdown is armed: its model's write is stopped, and the
   * way is not taken (`continueOn`). @param {any} chat
   */
  function stopContinue(chat) {
    chat.continuing?.abort();
  }
  /** A thread's brief asked to go again while its chat's turn runs, a message waits for it or room is made: it is no note into a turn, and waits in no queue. */
  const BRIEF_AGAIN_LATER = "A thread's brief goes again once nothing runs or waits in its chat: Retry then";
  /**
   * A way on asked of a message of Filament's that does not go again by it (labels.js `againOf`): a card's answer on the
   * first message of a chat Filament made for it, or on a watcher's wake that keeps nothing of who woke it (`once`);
   * Continue on of either, or of any watcher's wake — it sends a message again on another account, and a wake is none.
   */
  const SENT_ONCE = "This message is Filament's own, sent for a run it started: it does not go again this way — Retry where its failure offers it, or start that run again where it started";
  /**
   * A watcher's wake that failed, sent again by a way on (`againOf`'s `wake`; r-doors, 11-12: its Retry posted the wake's
   * words as the person's message, and the turn ran in the chat's own mode): Filament is asked for the watcher's run
   * again, by the turn's number — no word of the wake goes from the page, which Filament reads from the chat's own
   * record —, and the turn it starts comes as a watcher's does, by the chat's follow. True once it began; false where it
   * was refused, in the server's words (kept on `why`), said where the chat is shown.
   * @param {any} chat @param {{ project: string, id: string, turn: number }} wake @param {import("./waiting.js").Refusal} why
   */
  async function wakeAgain(chat, wake, why) {
    try {
      await api(`/space/${encodeURIComponent(wake.project)}/routines/${encodeURIComponent(wake.id)}/run`, { method: "POST", body: { again: wake.turn } });
      return true;
    } catch (e) {
      return page.refuserOf(why)(errText(e), chatOf(state.currentId) === chat);
    }
  }
  /** The content a message a card asked about carries as it goes again (`sendAgain`). @param {any} turn */
  function againContent(turn) {
    const again = againOf(turn);
    return messageContent(again.brief ? "" : again.text, again.attachments, again.brief ?? null);
  }
  /**
   * A turn's message sent again by a way on (Retry, a card's answers, Continue on), in the turn's own chat: its words and
   * the pictures and files that went with them (`againOf`), so a message of pictures alone goes again too — and the saved
   * agents' answers it overruled, so it overrules them as it did when first sent (the owner's of 11-01: only Not now kept
   * them). A turn read back from its record names them by the record's own fields, which are what the server reads.
   * A thread's brief goes again as the brief it was (`sendMessage`'s `brief`): Filament's block, with no words for the
   * page to read a command, a tag or a note from. A watcher's wake has no words to send: the answer that asks for it
   * asks its watcher's run again before it comes here (`sendAsked`, `wakeAgain`).
   * A turn that failed is named by its number (`continues`): where Filament's own loop ran it and it did work, the turn
   * goes on from its last finished round, its work kept and the failed request asked again, and its message is not sent a
   * second time (the owner's of 11-26). Filament judges whether it can. A row a card stopped names the failed turn its
   * message went on from, where it did — never its own number, a guess for a turn that never ran.
   * Answers the send, which settles once its turn has run — or at once, where it was refused — and false with nothing to
   * send. @param {any} chat @param {any} turn @param {Parameters<typeof page.sendMessage>[3]} [o]
   */
  function sendAgain(chat, turn, o = {}) {
    const again = againOf(turn);
    if (again.brief) return page.sendMessage("", [], "normal", { ...o, replaces: turn, ...sendsIn(chat), brief: { block: again.brief, view: turn.brief } });
    const overrules = turn.overrules?.length ? { overrules: turn.overrules } : {};
    const n = Number.isInteger(turn.continues) ? turn.continues : turn.status === "error" && !turn.askedAt ? Number(turn.n) : NaN;
    const continues = Number.isInteger(n) && n > 0 ? { continues: n } : {};
    return again.text || again.attachments.length ? page.sendMessage(again.text, again.attachments, "normal", { ...o, ...overrules, ...continues, replaces: turn, ...sendsIn(chat) }) : Promise.resolve(false);
  }

  /**
   * Words sent for the person from outside the box — a card's command, a decision's answer, a line from a sub-agent's view
   * to the main agent, a widget's command, Run as a flow, the Plan page's sentence, a Deny's words to a coding agent — and
   * Filament's own (a task's carry-on, Resume's "continue"), in the chat shown: where they are to wait (`sendMessage`'s
   * "queue": a message waits on the chat's row, a turn runs that takes no words now), they wait in the chat's queue as
   * words typed in the box do.
   * @param {string} text @param {{ ours?: boolean, allow?: boolean }} [o]  `allow`: a permission card's press, Allow (true)
   *   or Deny (false), which waits in the queue with its words
   */
  async function sendOrQueue(text, o = {}) {
    const sent = await page.sendMessage(text, [], "normal", o);
    if (sent === "queue") {
      const answer = queuedAnswer(o);
      page.composer.enqueue([Object.keys(answer).length ? { text, files: [], ...answer } : text]);
    }
    return sent;
  }

  /**
   * The turn the header's Fork and its shortcut fork at: the chat's newest turn the session forks at (history.js
   * `forkable`: on record, ended with its answer) — one read from the transcript as much as one this page sent (a bare
   * past card is no turn). @param {any} chat
   */
  function forkAt(chat) {
    return (chat?.turns || []).findLast((/** @type {any} */ t) => (!t.past || t.history) && forkable(t)) || null;
  }

  /**
   * Where an answer's message goes: its own chat, which need not be the one shown by the time it goes — a card's Compact
   * and send waits for its compaction, a minute and more, and the person may open another chat meanwhile. Shown, the
   * send is the composer's own; not shown, it goes as the queue of a chat not shown sends (`sendMessage`'s `chat`).
   * @param {any} chat
   */
  const sendsIn = (chat) => (chatOf(state.currentId) === chat ? {} : { chat });
  /**
   * Not now on the card that stopped a message before it was sent (the owner's of 11-01: "if we press Not Now on
   * compaction card then the message should not go in transcript. it should return back into composer with everything
   * like if file is attached that should also be back"): the message is on no record, so its row goes, as a way on that
   * sends it again takes it (`withoutAsked`), and the message is in the box again — its words as they were typed, its
   * pictures and files, the saved agents' answers it overruled — ahead of what the box holds. Its words kept as the
   * session's draft for a refresh (C33) stand in the box once the chat was opened again: as they were, they give way to
   * the words as typed; typed on, the box stays as the person left it — once, not twice. A chat it was the only message
   * of is drawn again, its Start with it, and named as it is again. False where the message is on record (a seed its
   * agent refused) or the chat is not shown: the card closes and the row stays.
   * @param {any} chat @param {any} turn
   */
  function takeBackAsked(chat, turn) {
    const unasked = chatOf(state.currentId) === chat ? withoutAsked(chat.turns, turn) : null;
    if (!unasked) return false;
    chat.turns = unasked;
    // Nothing ran, so nothing finished: the left bar's Now, which listed it as needing you, lets it go home — before
    // anything draws the bar again, where the chat, asked no more, would stand as the open chat's row, "finished". A stop
    // heard while the page was out of sight marked the chat unread (`sayEnded`), which Done reads as finished: it is read.
    if (chat.chainId) {
      if (state.unreadChains.has(String(chat.chainId))) page.markRead({ id: String(chat.chainId) });
      page.sidebar.homeChat(String(chat.chainId));
    }
    if (unasked.length) page.transcript.dropTurn(turn);
    else page.drawChat(chat);
    const again = againOf(turn);
    const kept = again.text.trim();
    const box = page.composer.draft().trim();
    if (kept && box === kept) page.composer.setDraft("");
    // Typed on: the box goes on past them at a word's end — "ok" is not the start of "okay".
    const word = /[\p{L}\p{N}_]/u;
    const typedOn = !!kept && box.length > kept.length && box.startsWith(kept) && !(word.test(kept.at(-1) || "") && word.test(box[kept.length]));
    page.composer.takeBack(typedOn ? "" : turn.typed ?? again.text, again.attachments, turn.overrules);
    // The chat's name — the message may have been what named it — and the status under the box, which said the turn
    // stopped, read the chat as it is now.
    page.setTitle(chat);
    page.sidebar.drawOpen();
    page.paintStatus(chat);
    return true;
  }
  /**
   * The chats whose message a card stopped before it was sent, with the card's question and when it stopped: the left
   * bar's Now lists each as needing you, never as finished (the owner's of 11-01: "Now lists that chat under Done ·
   * finished, though nothing was sent"). A chat's newest turn alone: a way on, or Not now, takes the stopped one off. The
   * page at work for that message is said too, under Working (the review of 11-01): room made for it on its card's
   * Compact and send (`turn.makingRoom`), and the message gone again with its answer on its way (`turn.again`) — the
   * server holds no turn while room is made, nor before it hears the message.
   * @returns {Map<string, { line: string, at: number, working?: boolean }>}
   */
  function askedChats() {
    /** @type {Map<string, { line: string, at: number, working?: boolean }>} */
    const out = new Map();
    for (const c of state.chats.values()) {
      const t = c.chainId ? c.turns?.at(-1) : null;
      if (!t) continue;
      const ask = askOf(t.reply?.errorBody, null);
      if (ask && t.makingRoom) out.set(String(c.chainId), { line: "making room", at: t.makingRoom, working: true });
      else if (ask) out.set(String(c.chainId), { line: askQuestion(ask), at: Number(t.askedAt) || Date.now() });
      else if (t.again && !t.reply && c.live) out.set(String(c.chainId), { line: t.again.line, at: t.again.at, working: true });
    }
    return out;
  }
  /**
   * The chats whose compaction is written between their turns — a Compact, /autofit —, and when it began: the left bar's
   * Now lists each under Working while it is (the owner's of 11-21: "when open a chat and compact this, then it should
   * move from project to Working section"). The server's word, every chat's (`state.compacting`); and this page's ask
   * before its first word comes (`compactAsked`), its start not said yet (0). Not the summary of Filament's copy alone
   * (C29), which nobody asked for, nor one a turn makes as it starts (at its line, or for the fresh session its agent's
   * stale tools ask for), nor where this page's turn runs: the turn's row says it.
   * @returns {Map<string, { at: number }>}
   */
  function compactingChats() {
    /** @type {Map<string, { at: number }>} */
    const out = new Map();
    for (const [chain, p] of state.compacting) {
      if (!p || p.door === "copy" || p.door === "line" || p.door === "fresh" || page.chatByChain(String(chain))?.live) continue;
      out.set(String(chain), { at: Number(p.since) || 0 });
    }
    for (const c of state.chats.values()) {
      if (c.chainId && !c.live && Number(c.compactAsked) > 0 && !out.has(String(c.chainId))) out.set(String(c.chainId), { at: 0 });
    }
    return out;
  }
  /**
   * The mark of a message a card stopped as it goes again, on the turn that takes its place (`turn.again`): Now says it
   * at work until the server's word of the turn comes — room was made for it, else it is sending.
   * @param {any} stopped
   */
  function againMark(stopped) {
    return { at: Date.now(), line: stopped.makingRoom ? "making room" : "sending" };
  }
  /**
   * The card's Compact and send (HarnessV4_Tasks C26, U11): the way chosen on it (`choiceCompaction`), with the side model
   * picked there for this once; then the refused message again, past the cold question — the card was its answer — with a
   * switch's form (`carry`, A7). While room is made the turn says so (`makingRoom`), and the left bar's Now with it; an
   * answer that could not go answers false, or the words of why, and the card asks again.
   * @param {any} chat @param {any} turn @param {string | null} choice @param {{ model?: string } | null} once
   * @param {string | null} carry
   * @returns {Promise<boolean | string>}
   */
  async function compactAndSend(chat, turn, choice, once, carry) {
    if (page.turnRunsIn(chat) || !chat.chainId) return false;
    const c = choiceCompaction(choice, once?.model ?? null);
    turn.makingRoom = Date.now();
    page.sidebar.refreshNow();
    /** @type {boolean | string} */
    let made = false;
    try {
      made = await page.compactSession(chat, c.method, c.way, c.once, { sending: true, message: againContent(turn) });
    } finally {
      if (made !== true) {
        turn.makingRoom = 0;
        page.sidebar.refreshNow();
      }
    }
    if (made !== true) return made || false;
    // The message goes again in the turn's place (`sendAsked`), or waits in the chat's queue. A send refused before it
    // took that place — another tab took the chat over while room was made — leaves the message where it was, its card's
    // question standing with why: room is made for it no more (the review of 11-01: Now said so until a reload).
    try {
      return await sendAsked(chat, turn, { sendAsIs: true, carry });
    } finally {
      if (turn.makingRoom && chat.turns.includes(turn)) {
        turn.makingRoom = 0;
        page.sidebar.refreshNow();
      }
      // Its message went, and what waited for the room goes at its turn's end; refused, what waited goes now.
      page.roomMade(chat);
    }
  }
  /**
   * What a switch's card makes room by before its message goes, by the way chosen on it: the handoff (the owner's of
   * 11-08) — the model that answered the chat's last turn writes its summary first, Filament's by the loop's model from
   * its cache while it is warm, a coding agent's in its own session (the compaction `by: "last"`) —; the side model's
   * summary of Filament's copy (`side`, the owner's of 11-27: the compaction `once: { writer: "model" }`), by the side
   * model picked on the card for this once where one was (`sideModel`, the owner's of 12-07); or into Filament's loop the
   * instant fold, with no model call (`fold`, the owner's of 12-07).
   * @param {import("../conversation/interaction.js").Handoff | { way: "fold" }} first @param {string | null} [sideModel]
   * @returns {{ method?: "summary" | "fold", way?: "self", once?: { writer: "model" | "session", model?: string }, by?: "last" }}
   */
  function switchRoom(first, sideModel = null) {
    if (first.way === "fold") return { method: "fold" };
    if (first.way === "side") return { method: "summary", once: { writer: "model", ...(sideModel ? { model: sideModel } : {}) } };
    return { ...(first.way === "summary" ? { method: "summary", once: { writer: "session" } } : { way: "self" }), by: "last" };
  }
  /**
   * A switch's way first (`switchRoom`), then the refused message past the card, the side switched to starting from what
   * it made. While it is made the turn says so (`makingRoom`), as Compact and send's does; one that could not be made
   * answers the words of why, and the card asks again.
   * @param {any} chat @param {any} turn @param {ReturnType<typeof switchRoom>} room
   * @returns {Promise<boolean | string>}
   */
  async function roomAndSend(chat, turn, room) {
    if (page.turnRunsIn(chat) || !chat.chainId) return false;
    turn.makingRoom = Date.now();
    page.sidebar.refreshNow();
    /** @type {boolean | string} */
    let made = false;
    try {
      made = await page.compactNow(chat, { ...room, sending: true, message: againContent(turn) });
    } finally {
      if (made !== true) {
        turn.makingRoom = 0;
        page.sidebar.refreshNow();
      }
    }
    if (made !== true) return made || false;
    try {
      return await sendAsked(chat, turn, { sendAsIs: true });
    } finally {
      if (turn.makingRoom && chat.turns.includes(turn)) {
        turn.makingRoom = 0;
        page.sidebar.refreshNow();
      }
      page.roomMade(chat);
    }
  }
  /**
   * The compaction card brought up by `/compaction` (the owner's words of 10-18: "make a command to summon the compaction
   * card if i need to so that i don't have to wait for it to show up itself") and by the ring's Compact now… (proposal_ux
   * D6): the card that asks before a message, after the chat's last turn, with the chat's figures as the ring shows them
   * (`windowFace`) and the message typed after the word, which goes once room is made, or as it is. Brought up again, it
   * keeps a message it held where none came with the word. While a turn of Filament's loop runs and no message comes with
   * it, it asks to make room at the turn's next step (`midTurn`). A chat with no session has nothing to compact; a coding
   * agent's running turn compacts its own context, and a message waits for any turn to end: each says so, and the draft
   * goes back to the box. The card comes into sight.
   * @param {string} message @param {any[]} files
   */
  function summonCompactionCard(message, files) {
    const chat = chatOf(state.currentId);
    if (!chat?.chainId) {
      toast("Nothing to compact yet: a chat has its session from its first message", "err");
      return false;
    }
    // A turn that waits for your answer — its question, a permission — is answered first: room made
    // between a question and its answer would be made inside that turn.
    if (asksYou(newestOnRecord(chat.turns))) {
      toast("Your agent's turn waits for your answer: answer it first, then bring the card up", "err");
      return false;
    }
    const midTurn = !!chat.live;
    if (midTurn && (message || files.length)) {
      toast("A turn is running in this chat — bring the card up with your message once it ends", "err");
      return false;
    }
    // The turn's own engine once its run is known: the chat's model may have moved since it started (the owner's of 12-05).
    if (midTurn && (chat.live.runKind ? chat.live.runKind === "coding-agent" : page.codingAgentModel(chat.model))) {
      toast("A coding agent compacts its own context as it works — bring the card up once its turn ends", "err");
      return false;
    }
    if (chat.summoned?.work) {
      toast("The card is making room already", "err");
      return false;
    }
    // An outside client's chat: its client owns the history and compacts it (the ring offers no Compact now… there).
    if (isClientView(chat.view)) {
      toast("This chat is its client's: its client owns the history and compacts it", "err");
      return false;
    }
    const words = midTurn ? "" : message || chat.summoned?.message || "";
    const held = midTurn ? [] : message || files.length ? files : chat.summoned?.files || [];
    const face = windowFace(chat.view, page.composer.live());
    chat.summoned = {
      message: words,
      files: held,
      ask: { kind: "summoned", sends: !!(words || held.length), ...(midTurn ? { midTurn: true } : {}), tokens: face.known || face.tokens > 0 ? face.tokens : null, estimated: face.estimated || !face.known, window: face.window, usable: face.line?.tokens ?? null },
      work: null,
    };
    page.transcript.drawSummoned(chat, { reveal: true });
    return true;
  }
  /**
   * The session onto another account of its agent (HarnessV3-ACP AC3-7): its model becomes the same model on that
   * account (`modelOn`), as Continue on moves it, and nothing is sent; a chat with no session yet holds it for its
   * create call. Refused while a turn runs: the account in force is the one the turn spends.
   * @param {string} upstream
   */
  async function switchAccount(upstream) {
    const chat = chatOf(state.currentId);
    const to = state.accounts.find((r) => r.upstream === upstream);
    if (!chat || !to) return;
    if (chat.live) {
      toast("Switch accounts once the turn ends: it runs on the account it started on", "err");
      return;
    }
    const name = modelOn(upstream);
    if (!name) return;
    if (chat.chainId) {
      if (!(await page.writeSessionSettings(chat, { patch: { model: { name } } }))) return;
    } else {
      chat.model = name;
      chat.backingTouched = true;
      page.startPicked = null;
      page.composer.setModel(name);
      page.transcript.startChanged();
    }
    toast(`The next turn runs on ${accountName(to)}`);
  }
  /**
   * The page's accounts as the sign-in sheet and Settings → Coding agents read them (HarnessV3-ACP AC3-7).
   * @type {import("../../lib/accounts.js").AccountKeeper}
   */
  const accountKeeper = {
    rows: () => state.accounts,
    listen: (fn) => accountsHeard.on(fn),
    check: (upstream) => accountWord(upstream, "check").then(() => {}),
    keep: (row) => keepAccount(row),
  };
  /**
   * The sign-in sheet for an account (HarnessV3-ACP AC3-7); `then`, what it offers once signed in. A view-only device's
   * page opens none: a sign-in is a write.
   * @param {string} upstream @param {{ label: string, run: () => void }} [then]
   */
  const signInTo = (upstream, then) => {
    if (viewOnlyPage()) return void toast(VIEW_ONLY_REFUSED, "err");
    void openSignIn(upstream, { keeper: accountKeeper, onToast: toast, then });
  };
  /** Settings → Coding agents' entries as the page keeps them (HarnessV3-ACP AC3-8): read while the section or an install sheet shows. */
  const agentsKeeper = keepCodingAgents(onBus, () => api("/coding-agents"));
  /** The install sheet for a coding agent (HarnessV3-ACP AC3-8); a view-only device's page opens none. @param {string} id */
  const installAgent = (id) => {
    if (viewOnlyPage()) return void toast(VIEW_ONLY_REFUSED, "err");
    void openInstall(id, { agents: agentsKeeper, accounts: accountKeeper, signIn: (upstream) => signInTo(upstream), onToast: toast });
  };

  return { sendOrQueue, agentsKeeper, accountKeeper, wakeAgain, SENT_ONCE, BRIEF_AGAIN_LATER, sendAgain,
    compactAndSend, roomAndSend, switchRoom, sendsIn, takeBackAsked, continueOn, stopContinue, signInTo, forkAt,
    summonCompactionCard, switchAccount, askedChats, compactingChats, againMark, installAgent };
}
