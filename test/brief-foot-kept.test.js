// @ts-check
// A thread's facts under its brief (header.js `briefFoot`: how it asks, its branch, its letters) are one element the
// header keeps and paints again only as they change: a brief's row let go of — at each drawing while its turn runs, as
// its drawing moves on — takes it out whole, not apart, so the row drawn next wears it as it was. The real timeline is
// drawn on the stub document.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { briefBlock } from "../src/core/threads.js";
import { transcriptTurns } from "../src/ui/harness/conversation/history.js";

const g = /** @type {any} */ (globalThis);
const ADDED = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));
/** @type {ReturnType<typeof stubDocument>} */
let dom;
/** @type {any} */
let tl;
/** @type {any} */
let host;
/** @type {any} */
let foot;
/** The elements the clamp's watcher holds. @type {Set<any>} */
const clampWatched = new Set();

before(async () => {
  dom = stubDocument();
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver ||= class {
    /** @param {any} el */
    observe(el) {
      clampWatched.add(el);
    }
    /** @param {any} el */
    unobserve(el) {
      clampWatched.delete(el);
    }
    disconnect() {}
  };
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (dom.document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
  foot = d.createElement("div");
  foot.className = "brief-foot";
  for (const fact of ["Edit", "thread/owner-gate", "Writes to the lead by letter"]) {
    const span = d.createElement("span");
    span.className = "brief-fact";
    span.textContent = fact;
    foot.append(span);
  }
  const { createTimeline } = await import("../src/ui/harness/conversation/timeline.js");
  host = d.createElement("div");
  tl = createTimeline(host, /** @type {any} */ ({ briefFoot: () => foot }));
});
after(() => {
  for (const k of ADDED) delete g[k];
  dom.restore();
});

const facts = () => [...foot.querySelectorAll(".brief-fact")].map((/** @type {any} */ s) => s.textContent);

// (fails before: yes — the row let go of was taken apart with the facts in it: the brief drawn next wore an empty foot,
// and the header, whose facts had not changed, never filled it again)
test("a running brief drawn again wears the thread's facts as they were; its bubble's clamp watched by the row that stands alone", () => {
  const [brief] = transcriptTurns({ turns: [{ n: 1, turnId: 1, by: "thread", brief: { from: "lead" }, user: { role: "user", content: [briefBlock({ from: "lead", title: "Ship remote access v2", brief: "Put the owner gate on every path." })] } }] });
  const chat = { turns: [{ ...brief, status: "streaming" }], live: null };
  tl.render(chat);
  const first = host.querySelector(".brief-card");
  assert.equal(first?.lastElementChild, foot, "under the brief's words");
  tl.render(chat);
  tl.render(chat);
  const card = host.querySelector(".brief-card");
  assert.notEqual(card, first, "the running turn's row drawn anew");
  assert.equal(card?.lastElementChild, foot);
  assert.deepEqual(facts(), ["Edit", "thread/owner-gate", "Writes to the lead by letter"]);
  // (fails before: yes — the bubble was looked for once the row was taken apart, so the clamp's watcher held every
  // dropped row's bubble for the page's life)
  const bubbles = [...clampWatched].filter((el) => el.classList?.contains("brief-text"));
  assert.deepEqual(bubbles, [host.querySelector(".brief-text")].filter(Boolean), "the standing row's alone");
});
