import { FIRST_VIEW, type Desk, type Family } from "../../src/chats/types";
import { MACHINES } from "../../src/sample/desk";
import { given } from "./given";

let made: ReturnType<typeof given>;
beforeEach(() => jest.useFakeTimers({ now: 1_800_000_000_000 }));
afterEach(() => {
  made.close();
  jest.useRealTimers();
});
const short = (key: string) => key.replace(/^m:(\w+)\/(chat|thread):/, "$1 ");
const family = ({ key, threads, finished }: Pick<Family, "key" | "threads" | "finished">): unknown =>
  [short(key), ...threads.map((t) => `${"-".repeat(t.step)} ${short(t.key)}${t.of ? ` (${t.of})` : ""}`), ...(finished.length ? [`${finished.length} finished: ${finished.map((t) => short(t.key))}`] : [])];
const now = (desk: Desk) => desk.now.map((row) => [row.group, ...(family(row) as string[])]);
const projects = (desk: Desk) => Object.fromEntries(desk.projects.map((p) => [p.name, p.rows.map(family)]));

it("lays every machine's chats out as one left bar, a family over its machines as one", () => {
  made = given();
  const desk = made.desk.get();
  expect(now(desk)).toEqual([
    ["needs", "pc touch"],
    ["needs", "mac mob", "- srv night", "- mac and", "- mac ios", "- pc sync"],
    ["needs", "srv crab"],
    ["works", "pc bake"],
    ["done", "mac store"],
  ]);
  expect(desk).toMatchObject({ needs: 3, earlier: 0, quiet: false, unheard: [] });
  expect(desk.pinned.map(family)).toEqual([["mac arena", "2 finished: mac props,pc sky"]]);
  expect(projects(desk)).toEqual({
    filament: [["pc launch", "3 finished: pc press,mac frames,pc price"], ["pc cache"], ["pc rel"]],
    "orbit-drift": [["pc warden"], ["mac ship"]],
    "crab-game": [["pc tide"]],
  });
  expect(desk.spaces).toMatchObject([{ id: "m:pc/project:launch-week", name: "Launch week", stack: [], more: 0 }]);
  expect(desk.library.map((x) => [x.id, x.n])).toEqual([["agents", 6], ["skills", 19], ["memory", 214], ["plugins", 3], ["artifacts", 47], ["accounts", null]]);
});

it("says of each chat what its row shows", () => {
  made = given();
  const { chats, told, machines } = made.desk.get();
  expect(chats["m:pc/chat:warden"]).toMatchObject({ title: "Warden boss balance", project: "orbit-drift", where: "balance/warden", apart: { text: "↑4", title: "4 commits not on main" }, on: { model: "deepseek-v4.1-pro" }, runs: { name: "Main PC", icon: "monitor", tone: "blue", off: false, going: false } });
  // A thread that runs elsewhere names the machine it runs on, and its record there names whose agents began it.
  expect(chats["m:mac/chat:sky-there"]).toMatchObject({ thread: true, runs: { name: "Main PC" } });
  expect(chats["m:pc/chat:sky"]).toMatchObject({ from: "From MacBook Pro's agents", runs: { name: "Main PC" } });
  expect(chats["m:srv/chat:crab"]).toMatchObject({ badge: "needs" });
  expect(told["m:srv/chat:crab"]).toMatchObject({ fact: "The last run failed", tone: "err", badge: "err", running: false });
  expect(told["m:mac/chat:and"]).toMatchObject({ fact: "step 31", tone: "", running: true });
  expect(told["m:mac/chat:mob"]!.fact).toBe("4 threads · step 4");
  expect(told["m:mac/chat:store"]).toMatchObject({ badge: "unread" });
  expect(machines!.map((m) => [m.name, m.icon, m.tone, m.away])).toEqual([["Main PC", "monitor", "blue", false], ["MacBook Pro", "laptop", "purple", false], ["build-1 server", "server", "teal", false]]);
});

it("hands back all that a step more did not touch, and the same desk where nothing on it moved", () => {
  made = given();
  const was = made.desk.get();
  made.say("mac", [{ id: "now:chat:and", fact: "step 32" }]);
  const next = made.desk.get();
  expect(next).not.toBe(was);
  expect(next.told["m:mac/chat:and"]!.fact).toBe("step 32");
  for (const key of ["chats", "machines", "now", "pinned", "spaces", "projects", "library", "unheard"] as const) expect([key, next[key] === was[key]]).toEqual([key, true]);
  expect(Object.keys(next.told).filter((key) => next.told[key] !== was.told[key])).toEqual(["m:mac/chat:and"]);
  // Told again, of another object and with nothing new in it.
  made.say("mac", [{ id: "now:chat:and" }, { id: "chat:ship" }]);
  expect(made.desk.get()).toBe(next);
  made.say("mac", [{ id: "chat:ship", title: "Ship upgrades" }]);
  const named = made.desk.get();
  expect(Object.keys(named.chats).filter((key) => named.chats[key] !== next.chats[key])).toEqual(["m:mac/chat:ship"]);
  expect(named.projects).toBe(next.projects);
});

it("shows an agent that asks as a row of its own, and those at work under their chat", () => {
  made = given();
  made.say("pc", [
    { id: "now:chat:bake", under: [{ key: "t:a1", thread: "a1", name: "Light tester", at: 5, ranOn: { model: "gpt-6.3-astra" } }, { key: "t:a2", thread: "a2", name: "Mine", at: 6, yours: true }] },
    { id: "now:thread:a3", key: "thread:a3", chain: "bake", thread: "a3", agent: "Shader reader", group: "needs", title: "Shader reader", project: "orbit-drift", fact: "asks to read a file", tone: "asks", at: Date.now(), under: [] },
  ]);
  const desk = made.desk.get();
  expect(now(desk)).toContainEqual(["needs", "pc a3"]);
  expect(now(desk)).toContainEqual(["works", "pc bake", "- pc a1", "- pc a2"]);
  expect(desk.chats["m:pc/thread:a3"]).toMatchObject({ agent: "a3", chain: "bake", title: "Shader reader" });
  expect(desk.told["m:pc/thread:a2"]).toMatchObject({ fact: "yours", running: true });
});

it("shows a flow that asks beside its chat at work, each with what it says", () => {
  made = given();
  made.say("pc", [{ id: "now:flow:f1", key: "flow:f1", chain: "bake", thread: null, group: "needs", title: "Bake the arena lighting", project: "orbit-drift", fact: "Review the plan", tone: "asks", icon: "waypoints", at: Date.now(), under: [] }]);
  const desk = made.desk.get();
  expect(now(desk).filter(([, key]) => /bake|flow/.test(key!))).toEqual([["needs", "m:pc/flow:f1"], ["works", "pc bake"]]);
  expect(desk.told["m:pc/flow:f1"]).toMatchObject({ fact: "Review the plan", tone: "needs", badge: "needs", running: false });
  expect(desk.told["m:pc/chat:bake"]).toMatchObject({ fact: "step 12", tone: "", running: true });
  expect(desk.chats["m:pc/flow:f1"]).toMatchObject({ machine: "pc", chain: "bake", agent: null, on: { model: "gpt-6.3-astra" } });
  // Under its project, with Now folded, its chat says that it waits.
  made.view.set({ nowOpen: false });
  expect(made.desk.get().chats["m:pc/chat:bake"]).toMatchObject({ badge: "needs", running: false });
});

it("says when a chat whose agent comes back by itself does so", () => {
  made = given();
  const due = { at: Date.now() + 18 * 60_000, note: "look at the build" };
  made.say("pc", [{ id: "now:chat:bake", fact: "comes back at 14:32", due }]);
  expect(made.desk.get().told["m:pc/chat:bake"]!.due).toEqual(due);
});

it("lists a chat at work that is not among those its machine told", () => {
  made = given();
  made.say("pc", [{ id: "now:chat:old", key: "chat:old", chain: "old", thread: null, group: "works", title: "An old chat", project: "filament", fact: "step 1", tone: "", at: Date.now(), under: [] }]);
  expect(made.desk.get().chats["m:pc/chat:old"]).toMatchObject({ title: "An old chat", agent: null });
});

it("lists one machine alone, and all of them once that one is let go of", () => {
  made = given({ view: { machine: "pc" } });
  const pc = made.desk.get();
  const machine = (key: string) => pc.chats[key]!.machine;
  expect(new Set([...pc.now, ...pc.pinned, ...pc.projects.flatMap((p) => p.rows)].map((row) => machine(row.key)))).toEqual(new Set(["pc"]));
  expect(Object.values(pc.chats).every((chat) => (chat.machine === "pc") === (chat.runs === null))).toBe(true);
  expect(pc.machines).toHaveLength(3);
  made.view.set({ machine: "srv" });
  expect(made.desk.get().library.map((x) => x.n)).toEqual([null, null, null, null, null, null]);
  made.machines.set({ all: MACHINES.filter((m) => m.id !== "srv") });
  expect(Object.keys(made.desk.get().chats)).toContain("m:mac/chat:ship");
  expect(Object.keys(made.desk.get().chats)).not.toContain("m:srv/chat:crab");
});

it("greys a machine that has not answered for a while, and none for as long as the app was out of sight", () => {
  made = given();
  const away = () => made.desk.get().machines!.filter((m) => m.away).map((m) => m.id);
  const heard = jest.fn();
  made.desk.subscribe(heard);
  made.stand("mac", false);
  expect(away()).toEqual([]);
  heard.mockClear();
  jest.advanceTimersByTime(6_100);
  expect(heard).toHaveBeenCalled();
  expect(away()).toEqual(["mac"]);
  expect(made.desk.get().chats["m:mac/chat:ship"]!.runs!.off).toBe(true);
  // Out of sight every line ends.
  made.sight(false);
  jest.advanceTimersByTime(10_000);
  made.stand("pc", false);
  made.desk.get();
  jest.advanceTimersByTime(3_600_000);
  made.sight(true);
  expect(away()).toEqual(["mac"]);
  jest.advanceTimersByTime(3_000);
  made.stand("pc", true);
  jest.advanceTimersByTime(60_000);
  expect(away()).toEqual(["mac"]);
  // One that dropped just before the app went out of sight had its time to come back cut short.
  made.stand("mac", true);
  made.stand("srv", false);
  made.desk.get();
  jest.advanceTimersByTime(3_000);
  made.sight(false);
  jest.advanceTimersByTime(3_600_000);
  made.sight(true);
  expect(away()).toEqual([]);
  jest.advanceTimersByTime(6_100);
  expect(away()).toEqual(["srv"]);
});

it("keeps what was done for a quiet minute, and looks again by itself once it is over", () => {
  made = given();
  made.desk.subscribe(() => {});
  made.desk.get();
  made.say("pc", [], ["now:chat:bake"]);
  expect(now(made.desk.get())).toContainEqual(["done", "pc bake"]);
  jest.advanceTimersByTime(61_000);
  expect(now(made.desk.get()).flat()).not.toContain("pc bake");
  expect(projects(made.desk.get())["orbit-drift"]).toContainEqual(["pc bake"]);
});

it("says whom it never heard, and names a machine to a project another has the name of", () => {
  made = given({ rows: { pc: [], mac: [] } });
  expect(made.desk.get()).toMatchObject({ unheard: ["srv"], quiet: true, projects: [] });
  made.say("pc", [{ id: "project:site", project: "site", name: "H:\\work\\site", seen: 5, remoteKey: null }]);
  made.say("mac", [{ id: "project:site", project: "site", name: "/Users/me/site", seen: 6, remoteKey: null }, { id: "project:app", project: "app", name: "app", seen: 4, remoteKey: null }]);
  expect(made.desk.get().projects.map((p) => [p.name, p.on])).toEqual([["site", ["mac"]], ["site", ["pc"]], ["app", []]]);
});

it("says a Space's chats by its marks alone, as the desktop's bar does", () => {
  const chat = { id: "chat:lw", chain: "lw", title: "Post the news", project: "Launch week", projectId: "launch-week", when: Date.now(), kind: "interactive" };
  made = given({ view: { nowOpen: false } });
  made.say("pc", [chat, { id: "now:chat:lw", key: "chat:lw", chain: "lw", thread: null, group: "works", title: chat.title, project: "Launch week", fact: "step 2", tone: "", at: Date.now(), under: [] }]);
  const desk = made.desk.get();
  expect(desk.now).toEqual([]);
  expect(desk.spaces[0]).toMatchObject({ stack: ["m:pc/chat:lw"], said: "1 working in it" });
  expect(desk.projects.map((p) => p.name)).not.toContain("Launch week");
  // Folded, Now still says how many wait, and its chats wear their marks at home.
  expect(desk.needs).toBe(3);
  expect(desk.projects.find((p) => p.name === "orbit-drift")!.stack.map(short)).toEqual(["pc touch", "pc bake"]);
  expect(desk.projects.find((p) => p.name === "orbit-drift")!.said).toBe("A chat in it waits for you · 1 working in it");
});

it("knows of no machine before the phone has read which it has", () => {
  made = given();
  made.machines.set({ all: null });
  made = given({ all: null as never });
  expect(made.desk.get().machines).toBeNull();
  expect(made.view.get()).toEqual(FIRST_VIEW);
});
