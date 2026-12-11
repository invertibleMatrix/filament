// @ts-check
// What the server has under way, by name: each piece of work named as it starts and let go as it ends — a request by
// its route, a tool's call —, so a stall of the event loop (services/loop-stall.js) can say what was
// under way while it lasted: the owner's log of 12-11 held eight stalls of 2.5 to 9.7 s and none said what held the
// server. Names alone: a route's words, never what it carries; a tool's name, never its input.

/** The work under way, oldest first, by its number. @type {Map<number, { what: string, at: number }>} */
const open = new Map();
/** The work that ended last, oldest first: a stall is seen at the loop's next tick, after the work that held it ended
 *  (its promise settled in the same task), so what ended within the stall is named with what runs on. @type {{ what: string, at: number, end: number }[]} */
const ended = [];
let next = 0;
/** At most this many named at once: one never let go (a request whose connection the system never closed) is not kept
 *  for the server's life. */
const KEPT = 500;
/** At most this many ended kept. */
const ENDED_KEPT = 64;

/**
 * `what` under way from now: → its end, called once it is over (a second call does nothing).
 * @param {string} what @returns {() => void}
 */
export function doing(what) {
  const id = ++next;
  open.set(id, { what, at: performance.now() });
  if (open.size > KEPT) open.delete(/** @type {number} */ (open.keys().next().value));
  return () => {
    const w = open.get(id);
    if (!w) return;
    open.delete(id);
    ended.push({ ...w, end: performance.now() });
    if (ended.length > ENDED_KEPT) ended.shift();
  };
}

/**
 * `what` under way while `fn` runs, to its promise's settling where it gives one.
 * @template T @param {string} what @param {() => T} fn @returns {T}
 */
export function whileDoing(what, fn) {
  const end = doing(what);
  try {
    const r = fn();
    if (r && typeof (/** @type {any} */ (r).then) === "function") /** @type {any} */ (r).then(end, end);
    else end();
    return r;
  } catch (e) {
    end();
    throw e;
  }
}

/**
 * The work under way, and that which ended since `since` (`performance.now()`'s), the newest begun first, at most `n`,
 * each with how long it ran in ms: what began last is what a held loop most likely ran.
 * @param {number} [n] @param {number} [since] @returns {{ what: string, ms: number }[]}
 */
export function underWay(n = 5, since = Infinity) {
  const now = performance.now();
  return [...open.values(), ...ended.filter((w) => w.end >= since)]
    .sort((a, b) => b.at - a.at)
    .slice(0, n)
    .map((w) => ({ what: w.what, ms: Math.round(("end" in w ? Number(w.end) : now) - w.at) }));
}

/**
 * A request's route in words alone: its method and the words of its path, every other part (an id, a name, a
 * number) said as `:`, no query. `GET /api/memory/sessions/c-41f/grep?x=1` → `GET /api/memory/sessions/:/grep`.
 * @param {string | undefined} method @param {string | undefined} url
 */
export function routeOf(method, url) {
  const path = String(url || "").split("?")[0];
  const words = path.split("/").map((s) => (/^[a-z][a-z-]{0,39}$/.test(s) || s === "" ? s : ":"));
  return `${String(method || "GET").toUpperCase()} ${words.join("/") || "/"}`;
}
