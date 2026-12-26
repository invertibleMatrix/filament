import { located, readFolders } from "../../src/model/inbox/places";
import type { InboxChat } from "../../src/model/inbox/read";

const chat = (cwd: string, parts: Partial<InboxChat> = {}) => ({ cwd, ...parts }) as InboxChat;

it("uses one encoded folder batch for the host and renders desktop worktree and pending marks", async () => {
  const cwd = "H:\\one & two";
  const row = chat(cwd, { places: ["/other", cwd, "/other"] });
  const get = jest.fn(async () => ({ status: 200, body: JSON.stringify({ places: {
    [cwd]: { ok: true, worktree: true, main: "/repo", place: cwd, head: "b91f6f2ce", uncommitted: { files: 2 } },
    "/other": { ok: true, branch: "fix", worktree: true, main: "/repo", place: "/other" },
    "/extra": { ok: true, branch: "not asked", place: "/extra" },
  } }) }));
  const result = await readFolders(get, [row, row, chat("/else", { runsOn: { machine: { id: "pc" }, chat: "other" } })]);
  expect(get).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledWith("/api/git/where?apart=1&cwd=H%3A%5Cone%20%26%20two&cwd=%2Fother");
  expect(result.size).toBe(2);
  expect(located(row, result).location).toBe("detached at b91f6f2ce +1 · 2 uncommitted");
  expect(located(chat("/new", { places: [cwd] }), result).location).toBeUndefined();
  expect(located(chat(cwd, { shelved: true }), result).location).toBeUndefined();
});

it("prioritizes working chats and leaves malformed, refused and default branches off the row", async () => {
  const rows = Array.from({ length: 120 }, (_, i) => chat("/" + i));
  const live = chat("/live", { group: "works" });
  let path = "";
  const folders = await readFolders(async (request) => {
    path = request;
    return { status: 200, body: JSON.stringify({ places: {
      "/live": { ok: true, place: "/live", branch: "main", onBase: true, base: "main", ahead: 10 },
      "/0": { ok: false, refused: true, place: "/0" },
      "/1": { ok: true, place: "/1", branch: { title: "invalid" } },
    } }) };
  }, [...rows, live, chat("/bad\npath")]);
  expect(path.split("&cwd=")).toHaveLength(21);
  expect(path.split("&cwd=")[1]).toBe("%2Flive");
  expect(folders.size).toBe(1);
  expect(located(live, folders)).toBe(live);
});
