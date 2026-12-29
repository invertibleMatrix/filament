/** @jest-environment node */
// The store against a real Filament on scratch data (test/transport/real.mjs): the app started, closed and started again.
import { rmSync } from "node:fs";
import type { Machine } from "../../modules/filament-transport";
import { createKept, type Kept } from "../../src/store/kept";
import { createStore } from "../../src/store/store";
import type { Phone } from "../../src/wire/phone";
import { createWire, type Wire } from "../../src/wire/wire";
import { filament, until } from "../wire/filament";
import { overNode } from "../wire/node";
import { onDisk } from "./files";

jest.setTimeout(60_000);

const net = overNode();
const files = onDisk();
const phone: Phone = { touchedAt: () => 0, sight: (heard) => (heard(true), () => {}), network: () => () => {} };
let there: Awaited<ReturnType<typeof filament>>;
let app: { wire: Wire; kept: Kept };
const start = () => {
  const machines = createStore<{ all: readonly Machine[] | null }>({ all: null });
  const wire = createWire({ transport: net.transport, phone, tab: "phone" });
  app = { wire, kept: createKept({ files, wire, machines, phone }) };
  return net.transport.machines().then((all) => { machines.set({ all }); wire.machines(all); });
};
const stop = () => {
  app.wire.close();
  return app.kept.close();
};
const feed = () => Object.values(app.kept.feeds.get().by)[0];

beforeAll(async () => {
  there = await filament();
  await net.transport.pair("pair", there, await there.tell("/code"), "Galaxy");
});
afterAll(async () => {
  await stop();
  await there?.stop();
  rmSync(files.folder, { recursive: true, force: true });
});

it("opens on the chats it had, and is told only what moved while it was closed", async () => {
  await start();
  const first = await there.tell("/chat");
  await until("the first chat", () => feed()?.rows[`chat:${first}`]);
  await stop();
  const second = await there.tell("/chat");

  const again = start();
  // There at once, before any machine was asked.
  expect(feed()).toMatchObject({ current: false, rows: { [`chat:${first}`]: { id: `chat:${first}` } } });
  const was = feed()!.rows[`chat:${first}`];
  expect(feed()!.rows[`chat:${second}`]).toBeUndefined();
  await again;
  await until("the second chat", () => feed()!.rows[`chat:${second}`]);
  expect(feed()!.current).toBe(true);
  expect(feed()!.rows[`chat:${first}`]).toBe(was);
});
