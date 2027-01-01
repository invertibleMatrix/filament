import type { Reply } from "../../modules/filament-transport";
import { createMachines, type Machines } from "../../src/machines/machines";
import type { Phone } from "../../src/wire/phone";
import { createWire, type Wire } from "../../src/wire/wire";
import { PC, reply } from "../wire/machine";
import { fault, HOME, LAN, pairable, PRINT, stranger, TAILNET } from "./there";

const LINK = { origin: LAN, print: PRINT, code: "K7QM-4XTB" };
const WHO = { id: "pc", name: "Main PC", had: false };
const pass = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
const phone: Phone = { touchedAt: () => 0, sight: (heard) => (heard(true), () => {}), network: () => () => {} };
const why = (what: Promise<unknown>) => what.then(() => "nothing", (e) => [e.next, e.message]);

let there: ReturnType<typeof pairable>;
let wire: Wire;
let machines: Machines;

beforeEach(async () => {
  jest.useFakeTimers();
  there = pairable();
  wire = createWire({ transport: there.transport, phone, tab: "phone" });
  machines = createMachines({ transport: there.transport, wire });
  await machines.load();
});
afterEach(() => {
  machines.close();
  wire.close();
  jest.useRealTimers();
});
const ways = () => machines.now.get().all!.map((machine) => machine.origins);

it("pairs, opens a line to the machine, and learns where else it answers", async () => {
  expect(machines.now.get().all).toEqual([]);
  expect((await machines.pair(LINK, WHO, "Galaxy")).name).toBe("Main PC");
  expect(there.transport.pair).toHaveBeenCalledWith(expect.any(String), { origin: LAN, print: PRINT }, "K7QM-4XTB", "Galaxy");
  await pass();
  expect(wire.at("pc")!.standing.get().state).toBe("live");
  expect(ways()).toEqual([[LAN, TAILNET]]);
  expect(there.transport.keep).toHaveBeenCalledWith("pc", [LAN, TAILNET], PRINT);
  expect(machines.now.get().about).toEqual({ pc: { old: false } });
});

it("keeps the way it came by, and the tailnet's name while Tailscale is off there", async () => {
  there.book.all = [{ ...PC, origins: ["https://pc.example.com", TAILNET] }];
  Object.assign(there.book.says, { "/api/remote/lan?firewall=0": { listening: { port: 5000 }, addresses: ["https://10.0.0.9:5000"], fingerprint: PRINT, hostOnly: null }, "/api/remote/tailscale": { address: null } });
  await machines.load();
  await pass();
  expect(ways()).toEqual([["https://10.0.0.9:5000", TAILNET, "https://pc.example.com"]]);
});

it("learns where a machine's home lets it in from anywhere, by its address and its name, until that is off there", async () => {
  there.book.all = [{ ...PC, origins: [TAILNET] }];
  there.book.says["/api/remote/lan?firewall=0"] = { listening: null, addresses: [], fingerprint: null, hostOnly: null };
  const home = { address: "81.2.69.1", name: "home.example.net", port: 24518, print: PRINT };
  const both = [TAILNET, HOME, "line://home.example.net:24518"];
  there.book.says["/api/remote/link?firewall=0"] = { on: true, line: home };
  await machines.load();
  await pass();
  expect(ways()).toEqual([both]);
  // Its certificate proves it there, as on a network.
  expect(there.transport.keep).toHaveBeenLastCalledWith("pc", ways()[0], PRINT);

  const again = async (said: unknown) => {
    if (said) there.book.says["/api/remote/link?firewall=0"] = said;
    else delete there.book.says["/api/remote/link?firewall=0"];
    await pass(61_000);
    there.play.cut();
    await pass(5_000);
    return ways()[0];
  };
  expect(await again(undefined)).toEqual(both);
  // Just started, its router has not answered yet.
  expect(await again({ on: true, line: null })).toEqual(both);
  expect(await again({ on: true, line: { ...home, name: "", port: 30000 } })).toEqual([TAILNET, "line://81.2.69.1:30000"]);
  expect(await again({ on: false, line: null })).toEqual([TAILNET]);
});

it("keeps the way in from anywhere it came by, and none where its connection knows no such way", async () => {
  there.book.says["/api/remote/link?firewall=0"] = { line: { address: "81.2.69.1", name: "", port: 24518, print: PRINT } };
  there.book.all = [{ ...PC, origins: [LAN, TAILNET, "line://old.example.net:1"] }];
  there.play.ways = { [LAN]: "nobody", [TAILNET]: "nobody" };
  await machines.load();
  await pass(2_000);
  expect(wire.at("pc")!.standing.get()).toMatchObject({ state: "live", way: "line://old.example.net:1" });
  expect(ways()).toEqual([[LAN, TAILNET, "line://old.example.net:1", HOME]]);

  there.transport.lines = undefined;
  there.play.ways = {};
  there.book.all = [{ ...PC, id: "mac", origins: [LAN] }];
  await machines.load();
  await pass();
  expect(ways()).toEqual([[LAN, TAILNET]]);
});

it.each([
  ["to itself alone", { listening: { port: 1 }, addresses: [LAN], fingerprint: PRINT, hostOnly: "WSL" }],
  ["no more", { listening: null, addresses: [], fingerprint: PRINT, hostOnly: null }],
])("takes no address of a computer that answers on its network %s", async (_when, lan) => {
  there.book.all = [{ ...PC, origins: [LAN, TAILNET] }];
  there.play.ways = { [LAN]: "nobody" };
  there.book.says["/api/remote/lan?firewall=0"] = lan;
  await machines.load();
  await pass(1_000);
  expect(ways()).toEqual([[TAILNET]]);
  expect(there.transport.keep).toHaveBeenLastCalledWith("pc", [TAILNET], null);
});

it("asks where a machine answers once a minute at most as its line comes up, now and then while it stays, and again where it could not be read", async () => {
  there.book.all = [PC];
  const asked = () => there.play.asked.filter(({ path }) => path === "/api/remote/tailscale").length;
  await machines.load();
  await pass();
  expect(asked()).toBe(1);
  there.play.cut();
  await pass(5_000);
  expect([wire.at("pc")!.standing.get().state, asked()]).toEqual(["live", 1]);
  await pass(10 * 60_000);
  expect(asked()).toBe(2);
  await pass(60_000);
  there.play.answer = () => Promise.reject(fault("cut"));
  there.play.cut();
  await pass(5_000);
  there.play.answer = ({ path }) => reply(there.book.says[path]);
  const before = asked();
  there.play.cut();
  await pass(5_000);
  expect(asked()).toBe(before + 1);
});

it("a phone that only looks is told no other way, and asks for none", async () => {
  there.book.all = [{ ...PC, scope: "view", origins: [LAN] }];
  await machines.load();
  await pass();
  expect(there.play.asked.map(({ path }) => path)).toEqual(["/api/remote/me"]);
  expect([ways(), machines.now.get().about]).toEqual([[[LAN]], { pc: { old: false } }]);
});

it("knows a Filament from before the feed", async () => {
  there.book.all = [PC];
  there.book.says["/api/remote/me"] = { desk: ["group"] };
  await machines.load();
  await pass();
  expect(machines.now.get().about).toEqual({ pc: { old: true } });
});

it("lets a machine go once it says the phone is let in no more, and for no other answer", async () => {
  there.book.all = [PC];
  await machines.load();
  await pass();
  for (const answer of [reply({}, 401), reply({ error: "host not allowed" }, 403), reply({}, 500)]) {
    there.play.answer = () => answer;
    await wire.at("pc")!.request("/api/state");
    await pass(20_000);
  }
  expect(machines.now.get()).toMatchObject({ all: [{ id: "pc" }], gone: null });
  there.play.answer = stranger;
  await wire.at("pc")!.request("/api/state");
  await pass();
  expect(machines.now.get()).toMatchObject({ all: [], gone: { id: "pc", name: "Main PC" } });
  expect([there.book.all, wire.at("pc")]).toEqual([[], undefined]);
  machines.read();
  expect(machines.now.get().gone).toBeNull();
});

it("asks once more before it lets a machine go, for as long as nobody answers", async () => {
  there.book.all = [PC];
  await machines.load();
  await pass();
  // Said to the pairing before: the one the phone holds now is good.
  there.play.answer = ({ path }) => (path === "/api/state" ? stranger() : reply());
  await wire.at("pc")!.request("/api/state");
  await pass();
  expect(machines.now.get().all).toHaveLength(1);
  expect(wire.at("pc")!.standing.get()).toMatchObject({ state: "live", out: false });
  there.play.answer = ({ path }) => (path === "/api/state" ? stranger() : Promise.reject(fault("unreachable")));
  await wire.at("pc")!.request("/api/state");
  await pass(30_000);
  expect(machines.now.get().all).toHaveLength(1);
  there.play.answer = stranger;
  await pass(6_000);
  expect(machines.now.get().all).toEqual([]);
});

it("forgets a machine, told of it or out of reach, and calls neither a surprise", async () => {
  there.book.all = [PC];
  await machines.load();
  await pass();
  there.play.answer = ({ path }) => (path === "/api/remote/sign-out" ? reply({ ok: true }) : stranger());
  expect(await machines.forget("pc")).toBe(true);
  await pass(20_000);
  expect(machines.now.get()).toMatchObject({ all: [], gone: null });
  there.book.all = [{ ...PC, locked: true }];
  await machines.load();
  there.play.answer = () => Promise.reject(fault("locked"));
  expect(await machines.forget("pc")).toBe(false);
  expect(there.book.all).toEqual([]);
});

it("keeps a machine the phone could not write off", async () => {
  there.book.all = [PC];
  await machines.load();
  there.play.answer = stranger;
  jest.mocked(there.transport.forget).mockRejectedValueOnce(fault("unsaved"));
  await wire.at("pc")!.request("/api/state");
  await pass(60_000);
  expect(machines.now.get()).toMatchObject({ all: [{ id: "pc" }], gone: null });
  expect(there.play.asked.filter(({ path }) => path === "/api/remote/me")).toHaveLength(2);
  jest.mocked(there.transport.forget).mockRejectedValueOnce(fault("unsaved"));
  expect(await why(machines.forget("pc"))).toEqual(["again", "The phone could not write that down. Is it full?"]);
  expect(machines.now.get().all).toHaveLength(1);
});

it("says who answers, and pairs with nothing it does not know", async () => {
  there.book.all = [PC];
  await machines.load();
  const met = (body: unknown, status = 200) => {
    there.transport.look.mockResolvedValue(typeof body === "string" ? { ...reply(), body } : reply(body, status));
    return machines.meet(LINK);
  };
  expect(await met({ id: "PC", name: "Main PC", protocol: 1, protocolLowest: 1 })).toEqual({ id: "pc", name: "Main PC", had: true });
  expect(await met({ id: "lab", name: "Lab" })).toEqual({ id: "lab", name: "Lab", had: false });
  for (const [body, status] of [["<html>", 200], [{ name: "Router" }, 200], [{ id: "x" }, 404], ["null", 200]] as const) expect(await why(met(body, status))).toEqual(["again", "What answers there is no Filament."]);
  expect(await why(met({ id: "x", name: "New", protocol: 3, protocolLowest: 2 }))).toEqual(["again", "New runs a newer Filament than this app knows. Update the app."]);
});

it("says what stood between a phone and its pairing, and what to do", async () => {
  const pair = async (end: Reply | string) => {
    there.transport.pair.mockImplementation(async () => { if (typeof end === "string") throw fault(end); return { machine: null, refused: end }; });
    return (await why(machines.pair(LINK, WHO, "Galaxy")))[0];
  };
  expect(await pair(reply({ error: "no" }, 403))).toBe("code");
  expect(await pair(reply({ retryAt: Date.now() + 90_000 }, 429))).toBe("again");
  expect(await pair("cut")).toBe("code");
  expect(await pair("taken")).toBe("old");
  expect(await pair("unreachable")).toBe("again");
  expect(machines.now.get().all).toEqual([]);
  there.transport.pair.mockResolvedValue({ machine: null, refused: reply({ retryAt: Date.now() + 90_000 }, 429) });
  expect((await why(machines.pair(LINK, WHO, "Galaxy")))[1]).toBe("Too many wrong codes. Try again in 2 min.");
});

it("leaves what it asks of an address as the person goes", async () => {
  const stop = new AbortController();
  there.transport.certificate.mockImplementation((id) => new Promise((_done, fail) => { there.transport.cancel = async (one) => { if (one === id) fail(fault("cancelled")); }; }));
  const asked = why(machines.certificate(LINK, stop.signal));
  stop.abort();
  expect((await asked)[0]).toBe("again");
});
