// @ts-check
// A thread on another machine, as the machine it runs on takes it (the remote threads plan's rt1a): a chat of another
// machine's agents, started over their device as the thread of a chat on their machine (POST /sessions `lead`), which
// keeps that chat as they named it (`agentLead`) and takes its first message as that chat's agent's brief (`by:
// "thread"`). What their machine reads first: that this one takes threads (GET /state `takes`), and how a chat of theirs
// runs here in each mode (GET /remote/me `modes`). Two real Filaments (helpers/two-machines.js): `here`'s full device
// mints the agents' device on `there`, whose own computer switches its grants on.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTwoMachines } from "./helpers/two-machines.js";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { AGENT_TAKES, agentBodyRefusal, leadRefusal, modesRun } from "../src/http/admin/remote.js";
import { briefBlock } from "../src/core/threads.js";
import { LEAD_KEEPS_MAX, flatten, keepsProblem, resolveSettings } from "../src/services/session-settings.js";
import { readRules, ruleFor, rulesFrom } from "../src/app/agent/rules.js";
import { keptOut } from "../src/core/read-rules.js";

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
    [{ ...LEAD, cwd: "/" }, /^lead holds chat, title, notify and keeps alone; cwd is more than that$/],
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

/** What a lead keeps its thread to: rules that refuse and ask, a command refused, its second look, a tool off, memory's learn and index off. */
const KEEPS = Object.freeze({
  loop: { rules: [{ tool: "bash", pattern: "rm *", verdict: "deny" }, { tool: "bash", pattern: "git push*", verdict: "ask" }], tools: { grep: false }, secondLook: true },
  privacy: { bashDeny: ["curl *"], learn: false, index: false },
});

// (fails before: yes — there was nothing a lead kept its thread to)
test("a lead keeps its thread to what narrows alone: an allow rule, a tool switched on, a folder, any other setting is refused in words", () => {
  assert.equal(keepsProblem(KEEPS), null);
  assert.equal(keepsProblem({ "loop.rules": [{ tool: "read", pattern: "*.env", verdict: "review" }], "privacy.learn": false }), null, "dotted, as nested");
  assert.equal(leadRefusal({ ...LEAD, keeps: KEEPS }), null);
  for (const [keeps, words] of /** @type {const} */ ([
    [[], /^keeps is what its lead keeps the thread to/],
    [{ loop: { rules: [{ tool: "bash", pattern: "npm test", verdict: "allow" }] } }, /^keeps: "loop\.rules\[0\]" allows: an allow rule widens what a chat may do, and stays on its lead's machine$/],
    [{ loop: { rules: [{ tool: "bash", verdict: "deny" }] } }, /^keeps: "loop\.rules\[0\]" needs a pattern/],
    [{ loop: { tools: { grep: true } } }, /^keeps: "loop\.tools" holds the tools switched off alone; grep is true$/],
    [{ loop: { tools: { nope: false } } }, /^keeps: "loop\.tools" names a tool of .*; nope is none$/],
    [{ loop: { addedFolders: ["/"] } }, /^keeps holds loop\.rules, privacy\.bashDeny, loop\.secondLook, loop\.tools, privacy\.learn, privacy\.index alone, what narrows what a chat may do; loop\.addedFolders is more than that$/],
    [{ loop: { permissions: "auto" } }, /; loop\.permissions is more than that$/],
    [{ hooks: [] }, /; hooks is more than that$/],
    [{ loop: { secondLook: false } }, /^keeps: "loop\.secondLook" is on or not kept/],
    [{ privacy: { learn: true } }, /^keeps: "privacy\.learn" is off or not kept/],
    [{ privacy: { bashDeny: "curl *" } }, /^keeps: "privacy\.bashDeny" must be a list$/],
    [{ privacy: { bashDeny: Array.from({ length: LEAD_KEEPS_MAX + 1 }, (_, i) => `x${i}`) } }, /^keeps: "privacy\.bashDeny" holds 500 at most; this holds 501$/],
  ]))
    assert.match(String(keepsProblem(keeps)), words, JSON.stringify(keeps).slice(0, 120));
  assert.match(String(leadRefusal({ ...LEAD, keeps: { loop: { tools: { bash: true } } } })), /^lead's keeps: "loop\.tools" holds the tools switched off alone; bash is true$/);
});

// (fails before: yes — nothing kept a chat to its lead's settings over its own layers)
test("what a lead keeps its thread to holds over every layer of its settings here, and takes none of this machine's away", () => {
  const layers = {
    global: { loop: { rules: [{ tool: "bash", pattern: "echo *", verdict: "allow" }], tools: { web_fetch: false } }, privacy: { bashDeny: ["wget *"] } },
    // The chat's own writes: a tool switched on, memory's learning on, its second look off.
    session: { loop: { tools: { grep: true }, secondLook: false }, privacy: { learn: true } },
  };
  const plain = resolveSettings(layers).flat;
  assert.deepEqual([plain["loop.tools"], plain["loop.secondLook"], plain["privacy.learn"]], [{ grep: true }, false, true], "the session's own layer, unkept");
  const kept = resolveSettings({ ...layers, keeps: flatten(KEEPS) });
  assert.deepEqual(kept.flat["loop.rules"], [{ tool: "bash", pattern: "echo *", verdict: "allow" }, ...KEEPS.loop.rules.map((r) => ({ ...r, lead: true }))], "this machine's rules, then the lead's, each marked");
  assert.deepEqual(kept.flat["privacy.bashDeny"], ["wget *", "curl *"]);
  assert.deepEqual(kept.flat["loop.tools"], { grep: false }, "the session's own map, the lead's tool off over it");
  assert.deepEqual([kept.flat["loop.secondLook"], kept.flat["privacy.learn"], kept.flat["privacy.index"]], [true, false, false]);
  assert.notEqual(kept.hash, plain.hash, "a turn's settings boundary says it");
  // Read as the gate reads it: the lead's rules after the chat's own, marked.
  assert.deepEqual(rulesFrom(kept.effective).map((r) => [r.pattern, r.verdict, r.lead === true]).slice(0, 4), [["wget *", "deny", false], ["curl *", "deny", false], ["echo *", "allow", false], ["rm *", "deny", true]]);
});

// (fails before: yes — one list, first match wins: a lead's ask before this machine's deny would soften it, and this
// machine's allow before a lead's ask would pass it by)
test("the lead's rules are judged apart from the chat's own: each list first match within it, the stricter verdict wins", () => {
  const lead = (/** @type {any} */ r) => ({ ...r, lead: true });
  const bash = (/** @type {string} */ command) => ({ command });
  /** @param {any[]} rules @param {string} command */
  const verdict = (rules, command) => ruleFor(rules, "bash", bash(command), { root: "/w", shell: "bash" })?.verdict ?? null;
  assert.equal(verdict([{ tool: "bash", pattern: "echo *", verdict: "allow" }, lead({ tool: "bash", pattern: "echo *", verdict: "ask" })], "echo hi"), "ask", "an allow of this machine's passes no ask of the lead's by");
  assert.equal(verdict([{ tool: "bash", pattern: "rm *", verdict: "deny" }, lead({ tool: "bash", pattern: "rm *", verdict: "ask" })], "rm x"), "deny", "an ask of the lead's softens no deny of this machine's");
  assert.equal(verdict([{ tool: "bash", pattern: "git push*", verdict: "ask" }, lead({ tool: "bash", pattern: "git push*", verdict: "review" })], "git push"), "review");
  // Each list keeps its own exceptions: this machine's allow before its broad deny, the lead's ask before its broad deny.
  const own = [{ tool: "bash", pattern: "rm build/*", verdict: "allow" }, { tool: "bash", pattern: "rm *", verdict: "deny" }];
  assert.equal(verdict([...own, lead({ tool: "bash", pattern: "ls *", verdict: "ask" })], "rm build/a"), "allow");
  assert.equal(verdict([lead({ tool: "bash", pattern: "rm tmp/*", verdict: "ask" }), lead({ tool: "bash", pattern: "rm *", verdict: "deny" })], "rm tmp/a"), "ask");
  assert.equal(verdict([lead({ tool: "bash", pattern: "rm tmp/*", verdict: "ask" }), lead({ tool: "bash", pattern: "rm *", verdict: "deny" })], "rm src/a"), "deny");
  // A segment of a command is judged in both lists.
  assert.equal(verdict([{ tool: "bash", pattern: "echo *", verdict: "allow" }, lead({ tool: "bash", pattern: "rm *", verdict: "deny" })], "echo a && rm b"), "deny");
  // The lead's list never allows: one marked so is read past.
  assert.equal(verdict([lead({ tool: "bash", pattern: "rm *", verdict: "allow" })], "rm x"), null);
  // What grep and glob leave out reads both lists too.
  const rules = [{ tool: "read", pattern: "*.env", verdict: "allow" }, lead({ tool: "read", pattern: "*.env", verdict: "deny" }), lead({ tool: "read", pattern: "*.md", verdict: "ask" })];
  const out = keptOut({ root: "/w", rules: /** @type {any} */ (readRules(rules)) });
  assert.deepEqual([out?.("/w/.env"), out?.("/w/a.md"), out?.("/w/a.js")], [true, false, false]);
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
    // The model behind their chats: a message that says RUN RM has it remove a folder; anything else is answered in words.
    up = await fakeUpstream((call) => {
      if (call.kind !== "anthropic") return undefined;
      const last = call.body.messages.at(-1);
      const blocks = Array.isArray(last?.content) ? last.content : [];
      const said = typeof last?.content === "string" ? last.content : blocks.map((/** @type {any} */ b) => b?.text ?? "").join("");
      if (/RUN RM/.test(said) && !blocks.some((/** @type {any} */ b) => b?.type === "tool_result"))
        return anthropicReply("", { model: "m-1", stop: "tool_use", blocks: [{ type: "tool_use", id: "rm1", name: "bash", input: { command: "rm -rf build" } }] });
      return anthropicReply("HELLO FROM THE THREAD", { model: "m-1" });
    });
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

  // (fails before: yes — keeps was more than a lead holds, and nothing kept a thread to its lead's settings)
  test("what its lead keeps it to crosses and holds in its turns, over the chat's own writes, and in a fork of it", async () => {
    mkdirSync(join(project, "build"), { recursive: true });
    const id = await start({ lead: { ...LEAD, keeps: KEEPS } });
    /** The chat's settings as there's computer reads them. @param {string} chat */
    const settingsOf = async (chat) => (await there.api(`${S(chat)}/settings`)).json();
    /** What the lead keeps a chat to, as its settings read. @param {any} s */
    const keptIn = (s) => ({
      rules: s.flat["loop.rules"].filter((/** @type {any} */ r) => r.lead),
      bashDeny: s.flat["privacy.bashDeny"].includes("curl *"),
      secondLook: s.flat["loop.secondLook"],
      grep: s.flat["loop.tools"]?.grep,
      memory: [s.flat["privacy.learn"], s.flat["privacy.index"]],
    });
    const kept = { rules: KEEPS.loop.rules.map((r) => ({ ...r, lead: true })), bashDeny: true, secondLook: true, grep: false, memory: [false, false] };
    const s = await settingsOf(id);
    assert.deepEqual(keptIn(s), kept);
    assert.deepEqual(s.rulesInForce.filter((/** @type {any} */ r) => r.from === "lead").map((/** @type {any} */ r) => [r.tool, r.pattern, r.verdict]), [["bash", "rm *", "deny"], ["bash", "git push*", "ask"]]);
    // The person here writes the chat's own settings: none reaches past what its lead keeps it to, and its rule stays.
    const wrote = await there.api(`${S(id)}/settings`, { method: "PATCH", body: { patch: { loop: { tools: { grep: true }, secondLook: false, rules: [] }, privacy: { learn: true, bashDeny: [] } } } });
    assert.equal(wrote.status, 200, await wrote.clone().text());
    assert.deepEqual(keptIn(await settingsOf(id)), kept);
    await refused(await there.api(`${S(id)}/rules/forget`, { method: "POST", body: { tool: "bash", pattern: "rm *" } }), 409, /keeps it to bash\(rm \*\): the rule stays while this chat is its thread$/);
    // Its turn: the tool switched off is not offered, and the lead's deny refuses the command in words.
    const brief = await agents(`${S(id)}/turns`, { method: "POST", body: { content: briefFrom(LEAD.chat, "RUN RM"), by: "thread", stream: false } });
    assert.equal(brief.status, 200, await brief.clone().text());
    const calls = up.received.filter((c) => c.kind === "anthropic" && JSON.stringify(c.body.messages).includes("RUN RM"));
    const tools = (calls[0]?.body?.tools || []).map((/** @type {any} */ t) => t.name);
    assert.ok(tools.includes("bash") && !tools.includes("grep"), tools.join(", "));
    const result = calls.at(-1)?.body?.messages?.at(-1)?.content?.find((/** @type {any} */ b) => b?.type === "tool_result");
    assert.match(JSON.stringify(result?.content), /this session's rules refuse bash here \(rule .*rm \*.* matched `rm -rf build`\)/);
    assert.ok(existsSync(join(project, "build")), "the folder is there");
    // A fork of it, made here, is kept to the same; it is never the lead's thread, and takes no brief.
    const fork = await (await there.api(`${S(id)}/fork`, { method: "POST", body: { atTurn: 1 } })).json();
    assert.ok(fork.chainId, JSON.stringify(fork));
    assert.deepEqual(keptIn(await settingsOf(fork.chainId)), kept);
    assert.deepEqual(metaOf(fork.chainId, ["agentLead"]), { agentLead: { keeps: KEEPS } });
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
    await refused(await agents("/api/sessions", { method: "POST", body: { cwd: project, model: MODEL, lead: { ...LEAD, folder: base } } }), 400, /^lead holds chat, title, notify and keeps alone; folder is more than that$/);
    for (const [keeps, words] of /** @type {const} */ ([
      [{ loop: { rules: [{ tool: "bash", pattern: "npm test", verdict: "allow" }] } }, /an allow rule widens what a chat may do/],
      [{ loop: { tools: { grep: true } } }, /holds the tools switched off alone; grep is true$/],
      [{ loop: { addedFolders: [base] } }, /; loop\.addedFolders is more than that$/],
    ]))
      await refused(await agents("/api/sessions", { method: "POST", body: { cwd: project, model: MODEL, lead: { ...LEAD, keeps } } }), 400, words);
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
