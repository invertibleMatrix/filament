// @ts-check
// The short figures the widgets, the cards and the panes say: tokens, dollars, a share, a span of time, a clock's time
// left, how long ago. Plain words of plain numbers, for the page and for the phone's app.

/** Tokens, chip-sized: 830, 12.4K, 1.2M, 1.4B. @param {number} n */
export function tok(n) {
  const v = Math.max(0, Number(n) || 0);
  if (v >= 999_500_000) return `${(v / 1e9).toFixed(v >= 10e9 ? 0 : 1).replace(/\.0$/, "")}B`;
  if (v >= 999_500) return `${(v / 1e6).toFixed(v >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 100_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  return String(Math.round(v));
}

/** Dollars: cents from a dime up, its thousands apart, more places below it (a single request is often a fraction of a
 *  cent), a trailing zero past the cents dropped ($0.080 reads $0.08). @param {number} v */
export function usd(v) {
  const n = Number(v) || 0;
  if (n === 0) return "$0.00";
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  if (a >= 0.1) return `${sign}$${a.toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ",")}`;
  if (a < 0.0001) return `${sign}<$0.0001`;
  const s = a >= 0.01 ? a.toFixed(3) : a.toFixed(4);
  return `${sign}$${s.replace(/(\.\d\d\d*?)0+$/, "$1")}`;
}

/** A share as a whole percent, "<1%" for a sliver that is not nothing. @param {number} part @param {number} whole */
export function pct(part, whole) {
  if (!(whole > 0)) return "–";
  const p = (part / whole) * 100;
  return p > 0 && p < 1 ? "<1%" : `${Math.round(p)}%`;
}

/** A span of time in a few words: "40 s", "12 min", "2 h 10 min". @param {number} ms */
export function spanWords(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
}

/** Minutes and seconds left, "4:05"; an hour or more as "1h 02m". @param {number} ms */
export function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** How long ago, in the words a clock would use. @param {number} at @param {number} [now] */
export function ago(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - Number(at)) / 1000));
  if (s < 45) return "just now";
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(s / 3600);
  if (hr < 24) return `${hr} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
