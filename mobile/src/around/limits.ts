// Every coding agent's plan over every machine: how much of it is left, and what spends it. A plan that two machines
// are signed in to is one plan, as the machine that heard of it last says it. The words are the desktop's
// (src/ui/harness/lib/limits.js).
import { accountState, fullestOf, planTag, whoOf, type AgentRow } from "../../../src/ui/lib/accounts.js";
import { cardName, quietWords, resetLine, spendersOf, tagOf, whoWords, type Spender } from "../../../src/ui/harness/lib/limits.js";
import { chatKey } from "../../../src/ui/rules/family.js";
import { Refused, type Send } from "../acts/send";
import type { RanOn } from "../look/Mark";
import type { Feed } from "../store/feeds";
import type { SaidStore } from "../store/said";

export const ACCOUNTS = "/agent-accounts";
/** An account at one machine: its row there, beside the machine's others. */
export type At = { machine: string; row: AgentRow; rows: AgentRow[] };
/** An account: as it was heard of last, and everywhere it is signed in. */
export type Plan = At & { key: string; everywhere: readonly At[] };
/** A chat, or an agent of one, that spends an account now. */
export type Spends = { key: string; chat: string; title: string; on: RanOn; waits: boolean; plan: Plan };

/** Who it is, wherever it is signed in; "" where its agent does not say, and it may be anyone. */
function whose({ agent, type }: AgentRow, who: ReturnType<typeof whoOf>) {
  return who?.kind === "account" && who.email ? [agent, type, who.email.toLowerCase(), who.organization ?? ""].join("|") : "";
}

/** The accounts these machines have on, those whose plan shows how much is left first. */
export function plansOf(said: readonly { machine: string; rows: AgentRow[] }[]): { shown: Plan[]; quiet: Plan[] } {
  const by = new Map<string, At[]>();
  for (const { machine, rows } of said)
    for (const row of rows) {
      if (row.off) continue;
      const key = (accountState(row) === "in" && whose(row, whoOf(row))) || `${machine}|${row.upstream}`;
      by.set(key, [...(by.get(key) ?? []), { machine, row, rows }]);
    }
  const plans = [...by].map(([key, everywhere]): Plan => ({ key, everywhere, ...everywhere.reduce((last, one) => ((one.row.account?.at ?? 0) > (last.row.account?.at ?? 0) ? one : last)) }));
  const shows = ({ row }: Plan) => accountState(row) === "in" && row.here !== false && !!row.account && (row.account.windows.some((window) => window.state !== "reset") || row.account.spent);
  return { shown: plans.filter(shows), quiet: plans.filter((plan) => !shows(plan)) };
}

export const nameOf = ({ row, rows }: Plan) => cardName(rows, row);
export const tagWords = ({ row }: Plan) => planTag(whoOf(row)) ?? "";

/** How its plan stands, in one line, and how full its fullest window is. `who`: said first, where another account here has its name. */
export function lineOf(plan: Plan, now: number, who: boolean): { words: string; used: number } {
  const { row } = plan;
  const account = row.account;
  const window = account && fullestOf(account);
  const first = who ? whoWords(row) : "";
  // One whose plan is spent may say no window of it.
  const spent = !window && account?.spent ? tagOf(account)?.text : "";
  if (!account || !window) return { words: [first, spent || quietWords(row)].filter(Boolean).join(" · "), used: spent ? 100 : 0 };
  const back = resetLine(account, window, now);
  // A time is not broken over two lines.
  const whole = (back.charAt(0).toLowerCase() + back.slice(1)).replace(/(?<=\d) (?=[A-Za-z])|(?<=[hd]) (?=\d)|(?<=\bin) (?=\d)/g, "\u00a0");
  return { words: [first, tagOf(account)?.text, whole].filter(Boolean).join(" · "), used: window.state === "spent" ? 100 : Number(window.usedPercent) || 0 };
}

/** What spends these plans now, as each machine's own Now says it. */
export function spending(plans: readonly Plan[], feeds: Readonly<Record<string, Feed>>): Spends[] {
  const machines = new Map<string, Map<string, Plan>>();
  for (const plan of plans)
    for (const { machine, row } of plan.everywhere) machines.set(machine, (machines.get(machine) ?? new Map()).set(row.upstream, plan));
  return [...machines].flatMap(([machine, ofUpstream]) => {
    const now = Object.values(feeds[machine]?.rows ?? {}).filter((row) => row.id.startsWith("now:")) as any[];
    const spent = spendersOf({ needs: now.filter((row) => row.group === "needs"), works: now.filter((row) => row.group === "works") }, new Set(ofUpstream.keys()));
    return [...spent].flatMap(([upstream, spenders]: [string, Spender[]]) =>
      spenders.map((one) => ({ key: `${machine}/${one.key}`, chat: chatKey(machine, one.row.chain), title: one.title, on: one.on as RanOn, waits: one.waits, plan: ofUpstream.get(upstream)! })));
  });
}

/** The plan of an account that a machine is signed in to. */
export const planAt = (plans: readonly Plan[], { machine, upstream }: { machine: string; upstream: string }) =>
  plans.find((plan) => plan.everywhere.some((at) => at.machine === machine && at.row.upstream === upstream));

/** An account of a machine's as it is now, among those it said. */
const keeper = (said: SaidStore, machine: string) => (agent: AgentRow | undefined) => {
  const list = said.of(machine, ACCOUNTS).body;
  if (agent && list) said.keep(machine, ACCOUNTS, { ...list, agents: list.agents.map((one: AgentRow) => (one.upstream === agent.upstream ? agent : one)) });
};
/** Asks an account's agent anew who it runs as and how much is left. What it said is kept, where it said why it could not too. */
export async function checkAccount({ send, said }: { send: Send; said: SaidStore }, { machine, row }: Pick<At, "machine" | "row">) {
  const keep = keeper(said, machine);
  try {
    keep((await send(machine, `${ACCOUNTS}/${encodeURIComponent(row.upstream)}/check`, { method: "POST", again: {} })).said?.agent);
  } catch (why) {
    if (why instanceof Refused) keep(why.body?.agent);
    throw why;
  }
}
/** Lets an account's sub-agents show in its app's list, for every chat on it. */
export async function shareWorkers({ send, said }: { send: Send; said: SaidStore }, { machine, row }: Pick<At, "machine" | "row">) {
  keeper(said, machine)((await send(machine, `${ACCOUNTS}/${encodeURIComponent(row.upstream)}`, { method: "PATCH", body: { shareWorkerHistory: true }, again: {} })).said?.agent);
}
