// W9 Phase A — Traffic lists EVERY model call, labelled by one server-side classifier, while the accounting that
// gives "your spend" its meaning stays exactly as it was.
//
// Every assertion here goes through the real HTTP surface rather than calling the functions directly, on purpose:
// while this was being written a helper was referenced by two endpoints but never defined, which passes
// `node --check`, passes a module-load probe, and only fails when a request actually arrives. A unit test that
// imports the module would have missed it too.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/server.js";
import { defaultConfig } from "../src/config.js";
import { TRAFFIC_SOURCES } from "../src/core/schema.js";
import { UsageStore, recordSource, headersAreInternal, recordInScope, TRAFFIC_SOURCE_KEYS } from "../src/services/records.js";
import { isMemoryRecord } from "../src/services/daily-usage.js";
import { houseAuth } from "../src/services/house.js";
import { uiSrc } from "./helpers/ui-src.js";
import { removeDirs } from "./helpers/wait.js";

let app, fake, port, fakePort, dataDir;

before(async () => {
  fake = createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "m1", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage: { input_tokens: 7, output_tokens: 2 } }));
    });
  });
  await new Promise((r) => fake.listen(0, "127.0.0.1", r)); fakePort = fake.address().port;
  dataDir = mkdtempSync(join(tmpdir(), "filament-scope-"));
  const cfg = defaultConfig();
  cfg.server.port = 0; cfg.server.loopbackTrust = "legacy"; cfg.server.inboundKeys = ["k"]; cfg.observability.logFile = "";
  cfg.observability.storeBodies = "full"; // so the body-withholding rule has something to withhold
  cfg.upstreams = [{ id: "fake", name: "fake", type: "anthropic-compatible", baseUrl: `http://127.0.0.1:${fakePort}`, apiKey: "up-secret", authStyle: "x-api-key" }];
  cfg.routes = [{ match: "claude-*", upstream: "fake", upstreamModel: "{model}" }];
  writeFileSync(join(dataDir, "config.json"), JSON.stringify(cfg));
  app = createApp({ dataDir, overrides: { port: 0 } });
  port = (await app.start()).port;
});
after(async () => { await app.stop(); fake.close(); await removeDirs(dataDir); });

const H = { "content-type": "application/json", "x-api-key": "k" };
const send = (extra = {}) => fetch(`http://127.0.0.1:${port}/v1/messages`, {
  method: "POST", headers: { ...H, ...extra },
  body: JSON.stringify({ model: "claude-fable-5", max_tokens: 20, stream: false, messages: [{ role: "user", content: "hi" }] }),
});
// One of Filament's own calls (memory, a ping): it presents the house key, which is what makes its tags count.
const houseSend = (extra = {}) => send({ ...houseAuth(), ...extra });
const get = async (path) => (await fetch(`http://127.0.0.1:${port}${path}`, { headers: H })).json();
const reqs = async (qs = "") => (await get(`/api/requests?${qs}`)).requests;

// ---------------------------------------------------------------- the classifier

// (fails before: no — records from the old console keep their source and their share of usage)
test("the old Assistant's calls retain their Traffic label and Usage totals", () => {
  const u = new UsageStore({ dataDir, options: { logFile: "", broadcast: false, keepLastRequests: 5 } });
  const r = u.start({ format: "anthropic", model: "m", upstream: "u1", ua: "filament-assistant/0.1" });
  u.finish(r, { status: "ok", httpStatus: 200, tokens: { input: 10, output: 5 } }, {});
  assert.equal(recordSource(r), "assistant");
  assert.equal(TRAFFIC_SOURCES.assistant.label, "Assistant");
  assert.equal(recordInScope(r, "client"), true);
  const counts = u.summary(24 * 3600 * 1000).byClient["filament-assistant"];
  assert.equal(counts.requests, 1);
  assert.equal(counts.output, 5);
});

test("the source enum in the schema and the classifier's outputs are the same set", () => {
  // The dashboard builds its tabs and its source filter from `schema.trafficSources`, so a source the classifier can
  // return but the schema does not name is a row the user cannot filter or label — and the reverse is a dead tab.
  const produced = new Set([
    recordSource({}),
    recordSource({ memoryFor: { purpose: "learn" } }),
    recordSource({ ua: "filament-memory/0.1" }),
    recordSource({ ua: "filament-ping/0.1" }),
    recordSource({ ua: "filament-assistant/0.1" }),
    recordSource({ ua: "filament-housekeeping/0.1" }),
    recordSource({ replayOf: "abc" }),
    recordSource({ agent: { model: "m" } }),
    recordSource({ agentOf: "abc" }),
    // A sub-agent is an agent-loop parent too; its lineage names it first.
    recordSource({ subagentOf: "abc", agent: { model: "m" } }),
    // A compaction's fork rides the developer's lineage but is no sub-agent's run (HarnessV3-FixRound decision 27).
    recordSource({ subagentOf: "owner", forkFor: "compaction" }),
  ]);
  assert.equal(recordSource({ subagentOf: "owner", forkFor: "compaction" }), "compaction");
  assert.equal(recordSource({ subagentOf: "owner" }), "subagent", "Enhance's fork stays the developer's sub-agent");
  assert.deepEqual([...produced].sort(), [...TRAFFIC_SOURCE_KEYS].sort(), `classifier produces ${[...produced].sort()} vs schema ${TRAFFIC_SOURCE_KEYS.sort()}`);
  for (const k of TRAFFIC_SOURCE_KEYS) {
    assert.ok(TRAFFIC_SOURCES[k]?.label, `${k} has a label the UI can show`);
    assert.ok(TRAFFIC_SOURCES[k]?.hint, `${k} explains itself`);
  }
});

test("one rule decides 'Filament made this call', whether it looks at a record or at inbound headers", () => {
  // Two entry points because the body-capture decision runs BEFORE the record is tagged: if these disagreed, an
  // internal call would either store its prompt or a client call would lose its body.
  const cases = [
    [{ ua: "filament-memory/0.1" }, { "user-agent": "filament-memory/0.1" }],
    [{ ua: "filament-ping/0.1" }, { "user-agent": "filament-ping/0.1" }],
    [{ ua: "filament-assistant/0.1" }, { "user-agent": "filament-assistant/0.1" }],
    [{ ua: "filament-housekeeping/0.1" }, { "user-agent": "filament-housekeeping/0.1" }],
    [{ memoryFor: { purpose: "engine" } }, { "x-filament-memory-purpose": "engine" }],
    [{ ua: "OpenCode/3.12.3" }, { "user-agent": "OpenCode/3.12.3" }],
    [{}, {}],
  ];
  for (const [rec, headers] of cases) {
    const fromRecord = recordSource(rec) !== "client";
    assert.equal(headersAreInternal(headers), fromRecord, `${JSON.stringify(headers)}: headers say ${headersAreInternal(headers)}, record says ${recordSource(rec)}`);
  }
  assert.equal(headersAreInternal(null), false, "no headers is not internal");
});

test("scope defaults to client, and 'all' is the only way to widen it", () => {
  const mem = { memoryFor: { purpose: "compact" } }, client = { ua: "OpenCode/1" };
  assert.equal(recordInScope(mem), false, "a memory call is out of scope by default");
  assert.equal(recordInScope(client), true);
  assert.equal(recordInScope(mem, "all"), true);
  assert.equal(recordInScope(mem, "memory"), true);
  assert.equal(recordInScope(client, "memory"), false);
  assert.equal(recordInScope(mem, "nonsense"), false, "an unrecognised scope narrows, it never widens");
});

// ---------------------------------------------------------------- the HTTP surface

test("Traffic can list every call, and each row says who made it", async () => {
  await send({ "x-session-id": "scope-client" });
  await houseSend({ "user-agent": "filament-memory/0.1", "x-filament-memory-purpose": "compact", "x-filament-memory-for": "chain-9", "x-session-id": "memory-1" });
  await houseSend({ "user-agent": "filament-ping/0.1", "x-session-id": "ping-1" });

  const all = await reqs("limit=50&scope=all");
  const sources = all.map((r) => r.source);
  assert.ok(sources.includes("client"), `a client call is listed: ${sources}`);
  assert.ok(sources.includes("memory"), `memory's own call is listed too — the whole point: ${sources}`);
  assert.ok(sources.includes("ping"), `a health ping is listed: ${sources}`);
  assert.ok(all.every((r) => TRAFFIC_SOURCE_KEYS.includes(r.source)), "every row carries a source the schema names");

  const compact = all.find((r) => r.memoryFor?.purpose === "compact");
  assert.equal(compact.source, "memory");
  assert.equal(compact.memoryFor.chain, "chain-9", "the session it was for");

  // Default is unchanged: every existing consumer of /api/requests still sees client traffic only.
  const def = await reqs("limit=50");
  assert.ok(!def.some((r) => r.source === "memory"), "the default scope still excludes memory's own calls");
  assert.ok(def.some((r) => r.source === "client"), "and still includes the client's");

  assert.equal((await reqs("limit=50&scope=memory")).every((r) => r.source === "memory"), true, "scope=memory is only memory");
  assert.equal((await reqs("limit=50&scope=all&source=ping")).every((r) => r.source === "ping"), true, "source filter");
  const byPurpose = await reqs("limit=50&scope=all&purpose=compact");
  assert.ok(byPurpose.length >= 1 && byPurpose.every((r) => r.memoryFor?.purpose === "compact"), "purpose filter");
  assert.equal((await reqs("limit=50&scope=nonsense")).some((r) => r.source === "memory"), false, "an unrecognised scope falls back to client, not to all");

  // The memory page's own endpoint keeps working: same records, narrower door.
  const memTraffic = (await get("/api/memory/traffic?limit=50")).requests;
  assert.ok(memTraffic.some((r) => r.memoryFor?.purpose === "compact"), "/api/memory/traffic is unchanged");
});

test("a memory call records which client request caused it", async () => {
  const parent = await send({ "x-session-id": "scope-parent" });
  const parentId = parent.headers.get("x-filament-request-id");
  assert.ok(parentId, "the parent request has an id");
  /** @type {any[]} */
  const starts = [];
  const hear = (/** @type {any} */ e) => void (e.type === "start" && starts.push(e.record));
  app.usage.on("event", hear);
  await houseSend({ "user-agent": "filament-memory/0.1", "x-filament-memory-purpose": "learn", "x-filament-parent-request": parentId, "x-filament-job": "job-1", "x-session-id": "memory-2" });
  app.usage.off("event", hear);
  // (fails before: yes — HarnessV4_Tasks U3-11: the job was put on the record after its start was said, so a job that
  // sums its calls' records heard of a call only at its first byte, or not before its summary landed)
  assert.deepEqual(starts.map((r) => r.jobId), ["job-1"], "the record's start names its job");

  const all = await reqs("limit=50&scope=all");
  const child = all.find((r) => r.memoryFor?.parent === parentId);
  assert.ok(child, "the child names its parent — without this a compaction and its slices can only be matched by hand");
  assert.equal(child.parentRequest, parentId);
  assert.equal(child.jobId, "job-1", "and the job that was running it");
  const detail = await get(`/api/requests/${child.id}`);
  assert.equal(detail.parentRequest, parentId, "the drawer can link back too");
});

test("Filament's own calls keep their prompts out of the stored bodies until asked", async () => {
  // `storeBodies: "full"` is on for this whole file, so this is the rule doing the work, not the setting being off.
  await send({ "x-session-id": "body-client" });
  await houseSend({ "user-agent": "filament-memory/0.1", "x-filament-memory-purpose": "learn", "x-session-id": "memory-3" });

  const all = await reqs("limit=50&scope=all");
  const client = all.find((r) => r.clientSession === "body-client");
  const internal = all.find((r) => r.clientSession === "memory-3");
  const cd = await get(`/api/requests/${client.id}`);
  const id = await get(`/api/requests/${internal.id}`);

  assert.ok(cd.shapedBody || cd.inboundBody, "a client's body is still stored under storeBodies: full");
  assert.equal(id.shapedBody, undefined, "memory's learning PROMPT is your conversation text: not stored by default");
  assert.equal(id.inboundBody, undefined);
  assert.ok(/storeInternalBodies/.test(id.bodyWithheld || ""), `and the record says why, not just nothing: ${id.bodyWithheld}`);
  // `hasBodies` is a list-view field (publicRecord), which is what the drawer's body section keys off.
  assert.equal(internal.hasBodies, false, "so the drawer does not offer a body tab that is empty");
  assert.equal(client.hasBodies, true, "while a client's request still advertises its body");

  // Opt in, and it is stored — the knob has to actually work in both directions.
  app.config.observability.storeInternalBodies = true;
  await houseSend({ "user-agent": "filament-memory/0.1", "x-filament-memory-purpose": "learn", "x-session-id": "memory-4" });
  const withBody = (await reqs("limit=50&scope=all")).find((r) => r.clientSession === "memory-4");
  const wd = await get(`/api/requests/${withBody.id}`);
  assert.ok(wd.shapedBody || wd.inboundBody, "storeInternalBodies: true stores them");
  assert.equal(wd.bodyWithheld, undefined);
  app.config.observability.storeInternalBodies = false;
});

test("the money pages keep meaning 'your traffic' unless asked otherwise", async () => {
  const client = await get("/api/usage/summary?hours=1");
  const all = await get("/api/usage/summary?hours=1&scope=all");
  assert.ok(all.requests > client.requests, `scope=all counts memory's calls too (${all.requests} vs ${client.requests})`);
  const memOnly = await get("/api/usage/summary?hours=1&scope=memory");
  assert.equal(client.requests + memOnly.requests, all.requests, "the two scopes partition the whole, so nothing is double counted");

  // The daily rollups are the durable accounting and are deliberately NOT merged: the on-disk split has a stamped
  // migration marker, and folding memory in would redefine every historical total.
  const days = await get("/api/usage/days?limit=1");
  assert.ok(days.days, "the durable per-day store still answers");
  assert.equal(isMemoryRecord({ memoryFor: { purpose: "learn" } }), true, "the accounting predicate is untouched");
});

// app.js is browser-only and no test can import it, which is how a stray `${D}` once killed the Traffic drawer for
// every request while 420 tests passed. This is the seam that exists instead: read the source and pin the invariants
// the review found broken. It caught a real P1 — `(state.reqFilter ||= {}).tab = "memory"` built a PARTIAL filter, so
// `F.status` was undefined, the status ternary fell through to "pending only", and the Memory tab rendered empty while
// its dropdown still read "all statuses". One click from the Usage page, in any fresh session.
test("a source or purpose filter implies scope=all, so it can never silently return nothing", async () => {
  // `purpose` only exists on memory's own calls, so `?purpose=compact` inside the default client scope matched zero
  // rows and read as "there were no compaction calls" rather than "you asked for two contradictory things". An explicit scope
  // still wins, so `?scope=client&source=memory` stays honestly empty.
  const bySource = await reqs("limit=50&source=memory");
  assert.ok(bySource.length >= 1, `?source=memory with no scope finds them (${bySource.length})`);
  assert.ok(bySource.every((r) => r.source === "memory"), "and only them");
  const byPurpose = await reqs("limit=50&purpose=compact");
  assert.ok(byPurpose.length >= 1, `?purpose=compact with no scope finds the compaction calls (${byPurpose.length})`);
  const contradictory = await reqs("limit=50&scope=client&source=memory");
  assert.equal(contradictory.length, 0, "an explicit scope is respected even when it cannot match");
});
