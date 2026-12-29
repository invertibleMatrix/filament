// @ts-check
// A plan limit cuts a turn short with nobody there, and the Fallback order goes on by itself: on the order's next row,
// another model's too, whether or not the work so far can be checked; at the first reset where nothing has room.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";
import { removeDirs, until } from "./helpers/wait.js";
import { goalRoundOf } from "../src/core/goal-drive.js";
import { newGoal } from "../src/services/memory/goal.js";
import { tellLater } from "../src/adapters/tools/hands.js";

const FAKE = join(import.meta.dirname, "fixtures", "fake-codex-app-server.mjs");

/**
 * A chat on codex-one, whose order goes on on `rows`: "two", its other login, or "other", a model of a provider here.
 * @param {import("node:test").TestContext} t @param {{ rows: string[], order?: any, env?: any, askHandoff?: boolean, session?: any, reply?: () => any }} o
 */
async function setup(t, { rows, order, env, askHandoff = false, session, reply }) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "filament-goes-on-")));
  const project = join(root, "project");
  mkdirSync(project);
  const up = await fakeUpstream((call) => (call.body?.messages ? reply?.() ?? anthropicReply(goalRoundOf(call.body.messages.at(-1)) ? "Painted. [goal: done]" : "Went on.", { model: "x" }) : undefined));
  const start = (/** @type {string | undefined} */ dataDir) => startApp({
    memory: true,
    keep: true,
    dataDir,
    overrides: { wakeAgainMs: [200], registryFetch: async () => new Response(null, { status: 503 }) },
    configure(cfg) {
      cfg.upstreams = ["one", "two"].map((slug) => {
        const home = join(root, slug);
        mkdirSync(home, { recursive: true });
        writeFileSync(join(home, "fake-auth.json"), JSON.stringify({ email: slug + "@example.com" }));
        return { id: "codex-" + slug, name: "Codex · " + slug, type: "codex", enabled: true, acp: { account: slug, home, command: NODE, args: [FAKE], cwdDefault: project, permissions: "allow-all",
          env: { FAKE_CODEX_SIGNED_OUT: "home", FAKE_CODEX_VERSION: "0.177.1", FAKE_CODEX_SPENT: "0", FAKE_CODEX_FAIL_QUIET: "0", FAKE_CODEX_SEEN: join(root, slug + ".jsonl"), ...(slug === "one" && env) } } };
      });
      cfg.upstreams.push({ id: "api", type: "anthropic", name: "Other", enabled: true, baseUrl: up.url, apiKey: "s" });
      cfg.routes = [{ match: "codex-one/*", upstream: "codex-one", upstreamModel: "{1}" }, { match: "codex-two/*", upstream: "codex-two", upstreamModel: "{1}" }, { match: "other", upstream: "api", upstreamModel: "other" }];
      cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      cfg.experimental.askHandoff = askHandoff;
      cfg.memory.autopilot = { enabled: false };
      cfg.sessions.fallbackOrder = { ...cfg.sessions.fallbackOrder, goOn: true, then: "next", goBack: false, ...order,
        rows: rows.map((r) => (r === "other" ? { upstream: "api", model: "other" } : { upstream: "codex-" + r, model: null })) };
    },
  });
  let shim = await start(undefined);
  t.after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(root);
    await removeDirs(shim.dataDir);
  });
  const { sessions, memory, health, events, accounts } = /** @type {any} */ (shim.app);
  const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: project, model: "codex-one/gpt-6-astra", preset: "plain", ...(session && { settings: { model: session } }) } });
  assert.equal(made.status, 200, await made.clone().text());
  const id = String((await made.json()).id);
  await (await shim.api("/api/models?all=1&refresh=1")).text();
  /** @type {(number | null)[]} */
  const waits = [];
  t.after(events.subscribe("turns", (/** @type {any} */ e) => e.type === "wake-again" && e.chainId === id && void waits.push(e.wakeAgain?.at ?? null)));
  const turns = () => memory.archive.turnBodies(id);
  return {
    shim, sessions, memory, health, events, accounts, id, turns, waits,
    /** Filament stopped and started again on the same data, as an update or a restart of the machine does. */
    restart: async () => {
      const { dataDir } = shim;
      await shim.stop();
      shim = await start(dataDir);
      const app = /** @type {any} */ (shim.app);
      const all = () => app.memory.archive.turnBodies(id);
      return { turns: all, next: (/** @type {number} */ n) => until(() => (all().length > n && all().at(-1).finished ? all().at(-1) : null), `turn ${n + 1} after the restart`) };
    },
    /** @param {string} content @param {any} [more] */
    send: async (content, more) => (await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: true, runEvents: true, ...more } })).text(),
    /** The turn that took the chat after `n` turns, once it is over. @param {number} n */
    after: (n) => until(() => (!sessions.running().includes(id) && turns().length > n && turns().at(-1).finished ? turns().at(-1) : null), `turn ${n + 1}: ${JSON.stringify(turns().at(-1)?.meta.accountRecovery)}`),
    receipt: (at = 0) => turns()[at].meta.accountRecovery,
    asked: () => up.received.map((c) => c.body?.messages).filter(Boolean),
    prompts: (/** @type {string} */ slug) => { const file = join(root, slug + ".jsonl"); return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter((l) => JSON.parse(l).what === "prompt").length : 0; },
  };
}

for (const [what, script] of [["finished its calls", "~fail-tool"], ["left a command open", "~fail-open"], ["had only words", "~fail-spent"], ["had done nothing", "~fail"]])
  test("a turn that " + what + " goes on on the next model of the order", async (t) => {
    const { send, after, receipt, asked, id, shim, prompts } = await setup(t, { rows: ["other"] });
    assert.match(await send(script + " start marigold"), /usage limit/i);
    const next = await after(1);
    assert.equal(next.meta.by, "wake");
    assert.equal(next.model, "other");
    const said = JSON.stringify(asked().at(-1));
    assert.match(said, /start marigold/, "the message is in what the next model reads");
    assert.match(said, script === "~fail" ? /before any of it was done/ : /do not repeat what is done/);
    await until(() => receipt().state === "continued" || null, "the receipt");
    assert.deepEqual([receipt().from, receipt().to, receipt().turn], ["codex-one", "api", 2]);
    assert.equal(prompts("one"), 1);
    const row = (await (await shim.api(`/api/sessions/${id}/transcript?work=0`)).json()).turns;
    assert.equal(row[1].accountRecoveryOf, row[0].turnId);
  });

test("work that cannot be checked goes on on the other login of the same model", async (t) => {
  const { send, after, receipt, prompts } = await setup(t, { rows: ["two"] });
  await send("~fail-open start marigold");
  assert.equal((await after(1)).meta.accountChoice.upstream, "codex-two");
  await until(() => receipt().state === "continued" || null, "the receipt");
  assert.deepEqual([prompts("one"), prompts("two")], [1, 1]);
});

test("nothing has room: the chat waits for the first reset, then goes on by itself", async (t) => {
  const { send, after, health, waits, turns, receipt } = await setup(t, { rows: ["other"] });
  const soon = Date.now() + 3600_000;
  health.noteWall("api", { kind: "out", resets: soon });
  await send("~fail-tool start marigold");
  await until(() => waits.at(-1) || null, "the chat to wait");
  assert.equal(turns().length, 1);
  assert.deepEqual([receipt().state, receipt().goes], ["paused", true]);
  health.liftWall("api");
  assert.equal((await after(1)).model, "other");
});

test("Stop ends the wait", async (t) => {
  const { send, health, waits, turns, receipt, shim, id } = await setup(t, { rows: ["other"] });
  health.noteWall("api", { kind: "out", resets: Date.now() + 3600_000 });
  await send("~fail-tool start marigold");
  await until(() => waits.at(-1) || null, "the chat to wait");
  const stop = await shim.api(`/api/sessions/${id}/stop`, { method: "POST", body: {} });
  assert.ok(stop.status < 500, await stop.text());
  await until(() => waits.at(-1) === null || null, "the wait to end");
  health.liftWall("api");
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(turns().length, 1);
  assert.equal(receipt().goes, false);
});

test("a goal's round that a limit cuts goes on, and the goal with it", async (t) => {
  const { send, memory, id, turns } = await setup(t, { rows: ["other"], env: { FAKE_CODEX_FAIL_QUIET: "1" } });
  memory.setGoal(id, { ...newGoal("Paint the shed", { now: Date.now() }), slice: "Paint the shed", status: "active", acceptedAt: Date.now() });
  await send("/goal go");
  await until(() => memory.goalFor(id)?.drive?.halted?.kind === "done" || null, "the goal to be reached: " + JSON.stringify(turns().map((x) => [x.meta.by, x.model, x.meta.accountRecovery?.reason])));
});

for (const [what, order, why] of /** @type {const} */ ([["the order asks first", { then: "ask" }, null], ["going on is off", { goOn: false }, /turned off/]]))
  test("where " + what + " the cut turn waits for the person", async (t) => {
    const { send, turns, receipt, asked } = await setup(t, { rows: ["other"], order });
    await send("~fail-tool start marigold");
    await until(() => receipt()?.attempted || (why && why.test(receipt()?.reason)) || null, "the decision");
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(turns().length, 1);
    assert.equal(asked().length, 0);
  });

// (the review of 12-30, each below: fails before)
test("a turn held to reading does not go on in the chat's wider mode", async (t) => {
  const { send, turns, receipt } = await setup(t, { rows: ["other"] });
  await send("~fail-tool start marigold", { permissions: "read-only" });
  await until(() => receipt()?.reason || null, "the decision");
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(turns().length, 1);
  assert.match(receipt().reason, /less than the chat's own permissions/);
});

test("a turn that did nothing and waits for the person stays theirs to try again", async (t) => {
  const { send, turns, shim, id } = await setup(t, { rows: ["other"], askHandoff: true });
  await send("~fail start marigold");
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(turns().length, 1);
  assert.equal(turns()[0].meta.accountRecovery, undefined);
  const [row] = (await (await shim.api(`/api/sessions/${id}/transcript?work=0`)).json()).turns;
  assert.equal(row.accountRecovery, undefined, "the page offers Retry");
});

test("what the cut message carried is told once", async (t) => {
  const { send, after, asked, id } = await setup(t, { rows: ["other"] });
  tellLater({ session: id, agent: null }, { id: "bg_once", command: "npm test", code: 0, text: "[Filament: the tests ended green.]" }, { wake: false });
  await send("~fail start marigold");
  await after(1);
  assert.equal(JSON.stringify(asked().at(-1)).split("the tests ended green").length - 1, 1);
});

for (const [what, change, why] of /** @type {const} */ ([
  ["its order goes on by itself no more", async (/** @type {any} */ shim) => {
    const { order } = await (await shim.api("/api/fallback-order")).json();
    return shim.api("/api/fallback-order", { method: "PUT", body: { was: order, order: { ...order, goOn: false } } });
  }, /turned off/],
  ["the person picked another model", async (/** @type {any} */ shim, /** @type {string} */ id) => shim.api(`/api/sessions/${id}/settings`, { method: "PATCH", body: { patch: { model: { name: "other" } } } }), /model was changed/],
]))
  test("a chat that waits lets go as " + what, async (t) => {
    const { send, health, waits, turns, receipt, shim, id, sessions } = await setup(t, { rows: ["other"] });
    health.noteWall("api", { kind: "out", resets: Date.now() + 3600_000 });
    await send("~fail-tool start marigold");
    await until(() => waits.at(-1) || null, "the chat to wait");
    assert.equal(sessions.besideFacts(id).waits, true, "who waits for the chat's reply waits on");
    const r = await change(shim, id);
    assert.equal(r.status, 200, await r.clone().text());
    await until(() => waits.at(-1) === null || null, "the wait to end");
    assert.equal(receipt().goes, false);
    assert.match(receipt().reason, why);
    assert.equal(sessions.besideFacts(id).waits, false);
    health.liftWall("api");
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(turns().length, 1);
  });

test("from the cut to the turn that goes on, the chat is never read as over", async (t) => {
  const { send, after, events, sessions, id } = await setup(t, { rows: ["other"] });
  /** @type {boolean[]} */
  const over = [];
  const look = () => { const f = sessions.besideFacts(id); if (f.last?.failed) over.push(!f.busy && !f.waits); };
  for (const topic of ["turns", "compactions"]) t.after(events.subscribe(topic, look));
  await send("~fail-open start marigold");
  await after(1);
  assert.ok(over.length > 0);
  assert.equal(over.includes(true), false);
});

test("a chat that goes on on its other login is over once that turn is", async (t) => {
  const { send, after, sessions, id, receipt } = await setup(t, { rows: ["two"], order: { goOn: false }, session: { accountRecovery: true } });
  await send("~fail-read start marigold");
  assert.equal((await after(1)).meta.by, "recovery");
  await until(() => receipt().state === "continued" || null, "the receipt");
  assert.equal(sessions.besideFacts(id).waits, false);
});

test("nothing takes the turn: the cut turn says Filament gave up", async (t) => {
  const { send, receipt, sessions, id } = await setup(t, { rows: ["other"], reply: () => new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no" } }), { status: 400, headers: { "content-type": "application/json" } }) });
  await send("~fail-tool start marigold");
  await until(() => receipt()?.goes === false || null, "Filament to give up: " + JSON.stringify(receipt()), { timeoutMs: 20_000 });
  assert.match(receipt().reason, /tried again/);
  assert.equal(sessions.besideFacts(id).waits, false);
});

test("a chat that waits goes on after a restart, on the row that has room", async (t) => {
  const { send, health, accounts, waits, restart } = await setup(t, { rows: ["other"] });
  health.noteWall("api", { kind: "out", resets: Date.now() + 3600_000 });
  await send("~fail-tool start marigold");
  await until(() => waits.at(-1) || null, "the chat to wait");
  // Its own plan stays spent, as Filament keeps it on disk.
  const identity = accounts.view("codex-one").identity;
  accounts.report("codex-one", { source: "account/rateLimits/read", identity, credits: { has: false, unlimited: false, balance: null },
    windows: [{ id: "session", kind: "session", label: "Five hours", windowMins: 300, usedPercent: 100, status: "rejected", resetsAt: Date.now() + 3600_000 }] });
  const { next, turns } = await restart();
  assert.equal((await next(1)).meta.by, "wake");
  await until(() => turns()[0].meta.accountRecovery.state === "continued" || null, "the receipt");
});

test("a chat on a preset is weighed by the order it is about to move to", async (t) => {
  const { shim, id } = await setup(t, { rows: ["one"] });
  const call = async (/** @type {string} */ path, /** @type {string} */ method, /** @type {any} */ body) => {
    const r = await shim.api(path, { method, body });
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  const { presets: [late] } = await call("/api/fallback-order", "PUT", { was: [], presets: [{ name: "Late", rows: [{ upstream: "codex-two", model: null }], then: "next", goBack: true, goOn: true, paid: {} }] });
  await call(`/api/sessions/${id}/settings`, "PATCH", { patch: { model: { fallbackOrder: true, fallbackPreset: late.id } } });
  const rows = async (/** @type {any} */ more) => (await call("/api/account-priorities/codex/preview", "POST", { session: id, ...more })).rows.map((/** @type {any} */ r) => r.upstream);
  assert.ok((await rows({})).includes("codex-two"));
  assert.deepEqual(await rows({ preset: null }), ["codex-one"]);
});
