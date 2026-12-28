// @ts-check
// What the phone's app takes of the desktop as it is: a module that reaches no element, no server call and no feed of the
// page, by itself or through any it imports. Not a test of its own.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const LIB = new URL("../../src/ui/harness/lib/", import.meta.url);
/** The page's own: its elements, its server's calls, its feed, whether it shows. */
const PAGE = /\/ui\/(?:lib\/dom|harness\/lib\/(?:api|bus|page-shown|ui))\.js$/;

/** Fails where a module of src/ui/harness/lib reaches the page, and says through which. @param {string} file */
export function pageFree(file) {
  /** How each file was reached. @type {Map<string, string[]>} */
  const seen = new Map([[new URL(file, LIB).href, [file]]]);
  for (const [at, way] of seen) {
    assert.doesNotMatch(at, PAGE, way.join(" > "));
    const code = readFileSync(new URL(at), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const [, from] of code.matchAll(/^(?:import|export)\b[^;]*?\bfrom\s+"(\.[^"]+)"/gm)) {
      const to = new URL(from, at).href;
      if (!seen.has(to)) seen.set(to, [...way, from]);
    }
  }
}
