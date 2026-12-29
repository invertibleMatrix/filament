import type { Machine } from "../../modules/filament-transport";
import type { Phone } from "../../src/wire/phone";
import { createWire } from "../../src/wire/wire";
import { PC, played } from "./machine";

const MAC: Machine = { ...PC, id: "mac", name: "MacBook", origins: ["https://10.0.0.3:4888"] };
const pass = (ms = 0) => jest.advanceTimersByTimeAsync(ms);

function phone() {
  let sight: (shown: boolean) => void = () => {};
  let network = () => {};
  const signals: Phone = {
    touchedAt: () => 0,
    sight(heard) {
      sight = heard;
      heard(true);
      return () => void (sight = () => {});
    },
    network(heard) {
      network = heard;
      return () => void (network = () => {});
    },
  };
  return { signals, shown: (on: boolean) => sight(on), moved: () => network() };
}

let wire: ReturnType<typeof createWire>;
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  wire.close();
  jest.useRealTimers();
});

it("keeps one line to each machine the phone has, and lets go of one it has no more", async () => {
  const there = played();
  wire = createWire({ transport: there.transport, phone: phone().signals, tab: "phone" });
  const heard = jest.fn();
  wire.lines.subscribe(heard);
  wire.machines([PC]);
  const pc = wire.at("pc")!;
  wire.machines([{ ...PC, name: "Desk" }, MAC]);
  await pass();
  expect(wire.at("pc")).toBe(pc);
  expect(pc.machine().name).toBe("Desk");
  expect(wire.lines.get().all.map((line) => [line.id, line.standing.get().state])).toEqual([["pc", "live"], ["mac", "live"]]);
  wire.machines([MAC]);
  await pass(60_000);
  expect([wire.at("pc"), pc.standing.get().state, there.play.open().length]).toEqual([undefined, "off", 1]);
  expect(heard).toHaveBeenCalledTimes(3);
});

it("wakes every line as the network changes or the app comes back, on connections made anew", async () => {
  const there = played();
  const { signals, shown, moved } = phone();
  wire = createWire({ transport: there.transport, phone: signals, tab: "phone" });
  there.play.ways = { [PC.origins[0]!]: "nobody", [PC.origins[1]!]: "nobody" };
  wire.machines([PC, MAC]);
  await pass(20_000);
  there.play.ways = {};
  moved();
  await pass();
  expect([wire.at("pc")!.standing.get().state, there.play.refreshed]).toEqual(["live", 1]);
  shown(false);
  await pass(11_000);
  expect(there.play.open()).toEqual([]);
  // Out of sight, a network that changes opens nothing.
  moved();
  await pass(60_000);
  expect(there.play.open()).toEqual([]);
  // Nor does a machine paired meanwhile.
  wire.machines([PC, MAC, { ...MAC, id: "lab" }]);
  await pass(30_000);
  expect(there.play.open()).toEqual([]);
  shown(true);
  await pass();
  expect(there.play.open()).toHaveLength(3);
  expect(there.play.refreshed).toBe(3);
});

it("a chat shown on one machine is off the screen of the others", async () => {
  const there = played();
  const { hear } = there.play;
  there.play.hear = (message, say) => {
    hear(message, say);
    if (message.op !== "ask") return;
    say({ key: message.key, head: { status: 200, words: "OK", headers: {} } });
    say({ key: message.key, text: JSON.stringify({ you: true }) });
    say({ key: message.key, end: true });
  };
  wire = createWire({ transport: there.transport, phone: phone().signals, tab: "phone" });
  wire.machines([PC, MAC]);
  await pass();
  const sights = () => there.play.took("ask").map((message) => JSON.parse(message.body).chainId);
  expect(await wire.show("pc", "a")).toEqual({ you: true });
  expect(sights()).toEqual(["a"]);
  await wire.show("mac", "b");
  await pass();
  expect(sights()).toEqual([null, "b"]);
  expect(await wire.show(null, null)).toBeNull();
});
