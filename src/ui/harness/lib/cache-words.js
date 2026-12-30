// @ts-check
// How warm a chat's cache is and what its next turn reads of it, in figures and words, for the Cache instrument
// (widgets/cache.js) and for the phone's app.
import { cacheSaid, cacheTouched, hitOf, promptOf, reportedCacheTtlMs, seenPrompt } from "../../lib/cache-facts.js";
import { clock, spanWords, usd } from "../../lib/figures.js";
import { ranTurns } from "./overview.js";

export const FIVE_MIN_MS = 300_000;
export const HOUR_MS = 3_600_000;
/** A share of the session's prompt, to a tenth: 99.3% and 99.9% are not one thing. */
export const sessionPercent = new Intl.NumberFormat("en-US", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * A model call's prompt as its run said it (`round-cache`), and when — the log's time, else the page's now: the Cache
 * instrument's last request while it is the newest the page knows. Null for one that counted no prompt.
 * `ttlMs`: the lifetime its cache writes asked for, where its run said (a coding agent's own markers).
 * @param {any} e  the run event @param {number} [now]
 * @returns {{ input: number, cacheRead: number, cacheWrite: number, at: number, ttlMs?: number } | null}
 */
export function callOf(e, now = Date.now()) {
  const t = { input: Number(e?.input) || 0, cacheRead: Number(e?.cacheRead) || 0, cacheWrite: Number(e?.cacheWrite) || 0 };
  return promptOf(t) > 0 ? { ...t, at: Number(e?.ts) || now, ...(Number(e?.ttlMs) > 0 ? { ttlMs: Number(e.ttlMs) } : {}) } : null;
}

/**
 * The next turn's first request, predicted: the share of its prompt the cache should serve, and the words for why.
 * `carried` is the share of the last request's prompt the cache holds now (`carriedOf`). Filament never re-shapes a
 * past turn between compactions, so all of that carries over; a turn past the compaction line restarts from a summary
 * and starts cold. A cache that has expired (or a model that is not cached) serves nothing: the next turn writes its
 * whole prompt again. A coding agent keeps its conversation whole between turns (HarnessV3-ACP AC3-5): what the cache
 * holds carries over while it is warm — unless it is past its line (AC5-3: `wouldCompact`), or the agent compacts on
 * its own first, which Filament can't see coming. What the chat sends ahead of its history changed since it last sent
 * it (`changed`, the preview's `printChanged`; the owner's of 11-06): the loop's next request writes it all again, and
 * while the cache is warm the next message asks first; an agent's session goes on, what it already loaded keeping its
 * old form, or starts fresh, as the person answers.
 * @param {{ carried: number | null, wouldCompact?: boolean, cold?: boolean, uncached?: boolean, ttlMin?: number, agent?: boolean, changed?: string[] }} o
 * @returns {{ share: number | null, words: string }}
 */
export function predictNextRead(o) {
  if (o.wouldCompact) return { share: 0.03, words: "The next turn crosses the compaction line and restarts from a summary, so it starts cold." };
  if (o.uncached) return { share: 0, words: "This model's requests aren't cached, so every turn sends its whole prompt as new input." };
  if (o.carried == null) return { share: null, words: "The first request writes the cache; reads start with the next one." };
  const changed = o.changed?.length ? o.changed.join("; ") : "";
  if (changed && !o.agent && !o.cold) return { share: 0, words: `What this chat sends ahead of its history changed (${changed}), so the next turn writes the whole prompt again, warm as the cache is. Your next message asks first: compacting before it leaves less to write.` };
  if (changed && !o.cold) return { share: o.carried, words: `What the agent is given changed (${changed}). Your next message asks first: going on keeps its session and cache, though what it already loaded can keep its old form; compacting starts a fresh session, cold.` };
  if (o.cold) return { share: 0, words: `The cache has expired, so the next turn writes the whole prompt again. Sending within ${o.ttlMin || 5} minutes of a request keeps it warm.` };
  if (o.agent) return { share: o.carried, words: "The agent keeps its conversation whole between turns, so what the cache holds now carries over — unless the agent compacts first." };
  return { share: o.carried, words: "Filament never rewrites a past turn between compactions, so the whole history carries over from the cache." };
}

/**
 * How warm the provider's cache is now: the main agent's cache state when the page has it (the sub-agent registry
 * counts it), else counted from the newest request's time and the cache's lifetime (the state's, else `o.ttlMs` — what
 * the chat's calls or its setting say — else five minutes) — a read refreshes the lifetime, so the newest request is
 * where it runs from. A turn in flight uses the cache as it starts, at each model call and while its model writes —
 * `lastAt` is the newest of those — and between them, through a long tool, a wait on a sub-agent, its life runs down as
 * any other time's; a state the registry took before that use is older than the clock. With no use counted yet, the
 * turn's first request is reading it now.
 * @param {{ state: string, leftMs: number, ttlMs: number }} s @param {number | null} lastAt @param {number} now
 * @param {{ inFlight?: boolean, ttlMs?: number }} [o]
 * @returns {{ warm: boolean, leftMs: number, ttlMs: number, words: string }}
 */
export function warmthOf(s, lastAt, now, o = {}) {
  const ttlMs = Number(s?.ttlMs) > 0 ? Number(s.ttlMs) : Number(o.ttlMs) > 0 ? Number(o.ttlMs) : FIVE_MIN_MS;
  const warm = (/** @type {number} */ left) => ({ warm: true, leftMs: left, ttlMs, words: `Warm · ${clock(left)} left` });
  const cold = () => {
    const gone = Math.max(1, Math.round((now - Number(lastAt) - ttlMs) / 60000));
    return { warm: false, leftMs: 0, ttlMs, words: gone >= 90 ? "Cold — expired a while ago" : `Cold — expired ${gone} min ago` };
  };
  if (s?.state === "uncached") return { warm: false, leftMs: 0, ttlMs, words: "Not cached" };
  if (o.inFlight) {
    if (!(Number(lastAt) > 0)) return { warm: true, leftMs: ttlMs, ttlMs, words: "In use by this turn" };
    const left = Math.max(Number(lastAt) + ttlMs - now, s?.state === "warm" ? Number(s.leftMs) || 0 : 0);
    return left > 0 ? warm(left) : cold();
  }
  if (s?.state === "warm" && s.leftMs > 0) return warm(s.leftMs);
  if (!(Number(lastAt) > 0)) return { warm: false, leftMs: 0, ttlMs, words: "Waiting for a reply" };
  const left = Number(lastAt) + ttlMs - now;
  if (left > 0 && s?.state !== "cold") return warm(left);
  return cold();
}

/**
 * What the page knows of a chat's cache, read each time it is asked: `usage` its ledger and `setting` its lifetime, as
 * its settings say them (`settings.usage`, `settings.cache`); `live` the composer's live figures; `turns` its turns;
 * `state` the main agent's cache state.
 * @param {{ usage: () => any, setting: () => any, live: () => any, turns: () => readonly any[], state: () => any }} o
 */
export function cacheOf({ usage, setting, live, turns, state }) {
  /**
   * Whether the chat's next request goes elsewhere than its ledger's last one went — another model, another agent —,
   * as its settings say of that very request (`cache.same`, its `at` the request's): what that request left in a cache
   * is not the next one's to read. Not known of a request newer than the settings' answer.
   */
  const moved = () => {
    const s = setting()?.same;
    const booked = usage()?.last;
    return !!s && s.is === false && !!booked && Number(s.at) === Number(booked.at);
  };
  /**
   * The last request's tokens: the newest model call the page knows — the running turn's, as its run says each one
   * (`round-cache`, kept on the chat after the turn; a run says the calls whose usage carried their cache numbers), or
   * the session ledger's newest, whichever came later — else, with neither, the reply's own record (a turn's record
   * sums its calls, so it stands in only where nothing else counted). Null while a turn runs where the chat moved to
   * and no call of its own has been said: its requests are the newest, and nothing has said their numbers.
   */
  const last = () => {
    const now = live();
    const call = now?.call || null;
    const booked = usage()?.last || null;
    const ledger = booked && promptOf(booked) > 0 ? booked : null;
    if (call && !(Number(ledger?.at) > Number(call.at))) return { ...call, cacheSeen: true };
    if (ledger && now?.streaming && moved()) return null;
    if (ledger) return ledger;
    const rec = now?.rec;
    return rec?.tokens && promptOf(rec.tokens) > 0 ? rec.tokens : booked;
  };
  /**
   * When the newest request the page knows of ran — and, while a turn runs, its newest use of the cache: its start and
   * each moment its model wrote (`usedAt`). A read refreshes the cache's lifetime, so its warmth runs from it.
   */
  const lastAt = () => {
    const now = live();
    return Math.max(Number(now?.call?.at) || 0, Number(usage()?.last?.at) || 0, now?.streaming ? Number(now.usedAt) || 0 : 0) || null;
  };
  /** The newest request said its cache numbers, so the card has a ring to draw. */
  const said = () => cacheSaid(last());
  /** The turns the charts draw whose usage said cache numbers. */
  const saidTurns = () => ranTurns(turns()).filter((x) => cacheSaid(x.facts?.tokens));
  /** Some request of the chat said its cache numbers: Overview keeps the tile, and the card has a record to show. */
  const ever = () => said() || cacheSaid(usage()) || saidTurns().length > 0;
  const lastHit = () => hitOf(last());
  /** The share read from the cache over the session, of the requests that said theirs. */
  const sessionHit = () => hitOf(usage());
  /** Whether every prompt token of the session came with cache numbers: the average is the session's, else of those that did. */
  const whole = () => {
    const u = usage();
    return !!u && seenPrompt(u) >= promptOf(u);
  };
  /** What the cache saved, where the ledger can say: the calls whose saving is known (one begun before that count says a figure alone). */
  const saved = () => {
    const u = usage();
    return u && (u.savedRequests ?? Number(u.savedUsd)) ? usd(u.savedUsd) : null;
  };
  /** The session's model is a coding agent's: it keeps its own conversation, and Filament never shapes it. */
  const agent = () => !!live()?.agent;
  /**
   * No request has gone where the chat's next one goes — none yet, or the chat has moved since a newest one that gave
   * no numbers — and that request is one Filament's own agent marks for its provider's cache (the chat's setting can
   * choose its lifetime). The card can set the lifetime before the first request.
   */
  const ahead = () => !said() && !agent() && !!setting()?.settable && (!(Number(usage()?.requests) > 0) || moved());
  /** The lifetime the newest request's writes asked for, where its run or the ledger said (a coding agent's own markers). */
  const callTtl = () => Number(last()?.ttlMs) || 0;
  /**
   * The life of the cache the newest turn that wrote one left, as its provider split its writes (`cacheWrite1h`), of
   * the turns the newest one's model and upstream answered; 0 where none says, and where the chat has moved since: a
   * turn of another model says nothing of this one's cache. A lifetime chosen since moves only the next turn's.
   */
  const writtenTtl = () => {
    if (moved()) return 0;
    const ran = ranTurns(turns()).reverse();
    const on = ran[0]?.facts;
    for (const x of ran) {
      if (x.facts?.model !== on?.model || x.facts?.upstream !== on?.upstream) break;
      const t = x.facts?.tokens;
      const ms = reportedCacheTtlMs(t);
      if (ms) return ms;
    }
    return 0;
  };
  /**
   * How long the provider keeps the cache the newest request touched, where something says: the request's own calls,
   * else what the last writes had, else the markers Filament's own agent adds (the chat's setting, where it can
   * choose). 0 where nothing does — a coding agent that says none, a provider that caches by itself.
   */
  const life = () => callTtl() || writtenTtl() || (!agent() && setting()?.settable ? (setting().ttl === "1h" ? HOUR_MS : FIVE_MIN_MS) : 0);
  /** The newest request is the ledger's, and the chat has moved since: its figures are another model's cache. */
  const stale = () => moved() && !!usage()?.last && last() === usage().last;
  /**
   * Whether the newest request's cache has a clock and a prediction: it said its numbers, it read or wrote the cache,
   * the chat's next request goes where it went, and something says how long that cache is kept.
   */
  const timed = () => {
    const t = last();
    return cacheSaid(t) && cacheTouched(t) && !stale() && life() > 0;
  };
  /**
   * The longest the cache the newest request touched can be kept, where nothing says its lifetime: a coding agent's,
   * as the chat's settings say it (`cache.atMost`: the longest any provider keeps one, the clock the question before a
   * message into an idle session asks by). 0 where its lifetime is said, and where nothing bounds it.
   */
  const atMost = () => (life() > 0 ? 0 : Number(setting()?.atMost) || 0);
  /** How long ago the newest request ran. */
  const idle = () => Math.max(0, Date.now() - Number(lastAt()));
  /**
   * The newest request's cache is gone whichever lifetime it had: it said its numbers and touched the cache, the
   * chat's next request goes where it went, nothing says how long that cache is kept — and it ran longer ago than any
   * is. Not while a turn runs: its requests read the cache as they go, and say what they found.
   */
  const lapsed = () => {
    const t = last();
    return atMost() > 0 && lastAt() != null && !live()?.streaming && cacheSaid(t) && cacheTouched(t) && !stale() && idle() >= atMost();
  };
  /** Why the newest request's cache has no clock, in the card's words and the tile's; none where it has one. */
  const untimed = () => {
    const t = last();
    if (!cacheSaid(t) || timed()) return null;
    if (stale()) return { words: "The chat has moved to another model since this request, so its next turn reads none of this cache.", short: "the chat moved to another model" };
    if (!cacheTouched(t)) return { words: "This request read nothing from the cache and wrote nothing to it.", short: "nothing was cached" };
    if (lapsed()) return { words: `This request ran ${spanWords(idle())} ago, and no provider keeps a prompt cache longer than ${spanWords(atMost())}: it has gone cold, so the next turn writes the whole prompt again.`, short: `idle ${spanWords(idle())}` };
    return { words: "Nothing says how long this cache is kept, so there is no countdown and no forecast.", short: "its lifetime is not known" };
  };
  const warmth = () => {
    const snapshot = state();
    const inFlight = !!live()?.streaming;
    const newer = inFlight && live()?.call && callTtl() && callTtl() !== Number(snapshot.ttlMs);
    return warmthOf(newer ? { state: "none", ttlMs: 0, leftMs: 0 } : snapshot, lastAt(), Date.now(), { inFlight, ttlMs: life() });
  };
  /** The cache has expired since the last request: the pill's rate is history, not what the next turn will get. */
  const coldNow = () => (timed() && !warmth().warm) || lapsed();
  /** That it is cold, in the words its clock gives — or, with no clock, how long it has been idle. */
  const coldWords = () => (lapsed() ? `Cold — idle ${spanWords(idle())}` : warmth().words);
  /** The first request writes the cache, so a low rate only warns after it. @param {number | null} hit */
  const poor = (hit) => hit != null && hit < 0.5 && (Number(usage()?.requests) || 0) > 1;

  /** The session's hit rate in words; "—" where none of its requests said theirs. */
  const average = () => {
    const x = sessionHit();
    return x == null ? "—" : sessionPercent.format(x);
  };
  /** How long it stays warm, in the pill's words, in minutes: the strip is drawn again every five seconds, and a clock there would jump. */
  const kept = () => {
    if (lapsed()) return "gone cold";
    if (!timed()) return "";
    const w = warmth();
    return w.warm ? `warm ${Math.max(1, Math.ceil(w.leftMs / 60_000))} min` : "gone cold";
  };

  return { moved, average, kept, last, lastAt, said, ever, lastHit, sessionHit, whole, saved, agent, ahead, callTtl, writtenTtl, stale, timed, lapsed, untimed, warmth, coldNow, coldWords, poor };
}
