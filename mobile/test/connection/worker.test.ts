import type { Request } from "../../modules/filament-transport";
import { worker, type Job } from "../../src/connection/worker";
import { agentInfo } from "../../src/model/agent";

const ref = { agentId: "w", sessionId: "chat", machineId: "pc", version: 2 };
const ok = (data: object, status = 200) => ({ status, body: JSON.stringify(data) });
function setup(running = false, extra: object = {}) {
  const state = { approval: true, control: true, lost: false, repo: "project", partial: false, conflict: false, markers: false, replaced: false };
  const workerRow = {
    id: "w", chainId: "chat", status: running ? "running" : "failed", origin: "agent", running: true,
    background: false, runId: "r2", model: "m", work: { pending: 1, sig: "a:b" },
    exchanges: [{ runId: "r1", startedAt: 1, delivery: "held", report: "earlier report" },
      { runId: "r2", startedAt: 2, report: "newer" }], ...extra,
  };
  const info = agentInfo(ok({ subagent: workerRow }), ref);
  const posts: Request[] = [];
  const stop = new AbortController();
  const target = {
    target: ref, device: { machineId: "pc", handle: "phone" },
    grant: { chainId: "chat", tab: "mobile", status: "mine" },
    editor: { signal: stop.signal, verify: async (press: boolean) => press && state.approval,
      writer: { owns: () => state.control, canSend: () => true, verify: async () => {} } },
    native: {
      cancel: jest.fn(),
      request: async (_handle: string, _id: string, req: Request) => {
        if (req.method === "writerPost") {
          posts.push(req);
          if (state.lost) throw new Error("missing response");
          if (state.partial) return ok({ partial: true }, 409);
          return ok({ ok: true, came: [], subagent: state.replaced ? { ...workerRow, id: "sibling" } : workerRow, into: "queue" });
        }
        if (req.path === "/api/sessions/chat/subagents/w/apply-preview")
          return ok({ ok: true, repo: state.repo, files: 1, conflicts: state.conflict ? [{ path: "a" }] : [],
            came: [{ path: "a", how: state.markers ? "markers" : "merged" }], yours: { a: "v1" } });
        if (req.path === "/api/sessions/chat/subagents/w") return ok({ subagent: workerRow });
        throw new Error("Wrong worker");
      },
    },
  } as unknown as Parameters<typeof worker>[0];
  return { state, info, posts, workerRow, stop, service: worker(target, info) };
}

it.each([
  [true, { kind: "message", text: " hello " }, "message", { text: "hello" }],
  [true, { kind: "stop" }, "stop", {}],
  [true, { kind: "detach" }, "detach", { report: true }],
  [false, { kind: "retry" }, "follow-up", { prompt: "", again: true }],
  [false, { kind: "follow-up", text: " next " }, "follow-up", { prompt: "next" }],
  [false, { kind: "send", exchange: 0, when: "next" }, "send", { exchange: 0, when: "next" }],
] as const)("routes worker action %j %j once to the reviewed exchange", async (running, job, suffix, body) => {
  const h = setup(running);
  const result = await Promise.all([h.service.submit(job), h.service.submit(job)]);
  expect(result).toEqual([job.kind === "send" ? "queued" : "done", "blocked"]);
  expect(h.posts).toEqual([{ method: "writerPost", path: "/api/sessions/chat/subagents/w/" + suffix, tab: "mobile", body: JSON.stringify(body) }]);
});

it("uses original report indices while displaying newest first", async () => {
  const h = setup();
  expect(h.info.exchanges[1].report).toBe("earlier report");
  expect(h.info.actions?.held).toEqual([0]);
  await h.service.submit({ kind: "send", exchange: 1, when: "now" });
  expect(h.posts).toHaveLength(0);
});

it.each(["owner", "lost writer", "worker", "chat", "run", "closed", "text"])("blocks changes to %s before sending", async (change) => {
  const h = setup(true);
  if (change === "owner") h.state.approval = false;
  if (change === "lost writer") h.state.control = false;
  if (change === "worker") h.workerRow.id = "sibling";
  if (change === "chat") h.workerRow.chainId = "other";
  if (change === "run") h.workerRow.runId = "new-run";
  if (change === "closed") h.stop.abort();
  const action: Job = { kind: "message", text: change === "text" ? "" : "words" };
  await h.service.submit(action);
  expect(h.posts).toHaveLength(0);
});

it.each(["pending", "conflicts", "markers", "folder", "missing"])("requires a matching clean preview before applying (%s)", async (change) => {
  const h = setup();
  const preview = await h.service.preview();
  if (change === "pending") h.workerRow.work.sig = "a:c";
  if (change === "conflicts") h.state.conflict = true;
  if (change === "markers") h.state.markers = true;
  if (change === "folder") h.state.repo = "elsewhere";
  await h.service.submit({ kind: "apply" }, change === "missing" ? undefined : preview);
  expect(h.posts).toHaveLength(0);
});

it.each(["done", "unknown", "partial"])("reports %s for one confirmed clean apply", async (outcome) => {
  const h = setup();
  h.state.lost = outcome === "unknown";
  h.state.partial = outcome === "partial";
  const preview = await h.service.preview();
  const result = await h.service.submit({ kind: "apply" }, preview);
  expect(result).toBe(outcome);
  await h.service.submit({ kind: "apply" }, preview);
  expect(h.posts).toHaveLength(1);
});

it("does not message remote workers or reassign replies to a sibling", async () => {
  const remote = setup(true, { machine: { id: "mac" } });
  await remote.service.submit({ kind: "message", text: "hi" });
  expect(remote.posts).toHaveLength(0);
  const graph = setup(false, { task: "p1" });
  await graph.service.submit({ kind: "follow-up", text: "hi" });
  expect(graph.posts).toHaveLength(0);
  const other = setup();
  other.state.replaced = true;
  expect(await other.service.submit({ kind: "follow-up", text: "hi" })).toBe("unknown");
});

it("does not offer an Apply on an already marked preview", async () => {
  const h = setup();
  h.state.markers = true;
  const preview = await h.service.preview();
  expect(preview.conflicts).toEqual(["a"]);
  expect(await h.service.submit({ kind: "apply" }, preview)).toBe("changed");
  expect(h.posts).toHaveLength(0);
});

it("offers stop before a run ID, suppresses messages during checks and supports budget stops", () => {
  const waiting = setup(true, { runId: null, exchanges: [{ startedAt: 2, runId: null }] });
  expect(waiting.info.actions).toMatchObject({ running: true, message: true });
  expect(setup(true, { progress: { check: { n: 1 } } }).info.actions?.message).toBe(false);
  expect(setup(false, { status: "budget-stopped" }).info.actions?.follow).toBe(true);
});
