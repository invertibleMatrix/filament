// @ts-check
// The fixed list a finding agent's result ends with (core/findings.js): read from the last Findings line, and asked for
// in the same words wherever an agent hunts or checks, the shipped Bug Hunter orchestrator's among them. Moved here
// from the Teams tests as Teams went (the plan's p8): Bug Hunter writes the list BugHunters' lead wrote.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { FINDING_LIMITS, findingsFormat, findingsOf } from "../src/core/findings.js";
import { SHIPPED_CARDS } from "../src/services/agent-cards.js";

const HUNT = [
  "Merged the six reports; two were the same bug.",
  "",
  "Findings:",
  "- (an early draft)",
  "",
  "Then the checks.",
  "",
  "## Findings",
  "- **Found** | Notify while a question waits sends the result twice | `app/result-delivery.js:118` | Hunter 3 — a failing test",
  "- Found | a || b is read as one | core/pool.js:233 | Hunter 6",
  "- Plausible | Off by one in the lexer | lex.js:9",
  "- Not covered | P4's checks | - | Hunter 9 had no slot until the end",
  "",
  "That is all.",
].join("\n");

describe("the fixed list a finding agent's result ends with", () => {
  test("read from the last Findings line: each kind, title, where and note in its order; another line ends it; none is null", () => {
    const f = findingsOf(HUNT);
    assert.deepEqual(f?.items, [
      { kind: "found", title: "Notify while a question waits sends the result twice", where: "app/result-delivery.js:118", note: "Hunter 3 — a failing test" },
      { kind: "found", title: "a || b is read as one", where: "core/pool.js:233", note: "Hunter 6" },
      { kind: "plausible", title: "Off by one in the lexer", where: "lex.js:9", note: "" },
      { kind: "uncovered", title: "P4's checks", where: "", note: "Hunter 9 had no slot until the end" },
    ], "bold and code marks gone, a title's || kept whole, a dash for no place");
    assert.deepEqual(f?.counts, { found: 2, confirmed: 0, plausible: 1, uncovered: 1, dismissed: 0 });
    const checked = findingsOf("Checked.\n\nFindings:\n1. Confirmed | the null read | parse.js:3 | read it\n2) Dismissed | the double send | - | it is sent once\n- Maybe | not a kind");
    assert.deepEqual(checked?.items.map((x) => [x.kind, x.title, x.where]), [["confirmed", "the null read", "parse.js:3"], ["dismissed", "the double send", ""]], "numbered too; an unknown kind ends it");
    assert.equal(findingsOf("Found: parse.js:3 reads a field of null. Plausible: none."), null, "a result written freely");
    assert.equal(findingsOf("Findings:\n\nnone this time"), null);
    const long = findingsOf(`Findings:\n- Found | ${"x".repeat(500)} | a.js:1`);
    assert.equal(long?.items[0].title.length, FINDING_LIMITS.title);
  });

  test("Bug Hunter ends its result with it, a hunt's and a check's alike, after its subject line; what it asks for is what is read", () => {
    assert.match(findingsFormat(), /^End your result with a line that says only "Findings:"[\s\S]*a hunt's ranked by harm, the worst first[\s\S]*\n- Found \| <the bug, in a few words> \| <file>:<line> \|[\s\S]*\n- Not covered \| <the area> \| - \|/);
    assert.match(findingsFormat(), /\n- Confirmed \|[\s\S]*\n- Dismissed \|/);
    assert.doesNotMatch(findingsFormat(), /\u2014/, "no em dash in what a model reads");
    const thinks = String(SHIPPED_CARDS.bughunter.thinks);
    assert.ok(thinks.endsWith(findingsFormat()));
    assert.match(thinks, /Start with one line, "Subject: " and your verdict in under 20 words\.\n\nEnd your result/);
    const example = findingsOf(`Findings:\n${findingsFormat().split("\n").slice(1).join("\n")}`);
    assert.deepEqual(example?.items.map((x) => x.kind), ["found", "confirmed", "plausible", "dismissed", "uncovered"]);
  });
});
