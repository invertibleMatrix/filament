// @ts-check
// A prompt's cache numbers, and whether it has any: one rule for every reader. A model call's usage either carried
// what it read from its provider's cache and wrote to it, or it did not — a provider or a coding agent that counts
// none, or an estimate of Filament's standing in for a count. Where a usage is read, one that carried them is marked
// (`cacheSeen: true`); a sum of calls keeps the prompt tokens of those that were (`cacheSeen`, a count). A share is
// taken of those tokens alone, and a usage with none has no share: what is not known is never 0%.

/** A usage's prompt: everything its provider counted going in. @param {any} t */
export const promptOf = (t) => (Number(t?.input) || 0) + (Number(t?.cacheRead) || 0) + (Number(t?.cacheWrite) || 0);

/**
 * Whether a usage's reader was given any of its cache fields: one left out says nothing, one that says 0 says the
 * cache was counted and held none of the prompt.
 * @param {...unknown} fields
 */
export const saysCache = (...fields) => fields.some((v) => v != null);

/**
 * The prompt tokens of a usage whose cache numbers were said: all of one call's where its usage carried them
 * (`cacheSeen: true`); a sum's count of them, never more than its prompt; and of a usage kept before either was
 * written, all of it where it read or wrote any — its figures are the only word on it.
 * @param {any} t  `{ input, cacheRead, cacheWrite, cacheSeen? }`
 */
export function seenPrompt(t) {
  const all = promptOf(t);
  if (t?.cacheSeen === true) return all;
  if (typeof t?.cacheSeen === "number") return Math.max(0, Math.min(all, t.cacheSeen));
  return Number(t?.cacheRead) > 0 || Number(t?.cacheWrite) > 0 ? all : 0;
}

/** Whether a usage said its cache numbers, for any of its prompt. @param {any} t */
export const cacheSaid = (t) => seenPrompt(t) > 0;

/** Whether a request read from its provider's cache or wrote to it: the cache's life runs from one that did. @param {any} t */
export const cacheTouched = (t) => Number(t?.cacheRead) > 0 || Number(t?.cacheWrite) > 0;

/**
 * The share of a prompt read from the cache, 0..1, of the tokens whose cache numbers were said; null where none were.
 * @param {any} t
 */
export function hitOf(t) {
  const seen = seenPrompt(t);
  return seen > 0 ? Math.min(1, (Number(t.cacheRead) || 0) / seen) : null;
}

/**
 * The share of a request's prompt the cache holds once it has run: what it read plus what it wrote — a cold start
 * reads nothing and writes the prefix, and the next request reads what it wrote. Null where no cache numbers were said.
 * @param {any} t
 */
export function carriedOf(t) {
  const seen = seenPrompt(t);
  return seen > 0 ? Math.min(1, ((Number(t.cacheRead) || 0) + (Number(t.cacheWrite) || 0)) / seen) : null;
}

/**
 * A sum's count of the prompt tokens whose cache numbers were said (`cacheSeen`), with one more usage added: what the
 * sum held before any count was kept is counted by its figures, once.
 * @param {any} sum  the sum so far, `{ input, cacheRead, cacheWrite, cacheSeen? }` @param {any} t  the usage added
 */
export const seenWith = (sum, t) => seenPrompt(sum) + seenPrompt(t);

/** Cost in USD. Lifetime buckets are parts of the write total, never additional input.
 * @param {any} tokens @param {any} price  USD per million tokens
 */
export function cacheWriteCost(tokens, price) {
  const total = Math.max(0, Number(tokens?.cacheWrite) || 0);
  const hour = Math.min(total, Math.max(0, Number(tokens?.cacheWrite1h) || 0));
  const twelve = Math.min(total - hour, Math.max(0, Number(tokens?.cacheWrite12h) || 0));
  const base = Number(price?.cacheWrite ?? price?.input) || 0;
  const extended = Number(price?.cacheWrite12h ?? base) || 0;
  return ((total - hour - twelve) * base + hour * 2 * (Number(price?.input) || 0) + twelve * extended) / 1e6;
}

/** Longest lifetime reported for an actual write. An absent split gives no evidence of a lifetime.
 * @param {any} tokens
 */
export function reportedCacheTtlMs(tokens) {
  if (!(Number(tokens?.cacheWrite) > 0)) return 0;
  if (Number(tokens.cacheWrite12h) > 0) return 43_200_000;
  if (Number(tokens.cacheWrite1h) > 0) return 3_600_000;
  if (Number(tokens.cacheWrite30m) > 0) return 1_800_000;
  return tokens.cacheWrite1h != null ? 300_000 : 0;
}
