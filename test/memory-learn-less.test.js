// @ts-check
// The learner keeps less, and never loses the person's rules (the owner's of 2027-01-02). In ten days it had filed
// 4,177 notes: three in four from chats other chats' agents started, whose words are their agents'; a new list of open
// work with every pass, none of the old ones ending; up to 650 a day past a cap of 200, which each restart forgot; and a
// rule the person typed ("never push") filed as a fact, since the learner named another turn for it.
// (fails before: yes — each of the tests below)
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Archive } from "../src/services/memory/archive.js";
import { MemoryBrain } from "../src/services/memory/brain.js";
import { MemoryLearner, LEARN_PROMPT, OPEN_MAX, ITEMS_MAX, FINDINGS_MAX } from "../src/services/memory/learn.js";
import { removeTreeSync } from "../src/files/remove-tree.js";

const fakeStore = () => ({ async remember() { return { id: "m1" }; }, async recall() { return []; } });
/** @param {import("node:test").TestContext} t @param {(call: any, n: number) => any} answer @param {{ dailyCap?: number }} [o] */
function rig(t, answer, { dailyCap = 200 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "filament-learn-less-"));
  const a = /** @type {any} */ (new Archive({ file: join(dir, "a.db") }));
  const brain = new MemoryBrain(/** @type {any} */ ({ archive: a, store: fakeStore() }));
  /** @type {any[]} */
  const calls = [];
  const make = () => new MemoryLearner(/** @type {any} */ ({
    archive: a, brain, getConfig: () => ({ capture: { learn: true, idleMinutes: 30, dailyCap } }),
    callModel: async (/** @type {any} */ c) => JSON.stringify(answer((calls.push(c), c), calls.length)),
  }));
  t.after(() => {
    brain.stop();
    a.close();
    removeTreeSync(dir);
  });
  /** @param {string} key */
  const chat = (key) => a.chainForKey(key, { cwd: "C:\\less", client: "harness", model: "m" });
  /** @param {any} ch @param {string} text @param {string} [by]  who began the turn, where it is not the person */
  const turn = (ch, text, by) => {
    const { turnId } = a.beginTurn(ch.id, { userMessage: { role: "user", content: text }, ...(by ? { meta: { by } } : {}) });
    if (by) a.mergeTurnMeta(turnId, { by });
    a.finishTurn(turnId, { finalMessage: { role: "assistant", content: `Did: ${text}` } });
    return turnId;
  };
  const notes = (/** @type {any} */ ch) => a.items.standing(ch.project_id).map((/** @type {any} */ i) => [i.kind, i.text]);
  return { a, brain, make, learner: make(), calls, chat, turn, notes };
}
const fact = (/** @type {number} */ n, turn = 1) => ({ kind: "fact", text: `The ${["amber", "indigo", "violet", "scarlet", "emerald", "cobalt", "ivory"][n]} service listens on its own port ${4100 + n}.`, importance: 0.6, turn });

test("a chat another chat's agent started teaches findings alone, three at most, once it is quiet; what the person types in it is learned as theirs", async (t) => {
  const r = rig(t, ({ system }) =>
    system === LEARN_PROMPT
      ? { state: { summary: "the person's turn", done: [], open: ["tidy the branch"], next: [] }, items: [{ kind: "rule", text: "Never push the lexer branch.", turn: 2, said: "never push the lexer branch" }] }
      : { title: "Lexer worker", summary: "Wrote the lexer; its tests pass.", items: [{ kind: "rule", text: "Report to the lead every hour." }, ...[0, 1, 2, 3].map((n) => fact(n))] });
  const lead = r.chat("lead"), worker = r.chat("worker");
  r.a.link(worker.id, lead.id, "thread");
  r.turn(worker, "Write the lexer and report to me every hour.", "thread");
  assert.match((await r.learner.learnChain(worker.id, { reason: "compaction" })).skipped, /once it is quiet/);
  assert.equal(r.calls.length, 0);
  const typed = r.turn(worker, "one thing from me: never push the lexer branch");
  r.turn(worker, "The lead says: go on.", "wake");
  await r.learner.learnChain(worker.id, { reason: "idle" });
  assert.equal(r.calls.length, 2, "its agents' turns in one reading, the person's in another");
  assert.ok(!r.calls[0].user.includes("one thing from me") && r.calls[0].user.includes("The lead says: go on."), r.calls[0].user);
  assert.ok(!r.calls[1].user.includes("User: Write the lexer"), r.calls[1].user);
  const kept = r.notes(worker);
  assert.equal(kept.filter((/** @type {any} */ [k]) => k === "fact").length, FINDINGS_MAX);
  assert.deepEqual(kept.filter((/** @type {any} */ [k]) => k !== "fact"), [["rule", "Never push the lexer branch."]], "no rule of its lead's, no open work");
  assert.equal(r.a.items.standing(worker.project_id).find((/** @type {any} */ i) => i.kind === "rule").turn_id, typed);
  const after = r.a.getChain(worker.id);
  assert.deepEqual([after.title, after.state.summary, after.meta.learnedThrough], ["Lexer worker", "Wrote the lexer; its tests pass.", 3]);
  assert.equal((await r.learner.learnChain(worker.id, { reason: "idle" })).skipped, "nothing new");
});

test("a session's open work is one list, written anew by each pass: what it drops leaves, what it lists again stands again, and another's note stays", async (t) => {
  const lists = [["finish the lexer in src/lex.js", "ask which licence to use"], ["finish the lexer in src/lex.js", "write the release notes page"], ["ask which licence to use"], []];
  const r = rig(t, (_, n) => ({ state: { summary: "s", done: [], open: lists[n - 1], next: ["celebrate with cake afterwards"] }, items: [] }));
  const ch = r.chat("k");
  r.a.items.add({ projectId: ch.project_id, chainId: ch.id, kind: "thread", text: "The parser still needs a fuzz test.", origin: "person" });
  for (const [n, list] of lists.entries()) {
    r.turn(ch, `step ${n + 1}`);
    await r.learner.learnChain(ch.id, { reason: "idle" });
    assert.deepEqual(r.notes(ch).map((/** @type {any} */ x) => x[1]).sort(), ["The parser still needs a fuzz test.", ...list].sort(), `pass ${n + 1}`);
  }
  assert.match(r.calls[1].user, /This session's own list of open work, as last read:\n- finish the lexer in src\/lex\.js\n- ask which licence to use/);
});

test("a list of open work and the notes beside the person's rules have their most; the rules have none", async (t) => {
  const rules = ["Always run the linter before committing.", "Never touch the vendor folder.", "Answer in plain English.", "Keep every commit message short.", "Use tabs in makefiles."];
  const r = rig(t, () => ({ state: { summary: "s", open: ["one thing left", "two things left", "three things left", "four things left", "five things left", "six things left"] }, items: [...[0, 1, 2, 3, 4, 5, 6].map((n) => fact(n)), ...rules.map((text) => ({ kind: "rule", text, turn: 1, said: text }))] }));
  const ch = r.chat("k");
  r.turn(ch, rules.join("\n"));
  await r.learner.learnChain(ch.id, { reason: "idle" });
  const count = (/** @type {string} */ k) => r.notes(ch).filter((/** @type {any} */ x) => x[0] === k).length;
  assert.deepEqual([count("fact"), count("rule"), count("thread")], [ITEMS_MAX, rules.length, OPEN_MAX]);
});

test("a rule the person typed is theirs by their own words, whichever turn the learner named; words they never typed are a fact, marked", async (t) => {
  const r = rig(t, () => ({ items: [
    { kind: "rule", text: "ZSwarm commits stay local; pushing ZSwarm needs the owner's ask.", turn: 3, said: "Never push ZSwarm unless I ask" },
    { kind: "rule", text: "Every build is signed twice.", turn: 1, said: "sign every build twice" },
  ] }));
  const ch = r.chat("k");
  const typed = r.turn(ch, "ok. never  push ZSwarm unless I ask, commits stay local");
  r.turn(ch, "go on");
  r.turn(ch, "and the tests?");
  await r.learner.learnChain(ch.id, { reason: "idle" });
  const [rule, made] = r.a.items.standing(ch.project_id).sort((/** @type {any} */ x, /** @type {any} */ y) => x.id - y.id);
  assert.deepEqual([rule.kind, rule.turn_id], ["rule", typed]);
  const created = (/** @type {number} */ id) => r.a.items.events(id);
  assert.equal(created(rule.id).find((/** @type {any} */ e) => e.action === "created").detail.quote, "Never push ZSwarm unless I ask");
  assert.equal(made.kind, "fact");
  assert.deepEqual(created(made.id).find((/** @type {any} */ e) => e.action === "kind").detail, { from: "rule", to: "fact" });
});

test("the day's cap is counted in the archive: a restart forgets none of it, a worker's chat waits for the next day unread, and the person's rules never wait", async (t) => {
  const r = rig(t, ({ user }) => ({ items: [fact(user.includes("second") ? 2 : 0), fact(1), ...(user.includes("second") ? [{ kind: "rule", text: "Never push on a Friday.", turn: 1, said: "never push on a Friday" }] : [])] }), { dailyCap: 2 });
  const first = r.chat("one"), second = r.chat("two"), worker = r.chat("three");
  r.a.link(worker.id, first.id, "thread");
  r.turn(first, "start");
  await r.learner.learnChain(first.id, { reason: "idle" });
  const again = r.make();
  r.turn(worker, "do it", "thread");
  const waits = await again.learnChain(worker.id, { reason: "idle" });
  assert.deepEqual([waits.capped, r.calls.length, r.a.getChain(worker.id).meta.learnedThrough], [true, 1, undefined], "no model call");
  r.turn(second, "second chat: never push on a Friday");
  const out = await again.learnChain(second.id, { reason: "idle" });
  assert.deepEqual([out.capped, r.a.getChain(second.id).meta.learnedThrough], [undefined, 1], "read once, its surplus left");
  assert.deepEqual(r.notes(first).map((/** @type {any} */ x) => x[0]), ["fact", "fact", "rule"]);
});

test("past the day's cap, what the person typed is still read: in a worker chat, and behind turns that wait", async (t) => {
  const r = rig(t, ({ user }) => ({ items: user.includes("no secrets") ? [{ kind: "rule", text: "Put no secrets in the log.", turn: 2, said: "no secrets in the log" }] : [fact(0), fact(1)] }), { dailyCap: 2 });
  const first = r.chat("one"), worker = r.chat("two");
  r.turn(first, "start");
  await r.learner.learnChain(first.id, { reason: "idle" });
  r.a.link(worker.id, first.id, "thread");
  r.turn(worker, "do it", "thread");
  r.turn(worker, "from me: no secrets in the log");
  const out = await r.learner.learnChain(worker.id, { reason: "idle" });
  assert.deepEqual([r.calls.length, out.capped, r.a.getChain(worker.id).meta.learnedThrough], [3, undefined, 2], "its agents' turns too");
  assert.ok(r.notes(worker).some((/** @type {any} */ [k, text]) => k === "rule" && text === "Put no secrets in the log."));
});

test("what the learner calls the person's and they never said counts among the others", async (t) => {
  const r = rig(t, () => ({ items: [0, 1, 2, 3, 4, 5, 6].map((n) => ({ ...fact(n), kind: "decision", said: "words nobody typed here" })) }));
  const ch = r.chat("k");
  r.turn(ch, "go on");
  await r.learner.learnChain(ch.id, { reason: "idle" });
  assert.deepEqual(r.notes(ch).map((/** @type {any} */ x) => x[0]), Array(ITEMS_MAX).fill("fact"));
});

test("a list read again from old turns changes no open work, and a thread another session works on too stays", async (t) => {
  const open = "finish the lexer in src/lex.js";
  /** @type {string[]} */
  let list = [open];
  const r = rig(t, () => ({ state: { summary: "s", open: list }, items: [] }));
  const one = r.chat("one"), two = r.chat("two");
  r.turn(one, "start");
  await r.learner.learnChain(one.id, { reason: "idle" });
  r.turn(two, "start here too");
  await r.learner.learnChain(two.id, { reason: "idle" });
  list = [];
  r.turn(one, "my part is done");
  await r.learner.learnChain(one.id, { reason: "idle" });
  assert.deepEqual(r.notes(one).map((/** @type {any} */ x) => x[1]), [open], "the other session still has it open");
  const was = r.a.getChain(one.id).meta.learnedThrough;
  list = ["an old thing from the first turn"];
  await r.learner.ingest({ state: { summary: "s", open: list }, items: [] }, r.a.getChain(one.id), one.id, { through: 1, again: true });
  assert.deepEqual([r.notes(one).map((/** @type {any} */ x) => x[1]), r.a.getChain(one.id).meta.learnedThrough], [[open], was]);
});

test("a chat the person began and put under another is theirs, read as before", async (t) => {
  const r = rig(t, () => ({ state: { summary: "s", open: ["one thing left here"] }, items: [] }));
  const lead = r.chat("lead"), mine = r.chat("mine");
  r.turn(mine, "my own chat");
  r.a.link(mine.id, lead.id, "thread");
  await r.learner.learnChain(mine.id, { reason: "compaction" });
  assert.equal(r.calls.length, 1);
  assert.deepEqual(r.notes(mine).map((/** @type {any} */ x) => x[0]), ["thread"]);
});

test("a rule is the person's by words they typed in the turns read, whole messages and a slip in the copy allowed; an invented quote, or another turn's words, are none", async (t) => {
  /** @type {any[]} */
  let items = [];
  const r = rig(t, () => ({ items }));
  const ch = r.chat("k");
  const kinds = () => r.notes(ch).map((/** @type {any} */ x) => x[0]);
  r.turn(ch, "release branches: never push them automatically");
  await r.learner.learnChain(ch.id, { reason: "idle" });
  items = [{ kind: "rule", text: "Release branches are pushed automatically, always.", turn: 1, said: "always push release branches for me" }];
  r.turn(ch, "what about the release branches, are they pushed automatically always?");
  await r.learner.learnChain(ch.id, { reason: "idle" });
  assert.deepEqual(kinds(), ["fact"], "its words are in the turn, the quote is not");
  items = [{ kind: "rule", text: "No step blends earlier frames.", turn: 3, said: "I hate those ghosting effects, no step should blend the earlier frames" }];
  r.turn(ch, `Look at this.\n\n${"The picture of the street was drawn again. ".repeat(20)}\n\ni hate those ghosting efects - no step should blend the earlier frames!`);
  await r.learner.learnChain(ch.id, { reason: "idle" });
  assert.deepEqual(kinds(), ["fact", "rule"]);
});

test("a worker chat the person typed in is read whole past the cap, and one reading is paid for once", async (t) => {
  const r = rig(t, ({ system }) => (system === LEARN_PROMPT ? { items: [] } : { items: [fact(0), fact(1)] }), { dailyCap: 1 });
  const lead = r.chat("lead"), one = r.chat("one"), two = r.chat("two");
  for (const c of [one, two]) {
    r.a.link(c.id, lead.id, "thread");
    r.turn(c, "do it", "thread");
  }
  await r.learner.learnChain(one.id, { reason: "idle" });
  assert.deepEqual([r.calls.length, r.a.getChain(one.id).meta.learnedThrough, r.notes(one).length], [1, 1, 1], "the surplus is left, the reading done");
  r.turn(two, "from me: go slower");
  r.turn(two, "The lead says: the last part too.", "wake");
  await r.learner.learnChain(two.id, { reason: "idle" });
  assert.ok(r.calls.some((/** @type {any} */ c) => c.user.includes("the last part too")));
  assert.equal(r.a.getChain(two.id).meta.learnedThrough, 3);
});

test("open work taken up again by another session is that one's too, and a forced reading of turns read before lets none go", async (t) => {
  const open = "finish the lexer in src/lex.js";
  /** @type {string[]} */
  let list = [open];
  const r = rig(t, () => ({ state: { summary: "s", open: list }, items: [] }));
  const one = r.chat("one"), two = r.chat("two");
  const pass = async (/** @type {any} */ c, /** @type {string[]} */ l, force = false) => {
    list = l;
    if (!force) r.turn(c, "go on");
    await r.learner.learnChain(c.id, { reason: "idle", force });
    return r.notes(one).map((/** @type {any} */ x) => x[1]);
  };
  assert.deepEqual(await pass(one, [open]), [open]);
  assert.deepEqual(await pass(one, [], true), [open], "read again");
  assert.deepEqual(await pass(one, []), []);
  assert.deepEqual(await pass(two, [open]), [open]);
  assert.deepEqual(await pass(one, []), [open], "the second session holds it now");
});
