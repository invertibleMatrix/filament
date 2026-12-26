// @ts-check
// A Retry the session goes on with in its failed turn's row is drawn as that row's work going on (the owner's of 12-09:
// "when i press retry, it seem to have lost all that turn and rounds in between those turn and re-sends the last
// message"). The session went on in the row, its rounds kept and its message sent once (retry-goes-on.test.js), while
// the page drew a new turn under it with the message again and only the new rounds, the failed row's banner and Retry
// still standing above. The reply's head now says where it went (`x-filament-goes-on`); the real timeline is drawn here,
// on the stub document, as app.js drives it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stubDocument } from "./helpers/dom-stub.js";
import { appSource } from "./helpers/page-source.js";

/** @type {ReturnType<typeof stubDocument>} */
let dom;
/** @type {any} */
let tl;
/** @type {any} */
let host;
/** @type {typeof import("../src/ui/harness/lib/labels.js")} */
let labels;
const g = /** @type {any} */ (globalThis);
const ADDED = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "MutationObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));

before(async () => {
  dom = stubDocument();
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.MutationObserver ||= class { observe() {} disconnect() {} };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (dom.document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
  labels = await import("../src/ui/harness/lib/labels.js");
  const { createTimeline } = await import("../src/ui/harness/conversation/timeline.js");
  host = document.createElement("div");
  tl = createTimeline(host, /** @type {any} */ ({ onRetry() {}, onPauseChange() {} }));
});
after(() => {
  for (const k of ADDED) delete g[k];
  dom.restore();
});

/** A chat whose newest turn failed after its work, drawn; and the turn its Retry begins, drawn as app.js begins it.
 *  `words`: its message, each test's own (the chat drawn before stays on the page, set aside). @param {string} words */
function retried(words) {
  const failed = /** @type {any} */ ({ n: 3, status: "error", error: "round 3's model call failed after 10 tries: HTTP 500", errorDetail: "", userText: words, past: false, blocks: [{ type: "text", text: "Read a.txt; reading b.txt next." }], steers: [], segments: [], startedAt: Date.now() - 60_000, endedAt: Date.now() - 1000 });
  const chat = /** @type {any} */ ({ turns: [failed], live: null, following: true });
  tl.render(chat);
  const turn = /** @type {any} */ ({ n: 4, userText: words, status: "streaming", past: false, blocks: [], steers: [], segments: [], boundaries: [], boundariesAfter: [], continues: 3, goesOn: { from: failed, went: null }, startedAt: Date.now() });
  chat.turns.push(turn);
  tl.startTurn(turn);
  const live = /** @type {any} */ ({ turn, reply: null, events: [], blockHandles: [], chat });
  chat.live = live;
  tl.startLive(live);
  return { chat, failed, turn, live };
}
/** The turn's section on the page. @param {any} turn */
const sectionOf = (turn) => host.querySelectorAll("section.turn").find((/** @type {any} */ s) => s.getAttribute("data-turn") === String(turn.n));
/** The person's messages on the page with the words. @param {string} words */
const messages = (words) => host.querySelectorAll(".u-bubble").filter((/** @type {any} */ b) => b.textContent.includes(words)).length;
/** Whether the turn shows its failure's banner, its Retry on it. @param {any} turn */
const bannerOn = (turn) => sectionOf(turn).querySelectorAll("button").some((/** @type {any} */ b) => b.textContent === "Retry");
/** Whether the turn shows its footer. @param {any} turn */
const footOn = (turn) => !!sectionOf(turn).querySelector(".a-foot");

// (fails before: yes — the Retry's turn drew the message again under the failed row, its banner and Retry still up, as
// though the turn began anew)
test("a Retry the session goes on with in the failed turn's row: no message again, the row's work going on under it, its banner and footer down", () => {
  const words = "read both files, then say so";
  const { chat, failed, turn } = retried(words);
  assert.equal(messages(words), 1, "until the session says where it went, the message stands once: the failed row's");
  assert.equal(bannerOn(failed), true);
  tl.goesOnSaid(turn, true);
  assert.equal(messages(words), 1, "the message is not drawn again");
  assert.match(sectionOf(turn).textContent, new RegExp(labels.GONE_ON_WORDS));
  assert.equal(bannerOn(failed), false, "the failed row's banner, its Retry on it, stands down");
  assert.equal(footOn(failed), false, "and so does its footer");
  // The chat drawn again (a switch away and back) draws it so.
  tl.render(chat);
  assert.equal(messages(words), 1);
  assert.equal(bannerOn(failed), false);
  assert.equal(footOn(failed), false);
  assert.match(sectionOf(turn).textContent, new RegExp(labels.GONE_ON_WORDS));
});

// (fails before: yes — no word of the session's was heard)
test("a Retry that went as its message again draws that message, the failed row as it stood", () => {
  const words = "read both files, then report";
  const { failed, turn } = retried(words);
  tl.goesOnSaid(turn, false);
  assert.equal(messages(words), 2, "the message, sent again after the failed try");
  assert.equal(bannerOn(failed), true);
  assert.equal(footOn(failed), true);
  tl.goesOnSaid(turn, true);
  assert.equal(messages(words), 2, "said once: a later word changes nothing");
});

// (fails before: yes — the same)
test("a Retry whose send ended before the session said a word stands as its message", async () => {
  const words = "read both files, then stop";
  const { failed, turn, live } = retried(words);
  turn.error = "the connection dropped";
  await tl.finish(live, "error");
  assert.equal(turn.goesOn.went, false);
  assert.equal(messages(words), 2);
  assert.equal(bannerOn(failed), true);
});

// (fails before: yes — the reviewer's of 12-09: a row drawn before the word, set aside with its chat, came back as it
// stood, its head empty)
test("the session's word heard while the chat is set aside: the chat shown again heads the turn by it", () => {
  const words = "read both files, then summarise";
  const { chat, turn } = retried(words);
  // Its row drawn settled, as a turn that ended while another chat was shown is: then set aside with its chat.
  Object.assign(turn, { status: "done", endedAt: Date.now() });
  chat.live = null;
  tl.render(chat);
  tl.render({ turns: [], live: null, following: true });
  tl.goesOnSaid(turn, false);
  tl.render(chat);
  assert.equal(messages(words), 2, "its message, sent again");
});

// (fails before: yes — the send named the failed turn, and nothing heard where the session went)
test("the page's send of a Retry hears the session's word on it from the reply's head", () => {
  const app = appSource();
  // The chat's newest turn, failed in Filament's own loop: a coding agent's, or an earlier one, never goes on in its row.
  assert.match(app, /const failedRow = Number\.isInteger\(continues\) \? turnNumbered\(chat\.turns, continues\) : null;\n\s+const goesOnFrom = failedRow\?\.status === "error" && newestOnRecord\(chat\.turns\) === failedRow && !coderNameOf\(chat\) \? failedRow : null;/);
  assert.match(app, /\.\.\.\(goesOnFrom \? \{ goesOn: \{ from: goesOnFrom, went: null \} \} : \{\}\),/, "the Retry's turn names the failed row, unsaid");
  // Its head's word, an error's taken as nothing gone on; gone on, its end reads the row whole (history.js `pageCopies`).
  assert.match(app, /if \(turn\.goesOn\) \{\n\s+const went = marks\.status === 200 && marks\.goesOn === turn\.goesOn\.from\.n;\n\s+if \(went\) \{\n\s+renumbered\(chat\.turns, turn, marks\.goesOn\);\n\s+chat\.hydrateAfterSend = true;\n\s+\}\n\s+transcript\.goesOnSaid\(turn, went\);/, "its head's word is heard");
  const api = readFileSync("src/ui/harness/lib/api.js", "utf8");
  assert.match(api, /goesOn: Number\(res\.headers\.get\("x-filament-goes-on"\)\) \|\| null,/);
});
