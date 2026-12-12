// @ts-check
// The page's update in place (src/ui/lib/dom.js `morph`, `morphChildren`, `on`; the owner's of 11-01: "when i hover
// over … buttons … they start blinking … quickly highlight and then unhighlight and cycle goes on and during that
// sometimes the clicks even don't pass through"). A part drawn again keeps every element that still stands for the same
// thing — the one under the pointer keeps its hover, a press that began on it ends on it — and the element kept acts on
// the newest draw: its attributes, its words and its handlers are the new draw's.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stubDocument } from "./helpers/dom-stub.js";
import { clocked, h, morph, morphChildren, moveIn, on, placeChildren, same, setHtml, standing, takeApart } from "../src/ui/lib/dom.js";

/** @type {ReturnType<typeof stubDocument>} */
let doc;
beforeEach(() => {
  doc = stubDocument();
});
afterEach(() => doc.restore());

/** The words under a node. @param {any} el */
const text = (el) => String(el.textContent);

test("taking a drawing apart releases every nested element and its handlers", () => {
  let clicks = 0;
  const onclick = () => clicks++;
  const a = h("button", { onclick }, "first");
  const b = h("button", { onclick }, "last");
  const group = h("div", {}, "before", a, "between", b, "after");
  const page = h("div", { onclick }, group, h("div"));
  for (const el of [a, b, page]) el.click();
  assert.equal(clicks, 3);
  takeApart(page);
  assert.equal(page.children.length, 0);
  assert.equal(group.children.length, 0);
  for (const el of [a, b, page]) el.click();
  assert.equal(clicks, 3);
});

describe("morph: a part drawn again keeps its elements", () => {
  // (fails before: yes — dom.js had no update in place: every list was drawn with replaceChildren, a new element each draw)
  test("a row drawn again is the same element, with the new draw's class, words, attributes and handler", () => {
    const heard = /** @type {string[]} */ ([]);
    const list = h("div", {}, h("div", { "data-key": "a", class: "row is-works", title: "old", onclick: () => heard.push("old") }, "working"));
    const row = list.childNodes[0];
    morphChildren(list, [h("div", { "data-key": "a", class: "row is-done", onclick: () => heard.push("new") }, "finished")]);
    assert.equal(list.childNodes[0], row, "the same element");
    assert.equal(row.className, "row is-done");
    assert.equal(text(row), "finished");
    assert.equal(row.getAttribute("title"), null, "an attribute the new draw lacks goes");
    row.dispatch("click");
    assert.deepEqual(heard, ["new"], "the press acts on the newest draw");
    assert.equal(row.listeners.click.length, 1, "one listener per event, never one per draw");
  });

  test("rows keep themselves by their key as the list moves: kept ones moved, new ones in, gone ones out", () => {
    const list = h("ul", {}, ...["a", "b", "c"].map((k) => h("li", { "data-key": k }, k)));
    const [a, , c] = list.childNodes;
    morphChildren(list, ["c", "a", "d"].map((k) => h("li", { "data-key": k }, `${k}!`)));
    assert.deepEqual(list.childNodes.map(text), ["c!", "a!", "d!"]);
    assert.equal(list.childNodes[0], c);
    assert.equal(list.childNodes[1], a);
    assert.equal(a.parentNode, list);
  });

  test("a row of another tag, or another key, is a new element", () => {
    const list = h("div", {}, h("div", { "data-key": "a" }, "a"), h("span", {}, "x"));
    const [a, x] = list.childNodes;
    morphChildren(list, [h("button", { "data-key": "a" }, "a"), h("span", { "data-key": "x" }, "x")]);
    assert.notEqual(list.childNodes[0], a);
    assert.equal(list.childNodes[0].tagName, "BUTTON");
    assert.notEqual(list.childNodes[1], x, "a keyed row never takes the place of one with no key");
  });

  test("rows with no key are kept in their order by their tag; words are patched in their own text node", () => {
    const line = h("p", {}, h("b", {}, "2"), " agents ", h("i", {}, "working"));
    const [b, words, i] = line.childNodes;
    morphChildren(line, [h("b", {}, "3"), " agents ", h("i", {}, "idle")]);
    assert.deepEqual([line.childNodes[0], line.childNodes[1], line.childNodes[2]], [b, words, i]);
    assert.equal(text(line), "3 agents idle");
  });

  test("morph keeps the element and its whole subtree, the handlers within carried down", () => {
    const heard = /** @type {string[]} */ ([]);
    const live = h("section", { class: "now" }, h("button", { class: "go", onclick: () => heard.push("1") }, "Go"));
    const btn = live.childNodes[0];
    const kept = morph(live, h("section", { class: "now is-busy" }, h("button", { class: "go", onclick: () => heard.push("2") }, "Go")));
    assert.equal(kept, live);
    assert.equal(live.childNodes[0], btn);
    assert.equal(live.className, "now is-busy");
    btn.dispatch("click");
    assert.deepEqual(heard, ["2"]);
  });

  test("morph of another tag puts the new element in the old one's place", () => {
    const parent = h("div", {}, h("p", {}, "x"));
    const p = parent.childNodes[0];
    const next = h("section", {}, "y");
    assert.equal(morph(p, next), next);
    assert.equal(parent.childNodes[0], next);
  });

  test("a handler the new draw lacks is gone, one it adds is heard", () => {
    const heard = /** @type {string[]} */ ([]);
    const list = h("div", {}, h("div", { "data-key": "a", onclick: () => heard.push("click") }));
    const row = list.childNodes[0];
    morphChildren(list, [h("div", { "data-key": "a", onkeydown: () => heard.push("key") })]);
    row.dispatch("click");
    row.dispatch("keydown");
    assert.deepEqual(heard, ["key"]);
    assert.equal((row.listeners.click || []).length, 0);
  });

  test("a handler given with on() rides the element as h's do", () => {
    const heard = /** @type {string[]} */ ([]);
    const mk = (/** @type {string} */ v) => {
      const el = h("div", { "data-key": "a" });
      on(el, "contextmenu", () => heard.push(v));
      return el;
    };
    const list = h("div", {}, mk("first"));
    const row = list.childNodes[0];
    morphChildren(list, [mk("second")]);
    row.dispatch("contextmenu");
    assert.deepEqual(heard, ["second"]);
  });

  test("a handler is called on the element it is heard on, with the event", () => {
    /** @type {any[]} */
    const got = [];
    const el = h("button", { onclick(/** @type {any} */ e) { got.push(this, e.type); } });
    el.dispatch("click");
    assert.deepEqual(got, [el, "click"]);
  });

  test("markup given whole is set again only where it differs", () => {
    const live = h("span", { class: "ic", html: "<svg>a</svg>" });
    morph(live, h("span", { class: "ic", html: "<svg>a</svg>" }));
    assert.equal(live.innerHTML, "<svg>a</svg>");
    let sets = 0;
    const real = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(live), "innerHTML");
    Object.defineProperty(live, "innerHTML", { get: () => real?.get?.call(live), set: (v) => { sets++; real?.set?.call(live, v); }, configurable: true });
    morph(live, h("span", { class: "ic", html: "<svg>a</svg>" }));
    assert.equal(sets, 0, "the same markup is left as it is");
    morph(live, h("span", { class: "ic", html: "<svg>b</svg>" }));
    assert.deepEqual([sets, live.innerHTML], [1, "<svg>b</svg>"]);
    const shown = h("span", {});
    setHtml(shown, "<svg>c</svg>");
    morph(shown, h("span", { html: "<svg>c</svg>" }));
    assert.equal(shown.innerHTML, "<svg>c</svg>");
  });

  // (fails before: yes — the review of the Plan's drawing in place, 11-29: the same markup's parts were drawn over by the
  // draw's, and the lines a pointer lit went dark at each draw)
  test("markup given whole and the same: what it made stands as the page has it since; other markup is set whole", () => {
    const live = h("div", { class: "tg-edges", html: "<svg><path/></svg>" });
    // What the markup made, as the page parses it (the stub keeps markup as words), a part since lit by the pointer.
    const lit = h("i", { class: "is-lit" });
    live.childNodes.push(lit);
    lit.parentNode = live;
    morph(live, h("div", { class: "tg-edges", html: "<svg><path/></svg>" }));
    assert.deepEqual(live.childNodes, [lit], "the lit part stands");
    morph(live, h("div", { class: "tg-edges", html: "<svg><path d='M0'/></svg>" }));
    assert.deepEqual([live.childNodes.length, live.innerHTML], [0, "<svg><path d='M0'/></svg>"], "another drawing, set whole");
    // Markup with children after it is drawn child by child: the child after it comes in.
    const both = h("div", {}, h("b", {}, "x"));
    setHtml(both, "<i>y</i>");
    morph(both, h("div", { html: "<i>y</i>" }, h("b", {}, "z")));
    assert.equal(both.querySelector("b")?.textContent, "z");
  });

  // (fails before: yes — a row moved from the list's head to its foot moved every other row instead, each one's
  // animations starting over)
  test("a list that moves moves only the rows out of place: the longest run in order stays", () => {
    const list = h("ul", {}, ...["a", "b", "c", "d", "e"].map((k) => h("li", { "data-key": k }, k)));
    /** @type {string[]} */
    const moved = [];
    const insert = list.insertBefore.bind(list);
    list.insertBefore = (/** @type {any} */ n, /** @type {any} */ ref) => (moved.push(text(n)), insert(n, ref));
    morphChildren(list, ["b", "c", "d", "e", "a"].map((k) => h("li", { "data-key": k }, k)));
    assert.deepEqual(list.childNodes.map(text), ["b", "c", "d", "e", "a"]);
    assert.deepEqual(moved, ["a"], "a alone moved");
    moved.length = 0;
    morphChildren(list, ["e", "b", "x", "d", "c"].map((k) => h("li", { "data-key": k }, k)));
    assert.deepEqual(list.childNodes.map(text), ["e", "b", "x", "d", "c"]);
    assert.equal(moved.length, 3, `two moved and one came in: ${moved.join(" ")}`);
  });

  // (fails before: yes — the review of the Plan's drawing in place, 11-29: a bar kept took each draw's delay and jumped,
  // a ring just done ran on from its first draw, and a row moved started its animations over)
  test("an animation on a clock runs from its time wherever its element stands: come in, kept, moved alone, a delay of its own", (t) => {
    let wall = 50_000;
    t.mock.method(Date, "now", () => wall);
    // The page's timeline, its own time `performance.now`'s.
    const timeline = { currentTime: 2_000 };
    t.mock.method(performance, "now", () => timeline.currentTime);
    const row = (/** @type {string} */ key) => h("div", { "data-key": key }, h("span", { class: "fill", ...clocked(0, "slide") }));
    const later = (/** @type {number} */ ms) => {
      wall += ms;
      timeline.currentTime += ms;
    };
    const rows = ["a", "b", "c"].map(row);
    const fill = rows[0].childNodes[0];
    /** @type {any[]} */
    const asked = [];
    let delay = 0;
    const slide = { animationName: "slide", startTime: /** @type {number | null} */ (null), effect: { getTiming: () => ({ delay }) } };
    const spin = { animationName: "spin", startTime: 3, effect: { getTiming: () => ({ delay: 0 }) } };
    fill.getAnimations = (/** @type {any} */ o) => (asked.push(o), [slide, spin]);
    const inTo = () => timeline.currentTime - Number(slide.startTime) - slide.effect.getTiming().delay;
    assert.deepEqual(clocked(12.4, "slide", "pop"), { "data-clock": "12 slide pop" });
    // Come in: on the wall's clock from its first frame.
    const list = h("div", {});
    morphChildren(list, rows);
    assert.equal(inTo(), wall, "as far in as the wall's clock");
    assert.equal(spin.startTime, 3, "one not on the clock left as it runs");
    assert.deepEqual(asked, [{ subtree: true }]);
    // Kept as it runs: it stands on its clock, and is left alone.
    later(450);
    const set = slide.startTime;
    morphChildren(list, ["a", "b", "c"].map(row));
    assert.deepEqual([list.childNodes[0].childNodes[0], slide.startTime, inTo()], [fill, set, wall], "kept, its start as it was");
    // Its row moved by itself — nothing drawn into it —, its animation starting over: set on its clock again.
    later(100);
    slide.startTime = timeline.currentTime;
    const [a, b, c] = list.childNodes;
    placeChildren(list, [b, c, a]);
    assert.equal(inTo(), wall);
    // A delay the page's own rules give it is weighed too.
    later(100);
    delay = -300;
    slide.startTime = null;
    morphChildren(list, ["b", "c", "a"].map(row));
    assert.equal(inTo(), wall);
    // A draw that meets no clock reads no animation.
    const before = asked.length;
    const plain = h("div", {}, h("p", {}, "x"));
    morphChildren(plain, [h("p", {}, "y")]);
    assert.equal(asked.length, before);
  });

  test("a field being typed in keeps what is typed; one that is not takes the draw's value", () => {
    const live = h("div", {}, h("input", { "data-key": "q", value: "a" }), h("input", { "data-key": "r", value: "a" }));
    const [q, r] = live.childNodes;
    q.value = "typed";
    r.value = "typed too";
    /** @type {any} */ (doc.document).activeElement = q;
    try {
      morphChildren(live, [h("input", { "data-key": "q", value: "b" }), h("input", { "data-key": "r", value: "b" })]);
    } finally {
      delete (/** @type {any} */ (doc.document)).activeElement;
    }
    assert.deepEqual([q.value, r.value], ["typed", "b"]);
  });

  test("an element passed as itself stays itself, where it is or moved", () => {
    const keep = h("div", { class: "slot" }, "kept");
    const list = h("div", {}, h("div", { class: "slot" }, "other"), keep);
    const other = list.childNodes[0];
    morphChildren(list, [keep, h("div", { class: "slot" }, "new")]);
    assert.equal(list.childNodes[0], keep);
    assert.equal(text(keep), "kept", "never drawn over by the draw's other rows");
    assert.equal(list.childNodes[1], other, "the row of no key takes the next of its tag");
    assert.equal(text(other), "new");
  });

  test("an element marked data-placed keeps its children: its owner, or a read that landed, put them there", () => {
    const live = h("details", { class: "group" }, h("summary", {}, "2 calls"), h("div", { class: "kids", "data-placed": "" }));
    const kids = live.childNodes[1];
    const a = h("div", { class: "row" }, "a");
    kids.append(a);
    morph(live, h("details", { class: "group is-done" }, h("summary", {}, "3 calls"), h("div", { class: "kids done", "data-placed": "" })));
    assert.deepEqual([live.className, text(live.childNodes[0]), kids.className], ["group is-done", "3 calls", "kids done"]);
    assert.deepEqual(kids.childNodes, [a], "its rows stand as they were placed");
  });

  test("standing: a read that lands after the draw fills the element that stands for the one it was asked for", () => {
    const live = h("div", { class: "card" }, h("div", { class: "shot", "data-placed": "" }));
    const next = h("div", { class: "card" }, h("div", { class: "shot", "data-placed": "" }));
    const fresh = next.childNodes[0];
    morph(live, next);
    assert.equal(standing(fresh), live.childNodes[0]);
    standing(fresh).append(h("img", { src: "x.png" }));
    assert.equal(live.childNodes[0].childNodes.length, 1);
    // A second draw over the first: its parts stand for the same elements still.
    const third = h("div", { class: "card" }, h("div", { class: "shot", "data-placed": "" }));
    const fresher = third.childNodes[0];
    morph(live, third);
    assert.equal(standing(fresher), live.childNodes[0]);
    assert.equal(standing(live.childNodes[0]), live.childNodes[0], "an element that stands stands for itself");
    const replaced = h("div", {}, h("p", {}, "x"));
    const p2 = h("section", {}, "y");
    morph(replaced.childNodes[0], p2);
    assert.equal(standing(p2), p2, "a new element in another's place stands for itself");
  });

  test("an element that paints its own parts (data-self) is never drawn into: it stays as itself, or another takes its place", () => {
    const card = h("div", { class: "card", "data-self": "" }, h("button", {}, "Hide"));
    const list = h("div", {}, card, h("div", { class: "row" }, "a"));
    const row = list.childNodes[1];
    morphChildren(list, [card, h("div", { class: "row" }, "b")]);
    assert.deepEqual([list.childNodes[0], list.childNodes[1]], [card, row], "passed as itself, it stays");
    const other = h("div", { class: "card", "data-self": "" }, h("button", {}, "Stop"));
    morphChildren(list, [other, h("div", { class: "row" }, "b")]);
    assert.equal(list.childNodes[0], other, "another card takes its place, never drawn into it");
    assert.equal(text(card), "Hide", "the card that stood is as it was");
    const plain = h("div", { class: "row" }, "c");
    morph(list.childNodes[0], plain);
    assert.equal(list.childNodes[0], plain, "nor is a card drawn into a plain row: the row takes its place");
  });

  test("nothing in the list is moved or touched where the draw is the same", () => {
    const list = h("div", {}, ...["a", "b"].map((k) => h("div", { "data-key": k, class: "row" }, h("span", {}, k))));
    const before = [...list.childNodes];
    /** @type {string[]} */
    const moves = [];
    const insert = list.insertBefore.bind(list);
    const remove = list.removeChild.bind(list);
    list.insertBefore = (/** @type {any} */ n, /** @type {any} */ ref) => (moves.push("insert"), insert(n, ref));
    list.removeChild = (/** @type {any} */ n) => (moves.push("remove"), remove(n));
    morphChildren(list, ["a", "b"].map((k) => h("div", { "data-key": k, class: "row" }, h("span", {}, k))));
    assert.deepEqual(moves, []);
    assert.deepEqual(list.childNodes, before);
  });

  // (fails before: yes — the performance pass of 11-30: a part whose draw is the same was made anew to be drawn over
  // itself; `same` did not exist)
  test("same: a stub a draw puts where an element of the page would be is that element, untouched — where it stands, moved, under a part made anew, drawn over", () => {
    const row = (/** @type {string} */ k, /** @type {string} */ words) => h("div", { "data-key": k, class: "row" }, h("span", {}, words));
    const a = row("a", "a");
    const one = h("div", { class: "group" }, a, row("b", "b"));
    const two = h("div", { class: "group" });
    const list = h("div", {}, one, two);
    // What the page set on it since its draw — a class a flight rings it with, words said in place — stays.
    a.classList.add("lb-landed");
    a.childNodes[0].childNodes[0].data = "a, said in place";
    morphChildren(list, [h("div", { class: "group" }, same(a), row("b", "b again")), h("div", { class: "group" })]);
    assert.equal(one.childNodes[0], a);
    assert.equal(a.className, "row lb-landed", "untouched: never drawn over");
    assert.equal(text(a), "a, said in place");
    assert.equal(text(one.childNodes[1]), "b again", "the rest drawn as ever");
    // Moved: under the other group, where it was not.
    morphChildren(list, [h("div", { class: "group" }, row("b", "b")), h("div", { class: "group" }, same(a))]);
    assert.deepEqual([one.childNodes.length, two.childNodes[0]], [1, a], "moved, itself");
    // Under a part made anew: the element in the page, never the stub.
    morphChildren(list, [h("div", { class: "group" }, row("b", "b")), h("section", { class: "new" }, same(a))]);
    const section = list.childNodes[1];
    assert.equal(section.tagName, "SECTION");
    assert.equal(section.childNodes[0], a, "the element itself under the part that came in");
    assert.equal(list.querySelector("[data-same]"), null, "no stub in the page");
    // Drawn over itself it stands; over another, it takes its place.
    assert.equal(morph(a, same(a)), a);
    const c = row("c", "c");
    list.append(c);
    assert.equal(morph(c, same(a)), a);
    assert.equal(list.childNodes[list.childNodes.length - 1], a, "in c's place");
    assert.equal(c.parentNode, null);
  });
});

// (fails before: yes — placeChildren and the transcript's shelf moved every node with insertBefore and append, which take
// it out of the document and put it back: a turn's visual loaded its frame again as its chat went to the shelf and came
// back, and a focus in a row that moved was lost)
describe("moveIn: a node that stands in the document moves as itself", () => {
  /** A parent in the document that moves as the page's does, each node it moved so counted. @param {any} el */
  const moving = (el) => {
    /** @type {any[]} */
    const moved = [];
    el.moveBefore = (/** @type {any} */ n, /** @type {any} */ ref) => {
      moved.push(n);
      el.insertBefore(n, ref);
    };
    return moved;
  };

  /** Each node by its key. @param {any[]} nodes */
  const keys = (nodes) => nodes.map((n) => n.getAttribute("data-key"));

  test("moved within its parent, from another in the document, or in from outside it", () => {
    const shelf = h("div", {});
    const list = h("div", {});
    doc.document.body.append(list, shelf);
    const [a, b, c] = ["a", "b", "c"].map((k) => h("p", { "data-key": k }));
    list.append(a, b);
    shelf.append(c);
    const moved = moving(list);
    placeChildren(list, [b, a]);
    assert.deepEqual([keys(list.childNodes), moved.length], [["b", "a"], 1], "the one out of place moved as itself");
    moveIn(list, c, a);
    assert.deepEqual([keys(list.childNodes), shelf.childNodes.length], [["b", "c", "a"], 0], "from the shelf");
    assert.equal(moved.at(-1), c);
    const fresh = h("p", { "data-key": "d" });
    placeChildren(list, [fresh, b, c, a]);
    assert.deepEqual(keys(list.childNodes), ["d", "b", "c", "a"]);
    assert.equal(moved.includes(fresh), false, "one from outside the document is inserted");
    list.remove();
    shelf.remove();
  });

  test("a parent out of the document, or a page that cannot move a node as itself, inserts", () => {
    const apart = h("div", {});
    const [a, b] = ["a", "b"].map((k) => h("p", { "data-key": k }));
    apart.append(a, b);
    const moved = moving(apart);
    placeChildren(apart, [b, a]);
    assert.deepEqual([keys(apart.childNodes), moved.length], [["b", "a"], 0], "not in the document: inserted");
    const plain = h("div", {});
    doc.document.body.append(plain);
    plain.append(a, b);
    placeChildren(plain, [b, a]);
    assert.deepEqual(keys(plain.childNodes), ["b", "a"], "no moveBefore: inserted");
    plain.remove();
  });

  test("the transcript's rows back from the shelf move in as themselves", () => {
    const timeline = readFileSync(new URL("../src/ui/harness/conversation/timeline.js", import.meta.url), "utf8");
    assert.match(timeline, /const coming = \[\.\.\.view\.values\(\)\]\.filter\(\(v\) => v\.root\.parentNode !== inner\);\s+for \(const v of coming\) moveIn\(inner, v\.root\);/);
    const dom = readFileSync(new URL("../src/ui/lib/dom.js", import.meta.url), "utf8");
    assert.match(dom.slice(dom.indexOf("function place(parent, wanted) {")), /^[^]*?moveIn\(parent, n, ref\);/, "placeChildren moves through it");
  });
});
