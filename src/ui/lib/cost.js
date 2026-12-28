// @ts-check
// What a request, a turn or a period paid and what the same tokens cost at list price (Providers P4, D8), in words —
// DOM-free, for every surface that shows a cost. Spend is analytics: on a plan a request pays $0, and its list price
// is what it was worth. A figure nobody knows is "–", never $0. When the two agree (billed per token at the card) one
// figure is said.
import { cacheWriteCost } from "./cache-facts.js";
import { fmt } from "./format.js";

/**
 * Whether the list figure says anything the paid one does not.
 * @param {unknown} paid @param {unknown} list
 */
export const listDiffers = (paid, list) => typeof list === "number" && (typeof paid !== "number" || Math.abs(list - paid) > 1e-9);

/**
 * One cost as a chip or a cell says it: "$0.0123" when paid at list price, "paid $0.0000 · at list $0.2900" when the
 * two part (a plan; a provider's own charge), "at list $0.29" when what was paid is unknown (an agent's estimated
 * tokens), "–" when nothing is known.
 * @param {unknown} paid @param {unknown} list
 * @param {{ usd?: (n: number) => string }} [o]  the figure's own format (the footer's is shorter)
 * @returns {{ text: string, title: string, paid: number | null, list: number | null }}
 */
export function costWords(paid, list, { usd = fmt.usd } = {}) {
  const p = typeof paid === "number" ? paid : null;
  const l = typeof list === "number" ? list : null;
  if (p == null && l == null) return { text: "–", title: "no price known", paid: p, list: l };
  if (!listDiffers(p, l)) return { text: usd(/** @type {number} */ (p)), title: l == null ? "what it paid; no list price is known" : "paid at list price", paid: p, list: l };
  if (p == null) return { text: `at list ${usd(/** @type {number} */ (l))}`, title: `what it paid is unknown (an agent's tokens are estimates); ${usd(/** @type {number} */ (l))} at list price`, paid: p, list: l };
  return {
    text: `paid ${usd(p)} · at list ${usd(/** @type {number} */ (l))}`,
    title: p === 0 ? `on a plan: paid $0; the same tokens cost ${usd(/** @type {number} */ (l))} at list price` : `paid ${usd(p)}, what the provider charged; ${usd(/** @type {number} */ (l))} at list price`,
    paid: p,
    list: l,
  };
}

/**
 * The per-model figures of a session's spend ledger (`usage.byModel`, Providers P4), the biggest list figure first:
 * each with its tokens, and how many of its requests had no list price when they ran (`unlisted`), which its figures
 * leave out.
 * @param {any} usage  the session's usage ledger (`usageOf`)
 * @returns {{ rows: { model: string, usd: number, listUsd: number, requests: number, tokens: number, unlisted: number }[] }}
 */
export function byModelRows(usage) {
  const num = (/** @type {unknown} */ v) => Number(v) || 0;
  const rows = Object.entries(usage?.byModel || {})
    .map(([model, /** @type {any} */ m]) => ({ model, usd: num(m.usd), listUsd: num(m.listUsd), requests: num(m.requests), tokens: num(m.inputTokens) + num(m.outputTokens) + num(m.cacheReadTokens) + num(m.cacheWriteTokens), unlisted: num(m.listUnpricedRequests) }))
    .sort((a, b) => b.listUsd - a.listUsd || b.usd - a.usd || b.requests - a.requests);
  return { rows };
}

/**
 * The session's dollars split by what they bought: as each request's own rates split them, over the requests whose
 * were kept (`splitCalls`); where none were, from its token totals and the model's price card (USD per million tokens),
 * an estimate. With neither there is no split.
 * @param {any} u  the usage ledger @param {any} price  `{ input, output, cacheRead, cacheWrite }` or null
 * @returns {{ key: string, label: string, usd: number, color: string }[] | null}
 */
export function spendSplit(u, price) {
  if (!u || (!u.parts && !price)) return null;
  const at = (/** @type {number} */ tokens, /** @type {any} */ perM) => ((Number(tokens) || 0) * (Number(perM) || 0)) / 1e6;
  const parts = [
    { key: "output", label: "Output", usd: u.parts?.output ?? at(u.output, price.output), color: "var(--color-sys-orange)" },
    { key: "write", label: "Cache writes", usd: u.parts?.write ?? cacheWriteCost(u, price), color: "var(--color-sys-teal)" },
    { key: "read", label: "Cache reads", usd: u.parts?.read ?? at(u.cacheRead, price.cacheRead), color: "var(--color-sys-green)" },
    { key: "input", label: "New input", usd: u.parts?.input ?? at(u.input, price.input), color: "var(--color-sys-blue)" },
  ];
  return parts.some((p) => p.usd > 0) ? parts : null;
}
