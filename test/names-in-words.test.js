// @ts-check
// HarnessV3-Launch F14: one way to name a preset and a session, on every screen. A preset in words is Title case:
// there are no presets now (the owner's of 11-07), and a settings card kept from before says the one it names so, in
// the words that say where a setting came from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { presetWords } from "../src/ui/lib/format.js";
import { sourceWords } from "../src/ui/harness/lib/labels.js";

// (fails before: yes — neither helper existed; the harness's Start board had its own `titled`, the console none)
test("presetWords: a preset's name in Title case, the rest as stored; nothing for no name", () => {
  assert.equal(presetWords("balanced"), "Balanced");
  assert.equal(presetWords("my-fast_2"), "My-fast_2", "a saved name: its first letter");
  assert.equal(presetWords("Balanced"), "Balanced");
  for (const none of ["", null, undefined]) assert.equal(presetWords(none), "", String(none));
});

// (fails before: yes — "preset max", where the Start board said "preset Max"; now a card kept from before presets went)
test("where a setting came from names its preset in words", () => {
  assert.equal(sourceWords("preset", "max"), "preset Max");
  assert.equal(sourceWords("preset"), "the applied preset");
});
