import { barLines, branches, keepLines, type Line } from "../../src/chats/lines";
import { FIRST_VIEW, type Desk, type View } from "../../src/chats/types";
import { sampleRows } from "../../src/sample/desk";
import { given } from "./given";

const { desk: made } = given();
const desk = made.get();
const lines = (view: Partial<View> = {}, of: Desk = desk) => barLines(of, { ...FIRST_VIEW, ...view });
const short = (key: string) => key.replace(/^m:(\w+)\/(chat|thread|project):/, "$1 ").replace("repo:github.com/you/", "");
const said = (list: Line[]) => list.map((line) => {
  if (line.kind === "section") return line.title.toUpperCase();
  if (line.kind === "finished") return `- ${line.n} finished${line.open ? ", open" : ""}`;
  if ("chat" in line) return `${"step" in line && line.step ? `${"-".repeat(line.step)} ` : ""}${short(line.chat)}`;
  return short(line.id);
});
const ROWS = {
  now: ["NOW", "now/needs", "pc touch", "mac mob", "- srv night", "- mac and", "- mac ios", "- pc sync", "srv crab", "now/works", "pc bake", "now/done", "mac store"],
  library: ["LIBRARY", "library/agents", "library/skills", "library/memory", "library/plugins", "library/artifacts", "library/accounts"],
};

it("draws the left bar in the desktop's order, its first two projects open", () => {
  expect(said(lines())).toEqual([
    ...ROWS.now, "PINNED", "mac arena", "SPACES", "space/m:pc/project:launch-week",
    "PROJECTS", "project/orbit-drift", "pc warden", "mac ship", "project/filament", "pc launch", "pc cache", "pc rel", "project/crab-game",
    ...ROWS.library,
  ]);
  expect(lines()[0]).toMatchObject({ waiting: 3, open: true, quiet: false });
});

it("opens a lead's threads, and those finished behind a line of their own", () => {
  const lead = "m:pc/chat:launch";
  const under = (view: Partial<View>) => said(lines(view)).slice(said(lines(view)).indexOf("pc launch"), said(lines(view)).indexOf("pc cache"));
  expect(under({ open: [lead] })).toEqual(["pc launch", "- 3 finished"]);
  expect(under({ open: [lead], finished: [lead] })).toEqual(["pc launch", "- 3 finished, open", "- pc press", "-- mac frames", "- pc price"]);
  const folded = lines().find((line) => line.kind === "chat" && line.chat === lead);
  expect(folded).toMatchObject({ threads: 3, lead: false, said: "3 threads", stack: ["m:pc/chat:press", "m:mac/chat:frames", "m:pc/chat:price"] });
  expect(lines({ open: [lead] }).find((line) => line.kind === "chat" && line.chat === lead)).toMatchObject({ lead: true, stack: [] });
});

/** What stands from the projects' head to the Library's. */
const listed = (view: Partial<View>, o: Parameters<typeof given>[0] = {}) => {
  const all = lines(view, given({ ...o, view }).desk.get());
  const from = all.findIndex((line) => line.id === "Projects");
  return all.slice(from, all.findIndex((line) => line.id === "Library"));
};

it("lists the projects under each machine's name, and says why one has none there", () => {
  const rows = { ...sampleRows(Date.now(), 0), srv: [] };
  expect(said(listed({ group: "machine" }, { rows }))).toEqual([
    "PROJECTS", "machine/pc", "project/m:pc/project:orbit-drift", "pc warden", "project/m:pc/project:filament", "pc launch", "pc cache", "pc rel", "project/m:pc/project:crab-game",
    "machine/mac", "project/m:mac/project:orbit-drift", "project/m:mac/project:filament", "project/m:mac/project:crab-game", "machine/srv", "none/srv",
  ]);
  expect(listed({ group: "machine" }, { rows }).at(-1)).toMatchObject({ words: "No chats there yet" });
  const { all } = given().machines.get();
  expect(said(listed({ group: "machine" }, { all: all!.slice(0, 1) }))).toEqual(said(listed({}, { all: all!.slice(0, 1) })));
});

it("lists every chat by its time, a Space's too, or by when it began", () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 29, 15) });
  const { all } = given().machines.get();
  const began: Record<string, number> = { warden: 28, rel: 29, launch: 1, cache: 2, sky: 3, tide: 4 };
  const pc = sampleRows(Date.now(), 180).pc!.map((row) => (row.id === `chat:${row.chain}` && began[row.chain] ? { ...row, created: new Date(2026, 11, began[row.chain]!).getTime() } : row));
  const by = (view: Partial<View>) => listed({ group: "time", ...view }, { all: all!.slice(0, 1), rows: { pc } });
  expect(said(by({})).slice(0, 8)).toEqual(["CHATS", "time/Today", "pc launch", "pc sky", "pc cache", "pc warden", "time/Yesterday", "pc rel"]);
  expect(by({}).find((line) => line.id === "m:pc/chat:warden")).toMatchObject({ dated: true });
  expect(by({}).at(-1)).toMatchObject({ kind: "older", project: "time", shown: 50 });
  expect(by({ older: { time: 100 } }).at(-1)).toMatchObject({ kind: "chat" });
  expect(said(by({ sort: "created", older: { time: 100 } })).filter((line) => !/ x\d+$/.test(line))).toEqual([
    "CHATS", "time/Today", "pc rel", "time/Yesterday", "pc warden", "time/This week", "time/This month", "pc tide", "pc sky", "pc cache", "pc launch",
  ]);
  jest.useRealTimers();
});

it("puts Now under the projects where that is asked for", () => {
  const all = said(lines({ nowTop: false }));
  expect([all[0], all.slice(-ROWS.library.length - ROWS.now.length)]).toEqual(["PINNED", [...ROWS.now, ...ROWS.library]]);
});

it("says that a list holds nothing", () => {
  const none = { rows: { pc: [], mac: [], srv: [] } };
  expect(listed({}, none).slice(1)).toEqual([{ kind: "none", id: "none", words: "No chats yet" }]);
  expect(listed({ archived: true }, none).slice(1)).toEqual([{ kind: "none", id: "none", words: "No archived chats" }]);
});

it("says what of the archived chats is still to come, and of which machine", () => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  const old = { ...sampleRows(Date.now(), 0).pc!.find((row) => row.id === "chat:rel")!, id: "shelf:old", chain: "old", archived: true };
  const made = given({ view: { archived: true }, rows: { pc: [old], mac: [], srv: [] } });
  const words = (view: Partial<View> = {}) => {
    made.view.set({ group: "project", ...view });
    return barLines(made.desk.get(), made.view.get()).flatMap((line) => (line.kind === "none" ? [line.words] : []));
  };
  expect(words()).toEqual([]);
  made.lacks.set({ by: { mac: "all", srv: "all" } });
  expect(words()).toEqual(["Reading the archived chats…"]);
  expect(words({ group: "machine" })).toEqual(["Reading the archived chats…", "Reading the archived chats…"]);
  expect(words({ machine: "pc" })).toEqual([]);
  made.view.set({ machine: "" });
  made.stand("mac", false);
  made.stand("srv", false);
  words();
  jest.advanceTimersByTime(7_000);
  expect(words()).toEqual(["The archived chats of MacBook Pro and build-1 server come once they answer"]);
  expect(words({ group: "machine" })).toEqual(["MacBook Pro's archived chats come once it answers", "build-1 server's archived chats come once it answers"]);
  made.lacks.set({ by: { pc: "older" } });
  expect(words()).toEqual(["The newest 600 are here. Search finds the older ones"]);
  made.lacks.set({ by: {} });
  expect(words({ group: "machine" })).toEqual(["No archived chats", "No archived chats"]);
  made.close();
  jest.useRealTimers();
});

it("moves today's chats to yesterday at midnight, though nothing else moved", () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 29, 23, 58) });
  const made = given({ view: { group: "time" }, all: given().machines.get().all!.slice(0, 1), rows: { pc: sampleRows(Date.now(), 0).pc!.filter((row) => row.id === "chat:cache") } });
  const heard = jest.fn();
  made.desk.subscribe(heard);
  const names = () => made.desk.get().times.map(({ name }) => name);
  expect(names()).toEqual(["Today"]);
  jest.advanceTimersByTime(3 * 60_000);
  expect([heard.mock.calls.length > 0, names()]).toEqual([true, ["Yesterday"]]);
  made.close();
  jest.useRealTimers();
});

it("draws each row's piece of the lines that join a family, whatever follows it", () => {
  //  0  lead
  //  1  ├ a           2  │ └ a's own     3  │   └ its agent
  //  1  ├ b           1  └ c             2    ├ d       2    └ e
  expect(branches([1, 2, 3, 1, 1, 2, 2])).toEqual([
    { step: 1, lead: true, last: false, past: 0 },
    { step: 2, lead: true, last: true, past: 0b10 },
    { step: 3, lead: false, last: true, past: 0b10 },
    { step: 1, lead: false, last: false, past: 0 },
    { step: 1, lead: true, last: true, past: 0 },
    { step: 2, lead: false, last: false, past: 0 },
    { step: 2, lead: false, last: true, past: 0 },
  ]);
});

it("folds what is folded, by hand or for now, and says how many more there are", () => {
  const folded = given({ view: { nowOpen: false } }).desk.get();
  expect(said(lines({ nowOpen: false, projects: { "repo:github.com/you/orbit-drift": false, "repo:github.com/you/crab-game": true } }, folded)).slice(0, 7)).toEqual(["NOW", "PINNED", "mac arena", "SPACES", "space/m:pc/project:launch-week", "PROJECTS", "project/orbit-drift"]);
  expect(barLines(folded, FIRST_VIEW)[0]).toMatchObject({ waiting: 3 });
  const many = given({ rows: sampleRows(Date.now(), 130) }).desk.get();
  const project = "repo:github.com/you/five-hundred";
  const at = (view: Partial<View>) => lines({ projects: { [project]: true }, ...view }, many);
  expect(at({}).find((line) => line.kind === "older")).toMatchObject({ project, n: 80, shown: 50 });
  expect(at({ older: { [project]: 100 } }).find((line) => line.kind === "older")).toMatchObject({ n: 30, shown: 100 });
  expect(at({ older: { [project]: 150 } }).filter((line) => line.kind === "chat" && line.chat.includes("chat:x"))).toHaveLength(130);
});

it("names each line once", () => {
  const all = given({ rows: sampleRows() });
  const keys = all.desk.get().projects.map((p) => p.id);
  const every = barLines(all.desk.get(), { ...FIRST_VIEW, projects: Object.fromEntries(keys.map((key) => [key, true])), older: Object.fromEntries(keys.map((key) => [key, 999])), open: Object.keys(all.desk.get().chats), finished: Object.keys(all.desk.get().chats) });
  expect(every.length).toBeGreaterThan(520);
  expect(new Set(every.map((line) => line.id)).size).toBe(every.length);
});

it("asks for a first machine where none is paired, and waits where that is not known yet", () => {
  expect(lines({}, { ...desk, machines: [] })).toEqual([{ kind: "alone", id: "alone" }]);
  expect(lines({}, { ...desk, machines: null })).toEqual([]);
  expect(said(lines({}, { ...desk, unheard: ["srv"] }))).toContain("unheard/srv");
  expect(lines({}, given({ rows: { pc: [], mac: [], srv: [] } }).desk.get())[0]).toMatchObject({ kind: "section", quiet: true });
});

it("keeps every line a step more does not touch, and the whole list where none is", () => {
  const was = lines();
  expect(keepLines(was, lines({}, { ...desk, told: { ...desk.told, "m:mac/chat:and": { ...desk.told["m:mac/chat:and"]!, fact: "step 32" } } }))).toBe(was);
  const next = keepLines(was, lines({ open: ["m:mac/chat:arena"] }));
  expect(next).not.toBe(was);
  expect(next.filter((line) => !was.includes(line)).map((line) => line.id)).toEqual(["pinned/m:mac/chat:arena", "pinned/m:mac/chat:arena/finished"]);
});
