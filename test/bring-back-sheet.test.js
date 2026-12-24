// @ts-check
// Bring back changes, the page's part (src/ui/harness/bring-back-sheet.js, lib/bring-back.js) in a stand-in page, over
// calls the test answers: what it reads in words; the files both changed, each with its choice; the other lists a page
// at a time; one press that puts them; what could not be put named before the sheet goes; what was fetched let go of as
// it closes; and what the chat's bar says after. The server's side is test/bring-back.test.js's.
import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { gate, until } from "./helpers/wait.js";
import { bothWords, bringCalls, bringWords, bringingWords, broughtWords, choicesOf, lastBringWords, leftWords, sizesOf } from "../src/ui/harness/lib/bring-back.js";
import { bringBackSheet } from "../src/ui/harness/bring-back-sheet.js";

const g = /** @type {any} */ (globalThis);
const from = { id: "mac", name: "Studio" };
/** What the server says was read. @param {{ plain?: any, open?: any, left?: any[], sheet?: any }} [o] */
const read = ({ plain = {}, open = {}, left = [], sheet = {} } = {}) => ({ plan: { begun: false, merged: 0, plain, open, states: {}, bytes: 0, left }, commits: 0, secrets: [], troubles: [], troublesMore: 0, ...sheet });
/** @param {string} state @param {any} [o] @returns {any} */
const bringing = (state, o = {}) => ({ bring: "b1", of: "t1", state, at: 1000, from, sheet: null, outcome: null, progress: null, link: null, error: null, ...o });
const file = (/** @type {string} */ path, /** @type {any} */ o = {}) => ({ path: `project/${path}`, why: "both", act: "wait", open: true, meta: false, merged: false, there: { size: 2048, mtime: 2 }, here: { size: 1024, mtime: 1 }, ...o });

describe("the words", () => {
  test("what came: how many a press puts, what waits for a word, and the lists nobody has to answer", () => {
    const w = bringWords(bringing("asked", { sheet: read({ plain: { new: 2, changed: 1200, gone: 1 }, open: { wait: 1, merge: 2 } }) }));
    assert.deepEqual([w.takes, w.both, w.none, w.press], [1205, 3, false, "Bring back 1,205 files"]);
    assert.deepEqual(w.parts, [{ of: "changed", head: "Changed on Studio", n: 1200 }, { of: "new", head: "New on Studio", n: 2 }, { of: "gone", head: "Deleted on Studio", n: 1 }]);
    assert.equal(w.said, "1 file changed on both stays as it is here till you say which.");
    assert.equal(bringWords(bringing("asked", { sheet: read() })).none, true);
    assert.equal(bringWords(bringing("asked", { sheet: read({ open: { keep: 2 } }) })).press, "Keep 2 files as they are here");
  });

  test("commits made there, secrets, and what could not come are said", () => {
    const w = bringWords(bringing("asked", {
      sheet: read({ plain: { new: 1 }, left: [{ path: "project/a.txt", why: "HELD" }], sheet: { commits: 2, secrets: ["project/.env"], troubles: [{ path: "project/x", why: "it cannot be read" }], troublesMore: 4 } }),
    }));
    assert.deepEqual(w.notes, [
      "2 commits made on Studio come as changed files: the commits themselves stay there.",
      ".env stays on Studio: it looks like a file with secrets.",
      "5 files on Studio could not come: x (it cannot be read) and 2 more.",
    ]);
    assert.deepEqual(w.left, ["a.txt: another program holds it: close that program"]);
    assert.equal(leftWords({ path: "project/b", why: "EIO" }), "b: it could not be written (EIO)");
  });

  test("a file both changed: what happened to it, and what can be said of it", () => {
    const [both, gone, deleted] = [file("a", { merged: true }), file("b", { there: null }), file("c", { here: null })];
    assert.deepEqual([both, gone, deleted, file("d.meta", { why: "" })].map((f) => bothWords(f, "Studio")), ["Changed on Studio and here", "Deleted on Studio, changed here", "Changed on Studio, deleted here", "Its .meta file changed on Studio and here"]);
    assert.deepEqual([both, gone].map((f) => sizesOf(f, "Studio", (at) => `14:0${at}`)), ["Studio: 2 KB, 14:02 · here: 1 KB, 14:01", "here: 1 KB, 14:01"]);
    assert.deepEqual(choicesOf(both, "Studio").map((c) => c.label), ["Decide later", "Both changes", "Take Studio's", "Keep this one"]);
    assert.deepEqual(choicesOf(gone, "Studio").map((c) => c.label), ["Decide later", "Delete it here", "Keep this one"]);
    assert.deepEqual(choicesOf(deleted, "Studio").map((c) => c.label), ["Decide later", "Take Studio's", "Leave it deleted"]);
  });

  test("on its way, and a machine that does not answer", () => {
    assert.equal(bringingWords(bringing("reading", { progress: { phase: "look", files: 12400 } })), "Looking for what changed on Studio: 12,400 files so far…");
    assert.equal(bringingWords(bringing("reading", { progress: { phase: "send", files: 84, bytes: 2 * 1024 ** 3, doneBytes: 1024 ** 3 } })), "Fetching what changed: 1.0 GB of 2.0 GB, 84 files…");
    assert.equal(bringingWords(bringing("reading", { link: { up: false } })), "Studio does not answer: it goes on as soon as it does…");
    assert.equal(bringingWords(bringing("putting", { progress: { done: 3 } })), "Putting them in place: 3 files so far…");
  });

  test("the chat's bar: nothing before the first, what the last came to with Undo, and one that stopped half way with Go on", () => {
    const clock = () => "14:20";
    const outcome = { files: 12, merged: 1, waits: 2, left: [] };
    assert.equal(lastBringWords(null, clock), null);
    assert.equal(lastBringWords({ now: bringing("asked"), last: null }, clock), null);
    assert.deepEqual(lastBringWords({ now: null, last: bringing("done", { outcome }) }, clock), { words: "Brought back 12 files at 14:20, 1 with both changes, 2 changed on both still wait for you.", undo: "b1", again: "" });
    assert.deepEqual(lastBringWords({ now: null, last: bringing("undone", { outcome: { ...outcome, back: 11, left: [{}] } }) }, clock), { words: "11 files taken back at 14:20, 1 file left as it is.", undo: "", again: "" });
    assert.deepEqual(lastBringWords({ now: bringing("putting", { error: { words: "the disk is full" } }), last: bringing("done", { bring: "b0", outcome }) }, clock), { words: "the disk is full.", undo: "b1", again: "b1" });
    assert.equal(broughtWords(bringing("done", { outcome: { files: 0, merged: 0, waits: 0, left: [] } })), "The files here stay as they are");
  });
});

test("the calls: a look by the app where it hears this page, the rest by this Filament", async () => {
  /** @type {any[]} */
  const asked = [];
  const calls = bringCalls({ api: async (path, init) => void asked.push([init?.method || "GET", path, init?.body]), bridge: async (p) => (asked.push(p), { ok: true, json: {} }) });
  await calls.look({ machine: "mac", transfer: "t1", bring: "b1" });
  await calls.files("t1", { bring: "b1", of: "open", after: "project/a b" });
  await calls.choose("t1", { bring: "b1", path: "project/a", act: "take" });
  await calls.put("t1", "b1");
  assert.deepEqual(asked, [
    { op: "bring", machine: "mac", transfer: "t1", bring: "b1" },
    ["GET", "/moves/t1/bring/files?bring=b1&of=open&after=project%2Fa%20b", undefined],
    ["POST", "/moves/t1/bring/choose", { bring: "b1", path: "project/a", act: "take" }],
    ["POST", "/moves/t1/bring/put", { bring: "b1" }],
  ]);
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

  /** The sheet, reading; `comes` says what the server says next, as the events feed does. @param {{ files?: (o: any) => any, put?: () => any, choose?: () => any }} [o] */
  const opened = ({ files = () => ({ files: [], next: "" }), put, choose = () => null } = {}) => {
    /** @type {any[]} */
    const asked = [];
    /** @type {string[]} */
    const done = [];
    /** @type {(m: any) => void} */
    let hears = () => {};
    let n = 0;
    /** @type {any} */
    let now = null;
    const says = () => ({ of: "t1", now, last: null });
    /** @type {any} */
    const calls = {
      get: async () => says(),
      look: async (/** @type {any} */ o) => (asked.push(["look", o.bring]), (now = bringing("reading", { bring: o.bring })), says()),
      files: async (/** @type {string} */ t, /** @type {any} */ o) => (asked.push(["files", o.of, o.after]), files(o)),
      choose: async (/** @type {string} */ t, /** @type {any} */ o) => (asked.push(["choose", o.path, o.act]), await choose(), says()),
      put: async (/** @type {string} */ t, /** @type {string} */ bring) => (asked.push(["put", bring]), put ? put() : ((now = bringing("putting", { bring, sheet: now.sheet })), says())),
      cancel: async (/** @type {string} */ t, /** @type {string} */ bring) => void asked.push(["cancel", bring]),
    };
    const d = bringBackSheet({ transfer: "t1", machine: from, since: "14:02", folder: "CrabGame", calls, newBring: () => `b${++n}`, clock: (at) => `14:0${at}`, hear: (fn) => ((hears = fn), () => void (hears = () => {})), onDone: (said) => void done.push(said) });
    const all = (/** @type {string} */ sel) => /** @type {any[]} */ ([...doc.document.body.querySelectorAll(sel)]);
    return {
      d, asked, done, all,
      comes: (/** @type {string} */ state, /** @type {any} */ o = {}) => ((now = bringing(state, { bring: `b${n}`, ...o })), hears({ type: "chat-bring", bring: says() })),
      said: () => all(".mv-said")[0].textContent,
      goBtn: () => all(".zc-dialog-foot .zc-btn").at(-1),
      btn: (/** @type {string} */ label) => all(".zc-btn").find((b) => b.textContent.includes(label)),
    };
  };
  const click = (/** @type {any} */ el) => el.dispatchEvent(new Event("click"));

  test("it reads, says what it reads, and puts what came by one press", async () => {
    const s = opened();
    await until(() => s.said().startsWith("Looking for what changed on Studio"), "the read said");
    assert.equal(s.goBtn().disabled, true);
    s.comes("asked", { sheet: read({ plain: { new: 2, changed: 1 } }) });
    assert.equal(s.goBtn().textContent, "Bring back 3 files");
    assert.equal(s.goBtn().disabled, false);
    assert.deepEqual(s.all(".zc-collapsible-trigger").map((t) => t.textContent), ["Changed on Studio (1)", "New on Studio (2)"]);
    click(s.goBtn());
    await until(() => s.said().startsWith("Putting them in place"), "it is put");
    s.comes("done", { outcome: { files: 3, merged: 0, waits: 0, left: [] } });
    assert.deepEqual(s.done, ["Brought back 3 files"]);
    assert.deepEqual(s.asked, [["look", "b1"], ["put", "b1"]], "what was put is not let go of");
  });

  test("a file both changed waits for a word: one by one, or all at once", async () => {
    const s = opened({ files: (o) => (o.after ? { files: [file("b.txt", { there: null })], next: "" } : { files: [file("a.txt", { merged: true, act: "merge" })], next: "project/a.txt" }) });
    await until(() => s.asked.length === 1, "it reads");
    s.comes("asked", { sheet: read({ open: { merge: 1, wait: 1 } }) });
    await until(() => s.all("select").length === 1, "the first page");
    assert.equal(s.all("select")[0].value, "merge");
    click(s.btn("Show more"));
    await until(() => s.all("select").length === 2, "the second page");
    const list = s.all(".bb-list")[0];
    const [, b] = s.all("select");
    b.value = "keep";
    b.dispatchEvent(new Event("change"));
    await until(() => s.all("select")[1]?.value === "keep" && !s.all("select")[1].disabled, "what was said stands");
    assert.ok(s.all(".bb-list")[0] === list && s.all("select")[1] === b, "the list and its rows stay where the person is in them");
    click(s.btn("Take all Studio's"));
    await until(() => s.all("select").every((x) => x.value === "take") && !s.goBtn().disabled, "said of all");
    assert.deepEqual(s.asked.slice(1), [["files", "open", ""], ["files", "open", "project/a.txt"], ["choose", "project/b.txt", "keep"], ["choose", undefined, "take"]]);
    s.d.close();
  });

  test("several said at once go one after another; one that is not taken stands as it was, and why is said beside the list", async () => {
    const answers = [gate(), /** @type {ReturnType<typeof gate<any>>} */ (gate())];
    let n = 0;
    const s = opened({ files: () => ({ files: [file("a.txt"), file("b.txt")], next: "" }), choose: () => answers[n++].promise });
    await until(() => s.asked.length === 1, "it reads");
    s.comes("asked", { sheet: read({ plain: { new: 1 }, open: { wait: 2 } }) });
    await until(() => s.all("select").length === 2, "the files");
    const picks = s.all("select");
    for (const p of picks) {
      p.value = "keep";
      p.dispatchEvent(new Event("change"));
    }
    await until(() => s.asked.length === 3, "the first said");
    assert.deepEqual([picks.map((p) => [p.value, !!p.disabled]), s.goBtn().disabled], [[["keep", false], ["keep", false]], true], "shown at once, and nothing goes before all are taken");
    answers[0].open();
    await until(() => s.asked.length === 4, "then the second");
    answers[1].open(Promise.reject(new Error("Studio does not answer")));
    await until(() => s.said() === "Studio does not answer", "why");
    assert.deepEqual([s.all("select").map((p) => p.value), s.goBtn().disabled], [["keep", "wait"], false]);
    picks[1].value = "take";
    n = 0;
    picks[1].dispatchEvent(new Event("change"));
    await until(() => !/does not answer/.test(s.said()) && !s.goBtn().disabled, "said again, and the words gone");
    assert.deepEqual(s.asked.slice(2).map(([, path, act]) => [path, act]), [["project/a.txt", "keep"], ["project/b.txt", "keep"], ["project/b.txt", "take"]]);
    s.d.close();
  });

  test("two said of one file at once: the last one that was taken stands", async () => {
    /** @type {Array<() => any>} */
    const answers = [];
    const s = opened({ files: () => ({ files: [file("a.txt")], next: "" }), choose: () => answers.shift()?.() });
    await until(() => s.asked.length === 1, "it reads");
    s.comes("asked", { sheet: read({ plain: { new: 1 }, open: { wait: 1 } }) });
    await until(() => s.all("select").length === 1, "the file");
    const says = async (/** @type {string[]} */ ...acts) => {
      for (const act of acts) {
        const [pick] = s.all("select");
        pick.value = act;
        pick.dispatchEvent(new Event("change"));
      }
      await until(() => !s.goBtn().disabled, "all of it heard");
      return s.all("select")[0].value;
    };
    const no = () => Promise.reject(new Error("Studio does not answer"));
    answers.push(no, () => null);
    assert.equal(await says("keep", "take"), "take");
    answers.push(no, no);
    assert.equal(await says("keep", "wait"), "take");
    answers.push(() => null, no);
    assert.equal(await says("keep", "wait"), "keep");
    s.d.close();
  });

  test("opened in another place, this one says so and can look anew; a page is asked for once however often it is pressed", async () => {
    const page = gate();
    const s = opened({ files: async (o) => (o.after ? (await page.promise, { files: [file("b.txt")], next: "" }) : { files: [file("a.txt")], next: "project/a.txt" }) });
    await until(() => s.asked.length === 1, "it reads");
    s.comes("asked", { sheet: read({ open: { wait: 2 } }) });
    await until(() => s.all("select").length === 1, "the first page");
    const more = s.btn("Show more");
    click(more);
    click(more);
    page.open();
    await until(() => s.all("select").length === 2, "the second");
    assert.equal(s.asked.filter(([op]) => op === "files").length, 2);
    s.comes("reading", { bring: "another" });
    assert.match(s.said(), /opened in another place/);
    assert.deepEqual([s.all("select").length, s.goBtn().disabled], [0, true]);
    click(s.btn("Try again"));
    await until(() => s.asked.at(-1)[0] === "look", "looked at anew");
    assert.equal(s.btn("Try again"), undefined);
    s.d.close();
  });

  test("a list that could not be read is read again by a press", async () => {
    let fails = true;
    const s = opened({ files: () => { if (fails) throw new Error("no answer"); return { files: [file("a.txt")], next: "" }; } });
    await until(() => s.asked.length === 1, "it reads");
    s.comes("asked", { sheet: read({ open: { wait: 1 } }) });
    await until(() => s.said() === "no answer", "why");
    fails = false;
    click(s.btn("Read the list again"));
    await until(() => s.all("select").length === 1, "the file");
    s.d.close();
  });

  test("nothing changed there: it says so, and nothing can be put; closed, what was fetched goes", async () => {
    const s = opened();
    await until(() => s.asked.length === 1, "it reads");
    s.comes("asked", { sheet: read() });
    assert.match(s.said(), /^Nothing changed in the project on Studio/);
    assert.equal(s.goBtn().disabled, true);
    s.d.close();
    assert.deepEqual(s.asked.at(-1), ["cancel", "b1"]);
  });

  test("closed while they are put, that goes on", async () => {
    const s = opened();
    await until(() => s.asked.length === 1, "it reads");
    s.comes("asked", { sheet: read({ plain: { new: 1 } }) });
    s.comes("putting");
    s.d.close();
    assert.deepEqual(s.asked, [["look", "b1"]]);
  });

  test("what could not be put is named, and the sheet stays till the person closes it", async () => {
    const s = opened();
    await until(() => s.asked.length === 1, "it reads");
    s.comes("asked", { sheet: read({ plain: { changed: 2 } }) });
    s.comes("done", { outcome: { files: 1, merged: 0, waits: 0, left: [{ path: "project/a.dll", why: "HELD" }] } });
    assert.deepEqual(s.all(".mo-note").map((p) => p.textContent), ["a.dll: another program holds it: close that program"]);
    assert.match(s.said(), /^Brought back 1 file, 1 file could not be put\./);
    assert.deepEqual([s.done, s.goBtn().hidden], [[], true]);
  });

  test("files that changed here since they were shown are read anew; another failure is said", async () => {
    const answer = gate();
    const s = opened({ put: () => answer.promise.then(() => Promise.reject(Object.assign(new Error("they changed"), { body: { changed: true } }))) });
    await until(() => s.asked.length === 1, "it reads");
    s.comes("asked", { sheet: read({ plain: { changed: 2 } }) });
    click(s.goBtn());
    assert.equal(s.goBtn().disabled, true, "pressed once");
    answer.open();
    await until(() => s.asked.length === 3, "read anew");
    assert.deepEqual(s.asked.at(-1), ["look", "b2"]);
    s.comes("failed", { error: { code: "SPACE", words: "This disk is full" } });
    assert.equal(s.said(), "This disk is full");
    click(s.btn("Try again"));
    await until(() => s.asked.at(-1)[1] === "b3", "tried again");
    s.d.close();
  });
});
