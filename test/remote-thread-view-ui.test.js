// @ts-check
import { test } from "node:test";
import { stubDocument } from "./helpers/dom-stub.js";
import { manageThreadViews, watchThread } from "../src/ui/harness/panes/thread-view.js";
import { mockTimers } from "./helpers/clock.js";
import { threadView } from "../src/ui/harness/lib/thread-view.js";
import assert from "node:assert/strict";
import { createApi, setViewOnly } from "../src/ui/lib/api.js";

const path = "/sessions/abcd1234/thread-view";
test("a view-only page can request just its own thread view, without taking a chat over", async (t) => {
  setViewOnly(true);
  t.after(() => setViewOnly(false));
  /** @type {any[]} */
  const calls = [];
  const api = createApi({ fetchImpl: async (url, init) => {
    calls.push([url, init?.method, init?.body]);
    return { ok: true, json: async () => ({ state: "pending" }) };
  } });
  const ask = { method: "POST", body: {}, take: false };
  for (const p of [path + "?before=4", path + "-read", "/thread-views/abcd1234", "/sessions/abcd1234/turns"])
    await assert.rejects(api(p, ask), /view-only/);
  for (const body of [{ viewer: "other" }, [], null])
    await assert.rejects(api(path, { ...ask, body }), /view-only/);
  await assert.rejects(api(path, { ...ask, take: true }), /view-only/);
  assert.equal((await api(path, ask)).state, "pending");
  assert.deepEqual(calls, [["/api" + path, "POST", "{}"]]);
});

const turn = (/** @type {number} */ n, answer = "Finished") => ({ n, user: "Build", answer });
const live = { state: "watching", busy: true, turns: [turn(8, "Starting")], older: 8, leftMs: 30000 };
const tick = () => new Promise((resolve) => setImmediate(() => resolve(null)));

test("only a press asks, history reads fresh pages and a lost connection retries reads alone", async (t) => {
  mockTimers(t.mock.timers, { apis: ["setTimeout", "Date"], now: 1000 });
  /** @type {any[]} */
  const calls = [], pages = [];
  const replies = [403, { state: "pending" }, live, 503, { ...live, turns: [turn(8)] },
    { ...live, turns: [turn(3)], older: null }, live, 403];
  const view = threadView({ id: "abcd1234", show: (p) => pages.push(p), api: async (url, opts) => {
    calls.push([url, opts?.method ?? "GET"]);
    assert.equal(opts?.take, false);
    const value = replies.shift();
    if (typeof value === "number") throw Object.assign(new Error(), { status: value });
    return value;
  } });
  await view.refresh();
  assert.deepEqual(pages.at(-1), { state: "lost" });
  await view.request();
  assert.equal(pages.at(-1).state, "pending");
  t.mock.timers.tick(2500);
  await tick();
  assert.deepEqual(pages.at(-1).turns, live.turns);
  t.mock.timers.tick(1000);
  await tick();
  assert.deepEqual(pages.at(-1), { state: "offline" });
  t.mock.timers.tick(1000);
  await tick();
  assert.deepEqual(pages.at(-1).turns, [turn(8)]);
  await view.older();
  assert.equal(calls.at(-1)[0], path + "?before=8");
  assert.deepEqual(pages.at(-1).turns, [turn(3)]);
  await view.newer();
  assert.equal(calls.at(-1)[0], path + "?before=9");
  assert.equal(pages.at(-1).history, true);
  replies.unshift(live);
  await view.latest();
  assert.equal(calls.at(-1)[0], path);
  assert.equal(pages.at(-1).history, false);
  await view.refresh();
  assert.deepEqual(pages.at(-1), { state: "lost" });
  t.mock.timers.tick(60000);
  assert.equal(calls.length, 9);
  assert.deepEqual(calls.filter(([, method]) => method !== "GET"), [[path, "POST"]]);
});

test("expiry clears words with a read in flight and neither that read nor a closed view can restore them", async (t) => {
  mockTimers(t.mock.timers, { apis: ["setTimeout", "Date"], now: 1000 });
  /** @type {any[]} */
  const pages = [];
  const late = Promise.withResolvers();
  let n = 0;
  const view = threadView({ id: "abcd1234", show: (p) => pages.push(p),
    api: async () => ++n === 1 ? { ...live, leftMs: 1800 } : n === 2 ? live : late.promise });
  await view.refresh();
  await view.refresh();
  assert.equal(pages.at(-1).expiresAt, 2800);
  t.mock.timers.tick(1000);
  assert.equal(n, 3);
  t.mock.timers.tick(800);
  assert.deepEqual(pages.at(-1), { state: "expired" });
  const rejoin = view.refresh();
  view.close();
  late.resolve(live);
  await rejoin;
  t.mock.timers.tick(60000);
  assert.equal(pages.length, 3);
  assert.equal(n, 4);
});

/** @param {import("node:test").TestContext} t */
function screen(t) {
  const { document, restore } = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const old = g.HTMLElement;
  g.HTMLElement = class {};
  t.after(() => { g.HTMLElement = old; restore(); });
  const body = /** @type {any} */ (document.body);
  return {
    body,
    press: (/** @type {string} */ label) => body.querySelectorAll("button").find((/** @type {any} */ b) => b.textContent === label).dispatch("click"),
  };
}

test("Watch shows plain read-only turns and stays open until a direct connection succeeds", async (t) => {
  const { body, press } = screen(t);
  const there = { machine: { id: "server", name: "Builder" }, chat: "build123" };
  /** @type {any[]} */
  const calls = [], opened = [];
  const sheet = watchThread(async (url, opts) => {
    calls.push([url, opts?.method ?? "GET"]);
    if (!opts?.method) throw Object.assign(new Error(), { status: 403 });
    return { ...live, asking: true, turns: [turn(8, "<button>Allow</button>")] };
  }, "Desktop", "abcd1234", there, (m, chat) => opened.push([m, chat]) === 2);
  t.after(() => sheet.close());
  await tick();
  assert.match(body.textContent, /Read only · Builder via Desktop/);
  press("Request view");
  await tick();
  assert.match(body.textContent, /Waiting for a decision on the host/);
  assert.equal(body.querySelector(".tv-reply").textContent, "<button>Allow</button>");
  assert.equal(body.querySelector(".tv-turns button"), null);
  assert.equal(body.querySelector("[data-writes]"), null);
  assert.equal(body.querySelector("textarea"), null);
  press("Open directly");
  await tick();
  assert.match(body.textContent, /Add a machine/);
  press("Open directly");
  await tick();
  assert.equal(body.querySelector(".zc-dialog"), null);
  assert.deepEqual(opened, [[there.machine, there.chat], [there.machine, there.chat]]);
  assert.deepEqual(calls, [[path, "GET"], [path, "POST"]]);
});

test("the host sees who asked and through which machine, and can allow, end or deny a view", async (t) => {
  const { body, press } = screen(t);
  const request = { id: "one", title: "Compile", name: "Laptop", viewer: "viewer-id", from: "Desktop", via: "desk-id", chat: "build123", state: "pending", expiresAt: 60000 };
  const views = [request, { ...request, id: "two", name: "Tablet" }];
  /** @type {any[]} */
  const changes = [];
  const sheet = manageThreadViews(async (url, opts) => {
    if (url === "/thread-views") return { views };
    changes.push([url, opts?.method, opts?.body]);
    if (opts?.method === "POST") request.state = "active";
    else views.shift();
    return { ok: true };
  });
  t.after(() => sheet.close());
  await tick();
  assert.match(body.textContent, /Laptop \(viewer-id\).*Desktop \(desk-id\)/);
  press("Allow 15 minutes");
  await tick();
  press("End view");
  await tick();
  press("Deny");
  await tick();
  assert.match(body.textContent, /No pending or active views/);
  assert.deepEqual(changes, [["/thread-views/one", "POST", {}], ["/thread-views/one", "DELETE", {}], ["/thread-views/two", "DELETE", {}]]);
});

test("Newer restores the page that preceded Older even if another turn arrived", async (t) => {
  /** @type {any} */
  let page;
  let newest = 24;
  const view = threadView({ id: "abcd1234", show: (p) => { page = p; }, api: async (url) => {
    const before = Number(url.split("?before=")[1]) || newest + 1;
    const turns = Array.from({ length: 12 }, (_, i) => turn(before - 12 + i));
    return { ...live, before, turns, older: before > 13 ? before - 12 : null };
  } });
  t.after(() => view.close());
  await view.refresh();
  assert.equal(page.turns[0].n, 13);
  await view.older();
  assert.equal(page.turns.at(-1).n, 12);
  newest++;
  await view.newer();
  assert.equal(page.turns[0].n, 13);
  assert.equal(page.history, true);
  assert.equal(page.newer, false);
  await view.latest();
  assert.equal(page.turns.at(-1).n, 25);
  assert.equal(page.history, false);
});

test("a busy background task still says Working between turns", async (t) => {
  const { body } = screen(t);
  const sheet = watchThread(async () => ({ ...live, busy: false, goesOn: true }), "Desktop", "abcd1234",
    { machine: { id: "server", name: "Builder" }, chat: "build123" }, null);
  t.after(() => sheet.close());
  await tick();
  assert.match(body.textContent, /Working/);
});

test("a pending decision disables the other actions and a desktop refusal explains how to approve", async (t) => {
  const { body, press } = screen(t);
  const decision = Promise.withResolvers();
  const sheet = manageThreadViews(async (url) => {
    if (url !== "/thread-views") return decision.promise;
    return { views: ["one", "two"].map((id) => ({ id, chat: "build123", title: "Build", state: "pending", expiresAt: 60000 })) };
  });
  t.after(() => sheet.close());
  await tick();
  press("Allow 15 minutes");
  const buttons = () => body.querySelectorAll(".tv-actions button");
  const disabled = buttons().map((/** @type {any} */ b) => b.disabled);
  decision.reject(Object.assign(new Error("Approve this in the desktop app."), { status: 403, body: { press: true } }));
  await tick();
  assert.deepEqual(disabled, [true, true, true, true]);
  assert.match(body.textContent, /Approve this in the desktop app/);
  assert.ok(buttons().every((/** @type {any} */ b) => !b.disabled));
});
