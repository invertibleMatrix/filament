import { recordsOf } from "../../../test/helpers/bar-families";
import { cases, machines } from "../../../test/fixtures/bar-families.json";
import { readHistory, readInbox, withHistory } from "../../src/model/inbox/read";
import { inboxLists } from "../../src/model/inbox/lists";

function fixture(machine, source) {
  const access = { machineId: machine.id, name: machine.name, flags: new Set(), scope: "view" };
  const get = jest.fn(async (path) => {
    const route = path.split("?")[0];
    if (route === "/api/memory/sessions") return ok({ sessions: source.sessions });
    if (route === "/api/memory/projects") return ok({ projects: source.projects });
    if (route === "/api/runs") return ok({ runs: source.runs });
    if (route === "/api/sessions/holders") return ok({ holders: [], commands: [] });
    if (route.endsWith("/asks")) return ok({ chainId: route.split("/")[3], asks: [] });
    throw new Error("Unexpected read " + path);
  });
  return { get, access, signal: new AbortController().signal };
}

const ok = (value) => ({ status: 200, body: JSON.stringify(value) });
const said = (line) => {
  if (line.kind === "heading") return "# " + line.title;
  if (line.kind === "finished") return [line.depth, line.rows.length + " finished"];
  const c = line.chat;
  return [line.depth, c.title, c.away?.standing === "held" ? { to: c.away.to.id } : c.runsOn?.machine.id || c.machine.id];
};

it.each(cases)("matches the desktop fixture for $name", async (example) => {
  const data = await Promise.all(machines.map((m) => readInbox(fixture(m, recordsOf(example.chats, m.id)))));
  const lists = inboxLists(data, new Set(example.hidden), !!example.byMachine);
  const now = lists.now.map((line) => [line.group, ...said(line)]);
  const rows = example.byMachine
    ? machines.flatMap((m) => ["@ " + m.name, ...lists.chats.filter((line) => line.owner === m.id).map(said)])
    : lists.chats.map(said);
  expect(now).toEqual(example.now || []);
  expect(rows).toEqual(example.rows);
});

it("keeps identical session IDs separate and never routes through a stand-in", async () => {
  const replies = await Promise.all(machines.slice(0, 2).map((m) =>
    readInbox(fixture(m, recordsOf([{ id: "one", title: m.name, on: m.id, minutes: 3 }], m.id))),
  ));
  const { chats } = inboxLists(replies);
  expect(chats.filter((line) => line.kind === "chat").map((line) => line.chat.key).sort())
    .toEqual(["m:mac/chat:one", "m:pc/chat:one"]);
});

it("reads another page, checks agents' questions and refreshes active IDs without polling transcripts", async () => {
  const data = recordsOf([{ id: "active", title: "Work", on: "pc", minutes: 1, run: "running" }], "pc");
  const host = fixture(machines[0], data);
  data.runs.push({ id: "agent", kind: "subagent", status: "running", meta: { chain: "active" } });
  const first = Array.from({ length: 100 }, (_, i) => ({ id: "item" + i, title: "Title " + i }));
  const original = host.get.getMockImplementation();
  host.get.mockImplementation(async (path) => {
    if (path.startsWith("/api/memory/sessions?") && !path.includes("offset=") && !path.includes("ids="))
      return ok({ sessions: first });
    if (path.endsWith("/asks")) return ok({ chainId: "active", asks: [{ from: "agent", id: "agent.2" }] });
    if (path.includes("/subagents?")) return ok({ chainId: "active", subagents: [{ id: "agent", name: "Scout", status: "running" }] });
    if (path.endsWith("/holders"))
      return ok({ holders: [], commands: [{ chainId: "active", commands: [{ id: "job", command: "test", logPath: "private" }] }] });
    return original(path);
  });
  const source = await readInbox(host);
  expect(source.recent).toHaveLength(101);
  const { now } = inboxLists([source]);
  expect(now[0]).toMatchObject({ group: "needs", chat: { title: "Work", asks: 1, agents: [{ name: "Scout" }], commands: ["test"] } });
  expect(JSON.stringify(source)).not.toContain("private");
  await readInbox(host);
  const calls = host.get.mock.calls.map(([path]) => path);
  expect(calls.filter((p) => p.includes("offset="))).toHaveLength(1);
  expect(calls.some((p) => p.includes("ids=active"))).toBe(true);
  expect(calls.some((p) => p.includes("/transcript"))).toBe(false);
});

it("bounds repeated pages and fails closed on a malformed list", async () => {
  const host = fixture(machines[0], {
    sessions: Array.from({ length: 100 }, (_, i) => ({ id: "item" + i })),
    projects: [], runs: [],
  });
  const result = await readInbox(host);
  expect(result.partial).toBe(true);
  expect(result.recent).toHaveLength(100);
  expect(host.get.mock.calls.filter(([path]) => path.startsWith("/api/memory/sessions"))).toHaveLength(2);
  const other = fixture(machines[0], { sessions: {}, projects: [], runs: [] });
  await expect(readInbox(other)).rejects.toThrow();
});

it("limits extra reads even when every chat rejects its details", async () => {
  const items = Array.from({ length: 12 }, (_, i) => ({
    id: "item" + i, title: "Task", minutes: i + 1, on: "pc", run: "running",
  }));
  const host = fixture(machines[0], recordsOf(items, "pc"));
  const original = host.get.getMockImplementation();
  host.get.mockImplementation(async (path) => path.endsWith("/asks") ? { status: 500, body: "" } : original(path));
  const result = await readInbox(host);
  expect(result.partial).toBe(true);
  expect(host.get.mock.calls.filter(([path]) => path.endsWith("/asks"))).toHaveLength(6);
});

it("keeps failed work distinct, notices a completion, and excludes archived projects", async () => {
  const records = recordsOf([
    { id: "broken", on: "pc", title: "Broken", run: "failed", minutes: 2 },
    { id: "busy", on: "pc", title: "Busy", run: "running", minutes: 3 },
    { id: "gone", on: "pc", title: "Old", project: "past", minutes: 5 },
  ], "pc");
  records.projects.find((project) => project.id === "past").archived = true;
  const host = fixture(machines[0], records);
  const first = inboxLists([await readInbox(host)]);
  expect(first.now.map(said)).toEqual([[0, "Busy", "pc"], [0, "Broken", "pc"]]);
  expect(first.now[1].chat.last.failed).toBe(true);
  // The shared list keeps the project even when all of its chats are in Now.
  expect(first.chats.map(said)).toEqual(["# app"]);
  records.sessions.find((s) => s.id === "busy").unread = true;
  records.runs.find((run) => run.meta.chain === "busy").status = "done";
  const second = inboxLists([await readInbox(host)]);
  expect(second.now.map((line) => line.group)).toEqual(["done", "done"]);
});

it("refreshes a chat that started and finished between two directory reads", async () => {
  const source = recordsOf([{ id: "work", title: "Work", on: "pc", minutes: 3 }], "pc");
  const host = fixture(machines[0], source);
  await readInbox(host);
  source.sessions[0].unread = true;
  source.runs.unshift({ kind: "agent-turn", id: "quick", meta: { chain: "work" }, status: "done" });
  expect((await readInbox(host)).recent[0]).toMatchObject({ group: "done", last: { runId: "quick" } });
  await readInbox(host);
  expect(host.get.mock.calls.filter(([path]) => path.includes("ids=work"))).toHaveLength(1);
});

it("deduplicates deliveries without merging requests from different actors or runs", async () => {
  const host = fixture(machines[0], recordsOf([
    { id: "work", title: "Work", on: "pc", minutes: 1, run: "running" },
  ], "pc"));
  const ask = { id: "q1", runId: "r", from: "a", question: "First" };
  const original = host.get.getMockImplementation();
  host.get.mockImplementation(async (path) => path.endsWith("/asks")
    ? ok({ chainId: "work", asks: [ask, ask, { ...ask, from: "b" }, { ...ask, runId: "next" }] })
    : original(path));
  const chat = (await readInbox(host)).recent[0];
  expect(chat.requests.map(({ from, runId }) => [from, runId])).toEqual([["a", "r"], ["b", "r"], ["a", "next"]]);
  expect(chat.asks).toBe(3);
});

it.each([20, 21])("reports when the command list is clipped at %i entries", async (count) => {
  const host = fixture(machines[0], recordsOf([{ id: "work", on: "pc", title: "Work", minutes: 1 }], "pc"));
  const original = host.get.getMockImplementation();
  const commands = Array.from({ length: count }, (_, i) => ({ command: "build " + i }));
  host.get.mockImplementation(async (path) => path.endsWith("/holders")
    ? ok({ holders: [], commands: [{ chainId: "work", commands }] })
    : original(path));
  const result = await readInbox(host);
  expect(result.recent[0].commands).toHaveLength(20);
  expect(result.partial).toBe(count > 20);
});

it("finds a remote worker by its parent run and keeps older active workers ahead of completed ones", async () => {
  const data = recordsOf([{ id: "work", title: "Lead", on: "pc", run: "done", minutes: 3 }], "pc");
  data.runs.unshift({
    kind: "remote-subagent", id: "mirror", status: "running", parentId: data.runs[0].id, meta: { subagent: "far" },
  });
  const host = fixture(machines[0], data);
  const original = host.get.getMockImplementation();
  const subagents = Array.from({ length: 32 }, (_, i) => ({ id: "done-" + i, status: "done" }));
  subagents.push({ id: "far", status: "running" });
  host.get.mockImplementation(async (path) => path.includes("/subagents?")
    ? ok({ chainId: "work", subagents }) : original(path));
  const result = await readInbox(host);
  expect(result.recent[0].agents[0]).toMatchObject({ id: "far", status: "running" });
  expect(result.recent[0].agents).toHaveLength(32);
  expect(result.partial).toBe(true);
});

it("limits discovery for a remote run with no parent and only shows a worker on its verified chat", async () => {
  const chats = Array.from({ length: 9 }, (_, n) => ({ id: "item" + n, title: "Task", on: "pc", minutes: n + 1 }));
  const data = recordsOf(chats, "pc");
  data.runs = [{ id: "remote", kind: "remote-subagent", status: "running", meta: { subagent: "far" } }];
  const host = fixture(machines[0], data);
  const original = host.get.getMockImplementation();
  host.get.mockImplementation(async (path) => {
    if (!path.includes("/subagents?")) return original(path);
    const chainId = path.split("/")[3];
    const worker = { id: "far", status: "running", chainId: "item1" };
    return ok({ chainId, subagents: [worker] });
  });
  const result = await readInbox(host);
  expect(result.partial).toBe(true);
  expect(host.get.mock.calls.filter(([path]) => path.includes("/subagents?"))).toHaveLength(6);
  expect(result.recent.filter((chat) => chat.agents.length).map((chat) => chat.there.chain)).toEqual(["item1"]);
});

it("reads archived projects separately and keeps internals out of the live Inbox", async () => {
  const source = {
    sessions: [{ id: "current", project: "work" }, { id: "old", project: "work", archived: true }],
    projects: [{ id: "work", name: "Today" }, { id: "past", name: "Past", archived: true }], runs: [],
  };
  const host = fixture(machines[0], source);
  const inbox = await readInbox(host);
  expect(inbox.recent.map((c) => c.there.chain)).toEqual(["current"]);
  expect(host.get.mock.calls.some(([path]) => /archived=|tick/.test(path))).toBe(false);
  const archived = { id: "old", project: "past", archived: true };
  host.get.mockImplementation(async (path) => {
    if (path.includes("project=past")) return ok({ sessions: [archived, { id: "other", project: "past" }] });
    if (path.includes("archived=only")) return ok({ sessions: [archived, { id: "round", kind: "tick", archived: true }] });
    return ok({ sessions: [{ id: "run", kind: "tick" }, { id: "worker", kind: "subagent" }, archived] });
  });
  inbox.history = await readHistory(host, inbox, "archived");
  expect(withHistory(inbox, "archived").recent.map((c) => c.there.chain)).toEqual(["old", "other"]);
  expect(inbox.history.chats.map((c) => c.history)).toEqual(["Archived", "Archived project"]);
  expect(withHistory(inbox, "archivedAll").recent).toEqual([]);
  inbox.history = await readHistory(host, inbox, "archivedAll");
  expect(inbox.history.chats.map((c) => c.there.chain)).toEqual(["old", "round", "other"]);
  inbox.history = await readHistory(host, inbox, "rounds");
  expect(withHistory(inbox, "rounds").recent.map((c) => c.history)).toEqual([undefined, "Round", "Subagent"]);
  expect(withHistory(inbox).recent.map((c) => c.there.chain)).toEqual(["current"]);
});

it("caps archive fan-out across projects and never reads a cancelled session", async () => {
  const projects = Array.from({ length: 10 }, (_, i) => ({ id: "p" + i, archived: true }));
  const host = fixture(machines[0], { projects, sessions: [], runs: [] });
  const inbox = await readInbox(host);
  host.get.mockClear();
  expect((await readHistory(host, inbox, "archived")).partial).toBe(true);
  expect(host.get).toHaveBeenCalledTimes(5);
  const stop = new AbortController();
  stop.abort();
  await expect(readHistory({ ...host, signal: stop.signal }, inbox, "archived")).rejects.toThrow("Closed");
  expect(host.get).toHaveBeenCalledTimes(5);
});

it("keeps distinct requests and masks secrets without retaining commands, forms or options in Inbox", async () => {
  const host = fixture(machines[0], recordsOf([{ id: "work", title: "Review", on: "pc", run: "running", minutes: 3 }], "pc"));
  const original = host.get.getMockImplementation();
  const ask = { id: "run.q1", runId: "run", from: "coding-agent", question: "Which version?", at: 2 };
  const secret = { id: "run.q2", runId: "run", question: "private", form: { kind: "secret" }, at: 3 };
  const grant = { id: "worker.1", from: "worker", kind: "permission", command: "private", options: ["private"], at: 1 };
  host.get.mockImplementation(async (path) => path.endsWith("/asks")
    ? ok({ chainId: "work", asks: [grant, secret, ask, ask] }) : original(path));
  const result = await readInbox(host);
  expect(result.recent[0].asks).toBe(3);
  expect(result.recent[0].requests.map((r) => r.title))
    .toEqual(["Secret requested on desktop", "Which version?", "Waiting for command review"]);
  expect(JSON.stringify(result)).not.toContain("private");
});

it("keeps a verified waiting question when the subagent list fails separately", async () => {
  const source = recordsOf([{ id: "work", on: "pc", title: "Review", run: "running", minutes: 1 }], "pc");
  source.runs.unshift({ id: "worker", kind: "subagent", status: "running", meta: { chain: "work" } });
  const host = fixture(machines[0], source);
  const original = host.get.getMockImplementation();
  host.get.mockImplementation(async (path) => {
    if (path.includes("/subagents?")) return { status: 503, body: "" };
    if (path.endsWith("/asks")) return ok({ chainId: "work", asks: [{ id: "agent.q1", question: "Approve?" }] });
    return original(path);
  });
  const data = await readInbox(host);
  expect(data.partial).toBe(true);
  expect(data.recent[0]).toMatchObject({ group: "needs", asks: 1, requests: [{ title: "Approve?" }] });
});

it("checks all active chats over successive bounded reads while retaining known requests on that run", async () => {
  const items = Array.from({ length: 11 }, (_, i) => ({
    id: "item" + i, title: "Task", minutes: i + 1, on: "pc", run: "running",
  }));
  const source = recordsOf(items, "pc");
  const host = fixture(machines[0], source);
  const original = host.get.getMockImplementation();
  host.get.mockImplementation(async (path) => {
    if (!path.endsWith("/asks")) return original(path);
    const chainId = path.split("/")[3];
    return ok({ chainId, asks: [{ id: chainId + ".q1", runId: "r-" + chainId, question: "Approve?" }] });
  });
  const first = await readInbox(host);
  expect(first.partial).toBe(true);
  expect(first.recent.filter((c) => c.asks)).toHaveLength(6);
  const second = await readInbox(host);
  expect(second.recent.filter((c) => c.asks)).toHaveLength(11);
  expect(host.get.mock.calls.filter(([path]) => path.endsWith("/asks"))).toHaveLength(12);
  source.runs.forEach((run) => { run.status = "done"; });
  const last = await readInbox(host);
  expect(last.recent.some((c) => c.asks)).toBe(false);
});

it("keeps checking known chats during a wider search for an unlinked remote worker", async () => {
  const items = Array.from({ length: 15 }, (_, n) => ({ id: "item" + n, title: "Task", on: "pc", minutes: n + 1 }));
  items[0].run = "running";
  const data = recordsOf(items, "pc");
  data.runs.unshift({ id: "mirror", kind: "remote-subagent", status: "running", meta: { subagent: "far" } });
  const host = fixture(machines[0], data);
  const original = host.get.getMockImplementation();
  host.get.mockImplementation(async (path) => path.includes("/subagents?")
    ? ok({ chainId: path.split("/")[3], subagents: [] }) : original(path));
  await readInbox(host);
  await readInbox(host);
  const checks = host.get.mock.calls.filter(([path]) => path.endsWith("/asks")).map(([path]) => path);
  expect(checks).toHaveLength(12);
  expect(checks.filter((p) => p === "/api/sessions/item0/asks")).toHaveLength(2);
  expect(new Set(checks).size).toBe(11);
});

it("refreshes idle rows immediately after a sidebar write", async () => {
  const data = recordsOf([{ id: "one", title: "Before", on: "pc", minutes: 1 }], "pc");
  const host = fixture(machines.find((m) => m.id === "pc"), data);
  expect((await readInbox(host)).recent[0].title).toBe("Before");
  data.sessions[0].title = "After";
  expect((await readInbox(host)).recent[0].title).toBe("Before");
  expect((await readInbox({ ...host, forceDirectory: true })).recent[0].title).toBe("After");
});

it("uses desktop Working labels and carries only the step and active calls across verified pages", async () => {
  const data = recordsOf([{ id: "lead", title: "Work", on: "pc", run: "running", minutes: 1 }], "pc");
  const host = fixture(machines[0], data);
  const read = host.get.getMockImplementation();
  const run = data.runs[0];
  const events = [{ type: "round-start", round: 1, n: 1 }, { type: "turn-state", to: "observing", n: 2 }];
  const pages = [];
  let owner = "lead";
  host.get.mockImplementation(async (path) => {
    if (!path.startsWith("/api/runs/r-lead/events?")) return read(path);
    pages.push(path);
    const since = Number(/since=(\d+)/.exec(path)[1]);
    return ok({ run: { ...run, meta: { chain: owner } }, events: events.slice(since) });
  });
  const status = async () => {
    run.events = events.length;
    const inbox = await readInbox(host);
    expect(inbox.partial).toBe(false);
    expect(JSON.stringify(inbox)).not.toContain("private");
    return inbox.recent[0].activity;
  };
  expect(await status()).toBe("reading results · step 1");
  expect(await status()).toBe("reading results · step 1");
  expect(pages).toHaveLength(1);
  events.push({ type: "tool-start", id: "a", n: 3, card: { kind: "edit", subject: "app.ts" }, args: "private" });
  expect(await status()).toBe("editing app.ts · step 1");
  expect(pages.at(-1)).toContain("since=2&limit=64");
  events.push({ type: "tool-start", id: "b", n: 4, name: "wait" });
  expect(await status()).toBe("running 2 tool calls · step 1");
  events.push({ type: "tool-end", id: "a", n: 5 });
  expect(await status()).toBe("waiting for agents · step 1");
  events.push({ type: "round-start", round: 2, n: 6 }, { type: "turn-state", to: "planning", n: 7 });
  expect(await status()).toBe("waiting for agents · step 2");
  events.push({ type: "tool-end", id: "b", n: 8 });
  expect(await status()).toBe("thinking · step 2");
  owner = "wrong";
  events.push({ type: "turn-state", to: "observing", n: 9 });
  expect(await status()).toBeUndefined();
  owner = "lead";
  events[8].runId = "other";
  expect(await status()).toBeUndefined();
  delete events[8].runId;
  events[8].n = 10;
  expect(await status()).toBeUndefined();
  events[8].n = 9;
  expect(await status()).toBe("reading results · step 2");
  run.status = "done";
  expect(await status()).toBeUndefined();
});

it("rotates one bounded activity read across busy chats, without counting a failed label as a partial read", async () => {
  const data = recordsOf(["a", "b", "c", "d"].map((id) =>
    ({ id, title: id, on: "pc", run: id === "d" ? "paused" : "running", minutes: 1 })), "pc");
  const host = fixture(machines[0], data);
  const read = host.get.getMockImplementation();
  const pages = [];
  host.get.mockImplementation(async (path) => {
    if (!path.includes("/events?")) return read(path);
    pages.push(path);
    return { status: 404, body: "" };
  });
  const clock = jest.spyOn(Date, "now");
  const start = Date.now();
  try {
    for (let i = 0; i < 4; i++) {
      clock.mockReturnValue(start + i * 4000);
      for (const run of data.runs) run.events = 280 + i;
      const inbox = await readInbox(host);
      expect(inbox.partial).toBe(false);
      expect(inbox.recent.find((c) => c.title === "d").group).toBe("needs");
      expect(pages).toHaveLength(i + 1);
      expect(pages[i]).toContain("/r-" + "abca"[i] + "/events?since=" + (216 + i) + "&limit=64");
    }
    await readInbox(host);
    expect(pages).toHaveLength(4);
  } finally {
    clock.mockRestore();
  }
});

it("hides an incomplete snapshot and resumes the last verified cursor after a slow read", async () => {
  const data = recordsOf([{ id: "lead", title: "Work", on: "pc", run: "running", minutes: 1 }], "pc");
  const host = fixture(machines[0], data);
  const read = host.get.getMockImplementation();
  const run = data.runs[0];
  const pages = [];
  host.get.mockImplementation(async (path) => {
    if (!path.includes("/events?")) return read(path);
    pages.push(path);
    if (pages.length === 1) return ok({ run, events: [{ n: 1, type: "round-start", round: 3 }] });
    if (pages.length === 2) throw new Error("Timeout");
    return ok({ run: { ...run, events: pages.length === 3 ? 2 : 4 },
      events: [{ n: pages.length === 3 ? 2 : 3, type: "tool-start", id: "a", name: "wait" }] });
  });
  const clock = jest.spyOn(Date, "now");
  try {
    expect((await readInbox(host)).recent[0].activity).toBe("working · step 3");
    run.events = 2;
    expect((await readInbox(host)).recent[0].activity).toBeUndefined();
    expect((await readInbox(host)).recent[0].activity).toBeUndefined();
    expect(pages).toHaveLength(2);
    clock.mockReturnValue(Date.now() + 11000);
    expect((await readInbox(host)).recent[0].activity).toBe("waiting for agents · step 3");
    expect(pages[2]).toContain("since=1&");
    run.events = 3;
    expect((await readInbox(host)).recent[0].activity).toBeUndefined();
  } finally {
    clock.mockRestore();
  }
});

it("spends the activity slot on visible work when the first run belongs to a shelved project", async () => {
  const data = recordsOf(["shelf", "open"].map((id) =>
    ({ id, title: id, project: id, on: "pc", run: "running", minutes: 1 })), "pc");
  data.projects.find((p) => p.id === "shelf").archived = true;
  const host = fixture(machines[0], data);
  await readInbox(host);
  const pages = host.get.mock.calls.map(([path]) => path).filter((p) => p.includes("/events?"));
  expect(pages).toHaveLength(1);
  expect(pages[0]).toContain("/r-open/events?");
});
