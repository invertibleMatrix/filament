// @ts-check
import { accountChoices } from "../../core/account-priority.js";
import { bounds, planStop } from "../../core/agent-limits.js";
import { agentKey } from "../../core/catalogues.js";
import { fallbackRows, isLogin, onPreset, paidUseBlock, walkFallback } from "../../core/fallback-order.js";
import { placeOfName, readModelName } from "../../core/model-caps.js";
import { effortOf, familyOf } from "../../core/model-choice.js";
import { isAgentUpstream, isMachineUpstream } from "../../core/schema.js";
import { localEndpoint, PAYMENT_REQUIRED } from "../../services/account-payments.js";
import { agentTurnModel } from "../engine.js";

/** @typedef {import("../../core/fallback-order.js").FallbackChoice} Choice
 * @typedef {import("../../core/account-priority.js").AccountBook} Book
 */

const inner = (name) => name.replace(/^agent\//, "");

/**
 * What a chat runs at on a row that names another model: the row's own effort and window, else the chat's own effort,
 * as near as that model takes it — a chat at Extra high stays there —, and its own window, thinking and Codex speed
 * where that model has them. A row that keeps the chat's model runs at all of it as it stands.
 * @param {import("../../core/fallback-order.js").FallbackRow} row @param {any} own  the chat's own model settings
 * @param {Pick<Book, "cfg" | "families">} book
 * @returns {{ effort: string | null, window?: number, thinking?: { budget: number }, codexSpeed?: string }}
 */
export function tuningOn(row, own, book) {
  const name = inner(String(row.model));
  const family = familyOf(name, book.families, book.cfg);
  const want = row.effort === "model" ? null : row.effort ?? own.effort ?? readModelName(book.cfg, inner(own.name)).suffixEffort ?? null;
  const { via } = family?.effort || {};
  // An id that spells its level keeps it. Where no list says what a model takes, the row's own level goes as asked, which
  // its provider's rules fit; the chat's goes only to a model no list has.
  const effort = via === "name" ? null : via && want ? effortOf(name, want, book).level : family && row.effort == null ? null : want;
  const budget = Number(own.thinking?.budget) || 0;
  const { codexSpeed: speed } = own;
  const at = family?.window?.via === "setting" ? family.window : null;
  const wide = [row.window, own.window].map(Number).find((n) => (family ? at?.options.includes(n) : n === row.window));
  return {
    effort,
    ...(wide && wide !== at?.standard && { window: wide }),
    ...(budget && family?.thinking?.via === "setting" && { thinking: { budget } }),
    ...((speed === "standard" || (speed === "fast" && family?.codexSpeed?.fast)) && family?.codexSpeed?.supported && { codexSpeed: speed }),
  };
}

/** @param {any} cfg @param {import("../../core/fallback-order.js").FallbackRow} row */
export function rowProblem(cfg, row) {
  if (!row.model) return null;
  const place = placeOfName(cfg, inner(row.model));
  if (!place?.up || place.up.id !== row.upstream || isMachineUpstream(place.up)) return "This model no longer leads to this connection.";
  if (isAgentUpstream(place.up)) {
    const to = agentTurnModel(cfg, row.model);
    if (!isLogin(cfg, row.upstream) || !to || to.resume || to.mode) return "Choose an agent login and a model without a session or mode override.";
  }
  return null;
}

/** @param {{ read: () => Book, wall: (id: string, sent: string) => { why: string, until: number | null, spent?: boolean } | null,
 *   lastSuccess?: (id: string) => number, fresh?: (ids: string[]) => Promise<any>, refresh?: (id: string) => Promise<any> }} deps */
export function createFallback({ read, wall, fresh, refresh, lastSuccess }) {
  /** `own`: the chat's own model settings, which it goes back to; `model`, those it runs on now. @param {{ model: any, own?: any, marker?: any, unattended?: boolean, previous?: string | null }} input */
  const inspect = ({ model, own: pick = model, marker, unattended, previous }) => {
    const book = read();
    const { cfg } = book;
    const preset = model.fallbackPreset;
    const ordered = onPreset(cfg, preset);
    const order = ordered.sessions?.fallbackOrder;
    const rows = fallbackRows(ordered);
    const check = new Set();
    const place = placeOfName(cfg, inner(pick.name));
    const agent = isAgentUpstream(place?.up) ? agentKey(place?.up) : null;
    const primary = place?.route?.upstream || "";
    // The chat's own login first, as the account level walks them (core/account-priority.js `orderOf`).
    const logins = agent ? [primary, ...rows.filter((r) => !r.model && r.upstream !== primary && isLogin(cfg, r.upstream, agent)).map((r) => r.upstream)] : [];
    const cache = new Map();
    // Inspect billing independently of the grant so the order can offer a payment question only for a usable row.
    const loginChoices = (name, effort, speed, ids) => {
      const key = JSON.stringify([name, effort, speed, ids]);
      if (!cache.has(key)) {
        const automatic = agentKey(placeOfName(cfg, inner(name))?.up);
        const result = accountChoices({ model: inner(name), automatic, order: ids, preset, effort, codexSpeed: speed },
          { ...book, payments: { problem: () => null } });
        cache.set(key, result?.rows || []);
      }
      return cache.get(key);
    };
    /** @param {Choice} row @param {boolean} [own] @returns {Choice} */
    function weigh(row, own = false) {
      const { upstream: id } = row;
      const name = row.model || pick.name;
      const dest = placeOfName(cfg, inner(name));
      const login = !row.model;
      const reason = login ? (!logins.includes(id) ? "This login cannot run the chat’s model." : null) : rowProblem(cfg, row);
      if (reason || !dest?.up) return { ...row, reason: reason || "This model is unavailable." };
      const runs = login ? pick : tuningOn(row, pick, book);
      if (!login) row = { ...row, runs };
      const block = wall(id, dest.sent);
      if (block) return { ...row, reason: block.why, until: block.until, ...(block.spent && { spent: true }) };
      let billing = "metered";
      let at;
      if (isAgentUpstream(dest.up)) {
        const choices = loginChoices(name, runs.effort, runs.codexSpeed ?? null, login ? logins : [id]);
        const choice = choices.find((r) => r.upstream === id);
        const account = book.account(id);
        const stop = planStop(account, dest.sent);
        if (choice?.refresh) check.add(id);
        if (!choice || choice.reason) return { ...row, reason: choice?.reason || "Check this login.",
          unknown: !stop && !!(choice?.refresh || !choice || choice.billing === null), until: stop?.freeAt ?? null, ...(stop && { spent: true }) };
        billing = choice.billing;
        const times = (account?.windows || []).filter((w) => bounds(w, dest.sent)).map((w) => w.at);
        at = times.length ? Math.min(...times) : account?.identityAt;
      } else {
        const problem = book.problem(inner(name), id, dest.sent);
        if (problem) return { ...row, reason: problem };
        if (own || localEndpoint(dest.up)) return { ...row, at: lastSuccess?.(id) || 0 };
      }
      if (billing === "plan") return { ...row, at };
      const skip = paidUseBlock(ordered, id);
      const why = skip || book.payments?.problem(id, billing);
      return { ...row, at, paid: true, allowed: !!book.payments && !why,
        reason: skip || (why && why !== PAYMENT_REQUIRED ? why : null) };
    }
    const first = (id) => weigh({ upstream: id, model: agent ? null : pick.name }, true);
    const main = first(primary);
    const own = previous && logins.includes(previous) ? first(previous) : main;
    const marked = marker?.row;
    const current = marked ? rows.some((r) => r.upstream === marked.upstream && r.model === marked.model)
      ? weigh(marked) : { ...marked, reason: "This row was removed from the order." } : own;
    const choices = rows.map((r) => weigh(r));
    const back = marker ? main : null;
    const decision = walkFallback({ current, rows: choices.filter((r) => !(r.upstream === current.upstream && r.model === current.model)),
      back, since: marker?.at, lifted: !agent && !!marker && !back?.reason, bounced: marker?.bounced,
      then: order?.then, goBack: order?.goBack, unattended });
    return { ...decision, current, rows: choices, home: { upstream: main.upstream, until: main.until ?? null }, check };
  };
  return {
    inspect,
    async choose(input) {
      if (fresh) {
        const { cfg } = read();
        const rows = fallbackRows(onPreset(cfg, input.model.fallbackPreset));
        const first = placeOfName(cfg, inner((input.own || input.model).name))?.up;
        const ids = new Set(rows.map(r => r.upstream).filter(id => isLogin(cfg, id)));
        if (isAgentUpstream(first)) ids.add(first.id);
        if (ids.size) await fresh([...ids]);
      }
      const view = inspect(input);
      if (!refresh || !view.check.size) return view;
      await Promise.all([...view.check].map((id) => refresh(id)));
      return inspect(input);
    },
  };
}
