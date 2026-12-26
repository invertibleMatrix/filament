import { deviceAccess, discovery, follow, machineEvent, runMessage } from "../../src/connection/protocol";

const binding = { handle: "local", machineId: "pc", deviceId: "phone" };
const identity = { who: "device", machine: { id: "PC" }, device: { id: "phone", scope: "full" } };
const ok = (value: unknown) => ({ status: 200, body: JSON.stringify(value) });

it("checks the discovery protocol range before a claim", () => {
  expect(discovery(ok({ id: "PC", protocol: 2, protocolLowest: 1 }))).toBe("pc");
  expect(discovery(ok({ id: "PC" }))).toBe("pc");
  expect(() => discovery(ok({ id: "PC", protocol: 2, protocolLowest: 2 }))).toThrow();
  expect(() => discovery({ ...ok({ id: "PC" }), status: 307 })).toThrow();
  expect(() => discovery(ok({ id: "PC", name: "a".repeat(65536) }))).toThrow();
});

it("rechecks device, host and scope, even if the host reports another owner login", () => {
  for (const patch of [
    { who: "tailnet" },
    { machine: { id: "mac" } },
    { device: { id: "other", scope: "full" } },
    { device: { id: "phone", scope: "agent" } },
  ]) {
    expect(() => deviceAccess(ok({ ...identity, ...patch }), binding)).toThrow();
  }
  const access = deviceAccess(ok({ ...identity, desk: ["events-only"] }), binding);
  expect(access.canApprove).toBe(true);
  expect(access.flags.has("events-only")).toBe(true);
  expect(access.flags.has("ask-events")).toBe(false);
  for (const change of [{ scope: "view" }, { pressless: true }]) {
    const result = deviceAccess(ok({ ...identity, device: { ...identity.device, ...change } }), binding);
    expect(result.canApprove).toBe(false);
    expect(result.flags.size).toBe(0);
  }
});

it("bounds follows and treats a lost stream as a refresh, never as completion", () => {
  expect(follow("k", "run", 9)).toEqual({ op: "follow", key: "k", run: "run", since: 9, words: true });
  expect(() => follow("k".repeat(65), "run", 0)).toThrow();
  expect(() => follow("k", "run", -1)).toThrow();
  expect(follow("k", "run", Number.MAX_SAFE_INTEGER - 1)).toMatchObject({
    since: Number.MAX_SAFE_INTEGER - 1,
  });
  expect(() => follow("k", "run", Number.MAX_SAFE_INTEGER)).toThrow("Invalid run cursor");
  for (const problem of [{ missing: true }, { failed: "fell behind" }]) {
    expect(runMessage(JSON.stringify({ key: "k", ...problem })).kind).toBe("refresh");
  }
  expect(runMessage('{"key":"k","end":true}').kind).toBe("end");
  expect(runMessage('{"key":"k","data":{"n":10}}')).toEqual({ key: "k", kind: "data", data: { n: 10 } });
  expect(machineEvent('{"type":"ask","open":true}').type).toBe("ask");
  expect(() => machineEvent("invalid private payload")).toThrow("Invalid Filament response");
  expect(() => runMessage("x".repeat(4 * 1024 * 1024 + 1))).toThrow();
});
