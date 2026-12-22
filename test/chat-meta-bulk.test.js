// @ts-check
// What of a chat's meta grows with it to megabytes (its task graph, its helpers' threads and marks, its briefing's seats)
// is kept beside its row (`chain_bulk`): a flag read or written of a chat, or asked of every chat, no longer reads them.
// Every reader and writer of the meta finds them where they were.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { Archive } from "../src/services/memory/archive.js";
import { SEATS_KEPT, seatedAt } from "../src/services/memory/brain.js";

describe("a chat's bulky meta", () => {
  /** @type {string} */
  let dir;
  let n = 0;
  before(() => { dir = mkdtempSync(join(tmpdir(), "chat-bulk-")); });
  after(() => removeTreeSync(dir));
  const file = () => join(dir, `a${++n}.db`);
  /** The file as SQLite holds it. @param {string} f @param {(db: DatabaseSync) => any} read */
  const raw = (f, read) => {
    const db = new DatabaseSync(f);
    try { return read(db); } finally { db.close(); }
  };
  const graph = { goal: "ship", rev: 3, tasks: [{ id: "a" }] };
  const threads = [{ id: "sa_1", remote: { machine: "mac" }, exchanges: [{ outcome: null }] }, { id: "sa_2" }];

  test("each door reads and writes it, and the row holds none of it", () => {
    const f = file();
    const a = new Archive({ file: f });
    const { id } = a.chainForKey("k1", { client: "harness", meta: { cwd: "C:\\p", graph } });
    assert.deepEqual(a.getChain(id)?.meta, { cwd: "C:\\p", graph });
    assert.deepEqual(a.chainForKey("k1", { client: "harness" }).meta, { cwd: "C:\\p", graph });
    assert.deepEqual(a.mergeMeta(id, { subagentThreads: threads, muted: true }), { subagentThreads: threads, muted: true });
    a.appendMeta(id, "subagentMarks", { word: "x" }, 5);
    assert.deepEqual(a.metaOf(id, ["graph", "muted", "none"]), { graph, muted: true });
    assert.deepEqual(a.openGraphs(), [{ id, graph }]);
    assert.deepEqual(a.threadsNamed(["sa_2"]), [{ chainId: id, thread: threads[1] }]);
    assert.deepEqual(a.chainsCutThere(), [id]);
    a.updateMeta(id, (m) => { m.graph.closed = 9; delete m.muted; });
    assert.deepEqual(a.getChain(id)?.meta, { cwd: "C:\\p", subagentThreads: threads, subagentMarks: [{ word: "x" }], graph: { ...graph, closed: 9 } });
    assert.deepEqual(a.openGraphs(), []);
    a.mergeMeta(id, { graph: undefined });
    assert.equal(a.getChain(id)?.meta?.graph, undefined);
    a.setMeta(id, { graph, title: "t" });
    assert.deepEqual(a.getChain(id)?.meta, { graph, title: "t" });
    const kept = raw(f, (db) => db.prepare("SELECT meta_json FROM chains").get());
    assert.deepEqual(JSON.parse(String(kept?.meta_json)), { title: "t" }, "none of it in the row");
    a.mergeMeta(id, { subagentThreads: threads });
    a.deleteChain(id);
    assert.deepEqual(a.goneChains().get(id)?.helpers, ["sa_1", "sa_2"], "a deleted chat's helpers are still known");
    a.close();
    assert.equal(raw(f, (db) => db.prepare("SELECT COUNT(*) AS n FROM chain_bulk").get()?.n), 0, "it goes with its chat");
  });

  test("a file a build before it wrote is moved as it opens, and again where such a build wrote it since", () => {
    const f = file();
    const a = new Archive({ file: f });
    const ids = ["k1", "k2", "k3"].map((k) => a.chainForKey(k, { client: "harness" }).id);
    a.close();
    const write = (/** @type {string} */ id, /** @type {string} */ text) => raw(f, (db) => db.prepare("UPDATE chains SET meta_json = ? WHERE id = ?").run(text, id));
    write(ids[0], JSON.stringify({ cwd: "C:\\p", graph, subagentThreads: threads, native: true }));
    write(ids[1], "not json {");
    const b = new Archive({ file: f });
    assert.deepEqual(b.getChain(ids[0])?.meta, { cwd: "C:\\p", graph, subagentThreads: threads, native: true });
    assert.equal(b.getChain(ids[1])?.meta, null, "a meta that is no JSON is left as it is");
    b.close();
    assert.deepEqual(JSON.parse(String(raw(f, (db) => db.prepare("SELECT meta_json FROM chains WHERE id = ?").get(ids[0]))?.meta_json)), { cwd: "C:\\p", native: true });
    write(ids[0], JSON.stringify({ cwd: "C:\\p", graph: { ...graph, rev: 4 } }));
    const c = new Archive({ file: f });
    assert.equal(c.metaOf(ids[0], ["graph"])?.graph.rev, 4, "what it wrote last stands");
    assert.deepEqual(c.metaOf(ids[0], ["subagentThreads"])?.subagentThreads, threads);
    c.close();
  });

  // (fails before: yes — a chat kept a seat, its briefing's text with it, for every window it ever had: 167 of one text)
  test("a chat keeps the newest windows' seats, its own always, and one seated again is the newest", () => {
    /** @type {Record<string, any>} */
    let seats = seatedAt(null, "harness", { head: "1:1", system: true });
    for (let i = 0; i < 100; i++) seats = seatedAt(seats, `f:${i}`, { head: "0", system: true, text: "t" });
    assert.equal(Object.keys(seats).length, SEATS_KEPT);
    assert.ok(seats.harness && seats["f:99"] && !seats["f:0"]);
    const oldest = Object.keys(seats).find((k) => k !== "harness") || "";
    seats = seatedAt(seatedAt(seats, oldest, { head: "2" }), "f:new", { head: "0" });
    assert.deepEqual(seats[oldest], { head: "2" });
    assert.equal(Object.keys(seats).length, SEATS_KEPT);
  });

  test("a turn answered again is found by its newest answer alone, in one archive and after it opened again", () => {
    const f = file();
    const say = (/** @type {string} */ text) => ({ finalMessage: { role: "assistant", content: text } });
    let a = new Archive({ file: f });
    const { id } = a.chainForKey("k1", { client: "claude-code" });
    const turns = [1, 2].map((i) => a.beginTurn(id, { requestId: `r${i}`, userMessage: { role: "user", content: `ask ${i}` } }).turnId);
    a.finishTurn(turns[1], say("another answer about marigolds"));
    for (const words of ["first zebra", "", "second walrus 海辺の町", "third heron"]) a.finishTurn(turns[0], say(words));
    const hits = (/** @type {string} */ q) => a.searchInputs(q).map((r) => r.turnId);
    assert.deepEqual([hits("zebra"), hits("walrus"), hits("海辺"), hits("heron"), hits("marigolds")], [[], [], [], [turns[0]], [turns[1]]]);
    a.close();
    a = new Archive({ file: f });
    a.finishTurn(turns[0], say("fourth ibis"));
    a.setChainIndexed(id, false);
    a.setChainIndexed(id, true);
    a.finishTurn(turns[0], say("fifth egret"));
    assert.deepEqual([hits("heron"), hits("ibis"), hits("egret"), hits("marigolds")], [[], [], [turns[0]], [turns[1]]]);
    assert.deepEqual(a.searchInputs("egret", { project: String(a.getChain(id)?.project_id) }).length, 1);
    assert.deepEqual(a.searchInputs("egret", { project: "another" }), []);
    a.close();
  });
});
