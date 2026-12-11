// @ts-check
// An edit card draws its diff only while it stands open, and lets it go as it closes (render.js `readsChange`,
// `diffToggled`): a diff is an element a line and a span a token, and a long turn's closed edit cards near the screen
// each drew theirs — the owner's window of 12-11 climbed to 300,000 elements in one long turn, the browser's own
// memory to 770 MB. The counts on its row are read as it nears the screen, closed or open; the change's patch is kept
// for drawing again (diff-render.js `DIFFS_KEPT`), never a drawing: each opening draws its own.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { alignEvents } from "../src/ui/harness/lib/labels.js";
import { roundRows } from "../src/ui/harness/conversation/tools/render.js";
import { readChange } from "../src/ui/harness/lib/diff-render.js";

/** @type {ReturnType<typeof stubDocument>} */
let doc;
/** @type {any} */
let realFetch;
before(() => {
  doc = stubDocument();
  realFetch = globalThis.fetch;
  // The run's changes: round 1 touched a.js; its patch is none on record, so its drawing is the card's words.
  globalThis.fetch = /** @type {any} */ (async () => ({ ok: true, status: 200, json: async () => ({ rounds: [{ round: 1, files: [{ path: "a.js", added: 3, removed: 1, patch: "" }] }] }) }));
});
after(() => {
  globalThis.fetch = realFetch;
  doc.restore();
});

const tick = () => new Promise((r) => setImmediate(r));
const EVENTS = [
  { type: "round-start", round: 1 },
  { type: "tool-start", round: 1, id: "e1", name: "edit", args: "a.js", card: { kind: "edit", title: "Edit", subject: "a.js" } },
  { type: "tool-end", round: 1, id: "e1", ok: true, ms: 4 },
];
/** A press on a card's row that opens or closes it. @param {any} card @param {boolean} open */
const press = (card, open) => {
  card.querySelector("summary").dispatch("click");
  card.open = open;
  card.dispatch("toggle");
};

// (fails before: yes — a closed card's read drew its whole diff into the card)
test("a closed edit card says its counts and holds no diff; opened, its diff is drawn; closed, let go; opened again, drawn anew", async () => {
  // The change read already (a card drawn before it): the card reads it at once, as it is drawn.
  await readChange("run-1", "a.js", { round: 1 });
  const card = /** @type {any} */ (roundRows(alignEvents(EVENTS).byRound.get(1), { drawn: new Map(), runId: "run-1" })[0]);
  /** @type {any} */ (globalThis).document.body.append(card);
  const slot = card.querySelector(".inline-diff-slot");
  assert.ok(slot, "its diff's place stands, so its row opens");
  await tick();
  await tick();
  assert.equal(card.open, false);
  assert.match(String(card.querySelector(".edit-counts")?.textContent), /\+3.*−1/, "its counts, read");
  assert.equal(slot.childNodes.length, 0, "closed: no diff drawn");
  press(card, true);
  await tick();
  assert.equal(slot.textContent, "No patch recorded for this file.", "opened: drawn");
  const drawing = slot.firstChild;
  press(card, false);
  assert.equal(slot.childNodes.length, 0, "closed: let go");
  press(card, true);
  await tick();
  assert.equal(slot.textContent, "No patch recorded for this file.");
  assert.notEqual(slot.firstChild, drawing, "a drawing of its own at each opening");
});
