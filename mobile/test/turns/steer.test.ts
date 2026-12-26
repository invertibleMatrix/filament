import type { Request } from "../../modules/filament-transport";
import { runKind, steer, type Target } from "../../src/connection/turns/steer";

function setup() {
  const state = { owner: true, writer: true, ended: false, id: "one", chain: "chat",
    kind: "agent-turn", subagent: false, vetoes: false, weighs: false, steer: "", interrupted: false };
  const posted: Request[] = [];
  const ok = (value: unknown) => ({ status: 200, body: JSON.stringify(value) });
  const target = {
    device: { handle: "mobile", machineId: "mac", deviceId: "test" },
    chain: "chat", run: "one", grant: { status: "mine", chainId: "chat", tab: "my-tab" },
    editor: {
      signal: new AbortController().signal,
      verify: async () => state.owner,
      writer: { owns: () => state.writer, canSend: () => state.writer, verify: jest.fn() },
    },
    native: {
      request: async (_handle: string, _id: string, request: Request) => {
        expect(request.tab).toBe("my-tab");
        if (request.method === "writerPost" || request.method === "recallSteer") {
          posted.push(request);
          if (state.interrupted) throw new Error("Lost reply");
          return ok({ ok: true, message: { id: "s16-o3qas", ...JSON.parse(request.body) } });
        }
        if (request.path === "/api/sessions/chat/live-state") return ok({ live: { requestId: state.id }, archived: false });
        if (request.path !== "/api/runs/one") throw new Error("Wrong path");
        return ok({ run: { id: "one", meta: { chain: state.chain, weighs: state.weighs, vetoes: state.vetoes, steer: state.steer, subagent: state.subagent },
          status: state.ended ? "done" : "running", kind: state.kind } });
      },
      cancel: jest.fn(),
    },
  } as unknown as Target;
  return { state, target, posted };
}

it.each([{ kind: "note", text: "Try it" }, { kind: "stop" }] as const)(
  "checks the active run and sends only the selected %s", async (action) => {
    const h = setup();
    expect(await steer(h.target, action)).toBe("accepted");
    expect(h.posted).toEqual([{ method: "writerPost", tab: "my-tab", path: "/api/runs/one/steer",
      body: JSON.stringify({ ...action, from: "harness" }) }]);
  },
);

it.each([{ owner: false }, { writer: false }, { id: "replaced" }, { chain: "other" },
  { subagent: true }, { ended: true }, { kind: "coding-agent" }])("refuses a note after %s", async (changed) => {
  const h = setup();
  Object.assign(h.state, changed);
  expect(await steer(h.target, { kind: "note", text: "Try it" })).toBe("blocked");
  expect(h.posted).toEqual([]);
});

it("never reports an interrupted stop as accepted or retries it", async () => {
  const h = setup();
  h.state.interrupted = true;
  expect(await steer(h.target, { kind: "stop" })).toBe("unknown");
  expect(h.posted).toHaveLength(1);
  expect(runKind({ run: { id: "one", status: "running", kind: "agent-turn",
    meta: { chain: "other" } } }, "chat", "one")).toBeUndefined();
});

it("verifies the coding agent’s veto capability on the named run", async () => {
  const h = setup();
  h.state.kind = "coding-agent";
  const action = { kind: "veto", text: "Leave those files intact" } as const;
  expect(await steer(h.target, action)).toBe("blocked");
  h.state.vetoes = true;
  expect(await steer(h.target, action)).toBe("accepted");
  expect(h.posted).toEqual([{ method: "writerPost", tab: "my-tab", path: "/api/runs/one/steer",
    body: JSON.stringify({ ...action, from: "harness" }) }]);
});

it.each(["queued", "next", "tail", "live"])("sends and takes back only the pending coding agent note (%s)", async (mode) => {
  const h = setup();
  h.state.kind = "coding-agent";
  h.state.steer = mode;
  const received = jest.fn();
  expect(await steer(h.target, { kind: "note", text: "Change scope" }, received)).toBe("accepted");
  expect(received).toHaveBeenCalledWith("s16-o3qas");
  expect(await steer(h.target, { kind: "recall", id: "s16-o3qas" })).toBe("accepted");
  expect(h.posted[1]).toEqual({ method: "recallSteer", tab: "my-tab", path: "/api/runs/one/steer/s16-o3qas", body: "{}" });
  expect(await steer(h.target, { kind: "recall", id: "../other" })).toBe("blocked");
  expect(h.posted).toHaveLength(2);
});

it("requests a fork only on a supported run and includes the user’s routing choice", async () => {
  const h = setup();
  const action = { kind: "note", text: "Would that need a restart?", weigh: true } as const;
  Object.assign(h.state, { kind: "coding-agent", steer: "live" });
  expect(await steer(h.target, action)).toBe("blocked");
  h.state.weighs = true;
  expect(await steer(h.target, action)).toBe("accepted");
  expect(h.posted).toHaveLength(1);
  expect(JSON.parse(h.posted[0].body!)).toEqual({ ...action, from: "harness", via: { row: "aside", by: "click" } });
});

it("does not treat a normal stop response as a confirmed forced stop", async () => {
  const h = setup();
  expect(await steer(h.target, { kind: "stop", force: true })).toBe("unknown");
  expect(h.posted).toHaveLength(1);
});
