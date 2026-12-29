import { rmSync } from "node:fs";
import { act, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import type { Machine } from "../../modules/filament-transport";
import { createKept, type Kept } from "../../src/store/kept";
import { createStore, useStore } from "../../src/store/store";
import type { Phone } from "../../src/wire/phone";
import { createWire, type Wire } from "../../src/wire/wire";
import { PC, played } from "../wire/machine";
import { killed, onDisk, type OnDisk } from "./files";

const MAC = { ...PC, id: "mac", name: "MacBook" };
const pass = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
const row = (id: string, title = id) => ({ id, title });

let files: OnDisk;
let there: ReturnType<typeof played>;
let wire: Wire;
let kept: Kept;
let machines: ReturnType<typeof createStore<{ all: readonly Machine[] | null }>>;
let hide: (shown: boolean) => void;
const phone: Phone = { touchedAt: () => 0, sight: (heard) => { hide = heard; heard(true); return () => {}; }, network: () => () => {} };
/** The app's own order: a machine is known, then its line is made. */
const pair = (all: readonly Machine[]) => { machines.set({ all }); wire.machines(all); };
const open = (on = files) => {
  machines = createStore<{ all: readonly Machine[] | null }>({ all: null });
  wire = createWire({ transport: there.transport, phone, tab: "phone" });
  kept = createKept({ files: on, wire, machines, phone });
};
const shut = async () => {
  wire.close();
  await kept.close();
};
const feed = (machine = "pc") => kept.feeds.get().by[machine]!;
const rows = (machine = "pc") => Object.values(feed(machine).rows).map((one) => one.title).sort();
/** What the machine says of its chats to whoever follows them. */
const say = async (version: string, said: { whole?: boolean; rows?: object[]; gone?: string[] }) => {
  there.play.say({ key: asked().key, feed: { version, whole: false, rows: [], gone: [], ...said } });
  await pass();
};
const asked = () => there.play.said.filter(({ op }) => op === "feed").at(-1);

beforeEach(() => {
  jest.useFakeTimers({ now: 1_000_000 });
  files = onDisk();
  there = played();
  open();
});
afterEach(async () => {
  await shut();
  jest.useRealTimers();
  rmSync(files.folder, { recursive: true, force: true });
});

it("opens on what it last knew, says how old that is, and asks for what moved since", async () => {
  pair([PC]);
  await pass();
  expect(asked()).toMatchObject({ since: null });
  expect(feed()).toBeUndefined();
  await say("a.1", { whole: true, rows: [row("chat:1"), row("chat:2")] });
  expect(feed()).toMatchObject({ current: true, version: "a.1" });
  await say("a.2", { rows: [row("chat:1", "moved")], gone: ["chat:2"] });
  await pass(60_000);
  await shut();

  await pass(3_600_000);
  open();
  expect([rows(), feed()]).toMatchObject([["moved"], { current: false, version: "a.2", at: 1_060_000 }]);
  pair([PC]);
  await pass();
  expect(asked()).toMatchObject({ since: "a.2" });
  expect(feed().current).toBe(false);
  await say("a.2", {});
  expect(feed().current).toBe(true);
  expect(rows()).toEqual(["moved"]);
});

it("says when the rows stopped being how things stand, and takes them up from there", async () => {
  pair([PC]);
  await pass();
  await say("a.1", { whole: true, rows: [row("chat:1")] });
  await pass(5_000);
  there.play.ways = Object.fromEntries(PC.origins.map((way) => [way, "nobody"]));
  there.play.cut();
  await pass();
  expect(feed()).toMatchObject({ current: false, at: 1_005_000 });
  there.play.ways = {};
  wire.at("pc")!.wake();
  await pass();
  expect([wire.at("pc")!.standing.get().state, feed().current, asked().since]).toEqual(["live", false, "a.1"]);
});

it("asks a machine that kept no feed again once it is back: it may be a newer Filament", async () => {
  pair([PC]);
  await pass();
  there.play.say({ key: asked().key, missing: true });
  there.play.took("feed");
  there.play.cut();
  await pass();
  expect(asked()).toMatchObject({ since: null });
});

it("is as it was wherever the app is killed, and is told the rest", async () => {
  pair([PC]);
  await pass();
  await say("a.1", { whole: true, rows: [row("chat:1", "one")] });
  await pass(2_000);
  await say("a.2", { rows: [row("chat:1", "two")] });
  const early = killed(files, "early");
  // Out of sight it is written at once: the system may end the app from then on.
  hide(false);
  await pass();
  const late = killed(files, "late");
  await shut();
  for (const [kill, title, since] of [[early, "one", "a.1"], [late, "two", "a.2"]] as const) {
    open(kill);
    expect([rows(), feed().version]).toEqual([[title], since]);
    pair([PC]);
    await pass();
    expect(asked()).toMatchObject({ since });
    await shut();
  }
  open();
});

it("writes everything again after the disk took nothing", async () => {
  pair([PC]);
  await pass();
  await say("a.1", { whole: true, rows: [row("chat:1"), row("chat:2")] });
  files.fails = new Error("database or disk is full");
  await pass(2_000);
  files.fails = null;
  await say("a.2", { rows: [row("chat:2", "moved")] });
  await shut();
  open();
  expect([rows(), feed().version]).toEqual([["chat:1", "moved"], "a.2"]);
});

it("never holds rows short of their version, where one write failed and the next was under way", async () => {
  pair([PC]);
  await pass();
  await say("a.1", { whole: true, rows: [row("chat:1", "old"), row("chat:2", "old")] });
  await pass(2_000);
  await say("a.2", { rows: [row("chat:1", "new")] });
  files.fails = new Error("database or disk is full");
  files.before = () => { files.before = () => { files.fails = null; }; };
  hide(false);
  there.play.say({ key: asked().key, feed: { version: "a.3", whole: false, rows: [row("chat:2", "new")], gone: [] } });
  hide(false);
  await pass();
  const kill = killed(files, "kill");
  await shut();
  open(kill);
  expect([feed().version, rows()]).toEqual(["a.3", ["new", "new"]]);
});

it("lets go of a machine with its pairing, on the disk too, and of none before it knows which it has", async () => {
  pair([PC, MAC]);
  await pass();
  const [first, second] = there.play.said.filter(({ op }) => op === "feed");
  for (const { key } of [first, second]) there.play.say({ key, feed: { version: "a.1", whole: true, rows: [row("chat:1")], gone: [] } });
  void kept.written.put("pc", "1", "draft", "to the PC");
  void kept.written.put("mac", "1", "draft", "to the Mac");
  await kept.keepPage("pc", "1", ["page"]);
  await pass(2_000);
  await shut();
  open();
  expect(Object.keys(kept.feeds.get().by).sort()).toEqual(["mac", "pc"]);
  pair([MAC]);
  await pass();
  expect(Object.keys(kept.feeds.get().by)).toEqual(["mac"]);
  expect([kept.written.get("pc", "1", "draft"), kept.written.get("mac", "1", "draft")]).toEqual([undefined, "to the Mac"]);
  await shut();
  open();
  expect(Object.keys(kept.feeds.get().by)).toEqual(["mac"]);
  expect([kept.written.get("pc", "1", "draft"), kept.written.get("mac", "1", "draft"), await kept.page("pc", "1")]).toEqual([undefined, "to the Mac", null]);
});

describe("what the person wrote", () => {
  it("is on the disk by the time it says so, and comes back", async () => {
    await kept.written.put("pc", "1", "sending", [{ id: "m1", text: "Do it" }]);
    const kill = killed(files, "sent");
    void kept.written.put("pc", "1", "draft", "one");
    void kept.written.put("pc", "1", "draft", "one two");
    await kept.written.put("pc", "1", "sending", undefined);
    await shut();
    open(kill);
    expect([kept.written.get("pc", "1", "sending"), kept.written.get("pc", "1", "draft")]).toEqual([[{ id: "m1", text: "Do it" }], undefined]);
    await shut();
    open();
    expect([kept.written.get("pc", "1", "sending"), kept.written.get("pc", "1", "draft")]).toEqual([undefined, "one two"]);
  });

  it("is held where the disk takes nothing, and written with the next", async () => {
    files.fails = new Error("database or disk is full");
    await kept.written.put("pc", "1", "draft", "first");
    expect(kept.written.get("pc", "1", "draft")).toBe("first");
    files.fails = null;
    await kept.written.put("pc", "2", "draft", "second");
    await shut();
    open();
    expect(["1", "2"].map((chat) => kept.written.get("pc", chat, "draft"))).toEqual(["first", "second"]);
  });
});

it("draws the row that moved, and no other", async () => {
  jest.useRealTimers();
  const drawn: Record<string, number> = {};
  const Row = ({ id }: { id: string }) => {
    const title = useStore(kept.feeds, (now) => now.by.pc?.rows[id])?.title;
    drawn[id] = (drawn[id] ?? 0) + 1;
    return <Text>{title}</Text>;
  };
  const tick = () => new Promise((done) => setTimeout(done, 20));
  const news = (version: string, said: object) => act(async () => { there.play.say({ key: asked().key, feed: { version, whole: false, rows: [], gone: [], ...said } }); });
  pair([PC]);
  await tick();
  const all = Array.from({ length: 500 }, (_, i) => row(`chat:${i}`));
  await news("a.1", { whole: true, rows: all });
  await render(<>{["chat:1", "chat:2", "chat:3"].map((id) => <Row key={id} id={id} />)}</>);
  expect(drawn).toEqual({ "chat:1": 1, "chat:2": 1, "chat:3": 1 });
  await news("a.2", { rows: [row("chat:2", "moved")] });
  expect(screen.getByText("moved")).toBeOnTheScreen();
  expect(drawn).toEqual({ "chat:1": 1, "chat:2": 2, "chat:3": 1 });
  // A machine that began anew says every row again.
  await news("b.1", { whole: true, rows: all.map((one) => (one.id === "chat:2" ? row("chat:2", "moved") : { ...one })) });
  await news("b.2", { rows: [row("chat:400", "far away")] });
  expect(drawn).toEqual({ "chat:1": 1, "chat:2": 2, "chat:3": 1 });
});
