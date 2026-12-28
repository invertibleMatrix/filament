// @ts-check
// How warm a chat's cache is and what its next turn reads of it, in figures and words, for the Cache instrument
// (widgets/cache.js) and for the phone's app.
import { promptOf } from "../../lib/cache-facts.js";
import { clock } from "../../lib/figures.js";

export const FIVE_MIN_MS = 300_000;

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
