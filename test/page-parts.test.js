// @ts-check
// The page's parts (ui/harness/app/*.js) take what they need of the page by its name, and the page hands it out by the
// same (app.js `page`). A name it does not hold is undefined there, which neither the types say — the page's is any,
// as it is made of its parts — nor a test of a part with a page of its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const HARNESS = new URL("../src/ui/harness/", import.meta.url);
/** @param {string} path */
const read = (path) => readFileSync(new URL(path, HARNESS), "utf8");

// (fails before: yes — the router asked the page for a name it never held, and no address could be opened)
test("every name a part takes of the page is one the page holds", () => {
  const held = /\nconst page = \{\n([\s\S]*?)\n\};/.exec(read("app.js"))?.[1] || "";
  const has = new Set([...held.matchAll(/\bget (\w+)\(\)/g)].map((m) => m[1]));
  for (const line of held.split("\n").filter((l) => !/\b[gs]et /.test(l))) for (const name of line.split(",")) has.add(name.trim());
  assert.ok(has.size > 200, `the page's names are read: ${has.size}`);
  let taken = 0;
  /** @type {string[]} */
  const none = [];
  for (const file of readdirSync(new URL("app/", HARNESS))) {
    const code = read(`app/${file}`).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    const names = [...code.matchAll(/const \{([^{}]*)\} = page;/g)].flatMap((m) => m[1].split(",").map((n) => n.split(":")[0].trim())).filter(Boolean);
    for (const m of code.matchAll(/(?<![\w.$"'/-])page\.(\w+)/g)) names.push(m[1]);
    taken += names.length;
    for (const name of new Set(names)) if (!has.has(name)) none.push(`${file}: ${name}`);
  }
  assert.ok(taken > 500, `the parts' names are read: ${taken}`);
  assert.deepEqual(none, []);
});
