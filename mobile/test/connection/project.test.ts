import type { Request } from "../../modules/filament-transport";
import { applyProject, previewProject, type ProjectChange } from "../../src/connection/project";

function fixture(action: ProjectChange["action"]) {
  const device = { machineId: "pc", handle: "pc-handle", deviceId: "phone" };
  const stop = new AbortController();
  const details = { name: "Here", archived: action === "restore", cwd: "/work" };
  const target: ProjectChange = { action, version: 1, project: "p", machine: "pc", details };
  const calls: Request[] = [];
  const state = { machine: "pc", scope: "full", cwd: "/work", receipt: true, duplicate: false, cancel: false, pressless: false };
  const native = { cancel: jest.fn(), request: async (handle: string, _id: string, req: Request) => {
    if (handle !== device.handle || req.tab !== "tab") throw new Error("Wrong target");
    const ok = (body: unknown) => ({ status: 200, body: JSON.stringify(body) });
    if (req.path === "/api/remote/me") return ok({ who: "device", machine: { id: state.machine }, device: { id: "phone", scope: state.scope, pressless: state.pressless } });
    if (req.path === "/api/memory/projects") {
      if (state.cancel) stop.abort();
      const row = { id: "p", ...details, cwd: state.cwd };
      return ok({ projects: state.duplicate ? [row, row] : [row] });
    }
    calls.push(req);
    if (!state.receipt) throw new Error("Lost reply");
    return ok({ id: "p", archived: !details.archived });
  } };
  return { state, calls, send: () => applyProject(native, device, "tab", target, stop.signal) };
}

it.each(["archive", "restore"] as const)("sets the project archive flag on the reviewed computer for %s", async (action) => {
  const h = fixture(action);
  expect(await h.send()).toEqual({ status: "done" });
  expect(h.calls).toEqual([{ method: "POST", path: "/api/memory/projects/p/archive", tab: "tab",
    body: JSON.stringify({ archived: action === "archive" }) }]);
});

it.each([{ scope: "view" }, { machine: "mac" }, { cwd: "/there" }, { duplicate: true }, { cancel: true }])(
  "refuses a different or closed project before creating a chat %s", async (change) => {
    const h = fixture("create");
    Object.assign(h.state, change);
    expect(await h.send()).toEqual({ status: "blocked" });
    expect(h.calls).toEqual([]);
  });

it("leaves creation unconfirmed after a lost or mismatched receipt", async () => {
  for (const receipt of [true, false]) {
    const h = fixture("create");
    h.state.receipt = receipt;
    expect(await h.send()).toEqual({ status: "unknown" });
    expect(h.calls).toHaveLength(1);
  }
});

it("keeps a pairing without approval access from reactivating routines", async () => {
  const h = fixture("restore");
  h.state.pressless = true;
  expect(await h.send()).toEqual({ status: "blocked" });
  expect(h.calls).toEqual([]);
});

it("uses the machine's own No Project folder after the first chat is confirmed", async () => {
  const calls: Request[] = [];
  const home = { cwd: "/local/Everything", project: "home" };
  const native = { cancel: jest.fn(), request: async (_handle: string, _key: string, request: Request) => {
    calls.push(request);
    const replies: Record<string, unknown> = {
      "/api/remote/me": { who: "device", device: { id: "phone", scope: "full" }, machine: { id: "pc" } },
      "/api/memory/projects/everything": home,
      "/api/memory/projects": { projects: [{ id: "home", cwd: home.cwd, outside: true }] },
      "/api/sessions": { id: "fresh", projectId: "home", cwd: home.cwd, kind: "interactive" },
    };
    return { status: 200, body: JSON.stringify(replies[request.path]) };
  } };
  expect(await applyProject(native, { machineId: "pc", handle: "saved", deviceId: "phone" }, "tab", {
    version: 1, machine: "pc", project: "", details: { name: "No Project", outside: true, archived: false }, action: "create",
  }, new AbortController().signal)).toEqual({ status: "created", id: "fresh", project: "home" });
  expect(calls.filter((r) => r.method === "POST").map((r) => [r.path, r.body])).toEqual([
    ["/api/memory/projects/everything", "{}"], ["/api/sessions", JSON.stringify({ cwd: home.cwd, autoTitle: true })],
  ]);
});

function projectAction(action: ProjectChange["action"]) {
  const device = { machineId: "mac", deviceId: "phone", handle: "device" };
  const target: ProjectChange = { action, version: 1, project: "prod", machine: "mac", details: { name: "Work", cwd: "/work", archived: false } };
  const calls: Request[] = [];
  const signal = new AbortController().signal;
  const state = { seq: 12, present: action.startsWith("delete"), at: action === "restoreSpace" ? 100 : null,
    pressless: false, lost: false, words: "Its Space goes too: 9 tasks." };
  const native = { cancel: jest.fn(), request: async (_handle: string, _id: string, req: Request) => {
    const ok = (body: unknown) => ({ status: 200, body: JSON.stringify(body) });
    if (req.path === "/api/remote/me") return ok({ who: "device", machine: { id: "mac" }, device: { id: "phone", scope: "full", pressless: state.pressless } });
    if (req.path === "/api/memory/projects") return ok({ projects: [{ id: "prod", ...target.details }] });
    if (req.method === "GET") {
      if (req.path === "/api/git/places?cwd=%2Fwork") return ok({ ok: true, places: [{ path: "/work", branch: "main", main: true, locked: "" }] });
      if (req.path === "/api/space/prod/goes") return ok({ words: state.words, kept: "Other machines keep their memory." });
      if (req.path === "/api/space/prod") return state.present ? ok({ project: "prod", seq: state.seq })
        : { status: 404, body: JSON.stringify({ none: true, deletedAt: state.at }) };
      throw new Error("Unknown read");
    }
    calls.push(req);
    if (state.lost) throw new Error("Lost reply");
    if (action === "delete") return ok({ deleted: "project", id: "prod" });
    return ok({ ok: true, made: true, space: { project: "prod" }, at: state.at ?? 50 });
  } };
  return { target, calls, state, preview: () => previewProject(native, device, "me", target, signal),
    send: (seen?: Awaited<ReturnType<typeof previewProject>>) => applyProject(native, device, "me", target, signal, seen) };
}

it.each([
  ["makeSpace", "POST", "/api/space/prod"], ["restoreSpace", "POST", "/api/space/prod/back"],
  ["deleteSpace", "DELETE", "/api/space/prod"], ["delete", "POST", "/api/memory/projects/prod/delete"],
] as const)("confirms the reviewed project before %s", async (action, method, path) => {
  const h = projectAction(action);
  expect((await h.send()).status).toBe("blocked");
  const seen = await h.preview();
  if (action.startsWith("delete")) expect(seen.text).toContain("9 tasks");
  expect(h.calls).toHaveLength(0);
  expect((await h.send(seen)).status).toBe("done");
  expect(h.calls).toEqual([{ method, path, tab: "me", body: action === "makeSpace" ? JSON.stringify({ need: true }) : "{}" }]);
});

it("shows folders without enabling a project mutation", async () => {
  const h = projectAction("folders");
  const seen = await h.preview();
  expect(seen.text).toContain("Main folder · main · Locked");
  expect((await h.send(seen)).status).toBe("blocked");
  expect(h.calls).toEqual([]);
});

it.each(["state", "words", "scope", "folder", "restore"] as const)("requires another review after %s changes", async (reason) => {
  const h = projectAction(reason === "restore" ? "restoreSpace" : "delete");
  const seen = await h.preview();
  if (reason === "restore") h.state.at = 120;
  if (reason === "state") h.state.seq++;
  if (reason === "words") h.state.words = "New tasks";
  if (reason === "scope") h.state.pressless = true;
  if (reason === "folder") h.target.details.cwd = "/moved";
  expect((await h.send(seen)).status).toBe("blocked");
  expect(h.calls).toEqual([]);
});

it("does not silently replace a deleted Space or retry a lost response", async () => {
  const h = projectAction("makeSpace");
  h.state.at = 10;
  await expect(h.preview()).rejects.toThrow();
  h.state.at = null;
  h.state.lost = true;
  expect((await h.send(await h.preview())).status).toBe("unknown");
  expect(h.calls).toHaveLength(1);
});
