import type { Request } from "../../modules/filament-transport";
import { sidebar, type Action } from "../../src/connection/sidebar";

function fixture(action: Action = { kind: "archive" }) {
  const session = new AbortController();
  const state = {
    asks: false, owner: true, writer: true, hash: "start", current: "c", replies: true, posting: true, moved: false,
    folder: { away: true }, threads: ["one", "two"], archived: ["c", "one", "two"],
    title: "Chat", hidden: false, folders: [] as string[], scope: "full", lead: "lead", pinned: false, turn: 4, busy: false,
  };
  const writes: Request[] = [];
  const ok = (body: unknown) => ({ status: 200, body: JSON.stringify(body) });
  const target = {
    device: { machineId: "pc", handle: "test", deviceId: "phone" },
    chat: { machine: { id: "pc", status: "online", scope: "full" }, there: { chain: "c" },
      title: "Chat", key: "m:pc/chat:c", pinned: false, threadOf: "m:pc/chat:lead" },
    grant: { tab: "tab", chainId: "c" },
    editor: { signal: session.signal, verify: async () => state.owner, writer: {
      canSend: () => state.writer, owns: () => state.writer,
      verify: async () => { state.writer = state.posting; },
    } },
    native: { cancel: jest.fn(), request: async (handle: string, _id: string, req: Request) => {
      if (handle !== "test" || req.tab !== "tab" || (!req.path.startsWith("/api/sessions/c/") && req.path !== "/api/memory/sessions/c/delete")) throw new Error("Wrong machine");
      if (req.method !== "GET") {
        writes.push(req);
        if (!state.replies) throw new Error("Offline");
        if (req.path.endsWith("/delete")) return ok({ deleted: "session", id: state.current });
        return ok({ ok: true, foldersNotMade: state.folders, threadsBack: ["one"], flat: { "display.archived": false, "display.pinned": true, "display.unread": true, "display.title": "New" },
          id: "c", lead: "lead", chainId: "fork", thread: { id: "child" }, archived: state.archived });
      }
      if (req.path.endsWith("/settings")) return ok({ chainId: state.current, hash: state.hash, effective: {
        display: { archived: state.hidden, pinned: state.pinned, title: state.title },
      } });
      if (req.path.endsWith("/threads")) return ok({ id: "c", lead: { id: state.lead } });
      if (req.path.endsWith("/asks")) return ok({ chainId: "c", asks: state.asks ? [{}] : [] });
      if (req.path.endsWith("/live-state")) return ok({ archived: false, live: state.busy || null });
      if (req.path.includes("/transcript")) return ok({ chainId: "c", cwd: "/work", live: state.busy || null, paused: null,
        turns: [{ n: state.turn, turnId: state.turn }] });
      return ok({ lead: { id: "c" }, threads: state.threads.map((id) => ({ id, folder: state.folder })) });
    } },
  } as unknown as Parameters<typeof sidebar>[0];
  return { state, session, target, writes, api: sidebar(target, action) };
}

it.each([
  [{ kind: "pin" }, "writerPatch", "settings", { patch: { display: { pinned: true } } }],
  [{ kind: "unread" }, "writerPatch", "settings", { patch: { display: { unread: true } } }],
  [{ kind: "rename", title: " New " }, "writerPatch", "settings", { patch: { display: { title: "New" } } }],
  [{ kind: "detach" }, "writerPost", "detach", {}],
  [{ kind: "child" }, "writerPost", "child", { tell: false }],
  [{ kind: "fork" }, "writerPost", "fork", { atTurn: 4, strategy: "ditto", settings: "inherit", worktree: false }],
  [{ kind: "archive" }, "writerPost", "archive", { threads: true }],
] as const)("previews and writes %s once on the exact machine", async (action, method, path, body) => {
  const h = fixture(action);
  const preview = await h.api.preview();
  expect(h.writes).toHaveLength(0);
  expect(await Promise.all([h.api.submit(preview, true), h.api.submit(preview, true)])).toEqual(["done", "blocked"]);
  expect(h.writes).toEqual([{ method, path: "/api/sessions/c/" + path, tab: "tab", body: JSON.stringify(body) }]);
});

it.each([{ owner: false }, { writer: false }, { posting: false }, { hash: "new" }, { current: "d" },
  { threads: ["new"] }, { pinned: true }, { folder: { away: false, why: "Changes" } }])("cancels a changed archive %#", async (change) => {
  const h = fixture();
  const preview = await h.api.preview();
  Object.assign(h.state, change);
  expect(await h.api.submit(preview, true)).not.toBe("done");
  expect(h.writes).toHaveLength(0);
});

it.each([{ scope: "view" }, { id: "other" }, { status: "offline" }])("rejects a different owner %s", async (machine) => {
  const h = fixture();
  Object.assign(h.target.chat.machine, machine);
  await expect(h.api.preview()).rejects.toThrow();
  expect(h.writes).toHaveLength(0);
});

it.each([{ away: {} }, { runsOn: {} }, { history: "Archived" }])("refuses a nonlocal or historical chat %s", async (fields) => {
  const h = fixture();
  Object.assign(h.target.chat, fields);
  await expect(h.api.preview()).rejects.toThrow();
  expect(h.writes).toHaveLength(0);
});

it("reports a skipped descendant and does not repeat the archive", async () => {
  const h = fixture();
  const preview = await h.api.preview();
  expect(preview.rows[1].detail).toContain("keep branch");
  h.state.archived = ["c", "two"];
  expect(await h.api.submit(preview, true)).toBe("partial");
  expect(await h.api.submit(preview, true)).toBe("blocked");
});

it("refuses to detach from a different parent or fork an updated turn", async () => {
  for (const kind of ["detach", "fork"] as const) {
    const h = fixture({ kind });
    const preview = await h.api.preview();
    h.state.lead = "other";
    h.state.turn++;
    expect(await h.api.submit(preview)).not.toBe("done");
    expect(h.writes).toEqual([]);
  }
});

it("does not repeat a child creation if disconnected before the receipt", async () => {
  const h = fixture({ kind: "child" });
  const preview = await h.api.preview();
  h.state.replies = false;
  expect(await h.api.submit(preview)).toBe("unknown");
  expect(await h.api.submit(preview)).toBe("blocked");
  expect(h.writes).toHaveLength(1);
});

it("restores explicit archives only and reports a folder that could not be brought back", async () => {
  for (const partial of [false, true]) {
    const h = fixture({ kind: "restore" });
    await expect(h.api.preview()).rejects.toThrow();
    h.target.chat.history = "Archived project";
    await expect(h.api.preview()).rejects.toThrow();
    h.target.chat.history = "Archived";
    await expect(h.api.preview()).rejects.toThrow();
    h.state.hidden = true;
    h.state.pinned = true;
    if (partial) h.state.folders.push("one");
    expect(await h.api.submit(await h.api.preview())).toBe(partial ? "folders" : "family");
    expect(h.writes).toEqual([{ method: "writerPatch", path: "/api/sessions/c/settings", tab: "tab",
      body: JSON.stringify({ patch: { display: { archived: false } } }) }]);
  }
});

it("compares a long title with the original even when the visible part did not change", async () => {
  const h = fixture({ kind: "pin" });
  h.target.chat.title = "A".repeat(160);
  h.target.chat.originalTitle = h.state.title = h.target.chat.title + "tail";
  const preview = await h.api.preview();
  h.state.title += "changed";
  expect(await h.api.submit(preview)).toBe("blocked");
  expect(h.writes).toEqual([]);
});

it.each(["busy", "asks", "turn", "owner", "writer", "unchanged"])("rechecks a permanent deletion for %s", async (change) => {
  const { state, writes, api } = fixture({ kind: "delete" });
  const plan = await api.preview();
  expect(plan.detail).toContain("cannot be undone");
  expect(writes).toHaveLength(0);
  if (change === "busy" || change === "asks") state[change] = true;
  if (change === "owner" || change === "writer") state[change] = false;
  if (change === "turn") state.turn++;
  const result = await api.submit(plan);
  if (change === "unchanged") {
    expect(result).toBe("done");
    expect(writes).toEqual([{ method: "POST", tab: "tab", path: "/api/memory/sessions/c/delete", body: "{}" }]);
  } else {
    expect(result).not.toBe("done");
    expect(writes).toHaveLength(0);
  }
  expect(await api.submit(plan)).toBe("blocked");
});
