// The chat's find (Ctrl+F, src/ui/harness/find.js) starts where a chat is read, at the bottom (the owner's of 12-11:
// "it should search from bottom to top"): the newest match is the first, Enter and the up chevron step to the older one,
// and where the cap cuts it keeps the newest.
// (fails before: yes — the matches were listed top-down, the first the oldest, and the cap kept the oldest 200)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hitsNewestFirst } from "../src/ui/harness/find.js";

test("the newest match comes first, each node's from its end", () => {
  const texts = ["Parser one, parser two", "nothing here", "the PARSER at the bottom"];
  assert.deepEqual(hitsNewestFirst(texts, "parser").hits, [
    { node: 2, at: 4 },
    { node: 0, at: 12 },
    { node: 0, at: 0 },
  ]);
});

test("the cap keeps the newest matches and says more stood above them", () => {
  const texts = ["aa aa", "aa", "aa aa"];
  assert.deepEqual(hitsNewestFirst(texts, "aa", 3), { hits: [{ node: 2, at: 3 }, { node: 2, at: 0 }, { node: 1, at: 0 }], capped: true });
  assert.equal(hitsNewestFirst(texts, "aa", 5).capped, false, "exactly at the cap is not past it");
  assert.deepEqual(hitsNewestFirst(texts, "zz"), { hits: [], capped: false });
});

test("Enter and the up chevron step up to the older match; Shift+Enter and the down chevron back down; the changes scope counts in the page's order", () => {
  const find = readFileSync("src/ui/harness/find.js", "utf8");
  assert.match(find, /if \(e\.key === "Enter"\) \{ e\.preventDefault\(\); step\(e\.shiftKey \? -1 : 1\); \}/);
  assert.match(find, /title: "Older \(Enter\)", "aria-label": "Older match", html: ICONS\.chevronUp, onclick: \(\) => step\(1\)/);
  assert.match(find, /title: "Newer \(Shift\+Enter\)", "aria-label": "Newer match", html: ICONS\.chevronDown, onclick: \(\) => step\(-1\)/);
  assert.match(find, /const found = hitsNewestFirst\(nodes\.map\(\(n\) => n\.textContent \|\| ""\), needle\);/);
  // (fails before: yes — the review of 12-11: the Edit rows came before every file card, whatever the page's order)
  assert.match(find, /\.\.\.Array\.from\(root\.querySelectorAll\("\.file-card"\)\)\]\.sort\(\(a, b\) => \(a\.compareDocumentPosition\(b\) & Node\.DOCUMENT_POSITION_FOLLOWING \? -1 : 1\)\);/);
});
