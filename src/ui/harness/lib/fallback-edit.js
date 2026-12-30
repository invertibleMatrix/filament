// @ts-check
// Changing the Fallback order, pure, for its sheet on the page (account-order.js, add-fallback.js, fallback-model.js)
// and in the phone's app: what a row says of itself (`rowFacts`), what could be added and what each can run
// (`fallbacksIn`, `offersOf`, `tuningChoices`), where a chat would go on (`nextLine`) and what the order does at a
// connection that costs money (`paidUse`).
import { hasRoom, paymentExpiry, planTag, untilWords, whenWords, whoOf } from "../../lib/accounts.js";
import { AGENT_LEVELS, familyName, levelWords, locate, memberFor, tuningOf, windowWords } from "./families.js";
import { briefCarry, carryLines, dollars, identityWords, leftWords, rowNames, sameRow, usageOf } from "./fallback-words.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("./fallback-chat.js").Row} Row */
/** @typedef {import("./fallback-chat.js").Marked} Marked */
/** @typedef {Awaited<ReturnType<typeof import("./fallback-chat.js").whereNext>>} Where */
/** @typedef {ReturnType<typeof rowNames>} Names */
/** @typedef {{ rows: Row[], then: "ask" | "next", goOn: boolean, goBack: boolean, paid: Record<string, "ask" | "skip"> }} Order */
/** @typedef {{ name: string, model: string, ids: string[] }} Offer */

/** The most models a list of them shows at once; past it, the search finds the rest. */
export const LISTED = 60;
const OWN = "The chat's own";

/** How a connection is paid, by the order's row of it, else by its login. @param {string} id @param {readonly any[]} info @param {Names} names */
export const payOf = (id, info, names) => info.find((r) => r.upstream === id)?.payment ?? names.login(id)?.priority?.payment;

/**
 * What a row of the order says of itself: who it is, how much of its plan is used, how a chat goes on there and how it
 * is paid. `info`: the order's rows as they stand; `where`: where the chat the sheet was opened from goes next.
 * @param {Row} row @param {{ order: Order | null, info: readonly any[], names: Names, where: Where, now: number }} o
 */
export function rowFacts(row, { order, info, names, where, now }) {
  const agent = names.login(row.upstream);
  const pay = payOf(row.upstream, info, names);
  const paid = pay?.billing === "extra" || pay?.billing === "metered";
  const reason = info.find((x) => sameRow(x, row))?.reason || where?.view?.rows?.find((/** @type {any} */ x) => sameRow(x, row) || (!row.model && x.upstream === row.upstream && !where?.view?.current?.model))?.reason;
  const used = usageOf(agent, now);
  const current = !!where && sameRow(where.now, row);
  const carry = !where ? null : where.view.rows?.find((/** @type {any} */ x) => sameRow(x, row))?.carry || (!where.stays && sameRow(where.to, row) ? where.view.carry : null);
  const [how, line] = reason && !used?.words.includes("spent") ? ["Can't run now", reason] : carryLines(row, { current, carry });
  const ask = paid && order?.paid?.[row.upstream] === "skip" ? "skipped" : "ask me";
  return {
    agent, used, how, line, name: names.full(row), place: names.place(row), maker: names.maker(row),
    sub: agent ? (row.model ? null : identityWords(agent)) : paid || !pay ? "API key" : "Provider",
    use: used ? [used.words, used.resets].filter(Boolean).join(" · ") : agent && !paid ? "Usage not read yet" : "No plan limits: billed per call",
    bill: paid ? { label: pay.billing === "extra" ? "Extra" : "Paid", tone: "amber" } : pay?.billing === "plan" ? { label: "Included", tone: "green" } : { label: "Not checked", tone: "" },
    brief: paid ? `paid · ${ask}` : used && !row.model ? used.words : row.model ? briefCarry(carry) : agent ? identityWords(agent) : reason || "Not connected",
  };
}

/** The other logins of the agents whose rows keep the chat's model; every login while the order is empty. @param {readonly AgentRow[]} group @param {readonly Row[]} rows @param {Names} names */
export function leftOut(group, rows, names) {
  const agents = rows.filter((r) => !r.model).map((r) => names.login(r.upstream)?.agent);
  return group.filter((a) => a.priority && !a.off && !rows.some((r) => r.upstream === a.upstream) && (!rows.length || agents.includes(a.agent)));
}

/** "Next turn would use **Work** · 38% left", or where one that runs out would go on. @param {Where} where @param {Order} order @param {readonly any[]} info @param {Names} names @param {number} now @returns {Marked} */
export function nextLine(where, order, info, names, now) {
  const row = where ? (where.stays ? where.now : where.to) : order.rows.find((r) => {
    const a = names.login(r.upstream);
    return !info.find((x) => sameRow(x, r))?.reason && (!a || hasRoom(a));
  });
  if (!row) return order.rows.length ? ["No row has room now. A chat waits or asks."] : [];
  const left = leftWords(names.login(row.upstream), now, true);
  return [where ? "Next turn would use " : "A chat that runs out would go on with ", { b: names.full(row) }, left ? ` · ${left}` : ""];
}

/**
 * What the order does when it reaches a connection that costs money; null for one that does not. `says`: until when it
 * is allowed, or why it cannot be; `spend`: what it cost.
 * @param {string} id @param {{ order: Order | null, info: readonly any[], names: Names, where: Where, now: number }} o
 */
export function paidUse(id, { order, info, names, where, now }) {
  const p = payOf(id, info, names);
  if (!p || (!p.until && !["extra", "metered"].includes(p.billing) && !order?.paid?.[id])) return null;
  const until = paymentExpiry(p, now) || 0;
  const allowed = until > now;
  const row = info.find((r) => r.upstream === id);
  const spend = [where?.view?.lastTurn?.upstream === id && `Last turn ${dollars(where.view.lastTurn.cost)}`, row?.month != null && `this month ${dollars(row.month)}`].filter(Boolean).join(" · ");
  return {
    payment: p, row, allowed, name: names.full({ upstream: id }), mode: allowed ? "allow" : order?.paid?.[id] === "skip" ? "skip" : "ask",
    says: allowed ? `Allowed until ${whenWords(until, now)}, for every chat on the order` : p.review ? "" : p.reason,
    options: [{ id: "skip", label: "Skip it" }, { id: "ask", label: "Ask me" },
      { id: "allow", label: allowed ? `Allowed · ${untilWords(until - now)} left` : "Allow for 1 hour", disabled: !allowed && !p.review, title: p.review ? "" : p.reason }],
    spend: spend && spend[0].toUpperCase() + spend.slice(1),
  };
}

/** The tab of the providers' keys, beside the coding agents' by their key. */
export const PROVIDERS = "";
/**
 * What the order could take in: a tab for each coding agent, one for the providers, and what stands in each, first the
 * rows the order holds (`held`), then the connections it lacks, then another model on one it has.
 * @param {{ group: readonly AgentRow[], models: any[], families: any[], order: Order, names: Names, now: number }} o
 */
export function fallbacksIn({ group, models, families, order, names, now }) {
  const agents = [...new Set(group.filter((a) => a.priority).map((a) => a.agent))];
  const providers = [...new Set(models.map((x) => x.upstream).filter((id) => id && !names.login(id)))];
  const chats = names.login(order.rows[0]?.upstream)?.agent || agents[0];
  const present = (/** @type {Row} */ row) => order.rows.some((r) => sameRow(r, row));
  /** @typedef {{ held: true, row: Row, sub: string } | { held: false, row: Row, sub: string, keeps: boolean }} Line */
  /** @param {string} upstream @param {string} sub @param {boolean} keeps  its row may keep the chat's model @returns {{ held: Line[], offer: Line[] }} */
  function rowsOf(upstream, sub, keeps) {
    const mine = order.rows.filter((r) => r.upstream === upstream);
    const own = { upstream, model: null };
    const first = offersOf(upstream, { models, families }).map((x) => ({ upstream, model: x.model })).find((row) => !present(row));
    const start = keeps && !present(own) && !mine.length ? own : first || (keeps && !present(own) ? own : null);
    return {
      held: mine.map((row) => ({ held: true, row, sub: names.runs(row) || "The chat's own model" })),
      offer: start ? [{ held: false, row: start, sub: mine.length ? (names.login(upstream) ? "same login, another model" : "same key, another model") : sub, keeps: !!names.login(upstream) }] : [],
    };
  }
  return {
    present,
    tabs: [...agents.map((id) => ({ id, label: group.find((a) => a.agent === id)?.agentName || id })), ...(providers.length ? [{ id: PROVIDERS, label: "Providers" }] : [])],
    /** @param {string} tab @returns {Line[]} */
    rows(tab) {
      const sources = tab === PROVIDERS ? providers.map((id) => rowsOf(id, "API key · billed per call", false)) : group.filter((a) => a.agent === tab && a.priority && !a.off).map((a) => {
        const used = usageOf(a, now);
        return rowsOf(a.upstream, [planTag(whoOf(a)) || identityWords(a), used && (used.share == null ? used.words : `${used.words} used`)].filter(Boolean).join(" · "), a.agent === chats);
      });
      return [...sources.flatMap((s) => s.held), ...sources.flatMap((s) => (s.held.length ? [] : s.offer)), ...sources.flatMap((s) => (s.held.length ? s.offer : []))];
    },
  };
}

/** What a connection can run. @param {string} upstream @param {{ models: any[], families: any[] }} o @returns {Offer[]} */
export function offersOf(upstream, { models, families }) {
  const own = families.filter((f) => f.upstream === upstream && f.kind !== "other" && f.members?.length)
    .map((f) => ({ name: familyName(f), model: String(f.members[0].id), ids: f.members.map((/** @type {any} */ x) => String(x.id)) }));
  if (own.length) return own;
  const n = rowNames({ accounts: [], models, families });
  return models.filter((x) => x.upstream === upstream).map((x) => ({ name: n.model({ upstream, model: x.id }), model: String(x.id), ids: [String(x.id)] }));
}

/**
 * The effort and the context window a row can name for its model, each with what it names now. A model whose ids spell
 * one of them has the row name another of its ids; for the rest the row says it, or leaves it to the chat.
 * @param {Row} row @param {any[]} families
 * @returns {{ label: string, value: string, options: { id: string, label: string }[], as: (id: string) => Row }[]}
 */
export function tuningChoices(row, families) {
  const at = row.model ? locate(families, row.model) : null;
  if (!at) return [];
  const { family: f } = at;
  const named = tuningOf(at);
  /** @param {"effort" | "window"} axis @param {any} value @returns {Row} */
  const member = (axis, value) => ({ ...row, model: memberFor(f, { ...named, [axis]: value }, axis).id });
  /** @param {"effort" | "window"} axis @param {any} value @returns {Row} */
  const said = (axis, value) => { const { [axis]: _, ...rest } = row; return value ? { ...rest, [axis]: value } : rest; };
  const choices = [];
  const levels = (f.effort?.levels || []).filter((l) => AGENT_LEVELS.includes(l));
  if (levels.length && f.effort?.via === "name")
    choices.push({ label: "Effort", value: named.effort || "", options: [...(f.members.some((x) => !x.effort) ? [""] : []), ...levels].map((id) => ({ id, label: levelWords(id) })), as: (/** @type {string} */ id) => member("effort", id || null) });
  else if (levels.length)
    choices.push({ label: "Effort", value: row.effort || "", options: [{ id: "", label: OWN }, { id: "model", label: levelWords(null) }, ...levels.map((id) => ({ id, label: levelWords(id) }))], as: (/** @type {string} */ id) => said("effort", id) });
  const windows = f.window?.options || [];
  if (windows.length > 1 && f.window?.via === "name")
    choices.push({ label: "Context window", value: String(named.window || 0), options: windows.map((n) => ({ id: String(n), label: windowWords(n || f.window?.standard) || "Standard" })), as: (/** @type {string} */ id) => member("window", Number(id)) });
  else if (windows.length > 1)
    choices.push({ label: "Context window", value: String(row.window || ""), options: [{ id: "", label: OWN }, ...windows.map((n) => ({ id: String(n), label: windowWords(n) }))], as: (/** @type {string} */ id) => said("window", Number(id)) });
  return choices;
}
