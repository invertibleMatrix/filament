// What the phone makes of an agent's record and its runs' logs: the same turns and rows that a chat has.
import type { Turn } from "../../../src/chat/reading";
import { call, said, settle } from "../../chat/there";
import { runs, type Did } from "../../chat/run";
import { agentIn, asked, AT, log, row, thereIs } from "./there";

beforeEach(() => void jest.useFakeTimers({ now: 1_800_000_600_000 }));
afterEach(() => void jest.useRealTimers());

const WORK = log([
  { type: "run-start" },
  { type: "round-start", round: 1 }, { type: "round-thinking", round: 1, thinking: "Where is it?" }, { type: "round-text", round: 1, text: "I look first." }, ...call("a", "Bash").map((one) => ({ round: 1, ...one })),
  { type: "round-start", round: 2 }, { type: "round-text", round: 2, text: "Then I change it." }, ...call("b", "Edit").map((one) => ({ round: 2, ...one })),
  { type: "round-start", round: 3 }, { type: "round-text", round: 3, text: "Report 1" },
  { type: "run-end", status: "done" },
]);
async function open(made: Pick<ReturnType<typeof thereIs>, "chats" | "agent">, all = true) {
  const leave = made.chats.showAgent(made.agent);
  await settle();
  const near = () => made.agent.near(made.agent.now.get().turns as Turn[]);
  if (all) near();
  await settle();
  for (const one of made.agent.rows.get()) if (one.kind === "fold" && !one.open) made.agent.turn(one.key);
  await settle();
  return { leave, near, lines: () => made.agent.rows.get().map(said) };
}

it("draws each thing it was asked with what was said and done for it, and its report once", async () => {
  const made = thereIs(row([asked(1), asked(2, { runId: null, toolCalls: 0, rounds: 0 })]), { logs: { 1: WORK } });
  const { lines } = await open(made);
  const all = lines();
  expect(all.filter((one) => /^ *(mine|text|call|thought):/.test(one))).toEqual(["mine: Task 1", "  thought: Where is it?", "  text: I look first.", "  call: a done", "  text: Then I change it.", "  call: b done", "text: Report 1", "mine: Task 2", "text: Report 2"]);
  const notes = all.filter((one) => one.startsWith("note:")).join("\n");
  expect(notes).toMatch(/Task[^]*It went to the main agent[^]*Follow-up/);
  expect(made.agent.now.get()).toMatchObject({ state: "there", earlier: 0, live: null });
  // The chat's own addresses are not asked for what is the agent's.
  expect(made.asked.filter((path) => /transcript|\/turns\//.test(path))).toEqual([]);
  expect(made.pages).toEqual([]);
});

it("keeps what did not move as it is, as the agent is read again", async () => {
  const made = thereIs(row([asked(1), asked(2)]), { logs: { 1: WORK, 2: WORK } });
  await open(made);
  const before = [...made.agent.rows.get()];
  made.its.row = row([asked(1), asked(2, { delivery: "sent" }), asked(3, { runId: null, status: "running", endedAt: null, report: undefined, delivery: null })]);
  made.agent.again();
  await settle();
  const after = made.agent.rows.get();
  expect(before.filter((one) => one.turn.n === 1).every((one) => after.includes(one))).toBe(true);
  expect(after.map(said).join("\n")).toMatch(/Sent to the main agent[^]*Task 3/);
  expect(made.asked.filter((path) => path.includes("/r1/events"))).toHaveLength(1);
});

it("says why one failed, and that one was stopped", async () => {
  const made = thereIs(row([asked(1, { status: "stopped", report: "As far as I came" }), asked(2, { status: "failed", error: "The model is gone", report: undefined, runId: null })]));
  const { lines } = await open(made);
  const all = lines().join("\n");
  expect(all).toMatch(/stopped[^]*As far as I came|As far as I came[^]*stopped/i);
  expect(all).toMatch(/fault: .*(The model is gone|failed)/i);
});

it("shows its answer where no log of its run is kept, and does not ask for that for ever", async () => {
  const made = thereIs(row([asked(1)]));
  const { lines } = await open(made);
  expect(lines().filter((one) => /reading|call/.test(one))).toEqual([]);
  expect(lines()).toContain("text: Report 1");
  const asks = made.asked.length;
  await settle(20_000);
  expect(made.asked.length - asks).toBeLessThan(3);
});

it("follows its run, and has its report as that ends while it is open", async () => {
  const run = runs();
  const made = agentIn(run, row([asked(1, { runId: "r9", status: "running", endedAt: null, report: undefined, delivery: null })]));
  const { lines } = await open(made, false);
  for (const one of [{ type: "round-start", round: 1 }, { word: "text", text: "I look first." }, "stop", { type: "round-text", round: 1, text: "I look first." }, ...call("a", "Bash").map((one) => ({ round: 1, ...one }))] as Did[]) run.does(one);
  await settle();
  expect(made.agent.now.get().live).toBeTruthy();
  expect(lines().join("\n")).toMatch(/I look first\.[^]*a done/);
  for (const one of [{ type: "round-start", round: 2 }, { word: "text", text: "Report 1" }, "stop", { type: "round-text", round: 2, text: "Report 1" }] as Did[]) run.does(one);
  made.its.row = row([asked(1, { runId: "r9" })]);
  run.ends();
  await settle(3000);
  expect(made.agent.now.get().live).toBeNull();
  const all = lines();
  expect(all.filter((one) => one.includes("Report 1"))).toHaveLength(1);
  expect(all.join("\n")).toMatch(/It went to the main agent/);
});

it("is read again as its machine tells that it moved, and says when it is gone", async () => {
  const made = thereIs(row([asked(1)]), { logs: { 1: WORK } });
  const { leave, lines } = await open(made);
  made.its.row = row([asked(1), asked(2, { runId: null })]);
  made.moved(2);
  await settle();
  expect(lines()).toContain("text: Report 2");
  made.its.row = null;
  made.moved(3);
  await settle();
  expect(made.agent.now.get().state).toBe("gone");
  leave();
  const asks = made.asked.length;
  made.moved(4);
  await settle();
  expect(made.asked.filter((path) => path === AT).length).toBeGreaterThan(0);
  expect(made.asked.slice(asks).filter((path) => path === AT)).toEqual([]);
});
