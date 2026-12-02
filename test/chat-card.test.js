// @ts-check
// A chat's hover card (ui-polish, the owner's design of 12-01 and answers): one card says what a chat is in place of a
// tooltip on each part of its row — its maker's tile, name, project, age and turns; the model its newest turn ran on
// and what ran it; the account that turn spent with its plan's fullest window; where it works; what it does now; what
// it ended with (lib/chat-card.js). It shows beside the bar, level with its row, once the pointer rests there half a
// second, one at a time, and gives way to the row's own buttons (lib/ui.js `hoverCard`).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { chatCard, chatCardFacts } from "../src/ui/harness/lib/chat-card.js";
import { ICONS } from "../src/ui/harness/lib/icons.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { fakeH, textOf } from "./helpers/fake-dom.js";
import { mockTimers } from "./helpers/clock.js";

const mk = /** @type {any} */ (fakeH);
const NOW = Date.UTC(2026, 11, 1, 12);

/** An account on a plan, its 5-hour window the fullest, as the Library's accounts hold it. @param {any} [over] @returns {any} */
const account = (over = {}) => ({
  upstream: "cc-work", agentName: "Claude Code", label: "Work",
  account: {
    identity: { kind: "account", label: "ada@northwind.dev", plan: "max", email: "ada@northwind.dev", organization: null, detail: null, billing: "plan" },
    signedOut: false, identityAt: NOW, windows: [{ id: "5h", kind: "session", label: "5-hour", usedPercent: 64, resetsAt: null, windowMins: 300, status: null, at: NOW, source: "agent", state: "ok", pace: null }],
    fullest: "5h", spent: false, freeAt: null, extra: null, credits: null, resetCredits: null, reached: null, noWindows: null, at: NOW,
  },
  ...over,
});

/** A card's input with nothing said but its name. @param {any} [over] @returns {import("../src/ui/harness/lib/chat-card.js").CardInput} */
const input = (over = {}) => ({ name: "Left bar polish", project: "", at: null, turns: 0, on: null, runner: "", account: null, where: null, apart: null, from: "", state: null, last: null, ...over });

// (fails before: yes — lib/chat-card.js is new: a row said these in a tooltip on each of its parts)
test("the card says the model and what ran it, the account with its plan and fullest window, where it works and who started it", () => {
  const f = chatCardFacts(input({
    project: "llmshim", at: NOW - 3_600_000, turns: 46,
    on: { model: "opus-xhigh", agentModel: "claude-opus-5-5", agent: "claude-code", upstream: "cc-work" }, runner: "Claude Code",
    account: account(), where: { text: "bugs", title: "the bugs worktree" }, apart: { text: "+2", title: "2 commits not on main" },
    from: "Studio's agents", state: { words: "Working", tone: "run" }, last: "  Fixed the hover card.  ",
  }), NOW);
  assert.equal(f.maker.key, "anthropic");
  assert.equal(f.sub, "llmshim · 1 h ago · 46 turns");
  assert.deepEqual(f.rows, [
    ["Model", "Claude Opus 5.5 · Claude Code"],
    ["Account", "Work (Max) · 5h 64%"],
    ["Where", "bugs · 2 commits not on main"],
    ["From", "Studio's agents"],
  ]);
  assert.deepEqual(f.state, { words: "Working", tone: "run" });
  assert.equal(f.last, "Fixed the hover card.");
});

// (fails before: yes — lib/chat-card.js is new)
test("a line nothing says is left out: no account where nobody is signed in or none is known, no runner its model already names", () => {
  const bare = chatCardFacts(input(), NOW);
  assert.deepEqual([bare.rows, bare.sub, bare.state, bare.last], [[], "", null, ""]);
  assert.equal(chatCardFacts(input({ turns: 1, at: NOW - 10_000 }), NOW).sub, "just now · 1 turn");
  // The model's own name says what ran it ("Codex" in GPT-5.5 Codex), so it is said once.
  assert.deepEqual(chatCardFacts(input({ on: { model: "gpt-5.5-codex", agent: "codex" }, runner: "Codex" }), NOW).rows, [["Model", "GPT-5.5 Codex"]]);
  const out = account();
  out.account.signedOut = true;
  const nobody = account();
  nobody.account.identity = { ...nobody.account.identity, kind: "none" };
  const unsaid = account({ account: null });
  for (const a of [out, nobody, unsaid]) assert.deepEqual(chatCardFacts(input({ account: a }), NOW).rows, [], "no Account row");
  // A plan the agent named none of, and a window not read yet, leave their words out; the Default account is named so.
  const plain = account({ label: "" });
  plain.account.identity.plan = null;
  plain.account.windows = [];
  plain.account.fullest = null;
  assert.deepEqual(chatCardFacts(input({ account: plain }), NOW).rows, [["Account", "Default"]]);
  assert.equal(chatCardFacts(input({ state: { words: "", tone: "" } }), NOW).state, null, "a state with no words says none");
});

// (fails before: yes — lib/chat-card.js is new)
test("the card is drawn as the design has it: the maker's tile without a hover of its own, the rows, the state in its tone, the last line", () => {
  const card = chatCard(mk, chatCardFacts(input({
    project: "llmshim", turns: 2, on: { model: "gemini-3.1-pro" }, where: { text: "main", title: "" },
    state: { words: "Waits for you: asks: Which file?", tone: "needs" }, last: "Read the plan.",
  }), NOW));
  assert.deepEqual([card.attrs.class, card.attrs.role], ["chat-card", "tooltip"]);
  const [head, ...rest] = card.kids;
  assert.equal(head.attrs.class, "chc-head");
  const [tile, who] = head.kids;
  assert.deepEqual([tile.attrs.class, tile.attrs["data-maker"], tile.attrs.title], ["now-tile t-maker", "google", null], "the card says the model: its tile, nothing");
  assert.deepEqual(who.kids.map((/** @type {any} */ k) => [k.attrs.class, textOf(k)]), [["chc-name", "Left bar polish"], ["chc-sub", "llmshim · 2 turns"]]);
  assert.deepEqual(rest.map((/** @type {any} */ k) => [k.attrs.class, textOf(k)]), [
    ["chc-row", "Model|Gemini 3.1 Pro"],
    ["chc-row", "Where|main"],
    ["chc-state is-needs", "Waits for you: asks: Which file?"],
    ["chc-last", "Read the plan."],
  ]);
  // Its own names: the command center's rows are `cc-*`, and a card's row took their height and hover (seen on the
  // screenshot of 12-01).
  for (const el of [head, ...head.kids, ...who.kids, ...rest]) {
    for (const c of String(el.attrs.class).split(/\s+/)) assert.doesNotMatch(c, /^cc-/, `${c} is the command center's`);
  }
  // Nothing names a model: the chat's glyph on its gray tile, as Now's row of it wears.
  const glyph = chatCard(mk, chatCardFacts(input(), NOW)).kids[0].kids[0];
  assert.deepEqual([glyph.attrs.class, glyph.attrs.html], ["now-tile t-done", ICONS.messageSquare]);
});

// (fails before: yes — lib/ui.js had no hover card: each part of a row had a tooltip of its own)
test("the card shows beside the bar, level with its row, once the pointer rests half a second; one at a time; never on a row's button or a drag", async () => {
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  mockTimers(mock.timers, { apis: ["setTimeout", "setInterval"] });
  // The page's window's timers are the mocked ones, read as each is called.
  g.window.setTimeout = (/** @type {() => void} */ fn, /** @type {number} */ ms) => setTimeout(fn, ms);
  g.window.clearTimeout = (/** @type {any} */ t) => clearTimeout(t);
  g.window.setInterval = (/** @type {() => void} */ fn, /** @type {number} */ ms) => setInterval(fn, ms);
  g.window.clearInterval = (/** @type {any} */ t) => clearInterval(t);
  try {
    const { hoverCard, CARD_REST_MS } = await import("../src/ui/harness/lib/ui.js");
    assert.equal(CARD_REST_MS, 500, "the owner's answer of 12-01: about half a second");
    const bar = /** @type {any} */ (document.createElement("nav"));
    bar.getBoundingClientRect = () => ({ top: 0, left: 0, right: 260, bottom: 900, width: 260, height: 900 });
    document.body.append(bar);
    /** The rows under the pointer. @type {Set<any>} */
    const hovered = new Set();
    /** A row of the bar at `top`, its card built as it shows, saying `name`. @param {string} name @param {number} top */
    const rowAt = (name, top) => {
      const row = /** @type {any} */ (document.createElement("div"));
      const matches = row.matches.bind(row);
      row.matches = (/** @type {string} */ sel) => (sel === ":hover" ? hovered.has(row) : matches(sel));
      row.getBoundingClientRect = () => ({ top, left: 8, right: 252, bottom: top + 30, width: 244, height: 30 });
      const pin = document.createElement("button");
      row.append(document.createElement("span"), pin);
      bar.append(row);
      let built = 0;
      hoverCard(row, {
        build: () => {
          built++;
          const card = /** @type {any} */ (document.createElement("div"));
          card.className = "chat-card";
          card.textContent = name;
          card.offsetWidth = 300;
          card.offsetHeight = 120;
          return card;
        },
        beside: () => bar,
      });
      return { row, pin, body: row.children[0], built: () => built };
    };
    const cards = () => Array.from(document.querySelectorAll(".chat-card"), (c) => String(c.textContent));
    /** The pointer onto `el` in `row`. @param {any} row @param {any} el @param {any} [ev] */
    const over = (row, el, ev = {}) => {
      hovered.add(row);
      row.dispatch("pointerover", { target: el, buttons: 0, ...ev });
    };
    const a = rowAt("first", 100);
    const b = rowAt("second", 860);

    over(a.row, a.body);
    mock.timers.tick(CARD_REST_MS - 1);
    assert.deepEqual(cards(), [], "passing along the list shows none");
    mock.timers.tick(1);
    assert.deepEqual(cards(), ["first"]);
    const card = /** @type {any} */ (document.querySelector(".chat-card"));
    assert.deepEqual([card.style.left, card.style.top], ["268px", "100px"], "beside the bar (its right edge and the gap), level with the row");
    over(a.row, a.body);
    assert.equal(a.built(), 1, "a move within the row keeps the card it shows");

    // The pointer goes to the next row: the first card goes at once, the next waits its own rest.
    hovered.delete(a.row);
    a.row.dispatch("pointerleave");
    over(b.row, b.body);
    assert.deepEqual(cards(), []);
    mock.timers.tick(CARD_REST_MS);
    const low = /** @type {any} */ (document.querySelector(".chat-card"));
    assert.deepEqual([cards(), low.style.top], [["second"], `${900 - 120 - 8}px`], "kept in the window");

    // On the row's own button the card gives way to its tooltip, and rests again once back on the row.
    over(b.row, b.pin);
    assert.deepEqual(cards(), []);
    mock.timers.tick(CARD_REST_MS * 2);
    assert.deepEqual(cards(), [], "none while on the button");
    over(b.row, b.body);
    mock.timers.tick(CARD_REST_MS);
    assert.deepEqual(cards(), ["second"]);

    // A press takes it away; a pointer that drags arms none.
    b.row.dispatch("pointerdown");
    assert.deepEqual(cards(), []);
    over(b.row, b.body, { buttons: 1 });
    mock.timers.tick(CARD_REST_MS);
    assert.deepEqual(cards(), [], "a drag shows none");

    // A row drawn again under the pointer hears no leave: the card watches its row, and goes once it is not under it.
    over(a.row, a.body);
    mock.timers.tick(CARD_REST_MS);
    assert.deepEqual(cards(), ["first"]);
    hovered.delete(a.row);
    mock.timers.tick(250);
    assert.deepEqual(cards(), [], "gone at the watch's next look");
    // A rest that ends off the row shows none.
    over(a.row, a.body);
    hovered.delete(a.row);
    mock.timers.tick(CARD_REST_MS);
    assert.deepEqual(cards(), []);
  } finally {
    mock.timers.reset();
    doc.restore();
  }
});
