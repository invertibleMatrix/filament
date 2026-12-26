import { idOf } from "../../../src/ui/rules/family.js";
import type { Reply } from "../../modules/filament-transport";
import { readSession, record } from "./session";

const states = ["waiting", "running", "paused", "checking", "review", "merging", "done", "failed", "dropped"] as const;
type State = (typeof states)[number];
export type Task = {
  id: string;
  name: string;
  state: State;
  ready: boolean;
  blocked?: boolean;
  critical: boolean;
  under?: string;
  needs: string[];
  detail: string;
  steps: { text: string; status: string }[];
};
export type Plan = {
  goal: string;
  startedAt: number;
  status: string;
  tasks: Task[];
  done: number;
  total: number;
};

function words(value: unknown) {
  if (typeof value !== "string") return "";
  const text = value.replace(/[\p{Cc}\p{Cf}]/gu, " ").trim();
  return text.length > 4000 ? text.slice(0, 4000) + "… More on desktop" : text;
}

function task(value: unknown): Task {
  const t = record(value);
  const id = idOf(t.id);
  const state = states.find((s) => s === t.state);
  const under = idOf(t.under) || undefined;
  const name = words(t.name);
  if (!state || !id || !name || (t.under != null && !under) || !Array.isArray(t.needs) || t.needs.length > 400 ||
      (t.list != null && (!Array.isArray(t.list) || t.list.length > 30)) ||
      (t.steps != null && (!Array.isArray(t.steps) || t.steps.length > 20)))
    throw new Error("Invalid task");
  const blocked = t.blocked === true && !["done", "checking", "dropped"].includes(state);
  const steps = Array.isArray(t.list) ? t.list.map((row) => {
    const step = record(row);
    const status = words(step.status);
    if (!["doing", "pending", "blocked", "done"].includes(status)) throw new Error("Invalid checklist");
    return { text: words(step.text), status };
  }) : Array.isArray(t.steps) ? t.steps.map((text) => ({ text: words(text), status: "" })) : [];
  return {
    id, state, under, name, needs: t.needs.map((n) => idOf(n)), steps, blocked,
    ready: !blocked && state === "waiting" && t.ready === true, critical: t.critical === true,
    detail: words(t.why) || words(t.summary) || words(t.goal) || words(t.acceptance),
  };
}

export function readPlan(reply: Reply, chain: string): Plan | null {
  const { session } = readSession(reply, chain);
  if (session.graph === null) return null;
  const graph = record(session.graph);
  if (!Array.isArray(graph.tasks) || graph.tasks.length > 400 ||
      !Number.isSafeInteger(graph.rev) || !Number.isSafeInteger(graph.startedAt)) throw new Error("Invalid plan");
  const tasks = graph.tasks.map(task);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const children = new Map<string, Task[]>();
  if (byId.size !== tasks.length) throw new Error("Duplicate task");
  for (const row of tasks) {
    if (row.needs.some((id) => id === row.id || !byId.has(id))) throw new Error("Unknown dependency");
    if (!row.under) continue;
    const parent = byId.get(row.under);
    if (!parent || parent.under) throw new Error("Invalid parent task");
    if (!children.has(parent.id)) children.set(parent.id, []);
    children.get(parent.id)!.push(row);
  }
  // Only non-dropped children replace their parent in Filament's progress count.
  const work = tasks.filter((t) => t.state !== "dropped" && !children.get(t.id)?.some((c) => c.state !== "dropped"));
  return {
    goal: words(graph.goal), startedAt: Number(graph.startedAt),
    status: graph.closed ? "Closed" : graph.planning ? "Awaiting approval" : graph.held ? "On hold" : "",
    tasks: tasks.flatMap((t) => t.under ? [] : [t, ...(children.get(t.id) ?? [])]),
    done: work.filter((t) => t.state === "done").length, total: work.length,
  };
}
