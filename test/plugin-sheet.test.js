// @ts-check
// A plugin's sheet (library/plugin-sheet.js; Product's Library redesign of 12-10, mocks 21 and 22), driven on the stub
// document with Filament's answers stubbed: before it is installed, every place inline, its hooks off until ticked, the
// button saying what happens; installed, where it's on with its hooks per place, Turn on for… leaving its hooks as they
// run beneath unless you choose, its connectors' real tool loading, one Uninstall dialog.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { stubDocument, stubFocus } from "./helpers/dom-stub.js";
import { bringsChips, connectorOnly, costWords, goneWords, hookWhen, pluginSheet, PROJECTS_SHOWN, runnableHooks, valueFields } from "../src/ui/harness/library/plugin-sheet.js";
import { HOOK_MOMENTS, hookRuns } from "../src/core/plugin-parts.js";

const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

/** @param {any} el @param {(e: any) => boolean} pick @returns {any[]} */
const allWhere = (el, pick) => [...(pick(el) ? [el] : []), ...[...(el.children || [])].flatMap((c) => allWhere(c, pick))];
/** @param {any} el @param {string} cls */
const allOf = (el, cls) => allWhere(el, (e) => e.classList?.contains(cls));
/** Words as a person reads them: the text, its spaces made one. @param {any} el */
const said = (el) => String(el.textContent).replace(/\s+/g, " ").trim();

test("a value Filament's environment holds is not missing; one it does not is", () => {
  const { restore } = stubDocument();
  try {
    const ask = (/** @type {string} */ key, more = {}) => ({ key, title: key, type: "string", description: "", default: null, options: [], sensitive: true, required: true, env: true, ...more });
    const fields = valueFields([ask("HERE_TOKEN", { inEnv: true }), ask("OTHER_TOKEN")]);
    assert.deepEqual(fields.missing(), ["OTHER_TOKEN"]);
    assert.deepEqual(fields.inputs().map((/** @type {any} */ i) => i.getAttribute("placeholder")), ["Set in Filament’s environment", ""]);
  } finally {
    restore();
  }
});

/** Projects and Spaces as Filament answers them: Work shows Northwind Shop and Harbor API; Lumen is in no Space. */
const PLACES = {
  "/memory/projects": { projects: [{ id: "w", name: "Work" }, { id: "n", name: "Northwind Shop" }, { id: "h", name: "Harbor API" }, { id: "l", name: "Lumen" }] },
  "/spaces/own": { spaces: [{ project: "w", name: "Work", shows: ["n", "h"] }] },
};

/** Datadog before it is installed (mock 21). */
const DATADOG = {
  id: "datadog@m", name: "datadog", title: "Datadog", version: "1.2.0", origin: "Claude Code · official", from: "m", installed: false,
  description: "Logs, metrics and monitors from Datadog.",
  parts: {
    servers: [{ name: "datadog", as: "datadog", runs: "https://mcp.datadoghq.com/mcp", remote: true }], lsp: [],
    hooks: [{ event: "Stop", matcher: "", type: "command", command: "node hooks/annotate.js" }],
    skills: ["skills/investigate-alert", "skills/slo-report"], commands: ["commands/logs.md"], agents: [],
    asks: [{ key: "site", title: "Site", required: true, options: ["us1", "eu1"] }], notHere: ["Output styles: not supported here."],
  },
  weight: 150,
};

/** Sentry tools installed (mock 22): on for All chats, its hook off there; on for Work with its hook; off for Harbor API. */
const SENTRY = {
  id: "sentry@m", name: "sentry-tools", title: "Sentry tools", version: "1.4.0", origin: "Claude Code · official", marketplace: "claude-plugins-official", from: "m",
  sha: "4f2a91c0aa11", root: "D:\\Filament\\plugins\\installed\\sentry-tools", data: "D:\\Filament\\plugins\\data\\sentry-tools",
  description: "Errors and releases from Sentry.",
  parts: {
    servers: [{ name: "sentry", as: "sentry", runs: "https://mcp.sentry.dev/mcp", remote: true }], lsp: [],
    hooks: [{ event: "Stop", matcher: "", type: "command", command: "node hooks/notify.js" }],
    skills: ["skills/triage", "skills/release-health"], commands: ["commands/resolve.md"], agents: [],
    asks: [{ key: "org", title: "Organization", required: true }], notHere: ["Output styles"],
  },
  pending: { version: "1.5.0", sha: "9c1d", words: "a new MCP server, alerts", at: 1 },
  weight: 140,
  on: [{ place: "all", label: "all chats", kind: "all", on: true, hooks: false }, { place: "project:w", label: "Work", kind: "space", on: true, hooks: true }, { place: "project:h", label: "Harbor API", kind: "project", on: false, hooks: false }],
  chats: { on: 0, off: 0 },
};
const SENTRY_WHERE = {
  places: [
    { place: "all", label: "all chats", kind: "all" },
    { place: "project:w", label: "Work", kind: "space", shows: 2 },
    { place: "project:n", label: "Northwind Shop", kind: "project", space: "project:w" },
    { place: "project:h", label: "Harbor API", kind: "project", space: "project:w" },
    { place: "project:l", label: "Lumen", kind: "project" },
  ],
  at: {
    all: { on: true, set: true, from: null, hooks: false },
    "project:w": { on: true, set: true, from: null, hooks: true },
    "project:n": { on: true, set: null, from: "project:w", hooks: true },
    "project:h": { on: false, set: false, from: null, hooks: false },
    "project:l": { on: false, set: false, from: null, hooks: false },
  },
  chats: { on: 1, off: 0 },
};

/**
 * The sheet opened on the stub document, Filament's reads answered from `answers` (by path, or a function of the path
 * and the body), each call kept; `close` puts the globals back.
 * @param {any} o  pluginSheet's options @param {Record<string, any>} answers
 */
async function opened(o, answers) {
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const STUBS = {
    requestAnimationFrame: (/** @type {(t: number) => void} */ f) => setTimeout(() => f(0), 0),
    cancelAnimationFrame: (/** @type {any} */ id) => clearTimeout(id),
    HTMLElement: class {},
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const had = { fetch: g.fetch, location: g.location, ...Object.fromEntries(Object.keys(STUBS).map((k) => [k, g[k]])) };
  Object.assign(g, STUBS);
  g.location = { hash: "", protocol: "http:", hostname: "127.0.0.1", port: "1" };
  /** @type {{ method: string, path: string, body: any }[]} */
  const calls = [];
  g.fetch = async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
    const path = url.replace(/^\/api/, "");
    const method = String(init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const key = Object.keys(answers).find((k) => k === `${method} ${path}` || k === path);
    let got = key === undefined ? {} : answers[key];
    if (typeof got === "function") got = got(body);
    if (got instanceof Error) return { ok: false, status: 400, statusText: "Bad Request", json: async () => ({ error: got.message }) };
    return { ok: true, status: 200, json: async () => got };
  };
  /** @type {any[]} */
  const toasts = [];
  /** @type {any[]} */
  const setUps = [];
  let done = 0;
  const close = () => {
    for (const [k, v] of Object.entries(had)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
    doc.restore();
  };
  try {
    pluginSheet({ ...o, onToast: (/** @type {string} */ m) => toasts.push(m), onDone: () => { done++; }, onSetUp: (/** @type {any[]} */ ...a) => setUps.push(a) });
    await flush();
  } catch (e) {
    close();
    throw e;
  }
  const body = /** @type {any} */ (document.body);
  return {
    body, calls, toasts, setUps, close,
    done: () => done,
    sheet: () => allOf(body, "plg-sheet")[0],
    /** The buttons whose words are these, in the sheet or a dialog over it. @param {string} words */
    buttons: (words) => allWhere(body, (e) => e.tagName === "BUTTON" && said(e) === words),
    /** @param {string} words */
    press: async (words) => {
      const b = allWhere(body, (e) => e.tagName === "BUTTON" && said(e) === words).at(-1);
      assert.ok(b, `"${words}" on the page: ${said(body)}`);
      b.dispatch("click");
      await flush();
    },
    /** The writes it made. */
    writes: () => calls.filter((c) => c.method !== "GET" && c.path !== "/plugins/preview"),
  };
}

describe("its words", () => {
  test("a row's chips, its cost, what its uninstall takes, and which plugins stand under Connectors", () => {
    assert.deepEqual(bringsChips(SENTRY, false), ["Connector", "2 skills", "1 command", "1 hook, off"]);
    assert.deepEqual(bringsChips(SENTRY, true), ["Connector", "2 skills", "1 command", "1 hook, runs"]);
    assert.deepEqual(bringsChips({ parts: { lsp: [{}], skills: ["a", "b"] } }, null), ["Language server", "2 skills"]);
    assert.equal(costWords(1234), "About 1,234 tokens in every message where it's on. Each part loads in full only when it's used.");
    assert.equal(costWords(0), "Nothing in a message until one of its parts is used: each loads in full only then.");
    assert.equal(goneWords(SENTRY), "its connector, 2 skills, command and hook");
    assert.equal(goneWords({ parts: {} }), "");
    // As Filament judges it (app/plugins.js `serversAt`): connectors and nothing else, a hook it cannot run included.
    assert.equal(connectorOnly({ parts: { servers: [{}] } }), true);
    assert.equal(connectorOnly({ parts: { servers: [{}], hooks: [{ type: "prompt" }] } }), false);
    assert.equal(connectorOnly({ parts: { skills: ["a"] } }), false);
  });

  // (fails before: yes — the sheet knew four of the seven moments Filament runs a plugin's hook at, so a hook on a message
  // sent, a compaction or a sub-agent's end showed nowhere, and nothing let it run)
  test("each moment Filament runs a plugin's hook at has its words, and those hooks count as hooks it runs; an event it has no moment for, none", () => {
    for (const event of Object.keys(HOOK_MOMENTS)) assert.ok(hookWhen({ event, matcher: "" }), `${event} has words`);
    assert.deepEqual(["UserPromptSubmit", "PreCompact", "SubagentStop", "Notification"].map((event) => hookWhen({ event, matcher: "" })), [
      "when you send a message, before the model reads it",
      "before a chat's context is compacted",
      "when a sub-agent finishes",
      "",
    ]);
    const hooks = [
      { event: "UserPromptSubmit", matcher: "", type: "command", command: "node check.js", timeout: null },
      { event: "Notification", matcher: "", type: "command", command: "node note.js", timeout: null },
      { event: "Stop", matcher: "", type: "prompt", command: "", timeout: null },
      { event: "Stop", matcher: "", type: "command", command: "  ", timeout: null },
    ];
    assert.deepEqual(runnableHooks(hooks).map((x) => x.command), ["node check.js"], "as core/plugin-parts.js `hookRuns` judges them");
    assert.deepEqual(hooks.map(hookRuns), [true, false, false, false]);
    assert.deepEqual(bringsChips({ parts: { hooks } }, false), ["1 hook, off"]);
  });
});

describe("before it is installed (mock 21)", () => {
  // (changed with the owner's of 12-10: Library redesign — every place inline, no second dialog for a project; what it
  // adds as items; Cost; the next step said in the foot)
  test("what it adds, every place inline with whom it reaches, its values for the place picked, its cost, and a button that says what happens", async () => {
    const v = await opened({ from: "m", name: "datadog" }, { ...PLACES, "POST /plugins/preview": DATADOG });
    try {
      const sheet = v.sheet();
      assert.equal(said(allOf(sheet, "plg-head")[0]), "DaDatadog1.2.0From Claude Code · official");
      const adds = allOf(sheet, "plg-add-item").map(said);
      assert.deepEqual(adds, [
        "A connector: datadogOnline, at mcp.datadoghq.com. You connect it right after installing.",
        "2 skills$datadog:investigate-alert $datadog:slo-report · loaded when a request matches, or when you tag one",
        "1 command/datadog:logs · type it in a message",
        "1 hookRuns node hooks/annotate.js when a turn ends, without asking. Let its hook run · off until you tick it",
      ]);
      assert.equal(said(allOf(sheet, "plg-nothere")[0]), "Not supported here (1)Output styles: not supported here.");
      assert.deepEqual(allOf(sheet, "plg-place").map(said), [
        "All chatsEvery chat, in every project and Space, unless one turns it off.",
        "WorkSpace · every chat in Work and in its 2 projects",
        "Northwind Shopin Work",
        "Harbor APIin Work",
        "Lumenin no Space",
      ]);
      assert.equal(said(allOf(sheet, "plg-places-label")[0]), "A project");
      assert.equal(said(allOf(sheet, "plg-cost")[0]), "About 150 tokens in every message where it's on. Each part loads in full only when it's used.");
      assert.equal(said(allOf(sheet, "plg-say")[0]), "Nothing runs until a chat it's on for needs it. Next: connect datadog.");
      // Nothing picked from the Library: Install waits for a place, then for its needed value there.
      const go = allOf(sheet, "plg-go")[0];
      assert.deepEqual([said(go), go.hasAttribute("disabled")], ["Install for…", true]);
      const harbor = allOf(sheet, "plg-place").find((r) => r.getAttribute("data-at") === "project:h");
      const radio = harbor.querySelector("input");
      radio.checked = true;
      radio.dispatch("change");
      assert.deepEqual([said(go), go.hasAttribute("disabled"), go.getAttribute("title")], ["Install for Harbor API", true, "It needs Site first"]);
      assert.deepEqual(allOf(sheet, "plg-place").filter((r) => r.classList.contains("on")).map((r) => r.getAttribute("data-at")), ["project:h"]);
      assert.equal(said(allOf(sheet, "plg-part").find((p) => p.getAttribute("data-part") === "values").querySelector("b")), "Values for Harbor API");
      const site = allOf(sheet, "plg-value")[0].querySelector("select");
      site.value = "us1";
      site.dispatch("change");
      const tick = allOf(sheet, "plg-tick")[0].querySelector("input");
      tick.checked = true;
      tick.dispatch("change");
      assert.deepEqual([said(go), go.hasAttribute("disabled")], ["Install for Harbor API, with 1 hook", false]);
      go.dispatch("click");
      await flush();
      assert.deepEqual(v.writes().map((c) => [c.method, c.path, c.body]), [
        ["POST", "/plugins/install", { from: "m", name: "datadog" }],
        ["POST", "/plugins/installed/datadog%40m/values", { place: "project:h", values: { site: "us1" } }],
        ["POST", "/plugins/installed/datadog%40m/on", { place: "project:h", on: true, hooks: true }],
      ]);
      assert.deepEqual(v.setUps, [["project:h", "datadog@m", "Datadog"]], "it goes on to connect its connector there");
    } finally { v.close(); }
  });

  // (fails before: yes — a hook on each message you send showed nowhere, and the install sent it off with no way to tick it)
  test("a plugin whose hook runs on each message you send: the hook is said, and ticked, it runs where it is installed for", async () => {
    const check = { ...DATADOG, parts: { ...DATADOG.parts, servers: [], skills: [], commands: [], asks: [], notHere: [], hooks: [{ event: "UserPromptSubmit", matcher: "", type: "command", command: "node check.js" }] } };
    const v = await opened({ from: "m", name: "datadog", place: "all" }, { ...PLACES, "POST /plugins/preview": check, "POST /plugins/install": { ok: true, plugin: { id: "datadog@m" } } });
    try {
      const sheet = v.sheet();
      assert.deepEqual(allOf(sheet, "plg-add-item").map(said), ["1 hookRuns node check.js when you send a message, before the model reads it, without asking. Let its hook run · off until you tick it"]);
      const tick = allOf(sheet, "plg-tick")[0].querySelector("input");
      tick.checked = true;
      tick.dispatch("change");
      await v.press("Install for All chats, with 1 hook");
      assert.deepEqual(v.writes().at(-1)?.body, { place: "all", on: true, hooks: true });
    } finally { v.close(); }
  });

  // The bug hunt of 10-30, UIST-6: each press installed it again, refused as installed (409). Pinned until 12-10 by a
  // test that read the sheet's source (plugin-sign-in-step.test.js); now the sheet is pressed.
  test("pressed again after its value was refused, it is installed once: the next press goes on to its values and turning it on", async () => {
    let refuse = true;
    const v = await opened({ from: "m", name: "datadog", place: "all" }, {
      ...PLACES,
      "POST /plugins/preview": DATADOG,
      "POST /plugins/install": { ok: true, plugin: { id: "datadog@m" } },
      "POST /plugins/installed/datadog%40m/values": () => (refuse ? ((refuse = false), new Error("Site is one of us1, eu1.")) : { ok: true }),
    });
    try {
      const sheet = v.sheet();
      const site = allOf(sheet, "plg-value")[0].querySelector("select");
      site.value = "us1";
      site.dispatch("change");
      const go = allOf(sheet, "plg-go")[0];
      assert.equal(said(go), "Install for All chats", "the place it was opened from, picked");
      go.dispatch("click");
      await flush();
      assert.equal(said(allOf(sheet, "plg-err")[0]), "Site is one of us1, eu1.");
      go.dispatch("click");
      await flush();
      assert.deepEqual(v.writes().map((c) => c.path), ["/plugins/install", "/plugins/installed/datadog%40m/values", "/plugins/installed/datadog%40m/values", "/plugins/installed/datadog%40m/on"]);
      assert.deepEqual(v.writes().at(-1)?.body, { place: "all", on: true, hooks: false }, "a hook not ticked stays off");
    } finally { v.close(); }
  });

  // (fails before: yes — the review of 12-10: installed, its value refused, then closed — the page was never told, and its
  // lists said the plugin was not there)
  test("installed but a later step refused, then closed: the page is told once, as it closes; closed with nothing kept, it is not", async () => {
    const v = await opened({ from: "m", name: "datadog", place: "all" }, {
      ...PLACES,
      "POST /plugins/preview": DATADOG,
      "POST /plugins/install": { ok: true, plugin: { id: "datadog@m" } },
      "POST /plugins/installed/datadog%40m/values": new Error("Site is one of us1, eu1."),
    });
    try {
      const site = allOf(v.sheet(), "plg-value")[0].querySelector("select");
      site.value = "us1";
      site.dispatch("change");
      allOf(v.sheet(), "plg-go")[0].dispatch("click");
      await flush();
      assert.equal(said(allOf(v.sheet(), "plg-err")[0]), "Site is one of us1, eu1.");
      assert.equal(v.done(), 0, "not yet: it is still open");
      await v.press("Cancel");
      assert.equal(v.done(), 1);
    } finally { v.close(); }
    const w = await opened({ from: "m", name: "datadog", place: "all" }, { ...PLACES, "POST /plugins/preview": DATADOG });
    try {
      await w.press("Cancel");
      assert.equal(w.done(), 0);
    } finally { w.close(); }
  });

  test("past eight projects the rest fold, unless the one it was opened for is among them", async () => {
    const many = { projects: Array.from({ length: PROJECTS_SHOWN + 2 }, (_, i) => ({ id: `p${i}`, name: `Project ${i}` })) };
    const answers = { "/memory/projects": many, "/spaces/own": { spaces: [] }, "POST /plugins/preview": { ...DATADOG, parts: { ...DATADOG.parts, asks: [] } } };
    const v = await opened({ from: "m", name: "datadog" }, answers);
    try {
      const sheet = v.sheet();
      assert.equal(allOf(sheet, "plg-place").length, 1 + PROJECTS_SHOWN);
      assert.deepEqual(allOf(sheet, "plg-place").slice(1, 2).map(said), ["Project 0"], "no Space: no \"in no Space\"");
      // (fails before: yes — the button the keyboard was on went with the press, and its focus fell to the page)
      const unfocus = stubFocus();
      try {
        await v.press("Show 2 more projects");
        assert.equal(allOf(sheet, "plg-place").length, 1 + PROJECTS_SHOWN + 2);
        const now = /** @type {any} */ (document.activeElement);
        assert.equal(now.tagName, "INPUT", "the focus on a radio, not the page");
        assert.equal(now.closest(".plg-place")?.getAttribute("data-at"), `project:p${PROJECTS_SHOWN}`, "the first project it showed");
      } finally { unfocus(); }
    } finally { v.close(); }
    const w = await opened({ from: "m", name: "datadog", place: `project:p${PROJECTS_SHOWN + 1}` }, answers);
    try {
      assert.equal(allOf(w.sheet(), "plg-place").length, 1 + PROJECTS_SHOWN + 2);
      assert.equal(said(allOf(w.sheet(), "plg-go")[0]), `Install for Project ${PROJECTS_SHOWN + 1}`);
    } finally { w.close(); }
  });
});

describe("installed (mock 22)", () => {
  /** @param {Record<string, any>} [more] */
  const sentry = (more = {}) => opened({ id: "sentry@m" }, {
    ...PLACES,
    "/plugins/installed/sentry%40m": SENTRY,
    "/plugins/installed/sentry%40m/where": SENTRY_WHERE,
    "/mcp-servers?scope=all": { servers: [{ name: "sentry", plugin: "sentry@m", load: "core" }, { name: "github", load: "on-demand" }] },
    "/plugins/installed/sentry%40m/values?place=all": { values: { org: "acme" } },
    ...more,
  });

  // (changed with the owner's of 12-10: Library redesign — the update first, where it's on with its hooks per place,
  // Values for ▾, Cost, Details folded)
  test("the update that waits, where it's on with its hooks per place, its values for a place, what it adds, its cost, and Details", async () => {
    const v = await sentry();
    try {
      const sheet = v.sheet();
      assert.equal(said(allOf(sheet, "plg-head")[0]), "STSentry tools1.4.0Installed from Claude Code · official");
      assert.equal(said(allOf(sheet, "plg-update")[0]), "Version 1.5.0 is ready. It changes what runs: a new MCP server, alerts. The version in use stays until you update.Update");
      assert.deepEqual(allOf(sheet, "plg-where-row").map(said), [
        "All chatsOn · its hook is offLet its hook runTurn off",
        "WorkOn · set here · its hook runsStop its hookTurn off",
        "Harbor APIOff · set hereTurn on",
        "LumenOff · set hereTurn on",
      ]);
      assert.equal(allOf(sheet, "plg-hint").map(said).find((t) => t.includes("chat")), "1 chat turns it on for themselves, in their settings.");
      const values = allOf(sheet, "plg-part").find((p) => p.getAttribute("data-part") === "values");
      assert.equal(said(values.querySelector("b")), "Values for");
      assert.equal(said(allOf(values, "lib-lens-btn")[0]), "All chats");
      assert.equal(allOf(values, "plg-value")[0].querySelector("input").value, "acme");
      assert.equal(said(allOf(sheet, "plg-cost")[0]), "About 140 tokens in every message where it's on. Each part loads in full only when it's used.");
      assert.equal(said(allOf(sheet, "plg-details")[0]), "DetailsComes fromclaude-plugins-official at 4f2a91cIts folderD:\\Filament\\plugins\\installed\\sentry-toolsIts data folderD:\\Filament\\plugins\\data\\sentry-toolsNot supported hereOutput styles");
      assert.deepEqual(allOf(allOf(sheet, "zc-sheet-foot")[0], "zc-btn").map(said), ["Check for updates", "Uninstall…", "Close"]);
    } finally { v.close(); }
  });

  // (fails before: yes — a view-only device's page showed every press of the installed sheet that writes, each refused
  // only once pressed, where Get plugins' and the accounts' carry `data-writes`, which that page hides)
  test("on a view-only device's page its presses that write are hidden; Values for, Details and Close stay", async () => {
    const v = await sentry();
    try {
      const marked = (/** @type {any} */ e) => e.tagName === "BUTTON" && e.hasAttribute("data-writes");
      assert.deepEqual(allWhere(v.body, marked).map(said).sort(), [
        "Check for updates", "Let its hook run", "Save values", "Stop its hook", "Turn off", "Turn off", "Turn on", "Turn on", "Turn on",
        "Turn on for…", "Uninstall…", "Update",
      ].sort());
      const named = (/** @type {any} */ e) => said(e) || `[${e.getAttribute("title")}]`;
      assert.deepEqual(allWhere(v.body, (e) => e.tagName === "BUTTON" && !marked(e)).map(named), ["[Close (Esc)]", "All chats", "Close"], "the sheet's ✕, Values for ▾ and Close");
    } finally { v.close(); }
    const w = await opened({ from: "m", name: "datadog", place: "all" }, { ...PLACES, "POST /plugins/preview": DATADOG });
    try {
      assert.ok(allOf(w.sheet(), "plg-go")[0].hasAttribute("data-writes"), "Install for… writes");
      assert.equal(w.buttons("Cancel")[0].hasAttribute("data-writes"), false);
    } finally { w.close(); }
  });

  // (fails before: yes — every installed sheet said "→ connector, on demand", whatever its connector's place picked)
  test("its connector says how its tools load for Filament's agent where it is shown, as that place picked", async () => {
    const v = await sentry();
    try {
      const connector = allOf(v.sheet(), "plg-add-item").find((e) => e.getAttribute("data-part") === "server");
      assert.equal(said(connector), "A connector: sentryOnline, at mcp.sentry.dev · under Connectors, tools always loaded for Filament's agent");
    } finally { v.close(); }
    const off = await sentry({ "/mcp-servers?scope=all": { servers: [] } });
    try {
      const connector = allOf(off.sheet(), "plg-add-item").find((e) => e.getAttribute("data-part") === "server");
      assert.equal(said(connector), "A connector: sentryOnline, at mcp.sentry.dev · under Connectors", "no row there: nothing said of its loading");
    } finally { off.close(); }
  });

  // (fails before: yes — Turn on sent `hooks: false`, which stopped hooks that ran beneath: on for Work with its hook,
  // Harbor API turned on in Work had its hook stopped)
  test("turned on at a place, its hooks stay as they run beneath unless you choose; Let its hook run switches them alone", async () => {
    const values = { "/plugins/installed/sentry%40m/values?place=project%3Aw": { values: {} }, "/plugins/installed/sentry%40m/values?place=project%3Ah": { values: {} } };
    const v = await sentry(values);
    try {
      const row = allOf(v.sheet(), "plg-where-row").find((r) => r.getAttribute("data-at") === "project:h");
      allWhere(row, (e) => e.tagName === "BUTTON" && said(e) === "Turn on")[0].dispatch("click");
      await flush();
      const on = v.writes().filter((c) => c.path === "/plugins/installed/sentry%40m/on");
      assert.deepEqual(on.map((c) => c.body), [{ place: "project:h", on: true }], "its hooks unsaid");
      assert.match(v.toasts.at(-1), /^Sentry tools is on for Harbor API/);
      // Newly on there, with a connector online: it goes on to connect it there, the sheet closed.
      assert.deepEqual([v.setUps, v.sheet()], [[["project:h", "sentry@m", "Sentry tools"]], undefined]);
    } finally { v.close(); }
    const w = await sentry(values);
    try {
      const row = allOf(w.sheet(), "plg-where-row").find((r) => r.getAttribute("data-at") === "all");
      allWhere(row, (e) => e.tagName === "BUTTON" && said(e) === "Let its hook run")[0].dispatch("click");
      await flush();
      assert.deepEqual(w.writes().filter((c) => c.path === "/plugins/installed/sentry%40m/on").map((c) => c.body), [{ place: "all", on: true, hooks: true }]);
      assert.match(w.toasts.at(-1), /^Sentry tools's hook runs in All chats/);
      assert.deepEqual([w.setUps, !!w.sheet()], [[], true], "on there already: no setup, the sheet drawn again");
    } finally { w.close(); }
  });

  test("Turn on for…: a place it is off at, its hook's tick as beneath until you touch it, sent only then", async () => {
    const v = await sentry();
    try {
      const card = allOf(v.sheet(), "plg-turn")[0];
      assert.equal(card.hasAttribute("hidden"), true);
      await v.press("Turn on for…");
      assert.equal(card.hasAttribute("hidden"), false);
      const pick = card.querySelector("select");
      assert.deepEqual(allWhere(pick, (e) => e.tagName === "OPTION").map(said), ["Harbor API", "Lumen"]);
      const tick = allOf(card, "plg-tick")[0].querySelector("input");
      assert.equal(pick.value, "project:h");
      assert.equal(tick.checked, true, "Harbor API is in Work, whose hook runs");
      pick.value = "project:l";
      pick.dispatch("change");
      assert.equal(tick.checked, false, "Lumen is under All chats, whose hook is off");
      allWhere(card, (e) => e.tagName === "BUTTON" && said(e) === "Turn on")[0].dispatch("click");
      await flush();
      assert.deepEqual(v.writes().filter((c) => c.path.endsWith("/on")).map((c) => c.body), [{ place: "project:l", on: true }]);
      assert.deepEqual(v.setUps, [["project:l", "sentry@m", "Sentry tools"]]);
    } finally { v.close(); }
    // Touched, it is said: unticked where beneath it would run.
    const w = await sentry();
    try {
      await w.press("Turn on for…");
      const card = allOf(w.sheet(), "plg-turn")[0];
      const tick = allOf(card, "plg-tick")[0].querySelector("input");
      assert.deepEqual([card.querySelector("select").value, tick.checked], ["project:h", true]);
      tick.checked = false;
      tick.dispatch("change");
      allWhere(card, (e) => e.tagName === "BUTTON" && said(e) === "Turn on")[0].dispatch("click");
      await flush();
      assert.deepEqual(w.writes().filter((c) => c.path.endsWith("/on")).map((c) => c.body), [{ place: "project:h", on: true, hooks: false }]);
    } finally { w.close(); }
  });

  test("a place whose chats would lack a needed value is not turned on: it says which, and shows Values for that place", async () => {
    const v = await sentry({
      "/plugins/installed/sentry%40m/values?place=all": { values: {} },
      "/plugins/installed/sentry%40m/values?place=project%3Aw": { values: {} },
      "/plugins/installed/sentry%40m/values?place=project%3Ah": { values: {} },
    });
    try {
      const row = allOf(v.sheet(), "plg-where-row").find((r) => r.getAttribute("data-at") === "project:h");
      allWhere(row, (e) => e.tagName === "BUTTON" && said(e) === "Turn on")[0].dispatch("click");
      await flush();
      assert.equal(v.writes().filter((c) => c.path.endsWith("/on")).length, 0);
      assert.equal(said(allOf(v.sheet(), "plg-err")[0]), "Sentry tools needs Organization for Harbor API first: fill it in under Values for Harbor API, then Save values.");
      assert.equal(said(allOf(v.sheet(), "lib-lens-btn")[0]), "Harbor API");
    } finally { v.close(); }
    // Kept for its Space, it is no gap: the narrowest place wins.
    const w = await sentry({ "/plugins/installed/sentry%40m/values?place=project%3Aw": { values: { org: "work-org" } }, "/plugins/installed/sentry%40m/values?place=project%3Ah": { values: {} }, "/plugins/installed/sentry%40m/values?place=all": { values: {} } });
    try {
      const row = allOf(w.sheet(), "plg-where-row").find((r) => r.getAttribute("data-at") === "project:h");
      allWhere(row, (e) => e.tagName === "BUTTON" && said(e) === "Turn on")[0].dispatch("click");
      await flush();
      assert.deepEqual(w.writes().filter((c) => c.path.endsWith("/on")).map((c) => c.body), [{ place: "project:h", on: true }]);
    } finally { w.close(); }
  });

  // (fails before: yes — the review of 12-10: values saved left the page's lists as they were, its connector still saying
  // it waited for them)
  test("Save values tells the page, whose lists are read again", async () => {
    const v = await sentry({ "POST /plugins/installed/sentry%40m/values": { ok: true } });
    try {
      const before = v.done();
      await v.press("Save values");
      assert.deepEqual(v.writes().map((c) => c.path), ["/plugins/installed/sentry%40m/values"]);
      assert.equal(v.done(), before + 1);
    } finally { v.close(); }
  });

  // (fails before: yes — the review of 12-10: what was typed under Values and not saved was read again over when the
  // sheet was drawn again, a turn off or on; and a place picked under Values for left the last place's fields and Save,
  // which wrote them under the place picked)
  test("Values: typed and not saved, it stays through the sheet drawn again; another place picked is read first, and Save writes the place its fields are for", async () => {
    /** @type {(a: any) => void} */
    let land = () => {};
    const v = await sentry({
      "POST /plugins/installed/sentry%40m/on": { ok: true },
      "POST /plugins/installed/sentry%40m/values": { ok: true },
      "/plugins/installed/sentry%40m/values?place=project%3Al": () => new Promise((r) => { land = r; }),
    });
    try {
      const field = () => allOf(v.sheet(), "plg-value").find((e) => e.getAttribute("data-key") === "org").querySelector("input");
      const valueReads = () => v.calls.filter((c) => c.path.startsWith("/plugins/installed/sentry%40m/values?")).length;
      field().value = "typed-org";
      const was = valueReads();
      const row = allOf(v.sheet(), "plg-where-row").find((r) => r.getAttribute("data-at") === "project:w");
      allWhere(row, (e) => e.tagName === "BUTTON" && said(e) === "Turn off")[0].dispatch("click");
      await flush();
      assert.deepEqual(v.writes().map((c) => c.body), [{ place: "project:w", on: false }]);
      assert.equal(field().value, "typed-org", "as it was typed");
      assert.equal(valueReads(), was, "not read again over it");
      // Another place: read first, nothing to save meanwhile.
      allOf(allOf(v.sheet(), "plg-values-h")[0], "lib-lens-btn")[0].dispatch("click");
      await flush();
      allOf(document.body, "zc-menu-item").find((b) => said(b).startsWith("Lumen")).dispatch("click");
      await flush();
      const part = allWhere(v.sheet(), (e) => e.getAttribute?.("data-part") === "values")[0];
      assert.equal(said(allOf(part, "plg-values-host")[0]), "Reading…");
      assert.equal(v.buttons("Save values").length, 0);
      land({ values: { org: "lumen-org" } });
      await flush();
      assert.equal(field().value, "lumen-org");
      await v.press("Save values");
      assert.deepEqual(v.writes().at(-1)?.body, { place: "project:l", values: { org: "lumen-org" } });
    } finally { v.close(); }
  });

  // (fails before: yes — the review of 12-10: Check for updates stayed greyed where the sheet's read after it failed)
  test("Check for updates, the sheet's read after it failing: said, and it can be pressed again", async () => {
    let failing = false;
    const v = await sentry({ "POST /plugins/installed/sentry%40m/check": { newer: false }, "/plugins/installed/sentry%40m": () => (failing ? new Error("its folder could not be read") : SENTRY) });
    try {
      failing = true;
      await v.press("Check for updates");
      assert.equal(said(allOf(v.sheet(), "plg-err")[0]), "its folder could not be read");
      assert.equal(v.buttons("Check for updates")[0].hasAttribute("disabled"), false);
    } finally { v.close(); }
  });

  // (fails before: yes — Uninstall… asked twice, and Cancel on the second, about its data folder, uninstalled it anyway)
  test("Uninstall… asks once: Cancel backs out with nothing done; Uninstall goes, its data folder only where ticked", async () => {
    const v = await sentry({ "DELETE /plugins/installed/sentry%40m": { ok: true } });
    try {
      await v.press("Uninstall…");
      const dialogs = () => allOf(v.body, "zc-dialog");
      assert.equal(dialogs().length, 1);
      assert.equal(said(allOf(dialogs()[0], "zc-dialog-title")[0]), "Uninstall Sentry tools?");
      assert.equal(said(allOf(dialogs()[0], "zc-dialog-desc")[0]), "Its copy and the values kept for it go, and it's turned off everywhere: its connector, 2 skills, command and hook leave every chat.");
      await v.press("Cancel");
      assert.deepEqual([dialogs().length, v.writes().filter((c) => c.method === "DELETE").length], [0, 0], "backed out, nothing sent");
      await v.press("Uninstall…");
      await v.press("Uninstall");
      assert.deepEqual(v.writes().filter((c) => c.method === "DELETE").map((c) => c.path), ["/plugins/installed/sentry%40m"], "its data folder kept");
      assert.equal(dialogs().length, 0, "no second question");
    } finally { v.close(); }
    const w = await sentry({ "DELETE /plugins/installed/sentry%40m?data=1": { ok: true } });
    try {
      await w.press("Uninstall…");
      const tick = allOf(w.body, "zc-dialog")[0].querySelector("input");
      tick.checked = true;
      await w.press("Uninstall");
      assert.deepEqual(w.writes().filter((c) => c.method === "DELETE").map((c) => c.path), ["/plugins/installed/sentry%40m?data=1"]);
      assert.deepEqual([w.toasts.at(-1), w.done()], ["Sentry tools is uninstalled.", 1]);
    } finally { w.close(); }
  });
});
