// The graph's rows and lanes: all it needs stands above a task, a line goes from each to what needs it, and three lanes
// are the most.
import { foldable, MOST, rowsOf, type PlanRow, type Task, widest } from "../../../src/panes/plan/lanes";

const task = (id: string, needs: string[] = [], state = "waiting", more: object = {}): Task => ({ id, name: id, state, needs, ...more });
const rows = (tasks: Task[], open = true) => rowsOf(tasks, () => open);
const ids = (all: PlanRow[]) => all.map(({ task }) => task.id).join(" ");
/** The rows as they would be read on paper: each lane, and the mark. */
const drawn = (all: PlanRow[]) => all.map(({ task, lanes, inner }) => {
  const line = (of: typeof lanes) => Array.from({ length: MOST + 1 }, (_, i) => (i === of.at ? "o" : of.by.includes(i) ? "|" : of.into.includes(i) ? "'" : " ")).join("").trimEnd();
  return `${line(lanes)} ${inner ? `[${line(inner)}] ` : ""}${task.id}${lanes.more ? ` +${lanes.more}` : ""}`;
});

it("draws one line of work down one lane", () => {
  expect(drawn(rows([task("a"), task("b", ["a"]), task("c", ["a", "b"])]))).toEqual(["o a", "o b", "o c"]);
});

it("opens a lane for a branch, and closes it where the branches meet", () => {
  expect(drawn(rows([task("a"), task("b", ["a"]), task("c", ["a"]), task("d", ["b", "c"]), task("e")]))).toEqual(["o a", "|o b", "o| c", "o' d", "o e"]);
});

it("puts what is over first, and never a task above what it needs", () => {
  const all = [task("x"), task("y", ["x"]), task("a", [], "done"), task("b", ["a"], "done"), task("z", ["b", "y"])];
  expect(ids(rows(all))).toBe("a b x y z");
});

it("says how many of its needs have no line, where three lanes are taken", () => {
  const all = [...["a", "b", "c", "d", "e"].map((id) => task(id)), task("z", ["a", "b", "c", "d", "e"])];
  const made = rows(all);
  expect(drawn(made)).toEqual(["o a", "|o b", "||o c", "|||o d", "|||o e", "o'' z +2"]);
  expect(widest(made)).toBe(4);
});

it("stands a step's sub-tasks under it, and a need of one of them is a line into the step", () => {
  const all = [task("s", [], "running"), task("s1", [], "done", { under: "s" }), task("s2", ["s1", "w"], "waiting", { under: "s" }), task("w"), task("after", ["s2"])];
  expect(drawn(rows(all))).toEqual(["o w", "o s", "| [o] s1", "| [o] s2", "o after"]);
  expect(drawn(rows(all, false))).toEqual(["o w", "o s", "o after"]);
});

it("folds what is over at the top, all but the newest", () => {
  const done = ["a", "b", "c", "d"].map((id, i, all) => task(id, i ? [all[i - 1]] : [], "done"));
  expect(foldable(rows([...done, task("e", ["d"])]))).toBe(3);
  expect(foldable(rows([...done.slice(0, 3), task("e", ["c"])]))).toBe(0);
  expect(foldable(rows([task("s", [], "done"), ...["s1", "s2", "s3"].map((id) => task(id, [], "done", { under: "s" })), ...done]))).toBe(7);
});

it("stands a loop of needs all the same, each once", () => {
  expect(ids(rows([task("a", ["b"]), task("b", ["a"]), task("c", ["a"])])).split(" ").sort()).toEqual(["a", "b", "c"]);
});

it("lays out a hundred and fifty tasks in a moment", () => {
  const all = Array.from({ length: 150 }, (_, i) => task(`t${i}`, [i - 1, i - 7, i - 13].filter((n) => n >= 0).map((n) => `t${n}`), i < 60 ? "done" : "waiting"));
  const from = performance.now();
  const made = rows(all);
  expect(performance.now() - from).toBeLessThan(200);
  const at = new Map(made.map(({ task }, i) => [task.id, i]));
  for (const { task } of made) for (const need of task.needs) expect(at.get(need)!).toBeLessThan(at.get(task.id)!);
});
