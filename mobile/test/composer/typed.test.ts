import { chatTag } from "../../../src/ui/harness/lib/labels.js";
import { cursorAfter, meant, put, shown, sign, tokenAt, type Tags } from "../../src/composer/typed";

it.each([
  ["/", 1, { sign: "/", query: "", from: 0, first: true }],
  ["see @src/a", 10, { sign: "@", query: "src/a", from: 4, first: false }],
  ["@qa and @", 9, { sign: "@", query: "", from: 8, first: false }],
  ["@qa @sec", 8, { sign: "@", query: "sec", from: 4, first: true }],
  ["cost $5 now", 7, { sign: "$", query: "5", from: 5, first: false }],
  ["mail a@b.dev", 12, null],
  ["@src done", 9, null],
])("finds the word a list opens on in %j", (text, at, token) => expect(tokenAt(text, at)).toEqual(token));

it("puts a pick in its word's place, with one space after it and the cursor there", () => {
  expect(put({ text: "see @pl", at: 7 }, { insert: "@docs/PLAN.md " })).toEqual({ text: "see @docs/PLAN.md ", at: 18 });
  expect(put({ text: "see @pl now", at: 7 }, { insert: "@docs/PLAN.md " })).toEqual({ text: "see @docs/PLAN.md now", at: 18 });
  expect(put({ text: "see @sr", at: 7 }, { insert: "@src/" })).toEqual({ text: "see @src/", at: 9 });
  expect(put({ text: "go on #x", at: 8 }, { insert: "", prefixLine: "@mem load c1" })).toEqual({ text: "@mem load c1\ngo on ", at: 19 });
  expect(sign({ text: "see", at: 3 }, "@")).toEqual({ text: "see @", at: 5 });
});

it("knows where the cursor went with what was typed", () => {
  expect([cursorAfter("ab", "abc"), cursorAfter("abcd", "abXcd"), cursorAfter("axb", "ab"), cursorAfter("", "hello")]).toEqual([3, 3, 1, 5]);
});

it("shows a tagged chat by its name alone, and keeps it a tag for as long as its name stands whole", () => {
  const tags: Tags = new Map();
  const [one, other, long] = [chatTag("Fix the [login]", "a1"), chatTag("Fix the [login]", "b2"), chatTag("Fix", "c3")];
  const text = `Read ${one}, ${other} and ${long}.`;
  const seen = "Read #Fix the [login], #Fix the [login] 2 and #Fix.";
  expect(shown(text, tags)).toBe(seen);
  expect(meant(seen, tags)).toBe(text);
  // The same names stand for the same chats however they are typed about.
  expect(meant(`Please: ${seen}`, tags)).toBe(`Please: ${text}`);
  expect(shown(other, tags)).toBe("#Fix the [login] 2");
  expect(meant("Read #Fixed and #Fi", tags)).toBe("Read #Fixed and #Fi");
  // Another box knows none of them.
  expect(meant(seen, new Map())).toBe(seen);
});
