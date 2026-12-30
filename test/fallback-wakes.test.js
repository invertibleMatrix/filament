// @ts-check
// A turn Filament starts by itself while nothing of the Fallback order can take one: what it was for stays owed, the
// page is told when it is tried again, and it goes as soon as a connection can.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { goalRoundOf } from "../src/core/goal-drive.js";
import { newGoal } from "../src/services/memory/goal.js";

/** Chats on an order of u1's "pick" then u0's "other", with "free" of u2 off the order. @param {import("node:test").TestContext} t */
async function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "filament-fallback-wakes-"));
  const ups = await Promise.all([0, 1, 2].map(() => fakeUpstream((call) => (call.body?.messages ? anthropicReply(goalRoundOf(call.body.messages.at(-1)) ? "Painted. [goal: done]" : "ok", { model: "x" }) : undefined))));
  const shim = await startApp({
    memory: true,
    overrides: { wakeAgainMs: [200] },
    configure(cfg) {
      cfg.upstreams = ups.map((up, i) => ({ id: "u" + i, name: "u" + i, type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }));
      cfg.routes = [{ match: "pick", upstream: "u1", upstreamModel: "pick" }, { match: "other", upstream: "u0", upstreamModel: "other" }, { match: "free", upstream: "u2", upstreamModel: "free" }];
      cfg.memory.autopilot = { enabled: false };
      cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      cfg.sessions.fallbackOrder = { rows: [{ upstream: "u0", model: "other" }], then: "next", goBack: false, paid: {} };
    },
  });
  t.after(async () => {
    await shim.stop();
    await Promise.all(ups.map((up) => up.close()));
    await removeDirs(root);
  });
  const { sessions, subagents, health, events, memory } = /** @type {any} */ (shim.app);
  const chat = async () => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "pick", preset: "plain" } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  /** @param {string} id @param {string} content */
  const send = async (id, content) => {
    const r = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, await r.text());
    await until(() => !sessions.running().includes(id), "the turn to finish");
  };
  /** @type {Map<string, number | null>} */
  const waits = new Map();
  t.after(events.subscribe("turns", (/** @type {any} */ e) => e.type === "wake-again" && void waits.set(e.chainId, e.wakeAgain?.at ?? null)));
  const [one, two] = [await chat(), await chat()];
  for (const id of [one, two]) await send(id, "begin");
  const soon = Date.now() + 3600_000, late = soon + 3600_000;
  health.noteWall("u1", { kind: "out", resets: late });
  health.noteWall("u0", { kind: "out", resets: soon });
  return {
    shim, sessions, health, memory, send, waits, one, two, soon,
    heard: () => ups.flatMap((up) => up.received).filter((c) => JSON.stringify(c.body?.messages ?? "").includes("A-REPORT")).length,
    report: (/** @type {string} */ id) => subagents.tell(id, { text: "[Filament: t3 is done, A-REPORT]", from: "", description: "the task graph", spends: [], wrote: false, wakes: true }),
    drive: (/** @type {string} */ id) => {
      memory.setGoal(id, { ...newGoal("Paint the shed", { now: Date.now() }), slice: "Paint the shed", status: "active", acceptedAt: Date.now() });
      return send(id, "/goal go");
    },
  };
}

// (fails before: yes — each was refused as if a turn held the chat, 40 times in 20 seconds, then dropped)
test("every connection of the order held: a wake and a goal's round wait for the soonest reset, and go once one is free", async (t) => {
  const { shim, sessions, health, memory, waits, one: woken, two: driven, soon, heard, report, drive } = await setup(t);
  report(woken);
  assert.ok(Math.abs(Number(await until(() => waits.get(woken) || null, "the wake to wait")) - soon) < 1000, "until the soonest reset");
  await drive(driven);
  assert.ok(Math.abs(Number(await until(() => waits.get(driven) || null, "the goal's round to wait")) - soon) < 1000, "until the soonest reset");
  assert.ok(sessions.goalOwed(driven), "the round is owed still");
  assert.equal(heard(), 0);
  const said = async () => (await (await shim.api(`/api/sessions/${woken}/transcript`)).json()).wakeAgain;
  assert.deepEqual(await said(), { at: waits.get(woken) }, "a page that opens the chat reads when it is tried again");
  health.liftWall("u0");
  await until(() => heard() === 1 || null, "the report to reach the agent");
  await until(() => memory.goalFor(driven)?.drive?.halted?.kind === "done" || null, "the goal's round to run");
  assert.deepEqual([waits.get(woken), waits.get(driven)], [null, null], "the page hears that neither waits");
  assert.equal(await said(), undefined);
});

// (fails before: yes — the chat read as at work while its round waited, the round of a goal held was still tried for,
// and a wake waited for the connections of the pick before)
test("a round that waits keeps no chat at work and goes with its goal; a wake that waits goes by the person's new pick", async (t) => {
  const { shim, sessions, waits, one: woken, two: driven, heard, report, drive } = await setup(t);
  await drive(driven);
  await until(() => waits.get(driven) || null, "the goal's round to wait");
  await until(() => !sessions.stretchesNow().some((/** @type {any} */ s) => s.chainId === driven) || null, "the chat to be at rest");
  await shim.api(`/api/sessions/${driven}/turns`, { method: "POST", body: { content: "/goal hold", stream: false } });
  await until(() => waits.get(driven) === null || null, "the round to be let go");
  assert.equal(sessions.goalOwed(driven), false);
  report(woken);
  await until(() => waits.get(woken) || null, "the wake to wait");
  assert.equal(heard(), 0);
  const picked = await shim.api(`/api/sessions/${woken}/settings`, { method: "PATCH", body: { patch: { model: { name: "free", fallbackOrder: false } } } });
  assert.equal(picked.status, 200, await picked.text());
  await until(() => heard() === 1 || null, "the report to reach the agent");
});
