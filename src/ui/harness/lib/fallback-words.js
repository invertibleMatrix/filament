// @ts-check
// The Fallback order in words, the same in the model picker's foot, the menu that pins a chat, the order's sheet, the
// card over the message box and the line in the chat: who a row is, what it runs, how much of its plan is used, how a
// chat goes on there, and what its paid use is asked with. DOM-free.
import { accountName, accountState, fullestOf, gaugeOf, glanceOf, maskEmail, paymentExpiry, percentWords, planTag, readsAs, whenWords, whoOf, windowName } from "../../lib/accounts.js";
import { familyName, levelWords, locate, prettyModel, windowWords } from "./families.js";
import { makerOf, providerMaker } from "./makers.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** `runs`: what a chat would run at there, where the server said it. @typedef {{ upstream: string, model?: string | null, effort?: string | null, window?: number | null, runs?: { effort?: string | null, window?: number } }} Row */
/** What a row is named from: the logins, the model list with its families, and the order's rows. @typedef {{ accounts: readonly AgentRow[], models?: readonly any[], families?: readonly any[], rows?: readonly Row[] }} Book */

/** Whether two rows are the same place in the order. @param {Row | null | undefined} a @param {Row | null | undefined} b */
export const sameRow = (a, b) => !!a && !!b && a.upstream === b.upstream && (a.model || null) === (b.model || null);

/** @param {Book} book */
export function rowNames(book) {
  const login = (/** @type {string} */ id) => book.accounts.find((a) => a.upstream === id);
  /** A name another connection has too says its id. @param {string} id @param {string} name @param {boolean} [shared] */
  const told = (id, name, shared) => (shared ? `${name} (${id})` : name);
  const source = (/** @type {string} */ id) => {
    const name = book.models?.find((m) => m.upstream === id && m.upstreamName)?.upstreamName || id;
    return told(id, name, book.models?.some((m) => m.upstreamName === name && m.upstream !== id));
  };
  const twin = (/** @type {AgentRow} */ a) => book.accounts.some((x) => x.upstream !== a.upstream && accountName(x) === accountName(a));
  /** "Claude Code · Work", "OpenRouter". @param {Row} row */
  const full = (row) => {
    const a = login(row.upstream);
    return a ? told(a.upstream, accountName(a), twin(a)) : source(row.upstream);
  };
  const familyOf = (/** @type {Row} */ row) => locate(/** @type {any} */ (book.families || []), row.model || "")?.family;
  /** "GPT-6.3"; "" for a row that keeps the chat's model. @param {Row} row */
  const model = (row) => {
    if (!row.model) return "";
    const family = familyOf(row);
    return family ? familyName(family) : prettyModel(row.model);
  };
  /** What a row on a model of its own runs at: "GPT-6.3 · High · 1M", "GPT-6.3 · the chat's effort" where the row names none. @param {Row} row */
  const runs = (row) => {
    if (!row.model) return "";
    const level = row.runs ? row.runs.effort || "model" : row.effort;
    const effort = level ? level !== "model" || familyOf(row)?.effort?.via === "setting" ? levelWords(level) : "" : familyOf(row)?.effort?.via === "setting" ? "the chat's effort" : "";
    return [model(row), effort, windowWords(row.window)].filter(Boolean).join(" · ");
  };
  /** A row in a word: its login's name beside others of the order's first agent, else its agent's or provider's. @param {Row} row */
  const short = (row) => {
    const rows = book.rows || [];
    const twice = rows.some((r) => !sameRow(r, row) && r.upstream === row.upstream);
    const a = login(row.upstream);
    if (!a) return twice ? `${source(row.upstream)} ${model(row)}` : source(row.upstream);
    const label = told(a.upstream, a.label, book.accounts.some((x) => x.upstream !== a.upstream && x.agent === a.agent && x.label === a.label));
    if (a.agent === (rows[0] ? login(rows[0].upstream) : a)?.agent) return twice && row.model ? `${label} ${model(row)}` : label;
    return rows.some((r) => r.upstream !== row.upstream && login(r.upstream)?.agent === a.agent) ? `${a.agentName} ${label}` : a.agentName;
  };
  /** Where it runs and on what: "Codex · GPT-6.3", its login named where its agent has several; a row that keeps the chat's model by its login alone. @param {Row} row */
  const place = (row) => {
    if (!row.model) return short(row);
    const a = login(row.upstream);
    const several = !!a && book.accounts.some((x) => x.upstream !== a.upstream && x.agent === a.agent);
    return [!a ? source(row.upstream) : several ? `${a.agentName} ${a.label}` : a.agentName, model(row)].join(" · ");
  };
  return {
    login, full, model, runs, short, place,
    /** Whose mark a row wears: its agent's, or its provider's own. @param {Row} row */
    maker: (row) => login(row.upstream) ? makerOf({ agent: login(row.upstream)?.agent }) : providerMaker(row.upstream, source(row.upstream)),
    /** "Work → Personal → Codex → OpenRouter". */
    chain: () => (book.rows || []).map(short).join(" → "),
  };
}

/**
 * The orders a chat can be on, as GET /fallback-order says them: the default one (`id` null), then the presets, each with
 * its rows as they stand (`rows`). @param {any} view @returns {{ id: string | null, name: string, order: any, rows: any[] }[]}
 */
export function ordersOf(view) {
  const presets = view.presets || [];
  return [{ id: null, name: presets.length ? "Default order" : "Fallback order", order: view.order, rows: view.rows || [] },
    ...presets.map((/** @type {any} */ p) => ({ id: p.id, name: p.name, order: p, rows: view.presetRows?.[p.id] || [] }))];
}

/**
 * What would leave a chat on an order waiting for the person while nobody watches, each in a few words; none where it
 * goes on by itself. @param {{ order: any, rows: any[] }} of @param {ReturnType<typeof rowNames>} names @param {number} now @returns {string[]}
 */
export function waitsFor({ order, rows }, names, now) {
  if (!order.rows.length) return ["nothing in it to go on with"];
  const out = rows.filter((r) => { const a = names.login(r.upstream); return r.reason || (a && ["out", "off"].includes(accountState(a))); });
  const paid = [...new Set(rows.filter((r) => !out.includes(r) && ["extra", "metered"].includes(r.payment?.billing) && order.paid?.[r.upstream] !== "skip" && !((paymentExpiry(r.payment, now) || 0) > now)).map((r) => names.full(r)))];
  const asks = order.rows.some((/** @type {Row} */ r) => names.login(r.upstream)?.priority?.askHandoff);
  return [...(asks ? ["Ask before a handoff is on"] : []), ...(order.then === "ask" ? ["it asks before it goes to the next"] : []), ...out.map((r) => `${names.full(r)} ${r.reason ? "can't run now" : accountState(/** @type {AgentRow} */ (names.login(r.upstream))) === "off" ? "is off" : "is signed out"}`),
    ...(paid.length ? [`${listed(paid)} asks for paid use`] : []), ...(order.goOn ? [] : ["a turn a limit cuts short waits for you"])];
}

/** Who a login runs as: "d••@studio.dev · Max", or why nobody does. @param {AgentRow} row */
export function identityWords(row) {
  const state = accountState(row);
  if (state !== "in") return { off: "Off", signing: "Signing in", out: "Signed out", unknown: "Sign-in not checked" }[state];
  const id = whoOf(row);
  return [id?.organization || (id?.email && maskEmail(id.email)), planTag(id)].filter(Boolean).join(" · ") || "Signed in";
}

/** A window in a word: "5-hour", "week", "week Opus". @param {{ label: string }} w */
const windowWord = (w) => windowName(w).replace(/ window$/, "").replace(/^weekly/, "week").replace(/^monthly/, "month");

/**
 * How much of a login's plan is used, by its fullest window: its words, the reset, and the meter's share (null where
 * the agent said none). Null where nothing was said of the plan.
 * @param {AgentRow | undefined} row @param {number} now
 * @returns {{ words: string, resets: string, share: number | null, tone: "" | "high" | "full", window: string } | null}
 */
export function usageOf(row, now) {
  const a = row && accountState(row) === "in" ? row.account : null;
  const w = fullestOf(a);
  if (a?.spent && w?.state !== "spent") return { words: glanceOf(a).figure || "At its limit", resets: "", share: 100, tone: "full", window: "" };
  if (!w || w.state === "reset") return null;
  const g = gaugeOf(a);
  const share = g == null || !Number.isFinite(g) ? null : Math.min(100, Math.max(0, Math.round(g * 100)));
  const state = readsAs(a, w);
  const window = windowWord(w);
  const words = state === "covered" ? `${window} spent, on extra usage` : state === "spent" ? `${window} spent` : share == null ? `${window} near its limit` : `${percentWords(w)} of ${window}`;
  return { words, resets: w.resetsAt && w.resetsAt > now ? `resets ${whenWords(w.resetsAt, now)}` : "", share, window,
    tone: state === "spent" ? "full" : state === "covered" || state === "warning" || (share ?? 0) >= 60 ? "high" : "" };
}

/** What a login has left: "38% left of 5-hour"; "" where nothing was said. @param {AgentRow | undefined} row @param {number} now @param {boolean} [bare] */
export function leftWords(row, now, bare = false) {
  const u = usageOf(row, now);
  if (!u || u.share == null || !u.window) return "";
  return `${100 - u.share}% left${bare ? "" : ` of ${u.window}`}`;
}

/**
 * How a chat goes on in a row, in two lines: what it runs there, then how it gets there. `current`: the row it runs on
 * now; `carry`: how the next turn would carry it (GET /sessions/:id/fallback), for the row that turn goes to.
 * @param {Row} row @param {{ current: boolean, carry?: any }} o @returns {[string, string]}
 */
export function carryLines(row, { current, carry = null }) {
  if (current) return [row.model ? "Runs here now" : "The chat's own model", "goes on in place"];
  if (!row.model) return ["The chat's own model", "its session goes on, else a fresh one"];
  if (!carry) return ["Hands over", "whole while it is small, else as a summary"];
  return carry.way === "resume" ? ["Its own session", "goes on with the turns it missed"] : ["Hands over", handedBy(carry)];
}

/** What a way of carrying the chat gives the next model (switch-question.js `nextMoveOf`). @param {string | undefined} way */
const kindOf = (way) => (way === "resume" ? "session" : way === "handoff" || way === "side" ? "summary" : String(way).startsWith("fold") ? "fold" : way === "words" ? "words" : "whole");

/** What a handover gives the next model. @param {any} carry */
export function handedBy(carry) {
  const summary = `${carry?.by ? `${carry.by}'s` : "a"} summary${carry?.way === "handoff" ? " from its warm cache" : ""}`;
  return { session: "its own session, with the turns it missed", summary, fold: "a folded copy of the chat", words: "the chat's messages without its tool work", whole: "the whole chat" }[kindOf(carry?.way)];
}

/** The same in a word or two, for a narrow row. @param {any} carry */
export const briefCarry = (carry) => (carry ? { session: "its own session goes on", summary: "hands over by summary", fold: "hands over folded", words: "hands over the messages", whole: "hands over whole" }[kindOf(carry.way)] : "hands over");

/** The same as a sentence before a send. @param {any} carry */
const takesOver = (carry) => ({
  session: "Its own session goes on with the turns it missed, then your message.",
  summary: `It takes over from a summary ${carry?.by || "the model"} writes${carry?.way === "handoff" ? " from its warm cache" : ""}; your message goes after it.`,
  fold: "It takes over a folded copy of the chat; your message goes after it.",
  words: "It takes over the chat's messages without their tool work; your message goes after them.",
  whole: "It gets the whole chat, then your message.",
}[kindOf(carry?.way)]);

/** @param {string[]} names */
const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] || "");

/** "Work and Personal are out of room until 16:10." @param {readonly Row[]} out @param {number | null | undefined} until @param {ReturnType<typeof rowNames>} names @param {number} now */
const outOfRoom = (out, until, names, now) => {
  const who = [...new Set(out.map(names.short))];
  return who.length ? `${listed(who)} ${who.length > 1 ? "are" : "is"} out of room${until && until > now ? ` until ${whenWords(until, now)}` : ""}.` : "";
};

/**
 * What stopped a send where nothing in the order can take it, and when the soonest has room again.
 * @param {readonly (Row & { until?: number | null })[]} spent  those out of room @param {ReturnType<typeof rowNames>} names @param {number} [now]
 * @returns {{ title: string, how: string, until: number | null }}  `how`: not where the message is kept until then
 */
export function noneWords(spent, names, now = Date.now()) {
  const free = spent.map((r) => Number(r.until)).filter((t) => t > now);
  const until = free.length ? Math.min(...free) : null;
  return {
    title: outOfRoom(spent, until, names, now) || "Nothing in your order can take this message.",
    how: spent.length ? "Nothing else in your order can take it." : "Its connections are signed out, turned off or skipped.",
    until,
  };
}

/**
 * What stopped a send for the person's word on the next row of the order (`fallbackQuestion`): who ran out and until
 * when, or why it can't run, who is next, and how it takes over.
 * @param {any} q @param {ReturnType<typeof rowNames>} names @param {number} [now]
 * @returns {{ title: string, next: string, how: string }}
 */
export function stopWords(q, names, now = Date.now()) {
  const from = q.ranOut;
  const out = q.out?.length ? q.out : from?.spent ? [from] : [];
  return {
    title: outOfRoom(out, q.until, names, now) || (from?.reason ? `${names.short(from)} can't take this message. ${from.reason}` : `${names.place(q.next)} is paid use.`),
    next: names.place(q.next),
    how: takesOver(q.carry),
  };
}

/** The same in one line, for a paused queue. @param {any} q @param {ReturnType<typeof rowNames>} names */
export const nextWords = (q, names) => {
  const w = stopWords(q, names);
  return `${w.title} Next in your order: ${w.next}. ${w.how}`;
};

/** The button that answers it. @param {any} q @param {ReturnType<typeof rowNames>} names */
export const goOnWords = (q, names) => `Go on with ${names.short(q.next)}${q.next.paid && !q.next.allowed ? "…" : ""}`;

/** @param {number} n */
export const dollars = (n) => (n > 0 && n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`);
/** What the question can say of the price: the model by name, what reading this chat there costs, and the month so far, in dollars. @typedef {{ model?: string, cost?: number | null, month?: number | null }} PaidFacts */
/**
 * The question before an hour of paid use of a connection. `month`: what it was this month so far, null where that is
 * not known.
 * @param {string} who @param {boolean} metered  billed by the call, not a plan's extra usage @param {PaidFacts} facts
 */
export function paidQuestion(who, metered, facts) {
  const price = metered ? `${facts.model || "It"} bills per call${facts.cost ? `: about ${dollars(facts.cost)} to read this chat once` : ""}.`
    : "Its plan is used up. What runs there is extra usage, billed to that account.";
  return {
    title: `Allow paid turns on ${who} for an hour?`,
    text: `${price} Every chat on the order may use it, with no spending cap. After the hour Filament asks again.`,
    month: facts.month == null ? null : { label: `This month on ${who}`, spent: dollars(facts.month) },
    yes: "Allow for 1 hour",
  };
}
/** What a yes to it asks of the server (`POST /agent-accounts/:upstream/payment`). @param {{ billing: string | null, review: unknown }} payment  as the order's row says it */
export const paidYes = ({ billing, review }) => ({ billing, review, durationMs: 3_600_000, uncapped: true });

/** The line where a chat went on by itself (`fallbackMove`). @param {any} move @param {ReturnType<typeof rowNames>} names @param {string} at */
export function wentOnWords(move, names, at) {
  const out = listed([...new Set((move.out || []).map(names.short))]);
  const size = move.tokens ? ` (${move.tokens >= 1000 ? `${(move.tokens / 1000).toFixed(1).replace(/\.0$/, "")}K` : move.tokens})` : "";
  const kind = kindOf(move.way);
  const how = kind === "session" ? "its own session went on" : `handed over ${kind === "summary" ? "by" : "as"} ${handedBy(move)}${size}`;
  return [`Went on with ${names.place(move)}${at ? ` at ${at}` : ""}`, out ? `${out} ran out` : move.why, how].filter(Boolean).join(" · ");
}
