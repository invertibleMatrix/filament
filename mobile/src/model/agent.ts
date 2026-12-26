import { idOf } from "../../../src/ui/rules/family.js";
import type { Reply } from "../../modules/filament-transport";
import type { ChatRef } from "./types";

export type AgentRef = ChatRef & { agentId: string; version: number };
export type OpenAgent = (ref: AgentRef) => void;
export type AgentInfo = {
  pending?: number;
  actions?: { key: string; running: boolean; message: boolean; follow: boolean; retry: boolean;
    detach: boolean; apply: boolean; held: number[] };
  name: string;
  status: string;
  machine: string;
  model: string;
  description: string;
  exchanges: { prompt: string; report: string; stats: string }[];
};

type Data = Record<string, unknown>;
function object(value: unknown): Data {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid subagent data");
  return value as Data;
}

function label(value: unknown) {
  return typeof value === "string" ? value.slice(0, 200).replace(/[\p{Cc}\p{Cf}]/gu, " ").trim() : "";
}

function prose(value: unknown) {
  if (typeof value !== "string") return "";
  return value.length > 64000 ? value.slice(0, 64000) + "\n… More on desktop" : value;
}

export function agentPath({ sessionId, agentId }: AgentRef) {
  if (!idOf(sessionId) || !idOf(agentId)) throw new Error("Invalid subagent address");
  return `/api/sessions/${encodeURIComponent(sessionId)}/subagents/${encodeURIComponent(agentId)}` as const;
}

export function agentInfo(reply: Reply, ref: AgentRef): AgentInfo {
  if (reply.status !== 200 || reply.body.length > 4 * 1024 * 1024) throw new Error("Subagent unavailable");
  const agent = object(object(JSON.parse(reply.body)).subagent);
  if (agent.chainId !== ref.sessionId || agent.id !== ref.agentId || !Array.isArray(agent.exchanges))
    throw new Error("Unexpected subagent");
  const card = object(agent.card ?? {});
  const machine = object(agent.machine ?? {});
  const work = object(agent.work ?? {});
  const pending = work.pending;
  const entries = agent.exchanges.map(object);
  const last = entries.at(-1);
  const running = agent.status === "running";
  const ended = ["done", "failed", "aborted", "stopped", "budget-stopped"].includes(String(agent.status));
  const follow = ended && !agent.task && !(agent.asked && agent.origin === "agent");
  const held = entries.flatMap((x, i) => x.delivery === "held" && typeof x.report === "string" && x.report.length > 0 && x.report.length <= 64000 && !x.reportHead ? [i] : []);
  const actions = last && (ended || running) && Number.isFinite(last.startedAt) ? {
    key: JSON.stringify([ref.machineId, ref.version, ref.sessionId, ref.agentId, agent.status, agent.runId, agent.startedAt,
      agent.model, agent.provider, agent.machine, agent.card, agent.origin, agent.task, agent.asked, agent.background, agent.detached,
      work.sig, pending, entries.map((x) => [x.runId, x.startedAt, x.endedAt, x.delivery, x.status])]),
    running, follow, held,
    message: running && !agent.machine && !agent.remote && !object(agent.progress ?? {}).check,
    retry: follow && (agent.status === "failed" || agent.status === "aborted"),
    detach: running && agent.origin === "agent" && agent.background === false && !agent.detached && !agent.task,
    apply: ended && !agent.task && !!work.sig && typeof pending === "number" && pending > 0 && !work.error && !agent.rebaseDue,
  } : undefined;
  return {
    actions,
    ...(typeof pending === "number" && pending > 0 && { pending }),
    name: label(card.name) || label(agent.name) || ref.agentId,
    status: label(agent.status),
    description: label(agent.description),
    machine: label(machine.name) || label(machine.id),
    model: [agent.provider, agent.agentModel || agent.upstreamModel || agent.model, agent.effort].map(label).filter(Boolean).join(" · "),
    exchanges: agent.exchanges.map((row) => {
      const { prompt, report, rounds, toolCalls, tokensIn, tokensOut } = object(row);
      const stats = [[rounds, "rounds"], [toolCalls, "tool calls"], [tokensIn, "in"], [tokensOut, "out"]]
        .flatMap(([n, unit]) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? [n.toLocaleString() + " " + unit] : []);
      return { prompt: prose(prompt), report: prose(report), stats: stats.join(" · ") };
    }).reverse(),
  };
}
