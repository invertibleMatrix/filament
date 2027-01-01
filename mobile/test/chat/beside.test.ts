// What stands beside an open chat's words: asked of its machine, and what the strip and the Status sheet make of it.
import { createBeside } from "../../src/chat/beside";
import { besideTurn, capsuleOf, runsOf } from "../../src/chat/runs";

const chain = "c 1";
const FIGURES = { agent: true, who: "Claude Code" };
const quiet = { turns: [], rest: {}, live: null };

it("asks for what is looked at, once more where it moved meanwhile, and keeps what stood where it cannot be read", async () => {
  const asked: string[] = [];
  let commands: unknown = { commands: [{ id: "a", command: "npm test" }] };
  const beside = createBeside({ ask: async (path) => { asked.push(path); if (commands instanceof Error) throw commands; return commands; }, chain, folder: () => "" });
  beside.look("commands");
  beside.look("commands");
  beside.look("commands");
  await new Promise((done) => setTimeout(done, 0));
  expect(asked).toEqual(["/api/sessions/c%201/commands", "/api/sessions/c%201/commands"]);
  const was = beside.now.get().commands;
  expect(was).toHaveLength(1);
  // The same words again are the same: nothing that is drawn of them is drawn anew.
  commands = { commands: [{ id: "a", command: "npm test" }] };
  beside.look("commands");
  await new Promise((done) => setTimeout(done, 0));
  expect(beside.now.get().commands).toBe(was);
  commands = new Error("Lost");
  beside.look("commands");
  await new Promise((done) => setTimeout(done, 0));
  expect(beside.now.get().commands).toBe(was);
});

it("asks for no place of a chat that works in no folder", async () => {
  const asked: string[] = [];
  const beside = createBeside({ ask: async (path) => void asked.push(path), chain, folder: () => "" });
  beside.look("place");
  await new Promise((done) => setTimeout(done, 0));
  expect(asked).toEqual([]);
});

it("counts who works beside the turn, and says what the chat does by it", () => {
  const agent = (id: string, status = "running", more: object = {}) => ({ id, status, description: `Agent ${id}`, startedAt: 1, ...more });
  const runs = runsOf({ ...quiet, rest: { commands: [{ id: "x", command: "npm run dev" }] } } as never, { agents: { subagents: [agent("a"), agent("b", "done")], queued: 2 }, agentsAt: 1, commands: null, goal: null, place: null, seen: null, browser: null, switching: null }, FIGURES as never, "");
  expect(besideTurn(runs)).toBe(2);
  expect(capsuleOf(runs, 2)).toMatchObject({ state: "working", lead: "Working", more: "1 agent · 1 command" });
  expect(runs).toMatchObject({ subagentsQueued: 2, coder: { name: "Claude Code" } });
  // What its machine says of the commands themselves stands over what came with the chat's words.
  const none = runsOf({ ...quiet, rest: { commands: [{ id: "x", command: "npm run dev" }] } } as never, { agents: null, agentsAt: 0, commands: [], goal: null, place: null, seen: null, browser: null, switching: null }, FIGURES as never, "");
  expect(besideTurn(none)).toBe(0);
  expect(capsuleOf(none, 2).state).toBe("idle");
});

it("says what comes later where nothing runs", () => {
  const at = new Date(2027, 0, 1, 15, 40).getTime();
  const runs = runsOf({ ...quiet, rest: { wakeAgain: { at } } } as never, { agents: null, agentsAt: 0, commands: null, goal: null, place: null, seen: null, browser: null, switching: null }, FIGURES as never, "");
  expect(capsuleOf(runs, at - 60 * 60_000)).toMatchObject({ state: "later", lead: "Tries again" });
});
