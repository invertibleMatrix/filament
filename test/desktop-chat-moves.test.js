// @ts-check
// Continue on another machine, the desktop app's part (desktop/lib/chat-moves.js): the ticket opened there as this
// window's full device and handed to this computer's Filament, never to the page; a machine's row by the first access
// that has it, the window's or that Filament's; and what stands in the way said where neither has any. Against scripted
// machines, and once between two Filaments of their own, a chat going the whole way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { createChatMoves } from "../desktop/lib/chat-moves.js";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { scratchDir } from "./helpers/scratch.js";
import { startTwoMachines } from "./helpers/two-machines.js";
import { moveCalls } from "../src/ui/harness/lib/move-on.js";
import { gate, until } from "./helpers/wait.js";
import { MOVE_WIRE } from "../src/core/move-wire.js";

const PRINT = "AB".repeat(32);
const T = "0123456789abcdef0123456789abcdef";
const HOME = "https://192.0.2.9:20343", TAIL = "https://mac.example.ts.net";
/** @param {Record<string, any>} [o] @returns {any} */
const kept = (o = {}) => ({ id: "m-mac", name: "Mac mini", routes: [{ kind: "lan", url: HOME, fingerprint: PRINT }, { kind: "url", url: TAIL }], partition: "persist:machine-m-mac", addedAt: 0, ...o });
const FULL = { who: "device", device: { id: "d", scope: "full" }, machine: { id: "m-mac", name: "Mac mini" }, desk: ["move"] };
const CAPS = { cpu: { count: 10, load1: 0.5 }, memory: { freeBytes: 9, totalBytes: 16 } };

/**
 * The app's part over scripted Filaments: `there` answers as the window's device, `here` as this computer's own.
 * @param {{ machines?: any[], me?: any, there?: (method: string, path: string, body: any) => any, here?: (method: string, path: string, body: any) => any }} [o]
 */
const over = ({ machines = [kept()], me = FULL, there = () => null, here = () => null } = {}) => {
  /** @type {{ at: "here" | "there", method: string, path: string, body: any }[]} */
  const calls = [];
  const moves = createChatMoves({
    machines: () => machines,
    cookieOf: async () => "__Host-filament_device=tok",
    pick: async (m) => ({ route: m.routes[0], name: m.name, version: "1", tried: [] }),
    fetchOf: () => /** @type {any} */ (async (/** @type {string} */ u, /** @type {any} */ init) => {
      const path = new URL(u).pathname.slice(4);
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ at: "there", method: init.method, path, body });
      const [status, json] = (path === "/remote/me" ? [200, me] : null) ?? (await there(init.method, path, body)) ?? [404, { error: "no route" }];
      return new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
    }),
    here: async (path, { method = "GET", body } = {}) => {
      calls.push({ at: "here", method, path, body });
      const [status, json] = (path === "/remote/me" ? [200, { who: "local", machine: { id: "m-pc", name: "PC", more: 1 } }] : null) ?? (await here(method, path, body)) ?? [404, { error: "none", code: "UNPAIRED" }];
      return { status, json };
    },
  });
  return { call: moves.call, calls, at: (/** @type {string} */ where) => calls.filter((c) => c.at === where && c.path !== "/remote/me").map(({ at: _, ...c }) => c) };
};

test("the sheet: a ticket opened there as this window's device, handed to this computer's Filament with every way there; the page is told of neither", async () => {
  const o = over({
    there: (_m, path) => (path === "/moves/tickets" ? [200, { ticket: "secret", wire: MOVE_WIRE }] : null),
    here: (method, path) => (method === "POST" && path.startsWith("/moves") ? [200, { transfer: T, state: "look" }] : null),
  });
  const r = await o.call({ op: "look", machine: "m-mac", chat: "c1", transfer: T, folder: "/w", take: ["dist"], leave: [], branch: "work/claw", way: "beside" });
  assert.deepEqual(r, { ok: true, status: 200, json: { transfer: T, state: "look" } });
  assert.deepEqual(o.at("there"), [{ method: "POST", path: "/moves/tickets", body: { transfer: T, role: "landing", from: { id: "m-pc", name: "PC" } } }]);
  const way = { ways: [{ url: HOME, fingerprint: PRINT }, { url: TAIL }], ticket: "secret" };
  assert.deepEqual(o.at("here"), [{ method: "POST", path: "/moves", body: { chat: "c1", transfer: T, to: { id: "m-mac", name: "Mac mini" }, ...way, folder: "/w", take: ["dist"], leave: [], branch: "work/claw", way: "beside" } }]);
  for (const op of ["again", "cancel"]) {
    await o.call({ op, machine: "m-mac", transfer: T });
    assert.deepEqual(o.at("here").at(-1), { method: "POST", path: `/moves/${T}/${op}`, body: way });
  }
});

// (fails before: yes — the page's bridge passes named fields alone, and where the chat is to work there was none of them)
test("all the person chose on the sheet reaches this computer's Filament, through the page's bridge and the app", async () => {
  /** @type {any} */
  let page;
  const electron = { contextBridge: { exposeInMainWorld: (/** @type {string} */ _, /** @type {any} */ api) => void (page ??= api.move ? api : undefined) }, ipcRenderer: { on() {}, send() {}, sendSync() {}, invoke: async (/** @type {string} */ _, /** @type {any} */ q) => o.call(q) } };
  const o = over({ there: (_m, path) => (path === "/moves/tickets" ? [200, { ticket: "secret", wire: MOVE_WIRE }] : null), here: () => [200, { transfer: T, state: "look" }] });
  runInNewContext(readFileSync(new URL("../desktop/harness-preload.cjs", import.meta.url), "utf8"), { require: () => electron, process, window: { addEventListener() {} }, document: { addEventListener() {} }, console });
  const calls = moveCalls({ api: async () => assert.fail("not by the app"), bridge: page.move });
  const chose = { chat: "c1", transfer: T, folder: "/w", take: ["dist"], leave: ["x"], branch: "claw", way: /** @type {const} */ ("beside") };
  await calls.look({ machine: "m-mac", ...chose });
  await calls.here({ machine: "m-mac", ...chose });
  for (const { body } of o.at("here")) assert.deepEqual(Object.fromEntries(Object.keys(chose).map((k) => [k, body[k]])), chose);
  assert.equal(o.at("here").length, 2);
});

test("a chat that comes back here: the ticket is one for a line, for its sheet, its next try and its end alike", async () => {
  const o = over({
    there: (_m, path) => (path === "/moves/tickets" ? [200, { ticket: "secret", wire: MOVE_WIRE }] : null),
    here: (method, path) => (method === "POST" && path.startsWith("/moves") ? [200, { transfer: T, state: "look" }] : null),
  });
  const way = { ways: [{ url: HOME, fingerprint: PRINT }, { url: TAIL }], ticket: "secret" };
  assert.equal((await o.call({ op: "here", machine: "m-mac", chat: "c1", transfer: T, folder: "", take: [], leave: [], branch: "", way: "" })).ok, true);
  assert.deepEqual(o.at("here"), [{ method: "POST", path: "/moves/here", body: { chat: "c1", transfer: T, at: { id: "m-mac", name: "Mac mini" }, ...way, folder: "", take: [], leave: [], branch: "", way: "" } }]);
  for (const op of ["again", "cancel"]) {
    await o.call({ op, machine: "m-mac", transfer: T, comes: true });
    assert.deepEqual(o.at("here").at(-1), { method: "POST", path: `/moves/${T}/${op}`, body: way });
  }
  assert.deepEqual(o.at("there").map((c) => c.body.role), ["line", "line", "line"]);
});

test("where this window has no full access, this computer's Filament tries its own; where neither has any, what stands in the window's way is said", async () => {
  const view = { ...FULL, device: { id: "d", scope: "view" } };
  const ask = { op: "look", machine: "m-mac", chat: "c1", transfer: T };
  const by = over({ me: view, here: (m, path) => (m === "POST" && path === "/moves" ? [200, { state: "look" }] : null) });
  assert.equal((await by.call(ask)).ok, true);
  assert.deepEqual(by.at("here"), [{ method: "POST", path: "/moves", body: { chat: "c1", transfer: T, to: { id: "m-mac" }, folder: undefined, take: undefined, leave: undefined, branch: undefined, way: undefined } }]);
  assert.deepEqual(by.at("there"), [], "nothing is asked of it but who this window is there");
  for (const code of ["UNPAIRED", "ACCESS", "AWAY"]) {
    const r = await over({ me: view, here: () => [409, { error: "its own words", code }] }).call(ask);
    assert.match(String(r.words), /view-only: a full device brings a chat there/, code);
  }
  assert.equal((await over({ me: view, here: () => [409, { error: "This chat is at work", code: "BUSY" }] }).call(ask)).words, "This chat is at work");
  const old = await over({ me: { ...FULL, desk: [] } }).call(ask);
  assert.match(String(old.words), /runs an older Filament/);
});

test("a machine's row: names at once, none asked; then each by the first access that has it, a slow other never waited for", async () => {
  // A Filament with no GET /machine/load: what its caps say.
  const facts = { cpus: 10, load1: 0.5, busy: null, memFree: 9, memTotal: 16, diskFree: null, models: ["m-1"] };
  const there = (/** @type {string} */ _m, /** @type {string} */ path) => (path === "/machine/caps" ? [200, CAPS] : path === "/models" ? [200, { models: [{ id: "m-1" }] }] : null);
  const listed = over({ here: (_m, path) => (path === "/moves/places" ? [200, { machines: [{ id: "m-mac", name: "Mac" }, { id: "m-nas", name: "NAS" }] }] : null) });
  assert.deepEqual((await listed.call({ op: "places" })).json.machines, [{ id: "m-mac", name: "Mac mini" }, { id: "m-nas", name: "NAS" }]);
  assert.deepEqual(listed.at("there"), []);
  // This window has it, and this Filament's own word on it never comes.
  const slow = gate();
  const row = await over({ there, here: () => slow.promise }).call({ op: "place", machine: "m-mac" });
  slow.open();
  assert.deepEqual(row.json, { id: "m-mac", name: "Mac mini", answers: true, words: null, ...facts });
  // This Filament has it, by its agents' device; the machine wears the window's name for it.
  const far = { id: "m-mac", name: "Mac", answers: true, words: null, ...facts };
  const view = { ...FULL, device: { id: "d", scope: "view" } };
  assert.deepEqual((await over({ me: view, here: () => [200, far] }).call({ op: "place", machine: "m-mac" })).json, { ...far, name: "Mac mini" });
  // Neither has: the one that answers says why, the window's first.
  const no = (/** @type {any} */ o) => ({ ...far, words: "Filament's words", ...o });
  assert.match((await over({ me: view, here: () => [200, no({})] }).call({ op: "place", machine: "m-mac" })).json.words, /view-only/);
  const off = [kept({ off: true })];
  assert.equal((await over({ machines: off, here: () => [200, no({})] }).call({ op: "place", machine: "m-mac" })).json.words, "Filament's words");
  assert.match((await over({ machines: off, here: () => [200, no({ answers: false })] }).call({ op: "place", machine: "m-mac" })).json.words, /disconnected in this window/);
  assert.deepEqual([(await over().call({ op: "place", machine: "elsewhere" })).status], [404]);
});

test("nothing but its operations, on a move's own id", async () => {
  const o = over();
  for (const p of [null, { op: "go", machine: "m-mac", transfer: T }, { op: "cancel", machine: "m-mac", transfer: "../sessions" }, { op: "look", transfer: T }]) assert.equal((await o.call(p)).ok, false, JSON.stringify(p));
  assert.deepEqual(o.calls, []);
});

test("between two Filaments: the window's sign-in there is enough for a chat to go the whole way", async () => {
  const dir = scratchDir("desktop-move");
  const [mine, theirs] = [join(dir, "mine"), join(dir, "theirs")];
  for (const f of [mine, theirs]) mkdirSync(f);
  writeFileSync(join(mine, "level.txt"), "a level\n");
  const up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.memory.autopilot = { enabled: false };
    cfg.memory.capture = { ...cfg.memory.capture, learn: false };
  };
  const two = await startTwoMachines({ here: { memory: true, configure, overrides: { handover: { restMs: 50, againMs: [200] } } }, there: { memory: true, configure } });
  try {
    const { here, there, remote } = two;
    // The device is the window's alone: this computer's Filament keeps no way there.
    writeFileSync(join(here.dataDir, "remotes.json"), "{}");
    /** @param {string} path @param {{ method?: string, body?: any }} [init] */
    const ask = async (path, init) => {
      const r = await here.api(`/api${path}`, init);
      return { status: r.status, json: await r.json() };
    };
    const { id } = (await ask("/sessions", { method: "POST", body: { cwd: mine, model: "m-1", preset: "plain" } })).json;
    assert.equal((await ask(`/sessions/${id}/turns`, { method: "POST", body: { content: "a word", stream: false } })).status, 200);
    const moves = createChatMoves({
      machines: () => [kept({ id: there.machine.id, name: "Studio", routes: [{ kind: "lan", url: there.far, fingerprint: there.lan.fingerprint }] })],
      cookieOf: async () => `__Host-filament_device=${remote.token}`,
      here: ask,
    });
    const at = { machine: there.machine.id, transfer: T };
    const row = (await moves.call({ op: "place", ...at })).json;
    assert.deepEqual([row.name, row.words, row.cpus > 0], ["Studio", null, true]);
    const looked = await moves.call({ op: "look", ...at, chat: id, folder: join(theirs, "game"), take: [], leave: [] });
    assert.equal(looked.ok, true, looked.words);
    assert.doesNotMatch(JSON.stringify(looked), /ticket/);
    const get = async () => (await ask(`/moves/${T}`)).json;
    await until(async () => (await get()).state === "asked", "the sheet");
    assert.equal((await ask(`/moves/${T}/go`, { method: "POST", body: { print: (await get()).print } })).status, 200);
    await until(async () => (await get()).state === "done", "the chat there");
    assert.equal(readFileSync(join(theirs, "game", "level.txt"), "utf8"), "a level\n");
    assert.ok(existsSync(join(mine, "level.txt")), "a copy: the project here stays");
  } finally {
    await two.stop();
    await up.close();
  }
});
