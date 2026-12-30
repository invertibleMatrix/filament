// What a change of a made-up chat's model or effort does to its turn that runs, as a machine says it that asks first
// (src/app/sessions/service.js `switchView`): when the turn follows it, and what a move to another agent costs.
import { SAMPLE_MOVE } from "./held";

const STEP_MS = 5000;
type Knobs = { name: string; effort: string | null };
type Kept = { run: string; on: Knobs; ids: string[]; answered: Record<number, { when: string; carry?: string; sideModel?: string; at: number }> };

const upstreamOf = (name: string) => name.split("/")[0]!;
const NAMES: Record<string, string> = { claude: "Claude Code", codex: "Codex" };
const sideOf = ({ name, effort }: Knobs) => ({ name, effort, model: name, upstream: upstreamOf(name), agent: upstreamOf(name) in NAMES, ...(NAMES[upstreamOf(name)] ? { title: NAMES[upstreamOf(name)] } : {}) });

export function createSwitches() {
  const kept = new Map<string, Kept>();
  /** `run`: the turn that runs in the chat, "" for none. `path`: what follows `/switch` in what was asked. */
  return function answer(chain: string, run: string, settings: any, method: string, path: string, body: any): unknown {
    const now: Knobs = { name: String(settings?.flat?.["model.name"] ?? ""), effort: settings?.flat?.["model.effort"] ?? null };
    if (!run) return kept.delete(chain), path ? { weights: null } : { switch: null };
    if (kept.get(chain)?.run !== run) kept.set(chain, { run, on: now, ids: [], answered: {} });
    const it = kept.get(chain)!;
    const changed = [now.name !== it.on.name ? "model" : "", now.effort !== it.on.effort ? "effort" : ""].filter(Boolean);
    const key = JSON.stringify(now);
    if (changed.length && !it.ids.includes(key)) it.ids.push(key);
    const id = it.ids.indexOf(key) + 1;
    if (method === "POST") it.answered[id] = { ...body, at: Date.now() };
    const said = it.answered[id];
    const kind = upstreamOf(now.name) !== upstreamOf(it.on.name) ? "engine" : changed.includes("model") ? "model" : "effort";
    if (changed.length && kind !== "engine" && said?.when === "step" && Date.now() - said.at > STEP_MS) {
      it.on = now;
      changed.length = 0;
    }
    const pending = changed.length ? {
      id, kind, changed, cache: kind === "effort" ? "rewrites" : "cold", account: false, name: now.name, to: sideOf(now), problem: null, cannot: null, stays: null, asks: true,
      follows: said ? said.when === "step" : null, carry: said?.carry ?? null, ...(said?.sideModel ? { sideModel: said.sideModel } : {}),
    } : null;
    if (!path) return { switch: { on: sideOf(it.on), takes: null, pending, moving: null } };
    const { question, forms } = SAMPLE_MOVE;
    const loop = pending && !pending.to.agent;
    return { weights: pending && {
      id, kind, cache: pending.cache, running: true, held: 63_100, window: 200_000, usable: 170_000, fits: true, writer: null,
      question: kind === "engine" ? { ...question, from: { upstream: upstreamOf(it.on.name), name: NAMES[upstreamOf(it.on.name)] ?? it.on.name, model: it.on.name }, to: { upstream: pending.to.upstream, name: pending.to.title ?? now.name, model: now.name }, ...(loop ? { loop, held: 63_100, suggested: "send", fold: { after: 38_000, turns: 3 } } : {}) } : null,
      forms: kind === "engine" && !loop ? forms : null,
    } };
  };
}
