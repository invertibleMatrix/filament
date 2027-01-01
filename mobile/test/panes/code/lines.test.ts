import { inker } from "../../../src/panes/code/ink";
import { diffRows, fileRows } from "../../../src/panes/code/lines";

const inked = (path: string, ...lines: string[]) => {
  const ink = inker(path);
  return lines.map((line) => ink(line).filter(({ ink }) => ink).map(({ ink, text }) => `${ink}:${text}`));
};

it("tells a language's words, texts, numbers and notes apart", () => {
  expect(inked("a.ts", 'const n = add(1, "two"); // three')).toEqual([["key:const", "call:add", "number:1", 'text:"two"', "note:// three"]]);
  expect(inked("a.py", "def run(x): return None  # why")).toEqual([["key:def", "call:run", "key:return", "number:None", "note:# why"]]);
  expect(inked("a.json", '{ "name": "x", "n": 2 }')).toEqual([['call:"name"', 'text:"x"', 'call:"n"', "number:2"]]);
  expect(inked("x/Dockerfile", "RUN a # b")).toEqual([["type:RUN", "note:# b"]]);
  expect(inked("a.js", "keys.delete(index)")).toEqual([["call:delete"]]);
  expect(inked("a.sql", "SELECT a FROM b -- all")).toEqual([["key:SELECT", "key:FROM", "note:-- all"]]);
  expect(inked("notes.md", "let it be")).toEqual([[]]);
});

it("carries on what a line leaves open, and nothing it closed", () => {
  expect(inked("a.js", "/* one", "two */ let x", "`a", "b` + 1")).toEqual([["note:/* one"], ["note:two */", "key:let"], ["text:`a"], ["text:b`", "number:1"]]);
  expect(inked("a.py", '"""one"""', "if x")).toEqual([['text:"""one"""'], ["key:if"]]);
  expect(inked("a.html", '<a href="x">it</a>')).toEqual([["key:<a", 'text:"x"', "key:></a>"].flatMap((one) => (one === "key:></a>" ? ["key:>", "key:</a>"] : [one]))]);
  // Every letter of a line comes back.
  const line = "  if (a['b'] === `c`) { return /x/; } // 漢字 🙂";
  expect(inker("a.js")(line).map(({ text }) => text).join("")).toBe(line);
});

it("numbers a diff's lines by the file they stand in, and says where it goes on", () => {
  const rows = diffRows("diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n@@ -40,2 +40,3 @@ function go() {\n a\n+\tb\n\\ No newline at end of file\n", "x.js");
  expect(rows.map(({ sign, no, pieces }) => `${sign}${no ?? ""} ${pieces.map(({ text }) => text).join("")}`)).toEqual(["1 one", "-2 two", "+2 TWO", "3 three", "@ function go() {", "40 a", "+41   b"]);
});

it("has a file's lines, cut where no one reads on, and as wide as they are", () => {
  const rows = fileRows(`a\r\n${"x".repeat(1200)}\n漢字\n`, "a.txt");
  expect(rows.map(({ no, wide }) => [no, wide])).toEqual([[1, 1], [2, 1001], [3, 4]]);
});
