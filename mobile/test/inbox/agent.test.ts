import { agentInfo, agentPath } from "../../src/model/agent";

const ref = { agentId: "worker", sessionId: "chat:1", machineId: "mac", version: 1 };
const agent = { id: ref.agentId, chainId: ref.sessionId, exchanges: [{ report: "Earlier" }, { prompt: "Latest", rounds: 2 }] };
const reply = (subagent: unknown) => ({ status: 200, body: JSON.stringify({ subagent }) });

it("checks the chat and worker before showing the newest exchange", () => {
  expect(agentPath(ref)).toBe("/api/sessions/chat%3A1/subagents/worker");
  expect(() => agentPath({ ...ref, agentId: "../bad" })).toThrow();
  expect(() => agentInfo(reply({ ...agent, id: "sibling" }), ref)).toThrow();
  expect(() => agentInfo(reply({ ...agent, chainId: "other" }), ref)).toThrow();
  const info = agentInfo(reply(agent), ref);
  expect(info.exchanges[0]).toEqual({ prompt: "Latest", report: "", stats: "2 rounds" });
  expect(info.exchanges[1].report).toBe("Earlier");
});
