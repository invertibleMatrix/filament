// The wire between two Filaments a project is copied over (http/admin/move.js, services/move): one ticket for one copy,
// raw frames, a process of its own on each side; and who is let in.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { request } from "node:https";
import { join } from "node:path";
import { connect } from "node:tls";
import { FRAME_MOST, MOVE_WIRE, UNIT_BYTES, asHeard, frameOf, frameReader, isWirePath, linkStays, nameTrouble, readFrame } from "../src/core/move-wire.js";
import { keyPrintOf } from "../src/core/x509.js";
import { KEY_PINS_FILE } from "../src/services/machines/key-pins.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { farEnd } from "../src/services/move/far-side.js";
import { createTickets, TICKET_DAYS } from "../src/services/move/tickets.js";
import { startTwoMachines } from "./helpers/two-machines.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

/** @type {Awaited<ReturnType<typeof startTwoMachines>>} */
let two;
before(async () => {
  two = await startTwoMachines();
});
after(() => two?.stop());

const id = () => randomBytes(16).toString("hex");
const json = { "content-type": "application/json" };
/** A ticket for a transfer, asked by the paired device. @param {any} body @param {(path: string, init?: any) => Promise<Response>} [ask] */
const opens = async (body, ask = two.ask) => {
  const r = await ask("/api/moves/tickets", { method: "POST", headers: json, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
/** A frame sent to a copy's address over the network, with these headers alone. @param {string} transfer @param {Uint8Array | null} body @param {Record<string, string>} headers */
const raw = (transfer, body, headers) =>
  new Promise((/** @type {(v: { status: number, body: Buffer }) => void} */ done, fail) => {
    const u = new URL(two.there.far);
    const r = request({ host: u.hostname, port: u.port, path: `/api/moves/wire/${transfer}`, method: "POST", rejectUnauthorized: false, headers: { ...(body ? { "content-length": String(body.length) } : {}), ...headers } }, (res) => {
      /** @type {Buffer[]} */
      const parts = [];
      res.on("data", (c) => parts.push(c)).on("end", () => done({ status: Number(res.statusCode), body: Buffer.concat(parts) }));
    });
    r.on("error", fail);
    r.end(body ?? undefined);
  });
const way = () => [{ url: two.there.far, fingerprint: two.there.lan.fingerprint }];
const hash = (/** @type {Uint8Array} */ b) => createHash("sha256").update(b).digest("hex");
/** The other machine's side of a copy opened there, as its Filament does. @param {string} transfer @param {string} to */
const landsIn = (transfer, to) => two.there.app.moves.copiers.open(transfer, { role: "landing", what: { roots: { project: { at: to, final: to } } } });

test("a frame is read as it was written, whatever pieces it comes in", () => {
  const body = randomBytes(70_000);
  const one = frameOf({ op: "put", a: "ü" }, body);
  assert.deepEqual(readFrame(one)?.head, { op: "put", a: "ü" });
  assert.equal(Buffer.compare(/** @type {any} */ (readFrame(one)).body, body), 0);
  assert.equal(readFrame(one.subarray(0, one.length - 1)), null);
  assert.equal(readFrame(Buffer.from("no frame at all")), null);
  /** @type {any[]} */
  const got = [];
  const read = frameReader((head, b) => got.push([head, Buffer.from(b)]));
  const all = Buffer.concat([one, frameOf({ n: 2 }), one]);
  for (let i = 0; i < all.length; ) {
    const n = 1 + (i % 997);
    read(all.subarray(i, i + n));
    i += n;
  }
  assert.deepEqual(got.map((g) => g[0]), [{ op: "put", a: "ü" }, { n: 2 }, { op: "put", a: "ü" }]);
  assert.equal(Buffer.compare(got[2][1], body), 0);
  const long = Buffer.alloc(8);
  long.writeUInt32LE(4, 0);
  long.writeUInt32LE(FRAME_MOST, 4);
  assert.throws(() => frameReader(() => {})(long), /no frame of a move/);
});

test("a path names one place under its root, and a name a system cannot hold is said", () => {
  for (const p of ["project/a", "project/a b/ü.txt", "chat-1/x"]) assert.ok(isWirePath(p), p);
  for (const p of ["", "project", "project/", "/a", "project//a", "project/../a", "project/./a", "project/a\0b", "../a", "Project/a", 5]) assert.ok(!isWirePath(p), String(p));
  assert.match(nameTrouble("a:b", "win32"), /holds :/);
  assert.match(nameTrouble("aux.txt", "win32"), /device/);
  assert.match(nameTrouble("end.", "win32"), /dot/);
  assert.equal(nameTrouble("a:b", "darwin"), "");
  assert.equal(nameTrouble("auxiliary", "win32"), "");
  assert.ok(linkStays("project/a/b", "../c"));
  assert.ok(!linkStays("project/a/b", "../../c"));
  assert.ok(!linkStays("project/a", "/etc/passwd"));
  assert.ok(!linkStays("project/a", "C:/x"));
});

test("what another machine says for a person to read is plain, of one line and has an end", () => {
  assert.deepEqual(asHeard({ folder: "H:\\Game", free: 5, there: { ok: true, no: null }, files: [{ name: "a" }] }), { folder: "H:\\Game", free: 5, there: { ok: true, no: null }, files: [{ name: "a" }] });
  assert.deepEqual([asHeard("a\n\nb\u2028c"), asHeard("x".repeat(9000)).length, asHeard(Array(9000).fill(1)).length, asHeard(() => 1), asHeard(undefined)], ["a b c", 4096, 2000, null, null]);
  /** @type {any} */
  let deep = "end";
  for (let i = 0; i < 50; i++) deep = { deep };
  assert.ok(JSON.stringify(asHeard(deep)).length < 100);
  assert.equal(/** @type {any} */ (asHeard(JSON.parse('{"__proto__":{"sly":1}}'))).sly, undefined);
});

test("a project goes from one machine to the other over its ticket, byte for byte", async () => {
  const from = scratchDir("move-from");
  const to = join(scratchDir("move-to"), "Game");
  mkdirSync(join(from, "Assets/Models"), { recursive: true });
  const big = randomBytes(5 * UNIT_BYTES + 77);
  writeFileSync(join(from, "Assets/Models/tree.fbx"), big);
  for (let i = 0; i < 700; i++) writeFileSync(join(from, `Assets/${i}.meta`), `guid: ${i}\n`.repeat(i % 9));
  const transfer = id();
  const t = await opens({ transfer, role: "landing", from: { id: two.here.machine.id, name: "Laptop" } });
  assert.equal(t.status, 200);
  assert.equal(t.wire, MOVE_WIRE);
  assert.equal(t.machine.id, two.there.machine.id);
  assert.equal(t.platform, process.platform);
  await landsIn(transfer, to);
  const mine = two.here.app.moves.copiers;
  await mine.open(transfer, { role: "source", what: { roots: [{ key: "project", path: from }] } });
  /** @type {string[]} */
  const phases = [];
  const out = await mine.run(transfer, { ways: way(), machine: two.there.machine.id, ticket: t.ticket }, { onProgress: (p) => phases.push(p.phase) });
  assert.equal(out.settled, true);
  assert.equal(out.files, 701);
  assert.equal(hash(readFileSync(join(to, "Assets/Models/tree.fbx"))), hash(big));
  assert.equal(readFileSync(join(to, "Assets/8.meta"), "utf8"), "guid: 8\n".repeat(8));
  assert.ok(phases.includes("send"));
  // The other way: this machine asks for what is there, by the same calls.
  const back = join(scratchDir("move-back"), "Game");
  const again = id();
  const t2 = await opens({ transfer: again, role: "source", from: { id: "", name: "Laptop" } });
  await two.there.app.moves.copiers.open(again, { role: "source", what: { roots: [{ key: "project", path: to }] } });
  await mine.open(again, { role: "landing", what: { roots: { project: { at: back, final: back } } } });
  const got = await mine.run(again, { ways: way(), ticket: t2.ticket });
  assert.equal(got.settled, true);
  assert.equal(got.digest, out.digest);
  assert.equal(hash(readFileSync(join(back, "Assets/Models/tree.fbx"))), hash(big));
  // Both let go: their journals go, what was copied stays.
  for (const c of [mine, two.there.app.moves.copiers]) for (const x of [transfer, again]) await c.drop(x);
  assert.ok(!existsSync(mine.folderOf(transfer)));
  assert.ok(existsSync(join(to, "Assets/8.meta")));
});

test("a process that ends on either side is started again, and the copy goes on", async () => {
  const from = scratchDir("move-from");
  const to = join(scratchDir("move-to"), "Game");
  for (let i = 0; i < 40; i++) writeFileSync(join(from, `${i}.bin`), randomBytes(2 * UNIT_BYTES));
  const transfer = id();
  const t = await opens({ transfer, role: "landing", from: { id: "", name: "Laptop" } });
  await landsIn(transfer, to);
  const mine = two.here.app.moves.copiers;
  await mine.open(transfer, { role: "source", what: { roots: [{ key: "project", path: from }] } });
  // The other side's process killed as the copy runs: that Filament starts it again at the next call.
  let killed = 0;
  /** @type {boolean[]} */
  const links = [];
  const far = two.there.app.moves.copiers;
  const run = mine.run(transfer, { ways: way(), machine: two.there.machine.id, ticket: t.ticket }, {
    onLink: (up) => links.push(up),
    onProgress: (p) => {
      if (p.phase === "send" && killed < 2 && p.doneBytes > (killed + 1) * 10 * UNIT_BYTES) (killed++, process.kill(/** @type {number} */ (far.pids()[0]), "SIGKILL"));
    },
  });
  assert.equal((await run).settled, true);
  assert.ok(killed >= 1);
  // This side's killed: the run ends in words, and the next goes on.
  for (let i = 0; i < 40; i++) writeFileSync(join(from, `${i}.bin`), randomBytes(2 * UNIT_BYTES));
  const cut = mine.run(transfer, { ways: way(), machine: two.there.machine.id, ticket: t.ticket }, { onProgress: (p) => p.phase === "send" && p.doneBytes > 20 * UNIT_BYTES && process.kill(/** @type {number} */ (mine.pids()[0]), "SIGKILL") });
  await assert.rejects(cut, (/** @type {any} */ e) => e.code === "ENDED");
  const out = await mine.run(transfer, { ways: way(), machine: two.there.machine.id, ticket: t.ticket });
  assert.equal(out.settled, true);
  assert.ok(out.sentBytes < 70 * UNIT_BYTES, `what was there was not sent again (${Math.round(out.sentBytes / UNIT_BYTES)} of 80 MiB)`);
  for (let i = 0; i < 40; i++) assert.equal(hash(readFileSync(join(to, `${i}.bin`))), hash(readFileSync(join(from, `${i}.bin`))));
});

test("a ticket opens its own copy alone, for a device with full access, over a way no one reads", async () => {
  const transfer = id();
  const t = await opens({ transfer, role: "landing", from: { id: "", name: "Laptop" } });
  const state = frameOf({ op: "state" });
  const bearer = (/** @type {string} */ s) => ({ authorization: `Bearer ${s}` });
  // Its own copy, not open there yet: said in a frame.
  const own = await raw(transfer, state, bearer(t.ticket));
  assert.equal(own.status, 200);
  assert.equal(readFrame(own.body)?.head.code, "CLOSED");
  // Another transfer, another secret, the device's own token, none.
  assert.equal((await raw(id(), state, bearer(t.ticket))).status, 401);
  assert.equal((await raw(transfer, state, bearer(`${t.ticket}x`))).status, 401);
  assert.equal((await raw(transfer, state, bearer(two.remote.token))).status, 401);
  assert.equal((await raw(transfer, state, {})).status, 401);
  // It opens nothing else there.
  const other = await two.ask("/api/state");
  assert.equal(other.status, 200);
  await new Promise((done) => {
    const u = new URL(two.there.far);
    request({ host: u.hostname, port: u.port, path: "/api/state", rejectUnauthorized: false, headers: bearer(t.ticket) }, (res) => (assert.equal(res.statusCode, 403), res.resume(), done(undefined))).end();
  });
  // A page sends none; a length must be said, and not past a frame's; what is no frame is none.
  assert.equal((await raw(transfer, state, { ...bearer(t.ticket), origin: two.there.far })).status, 403);
  assert.equal((await raw(transfer, null, { ...bearer(t.ticket), "transfer-encoding": "chunked" })).status, 411);
  assert.equal((await raw(transfer, null, { ...bearer(t.ticket), "content-length": String(FRAME_MOST + 1) })).status, 413);
  assert.equal((await raw(transfer, Buffer.from("not a frame"), bearer(t.ticket))).status, 400);
  // A copy's own calls are of its side; a source's is none of a landing's.
  assert.equal(readFrame((await raw(transfer, frameOf({ op: "unit", paths: [] }), bearer(t.ticket))).body)?.head.code, "BAD");
  // Asked again there is another; the other side of it is another's.
  const newer = await opens({ transfer, role: "landing", from: { id: "", name: "Laptop" } });
  // What is under way with the first goes on beside the newer one, till newer ones yet take its place.
  for (const secret of [t.ticket, newer.ticket]) assert.equal((await raw(transfer, state, bearer(secret))).status, 200);
  for (let i = 0; i < 3; i++) await opens({ transfer, role: "landing", from: { id: "", name: "Laptop" } });
  assert.equal((await raw(transfer, state, bearer(t.ticket))).status, 401);
  assert.equal((await opens({ transfer, role: "source" })).status, 409);
  assert.equal((await opens({ transfer: "no", role: "landing" })).status, 400);
  // This computer's own page opens none.
  assert.equal((await two.there.api("/api/moves/tickets", { method: "POST", body: { transfer: id(), role: "landing" } })).status, 403);
  // An older Filament says nothing of it, and is refused before anything is sent.
  assert.ok((await (await two.ask("/api/remote/me")).json()).desk.includes("move"));
});

test("a call answers in its time while the folders are read, and says there is more", async () => {
  const from = scratchDir("move-slow");
  writeFileSync(join(from, "a.txt"), "a");
  const transfer = id();
  const t = await opens({ transfer, role: "source", from: { id: "", name: "Laptop" } });
  await two.there.app.moves.copiers.open(transfer, { role: "source", what: { roots: [{ key: "project", path: from }] } });
  const far = farEnd({ ways: way(), machine: two.there.machine.id, transfer, ticket: t.ticket, signal: new AbortController().signal });
  const started = Date.now();
  const look = (await far({ op: "scan", pass: 1 })).head;
  assert.equal(look.done, true);
  assert.ok(Date.now() - started < 5000);
  // The machine's first way answers no one: the next is taken.
  /** @type {string[]} */
  const tried = [];
  const dead = farEnd({
    ways: [{ url: "https://127.0.0.1:1", fingerprint: two.there.lan.fingerprint }, ...way()],
    machine: two.there.machine.id,
    transfer,
    ticket: t.ticket,
    signal: new AbortController().signal,
    fetchOf: (w) => (tried.push(w.url), pinnedFetch(String(w.fingerprint), { connectMs: 2000 })),
  });
  assert.deepEqual((await dead({ op: "rows", after: "" })).head.rows.map((/** @type {any} */ r) => r[0]), ["project/a.txt"]);
  await dead({ op: "rows", after: "" });
  assert.deepEqual(tried, ["https://127.0.0.1:1", two.there.far, two.there.far]);
});

/** What answers at an address of this computer: `does` says what, and `asked` keeps each request's path and ticket. @param {(req: http.IncomingMessage, res: http.ServerResponse) => void} does @param {number} [port] */
const answers = async (does, port = 0) => {
  /** @type {{ path: string, ticket: string }[]} */
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push({ path: String(req.url), ticket: String(req.headers.authorization ?? "") });
    req.resume().on("end", () => does(req, res));
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", () => r(null)));
  const at = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
  const close = () => new Promise((r) => (server.close(r), server.closeAllConnections()));
  return { url: `http://127.0.0.1:${at}`, port: at, asked, close };
};
/** A machine of this id, which says of every call what it is. @param {string} who */
const isMachine = (who) => (/** @type {http.IncomingMessage} */ req, /** @type {http.ServerResponse} */ res) => void res.end(req.url === "/.well-known/filament" ? JSON.stringify({ id: who }) : frameOf({ who }));

test("a ticket goes to that machine alone: what else answers at an address of it is never sent it", async (t) => {
  const signal = AbortSignal.timeout(30_000);
  const [another, page] = [await answers(isMachine("another")), await answers((_, res) => void res.end("<html>sign in to this network</html>"))];
  let that = await answers(isMachine("studio"));
  t.after(() => Promise.all([another, page, that].map((s) => s.close())));
  /** @type {string[]} */
  const said = [];
  const far = farEnd({ ways: [another, page, that].map((s) => ({ url: s.url })), machine: "studio", transfer: id(), ticket: "fmt_secret", signal, onLink: (_, why) => said.push(why) });
  assert.equal((await far({ op: "state" })).head.who, "studio");
  assert.deepEqual([...another.asked, ...page.asked].map((a) => [a.path, a.ticket]), [["/.well-known/filament", ""], ["/.well-known/filament", ""]]);
  assert.equal((await far({ op: "state" })).head.who, "studio");
  assert.equal(that.asked.filter((a) => a.path === "/.well-known/filament").length, 1, "one that just answered is not asked again");
  // Its port is another's by the next call: a tunnel that ended, and what listens there since.
  const only = farEnd({ ways: [{ url: that.url }], machine: "studio", transfer: id(), ticket: "fmt_secret", signal, onLink: (_, why) => said.push(why) });
  await only({ op: "state" });
  const { port } = that;
  await that.close();
  const other = await answers(isMachine("another"), port);
  const waits = only({ op: "state" });
  await until(() => other.asked.length > 1, "it is asked who it is");
  assert.ok(other.asked.every((a) => a.ticket === "" && a.path === "/.well-known/filament"), JSON.stringify(other.asked));
  assert.match(said.at(-1) ?? "", /another Filament answers at/);
  await other.close();
  that = await answers(isMachine("studio"), port);
  assert.equal((await waits).head.who, "studio", "and it goes on once that machine is there again");
});

test("what is no answer of a copy is read no further than one may be", async (t) => {
  const far = await answers((req, res) => {
    if (req.url === "/.well-known/filament") return void res.end(JSON.stringify({ id: "studio" }));
    const more = () => res.write(Buffer.alloc(1024 * 1024)) ? setImmediate(more) : res.once("drain", more);
    more();
  });
  t.after(far.close);
  await assert.rejects(farEnd({ ways: [far], machine: "studio", transfer: id(), ticket: "s", signal: AbortSignal.timeout(20_000) })({ op: "state" }), { code: "BAD" });
});

test("a way is given up for good only where each shows another certificate, and one that says not now for long is left for the next", async () => {
  const signal = AbortSignal.timeout(30_000);
  const pin = () => Promise.reject(Object.assign(new Error("another certificate"), { code: "FILAMENT_PIN" }));
  const ok = async () => new Response(frameOf({ ok: true }));
  /** @param {(() => Promise<Response>)[]} does  each way's, in turn */
  const over = (does) => farEnd({ ways: does.map((_, i) => ({ url: `https://w${i}.test`, fingerprint: "AB" })), machine: "m", transfer: id(), ticket: "s", signal, fetchOf: (w) => /** @type {any} */ (does[Number(/w(\d)/.exec(w.url)?.[1])]) });
  let tries = 0;
  assert.equal((await over([() => (++tries > 1 ? ok() : Promise.reject(new Error("asleep"))), pin])({ op: "state" })).head.ok, true);
  await assert.rejects(over([pin, pin])({ op: "state" }), { code: "REFUSED" });
  assert.equal((await over([async () => new Response("{}", { status: 503 }), ok])({ op: "state" })).head.ok, true);
});

test("a copy knows that machine by a certificate its key renewed, in its own process too", async () => {
  const { hostname, port } = new URL(two.there.far);
  const cert = await new Promise((/** @type {(raw: Buffer) => void} */ done, fail) => {
    const s = connect({ host: hostname, port: Number(port), rejectUnauthorized: false }, () => (done(s.getPeerCertificate().raw), s.end()));
    s.on("error", fail);
  });
  // The one this machine pinned was another, of the same key: its book says so.
  const old = Array(32).fill("CD").join(":");
  const book = join(two.here.dataDir, KEY_PINS_FILE);
  const had = existsSync(book) ? JSON.parse(readFileSync(book, "utf8")).keys : {};
  writeFileSync(book, JSON.stringify({ version: 1, keys: { ...had, [old]: keyPrintOf(cert) } }));
  const transfer = id();
  const t = await opens({ transfer, role: "landing", from: { id: "", name: "Laptop" } });
  const [from, to] = [scratchDir("move-renewed"), join(scratchDir("move-to"), "Game")];
  writeFileSync(join(from, "a.txt"), "a");
  await landsIn(transfer, to);
  const mine = two.here.app.moves.copiers;
  await mine.open(transfer, { role: "source", what: { roots: [{ key: "project", path: from }] } });
  const out = await mine.run(transfer, { ways: [{ url: two.there.far, fingerprint: old }], machine: two.there.machine.id, ticket: t.ticket }, { signal: AbortSignal.timeout(30_000) });
  assert.equal(out.settled, true);
  await mine.drop(transfer);
});

test("more asked for at once than a unit holds is refused, and the copy goes on", async () => {
  const from = scratchDir("move-greedy");
  for (let i = 0; i < 8; i++) writeFileSync(join(from, `${i}.bin`), randomBytes(UNIT_BYTES - 1));
  const transfer = id();
  const t = await opens({ transfer, role: "source", from: { id: "", name: "Laptop" } });
  await two.there.app.moves.copiers.open(transfer, { role: "source", what: { roots: [{ key: "project", path: from }] } });
  const far = farEnd({ ways: way(), machine: two.there.machine.id, transfer, ticket: t.ticket, signal: AbortSignal.timeout(30_000) });
  await far({ op: "scan", pass: 1 });
  const all = Array.from({ length: 8 }, (_, i) => `project/${i}.bin`);
  await assert.rejects(far({ op: "unit", paths: all }), { code: "BAD" });
  await assert.rejects(far({ op: "unit", paths: Array(2000).fill("project/none") }), { code: "BAD" });
  assert.equal((await far({ op: "unit", paths: [all[0]] })).body?.length, UNIT_BYTES - 1);
});

test("a device revoked ends its tickets, and what they have under way", async () => {
  const transfer = id();
  const to = join(scratchDir("move-to"), "Game");
  const t = await opens({ transfer, role: "landing", from: { id: "", name: "Laptop" } });
  await landsIn(transfer, to);
  const from = scratchDir("move-from");
  for (let i = 0; i < 60; i++) writeFileSync(join(from, `${i}.bin`), randomBytes(2 * UNIT_BYTES));
  const mine = two.here.app.moves.copiers;
  await mine.open(transfer, { role: "source", what: { roots: [{ key: "project", path: from }] } });
  let revoked = false;
  const run = mine.run(transfer, { ways: way(), machine: two.there.machine.id, ticket: t.ticket }, {
    onProgress: (p) => {
      if (p.phase !== "send" || revoked || p.doneBytes < 10 * UNIT_BYTES) return;
      revoked = true;
      void two.there.api(`/api/remote/devices/${encodeURIComponent(two.remote.device.id)}`, { method: "DELETE" });
    },
  });
  await assert.rejects(run, (/** @type {any} */ e) => e.code === "TICKET");
  assert.equal(two.there.app.moves.tickets.get(transfer), null);
});

test("a ticket is kept by its hash over a restart, and goes unused after a month", async () => {
  const dataDir = scratchDir("move-tickets");
  let now = 1_700_000_000_000;
  /** @type {any} */
  const device = { id: "d1", scope: "full", revokedAt: null };
  const devices = { get: (/** @type {string} */ x) => (x === "d1" ? device : null), oneMachines: (/** @type {string} */ a, /** @type {string} */ b) => a === b, onRevoke: () => () => {}, onGrant: () => () => {} };
  const store = () => createTickets({ dataDir, devices: /** @type {any} */ (devices), now: () => now });
  const transfer = id();
  const secret = store().mint({ transfer, role: "landing", device: "d1", from: { id: "", name: "Laptop" } });
  assert.ok(!readFileSync(join(dataDir, "moves/tickets.json"), "utf8").includes(secret));
  assert.equal(store().open(secret, transfer)?.device, "d1");
  now += (TICKET_DAYS - 1) * 86_400_000;
  assert.ok(store().open(secret, transfer), "used, its days are counted afresh");
  now += (TICKET_DAYS + 1) * 86_400_000;
  assert.equal(store().open(secret, transfer), null);
  const next = store().mint({ transfer, role: "landing", device: "d1", from: { id: "", name: "Laptop" } });
  // Its copy over, it is taken as long, for the step that ended it.
  store().end(transfer, "open");
  store().end(transfer, "cancel");
  now += (TICKET_DAYS - 1) * 86_400_000;
  assert.equal(store().open(next, transfer)?.over, "open");
  const last = store().mint({ transfer, role: "landing", device: "d1", from: { id: "", name: "Laptop" } });
  now += 2 * 86_400_000;
  assert.deepEqual([store().open(last, transfer)?.device, store().open(last, transfer)?.over], ["d1", undefined], "asked for anew, it is a ticket like any other");
  device.scope = "view";
  assert.equal(store().open(last, transfer), null, "a device that may only read opens none");
});
