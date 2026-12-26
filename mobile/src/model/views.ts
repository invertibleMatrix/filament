import type { AgentRef } from "./agent";
import type { Inbox, InboxChat } from "./inbox/read";
import type { ChatRef } from "./types";

export type Change = {
  worker: string;
  path: string;
  line: number;
  before: string;
  lines: string[];
};
export type ViewOwner = { source: Inbox; chat: InboxChat; version: number; canApprove?: boolean; change?: Change };
export type BoundChat = ChatRef & { version: number };
export type Tool = "Overview" | "Plan" | "Agents" | "Threads" | "Changes" | "Files" | "Terminal" | "Run" | "Outputs" | "Browser";
export type Detail = {
  tool: Tool; worker?: string; path?: string; root?: string; folder?: boolean; line?: number;
  place?: string; snapshot?: string; artifact?: string; revision?: number; run?: string; call?: string; turn?: number;
};
export type Target = BoundChat & Detail;

export function ownerKey(ref: BoundChat) {
  return JSON.stringify([ref.machineId, ref.sessionId, ref.version]);
}

export function agentKey(ref: AgentRef) {
  return JSON.stringify([ownerKey(ref), ref.agentId]);
}

export function targetKey(ref: Target) {
  return JSON.stringify([ownerKey(ref), ref.tool, ref.worker, ref.path, ref.root, ref.folder, ref.line, ref.place, ref.snapshot, ref.artifact, ref.revision, ref.run, ref.call, ref.turn]);
}

export function available(owner: ViewOwner, tool: Tool, sample: boolean) {
  if (tool === "Plan") return !owner.chat.history;
  if (tool === "Changes" || tool === "Files") return sample ? !!owner.change : !owner.chat.history;
  if (tool === "Outputs" || tool === "Run") return !sample && !owner.chat.history;
  if (tool === "Browser") return !sample && !owner.chat.history && owner.source.scope === "full" && owner.canApprove === true;
  if (tool === "Terminal") return sample || (!owner.chat.history && owner.source.scope === "full" && owner.canApprove === true);
  return true;
}

export function related({ source, chat }: ViewOwner) {
  return source.recent.filter((row) => !row.away && !row.runsOn && !row.shelved &&
    (row.threadOf === chat.key || chat.threadOf === row.key));
}

export function current(owner: ViewOwner | undefined, ref: BoundChat) {
  return owner && owner.version === ref.version && owner.source.id === ref.machineId &&
    owner.chat.machine.id === ref.machineId && owner.chat.there.chain === ref.sessionId && owner.source.status === "online" &&
    !owner.chat.away && !owner.chat.runsOn ? owner : undefined;
}
