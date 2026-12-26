// @ts-check
// The usage of a span that begins or ends at any minute, or of one account or model: the daily store's own sums for
// the days that lie in it whole, and the days it cuts counted anew from their calls' lines (services/usage-calls.js),
// into a store like the kept one — so every reader of days (`list`, `aggregate`, `who`, `csv`) reads a span the same
// way. A day whose lines are fewer than its calls in the hours asked for is never guessed at: it counts whole, and the
// answer names it (`whole`).
import { DailyUsage, daySplit, localDay } from "./daily-usage.js";
import { recordOf } from "./usage-calls.js";

const MINUTE = 60_000;
/** The longest span drawn by the hour or finer; a longer one is drawn by the day. */
const FINE_MS = 49 * 60 * MINUTE;
/** The most days whose calls a filter reads, the newest: the days before them are told apart by their sums alone. */
const FILTER_DAYS = 62;
/** How many days' lines are read before other work gets a turn. */
const DAYS_A_TURN = 4;
/** `2026-12-26`: a longer word names a minute of its day. */
const DAY_LENGTH = 10;

/** What `from` and `to` may be: a day, or a minute of one, by this computer's clock. */
export const SPAN_WORDS = "from/to must look like 2026-12-26 or 2026-12-26T14:30";
/** When a moment is, in epoch ms, or null where it is none. @param {string} v */
export function momentAt(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(v);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map((n) => Number(n || 0));
  const at = new Date(y, mo - 1, d, h, mi);
  return at.getFullYear() === y && at.getMonth() === mo - 1 && at.getDate() === d && h < 24 && mi < 60 ? at.getTime() : null;
}
/** Whether both ends of a span are moments, where it names them. @param {{ from?: string | null, to?: string | null }} span */
export const readsSpan = (span) => [span.from, span.to].every((v) => !v || momentAt(v) != null);

/** A moment as `from` and `to` say one. @param {number} ms */
export const momentOf = (ms) => {
  const d = new Date(ms);
  return `${localDay(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
/** @param {string} day @param {number} [n] */
const midnight = (day, n = 0) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d + n).getTime();
};

/** A span's ends in epoch ms, the second the first moment past it; without an end, none. @param {{ from?: string | null, to?: string | null }} span */
export const endsOf = ({ from, to }) => ({
  start: from ? /** @type {number} */ (momentAt(from)) : -Infinity,
  end: !to ? Infinity : to.length > DAY_LENGTH ? /** @type {number} */ (momentAt(to)) : midnight(to, 1),
});

/**
 * @typedef {{ from?: string | null, to?: string | null, account?: string[], model?: string[] }} SpanQuery  `from` and
 *   `to`: a day, counted whole, or a minute — `to`'s own is the first left out; `account`, `model`: these alone
 * @typedef {{ at: string, requests: number, cost: number, listCost: number, planListCost: number, totalTokens: number }} Slot
 */

/** How many minutes a bar of a short span stands for. @param {number} mins  the span's length */
const stepOf = (mins) => (mins <= 120 ? 5 : mins <= 360 ? 15 : mins <= 720 ? 30 : 60);
/** @param {Slot} s @param {import("./usage-calls.js").CallRow} row */
function intoSlot(s, row) {
  s.requests++;
  s.cost += row.c || 0;
  s.listCost += row.l || 0;
  if (row.p) s.planListCost += row.l || 0;
  s.totalTokens += (row.k || []).slice(0, 4).reduce((sum, k) => sum + k, 0);
}

/**
 * @param {{ store: DailyUsage, calls: import("./usage-calls.js").UsageCalls | null, memory?: boolean }} kept  `memory`: the
 *   store is that of memory's own calls
 * @param {SpanQuery} query @param {{ slots?: boolean, now?: number }} [o]  `slots`: a short span's figures by the hour too
 * @returns {Promise<{ store: DailyUsage, span: { from: string | null, to: string | null }, whole: string[],
 *   unsplit: { days: number, requests: number, last: string } | null, time: { step: number, slots: Slot[] } | null, filling: boolean }>}
 *   `span`: what to ask `store` for; `whole`: the days cut that had to count whole; `unsplit`: where a filter is set,
 *   the days told apart by their sums alone, whose hours and askers are not known by account; `time`: a short span's
 *   figures by slots of `step` minutes; `filling`: earlier calls' times are being read from the request log
 */
export async function usageOver({ store, calls, memory = false }, { from = null, to = null, account = [], model = [] } = {}, { slots = false, now = Date.now() } = {}) {
  const timed = (/** @type {string | null} */ v) => !!v && v.length > DAY_LENGTH;
  const filtered = !!(account.length || model.length);
  const { start, end } = endsOf({ from, to });
  const fine = slots && Math.min(end, now) - start <= FINE_MS && Math.min(end, now) > start;
  if (!timed(from) && !timed(to) && !filtered && !fine) return { store, span: { from, to }, whole: [], unsplit: null, time: null, filling: false };

  /** @param {{ upstream?: string, model?: string }} r */
  const asked = (r) => (!account.length || account.includes(String(r.upstream))) && (!model.length || model.includes(String(r.model)));
  /** A day's lines: those of its calls alone, on this clock — a zone changed since has put some under another day. @param {string} day */
  const rowsOf = (day) => {
    const [first, past] = [midnight(day), midnight(day, 1)];
    return (calls?.rowsOf(day) || []).filter((r) => (r.r != null) === memory && r.t >= first && r.t < past);
  };
  /** Whether a day's lines hold every call it counted in the hours the span touches. @param {string} day @param {import("./usage-calls.js").CallRow[]} rows */
  const complete = (day, rows) => {
    const hours = store.days[day]?.hours || [];
    const have = new Array(24).fill(0);
    for (const r of rows) have[new Date(r.t).getHours()]++;
    const first = start > midnight(day) ? new Date(start).getHours() : 0;
    const last = end < midnight(day, 1) ? new Date(end - 1).getHours() : 23;
    return hours.every((/** @type {number} */ n, /** @type {number} */ h) => h < first || h > last || have[h] >= n);
  };

  const days = Object.keys(store.days).filter((d) => midnight(d, 1) > start && midnight(d) < end).sort();
  const isCut = (/** @type {string} */ d) => midnight(d) < start || midnight(d, 1) > end;
  const newest = new Set(filtered ? days.slice(-FILTER_DAYS) : []);

  const until = Math.min(end, now);
  const step = stepOf((until - start) / MINUTE);
  const first = fine ? new Date(start) : new Date(0);
  if (fine) first.setMinutes(Math.floor(first.getMinutes() / step) * step, 0, 0);

  // One day's lines at a time, let go once they are counted: a filter reads two months of them.
  const count = async () => {
    const out = new DailyUsage({
      persist: false,
      who: store.whoOf ? (r) => r.who : null,
      rowExtra: store.rowExtra,
    });
    /** @type {Slot[]} */
    const slotsOf = !fine ? [] : Array.from({ length: Math.ceil((until - first.getTime()) / (step * MINUTE)) }, (_, i) => ({ at: momentOf(first.getTime() + i * step * MINUTE), requests: 0, cost: 0, listCost: 0, planListCost: 0, totalTokens: 0 }));
    /** @type {string[]} */
    const whole = [];
    /** The days whose lines are fewer than their calls. @type {string[]} */
    const short = [];
    const unsplit = { days: 0, requests: 0, last: "" };
    let n = 0;
    for (const day of days) {
      if (fine || isCut(day) || newest.has(day)) {
        if (++n % DAYS_A_TURN === 0) await new Promise((r) => setImmediate(r));
        const rows = rowsOf(day);
        if (complete(day, rows)) {
          const mine = rows.filter((r) => r.t >= start && r.t < end && asked({ upstream: r.u || "?", model: r.m || "?" }));
          for (const r of mine) {
            const s = fine ? slotsOf[Math.floor((r.t - first.getTime()) / (step * MINUTE))] : null;
            if (s) intoSlot(s, r);
          }
          if (filtered || isCut(day)) {
            for (const r of mine) out.add(recordOf(r));
            continue;
          }
        } else short.push(day);
      }
      if (isCut(day)) whole.push(day);
      if (!filtered) {
        out.days[day] = store.days[day];
        continue;
      }
      const split = daySplit(store.days[day], asked);
      if (!split) continue;
      out.days[day] = split;
      unsplit.days++;
      unsplit.requests += split.requests;
      unsplit.last = day;
    }
    return { short, store: out, span: { from: null, to: null }, whole, unsplit: unsplit.days ? unsplit : null, time: fine && !short.length ? { step, slots: slotsOf } : null };
  };

  let { short, ...counted } = await count();
  let filling = false;
  if (calls && short.some((d) => calls.mayFill(midnight(d, 1)))) {
    const filled = calls.fill();
    // A span cut at a minute waits for its calls' times; one of whole days is right without them.
    if (short.some(isCut)) {
      await filled;
      ({ short, ...counted } = await count());
    } else filling = true;
  }
  return { ...counted, filling };
}
