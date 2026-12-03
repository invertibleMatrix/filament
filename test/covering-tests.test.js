// @ts-check
// The test files that cover a change (scripts/covering-tests.mjs, t-covering-tests): a change's covering run missed
// left-bar.test.js, which reads sidebar.js as src("sidebar.js") (86f502a15), a new file git did not know yet, and
// helpers-clock.test.js, which reads every file of its own folder, test/ (7ab53dcbb).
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

// (fails before: yes — a test that imported a module through the old path kept for it (src/memory-brain.js, re-exports
// alone) covered nothing of it: a change of services/memory/brain.js never ran memory-service.test.js)
test("a test that names a file of re-exports alone covers what it opens onto, through a door to a door; a module with code of its own beside a re-export opens onto nothing", () => {
  const root = project({
    "src/services/mem/brain.js": "export const brain = 1;\n",
    "src/services/mem/index.js": "export const index = 1;\n",
    "src/memory-brain.js": '// @ts-check\n// Moved to services/mem/brain.js.\nexport * from "./services/mem/brain.js";\n',
    "src/old-brain.js": 'export { brain as old } from "./memory-brain.js";\n',
    "src/memory-service.js": 'export * from "./services/mem/index.js";\nexport const own = 2;\n',
    "test/door.test.js": 'import { brain } from "../src/memory-brain.js";\n',
    "test/two.test.js": 'import { old } from "../src/old-brain.js";\n',
    "test/own.test.js": 'import { own } from "../src/memory-service.js";\n',
  });
  const run = (/** @type {string[]} */ changed) => Object.fromEntries(coveringTests(changed, { root }));
  assert.deepEqual(run(["src/services/mem/brain.js"]), {
    "test/door.test.js": ["src/services/mem/brain.js (named as src/memory-brain.js)"],
    "test/two.test.js": ["src/services/mem/brain.js (named as src/old-brain.js)"],
  });
  assert.deepEqual(run(["src/services/mem/index.js"]), {}, "a module of its own is no door");
  assert.deepEqual(run(["src/memory-brain.js"]), { "test/door.test.js": ["src/memory-brain.js (named)"], "test/two.test.js": ["src/memory-brain.js (named as src/old-brain.js)"] });
});

// (fails before: yes — a test's own folder, or one it sits in, was never a folder it walked, nor one a literal or a
// glob's pattern names: walks-own, by-url, lists and globs were not listed for other.test.js, nor lists and from-cwd
// for src/ui/a.js, nor globs for docs/guide.md)
test("a test walks a folder a walking call reads — its own among them, by fs's readdir or glob, a function of its own, each of a list — and covers every file under it; a path it only builds on its own folder is no walk", () => {
  const head = ['import { globSync, readdirSync, readFileSync } from "node:fs";', 'import { dirname, join } from "node:path";', 'import { fileURLToPath } from "node:url";'];
  const root = project({
    "src/ui/a.js": "export const a = 1;\n",
    "docs/guide.md": "# Guide\n",
    "test/fixtures/x.json": "{}\n",
    "test/other.test.js": 'import "node:test";\n',
    "test/walks-own.test.js": [...head, "const TEST_DIR = dirname(fileURLToPath(import.meta.url));", 'readdirSync(TEST_DIR, { recursive: true, encoding: "utf8" });', ""].join("\n"),
    "test/by-url.test.js": [...head, 'readdirSync(new URL("./", import.meta.url));', ""].join("\n"),
    "test/lists.test.js": [
      ...head,
      'const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");',
      "const walk = (at) => readdirSync(at, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(at, e.name)) : [join(at, e.name)]));",
      'const files = ["src", "test"].flatMap((d) => walk(join(ROOT, d)));',
      "",
    ].join("\n"),
    "test/from-cwd.test.js": [...head, 'readdirSync("src/ui", { recursive: true });', ""].join("\n"),
    "test/globs.test.js": [...head, 'globSync("docs/**/*.md");', 'globSync("*.json", { cwd: dirname(fileURLToPath(import.meta.url)) });', ""].join("\n"),
    "test/joins-own.test.js": [
      ...head,
      "const HERE = dirname(fileURLToPath(import.meta.url));",
      'const ROOT = join(HERE, "..");',
      'readFileSync(join(HERE, "fixtures", "x.json"), "utf8");',
      'readFileSync(join(ROOT, "src", "ui", "a.js"), "utf8");',
      "// A function of its own that only shares an fs call's name.",
      'const glob = (p) => p.split("/");',
      "glob(HERE);",
      "",
    ].join("\n"),
  });
  const run = (/** @type {string[]} */ changed) => Object.fromEntries(coveringTests(changed, { root }));
  assert.deepEqual(run(["test/other.test.js"]), {
    "test/by-url.test.js": ["test/other.test.js (walked)"],
    "test/globs.test.js": ["test/other.test.js (walked)"],
    "test/lists.test.js": ["test/other.test.js (walked)"],
    "test/other.test.js": ["test/other.test.js (the test itself)"],
    "test/walks-own.test.js": ["test/other.test.js (walked)"],
  });
  assert.deepEqual(run(["src/ui/a.js"]), {
    "test/from-cwd.test.js": ["src/ui/a.js (walked)"],
    "test/joins-own.test.js": ["src/ui/a.js (named)"],
    "test/lists.test.js": ["src/ui/a.js (walked)"],
  });
  assert.deepEqual(run(["docs/guide.md"]), { "test/globs.test.js": ["docs/guide.md (walked)"] });
});

// (fails before: yes — helpers-clock.test.js, acp-env.test.js, clean-slate.test.js and this file read every file of
// test/, their own folder, and none was listed for a change of a test file: 7ab53dcbb's covering run left out
// helpers-clock.test.js's rule against rmSync's maxRetries. Its last check passed before as it does now: a test that
// only builds paths on its own folder was never listed as walking it, nor is it by the walks read now)
test("a change of a test file: every test that reads each file of test/, helpers-clock.test.js among them; no test that only builds paths on its own folder", () => {
  // Its name in parts: whole, it would be a name this file's words hold, and this file would cover it as named.
  const changed = `test/remote-subagent${".test.js"}`;
  const covers = coveringTests([changed]);
  for (const t of ["test/helpers-clock.test.js", "test/acp-env.test.js", "test/clean-slate.test.js", "test/covering-tests.test.js"]) assert.deepEqual(covers.get(t), [`${changed} (walked)`], t);
  const joinsOnly = readdirSync(join(ROOT, "test"))
    .filter((f) => f.endsWith(".test.js"))
    .map((f) => `test/${f}`)
    .filter((f) => {
      const text = readFileSync(join(ROOT, f), "utf8");
      return /dirname\(fileURLToPath\(import\.meta\.url\)\)/.test(text) && !/\b(?:readdir|opendir|glob)(?:Sync)?\b/.test(text);
    });
  assert.ok(joinsOnly.length >= 10, joinsOnly.join(" "));
  assert.deepEqual(joinsOnly.filter((f) => covers.get(f)?.includes(`${changed} (walked)`)), []);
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

// (fails before: yes — g.test.js covered none of the code, its captures read by no rule, and reached them only as files
// of the folder FIXTURES names: "walked through test/helpers/h.js")
test("a test covers the code whose words a capture it reads holds, in a folder it builds on a helper's place; not one of a folder that holds code, nor a phrase too short to be the code's own", () => {
  const said = "Ask the person for a secret on a card that keeps it where it belongs.";
  const root = project({
    "src/tool.js": `export const TOOL = { name: "secret", description: ${JSON.stringify(said)} };\n`,
    "src/words.js": "export const words = (n) => `${n} words the template says around its value, held whole`;\n",
    "src/short.js": 'export const short = "the person\'s message";\n',
    "src/loose.js": 'export const loose = "A sentence of six words or more that a loose fixture holds";\n',
    "src/unsaid.js": 'export const unsaid = "A sentence of six words or more that no capture holds";\n',
    "test/helpers/h.js": [
      'import { dirname, join } from "node:path";',
      'import { fileURLToPath } from "node:url";',
      'export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");',
      "",
    ].join("\n"),
    "test/fixtures/fake.mjs": "// a fake\n",
    "test/fixtures/loose.json": JSON.stringify({ said: "A sentence of six words or more that a loose fixture holds" }),
    "test/fixtures/caps/expected/one.json": JSON.stringify({ body: JSON.stringify({ tools: [{ name: "secret", description: said }] }), note: "the person's message" }, null, 2),
    "test/fixtures/caps/expected/two.jsonl": `${JSON.stringify({ system: "7 words the template says around its value, held whole" })}\n`,
    "test/g.test.js": 'import { join } from "node:path";\nimport { FIXTURES } from "./helpers/h.js";\nconst EXPECTED = join(FIXTURES, "caps", "expected");\n',
  });
  const run = (/** @type {string[]} */ changed) => Object.fromEntries(coveringTests(changed, { root }));
  assert.deepEqual(run(["src/tool.js"]), { "test/g.test.js": ["src/tool.js (its words in test/fixtures/caps/expected/one.json)"] }, "a request's body within the capture");
  assert.deepEqual(run(["src/words.js"]), { "test/g.test.js": ["src/words.js (its words in test/fixtures/caps/expected/two.jsonl)"] }, "a template's text around its value");
  assert.deepEqual(run(["src/short.js", "src/unsaid.js"]), {});
  assert.deepEqual(run(["src/loose.js"]), {}, "test/fixtures holds code: a test names it to reach a file of it");
  assert.deepEqual(run(["test/fixtures/caps/expected/one.json"]), { "test/g.test.js": ["test/fixtures/caps/expected/one.json (walked)"] }, "a place built on a helper's is the test's own");
});

// (fails before: yes — golden.test.js was in none of these runs: it reaches the prompt and the tools only through the
// app it starts, and 456bc3d7e's and 5a5d0dcc2's covering runs left its session capture behind)
test("golden.test.js covers the agent's prompt and tools by the words its captures hold: prompt.js, the tools' files, and the files of 456bc3d7e and 5a5d0dcc2", () => {
  const golden = (/** @type {string[]} */ changed) => coveringTests(changed).get("test/golden.test.js") || [];
  assert.match(golden(["src/app/agent/prompt.js"]).join("\n"), /^src\/app\/agent\/prompt\.js \(its words in test\/fixtures\/golden\/expected\/[\w.-]+\.json\)$/);
  const tools = ["src/app/agent/tools.js", "src/app/agent/secret-tool.js", "src/app/agent/come-back.js", "src/app/memory-tools.js"];
  const commits = {
    "456bc3d7e": ["src/adapters/agents/turn-bridge.js", "src/adapters/tools/mcp-client.js", "src/app/agent-permits.js", "src/app/agent/hooks.js", "src/app/agent/loop.js", "src/app/agent/prompt.js", "src/app/agent/rules.js", "src/app/agent/space-dashboard.js", "src/app/agent/subagents.js", "src/app/agent/system.js", "src/app/agent/turn.js", "src/app/memory-tools.js", "src/app/space-tools.js", "src/core/mcp-door.js", "src/core/model-caps.js", "src/core/routines.js", "src/core/tool-limits.js", "src/core/tool-shape.js", "src/core/watchers.js", "src/services/session-settings.js"],
    "5a5d0dcc2": ["src/adapters/tools/fs-fence.js", "src/adapters/tools/patch-hands.js", "src/app/acp-turn.js", "src/app/agent/instructions.js", "src/app/agent/turn.js", "src/services/runs.js", "src/services/session-settings.js"],
  };
  const why = golden([...new Set([...tools, ...Object.values(commits).flat()])]);
  const covered = (/** @type {string} */ file) => why.some((w) => w.startsWith(`${file} (its words in test/fixtures/golden/expected/`));
  for (const file of tools) assert.ok(covered(file), file);
  for (const [commit, files] of Object.entries(commits)) assert.ok(files.some(covered), commit);
});
