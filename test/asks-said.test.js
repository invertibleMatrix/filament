// @ts-check
// What the cards that ask the person say and offer, as the conversation and the phone's app draw them alike: a permission
// and a question (lib/turn-ask.js), the card before a message is sent (lib/room-ask.js), a switch's between turns and
// while a turn runs (lib/switch-ask.js), and a spent plan's (lib/limit-ask.js), with no page here. The conversation's own
// drawing of them: test/ask-card.test.js, switch-card.test.js, permission-*.test.js, agent-accounts.test.js.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { limitGroups, limitSaid } from "../src/ui/harness/lib/limit-ask.js";
import { roomCard, SEND } from "../src/ui/harness/lib/room-ask.js";
import { switchAsked, switchNow } from "../src/ui/harness/lib/switch-ask.js";
import { permissionSaid, questionSaid } from "../src/ui/harness/lib/turn-ask.js";
import { markedParts } from "../src/ui/harness/lib/words.js";
import { pageFree } from "./helpers/page-free.js";

test("the asks are page-free, as the phone needs them", () => {
  for (const f of ["turn-ask.js", "room-ask.js", "switch-ask.js", "limit-ask.js", "room-ways.js", "compacting-words.js", "words.js", "failure.js"]) pageFree(f);
});

test("a model's words by their inline marks: code and bold apart, the rest as it stands", () => {
  assert.deepEqual(markedParts("run `npm i` **now**, 2 * 3"), [{ text: "run ", as: "" }, { text: "npm i", as: "code" }, { text: " ", as: "" }, { text: "now", as: "b" }, { text: ", 2 * 3", as: "" }]);
  assert.deepEqual(markedParts(""), []);
});

describe("a permission", () => {
  /** @param {any} paused @param {any} [o] */
  const said = (paused, o) => permissionSaid({ paused }, o);
  const ids = (/** @type {ReturnType<typeof said>} */ s) => s.answers.map((a) => a.id);
  const keeps = { hand: "bash", folder: "x", commands: ["npm i"] };

  test("its one always-row: the project's where the ask carries a rule, else the chat's where the card can keep one", () => {
    assert.deepEqual(ids(said({ command: "npm i" })), ["allow", "deny"]);
    assert.deepEqual(ids(said({ command: "npm i", offer: { tool: "bash", shape: "npm *" }, keeps }, { inChat: true })), ["allow", "project", "deny"]);
    assert.deepEqual(ids(said({ command: "npm i", keeps }, { inChat: true })), ["allow", "chat", "deny"]);
    assert.deepEqual(ids(said({ command: "npm i", keeps })), ["allow", "deny"], "a card that could keep nothing offers no such row");
    const only = said({ command: "npm i", reason: "It writes files", always: true, offer: { tool: "bash", shape: "npm *" } });
    assert.deepEqual([ids(only), only.answers[0].label], [["allow", "deny"], "Allow always"], "an agent that offers only to always allow");
    assert.match(only.only, /^The agent offers only to always allow this/);
  });

  test("the question's own words only where neither the command nor the change is shown", () => {
    assert.equal(said({ question: "Allow it?", reason: "why" }).words, "Allow it?");
    assert.equal(said({ question: "Allow it?", reason: "why", command: "npm i" }).words, "why");
    const c = said({ question: "Allow it?", changes: [{ file: "a/b/c.js", patch: "", added: 1, removed: 0, created: true, omitted: 1 }], changesLeft: 2 });
    assert.deepEqual([c.words, c.more, c.changes[0].name, c.changes[0].dir, c.changes[0].tag, c.changes[0].more], ["", "2 more files in this change", "c.js", "a/b", "New file", "1 more line not shown"]);
  });
});

test("a question: its choices sent by their whole label, then Other… for one's own words; with none, a text box alone", () => {
  const q = questionSaid({ paused: { question: "Which?", options: [{ label: "A…", fullLabel: "A, the long one", description: "first" }] } });
  assert.deepEqual(q.answers?.map((a) => [a.label, a.button, !!a.words]), [["A, the long one", "A…", false], ["Other…", "Send", true]]);
  assert.deepEqual([questionSaid({ paused: { question: "Which?" } }).answers, questionSaid({ paused: {} }).hint], [null, "Enter your answer..."]);
});

describe("the card before a message is sent", () => {
  /** @param {string} id @param {any} [o] */
  const way = (id, o = {}) => ({ id, label: `By ${id}`, sub: `${id} in a line`, recommended: false, disabled: false, title: `what ${id} does.`, writes: id === "side", main: true, after: "", cost: "", pace: "", note: "", tag: "", folds: id === "fold", ...o });
  const can = { options: true, sendAsIs: true, neverAsk: true, carryOptions: true };

  test("before the ways come it stands on the session's own way; then on the one recommended, and a pick holds through a reweigh", () => {
    const kept = {};
    const card = roomCard("", { kind: "size", tokens: 408_000, usable: 400_000 }, can, kept);
    assert.deepEqual([card.face().ways, card.face().act.label, card.compacts().way], [[], "Compact and send", null]);
    card.took({ ways: [way("same"), way("side", { recommended: true, tag: "Recommended" }), way("fold", { main: false })], writer: "zai/glm-5.3", writable: true });
    assert.deepEqual(card.face().ways.map((o) => [o.id, o.on, o.tag]), [["same", false, ""], ["side", true, "Recommended"]]);
    assert.deepEqual([card.face().rest.map((o) => o.id), card.face().more, card.face().writerFor], [["fold"], "More ways (1)", "for “By side”"]);
    card.pick("fold");
    assert.equal(card.pickWriter("zai/glm-5.3"), false, "the one that writes now is no pick");
    assert.equal(card.pickWriter("openai/gpt-6"), true, "another is, and the ways are weighed again");
    card.took({ ways: [way("same"), way("side", { recommended: true }), way("fold", { main: false })] });
    assert.deepEqual([card.compacts(), kept], [{ way: "fold", once: { model: "openai/gpt-6" }, carry: undefined }, { picked: true, chosen: "fold", model: "openai/gpt-6" }]);
    assert.deepEqual(roomCard("", { kind: "size" }, can, kept).compacts().way, "fold", "drawn again, it stands as it was left");
  });

  test("after a break Send it as it is comes first and is recommended, the ways after it untagged but Costly", () => {
    const card = roomCard("", { kind: "cold", tokens: 180_000, estimated: true }, can);
    card.took({ ways: [way("side", { recommended: true, tag: "Recommended" }), way("same", { tag: "Costly" })] });
    const face = card.face();
    assert.deepEqual(face.ways.map((o) => [o.id, o.on, o.tag, o.figures]), [[SEND, true, "Recommended", ["≈180K"]], ["side", false, "", []], ["same", false, "Costly", []]]);
    assert.deepEqual([card.sends(), face.act.label], [true, "Send"]);
    card.pick("side");
    assert.deepEqual([card.sends(), card.face().act.label], [false, "Compact and send"]);
  });

  test("a way that cannot run now says why, and with none that can, the act waits", () => {
    const card = roomCard("", { kind: "size" }, can);
    card.took({ ways: [way("side", { disabled: true, title: "no side model" })] });
    assert.deepEqual([card.face().ways[0].line, card.face().ways[0].off, card.face().act.off], ["Can't run now. No side model", true, true]);
  });

  test("a lost session's forms: the fullest that fits chosen, one past the line picked has room made first, and the size said is the form's", () => {
    const card = roomCard("", { kind: "lost", carry: "words", tokens: 4500, usable: 100_000 }, can);
    const form = (/** @type {string} */ id, /** @type {number} */ tokens, fits = true, recommended = false) => ({ id, label: id, sub: "", title: "", recommended, disabled: false, tokens, fits });
    card.took({ ways: [way("fold", { recommended: true })] });
    card.tookForms({ ways: [form("plain", 140_000, false), form("fold", 60_000, true, true), form("words", 4500)] });
    assert.deepEqual([card.carries(), card.sends(), card.face().ways[0].figures], ["fold", true, ["60K"]]);
    card.pickForm("plain");
    assert.deepEqual([card.carries(), card.sends(), card.compacts()], ["plain", false, { way: "fold", once: null, carry: "plain" }]);
    card.pickForm("words");
    assert.equal(card.carries(), undefined, "the server's own form is not sent back with Send it as it is");
  });
});

describe("a switch", () => {
  const ways = [{ id: "plain", label: "Whole", sub: "", recommended: false, disabled: false, title: "" }, { id: "side", label: "Summary by GLM first", sub: "", recommended: true, disabled: false, title: "" }];

  test("between turns: the server's form until they are weighed, then the one recommended; the side model picked writes its summary", () => {
    /** @type {any} */
    const ask = { kind: "switched", switch: { to: { name: "Codex" }, suggested: "plain", side: { way: "side", by: "zai/glm-5.3", cache: null } } };
    const card = switchAsked(ask);
    assert.deepEqual([card.answers(), card.act(false).label], [{ form: "plain", sideModel: null }, "Weighing…"]);
    card.took({ ways });
    card.pickWriter("openai/gpt-6");
    assert.deepEqual(card.answers(), { form: "side", sideModel: "openai/gpt-6" });
    assert.match(card.face().ways[1].sub, /^the side model picked here reads Filament's copy/);
    card.pick("plain");
    assert.deepEqual(card.answers(), { form: "plain", sideModel: null }, "no side model goes with a form it does not write");
  });

  /** @param {any} pending @param {any} [o] @returns {any} */
  const sw = (pending, o = {}) => ({ on: { name: "claude-opus-5-5", agent: false, effort: "high" }, pending: { id: 1, kind: "effort", changed: ["effort"], cache: "keeps", account: false, name: "claude-opus-5-5", to: { effort: "low" }, problem: null, follows: null, carry: null, cannot: null, ...pending }, move: null, ...o });

  test("while a turn runs: asked, its step is chosen; answered, it says what comes and how to change it", () => {
    const asked = switchNow(sw({}))?.card;
    assert.deepEqual([asked?.answers(null), asked?.face(null).ways?.map((o) => [o.id, o.on]), asked?.held(false)], [{ when: "step", carry: null, sideModel: null }, [["step", true], ["next", false]], false]);
    const answered = switchNow(sw({ follows: true }))?.card;
    assert.deepEqual([answered?.face(null).title, answered?.face(null).acts, answered?.face(null).act], ["Switching at its next step", ["instead", "change"], null]);
    answered?.reopen();
    assert.equal(answered?.face(null).act?.label, "Switch at its next step", "opened again, it asks");
    assert.equal(switchNow(sw({ problem: "it is signed out" }))?.card?.answers(null).when, "next", "a step no turn could run is not chosen");
  });

  test("a move to another engine waits for its forms, and tries again with the carry it had", () => {
    const card = switchNow(sw({ kind: "engine", cannot: "busy", carry: "side", sideModel: "openai/gpt-6" }))?.card;
    assert.deepEqual([card?.held(false), card?.held(true), card?.before(), card?.face(null).acts], [true, false, { when: "step", carry: "side", sideModel: "openai/gpt-6" }, ["again"]]);
  });

  test("a change no card asks about is one line, and nothing waiting is no card", () => {
    const line = switchNow(sw({ asks: false, follows: false, problem: "it is signed out." }));
    assert.deepEqual([line?.card, line?.line], [null, "The effort from High to Low at the next turn: this turn cannot run on Claude Opus 5.5 (it is signed out)"]);
    assert.equal(switchNow({ on: null, pending: null, move: null }), null);
  });
});

describe("a plan spent", () => {
  const T = 1_796_000_000_000;
  /** @type {any} */
  const limit = { upstream: "codex", account: { label: "Codex", email: "a@x.y", kind: "chatgpt" }, windows: [], freeAt: T + 60_000, reached: null };
  /** @param {string} upstream @param {any} [o] @returns {any} */
  const row = (upstream, o = {}) => ({ upstream, agent: "codex", type: "codex", name: upstream, off: false, account: { identity: { kind: "chatgpt", email: `${upstream}@x.y` }, spent: false, windows: [], resetCredits: { available: 2 }, ...o } });
  const own = row("codex", { spent: true });
  const at = (/** @type {any} */ o) => limitSaid(limit, { rows: [own], at: T, now: T, armed: null, taken: null, going: null, credited: false, can: { cancel: true, resume: true, credit: true, retry: true }, ...o });

  test("its accounts by one button each group: one named, several behind a list", () => {
    assert.deepEqual(limitGroups(limit, [own, row("work"), { ...row("claude"), agent: "claude" }, { ...row("other"), agent: "claude" }], T).map((g) => [g.label, g.primary, g.rows.length]), [["Switch to work", true, 1], ["Continue with…", false, 2]]);
  });

  test("until the reset, Resume and the credit; past it, Retry in their place", () => {
    const before = at({});
    assert.deepEqual([!!before.resume, before.resume?.primary, !!before.credit, before.retry], [true, true, true, null]);
    const past = at({ now: T + 61_000 });
    assert.deepEqual([past.resume, past.credit, past.retry], [null, null, { primary: true }]);
    assert.deepEqual([at({ credited: true }).retry, at({ credited: true }).credit], [{ primary: true }, null], "a credit that reset it");
    assert.match(String(at({ now: T + 61_000, armed: T + 60_000 }).resume?.label), /Cancel$/, "one armed says itself until it fires");
  });

  test("one way at a time: the others stand down, but the Cancel of what is under way", () => {
    const going = at({ going: "continue" });
    assert.deepEqual([going.held, going.stop, going.resume?.held], [true, true, true]);
    const armed = at({ going: "continue", armed: T + 60_000 });
    assert.deepEqual([armed.stop, armed.resume?.held], [false, false], "a countdown's own Cancel stays live");
    assert.deepEqual([at({ taken: { by: "retry", said: "Sent again" } }).taken, at({ taken: { by: "retry", said: "Sent again" } }).resume?.held], ["Sent again", true]);
  });
});
