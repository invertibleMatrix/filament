// @ts-check
// What the provider's cache saved over a chat whose spend ledger was begun before the ledger counted it, and what the
// chat's list price bought (services/memory/index.js `spendAdd`'s `savedRequests`, `parts`): worked out once, as the
// chat's spend is first read, from what each of its turns kept — its tokens by the models that counted them — and
// written on the ledger, which goes on from there. A turn nothing priced, and a call no turn kept, are left out of the
// count, never counted as nothing saved.
import { cacheSaving, keptAnHour, partsOf } from "../core/call-price.js";
import { cacheSaid } from "../core/cache-facts.js";

const HOUR_MS = 3_600_000;

/**
 * A chain with its spend's saving known, as `usageOf` reads it: as it is where the ledger counts it already.
 * @param {import("../services/memory/archive.js").Archive} archive @param {any} cfg @param {any} chain
 */
export function withSavings(archive, cfg, chain) {
  const spend = chain?.meta?.spend;
  if (!(Number(spend?.requests) > 0) || spend.savedRequests != null) return chain;
  /** The connection a model's calls went over, as the ledger says it: what its price card is read of. @param {string} model */
  const upstreamOf = (model) => {
    const id = (spend.by || []).find((/** @type {any} */ r) => r.model === model)?.provider || "";
    return (cfg?.upstreams || []).find((/** @type {any} */ u) => u?.id === id) || null;
  };
  // A coding agent says how long its cache is kept on its newest call: a chat on one login keeps one lifetime.
  const hour = spend.last?.ttlMs === HOUR_MS;
  let usd = 0;
  let calls = 0;
  const parts = { input: 0, output: 0, read: 0, write: 0 };
  let splitCalls = 0;
  // A fork's first turns are copies: the chat they came from paid for them.
  for (const f of archive.turnFactsOf(chain.id, Number(chain.meta.fork?.atTurn) || 0)) {
    if (f.listUsd == null) continue;
    const main = String(f.agentModel || f.model || "");
    const up = upstreamOf(String(f.model || ""));
    const rows = f.models?.length ? f.models : [{ ...f.tokens, model: main }];
    const counted = hour && f.agentModel ? keptAnHour(rows, main) : rows;
    const n = Number(f.calls) || 1;
    const bought = partsOf(counted, f.listUsd, up?.pricing || null, { upstream: up || upstreamOf(String(rows[0].model)) });
    if (bought) {
      for (const k of /** @type {const} */ (["input", "output", "read", "write"])) parts[k] += bought[k];
      splitCalls += n;
    }
    if (!cacheSaid(f.tokens)) continue;
    const known = counted
      .map((/** @type {any} */ m) => cacheSaving(String(m.model), m, up?.pricing || null, { upstream: up || upstreamOf(String(m.model)) }))
      .filter((/** @type {number | null} */ v) => v != null);
    if (!known.length) continue;
    usd += known.reduce((/** @type {number} */ n, /** @type {number} */ v) => n + v, 0);
    calls += n;
  }
  const requests = Number(spend.requests);
  const saved = {
    savedUsd: Math.round(usd * 1e6) / 1e6,
    savedRequests: Math.min(calls, requests),
    // A ledger that kept each of its calls' own rates keeps them.
    ...(splitCalls && spend.splitCalls !== requests ? { parts, splitCalls: Math.min(splitCalls, requests) } : {}),
  };
  archive.updateMeta(chain.id, (/** @type {any} */ meta) => {
    // A call booked meanwhile has its saving in no count of this one: the next read works it out whole.
    if (meta.spend?.requests === spend.requests) meta.spend = { ...meta.spend, ...saved };
  }, ["spend"]);
  return { ...chain, meta: { ...chain.meta, spend: { ...spend, ...saved } } };
}
