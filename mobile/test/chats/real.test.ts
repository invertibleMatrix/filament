/** @jest-environment node */
// The left bar of a real Filament on scratch data (test/transport/real.mjs): a chat begun, at work, and done.
import { rmSync } from "node:fs";
import type { Machine } from "../../modules/filament-transport";
import { createDesk } from "../../src/chats/gather";
import { keptView } from "../../src/chats/view";
import { createKept, type Kept } from "../../src/store/kept";
import { createStore, type Reads } from "../../src/store/store";
import type { Desk } from "../../src/chats/types";
import type { Phone } from "../../src/wire/phone";
import { createWire, type Wire } from "../../src/wire/wire";
import { onDisk } from "../store/files";
import { filament, until } from "../wire/filament";
import { overNode } from "../wire/node";

jest.setTimeout(60_000);

const net = overNode();
const files = onDisk();
const phone: Phone = { touchedAt: () => 0, sight: (heard) => (heard(true), () => {}), network: () => () => {} };
let there: Awaited<ReturnType<typeof filament>>;
let wire: Wire;
let kept: Kept;
let made: ReturnType<typeof createDesk>;
let desk: Reads<Desk>;
let id: string;

beforeAll(async () => {
  there = await filament();
  const { machine } = await net.transport.pair("pair", there, await there.tell("/code"), "Galaxy");
  id = machine!.id;
  const machines = createStore<{ all: readonly Machine[] | null }>({ all: null });
  wire = createWire({ transport: net.transport, phone, tab: "phone" });
  kept = createKept({ files, wire, machines, phone });
  made = createDesk({ machines, feeds: kept.feeds, library: kept.library, view: keptView(kept, machines).view, phone, lacks: createStore({}) });
  desk = made.desk;
  machines.set({ all: [machine!] });
  wire.machines([machine!]);
});
afterAll(async () => {
  made?.close();
  wire?.close();
  await kept?.close();
  await there?.stop();
  rmSync(files.folder, { recursive: true, force: true });
});

it("lists a chat in its project, in Now while it works, and among the done once it has", async () => {
  expect(desk.get().unheard).toEqual([id]);
  const chat = `m:${id}/chat:${await there.tell("/chat")}`;
  await until("the chat", () => desk.get().chats[chat]);
  const home = () => desk.get().projects.find((p) => p.rows.some((row) => row.key === chat));
  const group = () => desk.get().now.find((row) => row.key === chat)?.group;
  expect([home(), group(), desk.get().unheard]).toMatchObject([{ chats: 1 }, undefined, []]);
  const answered = wire.at(id)!.call(`/api/sessions/${chat.split(":").at(-1)}/turns`, { headers: { "content-type": "application/json" }, body: JSON.stringify({ content: "wait for me", stream: true }) });
  await until("its row at work", () => group() === "works");
  expect(desk.get().told[chat]).toMatchObject({ running: true, fact: expect.stringMatching(/./) });
  expect(home()).toBeUndefined();
  await until("the model asked", () => there.tell("/waits"));
  await there.tell("/answer");
  await answered;
  await until("its row done", () => group() === "done");
  expect(desk.get().chats[chat]).toMatchObject({ on: { model: "m-1" }, running: false });
});

it("counts what its Library holds", async () => {
  await until("the counts", () => kept.library.get().by[id]?.countedAt);
  const counts = Object.fromEntries(desk.get().library.map((row) => [row.id, row.n]));
  expect(counts).toEqual({ agents: expect.any(Number), skills: expect.any(Number), memory: expect.any(Number), plugins: expect.any(Number), artifacts: expect.any(Number), accounts: null });
  expect(kept.library.get().by[id]!.spaces).toEqual([]);
});
