// @ts-check
// Where each model goes, as Settings' search and `filament routes` read it (HarnessV4_Settings_Plan HS-5): every model
// you can pick, across providers and coding agents, with the provider it goes to first and the route that catches it;
// and the routes written by hand (Settings › All settings, as text), each in words, the providers it tries next among
// them.
import { buildFamilies } from "../core/model-families.js";
import { findRoute, isExactMatch, renderUpstreamModel } from "../core/routing.js";
import { prefixRouteOf } from "../core/providers.js";
import { isAgentUpstream } from "../core/schema.js";
import { leftOutOf } from "../core/shown-models.js";

/** How a route chooses among its first provider and its fallbacks, in words. @type {Record<string, string>} */
const STRATEGY_WORDS = Object.freeze({
  round_robin: "taking turns",
  random: "at random",
  least_latency: "the fastest lately first",
  least_cost: "the cheapest first",
  quota_aware: "the one with the most quota left first",
});

/** @param {any} cfg @param {string} id */
const upOf = (cfg, id) => (cfg?.upstreams || []).find((/** @type {any} */ u) => u.id === id) || null;
/** An upstream's name as the pages say it. @param {any} cfg @param {string} id */
const upName = (cfg, id) => {
  const u = upOf(cfg, id);
  return u ? String(u.name || u.id) : `${id} (gone)`;
};
/** How many rule overrides a rules object sets. @param {any} v @returns {number} */
const leaves = (v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.values(v).reduce((n, x) => n + leaves(x), 0) : v === undefined ? 0 : 1);

/**
 * A route in words: which names it catches, where it sends them and as what, then the providers it tries next, how they
 * are chosen, its format, its rule overrides, and whether it is off.
 * @param {any} cfg @param {any} r
 */
export function routeWords(cfg, r) {
  const m = String(r?.match || "");
  const which = m === "*" ? "Every other name goes" : m.startsWith("re:") ? `Names matching ${m.slice(3)} go` : m.includes("*") ? `Names like ${m} go` : `The name ${m} goes`;
  const tpl = String(r?.upstreamModel || "{model}");
  const parts = [`${which} to ${upName(cfg, r?.upstream)} ${tpl === "{model}" ? "as asked" : `as ${tpl}`}`];
  const fb = Array.isArray(r?.fallbacks) ? r.fallbacks : [];
  if (fb.length) parts.push(`then ${fb.map((/** @type {any} */ f) => upName(cfg, f?.upstream)).join(", then ")}`);
  const s = String(r?.strategy || "in_order");
  if (fb.length && s !== "in_order") parts.push(`chosen ${STRATEGY_WORDS[s] || s}`);
  if (r?.format && r.format !== "auto") parts.push(`${r.format === "anthropic" ? "Anthropic's" : "OpenAI's"} format only`);
  const n = leaves(r?.rules || {});
  if (n) parts.push(`${n} rule override${n === 1 ? "" : "s"}`);
  if (r?.enabled === false) parts.push("switched off");
  return parts.join("; ");
}

/**
 * The view.
 * @param {any} cfg  the configuration as kept: its routes, and what each provider hides
 * @param {any} base  the configuration the catalogue was read from: a coding agent's names merged into its list, and
 *   nothing hidden, so a model out of the picker has its row too
 * @param {{ models: any[], upstreams: Record<string, any> }} all  `aggregateModels` over `base`
 */
export function modelRoutesView(cfg, base, all) {
  const rowOf = new Map((all.models || []).map((m) => [m.id, m]));
  const models = buildFamilies(base, all.models || [])
    .filter((f) => f.kind !== "other")
    .map((f) => {
      const up = upOf(cfg, f.upstream);
      const leftOut = leftOutOf(up);
      const lead = (f.members.find((x) => !x.effort && !x.speed && !x.thinking && !x.window) || f.members[0]).id;
      const route = findRoute(cfg, lead);
      return {
        id: f.id,
        lead,
        label: f.label || null,
        upstream: { id: f.upstream, name: upName(cfg, f.upstream), agent: isAgentUpstream(up), enabled: !!up && up.enabled !== false },
        members: f.members.map((x) => {
          const r = rowOf.get(x.id);
          const name = String(r?.upstreamModel ?? x.id);
          // a name an exact route makes is always offered; the provider's list speaks for the rest
          return { id: x.id, name, hidden: r?.source !== "route" && !!leftOut(name) };
        }),
        sent: route ? renderUpstreamModel(route.upstreamModel, lead, route.captures) || lead : String(rowOf.get(lead)?.upstreamModel ?? lead),
        route: route ? { match: String(route.match), exact: isExactMatch(route.match), words: routeWords(cfg, route) } : null,
      };
    });
  return {
    failover: cfg.rules?.resilience?.failover === true,
    models,
    routes: (cfg.routes || [])
      .filter((/** @type {any} */ r) => prefixRouteOf(cfg, r.upstream) !== r)
      .map((/** @type {any} */ r) => ({ match: String(r.match || ""), upstream: String(r.upstream || ""), enabled: r.enabled !== false, words: routeWords(cfg, r) })),
  };
}
