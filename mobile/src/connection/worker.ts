import type { Device, FilamentTransport, Request } from "../../modules/filament-transport";
import { agentInfo, agentPath, type AgentInfo, type AgentRef } from "../model/agent";
import { record } from "../model/session";
import { rows, words } from "./inspection";
import type { Grant } from "./turns/steer";

export type Operation = "message" | "follow-up" | "retry" | "stop" | "detach" | "apply" | "send";
export type Job = { kind: Operation; text?: string; exchange?: number; when?: "now" | "next" };
type Service = Grant & { native: FilamentTransport; device: Device; target: AgentRef };
type Preview = { folder: string; key: string; files: string[]; conflicts: string[] };
let sequence = 0;

function prepare(job: Job, info: AgentInfo) {
  const allowed = info.actions;
  if (!allowed) throw new Error("No actions");
  const prompt = job.text?.trim() ?? "";
  if (prompt.length > 65536) throw new Error("Message too long");
  switch (job.kind) {
    case "message": if (allowed.message && prompt) return { text: prompt }; break;
    case "follow-up": if (allowed.follow && prompt) return { prompt }; break;
    case "retry": if (allowed.retry) return { prompt: "", again: true }; break;
    case "stop": if (allowed.running) return {}; break;
    case "detach": if (allowed.detach) return { report: true }; break;
    case "apply": if (allowed.apply) return {}; break;
    case "send":
      if (job.exchange !== undefined && allowed.held.includes(job.exchange) && (job.when === "now" || job.when === "next"))
        return { exchange: job.exchange, when: job.when };
  }
  throw new Error("Worker changed");
}

function filePath(p: unknown) {
  const file = words(p);
  if (!file || /[\p{Cc}\p{Cf}]/u.test(file)) throw new Error("Invalid file");
  return file;
}

export function worker({ editor, grant, native, device, target }: Service, shown: AgentInfo) {
  const chain = target.sessionId;
  const path = agentPath(target);
  const writer = editor.writer;
  let closed = false, sent = false, pending = "";
  const live = () => !closed && !editor.signal.aborted && target.machineId === device.machineId && chain === grant.chainId &&
    writer.owns(grant, device, chain) && writer.canSend(grant);
  function close() {
    closed = true;
    if (pending) native.cancel(pending);
    editor.signal.removeEventListener("abort", close);
  }
  editor.signal.addEventListener("abort", close);
  async function get(url: Request["path"]) {
    if (!live()) throw new Error("Lost control");
    pending = "worker-" + ++sequence;
    const reply = await native.request(device.handle, pending, { method: "GET", path: url, tab: grant.tab });
    pending = "";
    if (!live() || reply.status !== 200) throw new Error("Worker unavailable");
    return reply;
  }
  async function matches() {
    const fresh = agentInfo(await get(path), target);
    if (!fresh.actions || fresh.actions.key !== shown.actions?.key) throw new Error("Worker changed");
    return fresh;
  }
  async function preview(): Promise<Preview> {
    if (!live() || !shown.actions?.apply || !await editor.verify(true)) throw new Error("No permission");
    const fresh = await matches();
    const result = record(JSON.parse((await get(`${path}/apply-preview`)).body));
    if (result.ok !== true || result.files !== fresh.pending) throw new Error("File count changed");
    const folder = filePath(result.repo);
    const conflicts = rows(result.conflicts).map((item) => filePath(item.path));
    const files = rows(result.came).map((item) => {
      const path = filePath(item.path);
      const how = words(item.how);
      if (!["took", "merged", "deleted", "same", "kept", "replaced"].includes(how)) conflicts.push(path);
      return path + " · " + how;
    });
    if (!conflicts.length && (!files.length || files.length !== result.files)) throw new Error("Incomplete preview");
    return { folder, files, conflicts, key: JSON.stringify([fresh.actions?.key, folder, files, conflicts, result.yours]) };
  }
  async function submit(job: Job, seen?: Preview) {
    if (sent || !live()) return "blocked";
    sent = true;
    let posted = false;
    try {
      const body = prepare(job, shown);
      if (!await editor.verify(true)) return "blocked";
      if (job.kind === "apply" && (!seen || seen.conflicts.length || (await preview()).key !== seen.key)) return "changed";
      await writer.verify(grant);
      if (!live()) return "blocked";
      const fresh = await matches();
      if (JSON.stringify(prepare(job, fresh)) !== JSON.stringify(body) || !live()) return "changed";
      if (job.kind === "send" && fresh.exchanges[fresh.exchanges.length - 1 - job.exchange!]?.report !==
        shown.exchanges[shown.exchanges.length - 1 - job.exchange!]?.report) return "changed";
      pending = "worker-" + ++sequence;
      const action = job.kind === "retry" ? "follow-up" : job.kind;
      posted = true;
      const reply = await native.request(device.handle, pending, {
        method: "writerPost", path: `${path}/${action}` as const, body: JSON.stringify(body), tab: grant.tab,
      });
      pending = "";
      const result = record(JSON.parse(reply.body));
      if (reply.status === 409) {
        if (result.readOnly === true) writer.conflict(grant);
        return result.partial === true ? "partial" : "changed";
      }
      if ([400, 403, 404].includes(reply.status)) return "blocked";
      if (reply.status !== 200 || (action !== "follow-up" && result.ok !== true)) return "unknown";
      if (action !== "stop" && action !== "message") {
        const changed = record(result.subagent);
        if (changed.id !== target.agentId || changed.chainId !== chain) return "unknown";
      }
      if (action === "apply" && rows(result.came).some((entry) => entry.how === "markers")) return "partial";
      if (action === "send") return result.into === "turn" ? "turn" : result.into === "queue" ? "queued" : "unknown";
      return "done";
    } catch {
      return posted ? "unknown" : "changed";
    }
  }
  return { submit, close, preview };
}
