// @ts-check
// The chat's mode as an agent is told it (core/mode-words.js, n1): one text for Filament's own loop and the coding
// agents, said to the loop at its turn's start wherever its request's earlier messages last said otherwise — never in
// its system prompt.
import test from "node:test";
import assert from "node:assert/strict";
import { modeHeardIn, modeToSay, READ_ONLY_LIFTED_TEXT, READ_ONLY_LIFTED_WORDS, READ_ONLY_TEXT, READ_ONLY_WORDS } from "../src/core/mode-words.js";
import { modeBlocks } from "../src/adapters/agents/acp/prompt.js";

/** A person's message with the blocks a turn's start put after it. @param {string} words @param {string[]} [after] */
const msg = (words, after = []) => ({ role: "user", content: [{ type: "text", text: words }, ...after.map((text) => ({ type: "text", text }))] });
const reply = (/** @type {string} */ text) => ({ role: "assistant", content: [{ type: "text", text }] });

// (fails before: yes — n1: the loop was never told its chat runs in Read-only mode, so a refusal read as the person's no)
test("the loop's turn start says Read-only where its earlier messages do not, once; its end once it lifts; again after a summary", () => {
  // A chat opened in Read-only mode: its first turn is told.
  assert.equal(modeToSay("read-only", modeHeardIn([])), READ_ONLY_TEXT);
  // The next turn's request holds it on the first message, as the turn kept it (turn-said.js): nothing said.
  const second = [msg("hello", [READ_ONLY_TEXT]), reply("hi")];
  assert.equal(modeHeardIn(second), "read-only");
  assert.equal(modeToSay("read-only", modeHeardIn(second)), "");
  // The mode lifted: its end, once.
  assert.equal(modeToSay("auto", modeHeardIn(second)), READ_ONLY_LIFTED_TEXT);
  const third = [...second, msg("two"), reply("ok"), msg("three", [READ_ONLY_LIFTED_TEXT]), reply("ok")];
  assert.equal(modeHeardIn(third), "lifted");
  assert.equal(modeToSay("auto", modeHeardIn(third)), "");
  // Read-only again: said again, the newest block counts.
  assert.equal(modeToSay("read-only", modeHeardIn(third)), READ_ONLY_TEXT);
  // A compaction's summary holds no block, even where it kept the words: said again.
  assert.equal(modeToSay("read-only", modeHeardIn([msg(`Summary: ${READ_ONLY_WORDS}`), reply("ok")])), READ_ONLY_TEXT);
  // A chat never Read-only hears nothing of it.
  assert.equal(modeToSay("edit", modeHeardIn([msg("hello"), reply("hi")])), "");
  assert.equal(modeHeardIn([{ role: "user", content: "plain string, nothing said" }]), null);
});

// (fails before: yes — the review of n1: the words anywhere counted, so a paste of mode-words.js held back the block a
// switch to Read-only owed, and a reply that quoted them told a chat never Read-only that it no longer was)
test("only Filament's own mode block counts: the words quoted, pasted or answered are no block", () => {
  const pasted = [msg(`what does this do?\n${READ_ONLY_WORDS}\n${READ_ONLY_LIFTED_WORDS}`), reply(`It says: ${READ_ONLY_WORDS}`)];
  assert.equal(modeHeardIn(pasted), null);
  assert.equal(modeToSay("read-only", modeHeardIn(pasted)), READ_ONLY_TEXT, "a switch to Read-only is told all the same");
  assert.equal(modeToSay("edit", modeHeardIn(pasted)), "", "a chat never Read-only is told nothing of its end");
  // The block whole in the model's own reply is none of Filament's either.
  assert.equal(modeHeardIn([msg("one"), reply(READ_ONLY_TEXT)]), null);
});

test("the coding agents' mode block is the loop's words", () => {
  assert.deepEqual(modeBlocks("read-only").map((b) => b.text), [READ_ONLY_TEXT]);
  assert.ok(READ_ONLY_TEXT.includes(READ_ONLY_WORDS));
});
