// @ts-check
// The context meter and the reply's speed: how full the chat's window is after each turn and as the next is composed, what
// each part weighs, and how fast words come.
import { fmt } from "../../lib/format.js";
import { api } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { VISIT } from "../lib/visit.js";
import { callOf } from "../lib/cache-words.js";
import { recordHeld, factsHeld, factsAfterCompaction, factsAfterBoundary, factsOfFreshStart } from "../lib/context-figures.js";
import { turnRecord } from "../lib/labels.js";
import { createSpeedMeter, pausesWriting } from "../lib/speed.js";
import { meterTurnOf, meterCompactionOf } from "../conversation/history.js";

/** @param {import("../app.js").Page} page */
export function createMeter(page) {
  const { POPPED, composer, opening, plainPreview, previewKeyOf, rail, runMoved, sessionChat, shell } = page;

  /**
   * The meter after the session's settings moved (HarnessV4_Tasks U3-10): a model switched to a coding agent that holds
   * none of the chat changes whose figure the ring shows, with no turn in between. Once per settings hash, never while a
   * turn runs (the running turn's own figures hold the meter).
   * @param {any} chat
   */
  function meterFollows(chat) {
    const hash = String(chat.view?.settings?.hash || "");
    if (!hash || chat._meterHash === hash) return;
    const first = chat._meterHash === undefined;
    chat._meterHash = hash;
    if (!first && !chat.live) paintMeter(chat);
  }

  /** Records fetched for the meter, per turn: a reload asks for its newest turn's record once. */
  const meterRecords = new WeakMap();
  /**
   * What else the page keeps of a turn, onto the same turn of a fresh reading (lib/turn-reads.js `withReadRuns`): the
   * meter's record, the way its limit card took (`limitTaken`), its banner dismissed (`shimDismissed`) and what its cards
   * keep of the person's (`cardKept`: a pick, a resend, an answer on its way) — the page's own words, which no reading
   * holds; a reload offers the cards' ways, and shows the banner, again.
   * @param {any} from @param {any} to
   */
  function keptOfTurn(from, to) {
    if (meterRecords.get(from)) meterRecords.set(to, meterRecords.get(from));
    if (from.limitTaken && !to.limitTaken) to.limitTaken = from.limitTaken;
    if (from.shimDismissed) to.shimDismissed = true;
    if (from.cardKept && !to.cardKept) to.cardKept = from.cardKept;
  }

  /**
   * The meter shows what the session holds now, not zero (HarnessV3-Launch LD-D6): the newest finished model turn that
   * measured something — its record when this page has it (the request's anatomy rides on it), else its facts, which
   * outlive the record ring (Facade D2) — until the session changes without a turn: once a compaction was written since
   * that turn, the figure is the server's measure of the next request (factsAfterCompaction). A reloaded turn asks for
   * its record once — the ring may still hold it. A chat with no finished turn holds nothing.
   * @param {any} chat
   */
  function paintMeter(chat) {
    const recOf = (/** @type {any} */ t) => t.rec || meterRecords.get(t) || null;
    const newest = meterTurnOf(chat.turns, (t) => (recOf(t) ? recordHeld(recOf(t), t.rec ? t.reply?.usage : null) : t.facts ? factsHeld(t.facts) : null));
    const landed = factsAfterBoundary(meterCompactionOf(chat.turns, newest), chat.view);
    const rec = !landed && newest ? recOf(newest) : null;
    composer.setFacts(landed || newest?.facts || null);
    composer.setRecord(rec, rec && newest.rec ? newest.reply?.usage || null : null);
    composer.setCall(chat.lastCall || null);
    composer.setUsedAt(chat.live?.usedAt || null);
    if (chat.live) meterBack(chat.live);
    // The move the chat's next turn makes to another reader (the lead's X12 D2, D3), as weighed for the chat as it stands;
    // until the preview says whether settings changed since the newest turn move it at all, the meter holds that turn's
    // window (`pending`): its count is never weighed in a window it was not counted in.
    const key = previewKeyOf(chat);
    const unsure = !!newest && String(newest.settingsHash || "") !== String(chat.view?.settings?.hash || "");
    composer.setMove(chat.live ? null : chat.move?.key === key ? chat.move.value : unsure ? { pending: true, ...moveKnown(chat) } : null);
    // A popped pane's window shows no composer, so no meter: it reads nothing for one.
    if (POPPED) return;
    if (!landed && newest && !rec && newest.requestId && !meterRecords.has(newest)) {
      meterRecords.set(newest, null);
      api(`/requests/${encodeURIComponent(newest.requestId)}`)
        .then((r) => {
          if (!r) return;
          meterRecords.set(newest, turnRecord(r));
          if (chatOf(state.currentId) === chat && !chat.live) paintMeter(chat);
        })
        .catch(() => {});
    }
    // The figure is the preview's `current`, which the server weighs without the compactor's plan: the plain preview
    // (a long chat's plan took over a minute to weigh, for a meter that never reads it). A chat whose transcript has not
    // landed is weighed once it has: a preview asked before is for a state the chat is not in once its turns are read.
    if (chat.live || opening.has(chat) || sessionChat() !== chat) return;
    plainPreview()
      .then((p) => {
        if (chat.live || chatOf(state.currentId) !== chat || previewKeyOf(chat) !== key) return;
        // A switch to another reader: the preview's `current` is that reader's start, never what the meter shows.
        if (p?.moving) {
          if (chat.move?.key !== key) weighMove(chat, key, p.moving);
          return;
        }
        chat.move = { key, value: null, turns: (chat.turns || []).length };
        composer.setMove(null);
        // …or, after a turn that filled a coding agent's context, Filament's copy its fresh session starts from.
        const after = factsAfterCompaction(p?.current) || factsOfFreshStart(p?.current);
        if (!after) return;
        composer.setRecord(null, null);
        composer.setFacts(after);
      })
      .catch(() => {});
  }

  /**
   * The move the chat's next turn makes to another reader, weighed once per state (GET …/switch/next; the lead's X12 D2,
   * D3), said beside the meter, which keeps the side that answered last: at once whether that side is a coding agent
   * (the preview's `moving`), then where to, the way the one order takes now and what the new session starts with.
   * @param {any} chat @param {string} key  the state weighed (`previewKeyOf`) @param {{ fromAgent: boolean }} moving
   */
  function weighMove(chat, key, moving) {
    const shown = () => chatOf(state.currentId) === chat && !chat.live && previewKeyOf(chat) === key;
    const turns = (chat.turns || []).length;
    const marked = { ...moveKnown(chat), fromAgent: !!moving.fromAgent };
    chat.move = { key, value: marked, turns };
    if (shown()) composer.setMove(marked);
    api(`/sessions/${encodeURIComponent(String(chat.chainId))}/switch/next`)
      .then((r) => {
        if (chat.move?.key !== key || !r?.move) return;
        chat.move = { key, value: r.move, turns };
        if (shown()) composer.setMove(r.move);
      })
      .catch(() => {});
  }

  /**
   * What the chat's last weighed move knew that a change of its settings leaves as it was, while the chat stands at the
   * turn it was weighed at: who answered last (`from`, `fromAgent`) and the window the reader it moves to weighs your line
   * in (`window`). A move weighed again — `pending` until the preview says whether the chat still moves, then the
   * preview's mark — keeps them till the new answer, so your line, written for the next reader, does not read in the old
   * reader's window and back meanwhile (the owner's of 12-22). Nothing after a turn since, or where no move was weighed.
   * @param {any} chat
   */
  function moveKnown(chat) {
    const v = chat.move?.turns === (chat.turns || []).length ? chat.move.value : null;
    if (!v) return {};
    return {
      ...(v.from ? { from: String(v.from) } : {}),
      ...(typeof v.fromAgent === "boolean" ? { fromAgent: v.fromAgent } : {}),
      ...(Number(v.window) > 0 ? { window: Number(v.window) } : {}),
    };
  }

  /**
   * The meter follows the running turn (BUG-20): the loop's own measure of what each round sends, or a coding agent's
   * own count of its context as it works (HarnessV3-ACP AC3-5). Kept on the turn, with the output streamed when it came,
   * and shown while its chat is. The speed gauge hears where the writing stops: a round's tools start, or its next round.
   * Each model call's prompt (`round-cache`) is the Cache instrument's last request from then on: kept on the chat, so it
   * holds past the turn's end until the session's ledger books a newer one.
   * @param {any} chat @param {any} live @param {any} e  one of the turn's run events
   */
  function meterHears(chat, live, e) {
    if (e?.type === "round-cache") {
      const call = callOf(e);
      if (!call) return;
      chat.lastCall = call;
      if (chatOf(state.currentId) === chat) composer.setCall(call);
      return;
    }
    // How fast the turn's model writes, as the server measures it for the tray too (lib/speed.js).
    if (e?.type === "speed") {
      speedOf(chat, live).heard(Number(e.tps), Date.now());
      paintSpeed(chat);
      return;
    }
    // The calls a round writes, as the model writes their input (a file's whole text, an edit): writing all the same, so
    // the gauge measures it with the words (the owner's word of 10-27).
    if (e?.type === "round-writing") {
      (live.callChars ||= {})[String(e.round)] = Number(e.chars) || 0;
      measureReply(chat, live);
      return;
    }
    // What the turn runs on, as its run says it: the model its rounds go to from a switch it took, and the window it runs
    // against, said at its start and again at that switch (the owner's of 12-05).
    if (e?.type === "switched" || e?.type === "window") {
      const shown = chat.live === live && chatOf(state.currentId) === chat;
      if (e.type === "switched") {
        if (typeof e.model === "string" && e.model) live.model = e.model;
        if (shown) runMoved();
        return;
      }
      live.window = { window: Number(e.window) > 0 ? Number(e.window) : null, source: e.source ?? null, usable: Number(e.usable) > 0 ? Number(e.usable) : null };
      if (shown) composer.setRunWindow(live.window);
      return;
    }
    if (pausesWriting(e)) live.speed?.pause();
    if (e?.type === "round-start" && Number(e.context) > 0) live.meter = { tokens: Number(e.context), base: live.out || 0 };
    else if (e?.type === "held" && Number(e.tokens) > 0) live.meter = { tokens: Number(e.tokens), window: e.window ?? null, exact: e.exact !== false, base: live.out || 0 };
    else return;
    if (chat.live === live && chatOf(state.currentId) === chat) composer.setLiveHeld(live.meter.tokens, live.meter);
  }

  /** The chats whose Browser pane opened by itself, on their agent's first browser call: once each (BR-D11). @type {Set<string>} */
  const browserOpened = new Set();
  /**
   * A chat's agent calls its browser: the Browser pane opens beside the chat shown, once a chat — closed again, it stays
   * closed — so the person sees what the agent does there. A website's Chat view keeps to the chat: the line over its box
   * offers the pane.
   * @param {any} chat @param {any} e  one of the turn's run events
   */
  function browserHears(chat, e) {
    if (e?.type !== "tool-start" || e.name !== "browser" || !chat?.chainId || browserOpened.has(chat.chainId)) return;
    if (VISIT && shell.view() === "chat") return;
    if (chatOf(state.currentId) !== chat) return;
    browserOpened.add(chat.chainId);
    rail.openTab("browser");
  }

  /** A running turn's meter, its chat shown again: its output so far, its newest live figure, and the window it runs against. @param {any} live */
  function meterBack(live) {
    composer.setLiveOut(live.out || 0);
    if (live.meter) composer.setLiveHeld(live.meter.tokens, live.meter);
    composer.setRunWindow(live.window || null);
  }

  /**
   * The streaming reply, measured once a frame: its output folds into the meter's held figure (the real usage
   * reconciles it at the end — the output becomes part of the NEXT request's prompt); its speed is the run's own figure
   * (`speed`, above). A turn running in a chat not shown keeps both for when it is.
   * @param {any} chat @param {any} live
   */
  function measureReply(chat, live) {
    if (live.meterRaf) return;
    live.meterRaf = requestAnimationFrame(() => {
      live.meterRaf = 0;
      measureNow(chat, live);
    });
  }

  /**
   * The speed gauge of a chat's running reply (lib/speed.js), starting from the figure the chat's last reply left on the
   * same model: another model's says nothing of this one's.
   * @param {any} chat @param {any} live
   */
  function speedOf(chat, live) {
    return (live.speed ||= createSpeedMeter(chat.speedOn === speedKey(live) ? chat.speed || null : null));
  }

  /** The model a reply runs on, as the gauge keeps the chat's figure by it. @param {any} live */
  const speedKey = (live) => `${live.upstream || ""}/${live.model || ""}`;

  /** The streaming reply, measured now: its words and thinking, and the input of the calls its rounds wrote. @param {any} chat @param {any} live */
  function measureNow(chat, live) {
    const calls = Object.values(live.callChars || {}).reduce((/** @type {number} */ n, /** @type {any} */ c) => n + (Number(c) || 0), 0);
    const chars = calls + (live.reply?.blocks || []).reduce((/** @type {number} */ n, /** @type {any} */ b) => n + (b.text || "").length, 0);
    live.out = fmt.tokens(chars);
    const at = Date.now();
    // The model writing is the cache in use: the Cache instrument counts its life from the newest moment, to the second.
    if (chars !== (live.measuredChars ?? 0) && at - (Number(live.usedAt) || 0) >= 1000) live.usedAt = at;
    live.measuredChars = chars;
    if (chat.live !== live || chatOf(state.currentId) !== chat) return;
    composer.setLiveOut(live.out);
    composer.setUsedAt(live.usedAt);
    paintSpeed(chat);
  }

  /** How often the speed gauge is drawn again while a reply runs (ms): often enough that its figure glides. */
  const SPEED_TICK_MS = 150;
  /**
   * The speed gauge shows the shown chat's (AH-S1): its running reply's figure, once the chat's writing says one, else
   * the one its last reply left.
   * @param {any} chat
   */
  function paintSpeed(chat) {
    if (chatOf(state.currentId) !== chat) return;
    const live = chat.live;
    const now = live?.speed?.read(Date.now()) || null;
    composer.setSpeed(now && now.steady != null ? now : chat.speed || null);
    // While the reply runs the figure is drawn again on its own, so it glides to each new measure instead of snapping
    // (the owner's word of 10-27); it stops with the turn, or when the chat goes.
    if (live?.speed && !live.speedTick)
      live.speedTick = setTimeout(() => {
        live.speedTick = 0;
        if (chat.live === live) paintSpeed(chat);
      }, SPEED_TICK_MS);
  }

  /**
   * The reply ended: the chat's figure as it leaves it, kept muted on the strip until the next reply (AH-S1). Filament's
   * own answer to a command was no model writing: the chat keeps the figure from before it.
   * @param {any} chat @param {any} live @param {boolean} model  a model wrote the reply
   */
  function settleSpeed(chat, live, model) {
    const settled = model ? live.speed?.settle() || null : null;
    if (settled) {
      chat.speed = settled;
      chat.speedOn = speedKey(live);
    }
    paintSpeed(chat);
  }

  return { keptOfTurn, paintMeter, measureNow, settleSpeed, meterHears, browserHears, measureReply, meterFollows,
    paintSpeed };
}
