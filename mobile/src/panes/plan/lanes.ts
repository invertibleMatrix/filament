// The task graph down a phone's screen: a task a row, each under all it needs, and a line from a task to those that need
// it, in three lanes at most at the row's left. What no lane has room for is said in the row by how many. What is over
// stands first, in the order it can be; below it a row follows the one it needs where it can, so that lines stay short.
// Pure.
import { layersOf, stepsOf } from "../../../../src/ui/harness/lib/graph-boxes.js";

export type Task = { id: string; name: string; state: string; needs: readonly string[]; under?: string } & Record<string, any>;
/** What a row's lanes show: where its mark stands, the lines that come down into it, those that pass it by, and whether one leaves it. */
export type Lanes = {
  at: number; into: readonly number[]; by: readonly number[]; out: boolean;
  /** Of what it needs, how many have no line here. */
  more: number;
};
export type PlanRow = { task: Task; lanes: Lanes; inner?: Lanes; /** Its step's sub-tasks: whether they show under it. */ open?: boolean };

export const MOST = 3;
const over = ({ state }: Task) => state === "done" || state === "dropped";

/** The tasks in the order they stand. */
export function inOrder(tasks: readonly Task[], needs: ReadonlyMap<string, readonly string[]>): Task[] {
  const left = new Map(tasks.map((task, i) => [task.id, { task, i }]));
  const at = new Map<string, number>();
  const placed: Task[] = [];
  while (left.size) {
    let best: { task: Task; i: number } | null = null;
    let score: readonly number[] = [];
    for (const one of left.values()) {
      const all = needs.get(one.task.id)!;
      if (all.some((id) => left.has(id))) continue;
      const mine = [over(one.task) ? 0 : 1, -Math.max(-1, ...all.map((id) => at.get(id)!)), one.i];
      const cut = best ? mine.findIndex((n, k) => n !== score[k]) : 0;
      if (!best || (cut >= 0 && mine[cut] < score[cut])) [best, score] = [one, mine];
    }
    // Needs that go round in a loop: the first of them stands all the same.
    best ??= left.values().next().value!;
    left.delete(best.task.id);
    at.set(best.task.id, placed.length);
    placed.push(best.task);
  }
  return placed;
}

/** What each needs among them, less what another of its needs needs already. */
function straightest(tasks: readonly Task[], needsOf: (task: Task) => readonly string[]) {
  const here = new Set(tasks.map(({ id }) => id));
  const needs = new Map(tasks.map((task) => [task.id, [...new Set(needsOf(task))].filter((id) => id !== task.id && here.has(id))]));
  const above = new Map<string, Set<string>>();
  const layers = layersOf([...here], new Map([...needs].map(([id, needs]) => [id, { needs }])));
  for (const { id } of [...tasks].sort((a, b) => layers.get(a.id)! - layers.get(b.id)!))
    above.set(id, new Set(needs.get(id)!.flatMap((one) => [one, ...(above.get(one) ?? [])])));
  return new Map([...needs].map(([id, all]) => [id, all.filter((one) => !all.some((other) => other !== one && above.get(other)?.has(one)))]));
}

function laid(tasks: readonly Task[], needsOf: (task: Task) => readonly string[], most: number): { task: Task; lanes: Lanes }[] {
  const needs = straightest(tasks, needsOf);
  /** Each lane's line: the task it leaves, and those it still goes to. */
  const lanes: ({ from: string; to: Set<string> } | null)[] = [];
  return inOrder(tasks, needs).map((task) => {
    const into = lanes.flatMap((lane, i) => (lane?.to.has(task.id) ? [i] : []));
    for (const i of into) {
      lanes[i]!.to.delete(task.id);
      if (!lanes[i]!.to.size) lanes[i] = null;
    }
    const free = [...into, ...Array.from({ length: most }, (_, i) => i)].find((i) => !lanes[i]);
    const to = new Set(tasks.filter(({ id }) => needs.get(id)!.includes(task.id)).map(({ id }) => id));
    const by = lanes.flatMap((lane, i) => (lane ? [i] : []));
    // With no lane free its mark stands past them all, and no line leaves it.
    const at = free ?? most;
    const out = free !== undefined && to.size > 0;
    if (out) lanes[at] = { from: task.id, to };
    return { task, lanes: { at, into, by, out, more: needs.get(task.id)!.length - into.length } };
  });
}

/** The graph's rows. A step's sub-tasks stand under it, with lanes of their own; what needs one of them needs the step. */
export function rowsOf(tasks: readonly Task[], isOpen: (step: Task) => boolean): PlanRow[] {
  const steps: Map<string, string[]> = stepsOf(tasks as any);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const boxOf = new Map([...steps].flatMap(([step, kids]) => kids.map((kid) => [kid, step] as const)));
  const box = (id: string) => boxOf.get(id) ?? id;
  const tops = tasks.filter(({ id }) => !boxOf.has(id));
  const needsOf = (task: Task) => [task.id, ...(steps.get(task.id) ?? [])].flatMap((id) => byId.get(id)?.needs ?? []).map(box);
  return laid(tops, needsOf, MOST).flatMap(({ task, lanes }): PlanRow[] => {
    const kids = steps.get(task.id);
    if (!kids) return [{ task, lanes }];
    const open = isOpen(task);
    const row = { task, lanes, open };
    if (!open) return [row];
    const beside: Lanes = { at: -1, into: [], by: [...lanes.by, ...(lanes.out ? [lanes.at] : [])], out: false, more: 0 };
    return [row, ...laid(kids.map((id) => byId.get(id)!), ({ needs }) => needs, MOST - 1).map(({ task, lanes: inner }) => ({ task, lanes: beside, inner }))];
  });
}

/** How many rows at the top are over and can fold into one: all but the newest of them, where that is three or more. */
export function foldable(rows: readonly PlanRow[]) {
  let n = 0;
  while (n < rows.length && (over(rows[n].task) || rows[n].inner) && !(rows[n].inner && !over(rows[n].task))) n++;
  // A step goes with all that stands under it.
  let keep = n - 1;
  while (keep > 0 && rows[keep].inner) keep--;
  return keep >= 3 ? keep : 0;
}

/** How many lanes wide the rows stand. */
export const widest = (rows: readonly PlanRow[]) => Math.max(1, ...rows.map(({ lanes }) => Math.max(lanes.at, ...lanes.by, ...lanes.into) + 1));
