// A chat's plan and its threads as the person meets them on the phone: the graph as it moves, a task whole, the plan
// approved or changed, work begun again; and each thread with what it asks and what it wrote.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Machine } from "../../../modules/filament-transport";
import { createActs } from "../../../src/acts/acts";
import { Asking, Lists } from "../../../src/acts/doing";
import { Refused } from "../../../src/acts/send";
import { useLists } from "../../../src/chats/desk";
import { LookProvider } from "../../../src/look/Look";
import { MineProvider, type Mine } from "../../../src/machines/mine";
import { DeepPages } from "../../../src/move/Deep";
import { PagesProvider } from "../../../src/move/Pages";
import { threadsOf, threadsSub } from "../../../src/panes/plan/ThreadsPage";
import { MenuProvider } from "../../../src/parts/Menu";
import { SheetProvider } from "../../../src/parts/Sheet";
import { ToastProvider } from "../../../src/parts/Toast";
import { MACHINES } from "../../../src/sample/desk";
import { createStore } from "../../../src/store/store";
import { machinesOf, scoped } from "../../around/there";
import { press, toast } from "../../asks/there";

const metrics = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const KEY = "m:pc/chat:touch";
const AT = { machine: "pc", chain: "touch" };
const task = (id: string, name: string, more: object = {}) => ({
  id, name, state: "waiting", by: "you", needs: [], writes: [], steps: [], check: [], reviews: [], goal: "", summary: "", why: "", acceptance: "", evidence: "", tries: 0, addedAt: 1, startedAt: 0, endedAt: 0, ready: false, ...more,
});
const graphOf = (tasks: any[], more: object = {}) => ({
  rev: 3, startedAt: 5, goal: "Make the stick steady", closed: null, held: false, planning: null, stepsOf: null, tasks, reviewRounds: 3, spentUsd: 0,
  counts: { total: tasks.length, done: tasks.filter((t) => t.state === "done").length, dropped: 0 }, ...more,
});
const DONE = { state: "done", startedAt: 1, endedAt: 600_001, summary: "Read **all** of it" };

let there: ReturnType<typeof machinesOf>;
let acts: ReturnType<typeof useLists>["acts"];
let graph: any;
let turns: any[];
let agents: any[];
let start: unknown;
let cards: unknown;
const box = { draft: jest.fn(() => ""), write: jest.fn(), post: jest.fn(), words: createStore({}), sending: () => [], queue: () => ({ items: [] }), stops: createStore({}) };
const Reach = () => {
  acts = useLists().acts;
  return null;
};
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const asks = (ask: string) => there.asked.filter((one) => one.ask.startsWith(ask));
const page = (id: string) => within(screen.getByTestId(id));
const row = (chain: string, title: string, more: object = {}) => ({ id: `chat:${chain}`, chain, title, when: 1, ...more });
const works = (chain: string) => ({ id: `now:chat:${chain}`, key: `chat:${chain}`, chain, thread: null, group: "works", title: "", fact: "", tone: "", tile: "model", at: 1, under: [] });

async function open(what: "plan" | "threads", { all = MACHINES, rows = [] }: { all?: readonly Machine[]; rows?: any[] } = {}) {
  there = machinesOf({
    "pc GET /sessions/touch/graph": (_: unknown, ask: string) => (graph instanceof Error ? graph : graph && ask.endsWith(`rev=${graph.startedAt}.${graph.rev}`) ? { same: true } : { graph }),
    "pc GET /sessions/touch/graph/kept": (_: unknown, ask: string) => (ask.includes("note=") ? { note: { text: "Stood at the **third** file" } } : { notes: [{ title: "Checkpoint 1 · 10:00", chars: 1200, at: 1 }, { title: "Design", chars: 90, at: 1 }], files: [] }),
    "pc POST /sessions/touch/graph/tasks/": () => start, "pc GET /sessions/touch/threads": { threads: [{ id: "old", title: "An old one", state: "rests", branch: "fix/old", archived: false }, { id: "gone", title: "Put away", state: "rests", archived: true }] },
    "pc GET /sessions/touch/thread-cards": () => cards, "pc GET /sessions/": { letters: [], started: [] },
  } as any, { all, rows: { pc: [row("touch", "Touch controls"), ...rows] as any } });
  const { made: has, send, wire } = there;
  const beside = { now: createStore<any>({ agents: { subagents: agents }, browser: null, place: null }), look: jest.fn() };
  const mine = {
    box, chats: { at: () => ({ folder: () => "C:/work", beside, now: createStore({ turns, live: null }), place: AT }) },
    acts: createActs({ send, changes: has.changes, box: {}, desk: has, machines: has.machines, library: has.library, lists: { again: jest.fn() } } as unknown as Parameters<typeof createActs>[0]),
    desk: has.desk, view: has.view, inbox: has.inbox, wire, send, said: there.said, notes: null, machines: { now: createStore(has.machines.get()) },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><MineProvider mine={mine}><LookProvider theme="dark"><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><DeepPages><Asking /><Reach /></DeepPages></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></LookProvider></MineProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await pass(20);
  await act(async () => acts[what](AT));
  await pass(600);
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  box.draft.mockReturnValue("");
  [turns, agents, start, cards] = [[], [], { ok: true, text: "b goes on" }, { letters: [], started: [] }];
  graph = graphOf([task("a", "Read the code", DONE), task("b", "Fix the stick", { state: "running", startedAt: 1, needs: ["a"] }), task("c", "Test it", { needs: ["b"] })]);
});
afterEach(() => jest.useRealTimers());

it("has each task with how it stands and what it waits for, and moves as the work does", async () => {
  await open("plan");
  const plan = page("plan");
  expect(plan.getByText("Make the stick steady")).toBeTruthy();
  expect(plan.getByRole("button", { name: "a Read the code, done, 10 min" })).toBeTruthy();
  expect(plan.getByRole("button", { name: /^b Fix the stick, running, between turns/ })).toBeTruthy();
  expect(plan.getByRole("button", { name: "c Test it, waiting, waits for b" })).toBeTruthy();
  graph = graphOf([graph.tasks[0], { ...graph.tasks[1], ...DONE }, { ...graph.tasks[2], ready: true }], { rev: 4 });
  await pass(31_000);
  expect(asks("GET /sessions/touch/graph").at(-1)!.ask).toBe("GET /sessions/touch/graph?rev=5.3");
  expect(plan.getByRole("button", { name: "c Test it, ready, ready to start" })).toBeTruthy();
  expect(plan.getByText(/2 of 3 done/)).toBeTruthy();
});

it("folds what was done first, and a step that is over", async () => {
  graph = graphOf([...["p", "q", "r", "s"].map((id) => task(id, `Part ${id}`, DONE)), task("z", "The step", { ...DONE, subtasks: ["z1"] }), task("z1", "Inside it", { ...DONE, under: "z" }), task("end", "Last", { ready: true })]);
  await open("plan");
  const plan = page("plan");
  expect(plan.queryByText("Part p")).toBeNull();
  expect(plan.queryByText("Inside it")).toBeNull();
  await press(plan, "Show the tasks of The step");
  expect(plan.getByText("Inside it")).toBeTruthy();
  await press(plan, "4 done before");
  expect(plan.getByText("Part p")).toBeTruthy();
});

it("sends the go for a plan that waits, or puts the words to change it in the box", async () => {
  graph = graphOf(graph.tasks, { planning: { at: 1 } });
  await open("plan");
  await press(page("plan"), "Approve");
  expect(box.post).toHaveBeenCalledWith(AT, "Go — the plan is approved.");
  box.draft.mockReturnValue("and mind the tests");
  await press(page("plan"), "Amend");
  expect(box.write).toHaveBeenCalledWith(AT, "/plan and mind the tests");
});

it("keeps the go to itself while a turn runs, and on a phone that may only look", async () => {
  graph = graphOf(graph.tasks, { planning: { at: 1 } });
  turns = [{ n: 1, status: "done", paused: true }];
  await open("plan");
  expect(page("plan").queryByText("Approve")).toBeNull();
  await screen.unmount();
  turns = [];
  await open("plan", { all: scoped(MACHINES, "view", "pc") });
  expect(page("plan").getByText("Waits for your approval")).toBeTruthy();
  expect(page("plan").queryByText("Approve")).toBeNull();
});

it("shows a task whole, and goes on to those around it", async () => {
  graph.tasks[1] = { ...graph.tasks[1], goal: "It drifts", steps: ["Look", "Mend"], acceptance: "It holds still", check: ["npm test"], writes: ["src/stick.js"] };
  await open("plan");
  await press(page("plan"), /^b Fix the stick/, 800);
  const whole = () => page("task");
  for (const words of ["Look", "It holds still", "npm test", "src/stick.js"]) expect(whole().getByText(words)).toBeTruthy();
  await press(whole(), "a Read the code, done");
  expect(whole().getByRole("button", { name: "b Fix the stick, running, between turns" })).toBeTruthy();
  await press(whole(), "Back to b");
  expect(whole().getByText("It holds still")).toBeTruthy();
});

it("leads to the agent that asks, and says what it asks", async () => {
  graph.tasks[1] = { ...graph.tasks[1], by: "sub-agent", agent: "sa_1" };
  agents = [{ id: "sa_1", status: "running", progress: { round: 2, tool: null, asking: { tool: "bash", args: "npm publish" } } }];
  await open("plan");
  await press(page("plan"), /^b Fix the stick, asks you/, 800);
  expect(page("task").getByText("Wants to run npm publish")).toBeTruthy();
  expect(page("task").getByRole("button", { name: "Answer it" })).toBeTruthy();
});

it("begins a failed task's work again, and says what came of it or why not", async () => {
  graph.tasks[1] = { ...graph.tasks[1], by: "sub-agent", state: "failed", why: "The test is red", endedAt: 2, report: null };
  await open("plan");
  await press(page("plan"), /^b Fix the stick, failed/, 800);
  expect(page("task").getByText("The test is red")).toBeTruthy();
  await press(page("task"), "Send back");
  expect(asks("POST /sessions/touch/graph/tasks/b/start")[0].body).toEqual({ fresh: false });
  expect(toast()!.getByText("b goes on")).toBeTruthy();
  start = new Refused("It runs already", 409);
  await press(page("task"), "Start fresh");
  expect(toast()!.getByText("It runs already")).toBeTruthy();
});

it("reads a paused task's checkpoint, and the other notes kept with it", async () => {
  graph.tasks[1] = { ...graph.tasks[1], state: "paused", checkpoint: { n: 1, title: "Checkpoint 1 · 10:00", at: 1 }, kept: { notes: 2, files: 0 } };
  await open("plan");
  await press(page("plan"), /^b Fix the stick, paused/, 800);
  expect(asks("GET /sessions/touch/graph/kept?note=Checkpoint")).toHaveLength(1);
  expect(page("task").getAllByText(/Checkpoint 1/)).toHaveLength(1);
  await press(page("task"), /^Design/, 800);
  expect(asks("GET /sessions/touch/graph/kept?note=Design&task=b")).toHaveLength(1);
  expect(screen.getByTestId("note")).toBeTruthy();
});

it("says where there is no plan, and why it could not be read", async () => {
  graph = null;
  await open("plan");
  expect(page("plan").getByText(/^No plan yet/)).toBeTruthy();
  await screen.unmount();
  graph = new Refused("It does not answer", 502);
  await open("plan");
  expect(page("plan").getByText("It does not answer")).toBeTruthy();
  graph = graphOf([task("a", "Read the code")]);
  await press(page("plan"), "Try again");
  expect(page("plan").getByText("Read the code")).toBeTruthy();
});

it("has each thread with its last letter, those at work first and one's own under it", async () => {
  cards = { letters: [{ type: "letter", id: "l1", at: 9, way: "in", with: { id: "x", title: "Docs", lead: false }, subject: "Done", text: "The docs are written", words: true, chars: 20 }], started: [{ type: "threads", threads: [{ id: "x", title: "Docs", on: { model: "claude-opus-5-6" }, effort: "high" }] }] };
  const rows = [row("x", "Docs", { threadOf: "touch", when: 9 }), row("y", "Engine", { threadOf: "touch", when: 2 }), row("z", "Its helper", { threadOf: "y", when: 1 }), works("y")];
  await open("threads", { rows });
  const threads = page("threads");
  const names = threads.getAllByRole("button").map((one) => String(one.props.accessibilityLabel)).filter((name) => /Working|Done/.test(name));
  expect(names.map((name) => name.split(",")[0])).toEqual(["Engine", "Its helper", "Docs", "An old one"]);
  expect(threads.getByText("The docs are written")).toBeTruthy();
  expect(threads.queryByText("Put away")).toBeNull();
  const { chats } = there.made.desk.get();
  expect(threadsSub(chats, KEY)).toBe("1 at work · 3 threads");
  expect(threadsOf(chats, KEY).map(({ step }) => step)).toEqual([1, 2, 1]);
});
