import { test } from "node:test";
import assert from "node:assert/strict";
import { Archive } from "../src/services/memory/archive.js";
import { LISTED_KINDS, MemoryBrain } from "../src/services/memory/brain.js";

function fixture(t) {
  const archive = new Archive({ file: ":memory:" });
  const brain = new MemoryBrain({ archive, getConfig: () => ({ capture: { excludeClients: ["private"] } }) });
  t.after(() => {
    brain.stop();
    archive.close();
  });
  let seq = 0;
  function chat(title, messages, { client = "harness", kind = "interactive", cwd = "/p", archived = false } = {}) {
    const { id } = archive.chainForKey(String(++seq), { cwd, client, kind });
    for (const content of messages) {
      const { turnId } = archive.beginTurn(id, { userMessage: { role: "user", content } });
      archive.finishTurn(turnId, { finalMessage: { role: "assistant", content: "ok" } });
    }
    if (title) archive.setTitle(id, title);
    if (archived) archive.setMeta(id, { archived: true });
    return id;
  }
  const search = (q, opts) => brain.sessions(q, { kinds: LISTED_KINDS, ...opts });
  return { archive, chat, search };
}

const ids = (rows) => rows.map((r) => r.id);

// Fails before: each word between quotes was an independent OR hit.
test("phrases match within one message or the displayed name, independently of memory recall", (t) => {
  const { archive, chat, search } = fixture(t);
  const both = chat("fruit", ["A RED apple and green pear basket"]);
  const named = chat("Red Apple", ["only a pear"]);
  const split = chat("split", ["red", "apple"]);
  const reversed = chat("other", ["apple red", "red large apple"]);
  const plain = chat("plain", ["red apple"]);
  assert.deepEqual(ids(search('"red apple"')).sort(), [both, named, plain].sort());
  assert.equal(ids(search('"red apple"'))[0], named);
  assert.deepEqual(ids(search('"red apple" "green pear"')), [both]);
  assert.deepEqual(ids(search('basket "red apple"')), [both]);
  assert.deepEqual(ids(search('"red apple" pear')), [both], "the name and body do not combine");
  assert.deepEqual(ids(search("red apple")).sort(), [both, named, split, reversed, plain].sort());
  assert.ok(ids(search('"red apple')).includes(split), "unfinished quotes still search the words");
  assert.ok(archive.searchInputs('"red apple"').some((r) => r.chainId === split));
});

test("quoted phrases preserve code punctuation and unspaced text", (t) => {
  const { chat, search } = fixture(t);
  const exact = chat("exact", ["a.b C++ x::y", "先週の本番リリースです", "Über Café"]);
  chat("other", ["a b C x y", "先週の本番テストとリリースです", "über das café"]);
  for (const q of ['"a.b"', '"C++"', '"::"', '"本番リリース"', '"ÜBER CAFÉ"']) {
    assert.deepEqual(ids(search(q)), [exact], q);
  }
  assert.deepEqual(search('"a.b" "x y"'), []);
  assert.deepEqual(search('"not here" OR *'), []);
});

test("a pasted null cannot leave the next full-text search with a broken expression", (t) => {
  const { chat, search } = fixture(t);
  const id = chat("example", ["red apple"]);
  assert.deepEqual(search("red\0"), []);
  assert.deepEqual(ids(search("red")), [id]);
});

test("an unavailable FTS ranker falls back to text without losing filters or the name hits", (t) => {
  const { archive, chat, search } = fixture(t);
  const named = chat("Ranker example", ["nothing"]);
  const body = chat("other", ["finding the ranker"]);
  chat("hidden", ["ranker"], { archived: true });
  archive.db.exec("INSERT INTO fts_text(fts_text, rank) VALUES ('rank', 'unavailable()')");
  const rows = search("ranker");
  assert.deepEqual(ids(rows), [named, body]);
  assert.match(rows[1].matches[0].snippet, /ranker/);
});

test("a turn kept apart cannot supply a name or a snippet to another chat", (t) => {
  const { archive, chat, search } = fixture(t);
  const id = chat("needle", ["shared words"]);
  const { turnId } = archive.beginTurn(id, { userMessage: { role: "user", content: "needle apart" }, apart: "excluded" });
  archive.finishTurn(turnId, { finalMessage: { role: "assistant", content: "done" } });
  archive.setMeta(id, { namedApart: true });
  assert.deepEqual(ids(search("needle")), [id]);
  assert.deepEqual(search("needle", { others: true }), []);
  const [row] = search("shared needle", { others: true });
  assert.equal(row.title, null);
  assert.deepEqual(row.matches.map((m) => m.n), [1]);
});

test("scripts without spaces and punctuation page by chat too", (t) => {
  const { chat, search } = fixture(t);
  const a = chat("one", ["本番へのリリース :: now"]);
  const b = chat("two", Array(12).fill("本番へのリリース :: now"));
  for (const q of ["本番", "本番への", "::"]) {
    const rows = search(q, { limit: 2 });
    assert.deepEqual(ids(rows).sort(), [a, b].sort());
    assert.ok(rows.every((r) => r.matches[0].snippet.includes("::")));
  }
});

// Fails before: the first 3 * limit messages can all belong to the same chat.
test("a chat with many hits occupies one slot, and none after it is archived", (t) => {
  const { archive, chat, search } = fixture(t);
  const heavy = chat("first", Array(70).fill("crowded"));
  const rest = Array.from({ length: 24 }, (_, i) => chat("next", ["other words including crowded"], { kind: i % 2 ? "fork" : "interactive" }));
  const page = (offset) => search("crowded", { limit: 20, offset });
  const first = page(0);
  assert.equal(first.length, 20);
  assert.equal(first[0].id, heavy);
  assert.equal(first[0].matches.length, 3);
  assert.deepEqual(ids(first), ids(page(0)));
  assert.deepEqual(ids([...first, ...page(20)]).sort(), [heavy, ...rest].sort());
  archive.setMeta(heavy, { archived: true });
  assert.equal(page(0).length, 20);
  assert.deepEqual(ids([...page(0), ...page(20)]).sort(), rest.sort());
  assert.deepEqual(ids(search("crowded", { archived: "only" })), [heavy]);
});

// Fails before: ineligible chats fill the title and message limits before the filters apply.
test("name and message eligibility precedes paging, including private chats", (t) => {
  const { archive, chat, search } = fixture(t);
  const body = chat("body", ["an ordinary needle match"]);
  const name = chat("needle", ["needle as well"]);
  const preview = chat(null, ["needle in preview"]);
  const unindexed = chat("nothing", ["needle"]);
  archive.setChainIndexed(unindexed, false);
  for (let i = 0; i < 10; i++) {
    chat("needle", ["needle"], { archived: true });
    chat("needle", ["needle"], { client: "private" });
    chat("needle", ["needle"], { kind: "tick" });
    chat("needle", ["needle"], { cwd: "/elsewhere" });
  }
  const project = archive.chainHead(body).project_id;
  for (const scope of [{ client: "harness" }, { others: true }]) {
    const rows = search("needle", { project, limit: 3, ...scope });
    assert.deepEqual(ids(rows.slice(0, 2)).sort(), [name, preview].sort());
    assert.equal(rows[2].id, body);
    assert.ok(rows.every((r) => r.matches.length === 1));
    assert.deepEqual(search("needle", { project, offset: 3, ...scope }), []);
  }
});
