// @ts-check
// A chat's line saying a connector did not answer, once the connector answers again (app/connector-lines.js): its turn's
// run is told, whenever that comes, and the page says so on that line.
// (fails before: yes — the line stayed as it was for good, whatever passed its Test or answered the next turn)
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createConnectorLines } from "../src/app/connector-lines.js";
import { createMcpReach } from "../src/app/mcp-reach.js";
import { createTimeline, noticesEl } from "../src/ui/harness/conversation/timeline.js";
import { alignEvents, alignLate, alignOnto, letGoOfLog } from "../src/ui/harness/lib/labels.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { NODE } from "./helpers/runtime.js";
import { removeDirs, until } from "./helpers/wait.js";

const FIXTURE = fileURLToPath(new URL("./fixtures/mcp-server.mjs", import.meta.url));
const DOWN = { type: "agent-notice", round: 0, severity: "warning", title: "MCP server ide did not answer", description: "ECONNREFUSED", connector: { server: "ide" } };
const OVER = { type: "agent-notice-over", server: "ide", title: "MCP server ide answers again" };

describe("where a line was said", () => {
  /** @param {{ gone?: string[] }} [o] */
  function book({ gone = [] } = {}) {
    /** @type {Record<string, any>} */
    const metas = {};
    let reads = 0;
    /** @type {[string, any][]} */
    const out = [];
    const archive = {
      metaOf: (/** @type {string} */ id) => { reads++; return { ...metas[id] }; },
      updateMeta: (/** @type {string} */ id, /** @type {(m: any) => void} */ change) => change((metas[id] ||= {})),
    };
    const open = () => createConnectorLines({ archive: () => archive, events: { publish: (topic, payload) => out.push([topic, payload]) }, hasRun: (id) => !gone.includes(id) });
    return { metas, out, open, reads: () => reads };
  }

  test("each run that said it is told once, after a restart too; another connector's and another chat's stand", () => {
    const b = book({ gone: ["r0"] });
    const lines = b.open();
    lines.said("c1", "ide", "r0");
    lines.said("c1", "ide", "r1");
    lines.said("c1", "ide", "r2");
    lines.said("c1", "files", "r2");
    lines.said("c2", "ide", "r9");
    assert.deepEqual(b.metas.c1, { connectorLines: { ide: ["r0", "r1", "r2"], files: ["r2"] } });
    const later = b.open();
    later.answered("c1", "ide");
    assert.deepEqual(b.out, [["run:r1", OVER], ["run:r2", OVER], ["turns", { type: "connector-answered", chainId: "c1", runs: ["r1", "r2"], event: OVER }]], "a run no longer kept is passed by");
    later.answered("c1", "ide");
    assert.equal(b.out.length, 3);
    assert.deepEqual(b.metas.c1, { connectorLines: { files: ["r2"] } });
    later.answered("c1", "files");
    assert.deepEqual([b.metas.c1, b.metas.c2], [{}, { connectorLines: { ide: ["r9"] } }], "a chat with no line left keeps no key");
  });

  // (fails before: yes — the owner's of 12-29: a chat's line on a closed IDE stood as a warning for good)
  test("its app found closed, each run that said it is told so once; it answers again with nothing more to tell", () => {
    const b = book();
    const lines = b.open();
    lines.said("c1", "ide", "r1");
    lines.closed("c1", "ide");
    lines.closed("c1", "ide");
    lines.answered("c1", "ide");
    const said = { ...OVER, title: "MCP server ide was closed: its tools work while the app it belongs to is open" };
    assert.deepEqual(b.out, [["run:r1", said], ["turns", { type: "connector-answered", chainId: "c1", runs: ["r1"], event: said }]]);
    assert.deepEqual(b.metas.c1, {});
  });

  test("a chat whose connectors answer as ever reads its record once and writes nothing", () => {
    const b = book();
    const reach = createMcpReach({ lines: b.open() });
    for (let i = 0; i < 5; i++) for (const server of ["ide", "files"]) reach.note("c1", "Codex", { server, tools: 3, problem: null, identity: server });
    assert.deepEqual([b.reads(), b.metas, b.out], [1, {}, []]);
  });

  test("a turn that reaches it, or a Test of the same connection outside the chat, settles the line; another account's does not", () => {
    const b = book();
    const reach = createMcpReach({ lines: b.open() });
    const down = { server: "ide", problem: "down", identity: "mine" };
    const say = (/** @type {string} */ chat, /** @type {string} */ run) => {
      reach.note(chat, "Codex", down);
      reach.said(chat, "ide", "Codex", run);
    };
    say("c1", "r1");
    reach.note("c1", "Codex", { ...down, problem: null, tools: 4 });
    assert.deepEqual(b.out.map(([t]) => t), ["run:r1", "turns"]);
    say("c1", "r2");
    say("c2", "r3");
    reach.testedForAll("ide", "another account");
    assert.equal(b.out.length, 2);
    reach.testedForAll("ide", "mine");
    assert.deepEqual(b.out.slice(2).map(([t]) => t), ["run:r2", "turns", "run:r3", "turns"]);
    assert.equal(reach.of("c2").get("ide")?.problem, null);
  });
});

describe("a running Filament", () => {
  /** @type {any} */
  let shim;
  /** @type {any} */
  let up;
  const root = mkdtempSync(join(tmpdir(), "connector-lines-"));
  const closed = join(root, "closed");
  const gate = join(root, "gate.mjs");
  writeFileSync(gate, `import { existsSync } from "node:fs";\nif (existsSync(${JSON.stringify(closed)})) process.exit(3);\nawait import(${JSON.stringify(pathToFileURL(FIXTURE).href)});\n`);
  const IDE = { name: "ide", command: NODE, args: [gate] };
  const start = (/** @type {string} */ dataDir = "") => startApp({
    memory: true,
    keep: true,
    ...(dataDir ? { dataDir } : {}),
    configure: (/** @type {any} */ cfg) => {
      cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
      cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
      cfg.memory.autopilot = { enabled: false };
      cfg.memory.capture = { turns: true, learn: false };
      cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
    },
  });
  before(async () => {
    up = await fakeUpstream(async () => anthropicReply("Hello."));
    shim = await start();
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(shim.dataDir, root);
  });
  const chat = async () => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain", settings: { plugins: { mcp: [IDE] } } } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  const turn = async (/** @type {string} */ id) => {
    const r = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "hello", stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    await r.text();
    return String(r.headers.get("x-filament-request-id"));
  };
  const linesOf = async (/** @type {string} */ run) =>
    ((await (await shim.api(`/api/runs/${run}/events?limit=500`)).json()).events || []).filter((/** @type {any} */ e) => e.type.startsWith("agent-notice")).map((/** @type {any} */ e) => e.type);
  const tried = async (/** @type {string} */ scope, /** @type {any} */ server) => (await shim.api("/api/mcp-servers/test", { method: "POST", body: { scope, server } })).json();

  test("its Test in the chat settles the ended turn's line, across a restart; a failed one and an entry not saved do not", { timeout: 60_000 }, async () => {
    writeFileSync(closed, "");
    const id = await chat();
    const run = await turn(id);
    assert.deepEqual(await linesOf(run), ["agent-notice"]);
    const dataDir = shim.dataDir;
    await shim.stop();
    shim = await start(dataDir);
    assert.equal((await tried(`chat:${id}`, IDE)).ok, false);
    assert.equal((await tried(`chat:${id}`, { ...IDE, args: [FIXTURE] })).ok, true);
    assert.deepEqual(await linesOf(run), ["agent-notice"]);
    rmSync(closed);
    assert.equal((await tried(`chat:${id}`, IDE)).ok, true);
    await until(async () => (await linesOf(run)).length === 2, "the ended run is told");
    assert.deepEqual(await linesOf(run), ["agent-notice", "agent-notice-over"]);
    assert.ok(!existsSync(closed));
  });
});

/** The globals a drawn timeline reads that node lacks, put in for one test and taken out after. @returns {() => void} */
function pageGlobals() {
  const g = /** @type {any} */ (globalThis);
  const added = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
  return () => { for (const k of added) delete g[k]; };
}

describe("the page", () => {
  test("the line says it answers again, quietly and with nothing to open; what was said after stands", () => {
    const doc = stubDocument();
    try {
      const other = { ...DOWN, connector: { server: "files" }, title: "MCP server files did not answer" };
      const al = alignEvents([DOWN, other, OVER, { ...DOWN, title: "Down again" }]);
      const rows = [...noticesEl(al.notices, () => {}).querySelectorAll(".agent-notice")];
      assert.deepEqual(rows.map((r) => [r.className, r.querySelector(".agent-notice-words")?.textContent, r.querySelectorAll("button").length]), [
        ["agent-notice is-info", "MCP server ide answers again", 0],
        ["agent-notice is-warn", "MCP server files did not answer — ECONNREFUSED Open connector", 1],
        ["agent-notice is-warn", "Down again — ECONNREFUSED Open connector", 1],
      ]);
    } finally {
      doc.restore();
    }
  });

  test("a turn read before it came has it folded in, its log let go of or not; one never read waits for its reading", () => {
    for (const letGo of [true, false]) {
      const cache = {};
      const log = [DOWN];
      alignOnto(cache, log);
      if (letGo) letGoOfLog(cache, log);
      assert.equal(alignLate(cache, OVER), true);
      assert.deepEqual(alignOnto(cache, null).notices, [{ severity: "info", title: OVER.title, over: true }]);
    }
    assert.equal(alignLate(undefined, OVER), false);
  });

  test("heard while the turn stands on screen, its line changes there", async () => {
    const doc = stubDocument();
    const restore = pageGlobals();
    try {
      const host = /** @type {any} */ (document.createElement("div"));
      document.body.append(host);
      const tl = createTimeline(host, /** @type {any} */ ({ onConnector() {} }));
      /** @type {any} */
      const t = { n: 1, status: "done", past: false, runId: "r1", blocks: [{ type: "text", text: "Done." }], steers: [], segments: [], boundaries: [], boundariesAfter: [], startedAt: Date.now() };
      tl.render({ turns: [t], live: null });
      tl.applyEvents(t, [DOWN]);
      assert.match(host.querySelector(".agent-notice.is-warn")?.textContent, /did not answer/);
      await tl.heardLate(t, OVER);
      assert.equal(host.querySelector(".agent-notice.is-warn"), null);
      assert.equal(host.querySelector(".agent-notice.is-info")?.textContent, "MCP server ide answers again");
    } finally {
      restore();
      doc.restore();
    }
  });
});
