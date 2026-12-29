// Accounts over every machine: one plan is one row, as whoever heard of it last says it.
import type { AgentRow } from "../../../src/ui/lib/accounts.js";
import { checkAccount, lineOf, nameOf, planAt, plansOf, spending, tagWords } from "../../src/around/limits";
import { feedOf } from "../chats/given";
import { machinesOf, refused } from "./there";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const window = (usedPercent: number, o: object = {}) => ({ id: "5h", kind: "5h", label: "5-hour", usedPercent, resetsAt: NOW + 2 * HOUR, windowMins: 300, status: null, at: NOW, source: "s", state: "ok", pace: null, ...o });
const row = (upstream: string, o: { email?: string | null; at?: number; used?: number; out?: boolean; off?: boolean; label?: string; here?: boolean } = {}): AgentRow => ({
  upstream, name: upstream, type: "acp", agent: "claude-code", agentName: "Claude Code", here: o.here ?? true, off: o.off, says: true, login: null, label: o.label ?? "Default", added: false, home: null, style: null, oneAccount: null, ways: [], signsOut: true, signingIn: null, lastSignIn: null,
  account: {
    identity: o.out ? { kind: "none", label: "", plan: null, email: null, organization: null, detail: null, billing: null } : o.email === null ? null : { kind: "account", label: "Max", plan: "Max", email: o.email ?? "you@example.com", organization: null, detail: null, billing: "plan" },
    signedOut: !!o.out, identityAt: o.at ?? NOW, identitySource: "s", windows: o.used === undefined ? [] : [window(o.used)], fullest: o.used === undefined ? null : "5h", spent: false, freeAt: null, extra: null, credits: null, resetCredits: null, reached: null, noWindows: null, at: o.at ?? NOW,
  },
}) as unknown as AgentRow;

it("is one plan where two machines are signed in to it, by the newest reading", () => {
  const { shown, quiet } = plansOf([{ machine: "pc", rows: [row("a", { used: 40, at: NOW - HOUR })] }, { machine: "mac", rows: [row("b", { used: 55, email: "You@Example.com" })] }]);
  expect(quiet).toEqual([]);
  expect(shown).toHaveLength(1);
  expect(shown[0]).toMatchObject({ machine: "mac", row: { upstream: "b" } });
  expect(shown[0]!.everywhere.map(({ machine }) => machine).sort()).toEqual(["mac", "pc"]);
  expect(lineOf(shown[0]!, NOW, false)).toMatchObject({ used: 55 });
  expect(tagWords(shown[0]!)).toBe("Max");
});

it("keeps apart who it cannot tell, and leaves out one that is off", () => {
  const { shown, quiet } = plansOf([
    { machine: "pc", rows: [row("a", { used: 10, email: null }), row("work", { used: 90, email: "w@example.com", label: "Work" }), row("x", { used: 5, off: true })] },
    { machine: "mac", rows: [row("a", { used: 20, email: null })] },
  ]);
  expect(quiet).toEqual([]);
  expect(shown.map((plan) => [plan.machine, plan.row.upstream])).toEqual(expect.arrayContaining([["pc", "a"], ["pc", "work"], ["mac", "a"]]));
  expect(shown).toHaveLength(3);
  // Two of one agent on a machine go by their own names.
  expect(nameOf(shown.find((plan) => plan.row.upstream === "work")!)).toBe("Claude Code · Work");
});

it("says of one nobody is signed in to that it is so, and shows no limit", () => {
  const { shown, quiet } = plansOf([{ machine: "pc", rows: [row("a", { out: true }), row("b", { here: false, email: "b@example.com" })] }]);
  expect(shown).toEqual([]);
  const words = quiet.map((plan) => lineOf(plan, NOW, false));
  expect(words.map(({ used }) => used)).toEqual([0, 0]);
  expect(words[0]!.words).toMatch(/sign/i);
  expect(words[1]!.words).toMatch(/isn't on this computer/);
});

it("says that a plan is spent where it says no window of it, and why nothing is said once each was reset", () => {
  const [spent, reset] = [row("a"), row("b", { email: "b@example.com", used: 90 })];
  spent.account = { ...spent.account!, spent: true, freeAt: NOW + 2 * HOUR };
  reset.account!.windows[0]!.state = "reset";
  const { shown, quiet } = plansOf([{ machine: "pc", rows: [spent, reset] }]);
  expect(shown.map((plan) => plan.row.upstream)).toEqual(["a"]);
  expect(lineOf(shown[0]!, NOW, false)).toEqual({ words: "At limit", used: 100 });
  expect(lineOf(quiet[0]!, NOW, false).words).not.toBe("");
});

it("is found by where it is signed in, whoever signs in there", () => {
  const at = { machine: "pc", upstream: "a" };
  for (const one of [row("a", { out: true }), row("a", { used: 3 })]) {
    const { shown, quiet } = plansOf([{ machine: "pc", rows: [one] }, { machine: "mac", rows: [row("z", { used: 4 })] }]);
    expect(planAt([...shown, ...quiet], at)!.everywhere.some((x) => x.machine === "pc")).toBe(true);
    expect(planAt([...shown, ...quiet], { machine: "mac", upstream: "a" })).toBeUndefined();
  }
});

it("counts what spends it on each machine it is on", () => {
  const { shown } = plansOf([{ machine: "pc", rows: [row("a", { used: 40 })] }, { machine: "mac", rows: [row("b", { used: 55 })] }]);
  const chat = (chain: string, upstream: string, o: object = {}) => ({ id: `now:chat:${chain}`, key: `chat:${chain}`, chain, thread: null, group: "works", title: chain, fact: "", tone: "", at: NOW, under: [], ranOn: { model: "m", upstream }, ...o });
  const all = spending(shown, { pc: feedOf([chat("one", "a"), chat("key", "other"), chat("ends", "a", { group: "done" })]), mac: feedOf([chat("two", "b", { group: "needs" }), chat("not", "a")]) });
  expect(all.map(({ chat: key, waits }) => [key, waits])).toEqual(expect.arrayContaining([["m:pc/chat:one", false], ["m:mac/chat:two", true]]));
  expect(all).toHaveLength(2);
});

it("asks the account's own machine to look again, and keeps what it said", async () => {
  const there = machinesOf({ "pc GET /agent-accounts": { agents: [row("a", { used: 40 }), row("b", { email: "b@example.com", used: 5 })] }, "pc POST /agent-accounts/a/check": { ok: true, agent: row("a", { used: 44 }) } });
  await there.said.ask("pc", "/agent-accounts");
  await checkAccount(there, { machine: "pc", row: row("a", { used: 40 }) });
  const used = there.said.of("pc", "/agent-accounts").body.agents.map((one: AgentRow) => one.account!.windows[0]!.usedPercent);
  expect(used).toEqual([44, 5]);
  there.answers["pc POST /agent-accounts/a/check"] = refused(500);
  await expect(checkAccount(there, { machine: "pc", row: row("a") })).rejects.toThrow();
  expect(there.said.of("pc", "/agent-accounts").body.agents).toHaveLength(2);
});
