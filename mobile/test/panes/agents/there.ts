// One of a chat's agents on a machine that is played: what it was asked and how each went, and the logs of its runs.
import { there, type Event } from "../../chat/there";

export const AGENT = "sa_1";
export const AT = `/api/sessions/c/subagents/${AGENT}`;
const began = 1_800_000_000_000;

/** One thing it was asked, over unless `more` says otherwise. */
export const asked = (n: number, more: object = {}) => ({
  prompt: `Task ${n}`, description: `Task ${n}`, by: n === 1 ? "agent" : "owner", status: "done", startedAt: began + n * 60_000, endedAt: began + n * 60_000 + 30_000, ms: 30_000, rounds: 1, toolCalls: 1,
  runId: `r${n}`, report: `Report ${n}`, delivery: n === 1 ? "auto" : "held", ...more,
});
export const row = (exchanges: any[], more: object = {}) => ({
  id: AGENT, chainId: "c", origin: "agent", model: "claude-sonnet-5-6", provider: "Claude", effort: null, card: { tag: "builder", name: "Builder" }, asked: false, may: "edit", description: "The stick", background: true,
  work: null, shares: null, task: null, team: null, status: exchanges.at(-1)!.status, startedAt: began, endedAt: null, runId: exchanges.at(-1)!.runId, exchanges, ...more,
});
/** `has.row` is the agent as its machine has it now; none, where it is gone. */
export const thereIs = (first: any, o: Parameters<typeof there>[0] = {}) => agentIn(there(o), first);
export function agentIn<T extends ReturnType<typeof there>>(made: T, first: any) {
  const has = { row: first as any };
  made.answers[AT] = (path: string) => (path === AT && has.row ? { subagent: JSON.parse(JSON.stringify(has.row)) } : undefined);
  const chat = made.chats.agent({ machine: "pc", chain: "c" }, AGENT)!;
  return { ...made, its: has, agent: chat };
}
export const log = (events: Event[]) => events.map((event, i) => ({ n: i + 1, ts: began + i * 1000, ...event }));
