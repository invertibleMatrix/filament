// A chat's plan as it stands on its machine: the task graph its machine is asked for while the Plan is open, the one its
// running turn tells, whichever is newer, or the checklist its agent keeps.
import type { TaskProgress } from "../../../../src/ui/harness/lib/plan-state.js";
import { askerOf, drawnView, pageOf, planOf, type WORDS } from "../../../../src/ui/harness/lib/plan-state.js";
import type { Place } from "../../acts/changes";
import type { Send } from "../../acts/send";
import type { Read } from "../../chat/reading";
import { createStore, type Reads } from "../../store/store";

export type State = keyof typeof WORDS;
export type Progress = Map<string, TaskProgress>;
/** `graph`: null where it has none, undefined until its machine said so. */
type Now = { graph: any; why: string };
/** `graph` as it is drawn; `steps`: its agent's checklist. `other`: it has both, and this is the one of them that is not its plan now. */
export type Stands = { graph: any; steps: readonly any[]; shows: "graph" | "checklist" | ""; other: boolean; progress: Progress; atWork: boolean };
export type PlanStore = ReturnType<typeof createPlan>;

/** While something works. At rest it is read as the chat moves. */
const EVERY_MS = 4000;
const REST_MS = 30_000;

export function createPlan({ place: { machine, chain }, send }: { place: Place; send: Send }) {
  const now = createStore<Now>({ graph: undefined, why: "" });
  let round = 0;
  const root = `/sessions/${encodeURIComponent(chain)}/graph`;
  const revOf = (graph: any) => Number(graph?.rev) || 0;
  const newer = (graph: any) => now.set(({ graph: was }) => ({ graph: graph && was && was.startedAt === graph.startedAt && revOf(was) > revOf(graph) ? was : graph, why: "" }));
  async function look() {
    const mine = ++round;
    const { graph } = now.get();
    try {
      const { said } = await send(machine, `${root}${graph ? `?rev=${graph.startedAt}.${graph.rev}` : ""}`, { again: {} });
      if (mine !== round) return;
      if (said?.same) now.set({ why: "" });
      else newer(said?.graph ?? null);
    } catch (why) {
      if (mine === round) now.set({ why: (why as Error).message });
    }
  }
  return {
    now: now as Reads<Now>, machine,
    look,
    /** Read again and again until what this hands back is called. */
    start(works: () => boolean) {
      let due: ReturnType<typeof setTimeout>;
      let over = false;
      const next = () => void look().then(() => { if (!over) due = setTimeout(next, works() ? EVERY_MS : REST_MS); });
      next();
      return () => {
        over = true;
        round++;
        clearTimeout(due);
      };
    },
    /** A task's work begun again: by the agent that had it, or by a new one. Says what came of it. */
    async again(task: string, fresh: boolean): Promise<string> {
      const { said } = await send(machine, `${root}/tasks/${encodeURIComponent(task)}/start`, { method: "POST", body: { fresh } });
      if (said?.graph) newer(said.graph);
      return String(said?.text ?? "");
    },
    kept: async (task: string | null): Promise<{ notes: any[]; files: any[] }> => {
      const { said } = await send(machine, `${root}/kept${task ? `?task=${encodeURIComponent(task)}` : ""}`, { again: {} });
      return { notes: said?.notes ?? [], files: said?.files ?? [] };
    },
    note: async (task: string | null, title: string): Promise<string> => {
      const { said } = await send(machine, `${root}/kept?note=${encodeURIComponent(title)}${task ? `&task=${encodeURIComponent(task)}` : ""}`, { again: {} });
      return String(said?.note?.text ?? "");
    },
  };
}

/** Each running task's newest step, as its agent's row says it. */
export function progressOf(graph: any, agents: readonly any[]): Progress {
  const rows = new Map(agents.map((row) => [String(row.id), row]));
  return new Map((graph?.tasks ?? []).flatMap((task: any): [string, TaskProgress][] => {
    const id = askerOf(task);
    const at = id && rows.get(String(id))?.progress;
    return at ? [[task.id, { agent: String(id), round: Number(at.round) || 0, tool: at.tool ?? null, asking: at.asking ?? null }]] : [];
  }));
}

export function standsOf(said: any, { turns, live }: Pick<Read, "turns" | "live">, agents: readonly any[], older: boolean): Stands {
  const turn = live && turns.findLast((one) => one.status === "streaming");
  const plan = planOf({ turns, live: turn ? { turn } : null }, said === undefined ? null : { inForce: { graph: said } });
  const page = pageOf(plan, older);
  const progress = progressOf(plan.graph, agents);
  const atWork = !!turn;
  return { graph: plan.graph && drawnView(plan.graph, { atWork, progress }), steps: plan.plan, ...page, progress, atWork };
}
