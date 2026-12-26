import { SessionWriters } from "../../../src/services/session-writers.js";
import { coordinate } from "../../src/connection/writer/coordinate";

const device = { handle: "saved", machineId: "mac", deviceId: "phone" };
const here = { key: "device:phone", name: "Phone" };
const desk = { key: "local", name: "Office Mac" };
const ok = (data) => ({ status: 200, body: JSON.stringify(data) });

function setup(options = {}) {
  const service = new SessionWriters();
  const tab = options.tab ?? "phone-tab";
  const stream = "events-1";
  const abort = new AbortController();
  const leave = service.connect(tab, here);
  service.connect("desk", desk);
  const listeners = new Set();
  const emit = (frame) => listeners.forEach((fn) => fn(frame));
  const message = (event, id = stream) => emit({ id, type: "message", body: JSON.stringify(event) });
  service.onChange = (chainId, tab, where) => message({ type: "writer", chainId, tab, where });
  const native = {
    addListener: (_, fn) => {
      listeners.add(fn);
      return { remove: () => listeners.delete(fn) };
    },
    request: jest.fn(async (_handle, _id, req) => {
      const body = JSON.parse(req.body);
      const answer = service.open(req.tab, body.chainId, body);
      return ok(options.conditional ? { ...answer, takesFrom: true } : answer);
    }),
    cancel: jest.fn(),
  };
  const changes = [];
  const connection = {
    tab, stream, signal: abort.signal,
    access: { machineId: options.machineId ?? "mac", scope: options.scope ?? "full" },
  };
  const client = coordinate(native, device, connection, (state) => changes.push(state));
  function disconnect() {
    leave();
    emit({ id: stream, type: "closed", reason: "offline" });
    abort.abort();
  }
  const current = () => changes.at(-1);
  const requests = () => native.request.mock.calls.map(([, , r]) => JSON.parse(r.body));
  return { client, service, current, native, requests, message, disconnect, listeners, abort };
}

it("only observes on entry and claims a free chat on Compose with the connected tab", async () => {
  const h = setup();
  await h.client.show("chat");
  expect(h.current()).toMatchObject({ status: "free" });
  expect(h.service.writerOf("chat")).toBeNull();
  await h.client.compose(h.current());
  expect(h.current()).toMatchObject({ status: "mine", chainId: "chat", tab: "phone-tab" });
  expect(h.service.refusal("chat", "desk")).toBeTruthy();
  await h.client.show(null);
  expect(h.service.writerOf("chat")).toBeNull();
  expect(h.requests()).toEqual([{ chainId: "chat", peek: true }, { chainId: "chat" }, { chainId: null }]);
  for (const [handle, , req] of h.native.request.mock.calls) {
    expect(handle).toBe("saved");
    expect(req).toMatchObject({ tab: "phone-tab", path: "/api/tabs/open", method: "PUT" });
    expect(req.take).toBeUndefined();
  }
  h.disconnect();
});

it.each([{ scope: "view" }, { machineId: "pc" }, { tab: "" }, { tab: "a".repeat(81) }])(
  "never registers a writer without a verified Full binding (%j)", async (options) => {
    const h = setup(options);
    await h.client.show("chat");
    await h.client.compose(h.current());
    await h.client.takeOver(h.current());
    expect(h.native.request).not.toHaveBeenCalled();
    expect(h.listeners.size).toBe(0);
  },
);

it("requires fresh compose intent after release and revokes on a desktop event", async () => {
  const h = setup();
  h.service.open("desk", "chat");
  await h.client.show("chat");
  const previous = h.current();
  expect(previous).toMatchObject({ status: "elsewhere", name: "Office Mac", canTakeOver: false });
  await h.client.takeOver(previous);
  expect(h.requests()).toEqual([{ chainId: "chat", peek: true }]);
  await h.client.compose(previous);
  expect(h.service.writerOf("chat")).toBe("desk");
  h.service.connect("other", { key: "device:other", name: "Other" });
  h.service.open("other", "chat", { take: true });
  await h.client.compose(previous);
  await h.client.compose(h.current());
  expect(h.service.writerOf("chat")).toBe("other");
  h.service.open("other", null);
  expect(h.current().status).toBe("free");
  await h.client.compose(previous);
  expect(h.service.writerOf("chat")).toBeNull();
  await h.client.compose(h.current());
  expect(h.service.writerOf("chat")).toBe("phone-tab");
  expect(h.requests().filter((b) => b.take)).toEqual([]);
  expect(h.current().status).toBe("mine");
  h.message({ type: "writer", chainId: "chat", tab: "wrong" }, "another-stream");
  h.message({ type: "writer", chainId: "other", tab: "desk" });
  expect(h.current().status).toBe("mine");
  h.service.open("desk", "chat", { take: true });
  expect(h.current().status).toBe("elsewhere");
  h.disconnect();
});

it("refreshes the current owner without taking control if the stream missed a change", async () => {
  const h = setup();
  h.service.open("desk", "chat");
  await h.client.show("chat");
  h.service.onChange = null;
  h.service.connect("another", desk);
  h.service.open("another", "chat", { take: true });
  await h.client.show("chat");
  expect(h.current()).toMatchObject({ status: "elsewhere", writer: "another" });
  expect(h.service.writerOf("chat")).toBe("another");
  expect(h.requests().every((b) => b.peek)).toBe(true);
  h.disconnect();
});

it("does not regain control from an old success after a switch or a conflicting write", async () => {
  const h = setup();
  await h.client.show("first");
  await h.client.compose(h.current());
  const first = h.current();
  await h.client.show("second");
  expect(h.service.writerOf("first")).toBeNull();
  await h.client.compose(h.current());
  h.client.conflict(first);
  expect(h.current().status).toBe("mine");
  h.client.conflict(h.current());
  expect(h.current().status).toBe("readonly");
  h.disconnect();
  expect(h.listeners.size).toBe(0);
  expect(h.service.writerOf("second")).toBeNull();
});

it("cancels a pending claim on stream loss and ignores the response", async () => {
  const h = setup();
  await h.client.show("chat");
  let finish;
  h.native.request.mockImplementationOnce(() => new Promise((done) => { finish = done; }));
  const claim = h.client.compose(h.current());
  await Promise.resolve();
  expect(finish).toBeDefined();
  h.disconnect();
  finish(ok({ chainId: "chat", writer: "phone-tab", you: true, here, where: here }));
  await claim;
  expect(h.current().status).toBe("readonly");
  expect(h.native.cancel).toHaveBeenCalledWith(h.native.request.mock.calls.at(-1)[1]);
  expect(h.listeners.size).toBe(0);
  await h.client.show("chat");
  expect(h.requests()).toHaveLength(2);
});

it.each([
  { status: 409, body: "{}" },
  { status: 200, body: "?" },
  ok({ chainId: "wrong", writer: "phone-tab", you: true, here, where: here }),
  ok({ chainId: "chat", writer: "desk", you: true, here, where: desk }),
  ok({ chainId: "chat", writer: "phone-tab", you: true, here: null, where: null }),
])("never grants control on a failed or ambiguous claim (%#)", async (reply) => {
  const h = setup();
  await h.client.show("chat");
  h.native.request.mockResolvedValueOnce(reply);
  await h.client.compose(h.current());
  expect(h.current().status).toBe("readonly");
  expect(h.requests().filter((r) => r.chainId === "chat")).toHaveLength(2);
  h.disconnect();
});

it("finishes a queued release before reopening the same chat read-only", async () => {
  const h = setup();
  await h.client.show("chat");
  await h.client.compose(h.current());
  const leaving = h.client.show(null);
  const comingBack = h.client.show("chat");
  await Promise.all([leaving, comingBack]);
  expect(h.service.writerOf("chat")).toBeNull();
  expect(h.current().status).toBe("free");
  h.disconnect();
});

it("releases a claim if its acknowledgement is lost without trying to claim twice", async () => {
  const h = setup();
  await h.client.show("chat");
  h.native.request.mockImplementationOnce(async () => {
    h.service.open("phone-tab", "chat");
    throw new Error("acknowledgement lost");
  });
  await h.client.compose(h.current());
  expect(h.service.writerOf("chat")).toBeNull();
  expect(h.current().status).toBe("readonly");
  expect(h.requests().filter((r) => r.chainId && !r.peek)).toEqual([{ chainId: "chat" }]);
  h.disconnect();
});

it("a remote takeover outranks an older, delayed success", async () => {
  const h = setup();
  await h.client.show("chat");
  let finish;
  h.native.request.mockImplementationOnce(async () => {
    const captured = h.service.open("phone-tab", "chat");
    return new Promise((resolve) => { finish = () => resolve(ok(captured)); });
  });
  const pending = h.client.compose(h.current());
  await Promise.resolve();
  h.service.open("desk", "chat", { take: true });
  finish();
  await pending;
  expect(h.current().status).toBe("elsewhere");
  expect(h.service.writerOf("chat")).toBe("desk");
  h.disconnect();
});

it("still releases the old chat when a writer event arrives before the next peek", async () => {
  const h = setup();
  await h.client.show("first");
  await h.client.compose(h.current());
  const switched = h.client.show("second");
  h.service.open("desk", "second");
  await switched;
  expect(h.service.writerOf("first")).toBeNull();
  expect(h.service.writerOf("second")).toBe("desk");
  expect(h.current()).toMatchObject({ status: "elsewhere", chainId: "second" });
  h.disconnect();
});

it("does not displace a third writer that arrives between release and the claim", async () => {
  const h = setup();
  h.service.open("desk", "chat");
  await h.client.show("chat");
  h.service.open("desk", null);
  expect(h.current().status).toBe("free");
  h.service.connect("third", { key: "device:third", name: "Laptop" });
  h.service.onChange = null;
  h.native.request.mockImplementation(async (_handle, _id, req) => {
    const body = JSON.parse(req.body);
    h.service.open("third", "chat");
    return ok(h.service.open(req.tab, body.chainId, body));
  });
  await h.client.compose(h.current());
  expect(h.service.writerOf("chat")).toBe("third");
  expect(h.current()).toMatchObject({ status: "elsewhere", writer: "third", name: "Laptop" });
  expect(h.requests().some((b) => b.take)).toBe(false);
  h.disconnect();
});

it("uses only the displayed writer on supporting hosts and never an unconditional take", async () => {
  const h = setup({ conditional: true });
  h.service.open("desk", "chat");
  await h.client.show("chat");
  const before = h.current();
  expect(before).toMatchObject({ status: "elsewhere", canTakeOver: true, writer: "desk" });
  h.service.connect("next", { key: "device:next", name: "Tablet" });
  h.service.open("next", "chat", { take: true });
  await h.client.takeOver(before);
  expect(h.service.writerOf("chat")).toBe("next");
  await h.client.takeOver(h.current());
  expect(h.current().status).toBe("mine");
  expect(h.service.writerOf("chat")).toBe("phone-tab");
  expect(h.requests()).toEqual([{ chainId: "chat", peek: true }, { chainId: "chat", takeFrom: "next" }]);
  expect(h.native.request.mock.calls[1][2].take).toBeUndefined();
  h.disconnect();
});

it("leaves a third client in control if it wins while a confirmed takeover is in flight", async () => {
  const h = setup({ conditional: true });
  h.service.open("desk", "chat");
  await h.client.show("chat");
  h.service.connect("third", { key: "device:third", name: "Laptop" });
  h.service.onChange = null;
  h.native.request.mockImplementationOnce(async (_handle, _id, req) => {
    const body = JSON.parse(req.body);
    h.service.open("third", "chat", { take: true });
    return ok({ ...h.service.open(req.tab, body.chainId, body), takesFrom: true });
  });
  const old = h.current();
  await h.client.takeOver(old);
  expect(h.requests()[1]).toEqual({ chainId: "chat", takeFrom: "desk" });
  expect(h.service.writerOf("chat")).toBe("third");
  expect(h.current()).toMatchObject({ status: "elsewhere", name: "Laptop", writer: "third" });
  await h.client.takeOver(old);
  expect(h.requests()).toHaveLength(2);
  h.disconnect();
});

it("learns takeover support when a writer event precedes the first peek", async () => {
  const h = setup({ conditional: true });
  const loading = h.client.show("chat");
  h.service.open("desk", "chat");
  await loading;
  expect(h.current()).toMatchObject({ status: "elsewhere", writer: "desk", canTakeOver: true });
  expect(h.service.writerOf("chat")).toBe("desk");
  h.disconnect();
});

it("keeps the newer writer when a slow peek reports an earlier owner", async () => {
  const h = setup({ conditional: true });
  h.service.open("desk", "chat");
  h.service.connect("third", { key: "device:third", name: "Tablet" });
  h.native.request.mockImplementationOnce(async () => {
    const old = h.service.open("phone-tab", "chat", { peek: true });
    h.service.open("third", "chat", { take: true });
    return ok({ ...old, takesFrom: true });
  });
  await h.client.show("chat");
  expect(h.current()).toMatchObject({ status: "elsewhere", writer: "third", name: "Tablet", canTakeOver: true });
  expect(h.service.writerOf("chat")).toBe("third");
  h.disconnect();
});
