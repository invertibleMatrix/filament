import type { Device, FilamentTransport } from "../../../modules/filament-transport";
import { record, sessionPath } from "../../model/session";
import type { WriterState } from "../writer/coordinate";
import type { Editor } from "../writer/control";

export type Grant = { editor: Editor; grant: Extract<WriterState, { status: "mine" }> };
export type Target = Grant & { native: FilamentTransport; device: Device; chain: string; run: string };
let sequence = 0;

export function runPath(run: string) {
  if (!run || run === "." || run === ".." || run.length > 256 || /[\s/\\?#]/.test(run)) throw new Error("Invalid run");
  return `/api/runs/${encodeURIComponent(run)}` as const;
}

export function runKind(value: unknown, chain: string, run: string) {
  const info = record(record(value).run);
  const meta = record(info.meta);
  if (info.id !== run || info.status !== "running" || meta.chain !== chain || meta.subagent) return;
  if (info.kind === "agent-turn" || info.kind === "coding-agent") return info.kind;
}

export function canNote(value: unknown, chain: string, run: string) {
  const kind = runKind(value, chain, run);
  return kind === "agent-turn" || (kind === "coding-agent" &&
    ["queued", "live", "next", "tail"].includes(String(record(record(record(value).run).meta).steer)));
}

export function canWeigh(value: unknown, chain: string, run: string) {
  return canNote(value, chain, run) && (runKind(value, chain, run) === "agent-turn" ||
    record(record(record(value).run).meta).weighs === true);
}

export function canVeto(value: unknown, chain: string, run: string) {
  const kind = runKind(value, chain, run);
  return kind === "agent-turn" || (kind === "coding-agent" && record(record(record(value).run).meta).vetoes === true);
}

export async function steer(target: Target, action: { kind: "note"; text: string; weigh?: true } | { kind: "veto"; text: string } | { kind: "stop"; force?: true } | { kind: "recall"; id: string },
  received?: (id: string) => void) {
  const { native, device, editor, grant, chain, run } = target;
  const active = () => !editor.signal.aborted && editor.writer.owns(grant, device, chain);
  if (!active() || ("text" in action && (!action.text.trim() || action.text.length > 65536))) return "blocked";
  const valid = (id: unknown): id is string => typeof id === "string" && /^s\d+-[a-z0-9]{1,10}$/.test(id);
  if (action.kind === "recall" && !valid(action.id)) return "blocked";
  let pending = "";
  const cancel = () => { if (pending) native.cancel(pending); };
  editor.signal.addEventListener("abort", cancel);
  async function get(path: `/api/${string}`) {
    if (!active()) throw new Error("Lost writer");
    pending = "steer-" + ++sequence;
    const result = await native.request(device.handle, pending, { method: "GET", tab: grant.tab, path });
    if (result.status !== 200 || !active()) throw new Error("Run unavailable");
    return record(JSON.parse(result.body));
  }
  let posted = false;
  try {
    const path = runPath(run);
    if (!await editor.verify()) return "blocked";
    const live = await get(`${sessionPath(chain)}/live-state`);
    if (live.archived !== false || record(live.live).requestId !== run) return "blocked";
    const detail = await get(path);
    const kind = runKind(detail, chain, run);
    if (action.kind === "veto" && !canVeto(detail, chain, run)) return "blocked";
    if (!kind || (action.kind === "note" && !canNote(detail, chain, run))) return "blocked";
    const aside = action.kind === "note" && action.weigh;
    if (aside && (live.paused || !canWeigh(detail, chain, run))) return "blocked";
    await editor.writer.verify(grant);
    if (!active() || !editor.writer.canSend(grant)) return "blocked";
    pending = "steer-" + ++sequence;
    posted = true;
    const response = await native.request(device.handle, pending, action.kind === "recall" ? {
      method: "recallSteer", tab: grant.tab, path: `${path}/steer/${action.id}` as const, body: "{}",
    } : {
      method: "writerPost", tab: grant.tab, path: `${path}/steer` as const,
      body: JSON.stringify({ ...action, from: "harness", ...(aside ? { via: { row: "aside", by: "click" } } : {}) }),
    });
    if (response.status === 409 || response.status === 403 || response.status === 400) return "blocked";
    if (response.status !== 200) return "unknown";
    const result = record(JSON.parse(response.body));
    if (result.ok !== true || (action.kind === "stop" && action.force && result.forced !== true)) return "unknown";
    if ("text" in action && result.message && typeof result.message === "object") {
      const item = record(result.message);
      if (valid(item.id) && item.kind === action.kind && item.text === action.text.trim() && item.from === "harness")
        received?.(item.id);
    }
    return "accepted";
  } catch {
    return posted ? "unknown" : "blocked";
  } finally {
    editor.signal.removeEventListener("abort", cancel);
  }
}
