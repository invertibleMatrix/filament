// @ts-check
// A chat's account, provider, model or effort changed while its turn runs (the owner's of 12-05, and of 01-02: "if i
// change a fucking account mid turn or provider or model or effort it should change and not wait for the turn to end"):
// every change, on the Fallback order and off it, asked about and not. With Ask before a handoff off it is taken at the
// turn's next step and nobody is asked; with it on a card asks, and the step answered does the same. Either way the
// chat ends on what was picked, which has the person's message and what was done on it, once.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_ACP_AGENT, FIXTURES, anthropicReply, copyFakeAcp, fakeUpstream, startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { NODE } from "./helpers/runtime.js";
import { SWITCHED_ON_LINE } from "../src/app/sessions/switch-question.js";

/** JSON lines of a file, oldest first. @param {string} file @returns {any[]} */
const lines = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

describe("every change of what a chat runs on, made while its turn runs", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  let root = "";
  let project = "";
  /** What the loop's model was sent with tools. @type {any[]} */
  const toLoop = [];
  const gate = () => join(root, "step");
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-switch-every-"));
    project = join(root, "project");
    mkdirSync(project);
    const bin = join(root, "bin");
    mkdirSync(bin);
    // A program of Claude Code's own name, which its accounts are told by.
    let command = join(bin, "claude-agent-acp");
    if (process.platform === "win32") {
      copyFakeAcp(bin);
      command += ".cmd";
      writeFileSync(command, `@"%~dp0\\node.exe" "%dp0%\\fake-acp-agent.mjs" %*\r\n`);
    } else {
      writeFileSync(command, `#!/bin/sh\nexec "${NODE}" "${FAKE_ACP_AGENT}" "$@"\n`);
      chmodSync(command, 0o755);
    }
    up = await fakeUpstream(async (/** @type {any} */ call) => {
      if (call.kind !== "anthropic") return undefined;
      if ((call.body.tools || []).length) toLoop.push(call.body);
      return anthropicReply("done on the loop", { model: call.body.model });
    });
    /** @param {string} id */
    const claude = (id) => ({ id, name: { one: "Claude Code", two: "Claude Code · Two", old: "Claude Code · Old" }[id], type: "acp", enabled: true, models: ["claude-fable-5-2"], acp: { command, args: [], modelSelection: "session", cwdDefault: project, permissions: "allow-all", hints: false, ...(id === "one" ? {} : { account: id }),
      env: { FAKE_ACP_LOG: join(root, `${id}.jsonl`), FAKE_ACP_CLAUDE: "1", FAKE_ACP_CLAUDE_VERSION: id === "old" ? "0.92.0" : "0.114.0", FAKE_ACP_SESSION_CAPS: "resume,close", FAKE_ACP_CONFIG: "1", FAKE_ACP_STEP_GATE: gate(), FAKE_ACP_SLOW_NEW_MS: "150",
        FAKE_ACP_AUTH: JSON.stringify({ kind: "account", label: "Claude Max", account: { plan: "max", email: `${id}@example.com` } }) } } });
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [
          claude("one"), claude("two"), claude("old"),
          { id: "cx", name: "Codex", type: "codex", enabled: true, acp: { command: NODE, args: [join(FIXTURES, "fake-codex-app-server.mjs")], env: { FAKE_CODEX_SEEN: join(root, "cx.jsonl"), FAKE_CODEX_VERSION: "0.177.1" }, cwdDefault: project, permissions: "allow-all" } },
          { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "loop-model": { input: 1, output: 1, contextTokens: 200_000 } } },
        ];
        for (const u of cfg.upstreams) if (u.type === "acp") u.pricing = { sonnet: { contextTokens: 200_000 }, default: { contextTokens: 200_000 }, "opus[1m]": { contextTokens: 1_000_000 }, "claude-fable-5-2": { contextTokens: 200_000 } };
        cfg.routes = [...["one", "two", "old", "cx"].map((id) => ({ match: `${id}/*`, upstream: id, upstreamModel: "{1}", enabled: true })), { match: "loop-model", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [root], readerModel: "" };
        cfg.memory.autopilot = { enabled: false };
      },
    });
    await (await shim.api("/api/models?all=1&refresh=1")).text();
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(root);
  });
  /** Both of Claude's accounts read just now, with room, but `spent`. @param {string | null} [spent] */
  const read = (spent = null) => {
    for (const id of ["one", "two", "old"]) /** @type {any} */ (shim.app).accounts.report(id, {
      source: "/usage", identity: { kind: "account", label: "Claude Max", plan: "max", email: `${id}@example.com`, organization: null, detail: null, billing: "plan" },
      extra: { enabled: false, spent: null, limit: null, currency: null },
      windows: [{ id: "five_hour", label: "5-hour", windowMinutes: 300, scope: null, usedPercent: id === spent ? 100 : 10, resetsAt: Date.now() + 3_600_000, status: id === spent ? "rejected" : "allowed" }],
    });
  };
  /** @param {string} at */
  const switchOf = async (at) => (await (await shim.api(`${at}/switch`)).json()).switch;
  /** @param {string} id */
  const turns = (id) => /** @type {any} */ (shim.app.memory.archive).turnBodies(id);
  /** Every word the side `to` was given, in order. @param {string} to */
  const given = (to) => (to === "m" ? toLoop.map((b) => JSON.stringify(b.messages)) : lines(join(root, `${to}.jsonl`)).map((r) => String(r.text ?? r.prompt ?? "")));

  const CHANGES = [
    { what: "the effort", patch: { effort: "high" }, kind: "effort", to: "one" },
    { what: "the model", patch: { name: "one/default" }, kind: "model", to: "one" },
    { what: "the model, to one of another window", patch: { name: "one/opus[1m]" }, kind: "engine", to: "one", goesOn: "session" },
    { what: "the model, to one its agent runs in a process of its own", patch: { name: "one/claude-fable-5-2" }, kind: "model", to: "one", goesOn: "session" },
    { what: "the account", patch: { name: "two/sonnet" }, kind: "engine", to: "two" },
    { what: "the account and the effort", patch: { name: "two/sonnet", effort: "high" }, kind: "engine", to: "two" },
    { what: "the provider, to Codex", patch: { name: "cx/gpt-6-astra", effort: null }, kind: "engine", to: "cx" },
    { what: "the provider, to a model Filament calls", patch: { name: "loop-model", effort: null }, kind: "engine", to: "m" },
  ];
  const MOMENTS = [
    { when: "as it works", words: "~steps" },
    { when: "as its agent opens", words: "~steps" },
    { when: "as its agent compacts", words: "~slowcompact GATE ~steps" },
  ];
  let n = 0;
  for (const { when, words: script } of MOMENTS) for (const order of [true, false]) for (const asks of [false, true]) for (const { what, patch, kind, to, goesOn } of CHANGES)
    test(`${when}, ${what}, ${order ? "on" : "off"} the Fallback order, Ask before a handoff ${asks ? "on" : "off"}`, async () => {
      const cfg = /** @type {any} */ (shim.app.config);
      cfg.experimental.askHandoff = asks;
      cfg.sessions.fallbackOrder = { ...cfg.sessions.fallbackOrder, rows: ["one", "two"].map((upstream) => ({ upstream, model: null })) };
      rmSync(gate(), { force: true });
      const word = `amber-${++n}`;
      read();
      const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: project, model: "one/sonnet", preset: "plain", settings: { model: { effort: "low", fallbackOrder: order } } } });
      assert.equal(made.status, 200, await made.clone().text());
      const { id } = await made.json();
      const at = `/api/sessions/${encodeURIComponent(id)}`;
      const since = given(to).length;
      const content = `${script.replace("GATE", gate().replaceAll("\\", "/"))} ${word}`;
      const going = await shim.api(`${at}/turns`, { method: "POST", body: { content, stream: true, runEvents: true } });
      assert.equal(going.status, 200, await (going.status === 200 ? "" : going.clone().text()));
      const reply = going.text();
      try {
        if (when === "as its agent opens") assert.ok(!given("one").some((p) => p.includes(word)), "no prompt went yet");
        else await until(() => given("one").some((p) => p.includes(word)), "the turn running");
        const set = await shim.api(`${at}/settings`, { method: "PATCH", body: { patch: { model: patch } } });
        assert.equal(set.status, 200, await set.clone().text());
        read();
        const { pending } = await switchOf(at);
        assert.deepEqual([pending.kind, pending.stays, pending.problem, pending.asks, pending.follows], [kind, null, null, asks, asks ? null : true]);
        if (asks) {
          const r = await shim.api(`${at}/switch`, { method: "POST", body: { when: "step", id: pending.id } });
          assert.equal(r.status, 200, await r.clone().text());
        }
      } finally {
        writeFileSync(gate(), "");
        await reply;
      }
      const count = kind === "engine" || goesOn ? 2 : 1;
      await until(() => turns(id).filter((/** @type {any} */ t) => t.finished).length >= count && !shim.app.sessions.running().includes(id), "the chat at rest", { timeoutMs: 15_000 })
        .catch((e) => { throw new Error(`${e.message}: ${JSON.stringify(turns(id).map((/** @type {any} */ t) => ({ by: t.meta?.by, up: t.meta?.facts?.upstream, finished: t.finished, failed: t.meta?.failed, moved: t.meta?.moved })))}`); });
      const all = turns(id);
      assert.equal(all.length, count, "no other turn");
      const last = all.at(-1);
      assert.equal(last.meta?.facts?.upstream, to === "m" ? "agent-loop" : to, "it ends on what was picked");
      assert.ok(!all.some((/** @type {any} */ t) => t.meta?.failed), "nothing failed");
      const words = given(to).slice(since).join("\n");
      if (count === 2) {
        assert.equal(last.meta?.by, "switch");
        assert.equal(words.split(word).length - 1, 1, `the person's message, once: ${words.slice(0, 1500)}`);
        // On the same agent's session: nothing it holds is sent to it again.
        if (goesOn) {
          const [first, next, ...more] = lines(join(root, "one.jsonl")).slice(since).filter((p) => !/^\/(compact|usage)\b/.test(p.text));
          assert.deepEqual([more.length, next.sessionId, next.model], [0, first.sessionId, patch.name?.slice(4)]);
          assert.ok(next.text.includes(SWITCHED_ON_LINE));
          assert.ok(next.text.length < SWITCHED_ON_LINE.length + 400, `the line and no copy of the chat: ${next.text}`);
        } else if (when === "as its agent compacts") assert.match(words, /Kept: the reading so far, again\./, "the summary its agent wrote");
      } else {
        const sent = lines(join(root, "one.jsonl")).at(-1);
        assert.equal(kind === "effort" ? sent.config?.effort : sent.model, kind === "effort" ? "high" : "default");
      }
      assert.equal((await switchOf(at))?.pending ?? null, null, "nothing waits");
    });

  // The order had the chat on its second account as the first was spent; the first has room again by the change. Another
  // account holds nothing of the chat: going to it would send the whole of it again.
  for (const asks of [false, true]) for (const [what, window, count] of /** @type {const} */ ([["inside the turn", 1_000_000, 1], ["by ending it", 200_000, 2]]))
    test(`another model on the Fallback order's second account, taken ${what}, Ask before a handoff ${asks ? "on" : "off"}: the account stays, and so it does for the next message`, async () => {
      const cfg = /** @type {any} */ (shim.app.config);
      const name = "one/opus[1m]";
      for (const u of cfg.upstreams) if (u.type === "acp") u.pricing.sonnet.contextTokens = window;
      cfg.experimental.askHandoff = asks;
      cfg.sessions.fallbackOrder = { ...cfg.sessions.fallbackOrder, goBack: false, rows: ["one", "two"].map((upstream) => ({ upstream, model: null })) };
      rmSync(gate(), { force: true });
      const word = `amber-${++n}`;
      read("one");
      const { id } = await (await shim.api("/api/sessions", { method: "POST", body: { cwd: project, model: "one/sonnet", preset: "plain", settings: { model: { effort: "low", fallbackOrder: true } } } })).json();
      const at = `/api/sessions/${encodeURIComponent(id)}`;
      const since = { one: given("one").length, two: given("two").length };
      const reply = (await shim.api(`${at}/turns`, { method: "POST", body: { content: `~steps ${word}`, stream: true } })).text();
      try {
        await until(() => given("two").some((p) => p.includes(word)), "the second account's turn");
        read();
        await shim.api(`${at}/settings`, { method: "PATCH", body: { patch: { model: { name } } } });
        const { pending } = await switchOf(at);
        assert.equal(pending.to.upstream, "two");
        if (asks) assert.equal((await shim.api(`${at}/switch`, { method: "POST", body: { when: "step", id: pending.id } })).status, 200);
      } finally {
        writeFileSync(gate(), "");
        await reply;
      }
      await until(() => turns(id).filter((/** @type {any} */ t) => t.finished).length === count && !shim.app.sessions.running().includes(id), "the chat at rest", { timeoutMs: 15_000 });
      assert.deepEqual(turns(id).at(-1).meta.accountChoice?.model, name);
      read();
      const next = await shim.api(`${at}/turns`, { method: "POST", body: { content: "and then", stream: false } });
      assert.equal(next.status, 200, await next.clone().text());
      const sent = lines(join(root, "two.jsonl")).slice(since.two).filter((p) => !p.text.startsWith("/"));
      assert.equal(new Set(sent.map((p) => p.sessionId)).size, 1, "one session");
      assert.deepEqual([sent.at(-1).model, sent.at(-1).text.includes("and then"), sent.at(-1).text.includes(word)], [name.slice(4), true, false]);
      assert.deepEqual(given("one").slice(since.one).filter((p) => !p.startsWith("/")), [], "the first account is asked nothing");
      for (const u of cfg.upstreams) if (u.type === "acp") u.pricing.sonnet.contextTokens = 200_000;
    });

  // (the review of 01-02: the login that served the turn, picked by name, read as another model; the first one picked
  // after it was taken for the login that served)
  test("the Fallback order's second account picked by name while it serves the turn changes nothing; the first one picked then is moved to", async () => {
    const cfg = /** @type {any} */ (shim.app.config);
    cfg.experimental.askHandoff = false;
    cfg.sessions.fallbackOrder = { ...cfg.sessions.fallbackOrder, goBack: false, rows: ["one", "two"].map((upstream) => ({ upstream, model: null })) };
    rmSync(gate(), { force: true });
    const word = `amber-${++n}`;
    read("one");
    const { id } = await (await shim.api("/api/sessions", { method: "POST", body: { cwd: project, model: "one/sonnet", preset: "plain", settings: { model: { effort: "low", fallbackOrder: true } } } })).json();
    const at = `/api/sessions/${encodeURIComponent(id)}`;
    const since = given("one").length;
    const pick = async (/** @type {string} */ name) => {
      await shim.api(`${at}/settings`, { method: "PATCH", body: { patch: { model: { name } } } });
      return (await switchOf(at)).pending ?? null;
    };
    const reply = (await shim.api(`${at}/turns`, { method: "POST", body: { content: `~steps ${word}`, stream: true } })).text();
    try {
      await until(() => given("two").some((p) => p.includes(word)), "the second account's turn");
      read();
      assert.equal(await pick("two/sonnet"), null);
      const moved = await pick("one/sonnet");
      assert.deepEqual([moved?.kind, moved?.to.upstream, moved?.follows], ["engine", "one", true]);
    } finally {
      writeFileSync(gate(), "");
      await reply;
    }
    await until(() => given("one").slice(since).some((p) => p.includes(word)) && !shim.app.sessions.running().includes(id), "the first account goes on", { timeoutMs: 15_000 });
  });

  // An agent not seen to keep what a cut turn did: the same agent goes on in a fresh session from Filament's copy.
  for (const asks of [false, true]) for (const [what, patch] of /** @type {const} */ ([["the effort", { effort: "high" }], ["the model", { name: "old/opus[1m]" }]]))
    test(`an agent that may lose a cut turn's work, ${what}, Ask before a handoff ${asks ? "on" : "off"}: it goes on in a fresh session from Filament's copy`, async () => {
      /** @type {any} */ (shim.app.config).experimental.askHandoff = asks;
      rmSync(gate(), { force: true });
      const word = `amber-${++n}`;
      const { id } = await (await shim.api("/api/sessions", { method: "POST", body: { cwd: project, model: "old/sonnet", preset: "plain", settings: { model: { effort: "low" } } } })).json();
      const at = `/api/sessions/${encodeURIComponent(id)}`;
      const since = given("old").length;
      const reply = (await shim.api(`${at}/turns`, { method: "POST", body: { content: `~steps ${word}`, stream: true } })).text();
      try {
        await until(() => given("old").some((p) => p.includes(word)), "the turn running");
        await shim.api(`${at}/settings`, { method: "PATCH", body: { patch: { model: patch } } });
        const { pending } = await switchOf(at);
        assert.deepEqual([pending.kind, pending.goesOn, pending.stays], ["engine", "fresh", null]);
        if (asks) assert.equal((await shim.api(`${at}/switch`, { method: "POST", body: { when: "step", id: pending.id } })).status, 200);
      } finally {
        writeFileSync(gate(), "");
        await reply;
      }
      await until(() => turns(id).filter((/** @type {any} */ t) => t.finished).length >= 2 && !shim.app.sessions.running().includes(id), "the chat at rest", { timeoutMs: 15_000 });
      const [first, next, ...more] = lines(join(root, "old.jsonl")).slice(since).filter((p) => p.text !== "/usage");
      assert.equal(more.length, 0);
      assert.notEqual(next.sessionId, first.sessionId);
      assert.ok(next.text.includes(SWITCHED_ON_LINE));
      assert.equal(next.text.split(word).length - 1, 1, `the person's message, once: ${next.text}`);
      assert.match(next.text, /step 1/, "what the cut turn did");
      assert.equal("effort" in patch ? next.config?.effort : next.model, "effort" in patch ? "high" : "opus[1m]");
    });
});
