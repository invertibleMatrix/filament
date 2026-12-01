// @ts-check
// A list where its type says one, read as that type says (core/lists.js, and the page's copy): `Array.isArray` narrows
// a readonly list to `any[]`, which types its items any, so typecheck let a ChatServer be pushed to as a list in
// chat-servers.js `serversFor` (g-shape's review, t-isarray-any).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import * as server from "../src/core/lists.js";
import * as page from "../src/ui/lib/lists.js";

// (fails before: yes — there was no such rule, on either side)
test("the page's copy is the server's: the same rule, word for word, below each file's own header", () => {
  const body = (/** @type {string} */ f) => readFileSync(new URL(f, import.meta.url), "utf8").replace(/^(\/\/.*\r?\n)+/, "");
  assert.equal(body("../src/ui/lib/lists.js"), body("../src/core/lists.js"));
  assert.deepEqual(Object.keys(page).sort(), Object.keys(server).sort());
});

// (fails before: yes — as above)
test("a list is itself, and anything else none", () => {
  for (const { isList, listOf } of [server, page]) {
    const list = Object.freeze(["a"]);
    assert.equal(listOf(list), list, "the list itself, not a copy");
    for (const other of [null, undefined, "a", 3, { length: 1, 0: "a" }]) {
      assert.deepEqual(listOf(/** @type {any} */ (other)), []);
      assert.equal(isList(other), false);
    }
    assert.equal(isList([]), true);
  }
});

/** The typecheck's errors on `code`, a file beside this one, by line and words. @param {string} code */
const typeErrors = (code) => {
  const file = fileURLToPath(new URL("./lists-typed.js", import.meta.url));
  const same = (/** @type {string} */ f) => f.replace(/\\/g, "/").toLowerCase() === file.replace(/\\/g, "/").toLowerCase();
  const options = { allowJs: true, checkJs: true, noEmit: true, strict: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, lib: ["lib.es2022.d.ts"], types: [] };
  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists, readFile } = host;
  host.getSourceFile = (f, lang, ...rest) => (same(f) ? ts.createSourceFile(f, code, lang) : getSourceFile.call(host, f, lang, ...rest));
  host.fileExists = (f) => same(f) || fileExists.call(host, f);
  host.readFile = (f) => (same(f) ? code : readFile.call(host, f));
  const program = ts.createProgram([file], options, host);
  return ts.getPreEmitDiagnostics(program).map((d) => `${d.file && same(d.file.fileName) ? d.file.getLineAndCharacterOfPosition(Number(d.start)).line + 1 : d.file?.fileName}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
};

// (fails before: yes — through `Array.isArray`, each of the three typechecked: the items were any)
test("a readonly list's items keep their type through either copy, so typecheck catches one taken for what it is not; a list that may change still may", () => {
  for (const at of ["../src/core/lists.js", "../src/ui/lib/lists.js"]) {
    const code = [
      "// @ts-check",
      `import { isList, listOf } from ${JSON.stringify(at)};`,
      "/** @param {readonly { name: string }[] | null | undefined} chat @param {number | readonly number[]} port @param {string[] | undefined} kept */",
      "export function f(chat, port, kept) {",
      "  for (const e of listOf(chat)) e.push(1);",
      "  if (isList(port)) port[0].push(2);",
      "  else port.push(3);",
      "  if (isList(kept)) kept.push(\"kept\");",
      "}",
    ].join("\n");
    assert.deepEqual(typeErrors(code), [
      "5: Property 'push' does not exist on type '{ name: string; }'.",
      "6: Property 'push' does not exist on type 'number'.",
      "7: Property 'push' does not exist on type 'number'.",
    ], at);
  }
});
