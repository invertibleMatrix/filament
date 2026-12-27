// @ts-check
// The line over the box that says what the chat made and what its agent looked at (conversation/seen-line.js): drawn on
// the stub document, Filament's answers played by the test.
import { after, afterEach, before, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import { mockTimers } from "./helpers/clock.js";
import { stubDocument, stubFocus } from "./helpers/dom-stub.js";

/** @type {ReturnType<typeof stubDocument>} */
let dom;
/** @type {typeof import("../src/ui/harness/conversation/seen-line.js").createSeenLine} */
let createSeenLine;
before(async () => {
  dom = stubDocument();
  Object.assign(/** @type {any} */ (globalThis).window, { setInterval: () => 0, clearInterval() {} });
  ({ createSeenLine } = await import("../src/ui/harness/conversation/seen-line.js"));
});
after(() => dom.restore());
beforeEach(() => mockTimers(mock.timers, { apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

const artifact = (/** @type {string} */ name, /** @type {number} */ at, more = {}) => ({ kind: "artifact", key: `artifact:${name}`, name, title: name.toUpperCase(), icon: "doc", type: "doc", v: 1, at, turn: 1, call: "c", visual: null, helper: null, exchange: null, ...more });
const drawing = (/** @type {string} */ id, /** @type {number} */ at, more = {}) => ({ kind: "picture", key: `picture:${id}`, id, title: id, at, turn: 1, own: false, helper: null, exchange: null, ...more });
const group = (/** @type {number} */ turn, /** @type {string[]} */ names, more = {}) => ({ key: `turn:${turn}`, turn, at: turn * 10, pictures: names.map((n) => ({ ref: `${n}.png`, name: n, at: turn * 10 })), gone: 0, ...more });

/** The line, over a Filament that answers with `f.lists`; what it was asked and sent, and what was pressed in it. @param {any} lists */
function line(lists) {
  const f = { lists, asked: /** @type {string[]} */ ([]), sent: /** @type {any[]} */ ([]), did: /** @type {any[]} */ ([]), answer: /** @type {null | (() => Promise<any>)} */ (null), refuse: false };
  const l = createSeenLine({
    ask: async (chat) => (f.asked.push(chat), f.answer ? f.answer() : structuredClone(f.lists)),
    send: async (chat, change) => {
      f.sent.push(change);
      if (f.refuse) throw new Error("no");
      if (f.answer) return f.answer();
      const on = (/** @type {any} */ x) => {
        const c = (change.close || []).find((/** @type {any} */ y) => y.key === x.key);
        if (c && c.at >= x.at) x.closed = true;
        if ((change.open || []).includes(x.key)) delete x.closed;
        if (change.seen >= x.at) delete x.fresh;
      };
      for (const x of [...f.lists.made, ...f.lists.looked]) on(x);
      return structuredClone(f.lists);
    },
    words: (n) => `Message ${n}`,
    onOpen: (name) => f.did.push(["open", name]),
    onView: (x) => f.did.push(["view", x.id]),
    onShow: (x) => f.did.push(["show", x.key]),
    onError: (e) => f.did.push(["error", String(e)]),
  });
  const el = /** @type {any} */ (l.el);
  const settled = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  return Object.assign(f, {
    l, el, settled,
    read: async () => { mock.timers.tick(700); await settled(); },
    /** @param {string} sel */
    press: async (sel) => { const at = el.querySelector(sel); assert.ok(at, sel); at.dispatch("click"); await settled(); },
    /** The open list's ⋯ pressed: → its items' words, or the one named pressed. @param {string} [item] */
    more: async (item) => {
      el.querySelector('.seen-end [data-key="more"]').dispatch("click");
      const at = /** @type {any[]} */ (Array.from(document.querySelectorAll(".zc-menu .zc-menu-item")));
      const label = (/** @type {any} */ i) => (i.querySelector(".zc-menu-label-line") ?? i.querySelector(".zc-menu-text")).textContent;
      const said = at.map(label);
      if (!item) return document.querySelector(".zc-menu")?.remove(), said;
      const one = at.find((i) => label(i) === item);
      assert.ok(one, `${item} in ${said.join(", ")}`);
      one.dispatch("click");
      await settled();
      return said;
    },
    bar: () => el.querySelector(".seen-bar").textContent,
    rows: () => el.querySelectorAll(".seen-name").map((/** @type {any} */ x) => x.textContent),
    groups: () => el.querySelectorAll(".seen-group-words").map((/** @type {any} */ x) => x.textContent),
    strip: () => el.querySelectorAll(".seen-strip").flatMap((/** @type {any} */ s) => s.querySelectorAll("img").map((/** @type {any} */ i) => i.getAttribute("alt"))),
    hidden: () => el.classList.contains("hidden"),
    dots: () => el.querySelector(".seen-list").querySelectorAll(".seen-new").length,
  });
}

describe("the line of what was made and looked at", () => {
  test("not there while there is neither; then one line with both counts, the newest three pictures small, nothing open", async () => {
    const f = line({ made: [], looked: [] });
    f.l.show("a");
    assert.equal(f.hidden(), true);
    await f.read();
    assert.deepEqual([f.asked, f.hidden()], [["a"], true]);
    f.lists = { made: [artifact("notes", 20, { fresh: true }), drawing("curve", 10)], looked: [group(2, ["one", "two"]), group(1, ["three", "four"])] };
    f.l.soon();
    f.l.soon();
    await f.read();
    assert.equal(f.asked.length, 2, "asked once for both");
    assert.deepEqual([f.hidden(), f.bar(), f.rows()], [false, "Made 2Looked at 4", []]);
    assert.deepEqual(f.el.querySelector(".seen-stack").querySelectorAll("img").map((/** @type {any} */ i) => i.getAttribute("src")), ["two", "one", "four"].map((n) => `/api/runs/images/${n}.png`));
    assert.equal(f.el.querySelector(".seen-bar").querySelectorAll(".seen-new").length, 1, "something new");
    f.l.show(null);
    assert.equal(f.hidden(), true, "a chat not sent yet has none");
  });

  test("Made: opens what is pressed, shows where it was made; what was new is seen, its dot kept while the list is open", async () => {
    const f = line({ made: [artifact("notes", 20, { fresh: true }), drawing("difficulty_curve", 10), artifact("lost", 5, { turn: null })], looked: [] });
    f.l.show("a");
    await f.read();
    assert.equal(f.el.querySelector('[data-key="looked"]'), null, "nothing looked at: no word of it");
    await f.press('.seen-tab[data-key="made"]');
    assert.deepEqual(f.rows(), ["NOTES", "Difficulty curve", "LOST"]);
    assert.deepEqual([f.sent, f.dots()], [[{ seen: 20 }], 1]);
    await f.press('[data-key="artifact:notes"] .seen-name');
    await f.press('[data-key="picture:difficulty_curve"] [data-key="open"]');
    await f.press('[data-key="picture:difficulty_curve"] [data-key="show"]');
    assert.deepEqual(f.did, [["open", "notes"], ["view", "difficulty_curve"], ["show", "picture:difficulty_curve"]]);
    assert.equal(f.el.querySelector('[data-key="artifact:lost"] [data-key="show"]'), null, "made in no turn the chat holds");
    await f.press('.seen-tab[data-key="made"]');
    assert.equal(f.el.querySelector(".seen-list").classList.contains("hidden"), true, "a press again folds it");
    await f.press('.seen-tab[data-key="made"]');
    assert.equal(f.dots(), 0);
  });

  test("cleared: off the list, said with its Undo; its ⋯ shows it with Put back, and clears the whole; all cleared says so; it comes back once it changed", async () => {
    const f = line({ made: [artifact("notes", 20), artifact("plan", 10)], looked: [] });
    f.l.show("a");
    await f.read();
    await f.press('.seen-tab[data-key="made"]');
    await f.press('[data-key="artifact:notes"] [data-key="clear"]');
    assert.deepEqual([f.rows(), f.bar()], [["PLAN"], "Made 1Cleared NOTESUndoClose"]);
    assert.deepEqual(f.sent.at(-1), { close: [{ key: "artifact:notes", at: 20 }] });
    await f.press('[data-key="undo"] .seen-act');
    assert.deepEqual([f.rows(), f.sent.at(-1)], [["NOTES", "PLAN"], { open: ["artifact:notes"] }]);
    await f.more("Clear the list");
    assert.deepEqual(f.rows(), []);
    assert.equal(f.el.querySelector(".seen-empty").textContent, "Everything here is cleared. What the agent makes next shows here.");
    assert.equal(f.bar(), "Made 0Cleared 2 thingsUndoClose");
    await f.more("Show cleared (2)");
    assert.deepEqual(f.rows(), ["NOTES", "PLAN"]);
    await f.press('[data-key="artifact:plan"] [data-key="back"]');
    assert.deepEqual([f.el.querySelectorAll(".seen-row.is-closed").length, f.bar()], [1, "Made 1Close"]);
    // Published again: Filament says it is open.
    f.lists.made[0] = artifact("notes", 30, { v: 2, fresh: true });
    f.l.soon();
    await f.read();
    assert.deepEqual([f.bar(), await f.more()], ["Made 2Close", ["Clear the list"]]);
  });

  // (fails before: yes — the owner's of 12-27: the one press in the corner, meant to close the list, emptied it)
  test("Close, in the line's corner, folds the list and changes nothing on it; what empties it is in its ⋯ alone", async (t) => {
    t.after(stubFocus());
    const f = line({ made: [artifact("notes", 20)], looked: [group(1, ["a"])] });
    document.body.append(f.el);
    f.l.show("a");
    await f.read();
    for (const tab of ["made", "looked"]) {
      await f.press(`.seen-tab[data-key="${tab}"]`);
      const end = f.el.querySelector(".seen-end").querySelectorAll("button");
      assert.deepEqual(end.map((/** @type {any} */ b) => b.getAttribute("data-key")), ["more", "fold"], "Close last");
      end.at(-1).dispatch("click");
      await f.settled();
      assert.deepEqual([f.el.querySelector(".seen-list").classList.contains("hidden"), f.bar(), f.sent], [true, "Made 1Looked at 1", []]);
      assert.equal(/** @type {any} */ (document.activeElement)?.getAttribute("data-key"), tab, "the keys on its word");
    }
  });

  test("Looked at: under each message, the newest open, one at a time, the newest picture first; what is no longer kept is said", async () => {
    const f = line({ made: [], looked: [group(3, ["a", "b"]), group(1, ["c"], { gone: 2 })] });
    f.l.show("a");
    await f.read();
    await f.press('.seen-tab[data-key="looked"]');
    assert.deepEqual([f.groups(), f.strip()], [["Message 3", "Message 1"], ["b", "a"]]);
    await f.press('[data-key="turn:1"] .seen-group-head');
    assert.deepEqual(f.strip(), ["c"]);
    assert.equal(f.el.querySelector('[data-key="turn:1"] .seen-count').getAttribute("title"), "2 more pictures no longer kept");
    assert.match(f.el.querySelector('[data-key="turn:1"] .seen-count').textContent, /^1 picture · /);
    await f.press('[data-key="turn:1"] .seen-group-head');
    assert.deepEqual(f.strip(), [], "pressed again it folds");
    await f.press('[data-key="turn:3"] [data-key="clear"]');
    assert.deepEqual([f.groups(), f.bar()], [["Message 1"], "Looked at 1Cleared 2 picturesUndoClose"]);
  });

  test("what is new is said seen once: refused, it is said again as the list is next opened, and the person is told nothing", async () => {
    const f = line({ made: [artifact("notes", 20, { fresh: true })], looked: [] });
    f.l.show("a");
    await f.read();
    // Refused, as the chat's move holds it: its lists are still read.
    f.refuse = true;
    await f.press('.seen-tab[data-key="made"]');
    for (let i = 0; i < 5; i++) await f.read();
    assert.deepEqual([f.sent, f.did, f.dots()], [[{ seen: 20 }], [], 1]);
    assert.ok(f.asked.length <= 3, "read again once, not over and over");
    await f.press('.seen-tab[data-key="made"]');
    assert.equal(f.el.querySelector(".seen-bar").querySelectorAll(".seen-new").length, 1, "still news");
    f.refuse = false;
    await f.press('.seen-tab[data-key="made"]');
    assert.deepEqual(f.sent, [{ seen: 20 }, { seen: 20 }]);
    // Something newer meanwhile is seen in its turn.
    f.lists.made.unshift(artifact("plan", 30, { fresh: true }));
    f.l.soon();
    await f.read();
    assert.deepEqual(f.sent.at(-1), { seen: 30 });
  });

  test("the keys stay in the list as what they pressed goes: on the next row's name, on the last one's, else on the open tab", async (t) => {
    t.after(stubFocus());
    const f = line({ made: [artifact("a", 30), artifact("b", 20), artifact("c", 10)], looked: [] });
    document.body.append(f.el);
    f.l.show("a");
    await f.read();
    await f.press('.seen-tab[data-key="made"]');
    const at = () => /** @type {any} */ (document.activeElement)?.textContent;
    const close = async (/** @type {string} */ key) => {
      f.el.querySelector(`[data-key="artifact:${key}"] [data-key="clear"]`).focus();
      await f.press(`[data-key="artifact:${key}"] [data-key="clear"]`);
    };
    await close("b");
    assert.equal(at(), "C");
    await close("c");
    assert.equal(at(), "A");
    await close("a");
    assert.equal(at(), "Made 0");
    // By the pointer: no row is lit that it is not over.
    await f.press('[data-key="undo"] .seen-act');
    const x = f.el.querySelector('[data-key="artifact:a"] [data-key="clear"]');
    x.matches = () => false;
    x.focus();
    x.dispatch("click");
    await f.settled();
    assert.equal(at(), "Made 0");
  });

  test("a read begun before a mark never undoes it; a mark refused is said, and the lists read again; another chat's answer is its own", async () => {
    const f = line({ made: [artifact("notes", 20), artifact("plan", 10)], looked: [] });
    f.l.show("a");
    await f.read();
    await f.press('.seen-tab[data-key="made"]');
    // A read on its way as the person clears one: it says both are open.
    const old = structuredClone(f.lists);
    /** @type {((x: any) => void)[]} */
    const answers = [];
    f.answer = () => new Promise((r) => answers.push(r));
    f.l.soon();
    await f.read();
    await f.press('[data-key="artifact:notes"] [data-key="clear"]');
    assert.deepEqual(f.rows(), ["PLAN"], "drawn at once");
    answers[0](old);
    await f.settled();
    assert.deepEqual(f.rows(), ["PLAN"]);
    // Nothing is read while a mark is on its way.
    f.l.soon();
    await f.read();
    assert.equal(answers.length, 2);
    answers[1]({ made: [{ ...old.made[0], closed: true }, old.made[1]], looked: [] });
    await f.settled();
    // Refused: said, and read again.
    f.answer = () => Promise.reject(new Error("no"));
    await f.press('[data-key="artifact:plan"] [data-key="clear"]');
    assert.deepEqual(f.did, [["error", "Error: no"]]);
    f.answer = null;
    await f.read();
    assert.deepEqual([f.rows(), f.bar()], [["NOTES", "PLAN"], "Made 2Close"], "nothing cleared, so nothing to undo");
    // Shown again, a chat's lists stand at once; its read lands on it alone.
    f.l.show("b");
    assert.equal(f.hidden(), true);
    f.l.show("a");
    assert.deepEqual([f.hidden(), f.bar(), f.rows()], [false, "Made 2", []], "what was open is not opened again");
  });
});
