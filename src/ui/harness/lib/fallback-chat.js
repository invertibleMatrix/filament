// @ts-check
// One chat's place in the Fallback order, pure, for the page (composer/model.js, account-order.js, fallback-pin.js) and
// the phone's app: where it runs now and where its next turn goes (`whereNext`, `whereWords`), the menu "This chat runs
// on" as rows (`pinMenu`) and what a press there does (`pinTo`), and what such a change writes (`orderPatch`).
import { fitLevel } from "./families.js";
import { leftWords, ordersOf, rowNames, sameRow, usageOf, waitsFor } from "./fallback-words.js";
import { carried } from "./tuning.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("../../lib/accounts.js").AccountOrder} AccountOrder */
/** @typedef {{ upstream: string, model?: string | null, effort?: string | null, window?: number | null }} Row */
/** The one row a chat is set to run on alone. @typedef {{ upstream: string, model: string, effort?: string | null, window?: number | null }} Target */
/** Asks the server. @typedef {(path: string, o?: { method?: string, body?: any }) => Promise<any>} Call */
/** What rows are named from. @typedef {{ accounts: readonly AgentRow[], models: readonly any[], families: readonly any[] }} Book */
/**
 * A chat's place in the order: the coding agent whose logins it walks (`automatic`), whether it is on the order at all
 * (`onOrder`) and on which preset, and the model and login it runs on. `save` puts it on the order, or on one row alone.
 * @typedef {{ automatic?: string | null, recovery?: boolean, session?: string, model: string,
 *   effort?: string | null, codexSpeed?: string | null, onOrder?: boolean, upstream?: string, preset?: string | null, presetName?: string,
 *   save: (automatic: string | null, recovery: boolean, policy: AccountOrder | null, target?: Target, preset?: string | null) => Promise<boolean> }} AccountChoice
 */

/** What the server says a chat on this order would run on. @param {AgentRow} row @param {AccountChoice} choice @param {AccountOrder | null} was @param {Call} call */
export function previewAccounts(row, choice, was, call) {
  const { session, model, effort, codexSpeed, preset } = choice;
  // The accounts carry their place in the default order alone: a preset is previewed as it stands.
  return call(`/account-priorities/${encodeURIComponent(row.agent)}/preview`, {
    method: "POST", body: session ? { session, model, preset: preset || null, ...(!preset && { was }) } : { model, effort, codexSpeed, ...(preset ? { preset } : { was }) },
  });
}

/**
 * Where a chat on the order runs now and where its next turn would go, by the preview its send uses. `stays`: the next
 * turn runs where the last did, and `to` is the row after it; else `to` is where it goes, null with nowhere left.
 * @param {readonly AgentRow[]} group @param {AccountChoice} choice @param {Call} call @param {boolean} [each]  with how every row would take the chat over
 * @returns {Promise<{ now: Row | null, to: Row | null, stays: boolean, view: any } | null>}
 */
export async function whereNext(group, choice, call, each = false) {
  const view = choice.session ? await call(`/sessions/${encodeURIComponent(choice.session)}/fallback${each ? "?each=1" : ""}`) : null;
  if (view?.current) {
    const stays = view.kind === "stay";
    return { now: view.current, stays, view, to: stays ? view.rows.find((/** @type {any} */ r) => !r.reason && !r.unknown && !sameRow(r, view.current)) || null : view.row };
  }
  const account = group.find((r) => r.agent === choice.automatic && (choice.preset || r.priority?.policy));
  if (!account) return null;
  const result = await previewAccounts(account, choice, account.priority?.policy || null, call);
  if (result.error) throw new Error(result.error);
  const row = (/** @type {string | null | undefined} */ id) => (id ? { upstream: id, model: null } : null);
  const next = result.chosen?.upstream;
  const now = result.current || next;
  return { now: row(now), stays: !!next && next === now, to: row(next === now ? result.backup : next), view: result };
}

/** Words with those that stand out marked (`b`). @typedef {(string | { b: string })[]} Marked */

/**
 * "Now **Work** · 38% left of 5-hour · next **Personal**"; by the order's rows (`order`) where a chat has not run on it yet.
 * @param {Awaited<ReturnType<typeof whereNext>>} where @param {readonly any[]} order @param {Book} book @param {number} now @returns {Marked}
 */
export function whereWords(where, order, book, now) {
  const names = rowNames({ ...book, rows: where?.now ? where.view?.rows || [where.now, where.to].filter(Boolean) : order });
  const b = (/** @type {any} */ row) => ({ b: names.short(row) });
  if (!where?.now) {
    const next = order.find((r) => r.model && !r.reason);
    return next ? ["Out of room, next ", b(next)] : [order.length ? "Nothing in the order can run now" : "The order is empty: add a fallback."];
  }
  if (where.stays) {
    const left = leftWords(names.login(where.now.upstream), now);
    return ["Now ", b(where.now), left ? ` · ${left}` : "", ...(where.to ? [" · next ", b(where.to)] : [" · nothing after it"])];
  }
  return where.to ? [b(where.now), " is out of room · next turn on ", b(where.to)] : ["Nothing in the order has room"];
}

/** The same for a chat that stays on one login: "Stays on **Work** · 38% left of 5-hour". @param {AccountChoice} choice @param {Book} book @param {number} now @returns {Marked} */
export function aloneWords(choice, book, now) {
  const own = { upstream: choice.upstream || "", model: null };
  const names = rowNames({ ...book, rows: [own] });
  const left = leftWords(names.login(own.upstream), now);
  return ["Stays on ", { b: names.full(own) }, left ? ` · ${left}` : ""];
}

/** What the chip of a chat's fallback says: the order it is on, or the one login. @param {AccountChoice} choice @param {Book} book */
export const orderName = (choice, book) => {
  const own = { upstream: choice.upstream || "", model: null };
  return choice.onOrder ? choice.presetName || "Fallback order" : `Only ${rowNames({ ...book, rows: [own] }).short(own)}`;
};

/**
 * The row as a chat set to it alone runs it: its own model, else the chat's as that login names it. Null where the
 * login does not offer it.
 * @param {Row} row @param {AccountChoice} choice @param {readonly any[]} models @param {ReturnType<typeof rowNames>} names
 * @returns {(Row & { model: string }) | null}
 */
export function pinned(row, choice, models, names) {
  if (row.model) return { ...row, model: row.model };
  const here = models.find((x) => x.id === choice.model?.replace(/^agent\//, ""));
  if (row.upstream === here?.upstream || row.upstream === choice.upstream) return { ...row, model: choice.model };
  if (!here || !names.login(here.upstream)?.agent || names.login(here.upstream)?.agent !== names.login(row.upstream)?.agent) return null;
  const sent = (/** @type {any} */ x) => x.upstreamModel || x.id.slice(x.id.indexOf("/") + 1);
  const same = models.find((x) => x.upstream === row.upstream && sent(x) === sent(here));
  return same ? { ...row, model: same.id } : null;
}

/**
 * The menu "This chat runs on": the orders a chat can be on, each with what could stop it, then each row of the one it is
 * on alone. `off`: why a row cannot be picked, "" where it can.
 * @param {any} view  GET /fallback-order @param {Awaited<ReturnType<typeof whereNext>>} where @param {AccountChoice} choice @param {Book} book @param {number} now
 */
export function pinMenu(view, where, choice, book, now) {
  const orders = ordersOf(view);
  const on1 = orders.find((x) => x.id === (choice.preset || null)) || orders[0];
  const names = rowNames({ ...book, rows: on1.order.rows });
  /** @type {Row[]} */
  const rows = on1.order.rows.slice();
  const own = { upstream: choice.upstream || "", model: choice.model };
  const isOwn = (/** @type {Row} */ r) => r.upstream === own.upstream && (!r.model || r.model === own.model);
  if (choice.upstream && !rows.some(isOwn)) rows.unshift({ upstream: own.upstream, model: names.login(own.upstream) ? null : own.model });
  const at = choice.onOrder && where?.now;
  return {
    orders: orders.map((of) => {
      const its = rowNames({ ...book, rows: of.order.rows });
      const any = of.order.rows.length > 0;
      return { of, name: of.name, chain: its.chain() || "Empty: add a fallback first.", waits: any ? waitsFor(of, its, now) : null,
        on: !!choice.onOrder && of === on1, off: !!of.id && !any, here: at && of === on1 ? `On ${names.short(at)}` : null };
    }),
    alone: rows.map((row) => {
      const login = names.login(row.upstream);
      const used = usageOf(login, now);
      const off = on1.rows.find((x) => sameRow(x, row))?.reason || (!pinned(row, choice, book.models, names) ? "This login does not offer the chat's model." : login?.off ? "Turned off" : "");
      const plan = used && [used.share == null ? used.words : `${used.words} used`, used.resets].filter(Boolean).join(" · ");
      return { of: on1, row, maker: names.maker(row), name: `Only ${names.full(row)}`, on: !choice.onOrder && isOwn(row), off,
        sub: off || (login ? [names.runs(row), plan] : ["API key", names.runs(row), "billed per call"]).filter(Boolean).join(" · ") };
    }),
  };
}

/**
 * Puts a chat on an order, or on one row of it alone (`row`), after the order was read again: refused in words where it
 * changed since. Returns what to say of it.
 * @param {ReturnType<typeof ordersOf>[number]} of @param {Row | null} row @param {AccountChoice} choice @param {Book} book @param {Call} call @returns {Promise<string>}
 */
export async function pinTo(of, row, choice, book, call) {
  const { order } = of;
  const names = rowNames({ ...book, rows: order.rows });
  const latest = ordersOf(await call("/fallback-order")).find((x) => x.id === of.id)?.order;
  if (JSON.stringify(latest) !== JSON.stringify(order)) throw new Error("The order changed. Open this menu again.");
  const agent = book.accounts.find((a) => a.agent === choice.automatic && (of.id || a.priority?.policy));
  const policy = agent?.priority?.policy || null;
  if (!row && agent && !order.rows.some((/** @type {Row} */ r) => r.model)) {
    const checked = await previewAccounts(agent, { ...choice, preset: of.id }, policy, call);
    if (checked.error) throw new Error(checked.error);
  }
  const target = row && pinned(row, choice, book.models, names);
  if (row && !target) throw new Error("This login does not offer the chat's model.");
  if (!await choice.save(row ? null : choice.automatic || "order", !row && !!choice.recovery, policy, target || undefined, of.id))
    throw new Error("The chat or its model changed. Open this menu again.");
  return row ? `This chat runs on ${names.full(row)} alone` : of.id ? `This chat falls back by ${of.name}` : `This chat uses the ${of.name}`;
}

/**
 * The tuning a row's model is taken with, as one picked by hand is: the chat's own as far as that model has it, but for
 * what the row names. @param {import("./families.js").Family} f @param {import("./families.js").Tuning} before @param {Target} target
 */
export const rowTuning = (f, before, target) => ({
  ...carried(f, before),
  ...(target.effort && f.effort && { effort: target.effort === "model" ? null : fitLevel(f.effort.levels, target.effort) }),
  ...(target.window && { window: target.window }),
});

/**
 * What a chat's place in the order writes: on the order (`agent`), by the preset `to` where it names one, or off it.
 * `had`: the preset it is on; `model`: what else of its model section changes with it.
 * @param {{ agent: string | null, to: string | null, had: string | null, model?: Record<string, any> | null }} o
 * @returns {{ patch: { model: Record<string, any> }, unset?: string[] }}
 */
export function orderPatch({ agent, to, had, model }) {
  const unset = [...(agent ? [] : ["model.accountRecovery"]), ...(had && !(agent && to) ? ["model.fallbackPreset"] : [])];
  return { patch: { model: { fallbackOrder: !!agent, ...(agent && to && to !== had && { fallbackPreset: to }), ...model } }, ...(unset.length && { unset }) };
}
