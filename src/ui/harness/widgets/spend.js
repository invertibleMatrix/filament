// @ts-check
// The Spend instrument (HarnessV3 Step 6 design): what this session has cost, in the Apple Card manner — the total
// as the hero, what the cache saved beside what the same work would have cost with none, a column per turn, the dollars
// split into output, cache writes, cache reads and new input, and the models. View only: spend is tracked, never capped.
// Every figure is the server's — the session's usage ledger (`settings.usage`: its loop's
// ticks and its sub-agents' calls included), the turns' facts, and the model's price card (`settings.price`) for
// a ledger that kept no split. It never fetches. Paid is the hero, with the same tokens at list price beside it
// (Providers P4); where a plan paid for all of it, $0 says nothing of the work and the list price is the hero (the
// owner's of 12-26), the columns, the split and the per-model list with it. The total is the
// chat's whole cost (the owner's of 11-05): its own ledger and the teams that ran beside it, each in a chat of its own
// (`usage.teams`); Who spent it tells the chat's agent, its sub-agents (`usage.agents`) and those teams apart.
// What is not known is not drawn as a figure: a chat none of whose requests has a price — a coding agent's plan paid,
// and nothing said what — has no pill and no "$0.00", and the cache's share and savings are said where its requests'
// usage said their cache numbers (lib/cache-facts.js) and their models had a price.
import { h, morphChildren } from "../../lib/dom.js";
import { listDiffers, byModelRows } from "../../lib/cost.js";
import { planTag } from "../../lib/accounts.js";
import { cacheWriteCost, hitOf, promptOf, seenPrompt } from "../../lib/cache-facts.js";
import { prettyModel } from "../lib/families.js";
import { forecastNext } from "../panes/pane-data.js";
import { head, hero, barStrip, stackBar, legend, versus, group, row, section, note, link, kids, tok, usd, pct, chartTurns } from "./kit.js";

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

/** The turns the By turn chart draws. */
const TURNS_DRAWN = 24;
/** The models its list names, the rest as a count. */
const MODELS_NAMED = 6;

/**
 * @param {import("./registry.js").WidgetContext} ctx
 * @param {import("./frame.js").WidgetIO} [io]
 * @returns {import("./frame.js").WidgetSpec}
 */
export function spendWidget(ctx, io = {}) {
  const mk = io.h || h;
  // The open popover is drawn again at each model call booked: in place, its link the element it was under the pointer.
  const drawIn = io.drawIn || morphChildren;
  /** Draws the open popover's body again. @type {(() => void) | null} */
  let painter = null;
  const usage = () => ctx.view()?.settings?.usage || null;
  /** The teams beside the chat: what their chats spent, and how many ran. */
  const teams = () => usage()?.teams || { usd: 0, listUsd: 0, runs: 0 };
  const total = () => (Number(usage()?.usd) || 0) + (Number(teams().usd) || 0);
  /** The same at list price; none where the ledger keeps no list figure. @returns {number | undefined} */
  const listTotal = () => (typeof usage()?.listUsd === "number" ? Number(usage()?.listUsd) + (Number(teams().listUsd) || 0) : undefined);
  /**
   * The total is not known: the chat has requests and none of them has a price, paid or at list, and no team beside it
   * spent. A chat that has made no request has spent nothing, which is known.
   */
  const unknown = () => {
    const u = usage();
    const n = Number(u?.requests) || 0;
    return n > 0 && Math.max(Number(u?.unpriced) || 0, Number(u?.listUnpriced) || 0) >= n && !(total() > 0) && !(Number(listTotal()) > 0);
  };
  /** A plan paid for all of it: $0 says nothing of the work, and its list price is the figure. */
  const covered = () => !(total() > 0) && Number(listTotal()) > 0;
  const planWords = () => {
    const plan = planTag(ctx.accounts?.session()?.account?.identity);
    return `your ${plan ? `${plan} ` : ""}plan`;
  };
  /** The total as the pill, the hero and the tile say it. */
  const totalWords = () => {
    const missing = usage()?.missing;
    if (unknown()) return missing ? "Unpriced · Set price" : "—";
    return usd(covered() ? Number(listTotal()) : total()) + (missing ? " + unpriced" : "");
  };

  /** @param {typeof h} m @param {() => void} close */
  const panel = (m, close) => {
    const body = m("div", { class: "inst inst-spend" });
    let first = true;
    painter = () => {
      drawIn(body, kids(parts(m, close, first)));
      first = false;
    };
    painter();
    return body;
  };

  /** The popover's parts, top to bottom. @param {typeof h} m @param {() => void} close @param {boolean} first */
  const parts = (m, close, first) => {
    const u = usage();
    const turns = chartTurns(ctx.turns?.() || []);
    // Whether the list figure says anything the paid one does not: a plan, or a provider's own charge.
    const atList = !!u && listDiffers(total(), listTotal());
    const t = teams();
    const a = u?.agents || { usd: 0, listUsd: 0, requests: 0, before: 0 };
    const requests = Number(u?.requests) || 0;
    const many = (/** @type {number} */ n, /** @type {string} */ what) => `${n.toLocaleString("en-US")} ${what}${n === 1 ? "" : "s"}`;
    const card = (/** @type {string} */ title, /** @type {any} */ fig, /** @type {any[]} */ ...content) =>
      m("div", { class: "inst-card" }, m("div", { class: "inst-card-head" }, m("span", { class: "inst-card-title" }, title), fig ? m("span", { class: "inst-card-fig" }, fig) : null), ...kids(content));

    const processed = promptOf(u) + (Number(u?.output) || 0);
    const heading = hero(m, {
      value: totalWords(),
      ...(covered() ? { unit: "at list price" } : {}),
      caption: kids([
        covered() ? m("div", {}, `${planWords().replace(/^y/, "Y")} covers it: you paid $0.00.`)
          : unknown() && !u?.missing ? m("div", {}, "None of its models has a list price.")
          : atList ? m("div", {}, `${usd(Number(listTotal()))} at list price`) : null,
        m("div", {}, [many(Number(u?.turns) || turns.length, "turn"), many(requests, "request"), processed ? `${tok(processed)} tokens` : ""].filter(Boolean).join(" · ")),
      ]),
    });

    return [
      head(m, { icon: "circleDollar", title: "Spend", sub: t.runs ? "This chat and its teams" : "This chat" }),
      heading,
      saved(m, u, card),
      byTurn(m, turns, atList, card, first),
      whereItWent(m, u, card),
      byModel(m, u, atList),
      whoSpent(m, u, a, t, atList),
      ...unpriced(m, u),
      m("div", { class: "inst-foot" }, m("span", { class: "inst-foot-note" }, "Tracked, never capped"), ctx.openModelPricing ? link(m, u?.missing ? "Set price" : "Prices", () => { close(); ctx.openModelPricing?.(u?.missing); }) : null),
    ];
  };

  /** How many of the priced requests a figure is known for, where that is not all: the unpriced ones are said once, at the foot. @param {any} u @param {number} n */
  const knownFor = (u, n) => {
    const of = (Number(u.requests) || 0) - (Number(u.listUnpriced) || 0);
    return n < of ? `Known for ${n.toLocaleString("en-US")} of ${of.toLocaleString("en-US")} requests.` : "";
  };

  /** What the cache saved, beside what the same work would have cost with none. @param {typeof h} m @param {any} u @param {Function} card */
  const saved = (m, u, card) => {
    const known = Number(u?.savedRequests ?? (Number(u?.savedUsd) ? u.requests : 0)) || 0;
    if (!known) return null;
    const usdSaved = Number(u.savedUsd) || 0;
    const list = Number(u.listUsd) || 0;
    const share = hitOf(u);
    const said = [
      share != null ? `${pct(share, 1)} of the prompt was read from the cache${seenPrompt(u) < promptOf(u) ? ", where reported" : ""}.` : "",
      usdSaved < 0 ? "More was written to it than was read back so far." : "",
      knownFor(u, known),
    ].filter(Boolean).join(" ");
    return card(usdSaved < 0 ? "Cost of the cache" : "Saved by the cache", m("span", usdSaved > 0 ? { class: "inst-good" } : {}, usd(Math.abs(usdSaved))),
      list > 0 && list + usdSaved > 0
        ? versus(m, [
            { label: "With the cache", value: list, color: "var(--accent)", words: usd(list) },
            { label: "Without it", value: list + usdSaved, color: "var(--inst-label-3)", words: usd(list + usdSaved) },
          ])
        : null,
      said ? note(m, said) : null);
  };

  /** A column per turn. @param {typeof h} m @param {any[]} turns @param {boolean} atList @param {Function} card @param {boolean} first */
  const byTurn = (m, turns, atList, card, first) => {
    const figure = (/** @type {any} */ t, /** @type {"costUsd" | "listUsd"} */ k) => (t.command || t.facts?.[k] == null || !(Number(t.facts[k]) >= 0) ? null : Number(t.facts[k]));
    // The columns say what the turns were worth when a plan pays: a column of $0 says nothing.
    const costOf = (/** @type {any} */ t) => (atList ? figure(t, "listUsd") ?? (figure(t, "costUsd") || null) : figure(t, "costUsd"));
    const unpricedWords = atList ? "no list price" : "not priced";
    const words = (/** @type {any} */ t) => {
      const c = costOf(t);
      const paid = figure(t, "costUsd");
      return t.command ? "a command — no request" : c == null ? unpricedWords : atList && paid && paid !== c ? `${usd(c)} at list, ${usd(paid)} paid` : usd(c);
    };
    const shown = turns.slice(-TURNS_DRAWN);
    const newest = turns.findLast((t) => !t.command);
    const priced = turns.map((t) => ({ n: t.n, usd: costOf(t) ?? -1 })).filter((t) => t.usd >= 0);
    const most = priced.reduce((top, t) => (t.usd > top.usd ? t : top), { n: 0, usd: 0 });
    const said = [
      turns.length > shown.length ? `Newest ${shown.length} of ${turns.length}` : "",
      priced.length > 3 && most.usd > 0 ? `Most: turn ${most.n}, ${usd(most.usd)}` : "",
    ].filter(Boolean).join(" · ");
    return card("By turn", newest ? `Turn ${newest.n} · ${words(newest)}` : "",
      shown.length
        ? barStrip(m, shown.map((t) => ({ value: costOf(t) ?? 0, label: `Turn ${t.n}: ${words(t)}`, gap: !t.command && costOf(t) == null, mark: t === newest })), { ariaLabel: atList ? "each turn at list price" : "the cost of each turn", slots: 12, height: 56, draw: first })
        : note(m, "Each finished turn adds a column."),
      said ? note(m, said) : null);
  };

  /** What the dollars bought. @param {typeof h} m @param {any} u @param {Function} card */
  const whereItWent = (m, u, card) => {
    const split = spendSplit(u, ctx.view()?.settings?.price || null);
    if (!split) return null;
    const sum = split.reduce((n, p) => n + p.usd, 0);
    return card("Where it went", usd(sum),
      stackBar(m, split.map((p) => ({ value: p.usd, color: p.color, label: p.label })), { tall: true }),
      legend(m, split.map((p) => ({ color: p.color, label: p.label, value: usd(p.usd), share: pct(p.usd, sum) }))),
      !u.parts ? note(m, "Estimated at the price of the chat's model now.") : knownFor(u, Number(u.splitCalls)) ? note(m, knownFor(u, Number(u.splitCalls))) : null);
  };

  /** Model by model, once there is more than one to tell apart or a plan paid. @param {typeof h} m @param {any} u @param {boolean} atList */
  const byModel = (m, u, atList) => {
    const { rows } = byModelRows(u);
    if (!(rows.length > 1 || (rows.length && atList))) return null;
    return section(m, "By model",
      group(m, ...rows.slice(0, MODELS_NAMED).map((r) => row(m, {
        label: prettyModel(r.model),
        title: r.model,
        sub: [`${r.requests.toLocaleString("en-US")} request${r.requests === 1 ? "" : "s"}`, r.tokens ? `${tok(r.tokens)} tokens` : "", atList && r.usd ? `paid ${usd(r.usd)}` : ""].filter(Boolean).join(" · "),
        value: r.unlisted >= r.requests && !(r.usd > 0) && !(r.listUsd > 0) ? "No list price" : usd(atList ? r.listUsd : r.usd),
      }))),
      rows.length > MODELS_NAMED ? note(m, `and ${rows.length - MODELS_NAMED} more`) : null);
  };

  /**
   * Who spent it (the owner's of 11-05): the chat's agent — its turns, Claude Code's own helpers in them —, the
   * sub-agents it launched and you did, and the teams beside it.
   * @param {typeof h} m @param {any} u @param {any} a @param {any} t @param {boolean} atList
   */
  const whoSpent = (m, u, a, t, atList) => {
    if (!u || !(Number(a.requests) > 0 || Number(t.runs) > 0)) return null;
    /** A share as the hero says it: at list price on a plan, else paid. @param {number} paid @param {number} list */
    const share = (paid, list) => usd(Math.max(0, atList ? list : paid));
    return section(m, "Who spent it",
      group(m,
        row(m, { icon: "messageSquare", iconColor: "var(--color-sys-blue)", label: "This chat's agent", sub: "Its own turns", value: share((Number(u.usd) || 0) - (Number(a.usd) || 0), (Number(u.listUsd) || 0) - (Number(a.listUsd) || 0)) }),
        row(m, { icon: "bot", iconColor: "var(--color-sys-purple)", label: "Sub-agents", sub: `${a.requests} request${a.requests === 1 ? "" : "s"}`, value: share(Number(a.usd) || 0, Number(a.listUsd) || 0) }),
        // Teams that ran beside an older chat stay counted (Teams became orchestrators, which run in this chat).
        t.runs ? row(m, { icon: "users", iconColor: "var(--color-sys-orange)", label: "Teams beside it", sub: `${t.runs} run${t.runs === 1 ? "" : "s"}, each a chat of its own`, value: share(Number(t.usd) || 0, Number(t.listUsd) || 0) }) : null),
      Number(a.before) > 0 ? note(m, `The ${usd(Number(a.before))} spent before sub-agents were counted apart is under the chat's agent.`) : null);
  };

  /** What the figures leave out, by the models it is about. @param {typeof h} m @param {any} u @returns {any[]} */
  const unpriced = (m, u) => {
    if (u?.missing) {
      const { model, upstream, reason } = u.missing;
      const why = reason === "retention" ? "The response omitted the cache write duration." : reason === "tier" ? "The service tier has no rate." : "No price is set.";
      return [note(m, `${u.unpriced} request${u.unpriced === 1 ? " has" : "s have"} no price. ${model} on ${upstream}. ${why} Any price you set applies to future requests.`, "warn")];
    }
    const left = byModelRows(u).rows.filter((r) => r.unlisted > 0);
    const n = Number(u?.listUnpriced) || Number(u?.unpriced) || 0;
    if (!n || unknown()) return [];
    const whose = left.length ? ` (${left.slice(0, 3).map((r) => prettyModel(r.model)).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""})` : "";
    return [note(m, `${n.toLocaleString("en-US")} request${n === 1 ? "" : "s"}${whose} had no list price when ${n === 1 ? "it" : "they"} ran, so the figures leave ${n === 1 ? "it" : "them"} out. A price you set counts from the next one on.`)];
  };

  /**
   * The next turn's cost at this rate, an estimate: a straight line through the priced turns' figures (at list price on
   * a plan, where each paid $0), read one turn on — null with fewer than three priced turns. A turn nothing priced has
   * no figure, and is none of them.
   */
  const forecast = () => {
    const u = usage();
    const atList = !!u && listDiffers(Number(u.usd) || 0, u.listUsd);
    const costs = chartTurns(ctx.turns?.() || []).filter((t) => !t.command).map((t) => (atList ? t.facts?.listUsd : t.facts?.costUsd)).filter((v) => v != null).map(Number).filter((v) => Number.isFinite(v) && v >= 0);
    return costs.length >= 3 ? { usd: forecastNext(costs), atList } : null;
  };

  return {
    id: "spend",
    label: "Spend",
    icon: "circleDollar",
    tileIcon: "circleDollar",
    width: 340,
    ledger: true,
    // The tile on Overview (proposal_ux §4.6, S): the total; on a plan, whose plan covers it; and the next turn's cost
    // at this rate, said as the estimate it is.
    tile: (m) => {
      const u = usage();
      const atList = !!u && listDiffers(total(), listTotal());
      const next = forecast();
      return [
        hero(m, { value: totalWords(), ...(covered() ? { unit: "at list" } : {}) }),
        m("div", { class: "ov-lines" },
          covered() ? m("span", {}, `covered by ${planWords()}`)
            : atList ? m("span", {}, `${usd(Number(listTotal()))} at list price`)
              : m("span", {}, u?.requests ? `${u.requests} request${u.requests === 1 ? "" : "s"}${unknown() ? ", none priced" : ""}` : "nothing spent yet"),
          next?.usd != null ? m("span", { class: "ov-quiet" }, `next turn ≈ ${usd(next.usd)}${next.atList ? " at list" : ""}`) : null),
      ];
    },
    // Nothing has been spent before the session exists (Facade D9); and no pill for a total nothing priced.
    visible: () => ctx.hasSession() && (!unknown() || !!usage()?.missing),
    state: totalWords,
    more: () => (covered() ? "at list" : ""),
    tone: () => "",
    title: () => {
      const u = usage();
      const t = teams();
      if (u?.missing) return `Spend: ${totalWords()} · ${u.missing.model} on ${u.missing.upstream}`;
      if (unknown()) return `Spend: not priced — none of this chat's ${u.requests} request${u.requests === 1 ? "" : "s"} named a price`;
      if (covered()) return `Spend: ${usd(Number(listTotal()))} at list price · covered by ${planWords()}, you paid $0.00`;
      return `Spend: ${usd(total())} this session${t.runs ? `, ${usd(Number(t.usd) || 0)} of it its teams'` : ""}${u && listDiffers(total(), listTotal()) ? ` · ${usd(Number(listTotal()))} at list price` : ""}`;
    },
    panel,
    repaint: () => painter?.(),
  };
}
