import type { Device, Reply, Request, StreamEvent } from "../../modules/filament-transport";
import { watchHosts, type HostState, type HostReader } from "../../src/connection/hosts";

const mac = { machineId: "mac", deviceId: "phone", handle: "saved-mac" };
const pc = { machineId: "pc", deviceId: "phone", handle: "saved-pc" };
const ok = (data: unknown) => ({ status: 200, body: JSON.stringify(data) });
const me = (device: Device, scope = "full", desk = ["events-only"]) =>
  ok({ who: "device", device: { id: device.deviceId, scope }, machine: { id: device.machineId }, desk });

function pending() {
  let resolve!: (reply: Reply) => void;
  const promise = new Promise<Reply>((done) => (resolve = done));
  return { promise, resolve };
}

function setup(read: HostReader<string> = async ({ get }) => (await get("/api/sessions/same")).body) {
  const listeners = new Set<(event: StreamEvent) => void>();
  const native = {
    request: jest.fn(async (handle: string, _id: string, request: Request): Promise<Reply> =>
      request.path === "/api/remote/me" ? me(handle === mac.handle ? mac : pc) : ok(handle),
    ),
    open: jest.fn().mockResolvedValue(undefined),
    cancel: jest.fn(),
    forget: jest.fn().mockResolvedValue(undefined),
    addListener: (_: string, listener: (event: StreamEvent) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  const latest = new Map<string, HostState<string>>();
  const change = jest.fn((id: string, value?: HostState<string>) => {
    if (value) latest.set(id, value);
    else latest.delete(id);
  });
  const select = watchHosts(native, read, change);
  const emit = (e: StreamEvent) => listeners.forEach((fn) => fn(e));
  const message = (id: string) => emit({ id, type: "message", body: '{"type":"run-moved"}' });
  const drop = (id: string) => emit({ id, type: "closed", reason: "offline" });
  return { latest, native, select, change, message, drop, listeners };
}

const tick = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("loads identical chat IDs independently, even with the first machine stalled", async () => {
  const { native, select, latest } = setup();
  const slow = pending();
  native.request.mockReturnValueOnce(slow.promise);
  select([mac, pc]);
  await tick();
  expect(latest.get("mac")?.status).toBe("connecting");
  expect(latest.get("pc")).toMatchObject({ status: "online", data: JSON.stringify(pc.handle) });
  expect(native.open).toHaveBeenCalledTimes(1);
  slow.resolve(me(mac));
  await tick();
  expect(latest.get("mac")).toMatchObject({ status: "online", data: JSON.stringify(mac.handle) });
  const [a, b] = native.open.mock.calls;
  expect(a[2]).toMatchObject({ kind: "events", only: expect.arrayContaining(["turns", "writers"]) });
  expect(a[2].tab).not.toEqual(b[2].tab);
  expect(native.request).toHaveBeenCalledWith(pc.handle, expect.any(String), {
    method: "GET", path: "/api/sessions/same", tab: a[2].tab,
  });
  select([pc, mac]);
  expect(native.open).toHaveBeenCalledTimes(2);
  select([]);
});

it("cancels only the replaced binding, ignoring late data, events and cancellation callbacks", async () => {
  const stale = pending();
  const { native, select, latest, drop, message, listeners } = setup();
  native.request.mockResolvedValueOnce(me(mac)).mockReturnValueOnce(stale.promise);
  select([mac]);
  await tick();
  const oldStream = native.open.mock.calls[0][1];
  const oldRead = native.request.mock.calls[1][1];
  const fresh = { ...mac, handle: "other", deviceId: "phone-2" };
  native.request.mockResolvedValueOnce(me(fresh, "view"));
  select([fresh]);
  await tick();
  expect(native.cancel).toHaveBeenCalledWith(oldStream);
  expect(native.cancel).toHaveBeenCalledWith(oldRead);
  const first = latest.get("mac");
  expect(first).toMatchObject({ status: "online", access: { scope: "view" }, data: JSON.stringify("other") });
  message(oldStream);
  drop(oldStream);
  stale.resolve(ok("old data"));
  await tick(2000);
  expect(latest.get("mac")).toBe(first);
  select([]);
  expect(latest.size).toBe(0);
  expect(listeners.size).toBe(0);
  const count = native.request.mock.calls.length;
  await tick(120000);
  expect(native.request).toHaveBeenCalledTimes(count);
});

it("marks offline immediately and rechecks identity, scope and capabilities before reconnecting", async () => {
  const { native, latest, select, drop } = setup();
  select([mac, pc]);
  await tick();
  const first = latest.get("mac")!;
  const other = latest.get("pc");
  const stream = native.open.mock.calls.find(([handle]) => handle === mac.handle)!;
  drop(stream[1]);
  expect(latest.get("mac")).toEqual({ status: "offline", refreshedAt: first.refreshedAt });
  expect(latest.get("pc")).toBe(other);
  native.request.mockResolvedValueOnce(me(mac, "view", []));
  await tick(2100);
  const next = latest.get("mac")!;
  expect(next).toMatchObject({ status: "online", access: { scope: "view", canApprove: false } });
  if (first.status === "online" && next.status === "online") {
    expect(next.tab).not.toBe(first.tab);
    expect(next.version).toBeGreaterThan(first.version);
    expect(next.access.flags.size).toBe(0);
  }
  expect(latest.get("pc")).toBe(other);
  select([]);
});

it("coalesces event bursts and schedules only one trailing refresh during a slow read", async () => {
  const { select, native, message } = setup();
  select([pc]);
  await tick();
  const stream = native.open.mock.calls[0][1];
  const slow = pending();
  const reads = () => native.request.mock.calls.filter(([, , req]) => req.path.includes("sessions"));
  native.request.mockResolvedValueOnce(me(pc)).mockReturnValueOnce(slow.promise);
  for (let i = 0; i < 120; i++) message(stream);
  await tick(1500);
  expect(reads()).toHaveLength(2);
  for (let i = 0; i < 120; i++) message(stream);
  await tick(1500);
  expect(reads()).toHaveLength(2);
  slow.resolve(ok("slow"));
  await tick(1500);
  expect(reads()).toHaveLength(3);
  expect(native.open).toHaveBeenCalledTimes(1);
  select([]);
});

it("never contacts an ambiguous machine or renders a mismatched identity", async () => {
  const { native, select, latest } = setup();
  expect(() => select([pc, { ...pc, handle: "second" }])).toThrow();
  expect(native.request).not.toHaveBeenCalled();
  native.request.mockResolvedValueOnce(me(mac));
  select([pc]);
  await tick();
  expect(native.open).not.toHaveBeenCalled();
  expect(latest.get("pc")?.status).toBe("offline");
  select([]);
});

it("withdraws the previous selection if the next roster is ambiguous", async () => {
  const { select, latest, native, listeners } = setup();
  select([mac]);
  await tick();
  expect(latest.get("mac")?.status).toBe("online");
  expect(() => select([pc, { ...pc, handle: "other" }])).toThrow();
  expect(latest.size).toBe(0);
  expect(listeners.size).toBe(0);
  const count = native.request.mock.calls.length;
  await tick(90000);
  expect(native.request).toHaveBeenCalledTimes(count);
});

it("stops retrying an explicitly revoked device until a different binding is selected", async () => {
  const { native, select, latest } = setup();
  native.request.mockResolvedValueOnce({ status: 403, body: '{"pair":"/ui/pair.html"}' });
  select([pc]);
  await tick(120000);
  select([pc]);
  await tick();
  expect(native.request).toHaveBeenCalledTimes(1);
  expect(native.open).not.toHaveBeenCalled();
  expect(native.forget).toHaveBeenCalledWith(pc.handle);
  expect(latest.get("pc")).toEqual({ status: "revoked", erased: true });
  select([]);
});

it("keeps a refused read out of the inbox without erasing the device", async () => {
  const { latest, native, select } = setup();
  native.request.mockResolvedValueOnce(me(pc)).mockResolvedValueOnce({ status: 403, body: "private" });
  select([pc]);
  await tick();
  expect(latest.get("pc")?.status).toBe("offline");
  expect(native.forget).not.toHaveBeenCalled();
  select([]);
  expect(native.cancel).toHaveBeenCalledTimes(1);
});

it("expires a hung read and cannot apply its reply after the retry has finished", async () => {
  const { native, select, latest } = setup();
  const slow = pending();
  native.request.mockResolvedValueOnce(me(mac)).mockReturnValueOnce(slow.promise);
  select([mac]);
  await tick(30000);
  expect(latest.get("mac")?.status).toBe("offline");
  expect(native.cancel).toHaveBeenCalledWith(native.request.mock.calls[1][1]);
  await tick(1100);
  const recovered = latest.get("mac");
  expect(recovered?.status).toBe("online");
  slow.resolve(ok("late"));
  await tick();
  expect(latest.get("mac")).toBe(recovered);
  select([]);
});

it("withdraws full access before waiting for a view-only refresh on the same connection", async () => {
  const { native, latest, select, message } = setup();
  select([pc]);
  await tick();
  const slow = pending();
  native.request.mockResolvedValueOnce(me(pc, "view")).mockReturnValueOnce(slow.promise);
  message(native.open.mock.calls[0][1]);
  await tick(1000);
  expect(latest.get("pc")?.status).toBe("connecting");
  slow.resolve(ok("restricted"));
  await tick();
  expect(latest.get("pc")).toMatchObject({ status: "online", access: { scope: "view", canApprove: false } });
  select([]);
});

it("cancels identity verification on suspension before any subscription is opened", async () => {
  const { native, latest, select, listeners } = setup();
  const slow = pending();
  native.request.mockReturnValueOnce(slow.promise);
  select([mac]);
  select([]);
  expect(native.cancel).toHaveBeenCalledWith(native.request.mock.calls[0][1]);
  slow.resolve(me(mac));
  await tick(90000);
  expect(latest.size).toBe(0);
  expect(native.open).not.toHaveBeenCalled();
  expect(listeners.size).toBe(0);
});

it("cancels a stalled optional activity read without taking its machine offline", async () => {
  const { native, select, latest } = setup(async ({ get }) =>
    get("/api/runs/r/events?since=0&limit=64", 600).then(() => "detail", () => "working"));
  const late = pending();
  native.request.mockResolvedValueOnce(me(mac)).mockReturnValueOnce(late.promise);
  select([mac]);
  await tick(600);
  expect(native.cancel).toHaveBeenCalledWith(native.request.mock.calls[1][1]);
  expect(latest.get("mac")).toMatchObject({ status: "online", data: "working" });
  late.resolve(ok({}));
  await tick();
  expect(latest.get("mac")).toMatchObject({ status: "online", data: "working" });
  select([]);
});

it("leaves room for live controls while ten machines refresh and drops queued reads on disconnect", async () => {
  const devices = Array.from({ length: 10 }, (_, i) => ({
    machineId: "host-" + i, deviceId: "phone", handle: "saved-" + i,
  }));
  const { native, latest, select } = setup(async ({ get }) => {
    const [first] = await Promise.all([get("/api/runs"), get("/api/sessions/holders")]);
    return first.body;
  });
  const reads: ReturnType<typeof pending>[] = [];
  native.request.mockImplementation(async (handle, _, request) => {
    if (request.path === "/api/remote/me") return me(devices.find((d) => d.handle === handle)!);
    const wait = pending();
    reads.push(wait);
    return wait.promise;
  });
  select(devices);
  await tick();
  expect(reads.length).toBe(10);
  const frozen = reads.slice();
  const readsFrom = (handle: string) => native.request.mock.calls.filter(([h, _, request]) =>
    handle === h && request.path !== "/api/remote/me");
  const last = devices.find((device) => readsFrom(device.handle).length === 0)!;
  const keep = devices.filter((device) => device !== last);
  select(keep);
  for (const read of frozen) read.resolve(ok({}));
  await tick();
  expect(readsFrom(last.handle)).toHaveLength(0);
  expect(reads.length).toBe(18);
  for (const read of reads.slice(frozen.length)) read.resolve(ok({}));
  await tick();
  expect(keep.every((device) => latest.get(device.machineId)?.status === "online")).toBe(true);
  select([]);
});

it("spends a machine's deadline only on its own requests and releases cancelled slots", async () => {
  const { native, latest, select, change } = setup();
  const slow = Array.from({ length: 10 }, (_, i) => ({
    machineId: "delayed-" + i, deviceId: "phone", handle: "delayed-" + i,
  }));
  const stalled = pending();
  native.request.mockImplementation(async (handle, _, request) => {
    if (handle !== mac.handle) return stalled.promise;
    return request.path === "/api/remote/me" ? me(mac) : ok("ready");
  });
  select([...slow, mac]);
  await tick(29999);
  expect(latest.get("mac")?.status).toBe("connecting");
  await tick(2);
  expect(latest.get("mac")).toMatchObject({ status: "online", data: JSON.stringify("ready") });
  expect(change.mock.calls.some(([id, state]) => id === "mac" && state?.status === "offline")).toBe(false);
  select([]);
  stalled.resolve(me(pc));
  await tick();
  expect(latest.size).toBe(0);
});
