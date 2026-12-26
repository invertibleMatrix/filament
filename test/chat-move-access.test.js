// @ts-check
// Who may send a chat to another machine (app/move-places.js, http/admin/move.js): full access there is enough, and
// nobody there is asked; without it nothing is sent, and the machine is listed with what is missing. No agent starts a
// move, on either side, and access taken back ends what is under way.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { scratchDir } from "./helpers/scratch.js";
import { keptForAgents, startMachine } from "./helpers/two-machines.js";
import { pressClass } from "../src/http/admin/press.js";
import { answering } from "../src/services/machines/facts.js";
import { createMachines } from "../src/services/machines/index.js";
import { until } from "./helpers/wait.js";

describe("who may send a chat to another machine", () => {
  /** @type {any} */ let here;
  /** @type {any} */ let there;
  /** @type {any} */ let up;
  let mine = "", theirs = "";
  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = ["m-*", "named-1"].map((match) => ({ match, upstream: "m", upstreamModel: "{model}", enabled: true }));
    cfg.memory.autopilot = { enabled: false };
    cfg.memory.capture = { ...cfg.memory.capture, learn: false };
  };
  /** @param {any} m @param {string} method @param {string} path @param {any} [body] */
  const call = async (m, method, path, body) => {
    const r = await m.api(path, { method, ...(body === undefined ? {} : { body }) });
    return { status: r.status, body: await r.json() };
  };
  const nextId = (() => {
    let n = 0;
    return () => (++n).toString(16).padStart(32, "0");
  })();
  const chat = async (/** @type {string} */ name) => {
    const folder = join(mine, name);
    mkdirSync(folder);
    writeFileSync(join(folder, "level.txt"), `${name}\n`);
    const { id } = (await call(here, "POST", "/api/sessions", { cwd: folder, model: "m-1", preset: "plain" })).body;
    assert.equal((await call(here, "POST", `/api/sessions/${id}/turns`, { content: `a word about ${name}`, stream: false })).status, 200);
    return String(id);
  };
  const grant = (/** @type {any} */ grants) => call(there, "PATCH", `/api/remote/devices/${there.agents}`, { grants });
  const place = async () => (await call(here, "GET", `/api/moves/places/${there.machine.id}`)).body;
  before(async () => {
    const dir = scratchDir("move-access");
    [mine, theirs] = [join(dir, "mine"), join(dir, "theirs")];
    for (const f of [mine, theirs]) mkdirSync(f);
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
    here = await startMachine({ name: "Laptop", memory: true, configure, overrides: { handover: { restMs: 50, againMs: [200] } } });
    there = await keptForAgents(here, { there: { memory: true, configure } });
    // The agents' device alone is kept here: the person's own is the app's, which keeps it itself.
    const file = join(here.dataDir, "remotes.json");
    const kept = JSON.parse(readFileSync(file, "utf8"));
    const list = Object.keys(kept).find((k) => Array.isArray(kept[k])) ?? "";
    kept[list] = kept[list].filter((/** @type {any} */ m) => m.device.scope === "agent");
    assert.equal(kept[list].length, 1);
    writeFileSync(file, JSON.stringify(kept));
  });
  after(async () => {
    await there?.stop();
    await here?.stop();
    await up?.close();
  });

  test("without full access the machine is listed with what is missing, and nothing is sent", async () => {
    assert.deepEqual((await call(here, "GET", "/api/moves/places")).body, { machines: [there.machine] });
    const p = await place();
    assert.deepEqual([p.name, p.answers, p.cpus], ["Workstation", true, null]);
    assert.match(p.words, /Workstation gives this machine no full access: .*Full control/);
    const id = await chat("Crab");
    const r = await call(here, "POST", "/api/moves", { chat: id, transfer: nextId(), to: { id: there.machine.id }, folder: join(theirs, "Crab") });
    assert.deepEqual([r.status, r.body.code], [409, "ACCESS"]);
    assert.match(r.body.error, /no full access/);
    assert.deepEqual((await call(here, "GET", "/api/moves")).body.moves, []);
    // Its agents' own way there is refused as well, and so is a start of a move by it.
    const c = await createMachines({ dataDir: here.dataDir }).clientOf(there.machine.id, { agents: true });
    await assert.rejects(c.post("/moves/tickets", { transfer: nextId(), role: "landing" }), /switch on Full control/);
    await grant({ full: true });
    await assert.rejects(c.post("/moves", { chat: id, transfer: nextId(), to: { id: here.machine.id } }), /more than that/);
    await grant({ full: false });
    assert.equal((await call(here, "POST", "/api/moves", { chat: id, transfer: nextId(), to: { id: "no-such-machine" } })).status, 404);
  });

  test("with full access the press here is enough: this Filament opens the way in itself, and nobody there is asked", async () => {
    await grant({ full: true });
    const p = await place();
    assert.deepEqual([p.words, p.cpus > 0, p.memTotal > 0], [null, true, true]);
    assert.deepEqual(p.models, answering((await call(there, "GET", "/api/models")).body).map((m) => m.id));
    assert.ok(p.models.includes("named-1"), JSON.stringify(p.models));
    const id = await chat("Whale");
    const transfer = nextId();
    const get = async () => (await call(here, "GET", `/api/moves/${transfer}`)).body;
    assert.equal((await call(here, "POST", "/api/moves", { chat: id, transfer, to: { id: there.machine.id }, folder: join(theirs, "Whale") })).status, 200);
    await until(async () => (await get()).state === "asked", "the sheet");
    const sheet = await get();
    assert.deepEqual([sheet.to, sheet.sheet.blockers], [{ id: there.machine.id, name: "Workstation" }, []]);
    assert.equal((await call(here, "POST", `/api/moves/${transfer}/go`, { print: sheet.print })).status, 200);
    await until(async () => (await get()).state === "done", "the chat there");
    assert.equal(readFileSync(join(theirs, "Whale", "level.txt"), "utf8"), "Whale\n");
    // Its ticket says once more that it opened, however late, and begins nothing.
    await until(() => there.app.moves.tickets.get(transfer)?.over === "open", "its ticket ends with it");
    const says = async (/** @type {string} */ op) => (await there.app.moves.answer(/** @type {any} */ (there.app.moves.tickets.get(transfer)), { op, n: Date.now() * 2 }, new Uint8Array())).head;
    assert.deepEqual([(await says("open")).open, (await says("land")).code, (await says("lacks")).code], [true, "OPEN", "OPEN"]);
    assert.equal((await call(there, "POST", `/api/sessions/${id}/turns`, { content: "a word there", stream: false })).status, 200);
    assert.equal((await call(here, "POST", `/api/sessions/${id}/turns`, { content: "a word here", stream: false })).status, 410);
  });

  // (fails before: yes — no fence stood there: an agents' device reads its own chats alone, and could have taken any)
  test("asked for from here by its agents' device: a chat that left here comes back, one of that machine's own does not", async () => {
    await grant({ full: true });
    const id = await chat("Seal");
    const ends = async (/** @type {string} */ transfer) => until(async () => { const r = await call(here, "GET", `/api/moves/${transfer}`); return r.status === 404 || r.body.state === "done"; }, "the move's end", { timeoutMs: 30_000 });
    const out = nextId();
    await call(here, "POST", "/api/moves", { chat: id, transfer: out, to: { id: there.machine.id }, folder: join(theirs, "Seal") });
    await until(async () => (await call(here, "GET", `/api/moves/${out}`)).body.state === "asked", "the sheet");
    await call(here, "POST", `/api/moves/${out}/go`, { print: (await call(here, "GET", `/api/moves/${out}`)).body.print });
    await ends(out);
    const at = { id: there.machine.id };
    const asks = (/** @type {string} */ c, /** @type {string} */ transfer) => call(here, "POST", "/api/moves/here", { chat: c, transfer, at });
    await until(() => !existsSync(join(there.dataDir, "moves", out)), "what was kept of it gone");
    const home = nextId();
    const asked = await asks(id, home);
    assert.deepEqual([asked.status, asked.body.of], [200, { id: there.machine.id, name: "Workstation" }], JSON.stringify(asked.body));
    assert.equal((await call(here, "POST", `/api/moves/${home}/cancel`, {})).status, 200);
    const folder = join(theirs, "Own");
    mkdirSync(folder);
    const own = (await call(there, "POST", "/api/sessions", { cwd: folder, model: "m-1", preset: "plain" })).body.id;
    assert.equal((await call(there, "POST", `/api/sessions/${own}/turns`, { content: "that machine's own", stream: false })).status, 200);
    const r = await asks(own, nextId());
    assert.deepEqual([r.status, r.body.code], [403, "ACCESS"], JSON.stringify(r.body));
    assert.match(r.body.error, /reaches this machine as its agents' device/);
    // Nor one that came there from a third machine, whatever name the caller goes by: its pairing says which it is.
    // (fails before: yes — the caller's own word was taken for it)
    const paired = (await call(there, "GET", "/api/remote/devices")).body.devices;
    const app = paired.find((/** @type {any} */ d) => d.id === paired.find((/** @type {any} */ x) => x.id === there.agents).of);
    assert.equal(app.machine, here.machine.id.toLowerCase(), "the command line's claim says its machine's id");
    there.app.chatOwners.take({ transfer: nextId(), epoch: 1, chats: [own], from: { id: "third", name: "Third" } });
    const begins = async (/** @type {string} */ as) => (await there.app.moveSteps.line.begin({ transfer: nextId(), role: "line", device: there.agents, from: { id: as, name: "Laptop" }, hashes: [], at: 0, usedAt: 0 }, { chat: own }, new Uint8Array())).refused?.status;
    assert.deepEqual([await begins("third"), await begins(here.machine.id)], [403, 403]);
    // Let in by its machine's key, as one of the person's machines is, its device was minted by none: it asks for its own
    // chats alone as well, and renews what this machine's window began.
    // (fails before: yes — which machine it was read off the device that minted it, so it was refused every chat)
    const known = there.app.devices.mintMember("mark", { machine: here.machine.id, from: "Laptop", grants: { agents: true, codingAgents: true } });
    assert.ok(known.ok);
    there.app.devices.grant(known.device.id, { full: true });
    const asksAs = async (/** @type {string} */ c, /** @type {string} */ as) => (await there.app.moveSteps.line.begin({ transfer: nextId(), role: "line", device: known.device.id, from: { id: as, name: "Laptop" }, hashes: [], at: 0, usedAt: 0 }, { chat: c }, new Uint8Array())).refused?.status;
    assert.deepEqual([await asksAs(own, here.machine.id), await asksAs(id, "third"), await asksAs(id, here.machine.id)], [403, 403, undefined]);
    const window = there.app.devices.claim(there.app.devices.startPairing({ member: "mark" }).code, { name: "Laptop's app", machine: here.machine.id, letIn: () => true });
    assert.ok(window.ok);
    const [renewed, others] = [nextId(), nextId()];
    const mint = (/** @type {string} */ device, transfer = renewed) => there.app.moves.tickets.mint({ transfer, role: "line", device, from: { id: here.machine.id, name: "Laptop" } });
    mint(window.device.id);
    assert.ok(mint(known.device.id), "a window's own transfer goes on by its machine's agents' device");
    assert.ok(mint(app.id), "and by the window paired by a code before");
    const third = there.app.devices.claim(there.app.devices.startPairing().code, { name: "Third's app", machine: "33333333-3333-4333-8333-333333333333" });
    assert.ok(third.ok);
    mint(third.device.id, others);
    assert.throws(() => mint(known.device.id, others), /another's/);
  });

  test("the ticket of a move goes to no address a cancel names: one goes with a ticket for it, and is a press", async () => {
    await grant({ full: true });
    /** @type {string[]} */
    const heard = [];
    const s = http.createServer((req, res) => (heard.push(String(req.headers.authorization)), res.end()));
    await new Promise((r) => s.listen(0, "127.0.0.1", () => r(null)));
    try {
      const id = await chat("Otter");
      const transfer = nextId();
      assert.equal((await call(here, "POST", "/api/moves", { chat: id, transfer, to: { id: there.machine.id }, folder: join(theirs, "Otter") })).status, 200);
      const get = async () => (await call(here, "GET", `/api/moves/${transfer}`)).body;
      await until(async () => (await get()).state === "asked", "the sheet");
      const url = `http://127.0.0.1:${/** @type {any} */ (s.address()).port}`;
      assert.equal((await call(here, "POST", `/api/moves/${transfer}/cancel`, { ways: [{ url }] })).status, 200);
      await until(() => !existsSync(join(here.dataDir, "moves", transfer)), "what was kept of it gone");
      assert.deepEqual(heard, []);
    } finally {
      await new Promise((r) => s.close(r));
    }
    const cancel = /** @type {any} */ (pressClass("POST /moves/:transfer/cancel"));
    assert.deepEqual([{}, { ways: [] }, { ticket: "t" }].map((b) => cancel.when(b, {})), [false, true, true]);
  });

  test("full access taken back ends the ticket opened by it; given again, a new one is opened and the move ends", async () => {
    await grant({ full: true });
    const id = await chat("Squid");
    const transfer = nextId();
    const get = async () => (await call(here, "GET", `/api/moves/${transfer}`)).body;
    assert.equal((await call(here, "POST", "/api/moves", { chat: id, transfer, to: { id: there.machine.id }, folder: join(theirs, "Squid") })).status, 200);
    await until(async () => (await get()).state === "asked", "the sheet");
    await grant({ full: false });
    const { print } = await get();
    const went = await call(here, "POST", `/api/moves/${transfer}/go`, { print });
    assert.notEqual(went.status, 200, JSON.stringify(went.body));
    assert.equal((await call(here, "POST", `/api/sessions/${id}/turns`, { content: "still here", stream: false })).status, 200);
    await grant({ full: true });
    assert.equal((await call(here, "POST", "/api/moves", { chat: id, transfer, to: { id: there.machine.id }, folder: join(theirs, "Squid") })).status, 200);
    await until(async () => (await get()).state === "asked", "the sheet anew");
    assert.equal((await call(here, "POST", `/api/moves/${transfer}/go`, { print: (await get()).print })).status, 200);
    await until(async () => (await get()).state === "done", "the chat there");
  });

  test("what came of a move that failed is taken away there by a ticket opened anew, where the one it had lapsed", async () => {
    await grant({ full: true });
    const id = await chat("Shrimp");
    const transfer = nextId();
    const get = async () => (await call(here, "GET", `/api/moves/${transfer}`)).body;
    const steps = there.app.moveSteps.landing;
    const { ready } = steps;
    steps.ready = async () => { throw Object.assign(new Error("the drive said no"), { code: "NO" }); };
    try {
      assert.equal((await call(here, "POST", "/api/moves", { chat: id, transfer, to: { id: there.machine.id }, folder: join(theirs, "Shrimp") })).status, 200);
      await until(async () => (await get()).state === "asked", "the sheet");
      await call(here, "POST", `/api/moves/${transfer}/go`, { print: (await get()).print });
      await until(async () => (await get()).state === "failed", "that it failed");
    } finally {
      steps.ready = ready;
    }
    const left = () => readdirSync(theirs).filter((f) => f.includes("Shrimp"));
    assert.equal(left().length, 1);
    await grant({ full: false });
    await grant({ full: true });
    assert.equal(there.app.moves.tickets.get(transfer), null);
    assert.equal((await call(here, "POST", `/api/moves/${transfer}/cancel`)).status, 200);
    await until(async () => (await call(here, "GET", `/api/moves/${transfer}`)).status === 404, "that all of it went");
    assert.deepEqual(left(), []);
  });
});
