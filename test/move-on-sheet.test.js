// @ts-check
// Continue on another machine, its sheet (src/ui/harness/move-on-sheet.js) in a stand-in page, over calls the test
// answers: each machine's row as it answers, a slow one holding no other's; the best one picked and said so, or the
// person's pick kept; what goes and what stays in words; what is made again there, ticked to go; what is in the way;
// Continue by the print the person saw, one that no longer stands shown anew; and what was only looked at let go of as
// the sheet closes. The server's side is test/chat-handover.test.js's.
import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { gate, until } from "./helpers/wait.js";
import * as core from "../src/core/stays-behind.js";
import { IGNORED, TAKE_IGNORED, bestOf, comingOf, comingWords, commitWords, moveCalls, newBranchWords, offerWords, placeWords, sheetWords, startWords, turnsWords, waysWords } from "../src/ui/harness/lib/move-on.js";
import { moveOnSheet } from "../src/ui/harness/move-on-sheet.js";

const g = /** @type {any} */ (globalThis);
const GB = 1024 ** 3;
/** A machine that takes chats, as its row says it. @param {string} id @param {Record<string, any>} [o] @returns {any} */
const machine = (id, o = {}) => ({ id, name: id, answers: true, words: null, cpus: 10, load1: 1, busy: null, memFree: 8 * GB, memTotal: 16 * GB, models: ["m-1"], personCopy: false, maker: null, clones: null, ...o });

/** A sheet as the server read it. @param {Record<string, any>} [o] @returns {any} */
const read = ({ files = {}, project = {}, there = {}, counts = {}, ...o } = {}) => ({
  project: { files: 1200, bytes: 3 * GB, ...project },
  files: { files: 1200, bytes: 3 * GB, folders: 80, stays: [{ path: "project/node_modules", kind: "node", made: true, bytes: 5 * 1024 ** 2, why: "the package manager downloads it again" }], staysMore: 0, ...files },
  there: { folder: "/work/Game", instead: null, system: "macOS 26", free: 200 * GB, models: { "m-1": true }, ...there },
  chats: [{ id: "c1" }], counts: { turns: 38, messages: 90, compactions: 1, memories: 12, memoriesStay: 0, ...counts },
  beside: [], servers: [], standing: [], worktrees: [], leaving: { summary: null, form: null, switches: false }, mode: "auto", blockers: [], notes: [], ...o,
});

describe("the words", () => {
  const move = (/** @type {any} */ sheet) => ({ to: { id: "mac", name: "Studio" }, sheet });

  test("a chat alone: what goes, what stays, and what is made again there", () => {
    const w = sheetWords(move(read()));
    assert.deepEqual(w.goes, [
      { head: "The conversation", sub: "38 turns · 1 compaction" },
      { head: "A copy of the project", sub: "1,200 files, 3.0 GB, uncommitted work with them" },
      { head: "Its goal, task graph and memories", sub: "12 memories about this chat" },
      { head: "Its model", sub: "m-1, as Studio runs it" },
      { head: "Its permission mode", sub: "Full access" },
    ]);
    assert.equal(sheetWords(move(read({ mode: null }))).goes.at(-1)?.sub, "As Studio's settings say");
    assert.deepEqual(w.stays, [
      { head: "The project here", sub: "Nothing of it is moved or deleted" },
      { head: "Your sign-ins and keys", sub: "Studio uses its own" },
    ]);
    assert.deepEqual(w.folders, [{ path: "project/node_modules", name: "node_modules", sub: "5.0 MB · the package manager downloads it again", as: "made", none: false }]);
  });

  test("what git ignores is named by its size, the largest first and all of it before them, and what one Filament leaves is what the other says", () => {
    assert.deepEqual([IGNORED, TAKE_IGNORED], [core.IGNORED, core.TAKE_IGNORED]);
    const ignored = (/** @type {string} */ name, /** @type {number} */ bytes) => ({ path: `project/${name}`, kind: "ignored", made: false, bytes, why: "git ignores it" });
    const [dist, ...logs] = [ignored("dist", 25 * GB), ...Array.from({ length: 8 }, (_, i) => ignored(`${i}.log`, 1024))];
    const secret = { path: "project/.env", kind: "secret", made: false, bytes: 12, why: "it holds a secret" };
    const w = sheetWords(move(read({ files: { stays: [secret, dist, ...logs], ignored: { count: 40, bytes: 25 * GB + 39 * 1024 } } })));
    assert.deepEqual(w.folders.map((f) => [f.path, f.name, f.sub, f.as]), [
      ["project/.env", ".env", "12 bytes · it holds a secret", "missed"], [":ignored", "All of it", "25.0 GB", "ignored"], ["project/dist", "dist", "25.0 GB", "ignored"],
      ...[0, 1, 2, 3, 4].map((i) => [`project/${i}.log`, `${i}.log`, "1 KB", "ignored"]),
    ]);
    assert.equal(w.ignoredMore, "and 34 more, 34 KB");
    const one = sheetWords(move(read({ files: { stays: [dist], ignored: { count: 1, bytes: 25 * GB } } })));
    assert.deepEqual([one.folders.map((f) => f.name), one.ignoredMore], [["dist"], ""]);
    const said = (/** @type {any} */ files) => offerWords(move(read({ files }))).map((l) => l.words).find((l) => l.startsWith("Left out"));
    assert.equal(said({ stays: [secret, dist, ...logs], ignored: { count: 40, bytes: 25 * GB } }), "Left out: .env, not made again there; dist, 0.log, 1.log, 2.log and 36 more, 25.0 GB that git ignores.");
    assert.equal(said({ stays: [dist], ignored: { count: 1, bytes: 25 * GB } }), "Left out: dist, 25.0 GB that git ignores.");
  });

  test("a lead with its threads, and everything that stays", () => {
    const w = sheetWords(move(read({
      chats: Array.from({ length: 10 }, (_, i) => ({ id: `c${i}` })), counts: { turns: 1, compactions: 0, memories: 0, memoriesStay: 3 }, there: { models: { "m-1": true, "m-2": true } },
      beside: ["Game-crab", "Game-arena"], servers: ["figma", "linear"], standing: ["alwaysRun", "loop.addedFolders"], worktrees: [{ folder: "/w/x", branch: "x" }],
    })));
    assert.deepEqual(w.goes.map((r) => r.sub), ["1 turn · 9 child threads with it", "1,200 files, 3.0 GB, uncommitted work with them · with Game-crab and Game-arena beside it", "Exactly as they are", "m-1, m-2, as Studio runs them", "Full access"]);
    assert.deepEqual(w.stays.slice(1), [
      { head: "Your sign-ins and keys", sub: "Sign in again there for figma, linear" },
      { head: "What you always allow in these chats", sub: "Studio asks you again" },
      { head: "More folders you let these chats read", sub: "They are this machine's" },
      { head: "Your other memories", sub: "3 memories not about these chats" },
      { head: "1 worktree", sub: "None of these chats works in them" },
    ]);
  });

  test("the folders that go beside the project are named, the first six of them", () => {
    const beside = (/** @type {string[]} */ names) => sheetWords(move(read({ beside: names }))).goes[1].sub.split(" · ").at(-1);
    assert.deepEqual([beside(["a"]), beside(["a", "b"]), beside(["a", "b", "c"]), beside([..."abcdefgh"])], ["with a beside it", "with a and b beside it", "with a, b and c beside it", "with a, b, c, d, e, f and 2 more folders beside it"]);
  });

  const clone = (/** @type {any} */ o = {}) => ({ folder: "/dev/game", branch: "main", way: "in", no: { in: "", beside: "" }, commits: 3, ...o });
  const copied = { copied: { files: 2, bytes: 12 * 1024 ** 2 } };
  test("a machine that has the project already: the ways into it, why one is not to be had, and what goes by git", () => {
    assert.equal(waysWords(move(read())), null);
    const ways = (/** @type {any} */ c, /** @type {any} */ o = {}) => waysWords(move(read({ clone: clone(c), ...o })))?.ways.map((w) => [w.way, w.sub, w.on, w.off]);
    assert.equal(waysWords(move(read({ clone: clone() })))?.head, "Studio has this project already. The chat works");
    assert.deepEqual(ways({}), [["in", "main gets your 3 commits", true, false], ["beside", "A git worktree. The project's folder there stays as it is", false, false], ["copy", "All of the project goes", false, false]]);
    assert.deepEqual([ways({ commits: 0 })?.[0][1], ways({}, { branch: { on: "main", name: "claw" } })?.[0][1]], ["On main", "On the new branch claw"]);
    assert.equal(ways({ way: "copy" })?.[0][1], "main gets your 3 commits, in /dev/game");
    const changed = "it has changes of its own that are not committed";
    assert.deepEqual(ways({ way: "beside", no: { in: changed, beside: "" } })?.[0], ["in", `Not now: ${changed}`, false, true]);
    const goes = (/** @type {any} */ c, /** @type {any} */ o = {}) => sheetWords(move(read({ clone: clone(c), project: copied, ...o }))).goes[1];
    assert.deepEqual(goes({}), { head: "The project's work", sub: "3 commits and your uncommitted work, by git · 2 files git does not track, 12.0 MB" });
    assert.deepEqual(goes({ commits: 0 }, { project: { copied: { files: 0, bytes: 0 } }, beside: ["Game-crab"] }), { head: "The project's work", sub: "Your uncommitted work, by git · with Game-crab beside it" });
    assert.equal(goes({ commits: null, way: "beside" }).sub, "Your commits and uncommitted work, by git · 2 files git does not track, 12.0 MB", "the clone has one that is not known here");
    assert.equal(goes({ way: "copy" }).head, "A copy of the project");
    const said = (/** @type {any} */ c) => offerWords(move(read({ clone: clone(c), project: copied })))[0].words;
    assert.equal(said({}), "Its project's work goes with it: 3 commits and your uncommitted work, by git, and 2 files git does not track, 12.0 MB, into the project there, at /work/Game. The project here stays, and the chat here is then read only.");
    assert.match(said({ way: "beside", no: { in: changed, beside: "" } }), /, into a git worktree beside the project there, at \/work\/Game \(not into the project's own folder: it has changes of its own that are not committed\)\. /);
    assert.match(said({ way: "copy" }), /^A copy of its project goes with it: /);
  });

  test("the machine that suits the chat best: idle before memory, one its model does not answer on last, one in the way never", () => {
    const [busy, idle] = [machine("busy", { load1: 9, memFree: 16 * GB }), machine("idle", { load1: 1, memFree: GB })];
    assert.equal(bestOf([busy, idle], "m-1")?.id, "idle");
    assert.equal(bestOf([busy, { ...idle, models: ["other"] }], "m-1")?.id, "busy");
    assert.equal(bestOf([busy, { ...idle, words: "no full access" }], "m-1")?.id, "busy");
    assert.equal(bestOf([machine("a", { words: "no" })], "m-1"), null);
    assert.equal(placeWords(idle, "m-1"), "90% idle · 1.0 GB of memory free · m-1 answers there");
    assert.equal(placeWords({ ...idle, models: ["other"] }, "m-1"), "90% idle · 1.0 GB of memory free · m-1 does not answer there");
    assert.equal(placeWords(machine("x", { cpus: null, load1: null, memFree: null, models: [] }), "m-1"), "It answers");
    assert.equal(placeWords(machine("x", { answers: false, words: "Studio does not answer" }), "m-1"), "Studio does not answer");
  });

  test("back into the project it left: what changed alone goes, and what both changed is named with whose stands", () => {
    const back = { folder: "/w/Game", repositories: 1, files: [{ path: "project/src/crab.txt", here: { size: 2048 }, there: { size: 1024 } }, { path: "project/old.txt", here: null, there: { size: 1024 } }], more: 0 };
    const s = read({ files: { gone: 1 }, project: { files: 3, bytes: 4096 }, servers: ["figma"], standing: ["alwaysRun", "loop.addedFolders"], leaving: { form: "fold" }, back });
    const goes = move(s);
    assert.deepEqual(sheetWords(goes).goes[1], { head: "What changed in the project", sub: "3 files, 4 KB, uncommitted work with them · 1 file deleted here" });
    assert.deepEqual(sheetWords(goes).both, { head: "Changed on both machines. The one here goes into place, and Studio's own is kept there for 30 days.", files: [{ name: "src/crab.txt", sub: "2 KB here · 1 KB on Studio" }, { name: "old.txt", sub: "deleted here · 1 KB on Studio" }], more: 0 });
    // The same one asked for from the machine it comes to: each end by its name there.
    const comes = { ...goes, here: true, to: { id: "pc", name: "PC" }, of: { id: "mac", name: "Studio" } };
    const w = sheetWords(comes);
    assert.deepEqual(w.goes.slice(1).map((r) => r.sub), ["3 files, 4 KB, uncommitted work with them · 1 file deleted on Studio", "12 memories about this chat", "m-1, as this machine runs it", "Full access"]);
    assert.deepEqual(w.stays, [
      { head: "The project there", sub: "Nothing of it is moved or deleted" },
      { head: "Your sign-ins and keys", sub: "Sign in again here for figma" },
      { head: "What you always allow in this chat", sub: "This machine asks you again" },
      { head: "More folders you let this chat read", sub: "They are Studio's" },
    ]);
    assert.deepEqual([w.both?.head, w.both?.files[1].sub], ["Changed on both machines. Studio's comes into place, and yours is kept here for 30 days.", "deleted on Studio · 1 KB here"]);
    assert.match(startWords(comes), /starts a new session on this machine/);
    assert.match(commitWords(comes), /^Commits you made here meanwhile are kept/);
    assert.equal(commitWords(move(read())), "");
    const none = sheetWords({ ...comes, sheet: read({ files: { gone: 0 }, project: { files: 0, bytes: 0 }, back: { ...back, files: [] } }) });
    assert.deepEqual([none.goes[1].sub, none.both], ["Nothing since the chat came to Studio", null]);
  });

  test("a new branch: what becomes of the one it starts from; and which one the project here stands on once the chat is home", () => {
    assert.equal(newBranchWords({ on: "main", name: "claw" }), "claw starts where main stands now, your uncommitted work with it: main stays as it is.");
    assert.equal(newBranchWords({ on: null, name: "claw" }), "claw starts where the project stands now, your uncommitted work with it.");
    const comes = (/** @type {any} */ back) => ({ here: true, of: { id: "mac", name: "Studio" }, to: { id: "pc", name: "PC" }, sheet: read({ back }) });
    assert.equal(turnsWords(move(read())), "");
    assert.equal(turnsWords(comes({ folder: "/w", files: [], turns: { from: "main", to: "claw" } })), "The project here goes from main to claw, the branch the chat works on: main stays as it is.");
  });

  test("what the chat starts from there is said where there is something to say", () => {
    assert.equal(startWords(move(read())), "");
    assert.equal(startWords(move(read({ leaving: { summary: { way: "self", by: "Claude Code" } } }))), "Claude Code writes a summary here first, so its new session on Studio reads less");
    assert.match(startWords(move(read({ leaving: { summary: null, form: "fold" } }))), /from this chat's own record/);
  });
});

// (fails before: yes — nothing said of a chat that never was here that it comes)
test("a chat on its way here, by its own move or its lead's, the newest; what its row says of it", () => {
  const m = (/** @type {any} */ o) => ({ here: true, of: { id: "M-Studio", name: "Studio" }, chat: "c1", chats: ["c1", "t1"], state: "copying", at: 1, ...o });
  const [old, now, gone, other] = [m({ state: "failed" }), m({ at: 2 }), m({ here: false, at: 3 }), m({ of: { id: "m-box" }, at: 4 })];
  for (const chain of ["c1", "t1"]) assert.equal(comingOf([old, now, gone, other], "m-studio", chain), now);
  assert.equal(comingOf([old, now, gone, other], "m-studio", "c2"), null);
  assert.equal(comingOf([m({ chats: undefined })], "m-studio", "c1")?.chat, "c1", "before that machine said which chats go");
  assert.deepEqual([null, now, m({ state: "given" }), old].map(comingWords), ["", "coming here", "coming here", "did not come here"]);
});

test("the calls: by the app where it hears this page, its refusal thrown with its answer; else the server's own", async () => {
  /** @type {any[]} */
  const asked = [];
  const api = async (/** @type {string} */ path, /** @type {any} */ init) => void asked.push([init?.method || "GET", path, init?.body]);
  const own = moveCalls({ api });
  await own.look({ machine: "mac", chat: "c1", transfer: "t", folder: "", take: [], leave: [], branch: "", way: "" });
  await own.again({ machine: "mac", transfer: "t" });
  await own.here({ machine: "mac", chat: "c1", transfer: "t", folder: "", take: [], leave: [], branch: "", way: "" });
  assert.deepEqual(asked.splice(2), [["POST", "/moves/here", { at: { id: "mac" }, chat: "c1", transfer: "t", folder: "", take: [], leave: [], branch: "", way: "" }]]);
  assert.deepEqual(asked.splice(0), [["POST", "/moves", { chat: "c1", transfer: "t", folder: "", take: [], leave: [], branch: "", way: "", to: { id: "mac" } }], ["POST", "/moves/t/again", {}]]);
  /** @type {any} */
  let answer = { ok: true, status: 200, json: { machines: [{ id: "mac", name: "Studio" }] } };
  /** @type {any[]} */
  const heard = [];
  const app = moveCalls({ api, bridge: async (p) => (heard.push(p), answer) });
  assert.deepEqual((await app.places()).map((p) => p.name), ["Studio"]);
  answer = { ok: false, status: 409, words: "Studio gives no full access", json: { code: "ACCESS" } };
  await assert.rejects(app.look({ machine: "mac", chat: "c1", transfer: "t", folder: "", take: [], leave: [], branch: "", way: "" }), (/** @type {any} */ e) => e.message === "Studio gives no full access" && e.body.code === "ACCESS");
  // Taken back is asked here at once, whether that machine answers or not; by a new way in only where it is left over there.
  await app.cancel({ machine: "mac", transfer: "t" });
  assert.deepEqual([asked.splice(0), heard.map((p) => p.op)], [[["POST", "/moves/t/cancel", {}]], ["places", "look"]]);
  answer = null;
  await app.cancel({ machine: "mac", transfer: "t", left: true });
  assert.deepEqual([asked.splice(0), heard.at(-1)], [[["POST", "/moves/t/cancel", {}]], { op: "cancel", machine: "mac", transfer: "t" }], "a page the app does not hear asks the server");
});

describe("the sheet", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  const had = g.HTMLElement;
  before(() => {
    doc = stubDocument();
    g.HTMLElement = class {};
  });
  after(() => {
    doc.restore();
    if (had === undefined) delete g.HTMLElement;
    else g.HTMLElement = had;
  });
  afterEach(() => doc.document.body.replaceChildren());

  /**
   * The sheet over the machines given, each a row or a promise of one. What the server holds of a move is \`moves\`, by its
   * transfer; \`tell\` says one moved on, as the events feed does.
   * @param {Record<string, any>} rows @param {{ comes?: { id: string, name: string }, first?: string, sheet?: (o: any) => any, live?: boolean, go?: (t: string, o: any) => any, looks?: () => any, pickAfterMs?: number }} [o]  `looks`: what a look waits for
   */
  const opened = (rows, { comes, first, sheet = () => read(), live = false, go, looks = () => null, pickAfterMs = 5 } = {}) => {
    /** @type {Map<string, any>} */
    const moves = new Map();
    /** @type {any[]} */
    const asked = [];
    /** @type {any[]} */
    const going = [];
    /** @type {(m: any) => void} */
    let hears = () => {};
    let paired = 0;
    let n = 0;
    const tell = (/** @type {string} */ transfer, /** @type {any} */ more) => {
      moves.set(transfer, { ...moves.get(transfer), ...more });
      hears({ type: "chat-move", move: { transfer, ...more } });
    };
    /** @type {any} */
    const calls = {
      places: async () => Object.keys(rows).map((id) => ({ id, name: id })),
      place: async (/** @type {string} */ id) => rows[id],
      look: async (/** @type {any} */ o) => {
        asked.push(["look", o]);
        await looks();
        moves.set(o.transfer, { transfer: o.transfer, to: { id: o.machine, name: o.machine }, state: "look", progress: null, sheet: null, print: "" });
        setTimeout(() => moves.get(o.transfer)?.state === "look" && tell(o.transfer, { state: "asked", sheet: sheet(o), print: `print ${++n}` }), 1);
      },
      here: async (/** @type {any} */ o) => {
        await calls.look(o);
        asked.at(-1)[0] = "here";
        Object.assign(moves.get(o.transfer), { here: true, of: { id: o.machine, name: o.machine }, to: { id: "pc", name: "PC" } });
      },
      get: async (/** @type {string} */ t) => {
        if (!moves.has(t)) throw Object.assign(new Error("no such move"), { status: 404 });
        return structuredClone(moves.get(t));
      },
      go: async (/** @type {string} */ t, /** @type {any} */ o) => {
        asked.push(["go", t, o]);
        return go ? go(t, o) : { ...moves.get(t), state: "copying" };
      },
      cancel: async (/** @type {any} */ o) => void asked.push(["cancel", o]),
    };
    let t = 0;
    const d = moveOnSheet({ chat: { id: "c1", title: "Crab boss", model: "m-1", live }, comes, first, calls, newTransfer: () => `t${++t}`, hear: (fn) => ((hears = fn), () => void (hears = () => {})), onGoing: (m) => void going.push(m), onPair: () => void paired++, pickAfterMs });
    const body = doc.document.body;
    const all = (/** @type {string} */ sel) => /** @type {any[]} */ ([...body.querySelectorAll(sel)]);
    return {
      d, asked, going, tell, all, paired: () => paired,
      /** How one stands, with no word of it from the feed. */
      stands: (/** @type {string} */ transfer, /** @type {any} */ more) => void moves.set(transfer, { ...moves.get(transfer), ...more }),
      /** It is asked for as the page hears the server again, and does not answer. @param {string} transfer */
      fails: (transfer) => {
        const { get } = calls;
        calls.get = async (/** @type {string} */ t) => {
          if (t === transfer) throw new Error("no answer");
          return get(t);
        };
        hears({ type: "hello" });
      },
      forget: (/** @type {string} */ transfer) => (moves.delete(transfer), hears({ type: "hello" })),
      text: (/** @type {string} */ sel) => all(sel)[0]?.textContent ?? null,
      goBtn: () => all(".zc-dialog-foot .zc-btn").at(-1),
      machines: () => all(".mo-machine").map((r) => [r.querySelector("b").textContent, r.querySelector(".mo-sub").textContent, !r.querySelector(".zc-badge").hidden, r.querySelector("input").checked]),
      isRead: () => until(() => all(".zc-dialog-foot .zc-btn").at(-1)?.disabled === false, "the sheet read"),
      pick: (/** @type {string} */ name) => all(".mo-machine").find((r) => r.querySelector("b").textContent === name).querySelector("input").dispatchEvent(new Event("change")),
    };
  };

  test("the best machine is picked and read by itself; Continue goes by the print the person saw", async () => {
    const s = opened({ Studio: machine("Studio"), Laptop: machine("Laptop", { load1: 8 }), Old: machine("Old", { answers: false, words: "Old does not answer" }) });
    assert.equal(s.goBtn().disabled, true, "nothing to go before a sheet stands");
    await s.isRead();
    assert.deepEqual(s.machines().map(([name, , best, on]) => [name, best, on]), [["Studio", true, true], ["Laptop", false, false], ["Old", false, false]]);
    assert.equal(s.machines()[2][1], "Old does not answer");
    assert.deepEqual(s.asked, [["look", { machine: "Studio", chat: "c1", transfer: "t1", folder: "", take: [], leave: [], branch: "", way: "" }]]);
    assert.equal(s.all(".mv-name").length, 1, "no branch where there is nothing to make one of");
    assert.equal(s.goBtn().textContent, "Continue on Studio");
    assert.deepEqual(s.all(".mo-col").map((c) => c.querySelector(".chg-sect").textContent), ["Goes", "Stays here"]);
    s.goBtn().click();
    await until(() => s.going.length === 1, "on its way");
    assert.deepEqual(s.asked.slice(1), [["go", "t1", { print: "print 1", summary: true }]], "nothing of it cancelled as the sheet closed");
    assert.equal(s.all(".zc-dialog").length, 0);
  });

  test("asked for one machine, that one is picked though another suits it better", async () => {
    const s = opened({ Studio: machine("Studio"), Laptop: machine("Laptop", { load1: 8 }) }, { first: "Laptop" });
    await s.isRead();
    assert.deepEqual(s.machines().map(([name, , best, on]) => [name, best, on]), [["Studio", true, false], ["Laptop", false, true]]);
  });

  test("continue here: the machine that has the chat is asked at once, and the yes names the folder it was given to", async () => {
    const back = { folder: "/w/Game", repositories: 1, files: [{ path: "project/crab.txt", here: { size: 2048 }, there: { size: 1024 } }], more: 2 };
    const s = opened({ Laptop: machine("Laptop") }, { comes: { id: "Studio", name: "Studio" }, sheet: () => read({ back, there: { folder: "/w/Game" } }) });
    await s.isRead();
    assert.deepEqual(s.asked, [["here", { machine: "Studio", chat: "c1", transfer: "t1", folder: "", take: [], leave: [], branch: "", way: "" }]]);
    assert.deepEqual([s.machines(), s.goBtn().textContent, s.all(".mo-machines")[0].hidden], [[], "Continue here", true]);
    assert.deepEqual(s.all(".mo-col").map((c) => c.querySelector(".chg-sect").textContent), ["Comes", "Stays on Studio"]);
    assert.deepEqual([s.text(".bb-line"), s.text(".mo-folders p")], ["crab.txt2 KB on Studio · 1 KB here", "and 2 more"]);
    s.goBtn().click();
    await until(() => s.going.length === 1, "on its way");
    assert.deepEqual(s.asked.slice(1), [["go", "t1", { print: "print 1", summary: true, folder: "/w/Game" }]]);
  });

  test("one closed unanswered is let go of on the machine that has the chat", async () => {
    const s = opened({}, { comes: { id: "Studio", name: "Studio" } });
    await s.isRead();
    s.d.close();
    assert.deepEqual(s.asked.slice(1), [["cancel", { machine: "Studio", transfer: "t1", comes: true }]]);
  });

  test("a machine that answers late holds no other, and never takes the pick back; the person's own pick is kept", async () => {
    const late = gate();
    const s = opened({ Slow: late.promise, Laptop: machine("Laptop", { load1: 8 }) });
    await s.isRead();
    assert.deepEqual(s.machines().map(([name, why, , on]) => [name, why === "Asking it…", on]), [["Slow", true, false], ["Laptop", false, true]]);
    late.open(machine("Slow"));
    await until(() => s.machines()[0][2], "said the better one");
    assert.equal(s.machines()[1][3], true, "picked all the same");
    s.pick("Slow");
    await until(() => s.goBtn().textContent === "Continue on Slow" && !s.goBtn().disabled, "the other's sheet");
    s.pick("Laptop");
    assert.equal(s.goBtn().disabled, false, "read once, shown at once");
    assert.equal(s.asked.length, 2);
    s.d.close();
    assert.deepEqual(s.asked.slice(2).map(([op, o]) => [op, o.machine]), [["cancel", "Laptop"], ["cancel", "Slow"]], "what was only looked at is let go of");
  });

  // (fails before: yes — a sheet closed right after its Continue took back the move it began)
  test("closed while its yes is on its way, the move goes all the same", async () => {
    const answer = gate();
    const s = opened({ Studio: machine("Studio") }, { go: () => answer.promise.then(() => ({ transfer: "t1", to: { name: "Studio" }, state: "copying" })) });
    await s.isRead();
    s.goBtn().click();
    s.d.close();
    answer.open();
    await until(() => s.going.length, "the move");
    assert.deepEqual([s.going[0].state, s.asked.map((/** @type {any[]} */ x) => x[0])], ["copying", ["look", "go"]]);
  });

  test("a folder made again there is ticked to go, and stays on the list to be left out again; a folder typed is asked for", async () => {
    const s = opened({ Studio: machine("Studio") }, { sheet: (o) => read({ files: o.take.length ? { stays: [] } : {}, there: { folder: o.folder || "/work/Game" } }) });
    await s.isRead();
    const tick = () => s.all(".mo-tick input")[0];
    assert.deepEqual([s.all(".mo-tick").length, tick().checked], [1, false]);
    tick().checked = true;
    tick().dispatchEvent(new Event("change"));
    assert.equal(s.goBtn().disabled, true, "not by a sheet that no longer says what goes");
    await s.isRead();
    assert.deepEqual([s.asked.at(-1)[1].take, s.all(".mo-tick").length, tick().checked], [["project/node_modules"], 1, true]);
    const folder = s.all(".mv-name")[0];
    folder.value = "/work/Other";
    folder.dispatchEvent(new Event("change"));
    await s.isRead();
    assert.deepEqual([s.asked.at(-1)[1].folder, s.asked.at(-1)[1].take, s.all(".mv-name")[0].value], ["/work/Other", ["project/node_modules"], "/work/Other"]);
  });

  test("where the project is there already: one of the ways picked is read for; another folder typed asks for the way anew", async () => {
    const sheet = (/** @type {any} */ o) => read({
      project: { copied: { files: 0, bytes: 0 } }, there: { folder: o.folder || (o.way === "copy" ? "/work/Game-2" : "/dev/game") },
      clone: { folder: "/dev/game", branch: "main", way: o.way || (o.folder && o.folder !== "/dev/game" ? "beside" : "in"), no: { in: "", beside: "" }, commits: 0 },
    });
    const s = opened({ Studio: machine("Studio") }, { sheet });
    await s.isRead();
    const ways = () => s.all('.mo-tick input[type="radio"]');
    const picks = async (/** @type {number} */ i) => (ways()[i].dispatchEvent(new Event("change")), await s.isRead(), [s.asked.at(-1)[1].way, s.asked.at(-1)[1].folder, ways().map((w) => w.checked)]);
    assert.deepEqual([s.asked.at(-1)[1].way, ways().map((w) => w.checked)], ["", [true, false, false]]);
    assert.deepEqual(await picks(1), ["beside", "/dev/game", [false, true, false]], "of that clone, whichever it is");
    assert.deepEqual(await picks(2), ["copy", "", [false, false, true]]);
    assert.deepEqual(await picks(0), ["in", "/dev/game", [true, false, false]]);
    const folder = s.all(".mv-name")[0];
    folder.value = "/work/Other";
    folder.dispatchEvent(new Event("change"));
    await s.isRead();
    assert.deepEqual([s.asked.at(-1)[1].way, s.asked.at(-1)[1].folder, ways().map((w) => w.checked)], ["", "/work/Other", [false, true, false]]);
    s.d.close();
  });

  test("a new branch is offered and off; a name typed is read for before the yes, one that is taken said; where none is offered it is asked for no more", async () => {
    const taken = { code: "BRANCH", words: "the project has a branch main already" };
    const s = opened({ Studio: machine("Studio") }, { sheet: (o) => (o.folder ? read({ back: { folder: o.folder, repositories: 1, files: [] }, there: { folder: o.folder } }) : read({ branch: { on: "main", name: o.branch }, blockers: o.branch === "main" ? [taken] : [] })) });
    await s.isRead();
    const field = () => s.all(".mv-name")[1];
    assert.deepEqual([field().value, field().getAttribute("placeholder"), field().getAttribute("aria-label")], ["", "None: it stays on main", "A new branch there"]);
    const types = (/** @type {any} */ at, /** @type {string} */ value) => ((at.value = value), at.dispatchEvent(new Event("input")));
    types(field(), " claw ");
    s.goBtn().click();
    assert.equal(s.goBtn().disabled, true, "read for that name first");
    await s.isRead();
    assert.deepEqual([s.asked.at(-1)[1].branch, field().value, s.all(".mv-where")[1].textContent], ["claw", "claw", newBranchWords({ on: "main", name: "claw" })]);
    types(field(), "main");
    field().dispatchEvent(new Event("change"));
    await until(() => s.text(".mv-said") === taken.words, "why not");
    assert.deepEqual([s.goBtn().disabled, s.all(".mv-where").length], [true, 1]);
    types(s.all(".mv-name")[0], "/work/Old");
    s.all(".mv-name")[0].dispatchEvent(new Event("change"));
    await s.isRead();
    assert.deepEqual(s.asked.slice(-2).map(([, o]) => [o.folder, o.branch]), [["/work/Old", "main"], ["/work/Old", ""]]);
    assert.equal(s.all(".mv-name").length, 1);
    s.d.close();
  });

  test("what is missing there is headed apart from what is made again there, and what holds nothing is no tick", async () => {
    const stays = [
      { path: "project/node_modules", kind: "node", made: true, bytes: 1024, why: "the package manager downloads it again" },
      { path: "project/.env", kind: "secret", made: false, bytes: 10, why: "it may hold secrets" },
      { path: "project/run.sock", kind: "live", made: true, bytes: 0, why: "a running program talks through it, and it holds nothing" },
    ];
    const s = opened({ Studio: machine("Studio") }, { sheet: () => read({ files: { stays, staysMore: 3 } }) });
    await s.isRead();
    assert.deepEqual(s.all(".mo-folders").map((g) => [g.querySelector(".chg-sect").textContent, g.querySelectorAll(".mo-tick").length]), [
      ["Left out, and not made again there. Tick one to send it too.", 1],
      ["Left out, as they are made again there. Tick one to send it too.", 1],
    ]);
    assert.ok(s.all(".mo-sub").some((p) => p.textContent === "and 3 more left out"));
    s.d.close();
  });

  test("a chat with no project to go says why alone, and nothing can be pressed", async () => {
    const s = opened({ Studio: machine("Studio") }, { sheet: () => ({ blockers: [{ code: "GONE", words: "Its folder is gone" }, { code: "AWAY", words: "One of its threads is elsewhere" }], notes: [{ words: "A note" }] }) });
    await until(() => s.text(".mv-said") === "Its folder is gone", "why");
    assert.deepEqual([s.goBtn().disabled, s.all(".mo-note").map((p) => p.textContent)], [true, ["A note", "One of its threads is elsewhere"]]);
    s.d.close();
  });

  test("asked for one machine, no other is picked in its place: while it is asked, nor where it cannot take the chat", async () => {
    const late = gate();
    const s = opened({ Slow: late.promise, Laptop: machine("Laptop") }, { first: "Slow" });
    await until(() => s.machines()[1]?.[2], "the others answered");
    assert.deepEqual([s.asked, s.machines().some((m) => m[3])], [[], false]);
    late.open(machine("Slow", { words: "Slow gives no full access" }));
    await until(() => s.text(".mv-said") === "Slow cannot take this chat now: pick another machine.", "why");
    assert.deepEqual([s.asked, s.goBtn().disabled], [[], true]);
    s.pick("Laptop");
    await s.isRead();
    s.d.close();
  });

  test("two choices at once: one look at a time, the last with both, and nothing to say yes to before it stands", async () => {
    const stays = ["a", "b"].map((n) => ({ path: `project/${n}`, kind: "cache", made: true, bytes: 1, why: "a cache" }));
    /** @type {ReturnType<typeof gate> | null} */
    let held = null;
    const s = opened({ Studio: machine("Studio") }, { sheet: (o) => read({ files: { stays: stays.filter((x) => !o.take.includes(x.path)) } }), looks: () => held?.promise });
    await s.isRead();
    held = gate();
    const tick = (/** @type {number} */ i) => {
      const t = s.all(".mo-tick input")[i];
      t.checked = true;
      t.dispatchEvent(new Event("change"));
    };
    tick(0);
    tick(1);
    s.tell("t1", { state: "asked", print: "the one before" });
    assert.deepEqual([s.asked.length, s.goBtn().disabled], [2, true]);
    held.open();
    await s.isRead();
    assert.deepEqual([s.asked.length, s.asked.at(-1)[1].take, s.all(".mo-tick input").map((t) => t.checked)], [3, ["project/a", "project/b"], [true, true]]);
    s.d.close();
  });

  test("what git ignores stands apart, all of it by one tick, which stays to be taken off again", async () => {
    const dist = { path: "project/dist", kind: "ignored", made: false, bytes: 25 * GB, why: "git ignores it" };
    const log = { ...dist, path: "project/run.log", bytes: 1024 };
    const s = opened({ Studio: machine("Studio") }, { sheet: (o) => read({ files: o.take.includes(":ignored") ? { stays: [], ignored: { count: 0, bytes: 0 } } : { stays: [dist, log], ignored: { count: 2, bytes: 25 * GB + 1024 } } }) });
    await s.isRead();
    const ticks = () => s.all(".mo-tick").map((t) => `${t.querySelector("input")?.checked ? "x" : "-"} ${t.textContent}`);
    assert.match(s.all(".mo-folders")[0].textContent, /^Left out, as git ignores it\. Tick one to send it too\./);
    assert.deepEqual(ticks(), ["- All of it25.0 GB", "- dist25.0 GB", "- run.log1 KB"]);
    const press = (/** @type {boolean} */ on) => {
      const t = s.all(".mo-tick input")[0];
      t.checked = on;
      t.dispatchEvent(new Event("change"));
    };
    press(true);
    await s.isRead();
    assert.deepEqual([s.asked.at(-1)[1].take, ticks()], [[":ignored"], ["x All of it25.0 GB"]]);
    press(false);
    await s.isRead();
    assert.deepEqual([s.asked.at(-1)[1].take, ticks().length], [[], 3]);
    s.d.close();
  });

  test("a look that is kept no more is asked for again", async () => {
    const s = opened({ Studio: machine("Studio") });
    await s.isRead();
    s.forget("t1");
    const old = "What was read here is too old to go by. Read it again.";
    await until(() => s.text(".mv-said") === old, "that it is gone");
    assert.deepEqual([s.goBtn().disabled, s.all(".mo-what")[0].classList.contains("is-stale")], [true, false]);
    s.all(".mo-what .zc-btn")[0].click();
    await s.isRead();
    // Let go of there meanwhile, and heard of by the feed.
    s.tell("t2", { state: "cancelled" });
    await until(() => s.text(".mv-said") === old, "that it was let go of");
    s.all(".mo-what .zc-btn")[0].click();
    await s.isRead();
    assert.deepEqual(s.asked.map(([op, o]) => [op, o.transfer]), [["look", "t1"], ["look", "t2"], ["look", "t3"]], "each a move of its own");
    s.d.close();
  });

  test("a yes that was heard counts though its answer is lost: the sheet goes, and the move goes on", async () => {
    for (const told of [true, false]) {
      const s = opened({ Studio: machine("Studio") }, { go: (t) => {
        if (told) s.tell(t, { state: "copying" });
        else s.stands(t, { state: "copying" });
        throw new Error("Studio does not answer");
      } });
      await s.isRead();
      s.goBtn().click();
      await until(() => s.going.length === 1, "on its way");
      assert.deepEqual([s.going[0].state, s.all(".zc-dialog").length, s.asked.filter(([op]) => op === "cancel")], ["copying", 0, []]);
    }
    // One that no longer stands there is read again.
    const s = opened({ Studio: machine("Studio") }, { go: () => { throw Object.assign(new Error("no such move"), { status: 404 }); } });
    await s.isRead();
    s.goBtn().click();
    await until(() => /too old to go by/.test(s.text(".mv-said") ?? ""), "that it is too old");
    assert.deepEqual([s.going, s.all(".mo-what .zc-btn").length], [[], 1]);
    s.d.close();
  });

  test("a machine's sheet is never under another's words, and its news is taken while another one is asked", async () => {
    const [slow, answer] = [gate(), /** @type {ReturnType<typeof gate<any>>} */ (gate())];
    let looks = 0;
    const s = opened({ Studio: machine("Studio"), Laptop: machine("Laptop", { load1: 8 }) }, { first: "Laptop", looks: () => (looks++ ? slow.promise : null), go: () => answer.promise });
    await s.isRead();
    s.pick("Studio");
    assert.deepEqual([s.all(".mo-what")[0].childNodes.length, s.goBtn().disabled], [0, true]);
    s.pick("Laptop");
    await s.isRead();
    s.goBtn().click();
    slow.open();
    await new Promise((r) => setTimeout(r, 20));
    answer.open(Promise.reject(Object.assign(new Error("not now"), { status: 409 })));
    await until(() => s.text(".mv-said") === "not now", "the refusal");
    s.pick("Studio");
    await s.isRead();
    s.d.close();
  });

  test("a folder half typed stays as the page hears the server again", async () => {
    const s = opened({ Studio: machine("Studio") });
    await s.isRead();
    const input = s.all(".mo-folder input")[0];
    input.value = "/work/Cra";
    input.dispatchEvent(new Event("input"));
    s.tell("t1", { state: "asked" });
    await until(() => s.all(".mo-folder input")[0] !== input, "drawn anew");
    assert.equal(s.all(".mo-folder input")[0].value, "/work/Cra");
    // The yes is to what the field says: it is read first, and asked again.
    await s.isRead();
    s.goBtn().click();
    await s.isRead();
    assert.deepEqual(s.asked.map((a) => a[0]), ["look", "look"]);
    assert.equal(s.asked[1][1].folder, "/work/Cra");
    s.goBtn().click();
    await until(() => s.asked.length === 3, "the yes");
    assert.equal(s.asked[2][0], "go");
    s.d.close();
  });

  test("what is said of a sheet that could not be heard again stands over the sheet, never alone with Continue", async () => {
    const s = opened({ Studio: machine("Studio"), Laptop: machine("Laptop", { load1: 8 }) }, { first: "Laptop" });
    await s.isRead();
    s.pick("Studio");
    await s.isRead();
    s.fails("t1");
    await new Promise((r) => setTimeout(r, 20)); // heard while the other machine's stands there
    s.pick("Laptop");
    await until(() => s.text(".mv-said") === "no answer", "what is said");
    assert.deepEqual([s.all(".mo-folder input").length, s.goBtn().disabled], [1, false]);
    s.d.close();
  });

  test("asked for a machine that is paired no more, it says so and picks none", async () => {
    const s = opened({ Studio: machine("Studio") }, { first: "Laptop" });
    await until(() => s.machines()[0]?.[1] !== "Asking it…", "the other one answered");
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([s.text(".mv-said"), s.asked], ["That machine is not paired with this one any more: pick another.", []]);
    s.d.close();
  });

  test("what is in the way is said and Continue stands off, a free folder one press away; how far the read is, meanwhile", async () => {
    const s = opened({ Studio: machine("Studio") }, { live: true, sheet: (o) => (o.folder ? read({ there: { folder: o.folder } }) : read({ there: { instead: "/work/Game 2" }, blockers: [{ code: "TAKEN", words: "/work/Game has files in it already" }, { code: "ROOM", words: "no room" }] })) });
    await until(() => s.asked.length === 1, "asked");
    await until(() => s.text(".mv-said") === "/work/Game has files in it already", "what is in the way");
    assert.deepEqual([s.goBtn().disabled, s.all(".mo-note.is-err").map((e) => e.textContent)], [true, ["no room"]]);
    s.all(".mo-folder .zc-btn")[0].click();
    s.tell("t1", { state: "look", progress: { files: 1500, bytes: 2 * GB } });
    assert.equal(s.text(".mv-said"), "Reading what would go: 1,500 files, 2.0 GB…");
    await s.isRead();
    assert.deepEqual([s.asked.at(-1)[1].folder, s.text(".mv-said")], ["/work/Game 2", "A turn runs now: the move waits until it ends."]);
  });

  test("a yes to what no longer stands shows what does, to be asked again; another refusal is said as it is", async () => {
    let refusals = 0;
    const s = opened({ Studio: machine("Studio") }, {
      go: (t) => {
        if (refusals++) throw new Error("Studio does not answer");
        setTimeout(() => s.tell(t, { state: "asked", print: "print new" }), 5);
        s.tell(t, { state: "look" });
        throw Object.assign(new Error("look at it again"), { body: { changed: true } });
      },
    });
    await s.isRead();
    s.goBtn().click();
    await until(() => s.text(".mv-said") === "What would go changed since you looked: this is how it stands now.", "shown anew");
    assert.equal(s.goBtn().disabled, false);
    s.goBtn().click();
    await until(() => s.text(".mv-said") === "Studio does not answer", "the refusal");
    assert.deepEqual([s.asked.at(-1)[2].print, s.goBtn().disabled, s.going], ["print new", false, []]);
  });

  test("a read that fails is said, and tried again; no machine kept leads to pairing one; none that can, said so", async () => {
    let fails = true;
    const s = opened({ Studio: machine("Studio") });
    await s.isRead();
    s.d.close();
    const f = opened({ Studio: machine("Studio") }, { sheet: () => (fails ? null : read()) });
    await until(() => f.asked.length === 1, "asked");
    f.tell("t1", { state: "failed", error: { code: "AWAY", words: "Studio stopped answering" } });
    await until(() => f.text(".mv-said") === "Studio stopped answering", "why");
    fails = false;
    f.all(".mo-what .zc-btn")[0].click();
    await f.isRead();
    f.d.close();
    const none = opened({});
    await until(() => none.all(".mo-machines .zc-btn").length === 1, "the way to pair one");
    none.all(".mo-machines .zc-btn")[0].click();
    assert.equal(none.paired(), 1);
    const no = opened({ A: machine("A", { words: "A gives no full access" }), B: machine("B", { answers: false, words: "B does not answer" }) });
    await until(() => no.text(".mv-said") === "No machine can take this chat now.", "none can");
    assert.deepEqual([no.asked, no.goBtn().disabled], [[], true]);
  });
});
