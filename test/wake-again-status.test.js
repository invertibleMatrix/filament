// @ts-check
// Filament's try again at a woken turn that failed, in the open chat's status (app/sessions/wake.js `ended`; the
// follow-up of GitHub issue #13): the capsule under the message box says it where a come-back says its time — Tries
// again | 15:40, in the rows' words —, its popover's Tries again part has Don't try again where a come-back has Cancel,
// and the floating panel says the same. Don't try again is the chat's Stop (`POST /sessions/:id/stop`), which drops the
// wait. Both it and a come-back's Cancel are writes (`data-writes`): a view-only device's page, whose class hides every
// one (harness.css), says the words without them; a window that follows the chat while another writes it has both, as
// its press takes the chat over (lib/tab.js `takeNow`). Drawn here on the stub document; the page's wiring read from its
// source, and its paint run from there.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { capsuleWords, createStatusCapsule, createStatusPanel } from "../src/ui/harness/conversation/status-panel.js";
import { DROP_AGAIN_TITLE, cancelTitle, comeBackClock, wakeAgainClock, wakeAgainFact, wakeAgainLeft, wakeAgainTitle, wakeAgainWhen } from "../src/ui/harness/lib/come-back.js";
import { messageTimeLabel } from "../src/ui/harness/lib/labels.js";
import { prefs } from "../src/ui/harness/prefs.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { until } from "./helpers/wait.js";
import { appSource } from "./helpers/page-source.js";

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
    title: `The turn failed: usage limit reached. Filament tries again at ${CLOCK}, with what waits for the agent. A message of yours carries it now.`,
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
  test("the capsule says it, grey; its popover's Tries again part: when, what carries it on hover, Don't try again at one press — a write —, how long until it; gone as the wait ends", async () => {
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
    assert.equal(el.getAttribute("title"), `The turn failed: usage limit reached. Filament tries again at ${clock}, with what waits for the agent. A message of yours carries it now.`);
    el.dispatch("click");
    try {
      const sec = await until(() => doc.document.body.querySelector(".sp-wakeagain"), "its Tries again part");
      assert.equal(sec.querySelector(".sp-section-head").textContent.startsWith("Tries again"), true);
      assert.equal(sec.querySelector(".sp-count").textContent, `at ${clock}`);
      const words = sec.querySelector(".sp-wakeagain-words");
      assert.deepEqual([words.textContent, words.getAttribute("title")], ["Filament sends its turn again", wakeAgainTitle(w)]);
      assert.equal(sec.querySelector(".sp-wakeagain-in").textContent, "in 1 h 40 min");
      const drop = sec.querySelector("button");
      assert.deepEqual([drop.textContent, drop.getAttribute("title"), drop.getAttribute("data-writes")], ["Don't try again", DROP_AGAIN_TITLE, ""], "a write: no view-only page offers it");
      drop.dispatch("click");
      assert.deepEqual(did, ["drop"], "one press, no question");

      // The wait ends — the stop landed, the try began, a message went: the part leaves the open popover at once.
      c.set({ turn: FAILED, wakeAgain: null });
      assert.equal(doc.document.body.querySelector(".sp-wakeagain"), null, "no Tries again part left");
    } finally {
      el.dispatch("click");
    }
    assert.deepEqual([el.classList.contains("is-stopped"), el.getAttribute("aria-label")], [true, "Stopped, usage limit reached."], "the failure, as it is said with nothing to try");
  });

  // (fails before: yes — the floating panel said nothing of the try, and stayed hidden while only it waited)
  test("the floating panel: its bit says tries again at 15:40, its card the same Tries again part, Don't try again a write", () => {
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
      p.set({ wakeAgain: { at: Date.now() + 60_000 } });
      assert.equal(el.querySelector(".sp-capsule").textContent, "tries again in a minute");
      assert.equal(el.querySelector(".sp-wakeagain .sp-count").textContent, "in a minute");
      assert.equal(el.querySelector(".sp-wakeagain button")?.getAttribute("data-writes"), "", "a write: no view-only page offers it");
      p.set({});
      assert.equal(el.classList.contains("hidden"), true, "none left: hidden again");
    } finally {
      prefs.set("statusPanel", "composer");
    }
  });

  // (fails before: yes — the come-back's Cancel carried no mark of a write, so no view-only device's page could hide it
  // by the rule every other press follows)
  test("a come-back's Cancel: its time and note, and Cancel — a write — beside Don't try again, in the popover and the floating card", async () => {
    /** @type {string[]} */
    const did = [];
    const io = { onOpenPlan: () => {}, onGoal: () => {}, onCancelComeBack: () => did.push("cancel"), onDropWakeAgain: () => did.push("drop") };
    const back = { at: Date.now() + 18 * 60_000 + 20_000, note: "Check the deploy's status page" };
    const clock = comeBackClock(back);
    const ended = { turn: { phase: "ended", startedAt: null, round: 0, error: "" }, comeBack: back };
    const c = createStatusCapsule(io);
    const el = /** @type {any} */ (c.el);
    c.set(ended);
    assert.deepEqual([el.classList.contains("hidden"), el.getAttribute("aria-label")], [false, `Comes back, ${clock}`], "the capsule says its time as before");
    el.dispatch("click");
    try {
      const sec = await until(() => doc.document.body.querySelector(".sp-comeback"), "its Comes back part");
      assert.deepEqual([sec.querySelector(".sp-count").textContent, sec.querySelector(".sp-comeback-note").textContent, sec.querySelector(".sp-comeback-in").textContent], [`at ${clock}`, back.note, "in 18 min"]);
      const cancel = sec.querySelector("button");
      assert.deepEqual([cancel?.textContent, cancel?.getAttribute("title"), cancel?.getAttribute("data-writes")], ["Cancel", cancelTitle(back), ""]);
      cancel.dispatch("click");
      assert.deepEqual(did, ["cancel"]);
      // Beside a try again, both presses stand, each a write.
      c.set({ ...ended, wakeAgain: { at: Date.now() + 60_000 } });
      const both = [doc.document.body.querySelector(".sp-wakeagain button"), doc.document.body.querySelector(".sp-comeback button")];
      assert.deepEqual(both.map((b) => [b?.textContent, b?.getAttribute("data-writes")]), [["Don't try again", ""], ["Cancel", ""]]);
    } finally {
      el.dispatch("click");
    }

    prefs.set("statusPanel", "expanded");
    try {
      const p = createStatusPanel(io);
      const card = /** @type {any} */ (p.el);
      p.set({ comeBack: back });
      assert.equal(card.querySelector(".sp-comeback .sp-count").textContent, `at ${clock}`);
      const cancel = card.querySelector(".sp-comeback button");
      assert.deepEqual([cancel?.textContent, cancel?.getAttribute("data-writes")], ["Cancel", ""], "the floating card: Cancel, a write");
    } finally {
      prefs.set("statusPanel", "composer");
    }
  });

  // (fails before: yes — 679eed929 and 3dcec23a5 drew neither Don't try again nor Cancel on a window that follows the
  // chat, though a press there takes the chat over and goes (session-writers.js `refusal`, given the take), and Don't
  // try again's Stop is open to every window besides)
  test("the page: a window that follows the chat offers Don't try again and Cancel as the one that writes it does; a view-only device's page has neither, by its class, and has them back as its scope widens — the same buttons, nothing drawn again", async () => {
    const app = appSource();
    const css = readFileSync("src/ui/harness.css", "utf8");
    assert.match(css, /\n\.view-only \[data-writes\] \{ display: none !important; \}\n/, "the page's one rule for a press that writes");
    /** @param {string} head */
    const fn = (head) => {
      const start = app.indexOf(head);
      assert.ok(start > 0, `found ${head}`);
      return app.slice(start, app.indexOf("\n}\n", start) + 2);
    };
    const chat = { id: "c1", chainId: "s1", turns: [] };
    const state = { currentId: chat.id, terminals: [], compacting: new Map(), commands: new Map(), comeBacks: new Map(), idleWakes: new Map(), wakesAgain: new Map(), threadWaits: new Map(), stretches: new Map() };
    /** What the page is: a view-only device's (`viewOnlyPage`), one that follows the open chat another writes (`readOnlyNow`). */
    const page = { viewOnly: false, follows: true };
    const c = createStatusCapsule({ onOpenPlan: () => {}, onGoal: () => {}, onCancelComeBack: () => {}, onDropWakeAgain: () => {} });
    const el = /** @type {any} */ (c.el);
    const root = /** @type {any} */ (doc.document.documentElement);
    const none = () => {};
    const { paintStatus, paintViewOnly } = new Function(
      "chatOf", "state", "planRead", "inFolder", "agentOf", "coderNameOf", "subagentStore", "turnNow", "statusPanel", "statusCapsule", "subagentName", "transcript", "waitingOn", "stopCommand", "unsent", "threadsWaiting", "viewOnlyPage", "readOnlyNow",
      "setViewOnlyApi", "composer", "decisions", "flowDock", "setTerminalsViewOnly", "setBrowserViewOnly", "sidebar", "followConnectors", "overview",
      `${fn("function paintStatus(chat) {")}\n${fn("function paintViewOnly() {")}\nreturn { paintStatus, paintViewOnly };`,
    )(
      (/** @type {string | null} */ id) => (id === chat.id ? chat : null), state, () => ({ plan: [], graph: null, planned: null }), () => true, () => null, () => "",
      { rows: () => [], queued: () => 0 }, () => ({ phase: "ended", startedAt: null, round: 0, error: "" }), { set: none }, c, () => "",
      { waitingOn: none, threadsWaiting: none, refreshFolder: none }, () => null, none, () => false, () => 0,
      () => page.viewOnly, () => page.follows,
      none, { setViewOnly: none }, { el: { style: {} } }, { el: { style: {} } }, none, none, { draw: none }, none, { paintLive: none },
    );
    state.comeBacks.set("s1", { at: Date.now() + 18 * 60_000 + 20_000, note: "Check the deploy" });
    state.wakesAgain.set("s1", { at: Date.now() + 60_000 });
    paintStatus(chat);
    el.dispatch("click");
    try {
      await until(() => doc.document.body.querySelector(".sp-comeback"), "its Comes back part");
      const presses = () => [".sp-wakeagain button", ".sp-comeback button"].map((s) => doc.document.body.querySelector(s));
      /** Offered on the page: drawn, and no write where the page is a view-only device's (harness.css's rule, above). @param {any} b */
      const offered = (b) => !!b && !(root.classList.contains("view-only") && b.closest("[data-writes]"));
      assert.deepEqual(presses().map(offered), [true, true], "a window that follows the chat: a press takes it over");
      page.follows = false;
      paintStatus(chat);
      assert.deepEqual(presses().map(offered), [true, true], "the window that writes it");
      const shown = presses();
      page.viewOnly = true;
      paintViewOnly();
      assert.deepEqual(presses().map(offered), [false, false], "a view-only device's page");
      assert.deepEqual([".sp-wakeagain .sp-count", ".sp-comeback .sp-count"].map((s) => !!doc.document.body.querySelector(s)?.textContent), [true, true], "the words stay");
      page.viewOnly = false;
      paintViewOnly();
      assert.deepEqual(presses().map(offered), [true, true], "its scope widened: back");
      assert.ok(presses().every((b, i) => b === shown[i]), "the same buttons: nothing drawn again for it");
    } finally {
      el.dispatch("click");
      root.classList.remove("view-only");
    }
  });
});

// (fails before: yes — nothing on the page pressed the chat's stop for a try again; what the status is handed is run
// in harness-fork-pill.test.js)
test("the page: Don't try again is the chat's Stop, whose words leave the status and the rows at once; who writes the chat changes nothing of the status, a view-only scope only the page's class", () => {
  const app = appSource();
  assert.match(app, /onDropWakeAgain: \(\) => void dropWakeAgain\(\),/);
  const drop = app.slice(app.indexOf("async function dropWakeAgain()"), app.indexOf("\n}\n", app.indexOf("async function dropWakeAgain()")));
  assert.match(drop, /await api\(`\/sessions\/\$\{encodeURIComponent\(chainId\)\}\/stop`, \{ method: "POST" \}\);\n\s*sidebar\.wakeAgainSaid\(chainId, null\);/, "the stop, then the words off the status and the rows");
  assert.match(drop, /catch \(e\) \{\n\s*toast\(errText\(e\), "err"\);/, "a refusal said, the words kept");
  const body = (/** @type {string} */ fn) => app.slice(app.indexOf(fn), app.indexOf("\n}\n", app.indexOf(fn)));
  assert.match(body("function paintWriting()"), /^function paintWriting\(\) \{\n  followConnectors\(\);\n  composer\.setReadOnly\(readOnlyNow\(\), `Open \$\{openWhere\(\)\} — type here to take it over`\);$/, "changing writer updates connector recovery and the box without repainting wake status");
  assert.match(body("function paintViewOnly()"), /document\.documentElement\.classList\.toggle\("view-only", on\);/, "the scope: the page's class");
});
