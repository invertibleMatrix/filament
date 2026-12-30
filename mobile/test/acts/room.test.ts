// Room made, and work ended, because the person said so: what the machine is asked, and what is said of it.
import { createRoom } from "../../src/acts/room";
import { createRuns } from "../../src/acts/runs";
import { Refused, type Send } from "../../src/acts/send";

const C = { machine: "pc", chain: "c" };
function acts(says: Record<string, unknown> = {}) {
  const asked: [string, unknown][] = [];
  const send: Send = async (at, path, { method = "GET", body } = {}) => {
    asked.push([`${method} ${path}`, body]);
    const said = says[path.split("/").at(-1)!];
    if (said instanceof Error) throw said;
    return { at, said: said ?? {} };
  };
  return { asked, does: { ...createRoom({ send }), ...createRuns({ send }) } };
}
const ONCE = { writer: "model" as const, model: "glm-5.3" };
const COMPACTION = { method: "fold", fromTurn: 1, toTurn: 4, before: 168_000, after: 21_000 };

it("makes room as it is told to, and takes it back", async () => {
  const { does, asked } = acts({ compact: { compaction: COMPACTION, boundary: { id: 7, undoable: true } }, undo: { undone: { fromTurn: 1, toTurn: 4 } } });
  const { words, undo } = await does.compact(C, { method: "summary", way: "self", once: ONCE });
  expect(words).toMatch(/1.*4/);
  expect((await undo!()).words).toBe("Undone: turns 1–4 are back as they were");
  expect(asked).toEqual([["POST /sessions/c/compact", { method: "summary", way: "self", once: ONCE }], ["POST /sessions/c/compactions/7/undo", {}]]);
});

it("names no side model where no method of Filament's takes one, and waits for the turn's end where it is told to", async () => {
  const { does, asked } = acts({ compact: { compaction: COMPACTION, boundary: { id: 7, undoable: false } } });
  const done = await does.compact(C, { way: "own", once: ONCE }, true);
  expect(done.undo).toBeUndefined();
  expect(asked).toEqual([["POST /sessions/c/compact", { way: "own", onceTurnEnds: true }]]);
});

it("says that it was stopped, and refuses in the machine's words", async () => {
  expect((await acts({ compact: new Refused("Stopped.", 409, { stopped: true }) }).does.compact(C)).words).toMatch(/stopped/i);
  await expect(acts({ compact: new Refused("Nothing to compact.", 409, {}) }).does.compact(C)).rejects.toThrow("Nothing to compact.");
});

it("asks the turn that runs for its next step, by how the chat makes room", async () => {
  const { does, asked } = acts();
  const [folds, sums] = [await does.compactAtStep(C, "r 1", true), await does.compactAtStep(C, "r 1", false)];
  expect(folds.words).not.toBe(sums.words);
  expect(asked[0]).toEqual(["POST /runs/r%201/steer", { kind: "compact", text: "", from: "harness" }]);
});

it("ends what works beside the chat by its own name", async () => {
  const { does, asked } = acts({ hold: { drive: { round: 3 } } });
  expect((await does.stopCommand(C, "a/1", "npm run dev")).words).toBe("Stopped “npm run dev”");
  await does.stopAgent(C, "b");
  await does.stopTask(C, "t");
  await does.dropAgain(C);
  expect((await does.holdGoal(C, "r1")).words).toContain("round 3");
  expect((await does.cancelBack(C)).words).toBe("");
  expect(asked).toEqual([
    ["POST /sessions/c/commands/a%2F1/stop", {}], ["POST /sessions/c/subagents/b/stop", {}], ["POST /sessions/c/agent-tasks/t/stop", {}], ["POST /sessions/c/stop", {}],
    ["POST /sessions/c/goal/hold", { revision: "r1" }], ["POST /sessions/c/come-back/cancel", {}],
  ]);
});
