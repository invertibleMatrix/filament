/** @jest-environment node */
// The archived chats and the transcripts, as they are read beside a machine's feed: when, of which machine, and again when.
import { FIRST_VIEW, type View } from "../../src/chats/types";
import type { Row } from "../../src/store/disk";
import type { Feed } from "../../src/store/feeds";
import { createShelf } from "../../src/store/shelf";
import { createStore } from "../../src/store/store";
import type { Phone } from "../../src/wire/phone";
import { createWire, type Wire } from "../../src/wire/wire";
import { PC, played, reply } from "../wire/machine";

const MAC = { ...PC, id: "mac", name: "MacBook Pro", origins: ["https://10.0.0.3:4888"] };
const phone: Phone = { touchedAt: () => 0, sight: (heard) => (heard(true), () => {}), network: () => () => {} };
const pass = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
const feedOf = (rows: readonly Row[]): Feed => ({ rows: Object.fromEntries(rows.map((row) => [row.id, row])), version: "a.1", current: true, at: 0 });
const session = (id: string, more: object = {}) => ({ id, title: id, kind: "interactive", project: "app", projectName: "app", cwd: "/app", lastAt: 1000, archived: true, ...more });
const chat = (chain: string, more: object = {}): Row => ({ id: `chat:${chain}`, chain, title: chain, projectId: "app", when: 1, ...more });
const APP: Row = { id: "project:app", project: "app", name: "app" };

let there: ReturnType<typeof played>;
let wire: Wire;
let view: ReturnType<typeof createStore<View>>;
let feeds: ReturnType<typeof createStore<{ by: Record<string, Feed> }>>;
let shelf: ReturnType<typeof createShelf>;
/** What a machine's list answers, by what was asked of it. */
let sessions: (machine: string, asked: URLSearchParams) => object[] | number;
/** What was asked for since last looked at. */
const reads = () => there.play.asked.splice(0).filter(({ path }) => path.startsWith("/api/memory/sessions?")).map(({ machine, path }) => [machine, new URL(path, "http://x").searchParams] as const);
const asks = () => reads().map(([machine, asked]) => `${machine} ${asked.get("archived") ?? asked.get("kind")}${asked.get("project") ? ` ${asked.get("project")}` : ""}${asked.get("offset") === "0" ? "" : ` ${asked.get("offset")}`}`);
const beside = (machine = "pc") => Object.keys(shelf.now.get().by[machine]?.rows ?? {}).filter((id) => /^(shelf|inside):/.test(id));
const say = (machine: string, rows: readonly Row[]) => feeds.set(({ by }) => ({ by: { ...by, [machine]: { ...by[machine]!, rows: { ...by[machine]!.rows, ...Object.fromEntries(rows.map((row) => [row.id, row])) } } } }));

beforeEach(async () => {
  jest.useFakeTimers({ now: 1_000_000 });
  there = played();
  sessions = () => [session("old")];
  const answer = there.transport.request;
  there.transport.request = (id, machine, ask) => {
    there.play.answer = ({ path }) => {
      const said = path.startsWith("/api/memory/sessions?") ? sessions(machine, new URL(path, "http://x").searchParams) : [];
      return typeof said === "number" ? reply({}, said) : reply({ sessions: said });
    };
    return answer(id, machine, ask);
  };
  view = createStore<View>({ ...FIRST_VIEW });
  feeds = createStore<{ by: Record<string, Feed> }>({ by: { pc: feedOf([APP, chat("new")]), mac: feedOf([]) } });
  wire = createWire({ transport: there.transport, phone, tab: "phone" });
  wire.machines([PC, MAC]);
  shelf = createShelf({ wire, feeds, view });
  await pass(50);
});
afterEach(() => {
  shelf.close();
  wire.close();
  jest.useRealTimers();
});

it("reads what is asked for, once, and lets it go when it is asked for no more", async () => {
  await pass(120_000);
  expect([asks(), shelf.lacks.get()]).toEqual([[], {}]);
  view.set({ archived: true });
  expect(shelf.lacks.get()).toEqual({ pc: "all", mac: "all" });
  await pass(10);
  expect([asks(), beside(), shelf.lacks.get()]).toEqual([["pc only", "mac only"], ["shelf:old"], {}]);
  await pass(300_000);
  expect(asks()).toEqual([]);
  view.set({ archived: false });
  expect(beside()).toEqual([]);
});

it("reads again only where the lists themselves moved", async () => {
  view.set({ archived: true });
  await pass(10);
  asks();
  // The load, a step in Now, a chat at work: no chat came or went.
  for (let i = 0; i < 5; i++) {
    say("pc", [{ id: "load", cpu: i }, { id: "now:chat:new", chain: "new", fact: `step ${i}` }, chat("new", { when: 2 + i })]);
    await pass(30_000);
  }
  expect(asks()).toEqual([]);
  say("pc", [chat("newer")]);
  await pass(29_000);
  expect(asks()).toEqual([]);
  await pass(1_100);
  expect(asks()).toEqual(["pc only"]);
  // Rounds and agents come of a chat's work.
  view.set({ archived: false, agents: true });
  await pass(10);
  expect(asks()).toEqual(["pc tick,subagent", "mac tick,subagent"]);
  say("pc", [chat("new", { when: 90 })]);
  await pass(30_100);
  expect(asks()).toEqual(["pc tick,subagent"]);
});

it("asks nothing of a machine that is not listed, and waits for none", async () => {
  view.set({ archived: true, machine: "pc" });
  expect(shelf.lacks.get()).toEqual({ pc: "all" });
  await pass(10);
  expect([asks(), shelf.lacks.get()]).toEqual([["pc only"], {}]);
  view.set({ machine: "" });
  await pass(10);
  expect([asks(), beside("mac")]).toEqual([["mac only"], ["shelf:old"]]);
});

it("reads the archived projects whole, and no other goes missing with one that cannot be read", async () => {
  say("pc", [{ ...APP, id: "project:a", project: "a", archived: true }, { ...APP, id: "project:b", project: "b", archived: true }]);
  sessions = (machine, asked) => (machine === "mac" ? [] : asked.get("project") === "a" ? 500 : asked.get("project") === "b" ? [session("in-b", { project: "b", archived: false })] : [session("old")]);
  view.set({ archived: true });
  await pass(10);
  expect(asks().sort()).toEqual(["mac only", "pc all a", "pc all b", "pc only"]);
  expect([beside(), shelf.lacks.get()]).toEqual([["shelf:old", "shelf:in-b"], {}]);
  // Brought back, its chats are the feed's to list.
  say("pc", [{ ...APP, id: "project:b", project: "b" }]);
  expect(beside()).toEqual(["shelf:old"]);
});

it("keeps the transcripts of an archived project out of the lists", async () => {
  sessions = () => [session("round", { kind: "tick", archived: false }), session("agent", { kind: "subagent", archived: false, project: "a" })];
  say("pc", [{ ...APP, id: "project:a", project: "a", archived: true }]);
  view.set({ agents: true });
  await pass(10);
  expect(beside()).toEqual(["inside:round"]);
  say("pc", [{ ...APP, archived: true }]);
  expect(beside()).toEqual([]);
});

it("reads on as soon as a line that broke under it is back", async () => {
  const works = sessions;
  sessions = () => 503;
  view.set({ archived: true });
  await pass(10);
  expect([asks(), shelf.lacks.get()]).toEqual([["pc only", "mac only"], { pc: "all", mac: "all" }]);
  sessions = works;
  await pass(1_000);
  expect(asks()).toEqual([]);
  there.play.cut();
  await pass(5_000);
  expect([asks().sort(), shelf.lacks.get()]).toEqual([["mac only", "pc only"], {}]);
});

it("reads the newest of them, and says that there are older ones", async () => {
  const all = Array.from({ length: 700 }, (_, i) => session(`s${i}`));
  sessions = (machine, asked) => (machine === "mac" ? all.slice(0, 200) : all.slice(Number(asked.get("offset")), Number(asked.get("offset")) + 200));
  view.set({ archived: true, machine: "pc" });
  await pass(10);
  expect([asks(), beside().length, shelf.lacks.get()]).toEqual([["pc only", "pc only 200", "pc only 400"], 600, { pc: "older" }]);
});
