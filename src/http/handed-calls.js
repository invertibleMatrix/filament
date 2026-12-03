// @ts-check
// The calls a chat's agent was handed back before its own clock ended them (s6 g-time), kept by the chat's name at
// Filament's MCP door until their answer reaches the agent through the door's wait: a call of one of the chat's servers
// (http/mcp-connector.js), and one of Filament's own tools that asked on its permission card, its wait on the person
// spending the agent's clock (t-own-card-clock, http/mcp.js). One table for both, so a chat with no server at the door keeps its own calls too.
import { randomBytes } from "node:crypto";
import { handBackAfter } from "../core/call-clock.js";

/** The most calls a chat holds that its agent was handed back, running or answered and not yet waited for. */
export const RUNNING_MAX = 32;
/** A call still running when its hand-back came. */
const LATE = Symbol("late");
/** What marks a call's end as its refusal — the switch's, a rule's, the person's no — rather than its server's failure. */
const REFUSED = Symbol("refused");

/**
 * A call's refusal as the error its run ends with, its words as its model reads them (`e.words`, turn-bridge.js
 * `permitCalls`): no answer of its server's, for no hook of the person's to read (`refusedOf`), however late a wait
 * hands it over. @param {any} e  what its permit threw @returns {Error}
 */
export const refusedError = (e) => Object.assign(new Error(String(e?.message || e)), { [REFUSED]: typeof e?.words === "string" ? e.words : `Not run: ${String(e?.message || e)}.` });

/** The words of a call's refusal, where its run ended in one (`refusedError`); else null. @param {any} e @returns {string | null} */
export const refusedOf = (e) => (e && typeof e === "object" && typeof e[REFUSED] === "string" ? e[REFUSED] : null);

/**
 * A call handed back to the agent before its own clock ends it: running on, kept by its chat until its answer reaches
 * the agent through a wait (`waitFor`, then `handedOver`), it is stopped (`stop`: the person stopped the chat, its
 * servers were let go of), its turn ended (`endsWith`, Filament's own), or no turn of the chat waits on it for the chat's
 * idle clock (`sweep`). `own`: one of Filament's own tools, its server "filament"; `ctl`: what stops it; `done`: its
 * answer or its failure, once it ends (`ended`, when); `waited`: when a wait last asked for it; `handing`: a wait is
 * handing its answer over now, which no other wait takes until it `settled` — whether it reached the agent; `hooked`:
 * its answer as the person's hooks left it, which a wait that did not reach the agent leaves for the next; `callId`: the
 * agent's call it was made in, which its hooks pair it by; `asks`: whether its card still waits on the person, its tool
 * not yet run.
 * @typedef {{ settled: Promise<boolean>, settle: (reached: boolean) => void }} Handing
 * @typedef {{ id: string, server: string, tool: string, args: Record<string, any>, own: boolean, started: number, ctl: AbortController, done: Promise<{ answer: any } | { error: any }>, ended: number | null, waited: number, handing: Handing | null, hooked?: any, callId: string | null, asks: () => boolean }} Running
 */
/**
 * A call as it runs: `card(true)` as its permission card goes up, `card(false)` as it is answered or withdrawn.
 * @typedef {(signal: AbortSignal, card: (up: boolean) => void) => Promise<any>} HandedRun
 */

/** A call's id as a wait names it: `c:` and eight hex digits, or the digits alone. @param {string} id */
const keyOf = (id) => String(id || "").trim().replace(/^c:/i, "").toLowerCase();

/** @param {{ now?: () => number, max?: number }} [o]  `now`: the clock, a test's own; `max`: the most a chat holds */
export function createHandedCalls({ now = Date.now, max = RUNNING_MAX } = {}) {
  /** @type {Map<string, Map<string, Running>>} */
  const chats = new Map();
  /** @param {string} chat @param {string} id */
  const find = (chat, id) => chats.get(chat)?.get(keyOf(id)) ?? null;
  /** Whether the chat still holds it. @param {string} chat @param {Running} r */
  const holds = (chat, r) => chats.get(chat)?.get(r.id) === r;
  /** What lets go of a call's tie to its turn's end (`endsWith`), once it is forgotten. @type {WeakMap<Running, () => void>} */
  const ties = new WeakMap();
  /** @param {string} chat @param {Running} r */
  const forget = (chat, r) => {
    const held = chats.get(chat);
    if (held?.get(r.id) !== r) return;
    held.delete(r.id);
    if (!held.size) chats.delete(chat);
    r.hooked = undefined;
    ties.get(r)?.();
    ties.delete(r);
  };
  /** Stopped where it still runs, and forgotten. @param {string} chat @param {Running} r @param {string} why */
  const stopOne = (chat, r, why) => {
    forget(chat, r);
    r.ctl.abort(new Error(why));
    r.handing?.settle(true);
  };
  /**
   * The calls a chat's agent was handed back, stopped where they still run and forgotten: Filament's own among them
   * unless `servers` (its servers let go of, which Filament's own outlive until their turn ends).
   * @param {string} chat @param {string} why @param {{ servers?: boolean }} [o]
   */
  const stop = (chat, why, { servers = false } = {}) => {
    for (const r of [...(chats.get(chat)?.values() || [])]) if (!servers || !r.own) stopOne(chat, r, why);
  };

  return {
    /**
     * A call of the chat's: its answer, or — where it runs past `handBackMs` from the agent's request (`arrived`) —
     * handed back, running on and kept by the chat for its agent to wait on, so the agent's own clock never ends it.
     * Until then the agent's `signal` stops it; after, only what stops a call handed back does. `onceAsked`: handed back
     * only once it has asked on its card, up now or answered, else awaited to its end — one of Filament's own, whose
     * tools that ask on none keep the agent's clock themselves. `endsWith`: what stops and forgets it whenever it comes
     * (its turn's end), answered or not, until a wait has handed its answer over; come before the hand-back, the call
     * fails with its reason, kept by nobody. `onEnd`: told as one handed back ends. What `run` throws before the
     * hand-back is the call's failure.
     * @param {string} chat @param {{ server: string, tool: string, args: Record<string, any>, callId?: string | null, own?: boolean }} call
     * @param {HandedRun} run
     * @param {{ signal?: AbortSignal | null, handBackMs?: number | null, arrived?: number | null, onceAsked?: boolean, endsWith?: AbortSignal | null, onEnd?: (() => void) | null }} [o]
     * @returns {Promise<{ answer: any } | { running: Running }>}
     */
    async hand(chat, { server, tool, args, callId = null, own = false }, run, { signal = null, handBackMs = null, arrived = null, onceAsked = false, endsWith = null, onEnd = null } = {}) {
      const ctl = new AbortController();
      let handed = false;
      let asking = false;
      let asked = false;
      /** @type {Running | null} */
      let r = null;
      let woke = () => {};
      const card = (/** @type {boolean} */ up) => {
        asking = up;
        if (!up) return;
        asked = true;
        woke();
      };
      const forward = () => void (handed || ctl.abort(signal?.reason));
      if (signal?.aborted) forward();
      else signal?.addEventListener("abort", forward, { once: true });
      const ends = () => (r ? stopOne(chat, r, "its turn ended") : ctl.abort(endsWith?.reason));
      if (endsWith?.aborted) ends();
      else endsWith?.addEventListener("abort", ends, { once: true });
      const started = arrived ?? now();
      // The person's own clock on the server ends the call where it comes first: the race hands its end over as the answer.
      const after = handBackAfter(handBackMs, { spentMs: now() - started });
      const done = run(ctl.signal, card);
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      let kept = false;
      try {
        if (after == null) return { answer: await done };
        const first = await Promise.race([done, new Promise((ok) => (timer = setTimeout(() => ok(LATE), after)))]);
        if (first !== LATE) return { answer: first };
        // Past the clock before it asked on a card: awaited on until it ends, or it asks.
        while (onceAsked && !asked) {
          const next = await Promise.race([done.then((answer) => ({ answer })), new Promise((ok) => (woke = () => ok(LATE)))]);
          if (next !== LATE) return /** @type {{ answer: any }} */ (next);
        }
        kept = true;
      } finally {
        clearTimeout(timer);
        woke = () => {};
        signal?.removeEventListener("abort", forward);
        if (!kept) endsWith?.removeEventListener("abort", ends);
      }
      // Its turn ended before the hand-back: stopped with it (`ends`), and kept by nobody, as nothing would stop or forget
      // it after. Its failure is the call's; what its run still says reaches nobody.
      if (endsWith?.aborted) {
        done.catch(() => {});
        throw endsWith.reason instanceof Error ? endsWith.reason : new Error("its turn ended");
      }
      handed = true;
      /** @type {Running} */
      const running = { id: randomBytes(4).toString("hex"), server, tool, args, own, started, ctl, done: done.then((answer) => ({ answer }), (error) => ({ error })), ended: null, waited: now(), handing: null, callId, asks: () => asking };
      r = running;
      const held = chats.get(chat) ?? new Map();
      chats.set(chat, held);
      held.set(running.id, running);
      if (endsWith) ties.set(running, () => endsWith.removeEventListener("abort", ends));
      // Past the most, the oldest goes: stopped where it still runs.
      for (const old of [...held.values()]) {
        if (held.size <= max) break;
        stopOne(chat, old, `the chat's agent was handed back more than ${max} calls it did not wait for`);
      }
      void running.done.then(() => {
        running.ended = now();
        onEnd?.();
      });
      return { running };
    },

    /**
     * A call its chat's agent was handed back, waited on for `ms` at most: its answer once it ends, or its failure
     * (`failed`), for one wait alone to hand over — `handedOver` then says whether it reached the agent —, or that it
     * still runs, how long so far. Where another wait is handing its answer over, this one waits for that to settle: null
     * where it reached the agent, the answer where it did not, `handing` where it has not settled within `ms`. Null where
     * the chat holds no such call. `signal`: the wait's, which ends the wait alone, never the call.
     * @param {string} chat @param {string} id  as its words name it, `c:` and eight hex digits
     * @param {number} ms @param {{ signal?: AbortSignal | null }} [o]
     * @returns {Promise<{ answer: any, call: Running } | { failed: any, call: Running } | { running: Running, ms: number } | { handing: Running } | null>}
     */
    async waitFor(chat, id, ms, { signal = null } = {}) {
      const r = find(chat, id);
      if (!r) return null;
      r.waited = now();
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      /** @type {(() => void) | undefined} */
      let stop;
      const late = new Promise((done) => {
        if (Number.isFinite(ms)) timer = setTimeout(() => done(LATE), Math.max(0, ms));
        stop = () => done(LATE);
        if (signal?.aborted) done(LATE);
        else signal?.addEventListener("abort", stop, { once: true });
      });
      try {
        for (;;) {
          // Another wait hands it over: this one takes it where that did not reach the agent.
          if (r.handing) {
            const reached = await Promise.race([r.handing.settled, late]);
            if (reached === LATE) return { handing: r };
            if (reached || !holds(chat, r)) return null;
            continue;
          }
          const got = await Promise.race([r.done, late]);
          r.waited = now();
          if (got === LATE) return { running: r, ms: now() - r.started };
          if (!holds(chat, r)) return null;
          // Two waits on one call: the first to come back hands it over.
          if (r.handing) continue;
          /** @type {(reached: boolean) => void} */
          let settle = () => {};
          const settled = /** @type {Promise<boolean>} */ (new Promise((s) => (settle = s)));
          r.handing = { settled, settle };
          return "error" in got ? { failed: got.error, call: r } : { answer: got.answer, call: r };
        }
      } finally {
        clearTimeout(timer);
        if (stop) signal?.removeEventListener("abort", stop);
      }
    },

    /**
     * A call's answer a wait handed over (`waitFor`): forgotten where it reached the agent, kept for its next wait where
     * the agent hung up first. @param {string} chat @param {string} id @param {boolean} reached
     */
    handedOver(chat, id, reached) {
      const r = find(chat, id);
      if (!r) return;
      const handing = r.handing;
      r.handing = null;
      if (reached) forget(chat, r);
      handing?.settle(reached);
    },

    stop,

    /**
     * The calls of a chat no wait asked for in `ms` (or `endedMs` once already answered), nor ended since: stopped
     * where they still run, and an answer nobody came for forgotten.
     * @param {string} chat @param {number} ms @param {string} why @param {{ endedMs?: number }} [o]
     */
    sweep(chat, ms, why, { endedMs = ms } = {}) {
      for (const r of [...(chats.get(chat)?.values() || [])]) {
        const limit = r.ended != null ? endedMs : ms;
        if (now() - Math.max(r.waited, r.ended ?? 0) > limit) stopOne(chat, r, why);
      }
    },

    /** Whether a chat holds one that still runs (an answered one waiting to be waited for is not work). @param {string} chat */
    atWork(chat) {
      return [...(chats.get(chat)?.values() || [])].some((r) => r.ended == null);
    },

    /** Every call stopped and forgotten. @param {string} why */
    close(why) {
      for (const chat of [...chats.keys()]) stop(chat, why);
    },
  };
}
