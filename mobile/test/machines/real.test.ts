/** @jest-environment node */
// Pairing with a real Filament, on scratch data: by the link it writes, as it is, and what becomes of the pairing.
import { hostOf, readAddress, readScan, type Link } from "../../src/machines/link";
import { createMachines, type Machines } from "../../src/machines/machines";
import type { Phone } from "../../src/wire/phone";
import { createWire, type Wire } from "../../src/wire/wire";
import { filament, until } from "../wire/filament";
import { overNode } from "../wire/node";

jest.setTimeout(60_000);

const phone: Phone = { touchedAt: Date.now, sight: (heard) => (heard(true), () => {}), network: () => () => {} };
let there: Awaited<ReturnType<typeof filament>>;
let wire: Wire;
let machines: Machines;
const devices = () => there.tell("/devices");
const all = () => machines.now.get().all!;

beforeAll(async () => { there = await filament(); });
afterAll(() => there?.stop());
beforeEach(async () => {
  const { transport } = overNode();
  wire = createWire({ transport, phone, tab: "phone" });
  machines = createMachines({ transport, wire });
  await machines.load();
});
afterEach(() => {
  machines.close();
  wire.close();
});
/** Its own link, to where the test's Filament listens: this computer alone. */
const link = async (): Promise<Link> => {
  const [first] = await there.tell("/links");
  const read = readScan(first ?? `${there.origin}/ui/pair.html#code=${await there.tell("/code")}&fp=${there.print.replaceAll(":", "")}`);
  if (typeof read === "string") throw new Error(`Read as ${read}: ${first}`);
  return { ...read, origin: there.origin };
};
const pairs = async () => {
  const at = await link();
  const { id } = await machines.pair(at, await machines.meet(at), "My phone");
  await until("what it says of itself", () => machines.now.get().about[id]);
  return id;
};

it("reads the computer's own link, pairs by it, and learns its ways", async () => {
  const at = await link();
  expect(at.print).toBe(there.print.replaceAll(":", "").toLowerCase());
  const who = await machines.meet(at);
  expect(who).toMatchObject({ had: false, name: expect.any(String) });
  const machine = await machines.pair(at, who, await machines.phone());
  expect(machine).toMatchObject({ id: who.id, name: who.name, scope: "full" });
  expect(await devices()).toEqual(["Galaxy"]);
  await until("what it says of itself", () => machines.now.get().about[who.id]);
  expect(machines.now.get().about[who.id]).toEqual({ old: false, platform: process.platform });
  expect(wire.at(who.id)!.standing.get()).toMatchObject({ state: "live", way: there.origin });
  expect(all()[0]!.origins).toContain(there.origin);
  // Its code worked once.
  await expect(machines.pair(at, who, "Another")).rejects.toMatchObject({ next: "code" });
  expect(await devices()).toEqual(["Galaxy"]);
  expect(await machines.meet(at)).toMatchObject({ had: true });

  expect(await machines.forget(who.id)).toBe(true);
  expect([all(), await devices()]).toEqual([[], []]);
});

it("reads the certificate of a typed address, which is the one the computer shows", async () => {
  const typed = readAddress(there.origin.replace("https://", ""))!;
  expect(hostOf(typed.origin)).toBe("127.0.0.1");
  const print = await machines.certificate(typed);
  expect(print).toBe(there.print.replaceAll(":", "").toLowerCase());
  await expect(machines.meet({ ...typed, print: "00".repeat(32) })).rejects.toMatchObject({ next: "code" });
});

it("pairs again in the first pairing's place, and stays", async () => {
  const pair = async () => {
    const at = await link();
    return machines.pair(at, await machines.meet(at), "Galaxy");
  };
  const first = await pair();
  await until("its line", () => wire.at(first.id)?.standing.get().state === "live");
  const again = await pair();
  expect([again.id, again.device === first.device]).toEqual([first.id, false]);
  await until("one device there", async () => (await devices()).length === 1);
  await until("its line again", () => wire.at(first.id)?.standing.get().state === "live");
  await wire.at(first.id)!.request("/api/state");
  expect(machines.now.get()).toMatchObject({ all: [{ device: again.device }], gone: null });
  await machines.forget(first.id);
});

it("a phone let look there says so, and one signed out there is let go of here", async () => {
  const at = { ...(await link()), code: await there.tell("/code-view") };
  const { id, name } = await machines.pair(at, await machines.meet(at), "Galaxy");
  await until("what it says of itself", () => machines.now.get().about[id]);
  expect(all()).toMatchObject([{ scope: "view", origins: [there.origin] }]);
  await there.tell("/revoke");
  await until("its going", () => machines.now.get().gone);
  expect(machines.now.get()).toMatchObject({ all: [], gone: { id, name } });
});

it("pairs with the person's other machine by the word of the one it has, and again after that one; let go of on one, it is on both", async () => {
  expect(await machines.others(await pairs())).toEqual([]);
  const laptop = await filament("Laptop");
  try {
    const say = (who: unknown) => encodeURIComponent(JSON.stringify(who));
    await there.tell(`/joined?${say(await laptop.tell(`/join?${say(await there.tell("/who"))}`))}`);
    const pc = await pairs();
    const [other] = await machines.others(pc);
    expect(other).toMatchObject({ name: "Laptop", renews: false });
    expect(await machines.pairOther(pc, other!, "My phone")).toMatchObject({ id: other!.id, name: "Laptop", scope: "full", origins: [laptop.origin] });
    await until("its line", () => wire.at(other!.id)?.standing.get().state === "live");
    expect(await laptop.tell("/devices")).toContain("My phone");

    // Paired anew with the first, the other's pairing goes over to the new one.
    await pairs();
    expect(await machines.others(pc)).toEqual([{ ...other, renews: true }]);
    await machines.pairOther(pc, other!, "My phone");
    await until("the old one's end", async () => (await laptop.tell("/devices")).filter((name: string) => name === "My phone").length === 1);
    expect(all().map(({ name }) => name).sort()).toEqual(["Laptop", "PC"]);

    await there.tell("/revoke?My%20phone");
    await until("its end on both", () => !all().length);
  } finally {
    await laptop.stop();
  }
});
