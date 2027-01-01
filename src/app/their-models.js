// @ts-check
// This machine's models as another machine's agents read them: the ones a chat of theirs can run on (`agentsModels`,
// GET /models), and, before they start a thread here, which one a model named as a person says it runs as, at the
// provider and effort asked — or why it cannot (`theirChoice`, GET /models/choice).
import { heldGrant } from "../services/devices.js";
import { findUpstream } from "../core/routing.js";
import { isAgentUpstream, isMachineUpstream, EFFORT_LEVELS } from "../core/schema.js";
import { LIST_HINT, chatEffortOf, chooseModel, effortOf, providerWords, subagentProblem } from "../core/model-choice.js";

/** @typedef {import("../core/model-choice.js").Book} Book */

/**
 * Whether the models an upstream serves here are another machine's agents' to run on: never a third machine's, which
 * that machine lends to this one alone (the m-upstream hunt's), and a coding agent's only while their device may use the
 * coding agents here (`codingAgents`, or Full control). @param {any} cfg @param {any} device  their device as it stands
 */
export const servedTo = (cfg, device) => {
  const coders = heldGrant(device, "codingAgents");
  return (/** @type {string} */ upstream) => {
    const u = findUpstream(cfg, upstream);
    return !isMachineUpstream(u) && (coders || !isAgentUpstream(u));
  };
};

/**
 * The models another machine's agents' device reads here: those that answer, by name and label — a model listed beyond
 * what they may use would refuse their chat on it (acp-turn.js). `families`, for another of the person's own machines
 * or one under Full control, adds who serves each and the efforts it takes: nobody else is told which providers the
 * person keeps.
 * @param {any[]} models @param {any} cfg @param {any} device  their device as it stands
 * @param {Book["families"] | null} [families]
 */
export function agentsModels(models, cfg, device, families = null) {
  const served = servedTo(cfg, device);
  /** @type {Map<string, Book["families"][number]>} */
  const familyOfMember = new Map();
  for (const f of families || []) for (const m of f.members) familyOfMember.set(m.id, f);
  return models
    .filter((m) => m.answers && served(m.upstream))
    .map((m) => {
      const levels = familyOfMember.get(m.id)?.effort?.levels.filter((l) => l !== "none") ?? [];
      return { id: m.id, ...(m.label ? { label: m.label } : {}), ...(families ? { provider: providerWords(cfg, m.upstream), ...(levels.length ? { efforts: levels } : {}) } : {}), answers: true };
    });
}

/**
 * Which of this machine's models a thread of theirs would run on, its name, provider and effort as a person says them,
 * read as a launch here reads them (model-choice.js) among the models they may run on. → its name here, the `effort`
 * its chat is set to (null where its name spells it, or it takes none) and the `level` it thinks at; else why not, in
 * words. `tells`: whether their device is told who serves what (`agentsModels`); one that is not names a model whole.
 * @param {{ model?: string | null, provider?: string | null, effort?: string | null, asked?: boolean }} ask
 *   `asked` false: an effort their chat hands on, which a level the model's name spells stands over
 * @param {Book} book @param {any} device @param {boolean} tells
 * @returns {{ ok: true, model: string, effort: string | null, level: string | null, provider?: string, note?: string } | { ok: false, why: string }}
 */
export function theirChoice(ask, book, device, tells) {
  const served = servedTo(book.cfg, device);
  const families = book.families.filter((f) => served(f.upstream));
  const model = String(ask.model ?? "").trim();
  const provider = String(ask.provider ?? "").trim();
  const whole = families.find((f) => f.members.some((m) => m.id === model));
  if (!tells && provider) return { ok: false, why: "this Filament tells your agents no provider's name: name the model alone, as it lists it" };
  /** @type {import("../core/model-choice.js").Choice} */
  let c;
  // A name as it is listed is that model, whoever else serves one called so.
  if (whole && !provider) {
    const problem = subagentProblem(book, model);
    c = problem ? { ok: false, error: `${model} can't run now: ${problem}` } : { ok: true, model, upstream: whole.upstream, note: "" };
  } else if (tells) c = chooseModel(model, provider, { ...book, families, ...(heldGrant(device, "codingAgents") ? {} : { agents: () => [] }) });
  else c = { ok: false, error: `no model is called "${model}" here` };
  if (!c.ok) return { ok: false, why: c.error.replace(LIST_HINT, "").replaceAll("your list of models", "its list of models").replace(". Yours: ", ". Its own: ") };
  // One a route takes as it is spelled, whatever is listed (model-choice.js `routedAsNamed`), is held to the same.
  if (!served(c.upstream))
    return { ok: false, why: isMachineUpstream(findUpstream(book.cfg, c.upstream)) ? `${c.model} is another machine's, which lends it to this one alone` : `${c.model} runs on a coding agent, and your agents may use none here: Use my coding agents, switched on for your machine in Settings › Machines there, lets them` };
  const wanted = String(ask.effort ?? "").trim().toLowerCase();
  const level = EFFORT_LEVELS.includes(/** @type {any} */ (wanted)) ? wanted : null;
  const o = { asked: ask.asked !== false };
  const e = chatEffortOf(c.model, level, { cfg: book.cfg, families }, o);
  return {
    ok: true, model: e.name, effort: e.effort, level: effortOf(c.model, level, { cfg: book.cfg, families }, o).level,
    ...(tells ? { provider: providerWords(book.cfg, c.upstream), ...(c.note ? { note: c.note } : {}) } : {}),
  };
}
