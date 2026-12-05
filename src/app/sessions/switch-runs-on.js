// @ts-check
// What a chat's turn runs on, read off its settings as the turn's start reads them (sessions/service.js), for the
// switch a change of its model or effort makes while the turn runs (the owner's of 12-05: "i should be able to switch
// models and efforts in a running turn"; core/switch-kind.js weighs the two sides). The model as the parse stage reads
// it, its upstream and coding agent as the routes land it, and its level, speed, tier and window as the turn sends
// them, so a change back to what the turn runs on is no switch at all.

import { namesAgentUpstream } from "../../core/schema.js";
import { agentKey } from "../../core/catalogues.js";
import { readModelName, turnModelName } from "../../core/model-caps.js";
import { upstreamOfModel, upstreamsOffProblem } from "../engine.js";
import { parseAgentModel } from "../agent/turn.js";

/**
 * The knobs whose change, while a turn runs, is a switch the turn may follow: the model, its level, speed, tier and
 * window. Any other change of the chat's settings reaches its next turn.
 */
export const SWITCH_KNOBS = Object.freeze(["model.name", "model.effort", "model.fast", "model.flex", "model.window"]);

/**
 * The chat's model as its turn names it: its own, else the chain's (a chat opened from another client's chain has no
 * document of its own yet).
 * @param {any} eff  the chat's effective document @param {string | null | undefined} [fallback]  the chain's model
 */
export const modelNameOf = (eff, fallback = null) => String(eff?.model?.name || fallback || "").trim();

/**
 * The switch knobs as the chat's settings say them now, for telling a change of them from any other write.
 * @param {any} eff @param {string | null | undefined} [fallback]
 * @returns {string}
 */
export function switchKnobsOf(eff, fallback = null) {
  const m = eff?.model || {};
  return JSON.stringify([modelNameOf(eff, fallback), m.effort ?? null, m.fast === true, m.flex === true, Number(m.window) || null]);
}

/**
 * What a turn on the chat's settings runs on, and the name it sends (`name`, as the turn's start renders it:
 * model-caps.js `turnModelName`). Null where the chat names no model. `problem`: why no turn could run on it now (no
 * route takes it, or every upstream its route lands on is off), in words; null where one can.
 * @param {any} cfg @param {any} eff  the chat's effective document @param {string | null | undefined} [fallback]  the chain's model
 * @returns {{ runsOn: import("../../core/switch-kind.js").RunsOn, name: string, problem: string | null } | null}
 */
export function runsOnOf(cfg, eff, fallback = null) {
  const named = modelNameOf(eff, fallback);
  if (!named) return null;
  const inner = parseAgentModel(named)?.model || named;
  const upstream = upstreamOfModel(cfg, inner);
  // A coding agent's login switched off is that agent's still: its `problem` says it is off.
  const up = upstream ? (cfg?.upstreams || []).find((/** @type {any} */ u) => u?.id === upstream) || null : null;
  const agent = namesAgentUpstream(cfg, upstream);
  // The level, speed and tier as the turn's name carries them; the model itself as the chat names it, so a config whose
  // effort suffix stays on the routed name (rules.effort.stripSuffix off) never reads a level's change as another model.
  const sent = readModelName(cfg, turnModelName(cfg, eff, inner));
  const problem = !upstream ? `no route takes the model "${inner}"` : upstreamsOffProblem(cfg, inner);
  return {
    runsOn: {
      upstream,
      agent,
      agentKey: agent ? agentKey(up) : null,
      base: readModelName(cfg, inner).base,
      effort: sent.suffixEffort ?? null,
      fast: sent.suffixFast === true,
      flex: sent.suffixFlex === true,
      window: Number(eff?.model?.window) || null,
    },
    name: turnModelName(cfg, eff, named),
    problem: problem || null,
  };
}
