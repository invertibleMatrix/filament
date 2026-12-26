export type Machine = {
  id: string;
  name: string;
  status: "online" | "offline" | "reconnecting" | "revoked";
  scope: "full" | "view";
  accessVersion: number;
  refreshedAt: number;
  readings?: { cpuPercent?: number; memoryPercent?: number };
};

export type ChatRef = { machineId: string; sessionId: string };
export type Command = { cwd: string; command: string };
export type Ask = { id: string; runId: string; question: string } & (
  | ({ kind: "permission" } & Command)
  | { kind: "question"; options: readonly string[] }
  | { kind: "desktop"; reason: "secret" | "incomplete" | "unsupported" }
);

export type Review = ChatRef & { accessVersion: number; ask: Ask };
export type Answer = { by: "phone" | "desktop"; choice: string };
export type Delivery = "pending" | "confirmed" | "uncertain";
export type Selection = { start: number; end: number };
export type Message =
  | { role: "rewound"; line: string; entries: { n: number; user: string; answer: string }[] }
  | { role: "user"; text: string; sendId: string; delivery: Delivery; attachments?: readonly string[] }
  | { role: "assistant"; text: string; turn?: string; streaming?: boolean; author?: string }
  | ({ role: "command"; call?: string; shell?: string; earlier?: boolean; status: "running" | "passed" | "failed" | "stopped" | "unknown" | "background" | "refused"; output: string } & Command);

export type Agent = { name: string; provider?: string; model?: string; effort?: string };
export type Queued = { id: string; text: string; attachments?: readonly string[] };
export type Chat = ChatRef & {
  project: string;
  title: string;
  untitled?: boolean;
  parent?: ChatRef;
  movedTo?: ChatRef;
  agent: Agent;
  nextAgent?: Agent;
  mode?: string;
  queue?: readonly Queued[];
  queuePaused?: boolean;
  queuedCount?: number;
  editing?: { index: number; item: Queued };
  subagents: readonly { id: string; name: string; task: string; status: "running" | "done" }[];
  runId: string;
  phase: "running" | "done" | "failed";
  createdAt?: number;
  updatedAt: number;
  unread: boolean;
  pinned?: boolean;
  writer: "phone" | "desktop" | null;
  draft: string;
  selection?: Selection;
  attachments?: readonly string[];
  messages: readonly Message[];
  ask?: Ask;
  answer?: Answer;
};

export type Workspace = { machines: readonly Machine[]; chats: readonly Chat[] };
