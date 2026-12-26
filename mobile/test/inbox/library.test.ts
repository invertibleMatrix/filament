import { readLibrary, readSpaces, readSubject } from "../../src/model/library";

const ok = (value: unknown) => ({ status: 200, body: JSON.stringify(value) });

it("does not request restricted counts for view-only devices", async () => {
  const read = jest.fn();
  await expect(readLibrary("Memory", "view", read)).rejects.toThrow();
  await expect(readLibrary("Plugins & Connectors", "view", read)).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
});

it("counts installed plugins once and excludes orphaned connectors", async () => {
  const read = jest.fn()
    .mockResolvedValueOnce(ok({ plugins: [{ name: "Design" }] }))
    .mockResolvedValueOnce(ok({ servers: [
      { name: "Local" }, { name: "Stale", orphan: true }, { name: "Linked", plugin: "Design" },
    ] }));
  expect(await readLibrary("Plugins & Connectors", "full", read)).toEqual({
    count: 2, entries: [{ name: "Design", detail: "Plugin" }, { name: "Local", detail: "Connector" }],
  });
  expect(read.mock.calls).toEqual([["/api/plugins/installed"], ["/api/mcp-servers?scope=all"]]);
});

it("exposes only account availability and usage windows", async () => {
  const result = await readLibrary("Accounts & limits", "view", async () => ok({ agents: [
    { name: "Coder", account: { login: "hidden", windows: [
      { label: "Week", usedPercent: 71.2 }, { label: "Day", usedPercent: 100, state: "reset" },
    ] } },
    { name: "Other", off: true },
  ] }));
  expect(result.entries).toEqual([{ name: "Coder", detail: "Week · 71%" }, { name: "Other", detail: "Disabled" }]);
});

it("counts memories across scopes and merges open spaces with owned ones", async () => {
  const memory = await readLibrary("Memory", "full", async () => ok({
    scopes: [{ name: "Here", claims: 1 }, { name: "Together", claims: 4 }],
  }));
  expect(memory.count).toBe(5);
  const spaces = await readLibrary("Spaces", "view", async () => ok({
    own: [{ project: "one", name: "First" }], open: { one: {}, two: {} }, needs: { one: 2 },
  }));
  expect(spaces.entries).toEqual([{ name: "First", detail: "2 need you" }, { name: "two", detail: "" }]);
});

it("distinguishes an empty catalog from denied or malformed responses", async () => {
  expect((await readLibrary("Skills", "view", async () => ok({ skills: [] }))).count).toBe(0);
  await expect(readLibrary("Artifacts", "view", async () => ok({}))).rejects.toThrow();
  await expect(readLibrary("Agents", "view", async () => ({ status: 403, body: "" }))).rejects.toThrow();
});

it("shows plugin skills and commands alongside installed skills", async () => {
  const result = await readLibrary("Skills", "view", async () => ok({
    skills: [{ name: "Test" }],
    plugins: [{ name: "Tools", skills: ["Tools:Read"], commands: ["Tools:Check"] }],
  }));
  expect(result.count).toBe(3);
  expect(result.entries.map((row) => row.name)).toEqual(["Test", "Tools:Read", "Tools:Check"]);
});

it("never reports an empty catalog or exposes diagnostics when a connector layer failed", async () => {
  const read = jest.fn()
    .mockResolvedValueOnce(ok({ plugins: [] }))
    .mockResolvedValueOnce(ok({ servers: [], unread: [{ errors: ["private"] }] }));
  const result = await readLibrary("Plugins & Connectors", "full", read);
  expect(result).toMatchObject({ partial: true });
  expect(JSON.stringify(result)).not.toContain("private");
});

it("distinguishes an empty Space from a missing count and excludes private fields", async () => {
  const result = await readSpaces(async () => ok({
    own: [{ project: "local", name: "Team", folder: "/private" }], open: { local: 0, app: 5, unknown: -1 },
    needs: { app: 2 }, back: { previous: 100, unrelated: 0 },
    apps: { app: [{ title: "Pulse", sources: ["/private"], draft: true }] },
    routines: { app: { failed: true } }, watchers: { app: { failed: false } },
  }));
  expect(result.projects.get("app")).toEqual({
    name: "app", open: 5, needs: 2, details: ["Routines · Run failed", "Watchers", "Pulse · Draft"],
  });
  expect(result.projects.get("local")).toMatchObject({ name: "Team", open: 0 });
  expect(result.projects.get("unknown")?.open).toBeUndefined();
  expect(result.deleted).toEqual(new Set(["previous"]));
  expect(JSON.stringify([...result.projects])).not.toContain("private");
});

it("lets a full device open a Space in board order and filter its newest activity by task", async () => {
  const data = { project: "work", names: { chat: "Release" }, logMore: 5,
    tasks: [
      { id: "t4", title: "Finished", column: "done" },
      { id: "t2", title: "Active", column: "doing", chain: "chat", files: [{ name: "notes.txt" }] },
    ], needs: [{ title: "Decision", text: "Choose" }],
    log: [{ by: { chain: "chat" }, task: "t2", text: "Earlier" }, { by: {}, text: "Another task" },
      { by: { chain: "chat" }, task: "t2", text: "Latest" }],
  };
  const read = jest.fn(async () => ok(data));
  const subject = { kind: "space", id: "work" } as const;
  const result = await readSubject(subject, "full", read);
  expect(read).toHaveBeenCalledWith("/api/space/work");
  expect(result.entries.slice(0, 3).map((entry) => entry.name)).toEqual(["Needs you · Decision", "Doing · Active", "Done · Finished"]);
  expect(result.entries[1].detail).toContain("notes.txt");
  const detail = await readSubject(result.entries[1].subject!, "full", read);
  expect(detail.entries.slice(-2).map((e) => e.detail)).toEqual(["Latest", "Earlier"]);
  expect(detail.entries[0].detail).toContain("Release");
  expect(detail.entries.map((e) => e.detail)).not.toContain("Another task");
  expect(detail.partial).toContain("5 older");
  data.project = "other";
  await expect(readSubject(subject, "full", read)).rejects.toThrow();
});

it("limits view-only readers to artifacts, rejects unsafe addresses and checks a specific document version", async () => {
  const read = jest.fn();
  for (const kind of ["memory", "space", "skill"] as const) {
    await expect(readSubject({ kind, id: "x" }, "view", read)).rejects.toThrow();
  }
  for (const id of ["", ".", "..", "a/b", "%2F", "id?x", "a\\b"]) {
    await expect(readSubject({ kind: "artifact", id }, "full", read)).rejects.toThrow();
  }
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(ok({ name: "notes", type: "doc", versions: [{ v: 1 }, { v: 2 }] }))
    .mockResolvedValueOnce(ok({ v: 2, markdown: "Title" })).mockResolvedValueOnce(ok({ v: 1, markdown: "Changed" }));
  const page = await readSubject({ kind: "artifact", id: "notes" }, "view", read);
  const version = page.entries[0].subject!;
  expect((await readSubject(version, "view", read)).entries[0].detail).toBe("Title");
  expect(read).toHaveBeenLastCalledWith("/api/artifacts/notes/text?v=2");
  await expect(readSubject(version, "view", read)).rejects.toThrow();
});

it("keeps memory states and text searches separate by project, with a visible limit", async () => {
  const scopes = await readLibrary("Memory", "full", async () => ok({
    scopes: [{ project: null, name: "Everywhere", claims: 1 }, { project: "p", name: "Build", claims: 3 }],
  }));
  const read = jest.fn().mockResolvedValueOnce(ok({ project: "p", claims: [{ id: "i12", text: "Proposal", flags: ["Check"] }], more: 4 }))
    .mockResolvedValueOnce(ok({ project: null, claims: [], more: 0 })).mockResolvedValueOnce(ok({ project: "p", claims: [], more: 0 }));
  const project = await readSubject(scopes.entries[1].subject!, "full", read, { state: "review", query: "A & B" });
  expect(read).toHaveBeenCalledWith("/api/memory/claims?project=p&state=review&limit=200&q=A%20%26%20B");
  expect(project.entries[0].detail).toBe("Proposal\nCheck");
  expect(project.partial).toContain("4 more");
  await readSubject(scopes.entries[0].subject!, "full", read);
  expect(read).toHaveBeenLastCalledWith("/api/memory/claims?state=standing&limit=200");
  await expect(readSubject(scopes.entries[0].subject!, "full", read)).rejects.toThrow();
});

it("reads the selected skill without treating plugin commands as skill paths", async () => {
  const skills = await readLibrary("Skills", "full", async () => ok({
    skills: [{ name: "pretty", on: { on: true } }], plugins: [{ name: "design", commands: ["design:pretty"] }],
  }));
  expect(skills.entries[1].subject).toBeUndefined();
  const body = "Read me. ".repeat(80);
  const read = jest.fn(async () => ok({ name: "pretty", text: body, cut: true, files: ["other.md"] }));
  const page = await readSubject(skills.entries[0].subject!, "full", read);
  expect(read).toHaveBeenCalledWith("/api/skills/pretty");
  expect(page.entries[0].detail).toBe(body);
  expect(page.partial).toBeTruthy();
});

it("keeps board rank, fed and pulled cards and remote activity attribution", async () => {
  const read = async () => ok({
    project: "p", needs: [{ title: "Review", machine: { name: "Mac" } }],
    tasks: [
      { id: "t1", title: "Later", column: "planned", parked: true, rank: 1 },
      { id: "t2", title: "Next", column: "planned", parked: false, rank: 3 },
      { id: "t3", title: "First", column: "planned", parked: false, rank: 2 },
    ],
    feeds: { tasks: [{ title: "CI", task: "Compile", column: "doing" }], counts: [{ more: 3, title: "CI" }] },
    pulled: { tasks: [{ title: "Issues", task: "Bug", keyWords: "#4", column: "waits" }] },
    log: [{ by: { kind: "machine", name: "Mac", who: "Runner" }, text: "Updated" },
      { by: { kind: "agent", chain: "main", name: "Builder" }, text: "Built" }], names: { main: "Lead" },
  });
  const result = await readSubject({ kind: "space", id: "p" }, "full", read);
  expect(result.partial).toContain("3 more");
  expect(result.entries[0].detail).toContain("On Mac");
  expect(result.entries.map((entry) => entry.name).slice(1)).toEqual([
    "Planned · First", "Planned · Next", "Planned · Parked · Later", "Doing · Compile", "Waits for you · #4 · Bug",
    "What happened", "Builder · Lead", "On Mac · Runner",
  ]);
});
