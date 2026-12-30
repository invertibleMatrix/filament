// A card that waits for the person and holds no turn up: sub-agents held for a yes, tasks to run side by side, and a
// sub-agent that needs an answer about its account. The first two answer themselves when their time is out.
import type { HoldView } from "../../../src/ui/harness/lib/held-words.js";
import { workerRole, type HeldWorker } from "../../../src/ui/harness/lib/worker-ways.js";
import type { Row } from "../store/disk";

export type Task = { id: string; name: string; writes: string[] };
/** `until`: when it answers itself, by its machine's clock, and how; neither for one that waits for the person alone. */
export type Side = { at: number; tasks: readonly Task[]; model: string; until?: number; onTimeout?: "accept" | "decline"; why: string };
export type Worker = HeldWorker & { id: string; role: string; task: string };
/** What the person says to one. `always`: and its chat asks no more before it starts sub-agents. A worker's is only ever left, or started on a model as its machine said that stands. */
export type OfferAnswer = "accept" | "decline" | "always" | { model: string; version: string };
export type Offer = { id: string; machine: string; chain: string; at: number } & ({ kind: "held"; held: HoldView } | { kind: "side"; side: Side } | { kind: "worker"; worker: Worker });

const text = (said: unknown) => (typeof said === "string" ? said : "");

/** Null for a row that is none, or none this app knows. */
export function offerOf(machine: string, { id, chain, card }: Row): Offer | null {
  if (!card || typeof card !== "object") return null;
  const of = { id: id.slice("card:".length), machine, chain: String(chain), at: Number(card.at) || 0 };
  const { held, side, worker } = card;
  if (Array.isArray(held?.launches) && held.launches.length) return { ...of, kind: "held", held };
  if (Array.isArray(side?.tasks) && side.tasks.length)
    return { ...of, kind: "side", side: { at: Number(side.at), tasks: side.tasks.map((task: any) => ({ id: String(task.id), name: text(task.name), writes: Array.isArray(task.writes) ? task.writes.map(String) : [] })), model: text(side.model), ...(typeof side.until === "number" && (side.onTimeout === "accept" || side.onTimeout === "decline") ? { until: side.until, onTimeout: side.onTimeout } : {}), why: text(side.why) } };
  if (worker?.id) return { ...of, kind: "worker", worker: { id: String(worker.id), role: workerRole({ kind: text(worker.kind) }) || "A sub-agent", kind: text(worker.kind), upstream: text(worker.upstream), model: text(worker.model), state: text(worker.state), task: text(worker.description), account: text(worker.account) } };
  return null;
}
