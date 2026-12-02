// @ts-check
// A sub-agent's card builds its body — its facts and Open conversation, the prompt it was given, its report's markdown,
// the list of its calls — only while it stands open, and lets it go as it closes (render.js `placeBody`), as it does its
// calls' rows (closed-card-rows.test.js): a lead's closed cards held every builder's report drawn whole, most of the
// elements a chat on the shelf held. Find still finds a word in a closed card's body: the cards whose words hold it
// build their bodies for the search, closed still (`revealCalls`), and let them go as the bar closes (`foldCalls`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { alignEvents } from "../src/ui/harness/lib/labels.js";
import { chipActions } from "../src/ui/harness/conversation/tools/layout.js";
import { roundRows, revealCalls, foldCalls } from "../src/ui/harness/conversation/tools/render.js";

/** @type {ReturnType<typeof stubDocument>} */
let doc;
/** @type {typeof chipActions.openSubagent} */
let hadOpen = null;
before(() => {
  doc = stubDocument();
  hadOpen = chipActions.openSubagent;
  chipActions.openSubagent = () => {};
});
after(() => {
  chipActions.openSubagent = hadOpen;
  doc.restore();
});

const REPORT = "## Where it reads ahead\n\nThe lexer **peeks** two tokens in `next()`.\n\n- the lexer at line 40\n- the parser at line 12";
/** A sub-agent at work: launched with its prompt, one call made. */
const STARTED = [
  { type: "round-start", round: 1 },
  { type: "tool-start", round: 1, id: "a1", name: "agent", args: { brief: "map the parser" } },
  { type: "subagent-start", round: 1, parent: "a1", agentId: "sa_1", exchange: 0, description: "map the parser", agent: "scout", prompt: "Map the parser and say where it looks forward." },
  { type: "subagent-tool-start", round: 1, parent: "a1", id: "r1", name: "read", args: "tokens.js", card: { kind: "read", title: "Read", subject: "tokens.js" } },
  { type: "subagent-tool-end", round: 1, parent: "a1", id: "r1", name: "read", ok: true, ms: 3, chars: 2, preview: "ok" },
];
/** Its end, its report with it. */
const ENDED = [
  ...STARTED,
  { type: "subagent-end", round: 1, parent: "a1", agentId: "sa_1", ok: true, status: "done", ms: 41_500, rounds: 2, tokensIn: 900, tokensOut: 100, report: REPORT },
  { type: "tool-end", round: 1, id: "a1", ok: true },
];
/** @param {any[]} evs @param {Map<string, any>} drawn @param {boolean} [live] */
const draw = (evs, drawn, live = false) => roundRows(alignEvents(evs).byRound.get(1), { drawn, live, runId: "run-1" });
/** The card's row: Filament's own agent's stands over the lines of what it drew. @param {any} el */
const foldOf = (el) => (el.classList.contains("sub-drew") ? el.children[0] : el);
/** Its body's box, under its row's summary. @param {any} el */
const bodyOf = (el) => foldOf(el).querySelector(".sub-card");
/** The rows in a card's list of calls. @param {any} el @returns {any[]} */
const callRows = (el) => el.querySelector('.tool-children[data-key="calls"]')?.querySelectorAll(".tool-row") || [];
/** Every element under `el`. @param {any} el */
const elements = (el) => el.querySelectorAll("*").length;
/** A press on a card's row that opens or closes it. @param {any} fold @param {boolean} open */
const press = (fold, open) => {
  fold.querySelector("summary").dispatch("click");
  fold.open = open;
  fold.dispatch("toggle");
};

// (fails before: yes — a closed card drew its whole body at each drawing: its facts, its prompt, its report's markdown)
test("a closed card holds its row alone; opened, its body whole; drawn again open, the same elements; closed, it lets them go", () => {
  const drawn = new Map();
  const [card] = draw(ENDED, drawn);
  const fold = foldOf(card);
  assert.equal(fold.open, false);
  assert.ok(bodyOf(card), "its body's box stands, so its row opens");
  assert.equal(bodyOf(card).childNodes.length, 0, "closed: nothing in it");
  for (const part of [".sub-meta", ".subagent-open", ".sub-label", ".sub-prompt", ".sub-report", ".tool-children"]) assert.equal(card.querySelector(part), null, `closed: no ${part}`);
  assert.match(String(fold.querySelector("summary").textContent), /1 tool use · 1,000 tokens · 41\.5s/, "its line says what it did still");
  const closed = elements(card);
  press(fold, true);
  assert.equal(fold.querySelector(".sub-prompt")?.textContent, "Map the parser and say where it looks forward.");
  assert.match(String(fold.querySelector(".sub-report")?.innerHTML), /<b>peeks<\/b>/, "its report, drawn as markdown");
  assert.ok(fold.querySelector(".subagent-open"), "its Open conversation");
  assert.equal(callRows(card).length, 1, "its call's row");
  assert.ok(elements(card) > closed);
  // Drawn again while it stands open: what stands is kept.
  const [prompt, report, open] = [".sub-prompt", ".sub-report", ".subagent-open"].map((p) => fold.querySelector(p));
  const [again] = draw(ENDED, drawn, true);
  assert.equal(again, card, "the card that stood");
  assert.deepEqual([".sub-prompt", ".sub-report", ".subagent-open"].map((p) => fold.querySelector(p)), [prompt, report, open], "its parts, as they stood");
  press(fold, false);
  assert.equal(bodyOf(card).childNodes.length, 0, "closed: its body let go");
  assert.equal(elements(card), closed);
  assert.deepEqual([...drawn.keys()].filter((k) => k !== "call:a1"), [], "and nothing keeps its call's row");
});

// (fails before: yes — the body of a card a live turn drew closed was drawn at every one of its sub-agent's events)
test("a card a live turn draws: closed, nothing at any of its events; opened, its body, and the report drawn into it as its sub-agent ends", () => {
  const drawn = new Map();
  const [card] = draw(STARTED, drawn, true);
  const fold = foldOf(card);
  assert.ok(fold.classList.contains("running"));
  assert.equal(bodyOf(card).childNodes.length, 0, "closed while it runs: nothing");
  draw([...STARTED, { type: "subagent-tool-start", round: 1, parent: "a1", id: "g1", name: "grep", args: "peek", card: { kind: "search", title: "Search", subject: "peek" } }], drawn, true);
  assert.equal(bodyOf(card).childNodes.length, 0, "its next call drawn: nothing still");
  press(fold, true);
  const prompt = fold.querySelector(".sub-prompt");
  assert.ok(prompt, "opened: its prompt");
  assert.equal(fold.querySelector(".sub-report"), null, "no report while it works");
  const [ended] = draw(ENDED, drawn, true);
  assert.equal(ended, card);
  assert.equal(fold.querySelector(".sub-prompt"), prompt, "its prompt as it stood");
  assert.match(String(fold.querySelector(".sub-report")?.innerHTML), /Where it reads ahead/, "its report, drawn into the open card");
  press(fold, false);
  assert.equal(bodyOf(card).childNodes.length, 0, "closed: let go");
});

// (fails before: yes — every closed card's body stood whole, Find's words in it or not, and Find searched a closed card's
// calls alone: a word of its report or its prompt built nothing)
test("Find builds the body of a closed card whose words hold it, closed still, its calls' rows only where they hold it; keeps it through the card's drawings; lets it go as its words leave and as the bar closes", () => {
  const drawn = new Map();
  const root = /** @type {any} */ (doc.document.createElement("div"));
  const [card, other] = draw([...ENDED, { type: "tool-start", round: 1, id: "t1", name: "Task", args: "Check the docs", card: { kind: "subagent", title: "Task", subject: "Check the docs" } }, { type: "subagent-start", round: 1, parent: "t1", description: "Check the docs" }], drawn);
  root.append(card, other);
  const fold = foldOf(card);
  assert.equal(revealCalls(root, "pe"), 0, "two characters build none");
  assert.equal(revealCalls(root, "nothing like it"), 0, "no card holds it: none built");
  assert.deepEqual([bodyOf(card).childNodes.length, bodyOf(other).childNodes.length], [0, 0]);
  assert.equal(revealCalls(root, "peeks"), 1, "a word of its report");
  assert.equal(fold.open, false, "closed still: Find opens the one its match is in");
  assert.match(String(fold.querySelector(".sub-report")?.innerHTML), /peeks/, "the report, where Find reads it");
  assert.equal(callRows(card).length, 0, "its calls' rows hold no such word: none");
  assert.equal(bodyOf(other).childNodes.length, 0, "the other card builds nothing");
  assert.equal(revealCalls(root, "peeks"), 0, "searched again: built already");
  // Its card drawn again while Find holds it: its body stands.
  const report = fold.querySelector(".sub-report");
  draw(ENDED, drawn, true);
  assert.equal(fold.querySelector(".sub-report"), report, "kept through the drawing");
  // A word of its prompt, then one of its calls: its rows with its body.
  assert.equal(revealCalls(root, "looks forward"), 0, "its body stands already: nothing more built");
  assert.equal(revealCalls(root, "tokens.js"), 1, "a word of its calls: their rows built");
  assert.ok(callRows(card).some((r) => String(r.textContent).includes("tokens.js")));
  // Words that leave it: its body goes; a word of the other card's builds that one's.
  assert.equal(revealCalls(root, "the docs"), 1, "the other card's task");
  assert.deepEqual([bodyOf(card).childNodes.length, callRows(card).length], [0, 0], "the first lets its body and rows go");
  assert.ok(bodyOf(other).querySelector(".sub-prompt"), "the other's body built");
  // Find opens the card at its match: what Find built stands; its calls' rows are built as it opens.
  assert.equal(revealCalls(root, "peeks"), 1);
  const built = fold.querySelector(".sub-report");
  fold.open = true;
  fold.dispatch("toggle");
  assert.equal(fold.querySelector(".sub-report"), built, "the same report");
  assert.equal(callRows(card).length, 1, "its calls' rows, opened");
  assert.equal(revealCalls(root, "check the"), 1, "the other's: the open card is not searched");
  // The bar closes: the card closed lets its body go, the one opened keeps it.
  foldCalls(root);
  assert.equal(bodyOf(other).childNodes.length, 0, "the closed card lets its body go");
  assert.equal(fold.querySelector(".sub-report"), built, "the opened card keeps its own");
  press(fold, false);
  assert.equal(bodyOf(card).childNodes.length, 0, "and lets it go as it closes");
  draw(ENDED, drawn);
  assert.equal(bodyOf(card).childNodes.length, 0, "and a drawing after builds none");
});
