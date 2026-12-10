// @ts-check
// The page inside an IDE that shows diffs and opens terminals itself (the JetBrains plugin of 12-10, step 3;
// src/ui/harness/lib/host-profile.js): a Changes row opens the IDE's diff over its place's files, a copy's waiting change
// and a refused call stay the page's own; the Terminal pane's + opens the IDE's Terminal; a call the IDE never answers
// lets the page go on; and the IDE is kept in step with each turn in its project (lib/host-sync.js).
// (fails before: yes — the IDE's diff, its terminal, the call's wait and the turns' sync are new)
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { until } from "./helpers/wait.js";
import { mockTimers } from "./helpers/clock.js";

const g = /** @type {any} */ (globalThis);
// The page's address names the IDE before any module reads it: the profile is read once, as the page boots.
const hadLocation = Object.getOwnPropertyDescriptor(g, "location");
Object.defineProperty(g, "location", { value: { search: "?host=jetbrains&name=Rider&project=%2Fr&provides=files,diff,terminal", hash: "" }, configurable: true, writable: true });
/** What the IDE was asked, in order. @type {[string, any][]} */
const hostAsked = [];
/** What the IDE answers a call: true by default. @type {(op: string, args: any) => any} */
let hostAnswers = () => true;
g.filamentHost = { call: async (/** @type {string} */ op, /** @type {any} */ args) => (hostAsked.push([op, args]), hostAnswers(op, args)) };

/** What the page asked the server for, in order. @type {string[]} */
const asked = [];
/** @type {(url: string, method: string) => any} */
let serve = () => undefined;
const realFetch = g.fetch;
g.fetch = async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
  asked.push(`${String(init.method || "GET")} ${url}`);
  const body = serve(String(url), String(init.method || "GET"));
  return body === undefined ? new Response(JSON.stringify({ error: "not found" }), { status: 404 }) : new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
};
const { HOST, HOST_CALL_MS, hostCall } = await import("../src/ui/harness/lib/host-profile.js");
const { createHostSync, SYNC_EVERY_MS } = await import("../src/ui/harness/lib/host-sync.js");
const { renderChanges } = await import("../src/ui/harness/panes/changes.js");
const { h } = await import("../src/ui/lib/dom.js");

after(() => {
  g.fetch = realFetch;
  delete g.filamentHost;
  if (hadLocation) Object.defineProperty(g, "location", hadLocation);
  else delete g.location;
});
beforeEach(() => {
  hostAsked.length = 0;
  asked.length = 0;
  hostAnswers = () => true;
});

test("the IDE's profile: it shows diffs and opens terminals and files", () => {
  assert.deepEqual([HOST.host, HOST.name, HOST.has("diff"), HOST.has("terminal"), HOST.has("files")], ["jetbrains", "Rider", true, true, true]);
});

test("a call the IDE never answers: null once its wait is over, and the page does the thing itself", async (t) => {
  mockTimers(t.mock.timers, { apis: ["setTimeout"] });
  const w = { filamentHost: { call: () => new Promise(() => {}) } };
  let got = /** @type {any} */ ("waiting");
  const p = hostCall("showDiff", {}, w).then((r) => (got = r));
  t.mock.timers.tick(HOST_CALL_MS - 1);
  await Promise.resolve();
  assert.equal(got, "waiting");
  t.mock.timers.tick(1);
  await p;
  assert.equal(got, null);
});

describe("in the panes", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  const STUBS = { requestAnimationFrame: (/** @type {(t: number) => void} */ f) => setTimeout(() => f(0), 0), cancelAnimationFrame: (/** @type {any} */ id) => clearTimeout(id), HTMLElement: class {} };
  /** @type {Record<string, any>} */
  const had = {};
  before(() => {
    doc = stubDocument();
    for (const [k, v] of Object.entries(STUBS)) {
      had[k] = Object.prototype.hasOwnProperty.call(g, k) ? g[k] : undefined;
      g[k] = v;
    }
    g.window.setTimeout = () => 0;
  });
  after(() => {
    doc.restore();
    for (const k of Object.keys(STUBS)) {
      if (had[k] === undefined) delete g[k];
      else g[k] = had[k];
    }
  });

  const ANSWER = {
    cwd: "/r", ok: true, error: null, at: 1,
    places: [
      {
        kind: "folder", cwd: "/r", ok: true, place: "/r", worktree: false, branch: "main", detached: false, base: "main", ahead: 0, behind: 0,
        files: [
          { path: "src/a.js", oldPath: null, status: "M", added: 2, removed: 1, binary: false, untracked: false, by: [{ chain: "c1", agent: "", at: 50 }] },
          { path: "src/b.js", oldPath: "src/old-b.js", status: "R", added: 1, removed: 0, binary: false, untracked: false, by: [{ chain: "c1", agent: "", at: 50 }] },
          { path: "c.js", oldPath: null, status: "A", added: null, removed: null, binary: false, untracked: true, by: [] },
        ],
      },
      {
        kind: "copy", cwd: "/wt/sa_1", ok: true, place: "/wt/sa_1", worktree: true, branch: null, detached: true, base: "main", ahead: 0, behind: 0, sub: "sa_1",
        files: [{ path: "x.js", oldPath: null, status: "M", added: 3, removed: 0, binary: false, untracked: false, by: [{ chain: "c1", agent: "sa_1", at: 60 }] }],
      },
    ],
    chats: { c1: { title: "Changes drive", model: "m" } }, homes: {}, atWork: [],
  };
  const scout = { id: "sa_1", card: { name: "Scout" }, description: "find", model: "m", may: "edit", status: "done", startedAt: 10, endedAt: 60, work: { pending: 1, added: 3, removed: 0, applied: 0, folder: "/wt/sa_1", sig: "s1", files: [{ path: "x.js", status: "M", added: 3, removed: 0 }] } };

  /** The Changes pane for chat c1 in /r, once its places are drawn. */
  const changes = async () => {
    const body = h("div", { class: "pane-body" });
    doc.document.body.append(body);
    const band = { input: () => ({}), openSubagent: () => {}, openChat: () => {}, stopSubagent: () => {}, diffOf: async () => ({ diff: "diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1 +1,2 @@\n x\n+y\n" }), preview: async () => ({ came: [], conflicts: [], folder: "/wt/sa_1", repo: "/r" }), apply: async () => ({ ok: true }), modelName: (/** @type {string} */ id) => id };
    renderChanges(body, /** @type {any} */ ({ chat: { chainId: "c1", cwd: "/r", turns: [], live: null }, subagents: () => [scout], openSubagent: () => {}, model: () => "m", band: () => band }));
    await until(() => body.querySelector(".chp-place"), "the places to be drawn");
    return body;
  };
  /** @param {any} body @param {string} path */
  const row = (body, path) => body.querySelectorAll(".chg-file").find((/** @type {any} */ r) => r.getAttribute("data-path") === path);

  test("a Changes row opens the IDE's diff over its place's files, at its own; nothing opens under it", async () => {
    serve = (u) => (u.startsWith("/api/git/changes?") ? ANSWER : undefined);
    const body = await changes();
    row(body, "src/b.js").dispatch("click");
    await until(() => hostAsked.length, "the IDE asked");
    const [op, args] = hostAsked[0];
    assert.equal(op, "showDiff");
    assert.equal(args.cwd, "/r");
    assert.deepEqual(args.files.map((/** @type {any} */ f) => [f.path, f.old, f.whole, f.added, f.place]), [
      ["src/a.js", null, "/r/src/a.js", false, "/r"],
      ["src/b.js", "src/old-b.js", "/r/src/b.js", false, "/r"],
      ["c.js", null, "/r/c.js", true, "/r"],
    ]);
    assert.equal(args.at, 1, "stepping from the row pressed");
    await Promise.resolve();
    assert.equal(body.querySelector(".chg-diff"), null, "no diff under the row");
    assert.ok(!asked.some((u) => u.includes("/api/git/branch")), "the page read no diff of its own");
  });

  test("a copy's waiting change, and a diff the IDE refused, open under the row as the page shows them", async () => {
    serve = (u) =>
      u.startsWith("/api/git/changes?") ? ANSWER
      : u.startsWith("/api/git/branch?") ? { patch: "diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1,2 @@\n a\n+b\n" }
      : undefined;
    const body = await changes();
    row(body, "x.js").dispatch("click");
    await until(() => body.querySelector(".chg-diff"), "the copy's diff under its row");
    assert.equal(hostAsked.length, 0, "a copy's change is the sub-agent's to show");
    hostAnswers = () => false;
    row(body, "src/a.js").dispatch("click");
    await until(() => row(body, "src/a.js").getAttribute("aria-expanded") === "true", "the refused diff open under its row");
    assert.deepEqual(hostAsked.map(([op]) => op), ["showDiff"]);
  });

  test("the Terminal pane's + opens the IDE's Terminal in the chat's folder, and no terminal of Filament's", async () => {
    serve = (u) => (u === "/api/terminal" ? { terminals: [] } : undefined);
    // Its strip and stage are made as it loads: in the page.
    const { renderTerminal } = await import("../src/ui/harness/panes/terminal.js");
    const body = h("div", { class: "pane-body" });
    doc.document.body.append(body);
    renderTerminal(body, { getFolder: () => "/r/app" });
    assert.match(body.textContent, /\+ opens Rider's Terminal in the chat's folder/);
    body.querySelector(".term-new").dispatch("click");
    await until(() => hostAsked.length, "the IDE asked");
    assert.deepEqual(hostAsked[0], ["openTerminal", { cwd: "/r/app", name: "app" }]);
    assert.ok(!asked.includes("POST /api/terminal"), "no terminal of Filament's");
  });
});

describe("the IDE kept in step with its project's turns", () => {
  /** @param {string[]} [inProject] */
  const synced = (inProject = ["c1", "c2"]) => {
    /** @type {[string, any][]} */
    const calls = [];
    const sync = createHostSync({ inProject: (c) => inProject.includes(c), title: (c) => (c === "c1" ? "Fix login" : ""), call: async (op, args) => void calls.push([op, args]) });
    return { calls, sync };
  };

  test("a label as a turn starts, the disk taken in while it runs and as it ends; one label for a holder said again", (t) => {
    mockTimers(t.mock.timers, { apis: ["setInterval"] });
    const { calls, sync } = synced();
    sync.heard({ type: "turn", chainId: "c1", holder: "lock-1" });
    sync.heard({ type: "turn", chainId: "c1", holder: "lock-2" });
    assert.deepEqual(calls, [["label", { text: "Filament: before a turn of Fix login" }]]);
    t.mock.timers.tick(SYNC_EVERY_MS * 2);
    assert.deepEqual(calls.slice(1).map(([op]) => op), ["refresh", "refresh"], "while it runs");
    sync.heard({ type: "turn", chainId: "c1", holder: null });
    assert.deepEqual(calls.at(-1), ["refresh", undefined], "as it ends");
    const n = calls.length;
    t.mock.timers.tick(SYNC_EVERY_MS * 3);
    assert.equal(calls.length, n, "nothing more once no turn runs");
    assert.deepEqual(sync.running(), []);
  });

  test("another project's turns ask nothing; one the page never saw begin still ends in a refresh", (t) => {
    mockTimers(t.mock.timers, { apis: ["setInterval"] });
    const { calls, sync } = synced(["c1"]);
    sync.heard({ type: "turn", chainId: "elsewhere", holder: "lock" });
    sync.heard({ type: "turn", chainId: "elsewhere", holder: null });
    t.mock.timers.tick(SYNC_EVERY_MS * 2);
    assert.deepEqual(calls, []);
    sync.heard({ type: "turn", chainId: "c1", holder: null });
    assert.deepEqual(calls, [["refresh", undefined]]);
    sync.heard({ type: "named", chainId: "c1", title: "x" });
    assert.equal(calls.length, 1, "only the turns topic's turn");
  });
});
