// @ts-check
// Filament's try again at a woken turn that failed, in the open chat's status (app/sessions/wake.js `ended`; the
// follow-up of GitHub issue #13): the capsule under the message box says it where a come-back says its time — Tries
// again | 15:40, in the rows' words —, its popover's Tries again part has Don't try again where a come-back has Cancel,
// and the floating panel says the same. Don't try again is the chat's Stop (`POST /sessions/:id/stop`), which drops the
// wait; a window that may not stop the chat — a view-only device's page, one that follows the chat — says the words
// without it. Drawn here on the stub document; the page's wiring read from its source.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { capsuleWords, createStatusCapsule, createStatusPanel } from "../src/ui/harness/conversation/status-panel.js";
import { DROP_AGAIN_TITLE, wakeAgainClock, wakeAgainFact, wakeAgainLeft, wakeAgainTitle, wakeAgainWhen } from "../src/ui/harness/lib/come-back.js";
import { messageTimeLabel } from "../src/ui/harness/lib/labels.js";
import { prefs } from "../src/ui/harness/prefs.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { until } from "./helpers/wait.js";

const NOW = new Date(new Date().setHours(14, 0, 0, 0)).getTime();
/** An hour and forty minutes on: a plan's reset. */
const RESET = NOW + 100 * 60_000;
const CLOCK = messageTimeLabel(RESET, new Date(NOW));
const S = { turn: { phase: "ended", startedAt: null, round: 0, error: "" }, compacting: null, working: 0, asking: 0, tasks: 0, now: NOW };
const FAILED = { phase: "failed", startedAt: null, round: 0, error: "usage limit reached." };

// (fails before: yes — the status said a failed turn as Stopped, and nothing of the try Filament would make)
test("the capsule's words: Tries again | 15:40, grey, in the rows' words; the failure and what carries the try on hover; beside work still running, its title says when", () => {
  assert.deepEqual(capsuleWords({ ...S, turn: FAILED, wakeAgain: { at: RESET } }), {
    state: "later", lead: "Tries again", more: CLOCK,
    title: `The turn failed: usage limit reached. Filament tries again at ${CLOCK}, with what the failed turn carried. A message of yours carries it now.`,
  });
  assert.deepEqual(capsuleWords({ ...S, turn: FAILED, wakeAgain: { at: NOW + 60_000 } }).more, "in a minute", "the first wait, as Now says it");
  assert.equal(capsuleWords({ ...S, wakeAgain: { at: RESET } }).title, wakeAgainTitle({ at: RESET }, NOW), "the turn read as ended: no failure said");
  assert.deepEqual(capsuleWords({ ...S, turn: FAILED, commands: 1, wakeAgain: { at: RESET } }), { state: "working", lead: "Working", more: "1 command", title: `The turn is over; 1 command still at work · Filament tries again at ${CLOCK}` });
  assert.deepEqual(capsuleWords({ ...S, turn: FAILED, wakeAgain: null }), { state: "stopped", lead: "Stopped", more: "usage limit reached.", title: "usage limit reached." }, "none waits: the failure, as it was");
});

// (fails before: yes — no words said the try's time beside a lead, nor how long until it)
test("its time words: by its clock as a come-back's, else the rows' in a minute and now; how long until it only where its time does not say it", () => {
  assert.deepEqual([wakeAgainClock({ at: RESET }, NOW), wakeAgainWhen({ at: RESET }, NOW), wakeAgainLeft({ at: RESET }, NOW)], [CLOCK, `at ${CLOCK}`, "in 1 h 40 min"]);
  assert.deepEqual([wakeAgainClock({ at: NOW + 60_000 }, NOW), wakeAgainWhen({ at: NOW + 60_000 }, NOW), wakeAgainLeft({ at: NOW + 60_000 }, NOW)], ["in a minute", "in a minute", ""]);
  assert.deepEqual([wakeAgainClock({ at: NOW }, NOW), wakeAgainWhen({ at: NOW }, NOW), wakeAgainLeft({ at: NOW }, NOW)], ["now", "now", ""]);
  assert.equal(wakeAgainFact({ at: RESET }, NOW), `tries again ${wakeAgainWhen({ at: RESET }, NOW)}`, "the rows' fact, the same words");
  assert.match(DROP_AGAIN_TITLE, /^Don't try again: this is the chat's Stop — /);
});

describe("drawn", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  /** The page's preferences, kept as the browser keeps them. @type {Map<string, string>} */
  const kept = new Map();
  before(() => {
    doc = stubDocument();
    /** @type {any} */ (globalThis).localStorage = { getItem: (/** @type {string} */ k) => kept.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => void kept.set(k, String(v)), removeItem: (/** @type {string} */ k) => void kept.delete(k) };
  });
  after(() => {
    doc.restore();
    delete (/** @type {any} */ (globalThis).localStorage);
  });

  // (fails before: yes — the capsule said Stopped and its popover had no Tries again part: the person could neither see
  // when Filament would try the chat again nor stop it)
  test("the capsule says it, grey; its popover's Tries again part: when, what carries it on hover, Don't try again at one press, how long until it — none on a window that follows; gone as the wait ends", async () => {
    /** @type {string[]} */
    const did = [];
    const c = createStatusCapsule({ onOpenPlan: () => {}, onGoal: () => {}, onCancelComeBack: () => did.push("cancel"), onDropWakeAgain: () => did.push("drop") });
    const el = /** @type {any} */ (c.el);
    // An hour and forty minutes on, and a few seconds: "in 1 h 40 min" however long the test takes to draw it.
    const w = { at: Date.now() + 100 * 60_000 + 20_000 };
    const clock = wakeAgainClock(w);
    const failed = { turn: FAILED, wakeAgain: w };
    c.set(failed);
    assert.deepEqual([el.classList.contains("hidden"), el.classList.contains("is-later"), el.classList.contains("is-stopped"), el.getAttribute("aria-label")], [false, true, false, `Tries again, ${clock}`]);
    assert.equal(el.getAttribute("title"), `The turn failed: usage limit reached. Filament tries again at ${clock}, with what the failed turn carried. A message of yours carries it now.`);
    el.dispatch("click");
    try {
      const sec = await until(() => doc.document.body.querySelector(".sp-wakeagain"), "its Tries again part");
      assert.equal(sec.querySelector(".sp-section-head").textContent.startsWith("Tries again"), true);
      assert.equal(sec.querySelector(".sp-count").textContent, `at ${clock}`);
      const words = sec.querySelector(".sp-wakeagain-words");
      assert.deepEqual([words.textContent, words.getAttribute("title")], ["Filament sends the failed turn again", wakeAgainTitle(w)]);
      assert.equal(sec.querySelector(".sp-wakeagain-in").textContent, "in 1 h 40 min");
      const drop = sec.querySelector("button");
      assert.deepEqual([drop.textContent, drop.getAttribute("title")], ["Don't try again", DROP_AGAIN_TITLE]);
      drop.dispatch("click");
      assert.deepEqual(did, ["drop"], "one press, no question");

      // The window only follows the chat: the words stay, the control goes.
      c.set({ ...failed, followsOnly: true });
      const follows = await until(() => doc.document.body.querySelector(".sp-wakeagain"), "its part, on a window that follows");
      assert.equal(follows.querySelector(".sp-wakeagain-words").textContent, "Filament sends the failed turn again");
      assert.equal(follows.querySelector("button"), null, "no Don't try again where the window may not stop the chat");

      // The wait ends — the stop landed, the try began, a message went: the part leaves the open popover at once.
      c.set({ turn: FAILED, wakeAgain: null });
      assert.equal(doc.document.body.querySelector(".sp-wakeagain"), null, "no Tries again part left");
    } finally {
      el.dispatch("click");
    }
    assert.deepEqual([el.classList.contains("is-stopped"), el.getAttribute("aria-label")], [true, "Stopped, usage limit reached."], "the failure, as it is said with nothing to try");
  });

  // (fails before: yes — the floating panel said nothing of the try, and stayed hidden while only it waited)
  test("the floating panel: its bit says tries again at 15:40, its card the same Tries again part — Don't try again on a window that may stop the chat", () => {
    prefs.set("statusPanel", "expanded");
    try {
      /** @type {string[]} */
      const did = [];
      const p = createStatusPanel({ onOpenPlan: () => {}, onGoal: () => {}, onDropWakeAgain: () => did.push("drop") });
      const el = /** @type {any} */ (p.el);
      const w = { at: Date.now() + 100 * 60_000 + 20_000 };
      p.set({ wakeAgain: w });
      assert.equal(el.classList.contains("hidden"), false);
      assert.equal(el.querySelector(".sp-capsule").textContent, wakeAgainFact(w));
      assert.equal(el.querySelector(".sp-wakeagain .sp-count").textContent, `at ${wakeAgainClock(w)}`);
      el.querySelector(".sp-wakeagain button").dispatch("click");
      assert.deepEqual(did, ["drop"]);
      p.set({ wakeAgain: { at: Date.now() + 60_000 }, followsOnly: true });
      assert.equal(el.querySelector(".sp-capsule").textContent, "tries again in a minute");
      assert.equal(el.querySelector(".sp-wakeagain .sp-count").textContent, "in a minute");
      assert.equal(el.querySelector(".sp-wakeagain button"), null, "a window that follows: the words alone");
      p.set({});
      assert.equal(el.classList.contains("hidden"), true, "none left: hidden again");
    } finally {
      prefs.set("statusPanel", "composer");
    }
  });
});

// (fails before: yes — nothing on the page pressed the chat's stop for a try again; what the status is handed is run
// in harness-fork-pill.test.js)
test("the page: Don't try again is the chat's Stop, whose words leave the status and the rows at once; who writes the chat, or the device's scope, heard, it shows as the window may stop the chat", () => {
  const app = readFileSync("src/ui/harness/app.js", "utf8");
  assert.match(app, /onDropWakeAgain: \(\) => void dropWakeAgain\(\),/);
  const drop = app.slice(app.indexOf("async function dropWakeAgain()"), app.indexOf("\n}\n", app.indexOf("async function dropWakeAgain()")));
  assert.match(drop, /await api\(`\/sessions\/\$\{encodeURIComponent\(chainId\)\}\/stop`, \{ method: "POST" \}\);\n\s*sidebar\.wakeAgainSaid\(chainId, null\);/, "the stop, then the words off the status and the rows");
  assert.match(drop, /catch \(e\) \{\n\s*toast\(errText\(e\), "err"\);/, "a refusal said, the words kept");
  // Who writes the chat, or the device's scope, heard: Don't try again follows.
  for (const fn of ["function paintWriting()", "function paintViewOnly()"]) {
    const body = app.slice(app.indexOf(fn), app.indexOf("\n}\n", app.indexOf(fn)));
    assert.match(body, /paintWakeAgain\(\);/, fn);
  }
});
