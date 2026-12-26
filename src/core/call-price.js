// @ts-check
// What a closed call's tokens were worth at list price, by the models that counted them, and what the provider's cache
// saved on them. A model call has one model, its own. A coding agent's turn is asked for under a name no price card
// knows (`opus-xhigh`) and may run on several models: it is priced by the ones the agent says it ran on. What no card
// prices is null here, never $0.
import { cacheSaid, cacheWriteCost, promptOf } from "./cache-facts.js";
import { estimateCost, normalizeModelForPricing, priceCard, priceSourceOf, statedPricesOf } from "./pricing.js";

const HOUR_MS = 3_600_000;
const usd6 = (/** @type {number} */ v) => Math.round(v * 1e6) / 1e6;

/** @typedef {{ model: string, input: number, output: number, cacheRead: number, cacheWrite: number, cacheWrite1h?: number, cacheWrite12h?: number, cacheWrite30m?: number }} CountedRow */

/** A model's name without its date stamp and the window an agent writes after it (`claude-opus-5-6[1m]`). @param {string} model */
const plain = (model) => normalizeModelForPricing(model).replace(/\[[^\]]*\]$/, "");

/**
 * The counted rows with the cache writes of the model that answered told as an hour's: an agent says how long its cache
 * is kept on its newest call alone, which is that model's — the one named, else the one that read the longest prompt.
 * @param {CountedRow[]} rows @param {string} main
 * @returns {CountedRow[]}
 */
export function keptAnHour(rows, main) {
  const its = rows.find((r) => plain(r.model) === plain(main)) || rows.reduce((a, b) => (promptOf(b) > promptOf(a) ? b : a));
  return rows.map((r) => (r === its && r.cacheWrite1h == null ? { ...r, cacheWrite1h: r.cacheWrite } : r));
}

/**
 * A closed record's tokens by the model that counted them: the models a coding agent named, each once (its helpers'
 * too), else the one it said answered, else the model the call went to.
 * @param {any} rec
 * @returns {CountedRow[]}
 */
export function countedRows(rec) {
  const said = (rec.acp?.modelUsage || []).filter((/** @type {any} */ m) => m?.model);
  const asked = String(rec.upstreamModel || rec.model || "");
  const main = String(rec.acp?.agentModel || asked);
  const rows = (said.length ? said : [{ ...rec.tokens, model: main }]).map((/** @type {any} */ m) => ({
    ...m,
    model: String(m.model),
    ...Object.fromEntries(["input", "output", "cacheRead", "cacheWrite"].map((k) => [k, Number(m[k]) || 0])),
  }));
  return rec.acp && rec._lastModelCall?.ttlMs === HOUR_MS ? keptAnHour(rows, main) : rows;
}

/**
 * What a closed record's list price bought (`partsOf`), by the models that counted its tokens.
 * @param {any} rec @param {any} [table] @param {Parameters<typeof estimateCost>[3]} [opts]
 */
export const recordParts = (rec, table = null, opts = {}) => partsOf(pricedRows(rec, table), rec.listCost ?? null, table, opts);

/**
 * The names a record's tokens are priced under: the one it was asked for where the upstream's own card prices that name
 * (the operator's word), else the models that counted them (`countedRows`).
 * @param {any} rec @param {any} table
 * @returns {CountedRow[]}
 */
function pricedRows(rec, table) {
  const asked = String(rec.upstreamModel || rec.model || "");
  const rows = countedRows(rec);
  if (!rec.acp || priceSourceOf(asked, table) !== "upstream") return rows;
  const hour = rows.reduce((n, r) => n + (r.cacheWrite1h || 0), 0);
  return [{ ...rec.tokens, model: asked, input: Number(rec.tokens?.input) || 0, output: Number(rec.tokens?.output) || 0, cacheRead: Number(rec.tokens?.cacheRead) || 0, cacheWrite: Number(rec.tokens?.cacheWrite) || 0, ...(hour ? { cacheWrite1h: hour } : {}) }];
}

/**
 * What a record's tokens cost at list price, each model's at its own card; where one of several has none, all of them
 * at the card of the name asked for. Null where that has none either.
 * @param {any} rec @param {any} [table]  the upstream's own prices @param {Parameters<typeof estimateCost>[3]} [opts]
 * @returns {number | null}
 */
export function worthOf(rec, table = null, opts = {}) {
  let sum = 0;
  for (const row of pricedRows(rec, table)) {
    const usd = estimateCost(row.model, row, table, opts);
    if (usd == null) return rec.acp ? estimateCost(String(rec.upstreamModel || rec.model || ""), rec.tokens || {}, table, opts) : null;
    sum += usd;
  }
  return usd6(sum);
}

/**
 * What the cache saved on tokens at a model's card: its prompt billed whole as new input, less what it was billed —
 * reads at the read price, writes at theirs. Less than nothing where more was written than was ever read back. Null
 * where no card prices the model, or its card names no price for a cache read: those are billed as new input there.
 * @param {string} model @param {any} tokens @param {any} [table] @param {Parameters<typeof estimateCost>[3]} [opts]
 * @returns {number | null}
 */
export function cacheSaving(model, tokens, table = null, opts = {}) {
  const card = priceCard(model, table, { ...opts, prompt: opts.oneRequest ? promptOf(tokens) : 0 });
  if (!card || !statedPricesOf(model, table, opts.upstream).includes("cacheRead") || estimateCost(model, tokens, table, opts) == null) return null;
  const read = Number(tokens.cacheRead) || 0;
  const wrote = Number(tokens.cacheWrite) || 0;
  return usd6((read * (card.input - card.cacheRead) + wrote * card.input) / 1e6 - cacheWriteCost(tokens, card));
}

/**
 * What the cache saved on a closed record, at list price and whoever paid: the sum over the models that counted its
 * tokens and have a card. Null where none has, where its usage said no cache numbers, and where its tokens are an
 * estimate.
 * @param {any} rec @param {any} [table] @param {Parameters<typeof estimateCost>[3]} [opts]
 * @returns {number | null}
 */
export function savingOf(rec, table = null, opts = {}) {
  if (rec.estimatedTokens || !cacheSaid(rec.tokens)) return null;
  const known = pricedRows(rec, table).map((row) => cacheSaving(row.model, row, table, opts)).filter((v) => v != null);
  return known.length ? usd6(known.reduce((n, v) => n + Number(v), 0)) : null;
}

/**
 * A closed record's figures by the model that counted them, where a coding agent named more than the call's own: its
 * tokens as counted, and its paid and list figures shared out by what each model's tokens cost at its card — by their
 * number where a card is missing. Each figure's shares add up to it.
 * @param {any} rec @param {any} [table] @param {Parameters<typeof estimateCost>[3]} [opts]
 * @returns {(CountedRow & { usd: number | null, listUsd: number | null })[]}
 */
export function figuresByModel(rec, table = null, opts = {}) {
  const rows = countedRows(rec);
  const list = rec.listCost ?? null;
  const cost = rec.cost ?? null;
  if (rows.length === 1) return [{ ...rows[0], usd: cost, listUsd: list }];
  const worth = rows.map((r) => estimateCost(r.model, r, table, opts));
  const by = worth.every((w) => w != null) ? worth.map(Number) : rows.map((r) => promptOf(r) + r.output);
  const all = by.reduce((n, v) => n + v, 0);
  /** @param {number | null} figure */
  const shares = (figure) => {
    if (figure == null) return rows.map(() => null);
    const out = by.map((v) => usd6(all > 0 ? (figure * v) / all : 0));
    const most = by.indexOf(Math.max(...by));
    out[most] = usd6(figure - out.reduce((n, v, i) => (i === most ? n : n + v), 0));
    return out;
  };
  const [paid, listed] = [shares(cost), shares(list)];
  return rows.map((r, i) => ({ ...r, usd: paid[i], listUsd: listed[i] }));
}

/** @typedef {{ input: number, output: number, read: number, write: number }} PriceParts */

/**
 * What tokens' list price bought, model by model at each one's card: new input, output, cache reads and cache writes.
 * They add up to `list` where that is the agent's own figure for them. Null where a model has no card.
 * @param {CountedRow[]} rows @param {number | null} list @param {any} [table] @param {Parameters<typeof estimateCost>[3]} [opts]
 * @returns {PriceParts | null}
 */
export function partsOf(rows, list, table = null, opts = {}) {
  const sum = { input: 0, output: 0, read: 0, write: 0 };
  for (const r of rows) {
    const card = priceCard(r.model, table, { ...opts, prompt: opts.oneRequest ? promptOf(r) : 0 });
    if (!card || list == null) return null;
    sum.input += (r.input * card.input) / 1e6;
    sum.output += (r.output * card.output) / 1e6;
    sum.read += (r.cacheRead * card.cacheRead) / 1e6;
    sum.write += cacheWriteCost(r, card);
  }
  const all = sum.input + sum.output + sum.read + sum.write;
  const scale = opts.oneRequest || !(all > 0) ? 1 : Number(list) / all;
  return { input: sum.input * scale, output: sum.output * scale, read: sum.read * scale, write: sum.write * scale };
}
