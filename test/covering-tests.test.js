// @ts-check
// The test files that cover a change (scripts/covering-tests.mjs, t-covering-tests): a change's covering run missed
// left-bar.test.js, which reads sidebar.js as src("sidebar.js") (86f502a15), and a new file git did not know yet.
import "./helpers/clean-env.js";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NOT_COVERING, coveringTests } from "../scripts/covering-tests.mjs";
import { scratchDir } from "./helpers/scratch.js";
import { removeDirs } from "./helpers/wait.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const top = scratchDir("filament-covering-");
after(() => removeDirs(top));

/** A project of its own: each file and its words. @param {Record<string, string>} files */
const project = (files) => {
  const root = join(top, `p${readdirSync(top).length}`);
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), text);
  }
  return root;
};

// (fails before: yes — there was no such script; a covering run was a grep by hand)
test("a test covers what it names, reads or walks, what its helpers do for it, and what a helper's export it uses names; nothing else", () => {
  const root = project({
    "src/core/thing.js": "export const thing = 1;\n",
    "src/ui/sheet.css": ".a {}\n",
    "src/ui/harness/side.js": "export const side = 1;\n",
    "test/fixtures/fake.mjs": "// a fake\n",
    "test/helpers/h.js": [
      'import { dirname, join } from "node:path";',
      'import { fileURLToPath } from "node:url";',
      "const HERE = dirname(fileURLToPath(import.meta.url));",
      "// Its comment names src/core/thing.js: no test of its importers' covers it for that.",
      'export const FAKE = join(HERE, "..", "fixtures", "fake.mjs");',
      "export function copyIt(dir) {",
      '  return join(dir, "fake.mjs");',
      "}",
      "export const plain = () => 1;",
      "",
    ].join("\n"),
    "test/a.test.js": [
      'import { readFileSync } from "node:fs";',
      'import { plain } from "./helpers/h.js";',
      "const src = (p) => readFileSync(new URL(`../src/ui/harness/${p}`, import.meta.url), \"utf8\");",
      'src("side.js");',
      "",
    ].join("\n"),
    "test/b.test.js": 'import { FAKE } from "./helpers/h.js";\n',
    "test/c.test.js": 'import { copyIt } from "./helpers/h.js";\n',
    "test/d.test.js": [
      'import { dirname, join } from "node:path";',
      'import { fileURLToPath } from "node:url";',
      'const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");',
      'walk(join(ROOT, "src", "ui"));',
      "",
    ].join("\n"),
    "test/e.test.js": 'import "../src/core/thing.js";\nreadFileSync(new URL("../src/ui/sheet.css", import.meta.url));\n',
    "test/parity/harness.test.js": 'import "../../src/core/thing.js";\n',
  });
  const run = (/** @type {string[]} */ changed) => Object.fromEntries(coveringTests(changed, { root }));
  assert.deepEqual(run(["src/ui/harness/side.js"]), { "test/a.test.js": ["src/ui/harness/side.js (named)"], "test/d.test.js": ["src/ui/harness/side.js (walked)"] });
  assert.deepEqual(run(["test/fixtures/fake.mjs"]), {
    "test/b.test.js": ["test/fixtures/fake.mjs (named through test/helpers/h.js)"],
    "test/c.test.js": ["test/fixtures/fake.mjs (named through test/helpers/h.js)"],
  });
  assert.deepEqual(run(["src/core/thing.js"]), { "test/e.test.js": ["src/core/thing.js (named)"] }, "the parity harness never, nor a helper's comment");
  assert.deepEqual(Object.keys(run(["src/ui/sheet.css"])), ["test/d.test.js", "test/e.test.js"]);
  assert.deepEqual(run(["test/b.test.js"]), { "test/b.test.js": ["test/b.test.js (the test itself)"] });
  assert.deepEqual(NOT_COVERING, ["test/parity/harness.test.js"]);
});

/** The tests that name a file as grep would find it: its bare name, not another path's end, or with its folder's. @param {string} file */
const grepped = (file) => {
  const base = file.slice(file.lastIndexOf("/") + 1);
  const withFolder = file.split("/").slice(-2).join("/");
  const bare = new RegExp(`(?<![\\w./\\\\-])${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`);
  return readdirSync(join(ROOT, "test"))
    .filter((f) => f.endsWith(".test.js"))
    .filter((f) => {
      const text = readFileSync(join(ROOT, "test", f), "utf8");
      return bare.test(text) || text.includes(withFolder);
    })
    .map((f) => `test/${f}`);
};

// (fails before: yes — 86f502a15's covering run, a grep by hand, left left-bar.test.js out)
test("86f502a15's files: left-bar.test.js, and every test a grep of each file's name finds", () => {
  const changed = ["docs/architecture/ui-harness.md", "src/ui/harness/app.js", "src/ui/harness/conversation/agent-card.js", "src/ui/harness/conversation/routine-card.js", "src/ui/harness/conversation/timeline.js", "src/ui/harness/lib/diagrams.js", "src/ui/harness/lib/diff-render.js", "src/ui/harness/lib/highlighter.js", "src/ui/harness/lib/labels.js", "src/ui/harness/lib/release.js", "src/ui/harness/panes/browser.js", "src/ui/harness/panes/next-request.js", "src/ui/harness/panes/prompt.js", "src/ui/harness/sidebar.js", "src/ui/harness/views/plan.js", "test/harness-chats-release.test.js", "test/load-earlier-keeps-place.test.js", "test/page-speed.test.js"];
  const covers = coveringTests(changed);
  assert.ok(covers.get("test/left-bar.test.js")?.includes("src/ui/harness/sidebar.js (named)"), JSON.stringify(covers.get("test/left-bar.test.js")));
  const missed = changed.flatMap((f) => grepped(f).filter((t) => !covers.has(t) && !NOT_COVERING.includes(t)).map((t) => `${t} names ${f}`));
  assert.deepEqual(missed, []);
  assert.ok(covers.get("test/ratchets.test.js")?.some((w) => w.endsWith("(walked)")), "the map rows: ratchets walks the sources");
});

// (fails before: yes — as above)
test("a change of a style sheet: the tests that read it", () => {
  const covers = coveringTests(["src/ui/harness.css"]);
  const missed = grepped("src/ui/harness.css").filter((t) => !covers.has(t));
  assert.deepEqual(missed, []);
  assert.ok(covers.has("test/left-bar.test.js") && covers.has("test/css-has.test.js"), [...covers.keys()].join(" "));
});
