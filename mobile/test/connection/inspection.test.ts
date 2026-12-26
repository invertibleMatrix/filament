import type { FilamentTransport, Request } from "../../modules/filament-transport";
import { inspect, inspector, relative } from "../../src/connection/inspection";
import type { Detail } from "../../src/model/views";

function fixture() {
  const stop = new AbortController();
  const paths: string[] = [];
  const file = { path: "src/a #1.ts", place: "/work", status: "modified", agent: "w", from: "base", to: "tip", added: 3, removed: 1 };
  const run = { id: "live", status: "running", meta: { chain: "chat" }, events: 700 };
  const state = { recorded: true, large: false, dstSha: "worker", away: false, after: false, cwd: "/work", path: file.path, owner: "pc", output: "First", chain: "chat", v: 1 };
  const device = { handle: "test", machineId: "pc", deviceId: "phone" };
  const native = { cancel: jest.fn(), request: async (handle: string, _id: string, req: Request) => {
    if (handle !== "test" || req.method !== "GET" || req.tab !== "tab") throw new Error("Wrong scope");
    paths.push(req.path);
    if (req.path.startsWith("/api/files/") && state.large) throw Object.assign(new Error("Large file"), { code: "overflow" });
    const data: Record<string, unknown> = {
      "/api/sessions/chat/subagents/w/changes": { ok: true, files: [
        { status: "M", path: "file", srcSha: "base", dstSha: state.dstSha, added: 1, removed: 1 },
      ], diff: "+a" },
      "/api/memory/sessions": { sessions: [{ id: "chat", away: state.away }] },
      "/api/sessions/chat/transcript": { chainId: "chat", cwd: state.cwd, turns: [{ n: 7, run: state.recorded, requestIds: ["live"] }] },
      "/api/files/tree": { cwd: state.cwd, path: "src", entries: [
        { name: "a #1.ts", path: file.path, kind: "file" }, { name: "bad", path: "../bad", kind: "file" },
        { name: "link", path: "src/link", kind: "link" },
      ] },
      "/api/files/read": { cwd: state.cwd, path: state.path, kind: "text", content: state.output, truncated: true },
      "/api/memory/sessions/chat/changes": { chainId: state.chain, files: [
        { ...file, patch: "@@ -1,1 +72,2 @@\n" + "+line\n".repeat(8000) },
        { ...file, place: "/another" },
      ] },
      "/api/sessions/chat/made": { made: [{ title: "Plan", kind: "artifact", type: "doc", name: "plan", v: 1 }] },
      "/api/artifacts/plan/text": { v: state.v, markdown: "# Plan" },
      "/api/memory/sessions/chat/outputs": { chainId: "chat", files: [
        { path: "/work/src/out", name: "out" }, { path: "/workX/not-here", name: "outside" },
      ], gone: [{ path: "/gone" }], errors: [] },
      "/api/sessions/chat/commands": { commands: [{ command: "test", cwd: "/work", line: "Testing" }] },
      "/api/sessions/chat/live-state": { live: state.recorded ? { requestId: "live" } : null },
      "/api/runs/live": { run },
      "/api/runs/live/events": { run, events: [
        { type: "steer-aside", id: "s16-o3qas", as: "weighing" },
        { type: "steer-aside", id: "s16-o3qas", as: "question", answer: "No restart required." },
        { type: "tool-start", id: "call", name: "test" },
        { type: "tool-output", id: "call", text: "working" },
        { type: "tool-end", id: "call", exitCode: 0, ok: true, preview: "passed" },
      ] },
      "/api/sessions/chat/turns/7/calls/call/result": { id: "call", result: state.output, n: 7, cut: false },
    };
    if (req.path.startsWith("/api/files/") && state.after) state.away = true;
    return { status: 200, body: JSON.stringify(data[req.path.split("?")[0]]) };
  } } as unknown as FilamentTransport;
  const load = (detail: Detail) => inspect(inspector({ native, device, tab: "tab" },
    { ...detail, machineId: state.owner, version: 1, sessionId: "chat" }, stop.signal));
  return { state, stop, paths, load, run, file };
}

it.each(["", ".", "..", "/root", "c:/drive", "src/../a", "a\\b", "a//b", "a\n", "x\u202efile"])(
  "refuses to resolve a non-relative or deceptive path %j", (path) => expect(() => relative(path)).toThrow());

it("checks the chat before reading and after the host returns the file", async () => {
  const h = fixture();
  const list = await h.load({ tool: "Files", folder: true, path: "src" });
  expect(list.rows.map((r) => !!r.link)).toEqual([true, false, false]);
  const link = list.rows[0].link!;
  expect(await h.load(link)).toMatchObject({ partial: true, content: "First" });
  expect(h.paths).toContain("/api/files/read?cwd=%2Fwork&path=src%2Fa%20%231.ts");
  h.state.path = "src/other";
  await expect(h.load(link)).rejects.toThrow();
  h.state.cwd = "/elsewhere";
  h.state.path = h.file.path;
  await expect(h.load(link)).rejects.toThrow();
  h.state.cwd = "/work";
  h.state.after = true;
  await expect(h.load(link)).rejects.toThrow();
});

it("separates equal paths in different worktrees and refuses a changed snapshot", async () => {
  const h = fixture();
  const list = await h.load({ tool: "Changes" });
  const link = list.rows[0].link!;
  const diff = await h.load(link);
  expect(diff.link).toMatchObject({ tool: "Files", root: "/work", path: h.file.path, line: 72 });
  expect(diff.content!.trimEnd().split("\n")).toHaveLength(8001);
  expect((await h.load(list.rows[1].link!)).link).toBeUndefined();
  h.file.to = "new";
  await expect(h.load(link)).rejects.toThrow();
});

it("shows only the recorded document revision and opens outputs inside the working folder", async () => {
  const h = fixture();
  const page = await h.load({ tool: "Outputs" });
  expect(page.rows.map((r) => r.link?.tool)).toEqual(["Outputs", "Files", undefined]);
  expect((await h.load(page.rows[0].link!)).content).toBe("# Plan");
  h.state.v = 2;
  await expect(h.load(page.rows[0].link!)).rejects.toThrow();
});

it("shows the active command, latest run and exact saved result on demand", async () => {
  const h = fixture();
  const page = await h.load({ tool: "Run" });
  expect(page.active).toBe(true);
  expect(page.partial).toBe(true);
  expect(h.paths).toContain("/api/runs/live/events?since=400&limit=300&graphs=last");
  expect(page.rows[0].detail).toContain("Testing");
  expect(page.rows[1].detail).toContain("Exit 0");
  expect(page.rows.slice(2)).toEqual([{ title: "Answer · s16-o3qas", detail: "No restart required." }]);
  expect(h.paths.some((path) => path.endsWith("/result"))).toBe(false);
  expect((await h.load(page.rows[1].link!)).content).toBe("First");
  h.run.meta.chain = "other";
  await expect(h.load({ tool: "Run" })).rejects.toThrow();
});

it("refuses closed, moved or different-machine sessions", async () => {
  const h = fixture();
  h.state.owner = "mac";
  await expect(h.load({ tool: "Files" })).rejects.toThrow();
  expect(h.paths).toEqual([]);
  h.state.owner = "pc";
  h.state.away = true;
  await expect(h.load({ tool: "Files" })).rejects.toThrow();
  expect(h.paths).toHaveLength(1);
  h.stop.abort();
  await expect(h.load({ tool: "Files" })).rejects.toThrow();
  expect(h.paths).toHaveLength(1);
});

it("keeps commands visible for a turn without a saved run", async () => {
  const h = fixture();
  h.state.recorded = false;
  expect((await h.load({ tool: "Run" })).rows[0].detail).toContain("Testing");
  expect(h.paths.some((path) => path.startsWith("/api/runs/"))).toBe(false);
});

it("refuses same-size changes from a later worker version", async () => {
  const h = fixture();
  const { rows } = await h.load({ tool: "Changes", worker: "w" });
  expect(rows[0].detail).toContain("modified");
  h.state.dstSha = "other";
  await expect(h.load(rows[0].link!)).rejects.toThrow("Change moved");
});

it("distinguishes a response beyond the native limit from a missing file", async () => {
  const h = fixture();
  h.state.large = true;
  expect((await h.load({ tool: "Files", path: "pic.png" })).note).toContain("4 MB");
});
