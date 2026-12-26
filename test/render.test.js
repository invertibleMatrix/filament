import { test } from "node:test";
import assert from "node:assert/strict";
import { lineDiff, describeStopReason, mapStopReason, ThoughtInliner, sanitizeUnicodeTags } from "../src/app/acp-render.js";

test("lineDiff finds the minimal line changes", () => {
  const ops = lineDiff("a\nb\nc\nd\ne", "a\nB\nc\nd\ne\nf");
  assert.deepEqual(ops.map((o) => o.t).join(""), "=-+===+");
});

test("stop reasons get words and the right wire vocabulary", () => {
  assert.match(describeStopReason("refusal", "Cursor"), /Cursor refused/); assert.equal(describeStopReason("end_turn", "x"), null);
  assert.equal(mapStopReason("refusal", "anthropic"), "refusal"); assert.equal(mapStopReason("refusal", "openai"), "content_filter");
  assert.equal(mapStopReason("max_tokens", "openai"), "length"); assert.equal(mapStopReason("cancelled", "anthropic"), "end_turn");
});

test("sanitizeUnicodeTags strips the invisible U+E0000 block and nothing else", () => {
  // These characters are invisible in a terminal and in a diff, so every assertion is on code points or on the
  // surrounding text — never on what the string looks like.
  const tagged = `a\u{E0041}\u{E0042}\u{E0043}b`;
  assert.equal(sanitizeUnicodeTags(tagged), "ab", "the tag block is removed and the text closes up");
  assert.equal(sanitizeUnicodeTags("plain text with no tags"), "plain text with no tags", "ordinary text is untouched");
  // The fast path returns the SAME string object when there is nothing to strip: this runs on every chunk of every
  // agent reply, so it must not allocate for the 99% case.
  const clean = "no tags here";
  assert.equal(sanitizeUnicodeTags(clean), clean, "identical by value");
  assert.ok(Object.is(sanitizeUnicodeTags(clean), clean), "and by identity — no copy allocated");
  // The whole Tags block, at both ends
  assert.equal(sanitizeUnicodeTags("\u{E0000}x\u{E007F}"), "x", "the whole E0000–E007F block");
  // Things that must NOT be stripped. The variation-selector ranges are the ones worth pinning: U+E0100–U+E01EF sits
  // immediately after the Tags block and WAS stripped by an earlier draft of this function, which silently changes
  // which glyph a CJK ideograph renders as — corruption dressed up as cleaning. U+FE00–FE0F does the same for emoji.
  for (const keep of [
    "héllo wörld", "emoji 🎉🔥", "\uFEFFleading bom", "中文 テスト", "a\u200Db",
    "tab\tand\nnewline", "code `backticks` and \\backslash",
    "\u{E0100}", "\u{E01EF}", "\u{FE0F}", "\u{FE00}",          // variation selectors, both ranges
    "\u{82A6}\u{E0101}",                                        // a real CJK ideographic variation sequence
    "👨\u200D👩\u200D👧\u{FE0F}",                                 // an emoji ZWJ sequence with a selector
  ]) {
    assert.equal(sanitizeUnicodeTags(keep), keep, `preserved: ${JSON.stringify(keep)}`);
  }
  // A tag character embedded in otherwise-legitimate text is still removed, and the neighbours survive
  assert.equal(sanitizeUnicodeTags("\u{82A6}\u{E0041}\u{FE0F}"), "\u{82A6}\u{FE0F}", "only the tag goes");
  // Degenerate inputs
  assert.equal(sanitizeUnicodeTags(""), "", "empty stays empty");
  assert.equal(sanitizeUnicodeTags(null), "", "null becomes an empty string, not 'null'");
  assert.equal(sanitizeUnicodeTags(undefined), "");
  assert.equal(sanitizeUnicodeTags(42), "42", "a non-string is coerced, not thrown");
  // A string that is ONLY tags becomes empty, and the caller must not then emit an empty delta
  assert.equal(sanitizeUnicodeTags("\u{E0041}\u{E0042}"), "");
});

test("ThoughtInliner quotes a thought in order, holds trailing newlines, and closes with a blank line", () => {
  const q = new ThoughtInliner();
  assert.equal(q.thought("\n  first line\n", "Some text"), "\n\n> 💭 first line");
  assert.equal(q.thought("second\n", "Some text\n\n> 💭 first line"), "\n> second");
  assert.equal(q.close("Some text\n\n> 💭 first line\n> second"), "\n\n");
  assert.equal(q.close("x"), "", "closing twice adds nothing");
  assert.equal(q.thought("fresh", ""), "> 💭 fresh", "no blank line at the very start of a reply");
  assert.equal(q.thought("", ""), "", "empty chunks add nothing");
  assert.equal(q.close("> 💭 fresh\n"), "\n");
});
