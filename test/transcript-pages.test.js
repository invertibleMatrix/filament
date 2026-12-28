// @ts-check
// A long chat read a page at a time, as a phone reads it: its newest turns, then the ones before, each page with the
// rows that stand among its turns and no others, and with the address of each picture instead of its bytes. A read of
// what changed is of the turns the phone holds.
// (fails before: yes — a chat's older turns came only with every turn after them, `limit=1` brought the settings and
// compaction rows of the whole chat, a read of what changed was of the whole chat, and a picture sent was in the text)
import { test, after, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryService } from "../src/services/memory/index.js";
import { sidecar } from "../src/adapters/sidecar/index.js";
import { createSessions } from "../src/app/sessions/service.js";
import { sessionRoutes } from "../src/http/admin/sessions.js";
import { viewReads } from "../src/http/admin/remote.js";
import { pressClass } from "../src/http/admin/press.js";
import { createRouter } from "../src/http/router.js";
import { transcriptWhole } from "../src/ui/rules/transcript-since.js";
import { transcriptTurns } from "../src/ui/harness/conversation/history.js";
import { removeDirs } from "./helpers/wait.js";

const dir = mkdtempSync(join(tmpdir(), "filament-transcript-pages-"));
const folder = mkdtempSync(join(dir, "project-"));
let clock = 1_760_000_000_000;
const now = () => (clock += 1000);
/** @type {any} */
const cfg = { server: { host: "127.0.0.1" }, rules: {}, agentLoop: { permissions: "edit" }, memory: { enabled: true }, routes: [], upstreams: [], sessions: { defaults: {} } };
const config = { get: () => cfg };
const memory = new MemoryService(/** @type {any} */ ({ sidecar, getConfig: config.get, dataDir: dir, log: () => {}, selfBase: () => "http://127.0.0.1:20399", getModelNames: () => ["cheap"], now }));
memory.start();
/** @type {any} */
const archive = memory.archive;
const ops = { record: () => {} };
const sessions = createSessions({ memory, config, pipeline: { handle: async () => {} }, ops, log: () => {}, forkSession: async () => ({}), now });
const route = createRouter(sessionRoutes(/** @type {any} */ ({ memory, usage: { forChain: () => ({ records: [], capped: false }), publicRecord: (/** @type {any} */ r) => r }, ops, sessions, config })));
after(async () => {
  await memory.shutdown();
  await removeDirs(dir);
});

/** A GET of the sessions area. @param {string} path */
const get = async (path) => {
  const url = new URL(`http://x${path}`);
  const m = /** @type {any} */ (route("GET", url.pathname));
  assert.ok(m, path);
  /** @type {any[]} */
  const said = [];
  let status = 0;
  /** @type {any} */
  let headers = {};
  const res = {
    headersSent: false, writableEnded: false, destroyed: false, setHeader() {}, getHeader() {},
    writeHead(/** @type {number} */ s, /** @type {any} */ h) { status = s; headers = h; return res; },
    write(/** @type {any} */ c) { said.push(Buffer.from(c)); }, end(/** @type {any} */ c = "") { said.push(Buffer.from(c)); }, on() {}, once() {}, off() {},
  };
  await m.handler({ req: { headers: {}, method: "GET", socket: { remoteAddress: "127.0.0.1" }, on() {} }, res, url, path: url.pathname, method: "GET", params: m.params, json: async () => ({}) });
  return { status, headers, bytes: Buffer.concat(said) };
};
/** @param {string} id @param {string} asks @returns {Promise<any>} */
const page = async (id, asks) => JSON.parse(String((await get(`/sessions/${id}/transcript?work=held&${asks}`)).bytes));
const whole = (/** @type {string} */ id) => /** @type {any} */ (JSON.parse(JSON.stringify(sessions.transcript(id, { work: "held" }))));
const ns = (/** @type {any} */ tr) => tr.turns.map((/** @type {any} */ t) => t.n);

/** A finished turn. @param {string} id @param {number} i @param {{ content?: any, meta?: Record<string, any> }} [o] */
function turnOf(id, i, { content = [{ type: "text", text: `turn ${i}` }], meta = {} } = {}) {
  const t = archive.beginTurn(id, { requestId: `${id}-r${i}`, model: "agent/m", client: "harness", userMessage: { role: "user", content } });
  archive.finishTurn(t.turnId, { finalMessage: { role: "assistant", content: [{ type: "text", text: `done ${i}` }] }, requestId: `${id}-r${i}` });
  archive.mergeTurnMeta(t.turnId, { settingsHash: `h${Math.floor(i / 7)}`, ...meta });
}
/** A chat of `n` finished turns, its settings changed every seventh. @param {number} n */
function chatWith(n) {
  const { id } = sessions.create({ cwd: folder, model: "agent/m", preset: "plain" });
  archive.transaction(() => {
    for (let i = 1; i <= n; i++) turnOf(id, i);
  });
  return id;
}
/** The chat from its newest page back to its first turn, put together. @param {string} id @param {number} size */
async function allPages(id, size) {
  let at = await page(id, `page=${size}`);
  const pages = [at];
  while (at.earlier) {
    at = await page(id, `page=${size}&before=${at.turns[0].n}`);
    pages.unshift(at);
  }
  return { pages, tr: { ...pages[pages.length - 1], turns: pages.flatMap((p) => p.turns), boundaries: pages.flatMap((p) => p.boundaries) } };
}

describe("a chat read a page at a time", () => {
  test("5,000 turns read in pages are the chat's, each with its own rows, across a rewind and compactions between two pages", async () => {
    const id = chatWith(5000);
    const summary = "what was said ".repeat(500);
    for (const to of [30, 2450, 4950, 4975]) archive.addCompaction(id, { fromTurn: 1, toTurn: to, summaryText: summary, method: "summary" });
    // Rewound across the line between the page that starts at 4951 and the one before it.
    memory.markRewound(id, { from: 4940, by: "harness" });
    archive.transaction(() => {
      for (let i = 5001; i <= 5020; i++) turnOf(id, i);
    });
    archive.mergeMeta(id, { subagentMarks: [{ event: "stopped", agentId: "sa_1", exchange: 1, afterTurn: 0, at: 1 }, { event: "stopped", agentId: "sa_2", exchange: 1, afterTurn: 2520, at: 2 }, { event: "stopped", agentId: "sa_3", exchange: 1, afterTurn: 5020, at: 3 }] });
    const all = whole(id);
    const { pages, tr } = await allPages(id, 200);
    assert.equal(pages.length, 26);
    assert.deepEqual(pages.map((p) => p.earlier), pages.map((p) => p.turns[0].n - 1), "each says how many turns stand before it");
    assert.deepEqual(tr.turns, all.turns);
    assert.equal(tr.boundaries.length, all.boundaries.length, "each row once");
    assert.deepEqual(transcriptTurns(tr), transcriptTurns(all), "and drawn, the same chat");
    // What the page in the middle says is of its own turns: no summary of another's rides along.
    const middle = pages[13];
    const [first, last] = [middle.turns[0].n, middle.turns.at(-1).n];
    for (const b of middle.boundaries) assert.ok(b.type === "settings" ? b.beforeTurn > first && b.beforeTurn <= last + 1 : b.afterTurn >= first && b.afterTurn <= last, JSON.stringify([first, last, b.type, b.afterTurn, b.beforeTurn]));
    const weighs = async (/** @type {string} */ chat) => JSON.stringify(await page(chat, "page=1")).length;
    const short = await weighs(chatWith(2));
    assert.ok((await weighs(id)) < short + 300, "one turn of a long chat is no bigger an answer than one of a short chat");
  });

  test("the newest page, the one before, and past the first turn; a size out of bounds is held to them", async () => {
    const id = chatWith(9);
    assert.deepEqual([ns(await page(id, "page=4")), (await page(id, "page=4")).earlier], [[6, 7, 8, 9], 5]);
    const older = await page(id, "page=4&before=6");
    assert.deepEqual([ns(older), older.earlier, older.total], [[2, 3, 4, 5], 1, 9]);
    const none = await page(id, "page=4&before=1");
    assert.deepEqual([none.turns, none.boundaries, none.earlier], [[], [], 0]);
    assert.deepEqual(ns(await page(id, "page=0")), [9]);
    assert.equal((await page(id, "page=5000")).turns.length, 9);
    const empty = sessions.create({ cwd: folder, model: "agent/m", preset: "plain" }).id;
    assert.deepEqual([(await page(empty, "page=4")).turns, (await page(empty, "page=4")).earlier], [[], 0]);
  });

  test("what changed is read of the turns held: put among them, they are as read anew; far behind, or past a restart, the newest page comes", async () => {
    const id = chatWith(60);
    const newest = await page(id, "page=10");
    let held = /** @type {any} */ (transcriptWhole(newest, null, id)).served;
    // One page more, read later: it stands at a version past the one held, which is still the one to read on from.
    turnOf(id, 61);
    const older = await page(id, "page=10&before=51");
    for (const t of older.turns) held.byId.set(t.turnId, t);
    const early = archive.getTurns(id, { from: 5, to: 5 })[0].id;
    archive.mergeTurnMeta(early, { unanswered: { by: "Claude Code" } });
    const seen = archive.getTurns(id, { from: 45, to: 45 })[0].id;
    archive.mergeTurnMeta(seen, { unanswered: { by: "Claude Code" } });
    const changed = await page(id, `page=10&from=41&written=${held.version}`);
    assert.equal(changed.written, held.version);
    assert.deepEqual(ns(changed), [45, 61], "the turns held that changed and the new one; not one further back");
    assert.equal(changed.ids.length, 21, "the ids of the turns held and after");
    assert.equal(changed.earlier, 40);
    const put = /** @type {any} */ (transcriptWhole(changed, held, id));
    assert.deepEqual(put.tr.turns, (await page(id, "page=21")).turns);
    assert.deepEqual(put.tr.boundaries, (await page(id, "page=21")).boundaries);

    archive.transaction(() => {
      for (let i = 62; i <= 80; i++) turnOf(id, i);
    });
    const far = await page(id, `page=10&from=41&written=${put.served.version}`);
    assert.deepEqual([far.written, ns(far)[0], far.turns.length], [undefined, 71, 10], "more moved than a page holds");
    const restarted = await page(id, "page=10&from=41&written=0badc0de.5");
    assert.deepEqual([restarted.written, ns(restarted)[0]], [undefined, 71]);
  });

  // (fails before: yes — its row was in no list of reads, so a paired phone was refused every picture)
  test("a paired device reads that address as it reads the turns: a view-only one too, and with no press", () => {
    const row = "/sessions/:id/turns/:n/files/:name";
    assert.equal(viewReads("GET", row), true);
    assert.equal(pressClass(`GET ${row}`), pressClass("GET /sessions/:id/transcript"));
  });

  test("a picture and a document come by their address, each read whole there; the whole read keeps them where they were", async () => {
    const id = chatWith(2);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
    const pdf = Buffer.from("%PDF-1.4 a document");
    const svg = Buffer.from("<svg onload='alert(1)'/>");
    const kept = (/** @type {string} */ type, /** @type {string} */ media_type, /** @type {Buffer} */ b) => ({ type, source: { type: "base64", media_type, data: b.toString("base64") } });
    turnOf(id, 3, { content: [{ type: "text", text: "look" }, kept("image", "image/png", png), { ...kept("document", "application/pdf", pdf), title: "plan.pdf" }, kept("image", "image/svg+xml", svg)] });
    const { user } = (await page(id, "page=1")).turns[0];
    assert.equal(JSON.stringify(user).includes(png.toString("base64")), false);
    assert.deepEqual(user.content.map((/** @type {any} */ b) => [b.type, b.source?.type, b.source?.media_type, b.source?.bytes, b.title]), [
      ["text", undefined, undefined, undefined, undefined],
      ["image", "kept", "image/png", png.length, undefined],
      ["document", "kept", "application/pdf", pdf.length, "plan.pdf"],
      ["image", "kept", "image/svg+xml", svg.length, undefined],
    ]);
    const [picture, document, drawn] = await Promise.all(user.content.slice(1).map((/** @type {any} */ b) => get(b.source.path)));
    assert.deepEqual([picture.status, picture.headers["content-type"], picture.bytes.equals(png)], [200, "image/png", true]);
    assert.match(picture.headers["cache-control"], /immutable/);
    assert.deepEqual([document.headers["content-type"], document.bytes.equals(pdf)], ["application/pdf", true]);
    assert.deepEqual([drawn.headers["content-type"], drawn.headers["x-content-type-options"]], ["application/octet-stream", "nosniff"], "one that could run a script is bytes alone");
    // Another chat's address, another turn's and none's are no address of this one.
    const path = user.content[1].source.path;
    for (const bad of [path.replace("/turns/3/", "/turns/2/"), path.replace(id, chatWith(3)), `${path}9`, path.replace(/files\/.*/, "files/x")]) assert.equal((await get(bad)).status, 404, bad);
    assert.equal(whole(id).turns[2].user.content[1].source.data, png.toString("base64"));
  });
});
