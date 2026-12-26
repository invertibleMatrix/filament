// @ts-check
// HarnessV2 Phase 6 (§10.6) — the Feature board: pure over a config, a request ring, an archive and a session's
// truth; then over the live app.
import { countedUpstream } from "./helpers/counted-upstream.js";
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { featureBoard } from "../src/app/features.js";
import { SECTIONS } from "../src/ui/harness/settings/page.js";
import { removeDirs } from "./helpers/wait.js";

describe("featureBoard — pure", () => {
  const cfg = {
    rules: { translate: { mode: "auto" }, autofit: { enabled: true } },
    memory: { enabled: true, autopilot: { enabled: true } },
    agentLoop: { enabled: true, permissions: "edit" },
    upstreams: [{ id: "oa", type: "openai-compatible", enabled: true }, { id: "an", type: "anthropic", enabled: true }],
    routes: [{ match: "brain-*", upstream: "oa", upstreamModel: "{model}", enabled: true }, { match: "claude-*", upstream: "an", upstreamModel: "{model}", enabled: true }],
  };
  const records = [
    { id: "a", ts: "2026-09-23T00:00:00Z", status: "ok", translatedFormats: "anthropic -> openai", memory: { chain: "c1", injected: 2 } },
    { id: "b", ts: "2026-09-23T00:01:00Z", status: "ok" },
    { id: "c", ts: "2026-09-23T00:02:00Z", status: "ok", agent: { status: "done" }, memory: { chain: "c2" } },
    { id: "d", ts: "2026-09-23T00:03:00Z", status: "pending" },
    { id: "e", ts: "2026-09-23T00:04:00Z", status: "ok", memoryFor: { purpose: "digest" } },
    { id: "f", ts: "2026-09-23T00:05:00Z", status: "ok", memoryFor: { purpose: "compact" } },
  ];
  const archive = {
    counts: () => ({ injections: 12, compactions: 5 }),
    chainCounts: () => ({ byKind: { interactive: 9, fork: 3, subagent: 4 }, withSettings: 6, compactionsByKind: { plain: 3, brief: 2 } }),
  };
  test("six features; switches read the config; counts come from the ring (own, finished requests) and the archive; no session → session column empty", () => {
    const b = featureBoard({ cfg, records, archive, session: null });
    assert.deepEqual(b.features.map((f) => f.id), ["translation", "memory", "compaction", "session-config", "loop", "fork"]);
    assert.equal(b.window.records, 3, "pending and memory's own calls are not the owner's traffic");
    /** @type {Record<string, any>} */
    const by = Object.fromEntries(b.features.map((f) => [f.id, f]));
    assert.equal(by.translation.switch.on, true); assert.equal(by.translation.count.value, 1); assert.equal(by.translation.session, null);
    assert.equal(by.memory.switch.value, "On, with recall in every request"); // in words since HarnessV3-Launch LD-D10 assert.equal(by.memory.count.value, 12); assert.equal(by.memory.count.source, "archive");
    // (fails before: yes — the owner's rules of 10-31: the switch was rules.trim.enabled, /trim answering a client's compaction)
    assert.equal(by.compaction.switch.value, "Always on in a chat Filament runs · /compact and /autofit on command"); assert.equal(by.compaction.count.value, 5); assert.match(by.compaction.count.what, /3 plain, 2 brief/);
    assert.equal(by["session-config"].count.value, 6);
    // The loop is always on (the owner's of 11-09): no switch turns it off, so its row says so.
    assert.equal(by.loop.switch.value, "Always on, in edit mode by default"); assert.equal(by.loop.count.value, 1);
    assert.equal(by.fork.count.value, 3);
    // (fails before: yes — the owner's of 11-09: Records was #/settings/records, a section Settings has not, so it opened
    // General) Every row points at a screen there is: a Settings section, or the sessions.
    const screens = new Set(["#/", ...SECTIONS.map((s) => `#/settings/${s.id}`)]);
    for (const f of b.features) assert.ok(screens.has(f.evidence.href), `${f.id}: ${f.evidence.href}`);
    assert.deepEqual(b.features.filter((f) => f.evidence.label === "Requests").map((f) => f.id), ["translation", "session-config", "loop"]);
    assert.ok(b.features.filter((f) => f.evidence.label === "Requests").every((f) => f.evidence.href === "#/settings/requests"), "every request, where Settings lists them");
  });
  test("with a session: translating or not by the route's upstream, muted or on, the way it makes room, the layer's knobs, the loop's mode, forked-from", () => {
    const truth = {
      identity: { models: ["brain-x"], fork: { from: "src1", atTurn: 4 }, forks: 1 },
      inForce: { muted: false, permissions: null },
      activity: { compactions: { total: 2, byKind: { plain: 2 } }, toolLegs: 0, trim: { count: 0 } },
      memory: { briefing: true, briefingItems: 5, injections: { total: 4, used: 2 }, items: { total: 7 } },
    };
    const settings = { effective: { model: { name: "brain-x" }, memory: { enabled: true }, context: { compaction: { method: "fold" }, results: "pointer" }, loop: { permissions: "edit", rules: [] }, hooks: [], fork: { transcript: "ditto", settings: "inherit" } }, sources: { "context.compaction.method": "session", "context.results": "session", "memory.enabled": "global" }, hash: "h123" };
    const b = featureBoard({ cfg, records, archive, session: { id: "s1", truth, settings } });
    /** @type {Record<string, any>} */
    const by = Object.fromEntries(b.features.map((f) => [f.id, f]));
    assert.equal(b.session, "s1");
    assert.equal(by.translation.session.on, true); assert.match(by.translation.session.detail, /anthropic → openai for oa/);
    const unrouted = featureBoard({ cfg, records, archive, session: { id: "s0", truth: { ...truth, identity: { models: ["gone-model"], forks: 0 } }, settings: { ...settings, effective: { ...settings.effective, model: { name: "gone-model" } } } } });
    assert.deepEqual(unrouted.features.find((x) => x.id === "translation")?.session, { on: null, state: "no route for this session's model" });
    assert.equal(by.memory.session.on, true); assert.match(by.memory.session.detail, /briefing of 5 items · 4 injections \(2 used\) · 7 items learned/);
    assert.equal(by.compaction.session.state, "Instant fold", "the way it makes room, by its name"); assert.match(by.compaction.session.detail, /2 compactions \(2 plain\)/);
    assert.equal(by["session-config"].session.state, "2 settings chosen for this session"); // "setting", not "knob", since LD-D10
    assert.match(by["session-config"].session.detail, /document h123/);
    assert.deepEqual(by.loop.session, { on: false, state: "a plain model (no hands)" });
    assert.equal(by.fork.session.on, true); assert.equal(by.fork.session.state, "forked from src1 at turn 4");
    // A muted Plain session on an anthropic route with the loop.
    const plain = featureBoard({ cfg, records, archive, session: { id: "s2", truth: { ...truth, identity: { models: ["agent/claude-3"], forks: 0 }, inForce: { muted: true, permissions: "read-only" } }, settings: { effective: { model: { name: "agent/claude-3" }, memory: { enabled: false }, context: { strategy: "plain" }, loop: { permissions: "read-only", rules: [{}] }, hooks: [{}, {}], fork: { transcript: "ditto", settings: "inherit" } }, sources: {}, hash: "p" } } });
    /** @type {Record<string, any>} */
    const p = Object.fromEntries(plain.features.map((f) => [f.id, f]));
    assert.equal(p.translation.session.on, false); assert.match(p.translation.session.detail, /speaks the harness's format/);
    assert.equal(p.memory.session.state, "muted");
    assert.equal(p.loop.session.on, true); assert.equal(p.loop.session.state, "read-only mode"); assert.match(p.loop.session.detail, /1 rule · 2 hooks · 0 tool legs/);
    assert.equal(p["session-config"].session.state, "global and project layers only");
  });
  test("without an archive (memory off) the counts fall back to the ring and say so", () => {
    const b = featureBoard({ cfg: { ...cfg, memory: { enabled: false } }, records, archive: null, session: null });
    /** @type {Record<string, any>} */
    const by = Object.fromEntries(b.features.map((f) => [f.id, f]));
    assert.equal(by.memory.switch.on, false); assert.equal(by.memory.count.value, 1); assert.equal(by.memory.count.source, "records");
    // (fails before: yes — the ring's count was the requests /trim acted on; it is Filament's own compaction calls)
    assert.deepEqual([by.compaction.count.value, by.compaction.count.source], [1, "records"]); assert.equal(by["session-config"].count.value, 0); assert.equal(by.fork.count.value, 0);
  });
});

describe("the board over the live app", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {string} */
  let root;
  let calls = 0;
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-replay-"));
    up = await countedUpstream(async (call) => {
      calls++;
      const last = String(call.body?.messages?.at(-1)?.content || "");
      return anthropicReply(`answer to "${last.slice(0, 30)}" (${call.body.messages.length} messages)`, { model: "brain-model", usage: { input_tokens: 10 * call.body.messages.length, output_tokens: 8 } });
    });
    shim = await startApp({
      memory: true,
      keep: true,
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.memory.autopilot = { enabled: false };
        cfg.memory.capture = { turns: true, learn: false };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    for (const dir of [shim.dataDir, root]) {
      try { await removeDirs(dir); } catch {}
    }
  });
  /** @param {Record<string, any>} [settings] */
  const create = async (settings = undefined) => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "brain-model", title: "replay source", ...(settings ? { settings } : {}) } });
    if (r.status !== 200) assert.fail(`HTTP ${r.status}: ${await r.text()}`);
    return (await r.json()).id;
  };
  const turn = async (id, content) => {
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    if (r.status !== 200) assert.fail(`HTTP ${r.status}: ${await r.text()}`);
    return String(r.headers.get("x-filament-request-id"));
  };

  test("every row has a number, the open session's column is filled", async () => {
    const id = await create({ context: { compaction: { method: "fold" } } });
    await turn(id, "a turn for the board");
    assert.equal((await shim.api(`/api/sessions/${encodeURIComponent(id)}/fork`, { method: "POST", body: { atTurn: 1 } })).status, 200);
    const board = await (await shim.api(`/api/features?session=${encodeURIComponent(id)}`)).json();
    assert.equal(board.session, id); assert.equal(board.features.length, 6);
    assert.ok(board.features.every((f) => typeof f.count.value === "number"), "every feature has a number next to it");
    const by = Object.fromEntries(board.features.map((f) => [f.id, f]));
    assert.equal(by.compaction.session.state, "Instant fold"); assert.equal(by.translation.session.on, false);
    assert.equal(by.memory.session.state, "on", "a new chat keeps memory on (HarnessV3-AtHome AH-D8)");
    assert.match(by["session-config"].session.state, /^[0-9]+ settings? chosen for this session$/, by["session-config"].session.state);
    assert.equal(by.fork.count.value, 1, "the fork is counted");
    const bare = await (await shim.api("/api/features")).json();
    assert.equal(bare.session, null); assert.ok(bare.features.every((f) => f.session === null));
  });
});
