import type { FilamentTransport, Follow, Request, StreamEvent } from "../../modules/filament-transport";
import { address, browser, pagePoint, pointer, press, type Snapshot } from "../../src/connection/browser";

function fixture() {
  const state = { available: true, taken: false, takenAt: null as number | null, hand: false, active: "one",
    tabs: [{ id: "one", title: "One", url: "https://example.com" }, { id: "two", title: "Two" }] };
  const access = { scope: "full", pressless: false, moved: false };
  const sent: Follow[] = [];
  const writes: Record<string, unknown>[] = [];
  const visible: (Snapshot | undefined)[] = [];
  let listener: (event: StreamEvent) => void = () => {};
  let stream = "";
  const native = {
    request: async (handle: string, _id: string, req: Request) => {
      if (handle !== "saved" || req.tab !== "tab") throw new Error("Wrong device");
      const ok = (result: unknown) => ({ status: 200, body: JSON.stringify(result) });
      if (req.path === "/api/remote/me") return ok({ who: "device", machine: { id: "pc" },
        device: { id: "phone", scope: access.scope, pressless: access.pressless } });
      if (req.path.startsWith("/api/memory/sessions?")) return ok({ sessions: [{ id: "chat", away: access.moved }] });
      if (req.path !== "/api/sessions/chat/browser") throw new Error("Wrong chat");
      if (req.method === "GET") return ok(state);
      const body = JSON.parse(req.body!);
      writes.push(body);
      if (body.act === "back") return { status: 409, body: "{}" };
      if (body.act === "take") { state.taken = true; state.takenAt = 42; }
      if (body.act === "give") { state.taken = false; state.takenAt = null; }
      if (body.act === "select") state.active = body.tab;
      return ok({ ok: true, state });
    },
    addListener(_name: string, fn: typeof listener) { listener = fn; return { remove: () => { listener = () => {}; } }; },
    open: jest.fn(async (_handle: string, key: string) => { stream = key; }),
    send: async (id: string, frame: Follow) => {
      if (id !== stream || frame.key !== stream) throw new Error("Wrong cast");
      sent.push(frame);
    },
    cancel: jest.fn(),
  };
  const live = browser({ native: native as unknown as FilamentTransport,
    device: { handle: "saved", machineId: "pc", deviceId: "phone" }, tab: "tab" },
    { version: 1, tool: "Browser", machineId: "pc", sessionId: "chat" }, (next) => visible.push(next));
  const message = (data: object) => listener({ id: stream, type: "message", body: JSON.stringify({ key: stream, ...data }) });
  const frame = (seq: number, tab = "one") => message({ frame: { seq, tab, data: "jpeg", width: 800, height: 400 } });
  return { live, access, state, sent, native, writes, message, visible, frame, last: () => visible.at(-1) };
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

it("maps portrait and landscape touches into the contained image and discards margins", () => {
  const page = { width: 800, height: 400 };
  const portrait = { width: 400, height: 800 };
  const landscape = { width: 1024, height: 400 };
  expect(pagePoint({ x: 200, y: 400 }, portrait, page)).toEqual({ x: 400, y: 200 });
  expect(pagePoint({ x: 112, y: 10 }, landscape, page)).toEqual({ x: 0, y: 10 });
  expect(pagePoint({ x: 111, y: 10 }, landscape, page)).toBeUndefined();
  expect(pagePoint({ x: 200, y: 299 }, portrait, page)).toBeUndefined();
  expect(pointer({ x: 1, y: 2 }, { x: 0, y: 125 })).toMatchObject([{ type: "mouseWheel", deltaY: 125 }]);
});

it.each(["file:///root", "javascript:void(0)", "https://user:pass@example.com", "http://a\n.example", "custom://test"])(
  "rejects a non-web or credential-bearing URL %s", (value) => expect(address(value)).toBeUndefined());

it("starts as a viewer, takes over explicitly, and stops sending after Give back", async () => {
  const h = fixture();
  await h.live.start();
  expect(h.sent).toEqual([{ op: "cast", key: expect.any(String), chain: "chat" }]);
  h.message({ cast: { on: true, tab: "one" } });
  h.frame(4);
  h.frame(2);
  h.frame(32, "two");
  jest.advanceTimersByTime(100);
  const frame = h.last()?.frame;
  expect(frame?.seq).toBe(4);
  expect(await h.live.perform(press("Enter"), frame)).toBe(false);
  expect(h.writes).toEqual([]);
  expect(await h.live.perform({ act: "take" })).toBe(true);
  expect(await h.live.perform(pointer({ x: 10, y: 15 }, { x: 0, y: 0 }), frame)).toBe(true);
  expect(h.sent.slice(-2)).toMatchObject([
    { op: "input", input: { type: "mousePressed", x: 10, y: 15 } },
    { op: "input", input: { type: "mouseReleased", x: 10, y: 15 } },
  ]);
  expect(await h.live.perform(press("Enter"), frame)).toBe(true);
  expect(await h.live.perform({ act: "give" })).toBe(true);
  expect(await h.live.perform([{ kind: "text", text: "test" }], frame)).toBe(false);
  expect(h.writes).toEqual([{ act: "take" }, { act: "give" }]);
  h.live.close();
  h.frame(5);
  jest.advanceTimersByTime(5000);
  expect(h.last()?.frame?.seq).toBe(4);
  expect(h.native.cancel).toHaveBeenCalledTimes(1);
});

it("discards input on active tab or takeover changes and skips stale pictures", async () => {
  const h = fixture();
  await h.live.start();
  await h.live.perform({ act: "take" });
  h.message({ cast: { on: true, tab: "one" } });
  h.frame(3);
  jest.advanceTimersByTime(100);
  const before = h.last()?.frame;
  h.state.active = "two";
  expect(await h.live.perform(press("Escape"), before)).toBe(false);
  h.message({ cast: { on: true, tab: "two" } });
  h.frame(5, "two");
  jest.advanceTimersByTime(100);
  expect(h.last()?.frame?.tab).toBe("two");
  expect(await h.live.perform(press("Escape"), before)).toBe(false);
  h.state.takenAt = 45;
  expect(await h.live.perform(press("Tab"), h.last()?.frame)).toBe(false);
  expect(h.last()?.control).toBe(false);
  expect(h.sent).toHaveLength(1);
  h.live.close();
});

it.each([{ scope: "view" }, { pressless: true }, { moved: true }])("closes on lost authority %s", async (change) => {
  const h = fixture();
  await h.live.start();
  await h.live.perform({ act: "take" });
  Object.assign(h.access, change);
  expect(await h.live.perform({ act: "reload" })).toBe(false);
  expect(h.last()).toBeUndefined();
  expect(h.writes).toEqual([{ act: "take" }]);
  expect(h.native.cancel).toHaveBeenCalledTimes(1);
});

it("rejects an outdated loaded picture and same-tab navigation before text insertion", async () => {
  const h = fixture();
  await h.live.start();
  await h.live.perform({ act: "take" });
  h.message({ cast: { on: true, tab: "one" } });
  h.frame(1);
  jest.advanceTimersByTime(100);
  const old = h.last()?.frame;
  h.frame(2);
  jest.advanceTimersByTime(100);
  expect(await h.live.perform(press("Tab"), old)).toBe(false);
  h.state.tabs[0].url = "https://example.com/other";
  expect(await h.live.perform([{ kind: "text", text: "private" }], h.last()?.frame)).toBe(false);
  expect(h.last()?.frame).toBeUndefined();
  expect(h.sent).toHaveLength(1);
  h.live.close();
});

it("keeps the cast open on a navigation conflict and allows Give back during refresh", async () => {
  const h = fixture();
  await h.live.start();
  await h.live.perform({ act: "take" });
  expect(await h.live.perform({ act: "back" })).toBe(false);
  expect(h.last()?.control).toBe(true);
  expect(h.native.cancel).not.toHaveBeenCalled();
  jest.advanceTimersByTime(3500);
  expect(await h.live.perform({ act: "give" })).toBe(true);
  expect(h.last()?.control).toBe(false);
  h.live.close();
});
