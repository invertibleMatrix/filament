// @ts-check
// `filament usage`: what model calls came to over a range of time, down to the minute — "since tuesday 14:30", "last 5
// hours" —, of every account and model or of one: Settings › Usage stats' figures (GET /usage/breakdown), by account and
// by model, and the same range as a spreadsheet.
import { CliError, EXIT } from "./client.js";

export const USAGE_USAGE = "usage [<range in words>] [--account <account>] [--model <model>] [--csv | --json]";

const count = (/** @type {any} */ n) => Math.round(Number(n) || 0).toLocaleString("en-US");
const money = (/** @type {any} */ v, /** @type {any} */ n) => (n ? `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "-");
const tokensOf = (/** @type {any} */ r) => r.input + r.cacheRead + r.cacheWrite + r.output;
const SUMS = ["requests", "input", "output", "cacheRead", "cacheWrite", "cost", "costN", "listCost", "listCostN", "planListCost"];

/** Rows added up by a name of theirs, the most tokens first. @param {any[]} rows @param {(r: any) => string} nameOf */
function by(rows, nameOf) {
  /** @type {Map<string, any>} */
  const out = new Map();
  for (const r of rows) {
    const name = nameOf(r);
    const sum = out.get(name) || Object.fromEntries(SUMS.map((k) => [k, 0]));
    for (const k of SUMS) sum[k] += Number(r[k]) || 0;
    out.set(name, sum);
  }
  return [...out].map(([name, sum]) => ({ name, ...sum })).sort((a, b) => tokensOf(b) - tokensOf(a));
}

/**
 * @param {any} client @param {string[]} words @param {Record<string, any>} flags
 * @param {{ table: (rows: any[][]) => string }} o
 * @returns {Promise<{ text: string, json: any }>}  `text`: the CSV as it came, or the figures in lines
 */
export async function usageRead(client, words, flags, { table }) {
  const range = words.join(" ").trim();
  /** @param {string} path @param {[string, string][]} only */
  const address = (path, only) => {
    const q = new URLSearchParams([...(range ? [/** @type {[string, string]} */ (["range", range])] : []), ...only]);
    return `${path}${String(q) ? `?${q}` : ""}`;
  };
  /** @type {any} */
  let b = await client.get(address("/usage/breakdown", []));
  if (!b?.every) throw new CliError("The Filament there is older than this command: update it to read its usage by a range.", EXIT.failed);
  /** @type {[string, string][]} */
  const only = [];
  const nameOf = (/** @type {string} */ id) => String(b.accounts?.[id]?.name || id);
  if (flags.account) {
    const want = String(flags.account).toLowerCase();
    const ids = b.every.accounts.filter((/** @type {string} */ id) => id.toLowerCase() === want || nameOf(id).toLowerCase() === want);
    if (!ids.length) throw new CliError(`no call of this range ran on "${flags.account}": ${b.every.accounts.map(nameOf).join(", ") || "it has none"}`, EXIT.usage);
    for (const id of ids) only.push(["account", id]);
  }
  if (flags.model) {
    const want = String(flags.model).toLowerCase();
    // A coding agent's model is named with the effort it ran at: "opus" is all of its opus-…
    const models = b.every.models.filter((/** @type {string} */ m) => m.toLowerCase() === want || (m.toLowerCase().startsWith(`${want}-`) && /^(none|minimal|low|medium|high|xhigh|max)$/.test(m.slice(want.length + 1))));
    if (!models.length) throw new CliError(`no call of this range ran on "${flags.model}": ${b.every.models.join(", ") || "it has none"}`, EXIT.usage);
    for (const m of models) only.push(["model", m]);
  }
  if (flags.csv === true) return { text: String((await client.get(address("/usage/days.csv", only)))?.text || "").trimEnd(), json: null };
  if (only.length) b = await client.get(address("/usage/breakdown", only));
  const t = b.total;
  const at = (/** @type {string} */ v) => v.replace("T", " ");
  const span = b.from ? `${at(b.from)} to ${b.to ? at(b.to) : "now"}` : `since ${b.kept?.first || "the first call"}`;
  const lines = [`${span}, ${b.zone}: ${count(t.requests)} call${t.requests === 1 ? "" : "s"}, ${count(tokensOf(t))} tokens`];
  if (t.requests) {
    lines.push(`Paid ${money(t.cost, t.costN)}. At list price ${money(t.listCost, t.listCostN)}${t.planListCost > 0 ? `, ${money(t.planListCost, 1)} of it covered by plans` : ""}.${b.cache?.usd != null ? ` The cache saved ${money(b.cache.usd, 1)}.` : ""}`);
    const figures = (/** @type {any} */ r) => [count(r.requests), count(r.input), count(r.cacheRead), count(r.cacheWrite), count(r.output), money(r.cost, r.costN), money(r.listCost, r.listCostN)];
    const heads = ["CALLS", "NEW INPUT", "CACHE READ", "CACHE WRITE", "OUTPUT", "PAID", "LIST PRICE"];
    lines.push("", table([["ACCOUNT", ...heads], ...by(t.rows, (r) => nameOf(r.upstream)).map((r) => [r.name, ...figures(r)])]));
    lines.push("", table([["MODEL", ...heads], ...by(t.rows, (r) => r.model).map((r) => [r.name, ...figures(r)])]));
  }
  for (const day of b.whole || []) lines.push("", `${day} is counted whole: the times of its calls were not kept.`);
  return { text: lines.join("\n"), json: b };
}
