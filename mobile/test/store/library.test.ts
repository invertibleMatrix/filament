/** @jest-environment node */
import { rmSync } from "node:fs";
import type { Machine } from "../../modules/filament-transport";
import { createKept, type Kept } from "../../src/store/kept";
import { createStore } from "../../src/store/store";
import type { Phone } from "../../src/wire/phone";
import { createWire, type Wire } from "../../src/wire/wire";
import { PC, played, reply } from "../wire/machine";
import { onDisk, type OnDisk } from "./files";

const pass = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
const some = (n: number) => Array.from({ length: n }, () => ({}));
const LISTS: Record<string, unknown> = {
  "/api/spaces": { own: [{ project: "p1", name: "Launch week", folder: "H:/launch" }], open: { p1: 3, p4: 0 }, back: { p2: 2, p3: 0 } },
  "/api/agents": { shipped: some(4), saved: some(2), plugins: some(1) },
  "/api/skills?place=all": { skills: some(19) },
  "/api/memory/claims/scopes": { scopes: [{ claims: 180 }, { claims: 34 }] },
  "/api/plugins/installed": { plugins: some(1) },
  "/api/mcp-servers?scope=all": { servers: some(2) },
  "/api/mcp-servers/where": { held: some(1) },
  "/api/artifacts": { artifacts: some(47) },
};
const COUNTS = { agents: 7, skills: 19, memory: 214, plugins: 4, artifacts: 47 };

let files: OnDisk;
let there: ReturnType<typeof played>;
let wire: Wire;
let kept: Kept;
let shown: (now: boolean) => void;
const open = () => {
  const machines = createStore<{ all: readonly Machine[] | null }>({ all: null });
  const heard = new Set<(now: boolean) => void>();
  shown = (now) => { for (const hear of heard) hear(now); };
  const phone: Phone = { touchedAt: () => 0, sight: (hear) => { heard.add(hear); hear(true); return () => void heard.delete(hear); }, network: () => () => {} };
  wire = createWire({ transport: there.transport, phone, tab: "phone" });
  kept = createKept({ files, wire, machines, phone });
  return (all: readonly Machine[]) => { machines.set({ all }); wire.machines(all); };
};
const shut = async () => {
  wire.close();
  await kept.close();
};
const paths = () => there.play.asked.splice(0).map((ask) => ask.path).filter((path) => path in LISTS);
const said = () => kept.library.get().by.pc;

beforeEach(() => {
  jest.useFakeTimers({ now: 1_000_000 });
  files = onDisk();
  there = played();
  there.play.answer = ({ path }) => reply(LISTS[path] ?? {}, LISTS[path] ? 200 : 404);
});
afterEach(async () => {
  await shut();
  jest.useRealTimers();
  rmSync(files.folder, { recursive: true, force: true });
});

it("reads a machine's Spaces and counts as its line comes up, and opens on them the next time", async () => {
  const pair = open();
  pair([PC]);
  await pass();
  expect(paths().sort()).toEqual(Object.keys(LISTS).sort());
  expect(said()).toEqual({ spaces: [{ project: "p1", name: "Launch week" }], spaced: ["p1", "p4"], back: ["p2"], counts: COUNTS, countedAt: 1_000_000 });
  await shut();
  open();
  expect(said()!.counts).toEqual(COUNTS);
});

it("reads the Spaces again once the feed says they moved, and the counts only after a while", async () => {
  open()([PC]);
  await pass();
  paths();
  const { key } = there.play.said.find(({ op }) => op === "feed");
  const say = (moved: number) => there.play.say({ key, feed: { version: `a.${moved}`, whole: false, rows: [{ id: "spaces", moved }], gone: [] } });
  say(1);
  await pass();
  expect(paths()).toEqual(["/api/spaces"]);
  say(1);
  shown(false);
  shown(true);
  await pass();
  expect(paths()).toEqual([]);
  await pass(600_000);
  paths();
  shown(true);
  await pass();
  expect(paths()).not.toContain("/api/spaces");
  expect(said()!.countedAt).toBeGreaterThanOrEqual(1_600_000);
});

it("leaves a count blank that the machine does not say to this phone, and as it was where it did not answer", async () => {
  there.play.answer = ({ path }) => (path === "/api/agents" ? reply({}, 403) : reply(LISTS[path] ?? {}));
  open()([PC]);
  await pass();
  expect(said()!.counts).toEqual({ ...COUNTS, agents: null });
  await pass(600_000);
  there.play.answer = ({ path }) => {
    if (path === "/api/artifacts") throw Object.assign(new Error(), { code: "cut" });
    return path === "/api/memory/claims/scopes" ? reply({ error: "the archive is shut" }, 503) : reply(path === "/api/agents" ? { saved: some(3) } : LISTS[path] ?? {});
  };
  shown(true);
  await pass();
  expect(said()!.counts).toEqual({ ...COUNTS, agents: 3 });
});

it("asks again for what it could not read only after a while, however much moves meanwhile", async () => {
  there.play.answer = ({ path }) => (path === "/api/artifacts" ? Promise.reject(Object.assign(new Error(), { code: "late" })) : path === "/api/spaces" ? reply({}, 500) : reply(LISTS[path] ?? {}));
  open()([PC]);
  await pass();
  expect(paths()).toHaveLength(8);
  expect(said()).toMatchObject({ spaces: [], counts: { agents: 7, memory: 214 } });
  const { key } = there.play.said.find(({ op }) => op === "feed");
  const say = (at: number) => there.play.say({ key, feed: { version: `a.${at}`, whole: false, rows: [{ id: "load", at }], gone: [] } });
  for (let i = 1; i < 5; i++) {
    say(i);
    await pass(1000);
  }
  expect(paths()).toEqual([]);
  there.play.answer = ({ path }) => reply(LISTS[path] ?? {});
  await pass(600_000);
  say(9);
  await pass();
  expect(said()).toMatchObject({ spaces: [{ name: "Launch week" }], counts: COUNTS });
});

it("puts no older answer over a newer one", async () => {
  const answers: ((own: unknown[]) => void)[] = [];
  there.play.answer = ({ path }) => (path === "/api/spaces" ? new Promise((done) => answers.push((own) => done(reply({ own })))) : reply(LISTS[path] ?? {}));
  open()([PC]);
  await pass();
  const { key } = there.play.said.find(({ op }) => op === "feed");
  there.play.say({ key, feed: { version: "a.1", whole: false, rows: [{ id: "spaces", moved: 1 }], gone: [] } });
  await pass();
  expect(answers).toHaveLength(2);
  answers[1]!([{ project: "p2", name: "New" }]);
  await pass();
  answers[0]!([{ project: "p1", name: "Old" }]);
  await pass();
  expect(said()!.spaces).toEqual([{ project: "p2", name: "New" }]);
});

it("forgets a machine with its pairing", async () => {
  const pair = open();
  pair([PC]);
  await pass();
  pair([]);
  await pass();
  expect(kept.library.get().by).toEqual({});
  await shut();
  open();
  expect(kept.library.get().by).toEqual({});
});
