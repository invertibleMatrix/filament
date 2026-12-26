import type { Device, FilamentTransport } from "../../../modules/filament-transport";
import { inspector, rows, words } from "../inspection";
import { record, sessionPath } from "../../model/session";
import type { Grant } from "./steer";

type Target = Grant & { native: FilamentTransport; device: Device; version: number };
type Choice = { title: string; detail: string; body: object; undo?: number };
export type Preview = { header: string; choices: Choice[]; key: string };

function preview(data: Record<string, unknown>, chain: string): Preview {
  if (data.chainId !== chain || data.moving || !Number.isSafeInteger(data.turns)) throw new Error("Chat changed");
  const plan = record(data.compaction);
  if (plan.native !== true) throw new Error("Client history");
  const methods = record(plan.methods);
  const writers = record(plan.writers);
  const agent = plan.agent ? record(plan.agent) : undefined;
  const choices: Choice[] = [];
  function option(title: string, estimate: unknown, body: object) {
    if (!estimate) return;
    const item = record(estimate);
    if (item.possible !== true) return;
    const detail = [words(item.model), typeof item.after === "number" && (item.exact ? "" : "≈") + item.after.toLocaleString() + " tokens after",
      typeof item.cost === "number" ? item.cost === 0 && item.calls === 0 ? "Local" : "≈$" + item.cost.toFixed(4) : "May incur charges"].filter(Boolean).join(" · ");
    choices.push({ title, detail, body: { ...body, ...(agent ? { way: "ours" } : {}) } });
  }
  option("Fold older turns", methods.fold, { method: "fold" });
  option("Summarize with the chat model", writers.session, { method: "summary", once: { writer: "session" } });
  option("Summarize with the side model", writers.side, { method: "summary", once: { writer: "model" } });
  if (agent) {
    for (const way of ["own", "self"]) {
      if (!agent[way]) continue;
      choices.push({ title: way === "own" ? "Use the agent’s compaction" : "Ask the agent to summarize",
        detail: (agent[way] === "fork" ? "In a fork" : "In its session") + " · May incur charges", body: { way } });
    }
  }
  const history = rows(data.compactions);
  const last = history.at(-1);
  if (last?.undoable === true && Number.isSafeInteger(last.id) && Number(last.id) > 0)
    choices.push({ title: "Undo last compaction", detail: "Restore turns " + last.fromTurn + "–" + last.toTurn, body: {}, undo: Number(last.id) });
  const header = [data.turns + " turns", typeof plan.now === "number" && (plan.nowEstimated ? "≈" : "") + plan.now.toLocaleString() +
    (typeof plan.window === "number" ? " of " + plan.window.toLocaleString() : "") + " tokens"].filter(Boolean).join(" · ");
  return { header, choices, key: JSON.stringify([header, last?.id, plan.fromTurn, choices]) };
}

let serial = 0;
export function compaction({ editor, grant, native, device, version }: Target, signal: AbortSignal) {
  const chain = grant.chainId;
  const path = sessionPath(chain);
  const api = inspector({ native, device, tab: grant.tab }, { sessionId: chain, machineId: device.machineId, tool: "Overview", version }, signal);
  const active = () => !signal.aborted && !editor.signal.aborted && editor.writer.owns(grant, device, chain) &&
    editor.writer.canSend(grant);
  let sent = false;
  async function load() {
    if (!active() || !await editor.verify(true)) throw new Error("Control required");
    const [data, tr, settings] = await Promise.all([
      api.get(`${path}/compose?dry=1&compaction=1`), api.head(), api.get(`${path}/settings`),
    ]);
    if (!active() || tr.live !== null || tr.paused !== null || settings.chainId !== chain || !words(settings.hash))
      throw new Error("Chat busy");
    const result = preview(data, chain);
    result.key = JSON.stringify([result.key, settings.hash, tr.version, rows(tr.turns).at(-1)?.turnId]);
    return result;
  }
  async function apply(seen: Preview, choice: Choice) {
    if (sent || !active() || !seen.choices.includes(choice)) return "blocked";
    sent = true;
    const id = "compact-" + ++serial;
    const cancel = () => native.cancel(id);
    let posted = false;
    try {
      const current = await load();
      const selected = current.choices[seen.choices.indexOf(choice)];
      if (seen.key !== current.key || !selected) return "changed";
      await editor.writer.verify(grant);
      const asks = await api.get(`${path}/asks`);
      if (!active() || asks.chainId !== chain || rows(asks.asks).length) return "blocked";
      signal.addEventListener("abort", cancel);
      editor.signal.addEventListener("abort", cancel);
      posted = true;
      const reply = await native.request(device.handle, id, {
        method: "writerPost", tab: grant.tab, body: JSON.stringify(selected.body),
        path: selected.undo ? `${path}/compactions/${selected.undo}/undo` as const : `${path}/compact` as const,
      });
      if (reply.status === 409 || reply.status === 403) return "blocked";
      const outcome = record(JSON.parse(reply.body));
      if (reply.status !== 200 || outcome.ok !== true) return "unknown";
      if (selected.undo ? record(outcome.undone).id !== selected.undo : !outcome.compaction) return "unknown";
      return "done";
    } catch {
      return posted ? "unknown" : "blocked";
    } finally {
      signal.removeEventListener("abort", cancel);
      editor.signal.removeEventListener("abort", cancel);
    }
  }
  return { load, apply };
}
