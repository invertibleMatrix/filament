import { readPlan } from "../../src/model/plan";
import { sessionPath } from "../../src/model/session";

const root = { id: "prepare", name: "Prepare", needs: [], state: "running" };
const leaf = { id: "test", name: "Run tests", state: "done", needs: [], under: "prepare" };
const data = (tasks: unknown[]) => ({
  status: 200, body: JSON.stringify({
    identity: { chainId: "chat" },
    inForce: { graph: { rev: 4, startedAt: 100, goal: "Release", tasks, planning: { at: 101 } } },
  }),
});

it("counts the work once, nests children in order and retains only displayed details", () => {
  const plan = readPlan(data([
    root, { id: "ship", name: "Ship", state: "waiting", needs: ["prepare"], ready: true, critical: true },
    { ...leaf, list: [{ text: "Check types", status: "done" }], report: { command: "private" } },
    { ...leaf, id: "skip", state: "dropped" },
  ]), "chat")!;
  expect(plan).toMatchObject({ total: 2, done: 1, status: "Awaiting approval" });
  expect(plan.tasks.map((t) => t.id)).toEqual(["prepare", "test", "skip", "ship"]);
  expect(plan.tasks[1].steps).toEqual([{ text: "Check types", status: "done" }]);
  expect(plan.tasks[3]).toMatchObject({ ready: true, critical: true, needs: ["prepare"] });
  expect(JSON.stringify(plan)).not.toContain("private");
});

it("counts the parent again when all its children are dropped and respects a blocked checklist item", () => {
  const plan = readPlan(data([
    { ...root, state: "waiting", blocked: true, ready: true }, { ...leaf, state: "dropped" },
  ]), "chat")!;
  expect(plan).toMatchObject({ total: 1, done: 0 });
  expect(plan.tasks[0]).toMatchObject({ ready: false, blocked: true });
  expect(plan.tasks[1].state).toBe("dropped");
});

it("limits steps, checklists and dependencies before expanding task details", () => {
  for (const fields of [
    { steps: Array(21).fill("extra") },
    { list: Array(31).fill({ text: "extra", status: "done" }) },
    { needs: Array(401).fill("prepare") },
  ]) expect(() => readPlan(data([root, { ...leaf, ...fields }]), "chat")).toThrow();
});

it("refuses a broken graph or an unverified owner instead of displaying an empty plan", () => {
  expect(() => sessionPath("../another")).toThrow();
  expect(() => readPlan(data([root]), "another")).toThrow();
  expect(() => readPlan({ ...data([root]), status: 403 }, "chat")).toThrow();
  for (const tasks of [[leaf], [root, root], [{ ...root, needs: ["missing"] }], [{ ...root, state: "unknown" }]]) {
    expect(() => readPlan(data(tasks), "chat")).toThrow();
  }
});
