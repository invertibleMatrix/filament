// @ts-check
// Filament's ask as its server serves it to a coding agent whose program has none of its own (SS-08, catalogues.js
// `agentServedAsk`). The question goes on the turn's card through the turn's own asker (`askPerson`), which waits for
// the person past the call: a call holds only within its client's patience (Cursor's CLI ends one of Filament's calls
// at 60 s), and the next call names the question's number to go on waiting, as a worker's ask_lead does. An answer
// that lands while no call waits on it reaches the agent as a note of Filament's into its turn (`tell`), never dropped.
// One question waits at a time in a chat, for as long as its asker does: the turn that asked it ends its wait (a stop,
// its run's end), and the asker's answer then lets it go.
import { filamentAskSaid, fromFilamentAsk } from "../../adapters/agents/asks.js";
import { durationWords } from "../../core/text.js";
import { ASK_OWN_TOOL, askOwnOf } from "./tools.js";

/**
 * @typedef {import("../../adapters/agents/asks.js").AskForm} AskForm
 * @typedef {import("../../adapters/agents/asks.js").AskAnswer} AskAnswer
 * @typedef {{ n: number, form: AskForm, at: number, waiters: number, answered: boolean, settled: Promise<AskAnswer> }} HeldAsk
 *   a question asked: its number, its card, when it was asked, how many calls hold on it now, whether the person's
 *   answer came, and that answer to come
 * @typedef {{
 *   chain: string | null, withinMs: number, signal?: AbortSignal | null,
 *   askPerson?: ((form: AskForm, o: { signal?: AbortSignal | null }) => Promise<AskAnswer>) | null,
 *   callOf?: ((name: string) => Promise<{ id: string, round: number } | null>) | null,
 *   tell?: ((text: string) => void) | null,
 * }} HeldAskCtx  where a call stands: its chat, how long it may hold (its client's patience less a margin), its own
 *   signal, the turn's asker, the agent's own call it came in (whose card the question goes on), and the turn's way to
 *   tell its agent words of Filament's at its next step
 * @typedef {{ n: number, open: HeldAsk | null, told: Set<number> }} ChatAsks  a chat's count that numbers its
 *   questions, the one waiting, and those whose answer was told by a note
 */

/** What a call with nobody to ask answers. */
export const NOBODY_TO_ASK = "Not run: no turn of the developer's runs in this session now, so nobody can be asked.";

/**
 * A chat's served asks, numbered per chat. `now`: the clock their waits are said by.
 * @param {{ now?: () => number }} [o]
 */
export function createHeldAsks({ now = Date.now } = {}) {
  /** @type {Map<string, ChatAsks>} */
  const chats = new Map();

  /**
   * The call held on its question: its answer, read; or, past `withinMs`, word that none came yet; or its own signal's end.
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
    if (got === "later") return { text: `No answer yet (ask ${held.n}, ${durationWords(now() - held.at)} so far): the question stays on the developer's page. Call ask again with ask ${held.n} alone to go on waiting — their answer comes the moment it lands.` };
    if (got === "cut") return { text: `No answer (ask ${held.n}): the call was stopped before the developer answered.`, isError: true };
    if (chat.open === held) chat.open = null;
    return answerText(held, /** @type {AskAnswer} */ (got));
  }

  return {
    /**
     * A served ask's call: a new question put on the turn's card, or `ask` alone, the question waited on again.
     * @param {any} input @param {HeldAskCtx} ctx @returns {Promise<{ text: string, isError?: true }>}
     */
    async call(input, ctx) {
      const v = askOwnOf(input);
      if (!v.ok) return { text: v.error, isError: true };
      if (!ctx.chain || !ctx.askPerson) return { text: NOBODY_TO_ASK, isError: true };
      const chat = chats.get(ctx.chain) ?? { n: 0, open: null, told: new Set() };
      chats.set(ctx.chain, chat);
      const open = chat.open;
      if (!v.q) {
        const asked = v.n >= 1 && v.n <= chat.n;
        const settled = chat.told.has(v.n) ? `ask ${v.n} is settled: its answer reached you as a note of Filament's` : asked ? `ask ${v.n} is settled` : `you asked no ask ${v.n}`;
        if (!open) return { text: `${settled}: you have no question waiting now`, isError: true };
        if (v.n !== open.n) return { text: `${settled}: your question waiting is ask ${open.n}`, isError: true };
        return waitOn(chat, open, ctx);
      }
      if (open?.answered) return { text: `the developer answered ask ${open.n}: call ask with ask ${open.n} alone to read their answer`, isError: true };
      if (open) return { text: `your question waiting is ask ${open.n}: call ask with ask ${open.n} alone to go on waiting for its answer`, isError: true };
      const ask = ctx.askPerson;
      const tell = ctx.tell ?? null;
      /** @type {(a: AskAnswer) => void} */
      let answered = () => {};
      /** @type {HeldAsk} */
      const held = { n: ++chat.n, form: fromFilamentAsk(v.q), at: now(), waiters: 0, answered: false, settled: new Promise((r) => (answered = r)) };
      chat.open = held;
      // On the agent's own call it came in, where the run finds that call: its card is the question's.
      const own = await (ctx.callOf?.(ASK_OWN_TOOL.name) ?? Promise.resolve(null)).catch(() => null);
      if (own?.id) held.form = { ...held.form, call: String(own.id) };
      /**
       * Its answer, once the asker gives it: read by a call that holds on it, else told the agent by a note into its
       * turn. A stop or the run's end lets it go, with nothing to tell. @param {AskAnswer} a
       */
      const settle = (a) => {
        held.answered = a.outcome !== "cancelled";
        if (chat.open !== held) return a;
        if (a.outcome === "cancelled") chat.open = null;
        else if (!held.waiters && tell) {
          chat.open = null;
          chat.told.add(held.n);
          tell(answerText(held, a).text);
        }
        return a;
      };
      // Asked with no signal of the call's: the question outlives a call its client ends, and ends with its turn.
      ask(held.form, { signal: null }).then(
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
 * @param {HeldAsk} held @param {AskAnswer} a @returns {{ text: string }}
 */
function answerText(held, a) {
  const said = filamentAskSaid(held.form, a);
  if (said) return { text: `The developer answered your question (ask ${held.n}): "${said}"` };
  if (a.outcome === "cancelled") return { text: `No answer (ask ${held.n}): the turn is being stopped.` };
  const why = a.reason?.trim();
  return { text: `${why ? `Not answered (ask ${held.n}): ${why}.` : `The developer skipped your question (ask ${held.n}).`} Go on with your recommendation, and say which you took.` };
}
