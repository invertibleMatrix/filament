// @ts-check
// Continue on another machine, what the person sees once it is on its way: the card over the box at each state, its
// presses left as they are while only its figures move; the words over the box, in the left bar and by the chat's name
// where it is another machine's or came from one; and the row in the conversation there, after the turn it followed.
// The sheet is test/move-on-sheet.test.js's; what the server says of a chat gone, test/chat-handover.test.js's.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { awayHint, awayRowWords, awayWords, cameFromWords, moveCardOf, onwardWords, refusedWords, silentWords } from "../src/ui/harness/lib/move-on.js";
import { createMoveCard } from "../src/ui/harness/conversation/move-card.js";
import { placeBoundary } from "../src/ui/harness/conversation/history.js";
import { machineRowWords } from "../src/ui/harness/lib/labels.js";
import { chatMenuItems } from "../src/ui/harness/lib/chat-menu.js";
import { nowRows } from "../src/ui/harness/lib/now.js";

const GB = 1024 ** 3;
/** A move to Studio, as the feed says it. @param {string} state @param {Record<string, any>} [o] @returns {any} */
const move = (state, o = {}) => ({ transfer: "t", state, chat: "c1", to: { id: "mac", name: "Studio" }, read: true, progress: null, link: null, waits: null, words: null, error: null, ...o });
/** The steps of a card, each with where it stands. @param {any} m */
const steps = (m) => moveCardOf(m)?.steps.map((s) => `${s.name} ${s.at}`).join(", ");

describe("the card's words", () => {
  test("nothing to say while it is only looked at, once it is there, and when it was taken back whole", () => {
    for (const s of ["look", "asked", "done", "cancelled"]) assert.equal(moveCardOf(move(s)), null, s);
    assert.equal(moveCardOf(null), null);
    assert.equal(moveCardOf(move("failed", { read: false, error: { words: "x" } })), null, "a look that failed is the sheet's to say");
  });

  test("the files: how much of them is there, with Cancel", () => {
    const at = move("copying", { progress: { phase: "send", files: 1200, bytes: 4 * GB, doneFiles: 300, doneBytes: GB } });
    const card = moveCardOf(at);
    assert.deepEqual([card?.title, card?.share, card?.words, card?.acts, card?.tone], ["Continuing on Studio", 0.25, "1.0 GB of 4.0 GB, 1,200 files.", ["cancel"], ""]);
    assert.equal(steps(at), "Files now, Chat next, Open next");
    assert.deepEqual([moveCardOf(move("copying"))?.share, moveCardOf(move("copying"))?.words], [null, "It looks at what goes."]);
  });

  test("what it waits for is named, a machine that does not answer too; it can be cancelled till the chat is given", () => {
    const waits = move("waiting", { waits: [{ words: "Crab animation, whose turn runs" }, { words: "a compaction of Music" }] });
    assert.deepEqual([moveCardOf(waits)?.words, moveCardOf(waits)?.acts], ["It waits for Crab animation, whose turn runs; a compaction of Music.", ["cancel"]]);
    assert.equal(steps(waits), "Files done, Chat now, Open next");
    assert.equal(moveCardOf(move("copying", { link: { up: false, why: "asleep" } }))?.words, "Studio does not answer (asleep): it goes on as soon as it does.");
    const given = move("given");
    assert.deepEqual([steps(given), moveCardOf(given)?.words, moveCardOf(given)?.acts], ["Files done, Chat done, Open now", "Studio opens the chat.", []]);
  });

  test("one asked for from here says so of each end, and is cancelled from here", () => {
    const comes = { here: true, of: { id: "mac", name: "Studio" }, to: { id: "pc", name: "PC" }, chats: ["c1"], read: true };
    const card = (/** @type {any} */ o) => moveCardOf({ ...comes, ...o });
    assert.deepEqual([card({ state: "copying" })?.title, card({ state: "copying" })?.acts], ["Continuing here", ["cancel"]]);
    assert.equal(card({ state: "handing" })?.words, "The last changes go, and all of it is checked on this machine.");
    assert.equal(card({ state: "given" })?.words, "This machine opens the chat.");
    assert.match(String(card({ state: "copying", link: { up: false, why: "asleep" } })?.words), /^Studio does not answer \(asleep\)/);
    const failed = card({ state: "failed", error: { words: "no room" } });
    assert.deepEqual([failed?.title, failed?.words], ["The chat did not come from Studio", "No room. Nothing moved: the chat stays on Studio and goes on as it was."]);
    assert.match(String(card({ state: "given", error: { words: "it did not open" } })?.words), /The chat is this machine's already: it opens here/);
  });

  test("failed before it was given, nothing moved; after it, the chat is said to be that machine's and never here", () => {
    const failed = moveCardOf(move("failed", { error: { code: "SPACE", words: "Studio has no room left" } }));
    assert.deepEqual([failed?.title, failed?.words, failed?.acts, failed?.tone], ["The chat did not go to Studio", "Studio has no room left. Nothing moved: the chat stays here and goes on as it was.", ["again", "dismiss"], "err"]);
    const given = moveCardOf(move("given", { error: { code: "LINK", words: "Studio stopped answering" } }));
    assert.deepEqual([given?.words, given?.acts], ["Studio stopped answering. The chat is Studio's already: it opens there as soon as it can.", ["again"]]);
    assert.doesNotMatch(String(given?.words), /Nothing moved/);
    const left = moveCardOf(move("cancelled", { error: { code: "LEFT", words: "What came is still on Studio" } }));
    assert.deepEqual([left?.title, left?.words, left?.acts], ["The move to Studio was cancelled", "What came is still on Studio.", ["again", "dismiss"]]);
  });
});

test("a chat that is another machine's, or came from one, says so over its box, in the left bar and by its name", () => {
  const [given, held] = ["given", "held"].map((standing) => ({ standing, to: { id: "mac", name: "Studio" }, at: 5 }));
  const clock = (/** @type {number} */ at) => `14:0${at}`;
  assert.equal(awayWords(given, clock), "This chat continues on Studio since 14:05. The copy here is read only.");
  assert.equal(awayWords(held, clock), "This chat is on its way to Studio: it is read only until the move ends or is cancelled.");
  // Why its copy here is what shows, and that it went further since.
  assert.equal(silentWords(given), "Studio does not answer now, so this is the chat as it stood then.");
  assert.equal(refusedWords(given), "Studio does not let this window in now: pair it again in Settings › Machines. This is the chat as it stood then.");
  assert.equal(onwardWords({ to: { name: "Laptop" } }), "It went on from there to Laptop.");
  assert.deepEqual([awayHint(given), awayHint(held)], ["This chat is on Studio: write in it there", "This chat is on its way to Studio"]);
  assert.deepEqual([awayRowWords(given), awayRowWords(held), awayRowWords(null)], ["on Studio", "going to Studio", ""]);
  assert.match(cameFromWords({ name: "Laptop", at: Date.now() }), /^Continued here from Laptop, \S/);
  assert.match(cameFromWords({ name: "Laptop", at: Date.now(), beside: "/dev/game", why: "it is on arena" }), /\S\. It works beside \/dev\/game, not in it: it is on arena$/);
  assert.equal(cameFromWords(null), "");
  // Its menu here offers no second move of it: it goes on from the machine that has it.
  const chat = { has: true, pinned: false, archived: false, thread: false, live: false, viewOnly: false, away: "Studio" };
  const item = chatMenuItems(chat, /** @type {any} */ ({ moveOn: () => {} })).find((i) => i.label === "Continue on another machine…");
  assert.deepEqual([item?.disabled, item?.desc], [true, "it is Studio's: move it on from there"]);
});

test("the row there stands after the turn it followed and says from where; what was left out in its hover", () => {
  const at = Date.now();
  const row = { type: "machine", id: "t", at, afterTurn: 2, from: "Laptop", to: "Studio", left: ["node_modules", "dist"] };
  const turns = [1, 2, 3].map((n) => ({ n, boundaries: /** @type {any[]} */ ([]), boundariesAfter: /** @type {any[]} */ ([]) }));
  assert.equal(placeBoundary(turns, row), turns[2]);
  assert.deepEqual(turns.map((t) => t.boundaries.length + t.boundariesAfter.length), [0, 0, 1]);
  const last = [{ n: 2, boundaries: /** @type {any[]} */ ([]), boundariesAfter: /** @type {any[]} */ ([]) }];
  assert.equal(placeBoundary(last, row), last[0], "no turn after it yet");
  assert.match(machineRowWords(row).text, /^Continued on Studio, from Laptop · /);
  assert.equal(machineRowWords(row).title, "Left out, as it is made again here: node_modules and dist");
  assert.equal(machineRowWords({ ...row, left: [] }).title, "");
  assert.equal(machineRowWords({ ...row, left: ["dist"], held: [".env"] }).title, "Left out, as it is made again here: dist\nStayed on Laptop, and is not made again here: .env");
  // Back to a project that changed here too: whose stands, and where the person's own is.
  const back = { was: "D:\\data\\moves-kept\\t", aside: { files: 2, paths: ["project/src/crab.js", "project/boss.js"] }, saved: [{ tree: "project", name: "main", as: "main-on-laptop" }], notes: ["a tag stays"], left: [{ path: "project/held.txt", why: "HELD" }] };
  const branch = { name: "claw", from: "main" };
  assert.match(machineRowWords({ ...row, branch }).text, /^Continued on Studio, from Laptop, on the new branch claw · /);
  const failed = machineRowWords({ ...row, branch: { ...branch, not: "git said no" } });
  assert.deepEqual([failed.text, failed.notes], [machineRowWords(row).text, ["The new branch claw could not be made: git said no"]]);
  assert.deepEqual([machineRowWords(row).notes, machineRowWords({ ...row, back }).notes], [[], [
    "2 files you had changed here too: Laptop's stands, and yours is kept for 30 days in D:\\data\\moves-kept\\t (src/crab.js and boss.js)",
    "main had commits of its own here: they are on main-on-laptop",
    "a tag stays",
    "Not put here as Laptop had them: held.txt",
  ]]);
  assert.deepEqual(machineRowWords({ ...row, back: { was: "", aside: { files: 0, paths: [] }, saved: [], notes: [], left: [] } }).notes, []);
});

// Seen in a browser: the moment the move held each chat stood in Now as work, and as finished after it.
test("the moment a chat is judged at rest in is no work in Now; another holder's is", () => {
  const at = (/** @type {string} */ window) => nowRows(/** @type {any} */ ({ runs: [], folds: new Map(), threads: new Map(), holders: new Map([["c1", { window, since: 1 }]]), now: 2, chats: () => ({ title: "Crab", project: "app", when: 1, unread: false }), unread: new Set() }));
  assert.deepEqual([at("handover").works.length, at("move").works.length], [0, 1]);
});

describe("the card drawn", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  before(() => void (doc = stubDocument()));
  after(() => doc.restore());
  /** @param {any} el @param {string} cls @returns {any[]} */
  const all = (el, cls) => [...(el.classList?.contains(cls) ? [el] : []), ...[...(el.children || [])].flatMap((k) => all(k, cls))];

  test("its figures move and its Cancel stays the one the keyboard is on; pressed, it says which, and is off while that runs", () => {
    /** @type {string[]} */
    const acted = [];
    const card = createMoveCard({ onAct: (a) => void acted.push(a) });
    const at = (/** @type {number} */ done) => moveCardOf(move("copying", { progress: { phase: "send", files: 10, bytes: 10 * GB, doneFiles: done, doneBytes: done * GB } }));
    const cancel = () => all(card.el, "move-card-acts")[0].children[0];
    card.paint(at(2));
    const was = cancel();
    assert.equal(all(card.el, "move-card-bar")[0].getAttribute("aria-valuenow"), "20");
    card.paint(at(7));
    assert.equal(all(card.el, "move-card-bar")[0].getAttribute("aria-valuenow"), "70");
    assert.match(all(card.el, "move-card-words")[0].textContent, /^7\.0 GB of 10/);
    assert.equal(cancel(), was);
    was.click();
    assert.deepEqual(acted, ["cancel"]);
    card.paint(at(7), true);
    assert.equal(cancel().hasAttribute("disabled"), true);
    card.paint(null);
    assert.equal(card.el.classList.contains("hidden"), true);
  });
});
