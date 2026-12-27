// @ts-check
// A chat's threads among what is still open for its agent (still-open.js; the owner's of 12-27: "running child threads,
// and failed ones, must be in the agent's still-open section so the parent can act"): those at work and those whose last
// turn failed stand in the list after a compaction and on the Plan's card, and a thread that fails is told to the agent
// that leads it at its next step, once — never at every done, nor again after a restart. Many threads never make it long.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAILS_SAID, OPEN_MOST, WAITS_LONG_MS, alsoRows, createStillOpen, openList, threadsFailedText } from "../src/app/agent/still-open.js";
import { standInOf } from "../src/app/remote-threads.js";
import { briefBlock } from "../src/core/threads.js";
import { estimateTokens } from "../src/core/tokens.js";
import { Archive } from "../src/services/memory/archive.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { gate, removeDirs, until } from "./helpers/wait.js";
import { scratchDir } from "./helpers/scratch.js";

/** @typedef {import("../src/app/agent/still-open.js").OpenThread} OpenThread */
const NOW = Date.UTC(2026, 11, 27, 15, 0);
/** @type {OpenThread} */
const WORKS = { id: "c-works", title: "The lexer" };
/** @type {OpenThread} */
const ASKS = { id: "c-asks", title: "The parser", on: "MacBook", asks: true };
/** @type {OpenThread} */
const FAILED = { id: "c-failed", title: "The docs", failed: { turn: 3, why: "usage limit reached" } };
/** @param {OpenThread[]} threads @param {Record<string, string>} [dismissed] */
const listOf = (threads, dismissed = {}) => openList({ shells: [], agent: null, threads, dismissed, now: NOW });

// (fails before: yes — the list knew no thread)
test("a thread at work, one that asks and one that failed are a line each, and a row of the card whose button opens its chat", () => {
  const l = listOf([WORKS, ASKS, FAILED]);
  assert.deepEqual(l.lines, [
    `- thread c-works ("The lexer"), a chat under this one: still working [thread:c-works:working]`,
    `- thread c-asks ("The parser") on MacBook, a chat under this one: still working; it waits for the person's answer to its question [thread:c-asks:asks]`,
    `- thread c-failed ("The docs"), a chat under this one: its last turn failed — usage limit reached; a letter to it with Filament's envelope tool has it go on, or leave it [thread:c-failed:failed:3]`,
  ]);
  assert.deepEqual(l.rows.map((r) => [r.view.group, r.view.tone, r.view.act, r.view.chat, r.view.title]), [
    ["running", "run", "chat", "c-works", "The lexer"],
    ["waiting", "ask", "chat", "c-asks", "The parser"],
    ["waiting", "fail", "chat", "c-failed", "The docs"],
  ]);
  assert.deepEqual(alsoRows(l.rows), [], "a task's end names none of them");
});

test("a hundred threads stay a short list: twelve of a kind, the rest by their ids; a new failure says five", () => {
  const many = Array.from({ length: 50 }, (_, i) => ({ id: `c${String(i).padStart(7, "0")}`, title: `A part of the work with a long name, number ${i}, as an agent would write it` }));
  const failed = many.map((t, i) => ({ ...t, id: `f${t.id.slice(1)}`, failed: { turn: i, why: "the provider said ".repeat(40) } }));
  const l = listOf([...many, ...failed]);
  assert.equal(l.lines.length, 2 * (OPEN_MOST + 1));
  assert.ok(estimateTokens(l.lines.join("\n")) < 2_600, String(estimateTokens(l.lines.join("\n"))));
  const said = threadsFailedText(l.rows.filter((r) => /:failed:/.test(r.key)));
  assert.equal(said.split("\n- ").length - 1, FAILS_SAID + 1);
  assert.ok(estimateTokens(said) < 700, String(estimateTokens(said)));
});

describe("a failure told to the agent that leads the thread", () => {
  /** @type {string} */
  let dir;
  /** @type {Archive} */
  let a;
  let clock = NOW;
  /** @type {OpenThread[]} */
  let threads = [];
  let reads = 0;
  const open = () => createStillOpen({ archive: () => a, threads: () => (reads++, threads), now: () => clock });
  /** @type {string} */
  let c;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), "filament-open-threads-"));
    a = new Archive({ file: join(dir, "a.db") });
  });
  after(async () => {
    a.close();
    await removeDirs(dir);
  });
  const fresh = (/** @type {string} */ key) => {
    c = a.chainForKey(key, { cwd: "H:\\p", client: "harness" }).id;
    threads = [];
    return open();
  };

  test("at its next step, once: not at a later step or turn, nor after a restart; one that fails again is told again", () => {
    const so = fresh("k1");
    so.begin(c);
    threads = [WORKS];
    assert.equal(so.waited(c), null, "one at work is no news");
    threads = [FAILED];
    assert.equal(so.waited(c), null, "nothing moved: no step reads the threads again");
    so.threadMoved(c);
    const w = so.waited(c);
    assert.match(w?.sealedText || "", /^\[Filament: one of this chat's threads failed since you last heard:\n- thread c-failed .*\[thread:c-failed:failed:3\]\]$/);
    assert.deepEqual([w?.text, w?.listed, w?.threads], ["", false, ["thread:c-failed:failed:3"]]);
    assert.ok(so.waited(c), "its words were lost on the way: said again");
    so.waitedHeard(c, /** @type {any} */ (w));
    assert.equal(so.waited(c), null);
    so.threadMoved(c);
    assert.equal(so.waited(c), null);
    so.ended(c);
    so.over(c);
    const later = open();
    later.begin(c);
    assert.equal(later.waited(c), null, "nor after a restart");
    threads = [{ ...FAILED, failed: { turn: 5, why: "usage limit reached" } }];
    later.threadMoved(c);
    assert.deepEqual(later.waited(c)?.threads, ["thread:c-failed:failed:5"]);
  });

  test("a list that said it, a letter that said it and a dismissal each keep it from being told again", () => {
    for (const [key, told] of /** @type {[string, (so: ReturnType<typeof open>) => unknown][]} */ ([
      ["said1", (so) => so.heard(c, so.keys(c))],
      ["said2", (so) => so.told(c)],
      ["said3", (so) => so.startSaid(c, so.keys(c))],
      ["said4", (so) => so.threadTold(c, "c-failed", 3)],
      ["said5", (so) => so.dismiss(c, ["thread:c-failed:failed:3"])],
    ])) {
      const so = fresh(key);
      threads = [FAILED];
      so.begin(c);
      told(so);
      so.threadMoved(c);
      assert.equal(so.waited(c), null, key);
    }
  });

  test("with nothing moved, a long turn's calls read the threads once, and a turn's start says no list for them", () => {
    const so = fresh("k3");
    threads = [WORKS, ASKS];
    so.begin(c);
    reads = 0;
    for (let i = 0; i < 500; i++) assert.equal(so.waited(c), null);
    assert.equal(reads, 1);
    clock += WAITS_LONG_MS + 1;
    assert.equal(so.waited(c), null);
    so.ended(c);
    so.over(c);
    assert.equal(so.due(c), null);
    clock = NOW;
  });
});

test("a thread on another machine that rests after a failure says so on its stand-in; one at work, or on an older Filament, does not", () => {
  const rt = { machine: { id: "m-mac", name: "Mac" }, chat: "c9" };
  const there = { busy: false, asking: false, goesOn: false, archived: false, failed: { turn: 2, why: "login refused" }, began: true, last: 1, key: "f" };
  const f = (/** @type {any} */ x) => standInOf(rt, { there: x, away: null, ended: null }, false)?.failed;
  assert.deepEqual(f(there), { turn: 2, why: "login refused", at: 1 });
  assert.deepEqual(f({ ...there, goesOn: true })?.turn, 2, "a server its agent left running hides no failure");
  assert.equal(f({ ...there, busy: true }), undefined);
  assert.equal(f({ ...there, failed: undefined }), undefined);
});

describe("in a running Filament", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = scratchDir("open-threads-");
  const held = gate();
  const S = (/** @type {string} */ id) => `/api/sessions/${encodeURIComponent(id)}`;
  const sessions = () => /** @type {any} */ (shim.app).sessions;
  const stillOpen = () => /** @type {any} */ (shim.app).stillOpen;
  const make = (/** @type {string} */ title, /** @type {string} */ thread = "") => sessions().create({ cwd: root, model: "agent/brain-model", title, preset: "plain", ...(thread ? { thread } : {}) }).id;
  /** @param {string} id @param {string} text */
  const turn = async (id, text) => void (await (await shim.api(`${S(id)}/turns`, { method: "POST", body: { content: text, stream: false } })).text());
  /** @param {string} id @param {string} lead @param {string} brief */
  const briefed = async (id, lead, brief) => void (await (await shim.api(`${S(id)}/turns`, { method: "POST", body: { content: [briefBlock({ from: lead, title: "A part", brief })], thread: true, stream: false } })).text());
  /** How often a chat's newest request says a thread failed. @param {string} word  a word of that chat's own */
  const saidIn = (word) => JSON.stringify(up.received.filter((r) => JSON.stringify(r.body).includes(word)).at(-1)?.body ?? "").split("threads failed since you last heard").length - 1;

  before(async () => {
    up = await fakeUpstream(async (call) => {
      const text = JSON.stringify(call.body ?? "");
      if (text.includes("BREAKS")) return { status: 400, json: { type: "error", error: { type: "invalid_request_error", message: "the part cannot be done" } } };
      if (text.includes("STAYS")) await held.promise;
      const last = call.body?.messages?.at(-1);
      const asked = Array.isArray(last?.content) ? last.content : [];
      const looks = JSON.stringify(last ?? "").includes("look around") && !asked.some((/** @type {any} */ b) => b?.type === "tool_result");
      if (looks) return anthropicReply("", { model: "brain-model", stop: "tool_use", blocks: [{ type: "tool_use", id: `tu_${call.n}`, name: "bash", input: { command: "echo hi" } }] });
      return anthropicReply("DONE", { model: "brain-model" });
    });
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    held.open();
    await shim.stop();
    await up.close();
  });

  // (fails before: yes — a thread that failed after its first reply told its lead nothing: it read as at rest)
  test("a thread's failed turn reaches its lead's next step once, and stands in its list until the thread goes on", async () => {
    const lead = make("Lead MARKLEAD");
    await turn(lead, "MARKLEAD start");
    const bad = make("The docs", lead);
    const good = make("The lexer", lead);
    const apart = make("Put away", lead);
    await briefed(bad, lead, "BREAKS");
    await briefed(apart, lead, "BREAKS");
    await briefed(good, lead, "fine");
    assert.equal((await shim.api(`${S(apart)}/archive`, { method: "POST", body: {} })).status, 200);
    await until(() => sessions().threadsOpen(lead).some((/** @type {any} */ t) => t.failed) || null, "the failed thread");
    assert.deepEqual(sessions().threadsOpen(lead).map((/** @type {any} */ t) => [t.id, t.failed?.turn, /cannot be done/.test(t.failed?.why)]), [[bad, 1, true]]);
    await turn(lead, "MARKLEAD look around");
    assert.equal(saidIn("MARKLEAD look around"), 1);
    await turn(lead, "MARKLEAD look around again");
    assert.equal(saidIn("MARKLEAD look around again"), 1, "kept where it was said, and said no second time");
    assert.ok(stillOpen().keys(lead).some((/** @type {string} */ k) => k === `thread:${bad}:failed:1`), "the list after a compaction says it");
  });

  // (fails before: yes — another thread's failure let go of what was told of one that stood nowhere just then)
  test("a failure told once stays told while its thread is put away or out of reach, whatever fails meanwhile; so does one dismissed", async () => {
    const lead = make("Lead three");
    await turn(lead, "MARKTHREE start");
    const one = make("The first", lead);
    const two = make("The second", lead);
    await briefed(one, lead, "BREAKS");
    await turn(lead, "MARKTHREE look around");
    assert.equal(saidIn("MARKTHREE look around"), 1);
    const put = async (/** @type {string} */ id, /** @type {boolean} */ away) => assert.equal((await shim.api(`${S(id)}/settings`, { method: "PATCH", body: { patch: { display: { archived: away } } } })).status, 200);
    await put(one, true);
    await briefed(two, lead, "BREAKS");
    await turn(lead, "MARKTHREE look around at the second");
    assert.equal(saidIn("MARKTHREE look around at the second"), 2, "the second's failure is news");
    await put(one, false);
    await turn(lead, "MARKTHREE look around once more");
    assert.equal(saidIn("MARKTHREE look around once more"), 2, "the first's is none");
    const key = `thread:${one}:failed:1`;
    stillOpen().dismiss(lead, [key]);
    await put(one, true);
    await turn(lead, "MARKTHREE and on");
    await put(one, false);
    assert.ok(!stillOpen().keys(lead).includes(key), "a line taken off the list stays off it");
    assert.ok(stillOpen().keys(lead).includes(`thread:${two}:failed:1`));
  });

  test("a thread whose first reply comes back by letter tells its failure by that letter alone", async () => {
    const lead = make("Lead four");
    await turn(lead, "MARKFOUR start");
    const t = make("The letter", lead);
    await briefed(t, lead, "BREAKS");
    stillOpen().threadTold(lead, t, 1);
    await turn(lead, "MARKFOUR look around");
    assert.equal(saidIn("MARKFOUR look around"), 0);
    assert.ok(stillOpen().keys(lead).includes(`thread:${t}:failed:1`), "and it stands in the list");
  });

  test("a thread at work stands in the list while it works, and leaves it as it rests", async () => {
    const lead = make("Lead two");
    const t = make("The parser", lead);
    const over = briefed(t, lead, "STAYS");
    await until(() => stillOpen().keys(lead).includes(`thread:${t}:working`) || null, "the thread at work");
    held.open();
    await over;
    await until(() => !stillOpen().keys(lead).length || null, "nothing open");
  });
});
