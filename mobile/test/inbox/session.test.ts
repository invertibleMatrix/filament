import { readUsage, sessionPath, verifyOwner } from "../../src/model/session";

const group = {
  requests: 1, pricedRequests: 1, unpricedRequests: 0,
  tokens: { input: 23, output: 4, cacheRead: 12, cacheWrite: 5 },
};
const cost = {
  ...group, children: { ...group, pricedRequests: 0, unpricedRequests: 1 },
  cheap: { ...group, pricedRequests: 0 }, totalUsd: 0.001, coverage: { ringCapped: true },
};
const sample = {
  identity: { chainId: "a:1" }, activity: { turns: 3, toolLegs: 5 },
  inForce: { graph: { goal: "private" } }, cost,
};
const read = (extra: object) => readUsage({ status: 200, body: JSON.stringify({ ...sample, ...extra }) }, "a:1");

it("requires one local row even if the other machine is unreachable", () => {
  const check = (sessions: unknown[]) => verifyOwner({ status: 200, body: JSON.stringify({ sessions }) }, "a:1");
  const chat = { id: "a:1" };
  expect(() => check([chat])).not.toThrow();
  for (const rows of [[], [chat, chat], [{ id: "elsewhere" }], [{ ...chat, archived: true }],
    [{ ...chat, away: { standing: "held" } }], [{ ...chat, there: null }]]) {
    expect(() => check(rows)).toThrow();
  }
});

it("keeps cache counts separate and reports only known costs across the three request groups", () => {
  expect(sessionPath("a:1")).toBe("/api/sessions/a%3A1");
  expect(read({})).toEqual({
    turns: 3, toolRounds: 5, direct: 1, agents: 1, memory: 1, input: 69, output: 12, cacheRead: 36, cacheWrite: 15,
    usd: 0.001, unpriced: 1, pending: 1, capped: true,
  });
  expect(read({ cost: { ...cost, totalUsd: 0, pricedRequests: 0, unpricedRequests: 1 } }).usd).toBeNull();
  expect(read({ cost: { ...cost, totalUsd: 0 } }).usd).toBe(0);
});

it("rejects a different chat, unavailable coverage and malformed counts without supplying invented zeros", () => {
  for (const extra of [
    { identity: { chainId: "elsewhere" } }, { inForce: { archived: true } }, { away: true },
    { activity: {} }, { cost: { ...cost, children: undefined } }, { cost: { ...cost, coverage: {} } },
    { cost: { ...cost, tokens: { ...group.tokens, input: -2 } } }, { cost: { ...cost, unpricedRequests: 4 } },
    { cost: { ...cost, unpricedRequests: 1 } },
  ]) expect(() => read(extra)).toThrow();
});
