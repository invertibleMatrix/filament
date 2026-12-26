import type { Request } from "../../modules/filament-transport";
import type { Draft } from "../../src/connection/turns/draft";
import { sidebar, type Action } from "../../src/connection/sidebar";

function setup(action: Action = { kind: "project", target: { to: "new" } }) {
  const writes: Request[] = [];
  const previews: unknown[] = [];
  const state = {
    text: "", queuedItems: 0, windows: false, copy: ["deps"], approval: true, access: true, owns: true, offline: false, version: "v", current: "old", waits: "New",
    queued: false, blocked: [] as string[], paths: ["file.ts"], previous: "prev", space: "active",
  };
  const ok = (value: unknown) => ({ status: 200, body: JSON.stringify(value) });
  const target = {
    draft: { get: () => ({ text: state.text, receipt: { status: "idle" }, queue: Array(state.queuedItems) }) } as unknown as Draft,
    device: { handle: "phone", machineId: "pc" },
    chat: { machine: { id: "pc", status: "online", scope: "full" }, there: { chain: "c" },
      key: "m:pc/chat:c", pinned: false, projectId: "old", moveWaits: "New" },
    grant: { tab: "here" },
    editor: { signal: new AbortController().signal, verify: async (approve: boolean) => state.access && (!approve || state.approval),
      writer: { canSend: () => state.owns, owns: () => state.owns, verify: async () => {} } },
    native: { cancel: jest.fn(), request: async (handle: string, _id: string, request: Request) => {
      if (handle !== "phone" || request.tab !== "here") throw new Error("Wrong device");
      const body = JSON.parse(request.body || "{}");
      const path = request.path;
      if (path.endsWith("/settings")) return ok({ chainId: "c", hash: "a", effective: { display: { pinned: false, archived: false } } });
      if (path.includes("&ids=")) return ok({ sessions: [{ id: "c", project: state.current, moveWaits: { name: state.waits } }] });
      if (path === "/api/spaces") return ok({ own: [], open: state.space === "active" ? { old: 0 } : {}, needs: {},
        back: state.space === "deleted" ? { old: 1111 } : {} });
      if (path === "/api/memory/sessions/c/move" && body.preview) {
        previews.push(body);
        return ok({ id: "c", from: state.current, fromName: "Old", fromCwd: "/old", to: "new", name: "New", cwd: "/new",
          waiting: state.queued, undo: body.undo, folder: body.folder, version: state.version, items: 1, reset: ["Always run"],
          permissions: "ask", detach: ["thread"], memories: [{ kind: "rule", text: "Review changes" }] });
      }
      if (path.includes("/transcript?")) return ok({ chainId: "c", cwd: state.windows ? "C:\\Repo\\sub" : "/a/sub",
        boundaries: [{ type: "moved", undoable: true, id: state.previous, from: "b", to: "a", files: 2 }] });
      if (path.includes("/git/places?")) return ok({ ok: true, places: [
        { path: state.windows ? "c:/repo" : "/a", ok: true }, { path: "/b", ok: true }, { path: "/gone", ok: true, missing: true }] });
      if (path.includes("/git/places/template?")) return ok({ ok: true, place: "/a",
        entries: [...state.copy.map((path) => ({ path, bytes: 20 })), { path: "absent", missing: true }] });
      if (path.includes("/move?")) return ok({ from: { cwd: "/a/sub", place: "/a" },
        to: { new: path.includes("name="), place: "/b", cwd: "/b/sub", branch: "feature" },
        goes: state.paths.map((name) => ({ path: name })), stays: [{ path: "draft", why: "edited later" }],
        ignored: { names: ["secret"] }, running: [{ command: "npm test" }], blocked: state.blocked });
      if (request.method === "GET") throw new Error("Unexpected read");
      writes.push(request);
      if (state.offline) throw new Error("Offline");
      if (path === "/api/memory/sessions/c/move") return ok({ id: "c", cancelled: !!body.cancel, name: "New",
        from: "old", to: "new", items: 1, cwd: "/new", queued: state.queued });
      return ok({ ok: true, move: { type: "moved", files: 1 }, cwd: "/b/sub", left: "branch stays" });
    } },
  } as unknown as Parameters<typeof sidebar>[0];
  return { api: sidebar(target, action), state, previews, writes };
}

it("uses a preview-safe project selector and confirms only the reviewed version", async () => {
  const { api, previews, writes } = setup();
  const plan = await api.preview();
  expect(previews).toEqual([{ to: "new", preview: true }]);
  expect(writes).toEqual([]);
  for (const detail of ["Always run", "thread", "Review changes", "ask"]) expect(plan.detail).toContain(detail);
  expect(await api.submit(plan)).toBe("done");
  expect(writes).toEqual([{ method: "POST", tab: "here", path: "/api/memory/sessions/c/move",
    body: JSON.stringify({ to: "new", version: "v" }) }]);
});

it.each(["version", "current", "access", "owns", "offline"] as const)("fails closed on a change to %s", async (field) => {
  const { api, state, writes } = setup();
  const plan = await api.preview();
  Object.assign(state, { [field]: field === "offline" ? true : typeof state[field] === "string" ? "changed" : false });
  expect(await api.submit(plan)).toBe(field === "offline" ? "unknown" : field === "version" ? "changed" : "blocked");
  expect(await api.submit(plan)).toBe("blocked");
  expect(writes).toHaveLength(field === "offline" ? 1 : 0);
});

it.each([{ folder: "/new" }, { outside: true }] as const)("queues a reviewed destination %j", async (target) => {
  const { api, state, writes } = setup({ kind: "project", target });
  state.queued = true;
  expect(await api.submit(await api.preview())).toBe("queued");
  expect(JSON.parse(writes[0].body!)).toEqual({ ...target, version: "v" });
});

it.each([{ undo: "receipt" }, { cancel: true }] as const)("reviews %j without sending a version", async (target) => {
  const { api, writes } = setup({ kind: "project", target });
  expect(await api.submit(await api.preview())).toBe("done");
  expect(JSON.parse(writes[0].body!)).toEqual(target);
});

it("prevents cancelling a different destination", async () => {
  const { api, state, writes } = setup({ kind: "project", target: { cancel: true } });
  const plan = await api.preview();
  state.waits = "Other";
  expect(await api.submit(plan)).toBe("blocked");
  expect(writes).toHaveLength(0);
});

it("excludes current and missing worktrees, returns the eligible undo", async () => {
  const { api } = setup({ kind: "places" });
  const { choices } = await api.preview();
  expect(choices?.places).toEqual([{ label: "/b", path: "/b" }]);
  expect(choices?.back?.id).toBe("prev");
});

it.each([{ place: "/b" }, { name: "feature" }])("guards the paths and worktree destination %j", async (target) => {
  const { api, writes } = setup({ kind: "worktree", target });
  const plan = await api.preview();
  for (const detail of ["edited later", "file.ts", "npm test", "secret"]) expect(plan.detail).toContain(detail);
  expect(await api.submit(plan)).toBe("done");
  expect(writes).toEqual([{ method: "writerPost", tab: "here", path: "/api/sessions/c/move",
    body: JSON.stringify({ to: "name" in target ? { ...target, copy: ["deps"] } : target, files: ["file.ts"] }) }]);
});

it.each([true, false])("does not submit blocked or changed worktree plans %s", async (blocked) => {
  const { api, state, writes } = setup({ kind: "worktree", target: { name: "feature" } });
  if (blocked) state.blocked.push("not safe");
  const plan = await api.preview();
  if (!blocked) state.paths = [];
  expect(await api.submit(plan)).toBe(blocked ? "blocked" : "changed");
  expect(writes).toHaveLength(0);
});

it("surfaces a worktree left in place by undo", async () => {
  const { api, writes } = setup({ kind: "worktree", target: { back: "prev" } });
  expect(await api.submit(await api.preview())).toBe("left");
  expect(writes[0].method).toBe("writerPost");
  expect(writes[0].path).toBe("/api/sessions/c/move/back");
  expect(JSON.parse(writes[0].body!)).toEqual({ id: "prev" });
});

it.each(["active", "missing", "deleted"])("only prepares a watcher draft for an eligible Space (%s)", async (space) => {
  const { api, state, writes } = setup({ kind: "watch" });
  state.space = space;
  if (space === "deleted") await expect(api.preview()).rejects.toThrow("Space deleted");
  else expect(await api.submit(await api.preview())).toBe("draft");
  expect(writes).toEqual(space === "missing" ?
    [{ method: "POST", tab: "here", path: "/api/space/old", body: '{"need":true}' }] : []);
});

it("detects template drift and never silently copies a later addition", async () => {
  const { api, state, writes } = setup({ kind: "worktree", target: { name: "feature" } });
  const plan = await api.preview();
  state.copy.push("extra");
  expect(await api.submit(plan)).toBe("changed");
  expect(writes).toHaveLength(0);
});

it("submits an explicit empty list when all entries are left out", async () => {
  const { api, state, writes } = setup({ kind: "worktree", target: { name: "feature", omit: ["deps"] } });
  state.approval = false;
  expect(await api.submit(await api.preview())).toBe("done");
  expect(JSON.parse(writes[0].body!).to.copy).toEqual([]);
});

it("matches a Windows folder to the same place returned by Git", async () => {
  const { api, state } = setup({ kind: "places" });
  state.windows = true;
  expect((await api.preview()).choices?.places).toEqual([{ path: "/b", label: "/b" }]);
});

it("checks queued messages again before project undo", async () => {
  const { api, state, writes } = setup({ kind: "project", target: { undo: "receipt" } });
  const plan = await api.preview();
  state.queuedItems = 1;
  expect(await api.submit(plan)).toBe("blocked");
  expect(writes).toHaveLength(0);
});

it("checks draft space before creating a Space", async () => {
  const { api, state, writes } = setup({ kind: "watch" });
  state.approval = false;
  state.space = "missing";
  const plan = await api.preview();
  state.text = "a".repeat(65530);
  expect(await api.submit(plan)).toBe("blocked");
  expect(writes).toHaveLength(0);
});

it("allows a Full device without approvals to cancel a queued move but blocks moving to a project", async () => {
  const move = setup();
  move.state.approval = false;
  await expect(move.api.preview()).rejects.toThrow();
  const cancel = setup({ kind: "project", target: { cancel: true } });
  cancel.state.approval = false;
  expect(await cancel.api.submit(await cancel.api.preview())).toBe("done");
});
