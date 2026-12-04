// @ts-check
// An agent's thread says how each of its calls ended (the owner's of 12-04, design artifact agents-tab-redrawn-bryh,
// screen 6: "Each row says how it ended: ✓, ✗ with the count or exit code, Refused, or the lines an edit added and
// removed. Each is colored and has a word."). Its host asks for it (render.js `outcomes`, which only the thread's
// `cardsEl` passes): a command's row ends in a green ✓ with what it returned or a red ✗ with its exit code, from the
// call's own ok and exit code; a refused call's status is red, as a failure's (a status is a pill everywhere: aqua.css).
// The chat's own rows are as they were.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { alignEvents } from "../src/ui/harness/lib/labels.js";
import { roundRows } from "../src/ui/harness/conversation/tools/render.js";

/** @type {ReturnType<typeof stubDocument>} */
let doc;
before(() => {
  doc = stubDocument();
});
after(() => doc.restore());

/** @param {string} id @param {string} [name] @param {Record<string, any>} [input] */
const start = (id, name = "bash", input = { command: "npm test" }) => ({ type: "tool-start", round: 1, name, args: String(input.command ?? input.path ?? ""), id, input, ts: Date.now() - 2000 });
/** @param {string} id @param {Record<string, any>} [more] @param {string} [name] */
const end = (id, more = {}, name = "bash") => ({ type: "tool-end", round: 1, name, ok: true, ms: 300, id, chars: 2, preview: "ok", ...more });
/** The round's rows, as the thread draws them (`outcomes`) or the chat does. @param {any[]} events @param {object} [o] @returns {any[]} */
const rows = (events, o = { outcomes: true }) => roundRows(alignEvents(events).byRound.get(1), o);
/** A row as it reads: its words after its verb, its outcome (its tone and words), and its status (its classes and words). @param {any} row */
const said = (row) => {
  const out = row.querySelector(".tool-outcome");
  const status = row.querySelector(".tool-status");
  return [row.querySelector(".tool-secondary")?.textContent ?? "", out ? `${out.className.replace("tool-outcome ", "")} ${out.textContent}` : null, status ? `${status.className} ${status.textContent}` : null];
};

// (fails before: yes — the thread drew a command's end as the chat does, "exit 1 · 2 chars" in the row's quiet words,
// no mark, no color)
test("in the thread a command ends in ✓ with what it returned, or ✗ with its exit code; a failure says it once", () => {
  assert.deepEqual(said(rows([start("a"), end("a", { exitCode: 0 })])[0]), ["npm test", "is-ok 2 chars", null], "ran through: ✓ and its size");
  assert.deepEqual(said(rows([start("b"), end("b", { ok: false, exitCode: 1 })])[0]), ["npm test", "is-bad exit 1", null], "failed with its code: ✗ exit 1, no Failed beside it");
  assert.deepEqual(said(rows([start("c"), end("c", { exitCode: 2 })])[0]), ["npm test", "is-bad exit 2", null], "a code other than 0 is no success, whatever its runner said");
  assert.deepEqual(said(rows([start("d"), end("d")])[0]), ["npm test", "is-ok 2 chars", null], "a runner that reports no code: its ok");
  assert.equal(rows([start("b2"), end("b2", { ok: false, exitCode: 1 })])[0].querySelector(".tool-outcome").getAttribute("title"), "It exited with 1 · 2 chars", "its facts on hover");
  assert.deepEqual(said(rows([start("e"), end("e", { ok: false })])[0]), ["npm test · 2 chars", null, "tool-status Failed"], "failed with no code: its status says it");
  assert.deepEqual(said(rows([start("f")])[0]).slice(1), [null, null], "running: no end yet");
});

// (fails before: yes — Refused stood in the gray of a call stopped or denied, as the chat draws it)
test("in the thread a refused call's status is red, as a failure's; the other ways a call stops stay quiet", () => {
  assert.deepEqual(said(rows([start("r"), end("r", { ok: false, refused: true, rule: "Bash(rm:*)" })])[0]), ["npm test · rule Bash(rm:*)", null, "tool-status Refused"]);
  assert.deepEqual(said(rows([start("n"), end("n", { ok: false, declined: true })])[0]).slice(1), [null, "tool-status soft Denied"]);
  assert.deepEqual(said(rows([start("g"), end("g", { background: "bg_1" })])[0]).slice(1), [null, "tool-status soft In the background"], "moved to the background: no end of its own yet");
  const read = rows([start("x", "read", { path: "src/a.js" }), end("x", { ok: false, preview: "ENOENT" }, "read")])[0];
  assert.deepEqual(said(read).slice(1), [null, "tool-status Failed"], "any call's failure; only a command has a ✓ or a ✗");
  const group = rows([start("p"), end("p", { exitCode: 0 }), start("q"), end("q", { ok: false, exitCode: 1 })]);
  assert.equal(group.length, 1, "two commands, one group");
  assert.equal(group[0].querySelector(".tool-status").textContent, "1 failed", "its failed count");
  assert.deepEqual(group[0].querySelectorAll(".tool-children .tool-outcome").map((/** @type {any} */ o) => o.textContent), ["2 chars", "exit 1"], "each command in it says how it ended");
});

// (fails before: no — the chat's own rows are pinned as they stand: none of this reaches them)
test("the chat's own rows draw as they did: the exit code in their words, statuses in words", () => {
  const chat = (/** @type {any[]} */ events) => said(rows(events, {})[0]);
  assert.deepEqual(chat([start("a"), end("a", { exitCode: 0 })]), ["npm test · exit 0 · 2 chars", null, null]);
  assert.deepEqual(chat([start("b"), end("b", { ok: false, exitCode: 1 })]), ["npm test · exit 1 · 2 chars", null, "tool-status Failed"]);
  assert.deepEqual(chat([start("r"), end("r", { ok: false, refused: true, rule: "Bash(rm:*)" })]), ["npm test · rule Bash(rm:*)", null, "tool-status soft Refused"]);
});
