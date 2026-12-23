// @ts-check
// Filament's ask as its server serves it to a coding agent whose program has none of its own (SS-08, catalogues.js
// `agentServedAsk`), and its secret's card (t-secret-card, secret-tool.js). The card goes on the turn's run through the
// turn's own asker (`askPerson`), which waits for the person past the call: a call holds only within its client's
// patience (Cursor's CLI ended one of Filament's calls at 60 s), and the next call names the card's number to go on
// waiting. An answer that lands while no call waits on it reaches the agent as a note of
// Filament's into its turn (`tell`), never dropped. One card waits at a time in a chat, for as long as its asker does:
// the turn that asked it ends its wait (a stop, its run's end), and the asker's answer then lets it go.
import { filamentAskSaid, fromFilamentAsk, heldBy, keepOn } from "../../adapters/agents/asks.js";
import { durationWords } from "../../core/text.js";
import { ASK_OWN_TOOL, askOwnOf } from "./tools.js";

/**
 * @typedef {import("../../adapters/agents/asks.js").AskForm} AskForm
 * @typedef {import("../../adapters/agents/asks.js").AskAnswer} AskAnswer
 * @typedef {{ n: number, form: AskForm | null, at: number, waiters: number, answered: boolean, settled: Promise<AskAnswer> }} HeldAsk
 *   a card asked: its number, the card (none while it is being made), when it was asked, how many calls hold on it
 *   now, whether the person's answer came, and that answer to come
 * @typedef {{
 *   chain: string | null, turn?: string | null, upstream?: string, fenced?: boolean, withinMs: number, signal?: AbortSignal | null,
 *   askPerson?: ((form: AskForm, o: { signal?: AbortSignal | null }) => Promise<AskAnswer>) | null,
 *   callOf?: ((name: string) => Promise<{ id: string, round: number } | null>) | null,
 *   tell?: ((text: string) => void) | null,
 * }} HeldAskCtx  where a call stands: its chat, the person's turn, the asking agent's upstream and whether the chat is
 *   another machine's agents', how long it may hold (its client's patience less a margin), its own signal, the turn's
 *   asker, the agent's own call it came in (whose card it goes on), and the turn's way to tell its agent words of
 *   Filament's at its next step
 * @typedef {{ n: number, open: HeldAsk | null, told: Set<number> }} ChatAsks  a chat's count that numbers its cards, the
 *   one waiting, and those whose answer was told by a note
 * @typedef {{ ok: true, form: AskForm, keep?: import("../../adapters/agents/asks.js").SecretKeeper, ended?: (a: AskAnswer) => void } | { ok: false, error: string }} Opened
 *   a card made for a call, its keeper where it asks for a secret, and what its answer ends
 * @typedef {{
 *   tool: string, noun: string,
 *   read: (input: any) => { ok: true, q: any, n: null } | { ok: true, q: null, n: number } | { ok: false, error: string },
 *   open: (q: any, ctx: HeldAskCtx) => Opened | Promise<Opened>,
 *   said: (form: AskForm, a: AskAnswer, n: number) => string,
 * }} HeldKind  a held tool: its name, what its card is called, its call read (a new card, or one waited on again by its
 *   number), the card made, and what the agent reads of an answer
 */

/** What a call with nobody to ask answers. */
export const NOBODY_TO_ASK = "Not run: no turn of the developer's runs in this session now, so nobody can be asked.";

/** Filament's served ask: a question, its choices and the person's words. @type {HeldKind} */
export const SERVED_ASK = Object.freeze({
  tool: ASK_OWN_TOOL.name,
  noun: "question",
  read: askOwnOf,
  open: (/** @type {any} */ q) => ({ ok: /** @type {const} */ (true), form: fromFilamentAsk(q) }),
  said: (/** @type {AskForm} */ form, /** @type {AskAnswer} */ a, /** @type {number} */ n) => answerText(form, a, n),
});

/**
 * A chat's held cards of one tool, numbered per chat. `now`: the clock their waits are said by; `kind`: the tool.
 * @param {{ now?: () => number, kind?: HeldKind }} [o]
 */
export function createHeldAsks({ now = Date.now, kind = SERVED_ASK } = {}) {
  const { tool, noun } = kind;
  /** Most inactive chats kept in the per-chat held-ask numbering map. */
  const CHATS_MAX = 512;
  /** @type {Map<string, ChatAsks>} */
  const chats = new Map();

  /**
   * The call held on its card: its answer, read; or, past `withinMs`, word that none came yet; or its own signal's end.
   * @param {ChatAsks} chat @param {HeldAsk} held @param {HeldAskCtx} ctx
   * @returns {Promise<{ text: string, isError?: true }>}
   */
  async function waitOn(chat, held, ctx) {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    /** @type {(() => void) | undefined} */
    let onAbort;
    const late = new Promise((resolve) => (timer = setTimeout(() => resolve("later"), Math.max(0, ctx.withinMs))));
    const cut = new Promise((resolve) => {
      if (!ctx.signal) return;
      if (ctx.signal.aborted) return resolve("cut");
      onAbort = () => resolve("cut");
      ctx.signal.addEventListener("abort", onAbort, { once: true });
    });
    held.waiters += 1;
    const got = await Promise.race([held.settled, late, cut]);
    held.waiters -= 1;
    clearTimeout(timer);
    if (onAbort) ctx.signal?.removeEventListener("abort", onAbort);
    if (got === "later") return { text: `No answer yet (ask ${held.n}, ${durationWords(now() - held.at)} so far): the ${noun} stays on the developer's page. Call ${tool} again with ask ${held.n} alone to go on waiting — their answer comes the moment it lands.` };
    if (got === "cut") return { text: `No answer (ask ${held.n}): the call was stopped before the developer answered.`, isError: true };
    if (chat.open === held) chat.open = null;
    return { text: kind.said(/** @type {AskForm} */ (held.form), /** @type {AskAnswer} */ (got), held.n) };
  }

  return {
    /**
     * A held tool's call: a new card put on the turn's run, or `ask` alone, the card waited on again.
     * @param {any} input @param {HeldAskCtx} ctx @returns {Promise<{ text: string, isError?: true }>}
     */
    async call(input, ctx) {
      const v = kind.read(input);
      if (!v.ok) return { text: v.error, isError: true };
      if (!ctx.chain || !ctx.askPerson) return { text: NOBODY_TO_ASK, isError: true };
      const chat = chats.get(ctx.chain) ?? { n: 0, open: null, told: new Set() };
      chats.delete(ctx.chain);
      chats.set(ctx.chain, chat);
      if (chats.size > CHATS_MAX) {
        for (const [k, v] of chats) {
          if (chats.size <= CHATS_MAX) break;
          if (k !== ctx.chain && !v.open) chats.delete(k);
        }
      }
      const open = chat.open;
      if (v.n !== null) {
        const asked = v.n >= 1 && v.n <= chat.n;
        const settled = chat.told.has(v.n) ? `ask ${v.n} is settled: its answer reached you as a note of Filament's` : asked ? `ask ${v.n} is settled` : `you asked no ask ${v.n}`;
        if (!open) return { text: `${settled}: you have no ${noun} waiting now`, isError: true };
        if (v.n !== open.n) return { text: `${settled}: your ${noun} waiting is ask ${open.n}`, isError: true };
        if (!open.form) return { text: `ask ${open.n} is still being put on the developer's page: call ${tool} with ask ${open.n} alone again in a moment`, isError: true };
        return waitOn(chat, open, ctx);
      }
      if (open?.answered) return { text: `the developer answered ask ${open.n}: call ${tool} with ask ${open.n} alone to read their answer`, isError: true };
      if (open) return { text: `your ${noun} waiting is ask ${open.n}: call ${tool} with ask ${open.n} alone to go on waiting for its answer`, isError: true };
      const ask = ctx.askPerson;
      const tell = ctx.tell ?? null;
      /** @type {(a: AskAnswer) => void} */
      let answered = () => {};
      // Held as the chat's one card while it is made: a call meanwhile is told so, never a second card.
      /** @type {HeldAsk} */
      const held = { n: ++chat.n, form: null, at: now(), waiters: 0, answered: false, settled: new Promise((r) => (answered = r)) };
      chat.open = held;
      /** @type {Opened} */
      let made;
      try {
        made = await kind.open(v.q, ctx);
      } catch (e) {
        made = { ok: false, error: `Not asked: ${e instanceof Error ? e.message : String(e)}` };
      }
      if (!made.ok) {
        chat.open = null;
        chat.n -= 1;
        return { text: made.error, isError: true };
      }
      held.form = made.form;
      // On the agent's own call it came in, where the run finds that call: its card is the call's.
      const own = await (ctx.callOf?.(tool) ?? Promise.resolve(null)).catch(() => null);
      const form = own?.id ? { ...made.form, call: String(own.id) } : made.form;
      if (made.keep) keepOn(form, made.keep);
      heldBy(form, () => held.waiters > 0);
      held.form = form;
      const ended = made.ended ?? null;
      /**
       * Its answer, once the asker gives it: read by a call that holds on it, else told the agent by a note into its
       * turn. A stop or the run's end lets it go, with nothing to tell. @param {AskAnswer} a
       */
      const settle = (a) => {
        held.answered = a.outcome !== "cancelled";
        ended?.(a);
        if (chat.open !== held) return a;
        if (a.outcome === "cancelled") chat.open = null;
        else if (!held.waiters && tell) {
          chat.open = null;
          chat.told.add(held.n);
          tell(kind.said(form, a, held.n));
        }
        return a;
      };
      // Asked with no signal of the call's: the card outlives a call its client ends, and ends with its turn.
      ask(form, { signal: null }).then(
        (a) => answered(settle(a ?? { outcome: "cancelled" })),
        () => answered(settle({ outcome: "cancelled" })),
      );
      return waitOn(chat, held, ctx);
    },
  };
}
/**
 * What the agent reads of its question's answer: the person's pick and words, a skip — theirs, or nobody to ask —, or
 * the turn's stop.
 * @param {AskForm} form @param {AskAnswer} a @param {number} n @returns {string}
 */
function answerText(form, a, n) {
  const said = filamentAskSaid(form, a);
  if (said) return `The developer answered your question (ask ${n}): "${said}"`;
  if (a.outcome === "cancelled") return `No answer (ask ${n}): the turn is being stopped.`;
  const why = a.reason?.trim();
  return `${why ? `Not answered (ask ${n}): ${why}.` : `The developer skipped your question (ask ${n}).`} Go on with your recommendation, and say which you took.`;
}
