// @ts-check
// The admin API's slots (team_v2_plan TV2-D8, D9): how many agents run on each model at once across Filament
// (`agentLoop.subagents.slots`, core/slots.js; no list of models of Filament's own since the owner's word of 11-05: a
// chat's own, else its main agent's model), and who holds them now. A write is a `config` operation, like the
// dashboard's other saves.
import { sendJson } from "../../app/pipeline/respond.js";
import { guard } from "./guard.js";
import { SLOTS_MOST, slotKey, slotOf, slotsOf, slotsProblem, withSlot } from "../../core/slots.js";

/** What a model's slots' write takes. */
const SLOTS_BODY = `a JSON object is required: { upstream, model, n } — a source's id and the model's name as it receives it — or { name, n }, a model as Filament lists it; n from 1 to ${SLOTS_MOST}, or null for no limit`;

/** A body that is a JSON object, else null. @param {any} r */
const objectBody = async (r) => {
  const b = await r.json();
  return b && typeof b === "object" && !Array.isArray(b) ? b : null;
};

/** The models an orchestrator names for its workers: its list, and its rows for each worker. @param {any} card @returns {string[]} */
const workerModelsOf = (card) => [...(card?.workers?.models || []), ...Object.values(card?.workers?.byCard || {}).flatMap((rows) => (Array.isArray(rows) ? rows.map((/** @type {any} */ r) => r?.model) : []))].filter((m) => typeof m === "string" && m);

/**
 * @param {any} a  the admin context
 * @returns {import("../router.js").RouteRow[]}
 */
export function slotRoutes(a) {
  const { config, ops } = a;
  /** A source's name as the Upstreams page shows it. @param {any} cfg @param {string} id */
  const sourceName = (cfg, id) => String((cfg.upstreams || []).find((/** @type {any} */ u) => u.id === id)?.name || id);
  /** A chat's name, as the left bar says it. @param {string} chainId */
  const chatName = (chainId) => {
    const c = a.memory?.archive?.chainHead(chainId);
    return String(c?.title || c?.preview || "a chat").slice(0, 80);
  };
  /**
   * How many agents run on each model at once (team_v2_plan §5.7): a row for every model at a source that has a number
   * set, that an orchestrator names for its workers, that an agent runs on now or that its provider holds lower — its
   * number, what it lends now and why less, who holds its slots and who waits for one.
   */
  const slotsView = async () => {
    const cfg = config.get();
    const set = slotsOf(cfg.agentLoop?.subagents?.slots);
    const use = a.subagents.slotUse();
    /** @type {Map<string, { upstream: string, model: string, name: string }>} */
    const rows = new Map();
    /** @param {string} upstream @param {string} model @param {string} name */
    const add = (upstream, model, name) => {
      const k = slotKey(upstream, model);
      if (!rows.has(k)) rows.set(k, { upstream, model, name });
    };
    /** @param {string} name */
    const named = (name) => {
      const at = name ? a.subagentModelFacts(name)?.at : null;
      if (at) add(at.upstream, at.model, name);
    };
    for (const r of set) add(r.upstream, r.model, r.model);
    for (const c of a.agentCards?.list?.() || []) if (c.meta) for (const m of workerModelsOf(c)) named(m);
    for (const list of use.values()) for (const u of list) named(u.model);
    // Each model a provider holds lower now, as it learned it: its row under its provider says so.
    for (const [id, h] of Object.entries(a.health?.snapshot?.() || {})) for (const c of /** @type {any} */ (h)?.ceilings || []) add(id, c.model, c.model);
    return {
      // No row: no limit (the owner's word of 11-05); a cap with none crosses as null.
      default: null,
      most: SLOTS_MOST,
      rows: [...rows.entries()].map(([k, r]) => {
        const held = use.get(k) || [];
        // A 429's alone: a requests limit its headers state is a minute's, no agents' (the review of 11-05).
        const seen = a.health?.learnedCeiling?.(r.upstream, r.model) || null;
        const s = slotOf(set, r, { seen, running: held.filter((u) => !u.waiting).length });
        /** @type {Map<string, { chainId: string, chat: string, running: number, waiting: number }>} */
        const whom = new Map();
        for (const u of held) {
          const w = whom.get(u.chainId) || { chainId: u.chainId, chat: chatName(u.chainId), running: 0, waiting: 0 };
          if (u.waiting) w.waiting++;
          else w.running++;
          whom.set(u.chainId, w);
        }
        return { upstream: r.upstream, source: sourceName(cfg, r.upstream), model: r.model, name: r.name, set: s.set, cap: Number.isFinite(s.cap) ? s.cap : null, lowered: s.lowered, running: s.running, waiting: held.filter((u) => u.waiting).length, whom: [...whom.values()] };
      }),
    };
  };
  return [
    [
      // How many agents run on each model at once across Filament (team_v2_plan TV2-D8, D9), and who holds them now.
      "GET",
      "/subagents/slots",
      guard(async (r) => sendJson(r.res, 200, await slotsView())),
    ],
    [
      // One model's number at one source set, or taken away (`n` null: no limit). A model named as Filament lists it
      // (`name`) is read where it lands. A worker waiting for a slot may start at once.
      "PUT",
      "/subagents/slots",
      guard(async (r) => {
        const b = await objectBody(r);
        if (!b || !Object.hasOwn(b, "n")) return sendJson(r.res, 400, { error: SLOTS_BODY });
        const n = b.n;
        if (n !== null && (!Number.isInteger(n) || n < 1 || n > SLOTS_MOST)) return sendJson(r.res, 400, { error: `"n" must be a whole number from 1 to ${SLOTS_MOST}, or null for no limit` });
        const at = typeof b.name === "string" && b.name.trim()
          ? a.subagentModelFacts(b.name.trim())?.at || null
          : typeof b.upstream === "string" && b.upstream.trim() && typeof b.model === "string" && b.model.trim()
            ? { upstream: b.upstream.trim(), model: b.model.trim() }
            : null;
        if (!at) return sendJson(r.res, 400, { error: typeof b.name === "string" ? `"${b.name}" reaches no model: no route leads anywhere for it` : SLOTS_BODY });
        const next = structuredClone(config.get());
        const slots = withSlot(slotsOf(next.agentLoop?.subagents?.slots), at.upstream, at.model, n);
        // A list its check would refuse is never kept: read back as none, it would take every model's limit away.
        const bad = slotsProblem(slots);
        if (bad) return sendJson(r.res, 400, { error: bad.startsWith("holds at most") ? `Not kept: a list of limits ${bad} — take a model's limit away first` : `Not kept: the list of limits ${bad}` });
        next.agentLoop = { ...next.agentLoop, subagents: { ...next.agentLoop?.subagents, slots } };
        config.set(next);
        config.save();
        ops.record("config", `${at.model} at ${sourceName(next, at.upstream)} ${n == null ? "runs agents with no limit" : `runs ${n} agent${n === 1 ? "" : "s"} at once`}`, { sub: "subagents-slots", detail: { upstream: at.upstream, model: at.model, n } });
        a.subagents.pumpSlots();
        return sendJson(r.res, 200, { ok: true, ...(await slotsView()) });
      }),
    ],
  ];
}
