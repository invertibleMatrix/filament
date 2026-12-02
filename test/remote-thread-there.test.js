// @ts-check
// A thread on another machine, as the machine it runs on takes it (the remote threads plan's rt1a): a chat of another
// machine's agents, started over their device as the thread of a chat on their machine (POST /sessions `lead`), which
// keeps that chat as they named it (`agentLead`) and takes its first message as that chat's agent's brief (`by:
// "thread"`). What their machine reads first: that this one takes threads (GET /state `takes`), and how a chat of theirs
// runs here in each mode (GET /remote/me `modes`). Two real Filaments (helpers/two-machines.js): `here`'s full device
// mints the agents' device on `there`, whose own computer switches its grants on.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTwoMachines } from "./helpers/two-machines.js";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { AGENT_TAKES, agentBodyRefusal, leadRefusal, modesRun } from "../src/http/admin/remote.js";
import { briefBlock } from "../src/core/threads.js";

const JSON_TYPE = { "content-type": "application/json" };
/** Filament's own loop on the model. */
const MODEL = "agent/m-1";
/** The lead as their machine names it: its chat there, that chat's title, and whether its agent hears of the first reply. */
const LEAD = Object.freeze({ chat: "lead0001", title: "Lead chat", notify: true });
/** A brief as their machine sends it: Filament's one block, from `from`. @param {string} from @param {string} words */
const briefFrom = (from, words) => [briefBlock({ from, title: LEAD.title, brief: words })];

// (fails before: yes — there was no lead to take)
test("a thread's lead is { chat, title, notify } and nothing else, its chat an id of their machine's", () => {
  assert.equal(leadRefusal(LEAD), null);
  assert.equal(leadRefusal({ ...LEAD, chat: "a_b-C9", title: "", notify: false }), null);
  for (const [lead, words] of /** @type {const} */ ([
    [null, /^lead is the chat on your machine whose agent starts this one as its thread/],
    [[LEAD], /^lead is the chat on your machine/],
    [{ ...LEAD, cwd: "/" }, /^lead holds chat, title and notify alone; cwd is more than that$/],
    [{ ...LEAD, chat: "two words" }, /^lead's chat is that chat's id on your machine/],
    [{ ...LEAD, chat: "x".repeat(65) }, /^lead's chat is that chat's id/],
    [{ ...LEAD, chat: "a)b" }, /^lead's chat is that chat's id/],
    [{ ...LEAD, title: "x".repeat(121) }, /^lead's title is that chat's title, on one line, 120 characters at most$/],
    [{ ...LEAD, title: "two\nlines" }, /^lead's title is that chat's title/],
    [{ ...LEAD, notify: "yes" }, /^lead's notify is whether that chat's agent hears/],
    [{ chat: LEAD.chat, title: LEAD.title }, /^lead's notify/],
  ]))
    assert.match(String(leadRefusal(lead)), words, JSON.stringify(lead));
  assert.equal(agentBodyRefusal("POST /sessions", { cwd: "x", model: MODEL, lead: LEAD }), null);
  assert.match(String(agentBodyRefusal("POST /sessions", { cwd: "x", lead: { ...LEAD, chat: 7 } })), /^lead's chat/);
  // A lead's own __proto__ is refused as any body's.
  assert.match(String(agentBodyRefusal("POST /sessions", JSON.parse(`{ "cwd": "x", "lead": { "chat": "a", "title": "", "notify": true, "__proto__": { "x": 1 } } }`))), /opens an object's prototype/);
});

// (fails before: yes — `by` was more than their turn takes, a brief's among them)
test("their turn is their chat's own message, or their thread's brief: no other kind of Filament's", () => {
  assert.equal(agentBodyRefusal("POST /sessions/:id/turns", { content: "hi", by: "thread" }), null);
  for (const by of ["wake", "sync", "person", "goal", 1, null])
    assert.match(String(agentBodyRefusal("POST /sessions/:id/turns", { content: "hi", by })), /^another machine's agents begin a turn as their chat's own message, or as their thread's brief \(by: "thread"\); by is /, JSON.stringify(by));
  // The flag an older caller named the kind by is no field of theirs.
  assert.match(String(agentBodyRefusal("POST /sessions/:id/turns", { content: "hi", thread: true })), /; thread is more than that$/);
  assert.ok(AGENT_TAKES.includes("threads"));
});

// (fails before: yes — how their chat runs was nowhere said)
test("how their chat runs here in each mode: Full access as Edit unless their device holds Without asking or Full control", () => {
  const device = (/** @type {Record<string, boolean>} */ grants, revokedAt = /** @type {number | null} */ (null)) => ({ revokedAt, grants: { agents: true, ...grants } });
  const asEdit = { "read-only": "read-only", edit: "edit", ask: "ask", auto: "edit" };
  const asIs = { "read-only": "read-only", edit: "edit", ask: "ask", auto: "auto" };
  assert.deepEqual(modesRun(device({})), asEdit);
  assert.deepEqual(modesRun(device({ unasked: true })), asIs);
  assert.deepEqual(modesRun(device({ full: true })), asIs, "Full control holds Without asking");
  assert.deepEqual(modesRun(device({ unasked: true }, 1)), asEdit, "a revoked device holds none");
});

describe("a thread from another machine, on the machine it runs on", () => {
  const base = mkdtempSync(join(tmpdir(), "filament-thread-there-"));
  const project = join(base, "project");
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startTwoMachines>>} */
  let two;
  /** @type {import("./helpers/two-machines.js").Machine} */
  let there;
  let deviceId = "";
  let token = "";
  const S = (/** @type {string} */ id) => `/api/sessions/${encodeURIComponent(id)}`;
  /** Requests to `there` as another machine's Filament sends them, pinned, its agents' token their Bearer. @param {string} path @param {{ method?: string, body?: unknown }} [o] */
  const agents = (path, { method = "GET", body } = {}) =>
    pinnedFetch(there.lan.fingerprint)(`${there.far}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : JSON_TYPE) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  /** Grants set by there's own computer. @param {Record<string, boolean>} set */
  const grants = async (set) => {
    const r = await there.api(`/api/remote/devices/${encodeURIComponent(deviceId)}`, { method: "PATCH", body: { grants: set } });
    assert.equal(r.status, 200, await r.clone().text());
  };
  /** A refusal: its status, and words that match. @param {Response} r @param {number} status @param {RegExp} words */
  const refused = async (r, status, words) => {
    const j = await r.json();
    assert.equal(r.status, status, JSON.stringify(j));
    assert.match(String(j.error), words);
  };
  /** Their chat started there: its id. @param {Record<string, unknown>} [more] */
  const start = async (more = {}) => {
    const r = await agents("/api/sessions", { method: "POST", body: { cwd: project, model: MODEL, title: "Thread", ...more } });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    return String(j.id);
  };
  /** The chat's meta there. @param {string} id @param {string[]} keys */
  const metaOf = (id, keys) => /** @type {any} */ (there.app).memory.archive.metaOf(id, keys);
  before(async () => {
    mkdirSync(project, { recursive: true });
    up = await fakeUpstream((call) => (call.kind === "anthropic" ? anthropicReply("HELLO FROM THE THREAD", { model: "m-1" }) : undefined));
    two = await startTwoMachines({
      there: {
        configure: (cfg) => {
          cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
          cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
          cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [base], readerModel: "" };
        },
      },
    });
    there = two.there;
    const minted = await (await two.ask("/api/remote/agent-device", { method: "POST", headers: JSON_TYPE, body: "{}" })).json();
    deviceId = String(minted.device.id);
    token = String(minted.token);
    await grants({ agents: true });
  });
  after(async () => {
    await two?.stop();
    await up?.close();
    await removeDirs(base);
  });

  // (fails before: yes — neither `threads` among what it takes nor how their chat runs was said)
  test("it says it takes threads, and how a chat of theirs runs here in each mode, as their grants stand", async () => {
    const state = await (await agents("/api/state")).json();
    assert.ok(state.takes.includes("threads"), JSON.stringify(state.takes));
    assert.equal((await (await agents("/api/remote/me")).json()).modes.auto, "edit", "Full access runs as Edit without Without asking");
    await grants({ unasked: true });
    try {
      assert.deepEqual((await (await agents("/api/remote/me")).json()).modes, { "read-only": "read-only", edit: "edit", ask: "ask", auto: "auto" });
    } finally {
      await grants({ unasked: false });
    }
    // The person's own devices are told no such thing: their chats run in their own mode.
    assert.equal((await (await two.ask("/api/remote/me")).json()).modes, undefined);
  });

  // (fails before: yes — `lead` was refused them as more than a chat's start takes, and `by` as more than a turn's)
  test("a thread chat keeps its lead as their machine named it, and its first message is that chat's agent's brief", async () => {
    const id = await start({ lead: LEAD });
    assert.deepEqual(metaOf(id, ["agentDevice", "agentLead"]), { agentDevice: deviceId, agentLead: LEAD });
    assert.equal(/** @type {any} */ (there.app).memory.archive.threadsOf(id).from, null, "its lead is no chat of this machine's");
    // A brief naming another chat than its lead, words beside the brief's block, and words that are no brief: refused.
    await refused(await agents(`${S(id)}/turns`, { method: "POST", body: { content: briefFrom("other001", "Say hello."), by: "thread", stream: false } }), 400, /names the chat whose agent started it/);
    await refused(await agents(`${S(id)}/turns`, { method: "POST", body: { content: [...briefFrom(LEAD.chat, "Say hello."), { type: "text", text: "and more" }], by: "thread", stream: false } }), 400, /one block of Filament's/);
    await refused(await agents(`${S(id)}/turns`, { method: "POST", body: { content: "Say hello.", by: "thread", stream: false } }), 400, /^a thread's brief turn carries a thread's brief$/);
    const brief = await agents(`${S(id)}/turns`, { method: "POST", body: { content: briefFrom(LEAD.chat, "Say hello."), by: "thread", stream: false } });
    assert.equal(brief.status, 200, await brief.clone().text());
    const sent = up.received.filter((c) => c.kind === "anthropic").at(-1);
    assert.match(JSON.stringify(sent?.body?.messages?.at(-1)?.content), /Say hello\./, "the model read the brief");
    const turns = (await (await there.api(`${S(id)}/transcript`)).json()).turns;
    assert.equal(turns.length, 1);
    assert.deepEqual(turns[0].brief, { from: LEAD.chat }, "drawn as the lead's brief");
    // Its first message is its brief: a second is refused, and a letter is what goes.
    await refused(await agents(`${S(id)}/turns`, { method: "POST", body: { content: briefFrom(LEAD.chat, "And again."), by: "thread", stream: false } }), 409, /its first message, and this chat has turns: write it a letter instead/);
  });

  // (fails before: no — a guard: an agents' chat started with no lead is as it was)
  test("their chat started with no lead takes no brief, and its turns are as they were", async () => {
    const id = await start();
    assert.deepEqual(metaOf(id, ["agentLead"]), {});
    await refused(await agents(`${S(id)}/turns`, { method: "POST", body: { content: briefFrom(LEAD.chat, "Say hello."), by: "thread", stream: false } }), 409, /goes to a chat started as a thread, and this is none/);
    const turn = await agents(`${S(id)}/turns`, { method: "POST", body: { content: "hello", stream: false } });
    assert.equal(turn.status, 200, await turn.clone().text());
  });

  // (fails before: yes — a lead was refused them as an unknown field, and taken from anyone else as nothing at all)
  test("a lead in words their gate refuses, from their device with Agents off, or from anyone but their agents, is refused in words", async () => {
    await refused(await agents("/api/sessions", { method: "POST", body: { cwd: project, model: MODEL, lead: { ...LEAD, chat: "a b" } } }), 400, /^lead's chat is that chat's id on your machine/);
    await refused(await agents("/api/sessions", { method: "POST", body: { cwd: project, model: MODEL, lead: { ...LEAD, folder: base } } }), 400, /^lead holds chat, title and notify alone; folder is more than that$/);
    await refused(await agents(`${S(await start())}/turns`, { method: "POST", body: { content: "hello", by: "wake", stream: false } }), 400, /by is "wake"$/);
    await grants({ agents: false });
    try {
      await refused(await agents("/api/sessions", { method: "POST", body: { cwd: project, model: MODEL, lead: LEAD } }), 403, /may not run agents here/);
    } finally {
      await grants({ agents: true });
    }
    // This computer, and the person's own device from the other machine: a lead is no chat of theirs to name.
    await refused(await there.api("/api/sessions", { method: "POST", body: { cwd: project, model: MODEL, lead: LEAD } }), 400, /that machine's agents send it, and nobody else$/);
    await refused(await two.ask("/api/sessions", { method: "POST", headers: JSON_TYPE, body: JSON.stringify({ cwd: project, model: MODEL, lead: LEAD }) }), 400, /that machine's agents send it, and nobody else$/);
  });
});
