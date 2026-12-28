// @ts-check
// A connector's Details (lib/mcp-details.js, Product's redesign of 12-10, mocks 12 and 13): the words it says (pure
// answers) — what stops it working, its tools' line, how it runs, each account kept at its address and the places that
// use it —, then the sheet on the fake DOM: the problem with what the program printed and its ways out, the tools, the
// settings one place picks for itself written at that place (Settings for ▾), the note a project's agents are told, and
// the sheet following the list's rows until its row is gone. Its acts through a list are in mcp-servers-ui.test.js.
// (fails before: yes — the owner's of 12-10: a connector's sign-in, accounts, tool loading and note were spread over ⋯
// and dialogs of their own, and its tools, what its program printed and how it ran were nowhere on the page)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { NOTE_WHERE, TOOLS_SHOWN, accountsOf, openConnectorDetails, problemOf, runsRows, toolsLine } from "../src/ui/harness/lib/mcp-details.js";
import { LOAD_FOR, NOTE_MAX, OLD_SSE, SECRET_MARK } from "../src/ui/harness/lib/mcp-list.js";
import { connectorItem } from "../src/ui/harness/lib/where.js";
import { fakeH, textOf, buttonsOf, writesOf } from "./helpers/fake-dom.js";

const NOW = 1_758_000_100_000;
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

/** Every node under `el` whose class list holds `cls`. @param {any} el @param {string} cls @returns {any[]} */
const allWith = (el, cls) => {
  /** @type {any[]} */
  const out = [];
  const walk = (/** @type {any} */ n) => {
    if (!n || typeof n !== "object") return;
    if (String(n.attrs?.class || "").split(/\s+/).includes(cls)) out.push(n);
    for (const k of n.kids || []) walk(k);
  };
  walk(el);
  return out;
};
/** The first node under `el` with this attribute's value. @param {any} el @param {string} attr @param {string} value */
const withAttr = (el, attr, value) => {
  /** @type {any} */
  let found = null;
  const walk = (/** @type {any} */ n) => {
    if (found || !n || typeof n !== "object") return;
    if (n.attrs?.[attr] === value) found = n;
    for (const k of n.kids || []) walk(k);
  };
  walk(el);
  return found;
};
const button = (/** @type {any} */ el, /** @type {string} */ words) => {
  const b = buttonsOf(el).find((x) => textOf(x) === words);
  assert.ok(b, `a button "${words}" in: ${textOf(el)}`);
  return b;
};

/** A row of a list answer: your own GitHub program. @param {Record<string, any>} [o] */
const row = (o = {}) => ({
  name: "github",
  kind: "stdio",
  spec: { name: "github", command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_TOKEN: SECRET_MARK } },
  sse: false,
  from: "global",
  on: true,
  switchedAt: null,
  replaces: null,
  orphan: false,
  own: true,
  switchedHere: false,
  account: "main",
  pickedHere: false,
  load: "on-demand",
  loadHere: false,
  note: "",
  noteAt: null,
  test: null,
  ...o,
});
/** A remote server's row, its sign-in as `s` says. @param {Record<string, any>} s @param {Record<string, any>} [o] */
const linear = (s, o = {}) => row({ name: "linear", kind: "http", spec: { name: "linear", url: "https://mcp.linear.app/mcp" }, signIn: { state: "in", host: "mcp.linear.app", account: "main", accounts: ["main"], states: { main: "in" }, ...s }, ...o });

/** Your defaults, Work (a Space showing api), api and lone, as the where route names them. */
const PLACES = [
  { place: "all", label: "all chats", kind: "all" },
  { place: "project:w1", label: "Work", kind: "space", shows: 1 },
  { place: "project:api", label: "api", kind: "project", space: "project:w1" },
  { place: "project:lone", label: "lone", kind: "project" },
];

/**
 * The sheet open on the fake DOM, with a recording server, sheet and menu; the list's acts recorded by name, and its
 * draws handed in with `draw`.
 * @param {{ row: any, scope?: string, place?: string, reply?: (path: string, method: string, body: any) => any, item?: any, h?: typeof fakeH }} o
 */
const open = (o) => {
  /** @type {{ path: string, method: string, body: any }[]} */
  const calls = [];
  /** @type {[string, string | undefined][]} */
  const toasts = [];
  /** @type {any[]} */
  const menus = [];
  /** The list's acts as the sheet called them: the act, then its row's name and the rest. @type {any[][]} */
  const acts = [];
  /** @type {((rows: any[]) => void) | null} */
  let listener = null;
  /** @type {any} */
  let panel = null;
  const api = async (/** @type {string} */ path, /** @type {any} */ opts = {}) => {
    const method = opts.method || "GET";
    calls.push({ path, method, body: opts.body });
    const r = o.reply ? await o.reply(path, method, opts.body) : undefined;
    if (r instanceof Error) throw r;
    return r ?? {};
  };
  const act = (/** @type {string} */ name) => (/** @type {any[]} */ ...args) => void acts.push([name, ...args.map((a) => (a && typeof a === "object" ? a.name : a))]);
  openConnectorDetails({
    name: o.row.name, scope: o.scope || "all", place: o.place || "All chats", now: () => NOW,
    row: () => o.row,
    item: o.item === undefined ? connectorItem(o.row.name, { call: api }) : o.item,
    watch: (fn) => { listener = fn; return () => { listener = null; }; },
    onChange: () => void acts.push(["changed"]),
    onToast: (msg, kind) => void toasts.push([msg, kind]),
    acts: { test: act("test"), edit: act("edit"), remove: act("remove"), removePlugin: act("removePlugin"), openPlugin: act("openPlugin"), finish: act("finish"),
      signIn: act("signIn"), signOut: act("signOut"), another: act("another"), cancel: act("cancel"), again: act("again") },
  }, /** @type {any} */ ({
    h: o.h || fakeH, api,
    menu: (/** @type {any[]} */ items, /** @type {any} */ mo) => void menus.push({ items, o: mo }),
    sheet: (/** @type {any} */ s) => (panel = { ...s, closed: false, close() { if (panel.closed) return; panel.closed = true; s.onClose?.(); } }),
  }));
  const part = (/** @type {string} */ key) => {
    const p = withAttr(panel.body, "data-key", key);
    assert.ok(p, `a part "${key}" in: ${textOf(panel.body)}`);
    return p;
  };
  return { panel: () => panel, part, calls, toasts, menus, acts, draw: (/** @type {any[]} */ rows) => listener?.(rows), listening: () => !!listener };
};

describe("the words (pure)", () => {
  test("what stops it: a plugin's value it waits for, the chat's agent that could not reach it since the test, a failed test with what it printed; none for a sign-in the test asked for", () => {
    assert.deepEqual(problemOf(row({ plugin: "guard@e50", waits: ["Token", "Team"] })), { kind: "waits", words: "Needs its token and team before it works." });
    const failed = { ok: false, at: NOW - 60_000, words: "It ended before it answered: exit 1", output: "Error: GITHUB_TOKEN is not set" };
    assert.deepEqual(problemOf(row({ test: failed })), { kind: "test", words: failed.words, output: failed.output });
    assert.deepEqual(problemOf(row({ test: { ...failed, output: undefined } })), { kind: "test", words: failed.words }, "nothing printed: no output");
    assert.equal(problemOf(row({ test: { ok: false, at: NOW, words: "It needs you to sign in", signIn: true } })), null, "a sign-in is the Sign-in part's");
    assert.equal(problemOf(row({ test: { ok: true, at: NOW, words: "2 tools" } })), null);
    const reach = { agent: "Claude Code", problem: "connection refused", at: NOW };
    assert.deepEqual(problemOf(row({ test: failed, reach }), NOW), { kind: "reach", words: "Claude Code could not reach it · just now: connection refused" }, "newer than the test");
    assert.deepEqual(problemOf(row({ test: { ...failed, at: NOW + 1 }, reach }), NOW)?.kind, "test", "the test since says more");
    assert.equal(problemOf(row({ test: failed, reach: { ...reach, closed: true } }), NOW), null, "its app closed since: no fault");
  });

  test("the tools' line: how many and how many only read, when; or why none are listed", () => {
    const tools = [{ name: "a", readOnly: true }, { name: "b", readOnly: false }, { name: "c", readOnly: true }];
    assert.equal(toolsLine({ ok: true, at: NOW, words: "", tools }, NOW), "3 tools, 2 only read · tested just now");
    assert.equal(toolsLine({ ok: true, at: NOW, words: "", tools: [tools[0]] }, NOW), "1 tool, 1 only read · tested just now");
    assert.equal(toolsLine({ ok: true, at: NOW, words: "" }, NOW), "0 tools · tested just now");
    assert.equal(toolsLine(null, NOW), "Not listed since Filament started: Test lists them.");
    assert.equal(toolsLine({ ok: false, at: NOW, words: "x", signIn: true }, NOW), "Not listed until you sign in.");
    assert.equal(toolsLine({ ok: false, at: NOW, words: "x" }, NOW), "Not listed: its last test failed.");
  });

  test("how it runs: what it starts and where, its keys by name alone, its time limits, the old way, its plugin or the list that keeps it, what it stands over", () => {
    assert.deepEqual(runsRows(row()), [
      ["Program", "npx -y @modelcontextprotocol/server-github", true],
      ["Folder", "the chat's folder", false],
      ["Keys and settings", "GITHUB_TOKEN ••••••••", true],
      ["Time limits", "15 s to start, no limit for a call", false],
      ["Kept in", "the list for all chats", false],
    ]);
    const web = row({ spec: { name: "fs", url: "https://fs.dev/mcp", headers: { Authorization: SECRET_MARK }, startupTimeoutSec: 45, toolTimeoutSec: 600 }, sse: true, from: "space", spaceName: "Work", replaces: "global" });
    assert.deepEqual(runsRows(web), [
      ["Address", "https://fs.dev/mcp", true],
      ["Headers", "Authorization ••••••••", true],
      ["Time limits", "45 s to start, 600 s a call", false],
      ["Reached", OLD_SSE, false],
      ["Kept in", "the list for Work", false],
      ["Replaces", "the connector of this name from all chats", false],
    ]);
    const theirs = row({ spec: { name: "g", command: "node", cwd: "/p" }, plugin: "guard@e50", pluginTitle: "guard", from: "plugin" });
    assert.deepEqual(runsRows(theirs).map(([k, v]) => `${k}: ${v}`), ["Program: node", "Folder: /p", "Time limits: 15 s to start, no limit for a call", "Comes with: the guard plugin"]);
    assert.deepEqual(runsRows(row({ hides: { plugin: "guard@e50", title: "guard" } })).at(-1), ["Keeps out", "guard's connector of this name", false]);
    assert.deepEqual(runsRows(row({ spec: undefined, from: null })), [], "a switch with no server: nothing runs");
  });

  test("each account kept at its address: its state, the places that sign in as it from the where read, the one this place uses marked even while another's page waits", () => {
    const where = {
      places: PLACES,
      at: { all: { on: true, account: "main" }, "project:w1": { on: false, account: "main" }, "project:api": { on: true, account: "work" }, "project:lone": { on: true, account: "main" } },
    };
    const r = linear({ accounts: ["main", "old", "work"], states: { main: "in", old: "ended", work: "in" } });
    assert.deepEqual(accountsOf(r, where, "All chats"), [
      { name: "main", state: "in", used: ["All chats", "lone"], here: true },
      { name: "old", state: "ended", used: [], here: false },
      { name: "work", state: "in", used: ["api"], here: false },
    ], "Work is off: it uses none");
    const waits = linear({ state: "waiting", account: "personal", accounts: ["main", "work"], states: { main: "in", work: "in" } }, { account: "work", pickedHere: true });
    assert.deepEqual(accountsOf(waits, null, "api").map((a) => [a.name, a.here, a.used]), [["main", false, []], ["work", true, ["api"]]], "the place's own, not the one whose page waits; with no where read, the place shown");
    const picked = linear({ state: "asks", account: "team", accounts: ["main"], states: { main: "in" } }, { account: "team" });
    assert.deepEqual(accountsOf(picked, null, "lone").map((a) => [a.name, a.state]), [["main", "in"], ["team", "none"]], "an account picked with no sign-in kept");
  });
});

describe("the sheet", () => {
  test("a connector that fails: its tile, name and status; the problem with what it printed, Edit its settings… and Test again; its tools not listed; how it runs; its foot", async () => {
    const failed = { ok: false, at: NOW - 60_000, words: "It ended before it answered: exit 1", output: "Error: GITHUB_TOKEN is not set\n    at main" };
    const t = open({ row: row({ test: failed }) });
    await flush();
    const s = t.panel();
    assert.deepEqual([s.label, s.class], ["github details", "mcpd-sheet"]);
    assert.equal(textOf(s.head), "Gi|github|Failed| · It ended before it answered: exit 1");
    const problem = t.part("problem");
    assert.deepEqual([problem.attrs.class, problem.attrs.role], ["mcpd-problem is-bad", "alert"]);
    assert.equal(textOf(problem), `It ended before it answered: exit 1| What it printed:|${failed.output}|Edit its settings…|Test again`);
    assert.equal(allWith(problem, "mcpd-out")[0].tag, "pre");
    button(problem, "Edit its settings…").dispatch("click");
    button(problem, "Test again").dispatch("click");
    assert.deepEqual(t.acts, [["edit", "github"], ["test", "github"]]);
    assert.equal(textOf(t.part("tools")), "Tools|Not listed: its last test failed.");
    assert.match(textOf(t.part("runs")), /^How it runs\|Program\|npx -y @modelcontextprotocol\/server-github\|Folder\|the chat's folder\|Keys and settings\|GITHUB_TOKEN ••••••••\|/);
    assert.equal(withAttr(s.body, "data-key", "sign"), null, "a program signs in nowhere");
    assert.deepEqual(buttonsOf(s.foot).map((b) => textOf(b)), ["Remove…", "Edit…", "Test again", "Close"]);
    button(s.foot, "Remove…").dispatch("click");
    assert.deepEqual(t.acts.at(-1), ["remove", "github"]);
    button(s.foot, "Close").dispatch("click");
    assert.deepEqual([s.closed, t.listening()], [true, false], "closed, it hears the list no more");
  });

  test("its tools: the first 24 named, those that only read marked, the rest counted; untested, List them tests it", async () => {
    const tools = Array.from({ length: 30 }, (_, i) => ({ name: `tool_${i}`, readOnly: i < 10 }));
    const t = open({ row: row({ test: { ok: true, at: NOW, words: "30 tools", tools } }) });
    await flush();
    const part = t.part("tools");
    const chips = allWith(part, "mcpd-tool");
    assert.equal(chips.length, TOOLS_SHOWN);
    assert.deepEqual([chips[0].attrs.class, chips[0].attrs.title, chips[10].attrs.class, chips[10].attrs.title], ["mcpd-tool is-ro", "Only reads", "mcpd-tool", "Can change things"]);
    assert.match(textOf(part), /^Tools\|30 tools, 10 only read · tested just now\|tool_0\|/);
    assert.match(textOf(part), /\|tool_23\|and 6 more$/);
    assert.equal(withAttr(t.panel().body, "data-key", "problem"), null, "working: no problem");
    const untested = open({ row: row() });
    await flush();
    button(untested.part("tools"), "List them").dispatch("click");
    assert.deepEqual(untested.acts, [["test", "github"]]);
    assert.equal(textOf(buttonsOf(untested.panel().foot).at(-2)), "Test", "never tested: Test, not Test again");
  });

  test("where the chat's agent could not reach it: said first, and under In this chat", async () => {
    const t = open({ scope: "chat:c1", place: "this chat", row: row({ own: false, reach: { agent: "Claude Code", problem: "connection refused", at: NOW } }) });
    await flush();
    assert.equal(textOf(t.part("problem")), "Claude Code could not reach it · just now: connection refused|Edit its settings…|Test again");
    assert.equal(textOf(t.part("reach")), "In this chat|Claude Code could not reach it · just now: connection refused");
    assert.deepEqual(buttonsOf(t.panel().foot).map((b) => textOf(b)), ["Edit for this chat…", "Test", "Close"], "no Remove: it is not this chat's own");
  });

  test("each account's places come from the where read: the sheet draws again once it is read", async () => {
    const where = {
      name: "linear",
      places: PLACES,
      at: { all: { on: true, set: true, from: null, own: true, account: "main" }, "project:w1": { on: true, set: null, from: "all", account: "main" }, "project:api": { on: true, set: true, from: null, pickedHere: true, account: "work" }, "project:lone": { on: false, set: false, from: null, account: "main" } },
      chats: { on: 0, off: 0 },
    };
    const t = open({ row: linear({ accounts: ["main", "work"], states: { main: "in", work: "in" } }), reply: (p) => (p === "/mcp-servers/where?name=linear" ? where : undefined) });
    await flush();
    assert.deepEqual(t.calls.map((c) => c.path), ["/mcp-servers/where?name=linear"], "read once, for the list and the accounts both");
    assert.equal(textOf(t.part("sign")), "Sign-in|on mcp.linear.app|main|Signed in|used by All chats, Work|Sign out…|work|Signed in|used by api|Sign out…|Sign in with another account…");
    assert.match(textOf(t.part("where")), /^Where it's on\|/);
  });

  test("Settings for ▾: every place the where read names; another place's list read, Reading… meanwhile, its picks drawn and written there; one whose list does not have it says so", async () => {
    /** @type {Record<string, (v: any) => void>} */
    const waiting = {};
    const at = (/** @type {Record<string, any>} */ o) => ({ servers: [row({ own: false, ...o })] });
    const t = open({
      row: row(),
      reply: (p, m, b) => {
        if (p === "/mcp-servers/where?name=github") return { name: "github", places: PLACES, at: {}, chats: { on: 0, off: 0 } };
        if (p === "/mcp-servers?scope=project%3Aapi") return new Promise((r) => { waiting.api = r; });
        if (p === "/mcp-servers?scope=project%3Alone") return { servers: [] };
        if (p === "/mcp-servers/project%3Aapi/github" && m === "PUT") return at({ load: b.load, loadHere: true });
        return undefined;
      },
    });
    await flush();
    const settings = () => t.part("settings");
    assert.match(textOf(settings()), /^Settings for\|All chats\|each place can pick its own\|Tools for Filament's agent\|On demand\|Always loaded\|/);
    assert.ok(textOf(settings()).includes(LOAD_FOR));
    assert.ok(textOf(settings()).endsWith(`Note for agents|${NOTE_WHERE}`), "your defaults take no note");
    allWith(settings(), "lib-lens-btn")[0].dispatch("click");
    const items = t.menus.at(-1).items;
    assert.deepEqual(items.map((/** @type {any} */ i) => [i.type, i.label, i.note ?? "", !!i.checked]), [
      ["radio", "All chats", "every chat", true],
      ["separator", undefined, "", false],
      ["label", "Spaces", "", false],
      ["radio", "Work", "1 project", false],
      ["separator", undefined, "", false],
      ["label", "Projects", "", false],
      ["radio", "api", "in Work", false],
      ["radio", "lone", "", false],
    ]);
    items.find((/** @type {any} */ i) => i.label === "api").onClick();
    assert.equal(textOf(settings()), "Settings for|api|each place can pick its own|Reading…");
    // Another place picked while api's list is read: api's answer, come late, draws nothing.
    t.menus.at(-1).items.find((/** @type {any} */ i) => i.label === "lone").onClick();
    await flush();
    assert.equal(textOf(settings()), "Settings for|lone|each place can pick its own|github is not in the list for lone: there is nothing to pick for it there.");
    waiting.api(at({}));
    await flush();
    assert.match(textOf(settings()), /\|lone\|/, "lone's, still");
    // api again: its row, a project's note, and a pick written there.
    allWith(settings(), "lib-lens-btn")[0].dispatch("click");
    t.menus.at(-1).items.find((/** @type {any} */ i) => i.label === "api").onClick();
    waiting.api(at({}));
    await flush();
    assert.match(textOf(settings()), /^Settings for\|api\|each place can pick its own\|Tools for Filament's agent\|On demand\|Always loaded\|/);
    assert.ok(withAttr(settings(), "aria-label", "What api uses of github"), "a project's note");
    buttonsOf(withAttr(settings(), "aria-label", "Tools for Filament's agent"))[1].dispatch("click");
    await flush();
    assert.deepEqual(t.calls.filter((c) => c.method === "PUT"), [{ path: "/mcp-servers/project%3Aapi/github", method: "PUT", body: { load: "core" } }]);
    assert.deepEqual(t.toasts.at(-1), ["github: always loaded for api; from the next message", undefined]);
    assert.match(textOf(settings()), /Always loaded\|picked for api\|Reset/, "drawn from api's answer");
    assert.deepEqual(t.acts.filter((a) => a[0] === "changed").length, 1, "the list read again");
  });

  // (fails before: yes — the review of 12-10: a pick written at one place, another place picked before it answered: the
  // answer was drawn as that place's row)
  test("Settings for: a pick written at one place, another picked before it answers: that answer is not the other's", async () => {
    let land = (/** @type {any} */ _v) => {};
    const t = open({
      row: row(),
      reply: (p, m) => {
        if (p === "/mcp-servers/where?name=github") return { name: "github", places: PLACES, at: {}, chats: { on: 0, off: 0 } };
        if (p === "/mcp-servers?scope=project%3Aapi" || p === "/mcp-servers?scope=project%3Alone") return { servers: [row({ own: false })] };
        if (p === "/mcp-servers/project%3Aapi/github" && m === "PUT") return new Promise((r) => { land = r; });
        return undefined;
      },
    });
    await flush();
    const settings = () => t.part("settings");
    const pickPlace = async (/** @type {string} */ label) => {
      allWith(settings(), "lib-lens-btn")[0].dispatch("click");
      t.menus.at(-1).items.find((/** @type {any} */ i) => i.label === label).onClick();
      await flush();
    };
    await pickPlace("api");
    buttonsOf(withAttr(settings(), "aria-label", "Tools for Filament's agent"))[1].dispatch("click");
    await pickPlace("lone");
    land({ servers: [row({ own: false, load: "core", loadHere: true })] });
    await flush();
    assert.deepEqual(t.calls.filter((c) => c.method === "PUT").map((c) => c.path), ["/mcp-servers/project%3Aapi/github"], "written at api");
    assert.deepEqual(t.toasts.at(-1), ["github: always loaded for api; from the next message", undefined]);
    assert.match(textOf(settings()), /^Settings for\|lone\|each place can pick its own\|Tools for Filament's agent\|On demand\|Always loaded\|/);
    assert.doesNotMatch(textOf(settings()), /picked for lone/, "lone's own row, not api's answer");
  });

  // (fails before: yes — the review of 12-10: the tools' radios took a Tab stop each and no arrow key; the account's
  // select wrote each account its arrow keys passed; each draw after a pick dropped the focus on the page)
  test("Settings for and the keyboard: the radios' one Tab stop and their arrows; the account a menu, written once picked; the focus kept through each draw anew", async () => {
    const g = /** @type {any} */ (globalThis);
    const hadDoc = g.document;
    // The page's focus as a browser keeps it: on the element last focused, or pressed.
    /** @type {any} */
    let active = null;
    g.document = { get activeElement() { return active; } };
    const focusOn = (/** @type {any} */ el) => { active = el; };
    const h = /** @type {typeof fakeH} */ ((/** @type {any[]} */ ...a) => {
      const n = /** @type {any} */ (fakeH)(...a);
      const was = n.focus;
      n.focus = () => { was(); active = n; };
      return n;
    });
    const both = { accounts: ["main", "work"], states: { main: "in", work: "in" } };
    let r = linear(both);
    const t = open({
      h,
      row: r,
      reply: (p, m, b) => {
        if (p === "/mcp-servers/where?name=linear") return { name: "linear", places: PLACES, at: {}, chats: { on: 0, off: 0 } };
        if (p === "/mcp-servers?scope=project%3Alone") return { servers: [] };
        if (p === "/mcp-servers/all/linear" && m === "PUT") return { servers: [(r = linear({ ...both, account: b.account ?? r.account }, { load: b.load ?? r.load, account: b.account ?? r.account }))] };
        return undefined;
      },
    });
    try {
      await flush();
      const settings = () => t.part("settings");
      const radios = () => buttonsOf(withAttr(settings(), "aria-label", "Tools for Filament's agent"));
      assert.deepEqual(radios().map((b) => [b.attrs["aria-checked"], b.attrs.tabindex]), [["true", "0"], ["false", "-1"]], "one Tab stop, the one picked");
      // An arrow picks the next and takes the focus to it; drawn anew from its answer, the focus stays on it.
      const was = radios();
      focusOn(was[0]);
      withAttr(settings(), "aria-label", "Tools for Filament's agent").dispatch("keydown", { key: "ArrowRight" });
      assert.equal(active, was[1]);
      await flush();
      assert.deepEqual(t.calls.filter((c) => c.method === "PUT").map((c) => c.body), [{ load: "core" }]);
      assert.deepEqual(radios().map((b) => [b.attrs["aria-checked"], b.attrs.tabindex]), [["false", "-1"], ["true", "0"]]);
      assert.ok(radios()[1] !== was[1] && radios()[1].focused, "the radio drawn anew has it");
      // The account: a menu, its pick written once.
      const account = () => allWith(settings(), "mcpd-account")[0];
      assert.equal(account().attrs["aria-label"], "The account All chats signs in as: main");
      const anchor = account();
      anchor.dispatch("click");
      assert.deepEqual(t.menus.at(-1).items.map((/** @type {any} */ i) => `${i.checked ? "*" : ""}${i.label}`), ["*main", "work"]);
      assert.equal(t.menus.at(-1).o.anchor, anchor);
      focusOn(anchor);
      t.menus.at(-1).items.find((/** @type {any} */ i) => i.label === "work").onClick();
      await flush();
      assert.deepEqual(t.calls.filter((c) => c.method === "PUT").map((c) => c.body), [{ load: "core" }, { account: "work" }], "one write");
      assert.ok(account() !== anchor && account().focused, "the account's button drawn anew has it");
      assert.equal(account().attrs["aria-label"], "The account All chats signs in as: work");
      // Another place picked from Settings for: its button drawn anew has it.
      const lens = allWith(settings(), "lib-lens-btn")[0];
      lens.dispatch("click");
      focusOn(lens);
      t.menus.at(-1).items.find((/** @type {any} */ i) => i.label === "lone").onClick();
      await flush();
      const now = allWith(settings(), "lib-lens-btn")[0];
      assert.ok(now !== lens && now.focused, "Settings for's place has it");
    } finally {
      if (hadDoc === undefined) delete g.document;
      else g.document = hadDoc;
    }
  });

  test("a project's note: what it uses, saved there, its spaces run together; empty takes it back; a Space's beneath said; a list draw keeps what is being typed", async () => {
    const enc = encodeURIComponent("project:api");
    let r = row({ own: false, note: "#work", noteAt: "space", spaceName: "Work" });
    const t = open({
      scope: "project:api",
      place: "api",
      row: r,
      reply: (p, m, b) => {
        if (p === `/mcp-servers/${enc}/github` && m === "PUT") return { servers: [(r = row({ own: false, ...(b.note ? { note: b.note, noteAt: "project" } : { note: "#work", noteAt: "space", spaceName: "Work" }) }))] };
        return undefined;
      },
    });
    await flush();
    const field = () => withAttr(t.part("settings"), "aria-label", "What api uses of github");
    assert.deepEqual([field().value, field().attrs.maxlength, field().attrs.placeholder], ["", String(NOTE_MAX), "Channels, a team, a project, like #proj-api, #proj-api-alerts"]);
    assert.match(textOf(t.part("settings")), /From Work: “#work”\. Saved here, api's words go over it\./);
    assert.match(textOf(t.part("settings")), /Every chat in api is told this beside github's tools\. It guides the agent; it is no wall: github still lets it reach what its account can\. 300 characters at most\./);
    const typing = field();
    typing.value = "  #proj-api \n #proj-api-alerts ";
    t.draw([r]);
    assert.equal(field(), typing, "a draw of the list that changed none of it leaves the field");
    button(t.part("settings"), "Save").dispatch("click");
    await flush();
    const puts = () => t.calls.filter((c) => c.method === "PUT");
    assert.deepEqual(puts(), [{ path: `/mcp-servers/${enc}/github`, method: "PUT", body: { note: "#proj-api #proj-api-alerts" } }]);
    assert.deepEqual(t.toasts.at(-1), ["api's chats are told what it uses of github; from the next message", undefined]);
    assert.equal(field().value, "#proj-api #proj-api-alerts");
    assert.doesNotMatch(textOf(t.part("settings")), /From Work/, "its own stands over the Space's");
    field().value = " ";
    button(t.part("settings"), "Save").dispatch("click");
    await flush();
    assert.deepEqual(puts().at(-1)?.body, { note: "" });
    assert.deepEqual(t.toasts.at(-1), ["api says nothing of its own about github now; from the next message", undefined]);
    assert.match(textOf(t.part("settings")), /From Work: “#work”/);
  });

  test("it follows the list: each draw redraws it from its row; its row gone, it closes", async () => {
    const t = open({ row: row() });
    await flush();
    assert.match(textOf(t.panel().head), /Not tested since Filament started/);
    t.draw([row({ name: "other" }), row({ test: { ok: true, at: NOW, words: "2 tools: 1 only read", tools: [{ name: "a", readOnly: true }, { name: "b", readOnly: false }] } })]);
    assert.equal(textOf(t.panel().head), "Gi|github|Working| · 2 tools: 1 only read · tested just now");
    assert.equal(textOf(t.part("tools")), "Tools|2 tools, 1 only read · tested just now|a|b");
    t.draw([row({ name: "github", orphan: true, spec: undefined })]);
    assert.deepEqual([t.panel().closed, t.listening()], [true, false], "a switch left with no server is no row of its own");
  });
});

// (fails before: yes — the review of 12-10: no press of the sheet carried the mark, so a page whose device was made
// view-only while it was open kept Test, Edit, Remove, the sign-ins, the note's Save and Settings for's picks, each
// refused by the server)
describe("on a view-only device's page", () => {
  test("every press that writes is hidden — the problem's, the sign-in's, the note's, Settings for's Reset, the foot's; Close, Settings for's place and the account's state are offered, the account and the tools' radios write nothing", async () => {
    const g = /** @type {any} */ (globalThis);
    const hadDoc = Object.prototype.hasOwnProperty.call(g, "document");
    const was = g.document;
    // The page's root as app.js `paintViewOnly` paints it (lib/ui.js `pageViewOnly` reads it).
    g.document = { documentElement: { classList: { contains: (/** @type {string} */ c) => c === "view-only" } } };
    try {
      const failed = { ok: false, at: NOW - 60_000, words: "It ended before it answered: exit 1", output: "" };
      const both = { accounts: ["main", "work"], states: { main: "in", work: "in" } };
      const where = { name: "linear", places: PLACES, at: { "project:api": { on: true, set: true, from: null, pickedHere: true, account: "work" } }, chats: { on: 0, off: 0 } };
      const t = open({
        scope: "project:api", place: "api",
        row: linear(both, { test: failed, own: false, pickedHere: true, loadHere: true, note: "#work", noteAt: "project" }),
        reply: (p) => (p === "/mcp-servers/where?name=linear" ? where : undefined),
      });
      await flush();
      const s = t.panel();
      assert.deepEqual({ head: writesOf(s.head), body: writesOf(s.body), foot: writesOf(s.foot) }, {
        head: { hidden: [], offered: [] },
        body: {
          hidden: ["Edit its settings…", "Test again", "Sign out…", "Sign out…", "Sign in with another account…", "linear in All chats", "Reset", "linear in api", "Reset", "Reset", "Save"],
          offered: ["Show every place", "api", "The account api signs in as: main", "On demand", "Always loaded"],
        },
        foot: { hidden: ["Edit for api…", "Test again"], offered: ["Close"] },
      });
      // The account and the tools' radios say what stands, so they stay; pressed, they write nothing.
      const settings = t.part("settings");
      allWith(settings, "mcpd-account")[0].dispatch("click");
      assert.equal(t.menus.length, 0, "no account menu");
      const radios = buttonsOf(withAttr(settings, "aria-label", "Tools for Filament's agent"));
      assert.deepEqual(radios.map((b) => b.attrs["aria-checked"]), ["true", "false"]);
      radios[1].dispatch("click");
      withAttr(settings, "aria-label", "Tools for Filament's agent").dispatch("keydown", { key: "ArrowRight" });
      await flush();
      assert.deepEqual(t.calls.filter((c) => c.method !== "GET"), [], "nothing written");
    } finally {
      if (hadDoc) g.document = was;
      else delete g.document;
    }
  });
});
