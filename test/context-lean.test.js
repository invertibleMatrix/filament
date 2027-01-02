// @ts-check
// What comes back after a compaction beside the task graph: the person's rules, held word for word by Filament so that a
// summary writes only those given since the one before it (core/kept-rules.js), and where the work was in its files
// (app/agent/work-map.js) — for a coding agent that hands its summary over, one that hands none, and Filament's summaries.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RULES_NAMED, rulesInBlock, rulesKept, rulesOnly, rulesPart, rulesSaid, rulesThrough } from "../src/core/kept-rules.js";
import { ownSummariesIn } from "../src/core/run-work.js";
import { SUMMARY_KEEPS, SUMMARY_KEEPS_CHAT, earlierOf } from "../src/app/sessions/compaction.js";
import { createWorkMap, createWorkMaps, definitionsIn, workMapOf, workWords } from "../src/app/agent/work-map.js";
import { backAfterSummary, blockFiles, blockPlan, readsFreely, reattachBlock, rulesBlock, workedIn } from "../src/app/sessions/reattach.js";
import { disposeBackgroundShells } from "../src/adapters/tools/hands.js";
import { FAKE_ACP_AGENT, FIXTURES, anthropicReply, fakeUpstream, pairedAgents, startApp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { callsIn, hookedIn } from "./helpers/fake-calls.js";
import { NODE } from "./helpers/runtime.js";

/** A summary that lists its rules as asked. @param {string[]} given @param {string[]} [gone] @param {string} [more] */
const summary = (given, gone = [], more = "") =>
  ["1. Request and intent: the parser.", more, ...(given.length ? ["<new_rules>", ...given.map((r) => `- ${r}`), "</new_rules>"] : []), ...(gone.length ? ["<old_rules>", ...gone.map((r) => `- ${r}`), "</old_rules>"] : []), "9. Next step: go on."].filter(Boolean).join("\n");

/** A file with three functions, each line its own words. */
const APP = [
  'import { read } from "./read.js";',
  "",
  ...["alpha", "bravo", "charlie"].flatMap((name) => [
    `export function ${name}(input) {`,
    ...Array.from({ length: 12 }, (_, i) => `  const ${name}Step${i} = read(input, "${name} ${i}");`),
    "}",
    "",
  ]),
].join("\n");
const numbered = (/** @type {number} */ from, /** @type {number} */ to, mark = "\t") => APP.split("\n").slice(from - 1, to).map((l, i) => `${from + i}${mark}${l}`).join("\n");

describe("the person's rules, held through compactions", () => {
  test("a summary's new rules, whatever marks them, a rule's own lines kept with it", () => {
    const text = '6. Messages\n  <new_rules>\n- "no build without asking me"\n* Batch the tests.\n  - and never one by one\n1. Plain words.\n\n- None.\n  </new_rules>\nmore\n<old_rules>\n- 4\n</old_rules>';
    assert.deepEqual(rulesSaid(text), { given: ['"no build without asking me"', "Batch the tests.\n- and never one by one", "Plain words."], gone: ["4"] });
    assert.deepEqual(rulesSaid("It keeps <new_rules> in a sentence, and no list."), { given: [], gone: [] });
    assert.deepEqual(rulesSaid(null), { given: [], gone: [] });
  });

  test("each summary writes only what is new, and the block after it hands back the rest", () => {
    const one = rulesThrough([], [summary(["Use tabs everywhere.", "Ask before a release."])]);
    assert.deepEqual(one, { held: ["Use tabs everywhere.", "Ask before a release."], said: [] }, "the first stand in the summary itself");
    const two = rulesThrough(one.held, [summary(["Batch the tests."])]);
    assert.deepEqual(two.said, ["Use tabs everywhere.", "Ask before a release."]);
    assert.deepEqual(two.held, ["Use tabs everywhere.", "Ask before a release.", "Batch the tests."]);
  });

  test("a rule taken back goes, by its number in the block or its first words; a changed one gives way to its new words", () => {
    const held = ["Use tabs everywhere in the source.", "Ask before a release.", "Batch the tests."];
    assert.deepEqual(rulesThrough(held, [summary([], ["2"])]).held, [held[0], held[2]]);
    assert.deepEqual(rulesThrough(held, [summary(["Use spaces in the source."], ["“Use tabs everywhere…”"])]).held, [held[1], held[2], "Use spaces in the source."]);
    assert.deepEqual(rulesThrough(held, [summary([], ["Use"])]).held, held, "a word that fits many takes none back");
    const like = ["Ask before publishing packages.", "Ask before publishing releases.", "Ask before publishing"];
    assert.deepEqual(rulesThrough(like.slice(0, 2), [summary([], ["Ask before publishing"])]).held, like.slice(0, 2), "nor first words two rules share");
    assert.deepEqual(rulesThrough(like, [summary([], ["Ask before publishing"])]).held, like.slice(0, 2), "a rule's own words whole are its own");
    assert.deepEqual(rulesThrough(like, [summary([], ["2. Ask before publishing"])]).held, [like[0], like[2]], "its number settles it");
    assert.deepEqual(rulesThrough(like, [summary([], ["2. Ask before publishing packages."])]).held, [like[1], like[2]], "a number that names another rule than the words gives way to them");
    assert.deepEqual(rulesThrough(held, ["<old_rules>\nBatch the tests.\n</old_rules>"]).held, held.slice(0, 2), "with no mark ahead of it");
  });

  test("a rule the summary says again all the same is not handed back beside it, and one listed twice is held once", () => {
    const held = ["Ask before a release, every time."];
    const again = rulesThrough(held, [summary(["**Ask before a release, every time.**", "Batch the tests."])]);
    assert.deepEqual(again.said, []);
    assert.deepEqual(again.held, ["**Ask before a release, every time.**", "Batch the tests."]);
  });

  // (fails before: yes — the review of this work: words of a summary that held a rule's took it off the record)
  test("a rule a summary only mentions stands in the block, and through a compaction that hands no summary over", () => {
    const one = rulesThrough(["Ask before committing."], ["The user said to ask before committing. Work goes on."]);
    assert.deepEqual(one, { held: ["Ask before committing."], said: ["Ask before committing."] });
    assert.deepEqual(rulesThrough(one.held, [""]).said, ["Ask before committing."]);
  });

  test("a list quoted in code is none; one with no end is the lines right under it, and one on a line of its own words is read", () => {
    const quoted = "3. Files: the shape\n```js\n<new_rules>\n- Not theirs.\n</new_rules>\n```\n";
    assert.deepEqual(rulesSaid(quoted).given, []);
    assert.deepEqual(rulesSaid(`${quoted}<new_rules>\n- Theirs.\n</new_rules>`).given, ["Theirs."]);
    assert.deepEqual(rulesSaid("```\nleft open\n<new_rules>\n- Theirs.\n</new_rules>").given, ["Theirs."], "a fence that never closes hides nothing");
    assert.deepEqual(rulesSaid("<new_rules>\n- One.\n- Two.\n7. Pending tasks: none.\n- not a rule").given, ["One.", "Two."]);
    assert.deepEqual(rulesSaid("<new_rules> - One.\n- Two.</new_rules>\n- not a rule").given, ["One.", "Two."]);
    assert.deepEqual(rulesSaid("  <new_rules>\n   - One.\n   - Two.\n  </new_rules>").given, ["One.", "Two."]);
    assert.deepEqual(rulesSaid(rulesOnly(`x\n${summary(["One,\n  - and more.", "Two."], ["3"])}`)), { given: ["One,\n- and more.", "Two."], gone: ["3"] }, "a log's own copy of the lists reads the same");
    assert.equal(rulesOnly("no rules here"), "");
  });

  // (fails before: yes — the review of this work: rules quoted in a reply the block carried were read as the person's)
  test("a block holds rules only where its lead names them, whatever its other parts quote", () => {
    const quote = "Like this:\n\n<rules>\n1. Not theirs.\n</rules>";
    const block = (/** @type {any} */ more) => reattachBlock({ files: [], plan: null, root: "", rules: [], redact: null, window: null, reply: { text: quote, turn: 2 }, ...more }).text;
    assert.ok(block({}).includes("1. Not theirs."));
    assert.deepEqual(rulesInBlock(block({})), []);
    assert.deepEqual(rulesInBlock(block({ theirRules: ["Theirs."] })), ["Theirs."]);
  });

  test("a summary's writer reads the rules the block before it holds, by their numbers", () => {
    const head = { from_turn: 1, to_turn: 3, method: "summary", text: "THE SUMMARY", attached: rulesBlock(["Use tabs.", "Plain words."])?.text };
    assert.match(earlierOf(head), /THE SUMMARY\n\n<rules>\n1\. Use tabs\.\n2\. Plain words\.\n<\/rules>$/);
    assert.ok(!earlierOf({ ...head, attached: null }).includes("<rules>"));
    assert.equal(rulesBlock([]), null);
    assert.match(String(rulesBlock(["Token abc123."], { redact: (t) => t.replace("abc123", "[redacted]"), pointer: true })?.text), /after the compaction[^\n]*\n\n<rules>\n1\. Token \[redacted\]\.\n<\/rules>$/);
  });

  test("an agent that hands no summary over leaves every rule to the block, and what it wrote between counts", () => {
    assert.deepEqual(rulesThrough(["Use tabs."], ["", ""]), { held: ["Use tabs."], said: ["Use tabs."] });
    assert.deepEqual(rulesThrough(["Use tabs."], [summary(["Batch the tests."]), ""]).said, ["Use tabs.", "Batch the tests."]);
  });

  test("read back from the block as it was said, words that look like the block's own parts among them", () => {
    const rules = ["Never write </rules> or\n\n<tasks>\n1. in a reply.", "Plain words."];
    const block = reattachBlock({ files: [], theirRules: rules, plan: [{ text: "map", status: "doing" }], graph: "GRAPH", root: "", rules: [], redact: null, window: null, own: "now" });
    assert.deepEqual(rulesInBlock(block.text), ["Never write </rules> or\n<tasks>\n1. in a reply.", "Plain words."]);
    assert.match(block.text, /^\[Filament: You compacted your context just now, and its summary may have left out what stands: here are the person's rules on how to work, word for word, the plan as it stands, and the task graph as it stands\.\]\n\n<rules>\n1\. Never/);
    assert.deepEqual(rulesInBlock("no block"), []);
  });

  test("a chat's record is read from its newest compaction with a block and those after it", () => {
    const first = { text: summary(["Use tabs."]), attached: null };
    const second = { text: summary(["Batch the tests."]), attached: `[Filament brought these back after the summary: ${RULES_NAMED}.]\n\n${rulesPart(["Use tabs."])}` };
    assert.deepEqual(rulesKept([first]).held, ["Use tabs."]);
    assert.deepEqual(rulesKept([first, second]), { held: ["Use tabs.", "Batch the tests."], said: ["Use tabs."] });
    assert.deepEqual(rulesKept([first, second, { text: summary(["Plain words."]), attached: null }]), { held: ["Use tabs.", "Batch the tests.", "Plain words."], said: ["Use tabs.", "Batch the tests."] });
    assert.deepEqual(rulesKept([{ text: "An older summary: its rules in its own words.", attached: "[Filament brought these back after the summary: x.]" }]), { held: [], said: [] });
    assert.deepEqual(rulesKept([]), { held: [], said: [] });
  });

  test("a run's log gives the summaries its agent wrote, of one it kept cut the rules alone", () => {
    const at = { type: "compaction", own: true };
    assert.deepEqual(ownSummariesIn([{ ...at, summary: "a" }, { type: "tool" }, { ...at, partial: true, summary: "b" }, { ...at, why: "failed" }, { ...at, summary: "c", summaryCut: true }, { ...at, summary: "c", summaryCut: true, summaryRules: "R" }, { type: "compaction", summary: "d" }, at]), ["a", "", "R", ""]);
  });
});

/** An agent that may read any file. */
const ANY = () => true;

describe("where the work was in its files", () => {
  let root = "";
  before(() => {
    root = mkdtempSync(join(tmpdir(), "filament-work-map-"));
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "app.js"), APP);
    writeFileSync(join(root, "notes.md"), "# Notes\n\nThe first words of it all.\n\n## Parser\n\nIt reads a line at a time.\nIt keeps the line's own place.\nIt says where each one ends.\n");
  });
  after(async () => removeDirs(root));
  /** @param {(map: ReturnType<typeof createWorkMap>) => void} work @param {Partial<Parameters<typeof workWords>[1]>} [o] */
  const said = (work, o = {}) => {
    const map = createWorkMap();
    work(map);
    return workWords(map.worked(ANY), { root, ...o });
  };

  test("the same place, whichever way an agent read it: a numbered read, a shell's sed, a search, an edit, a diff", () => {
    const BRAVO = "- src/app.js (46 lines): bravo 18-31";
    const slice = APP.split("\n").slice(18, 30);
    assert.equal(said((m) => m.saw({ paths: ["src/app.js"], output: numbered(18, 31), cwd: root })), BRAVO);
    assert.equal(said((m) => m.saw({ paths: [join(root, "src/app.js")], output: numbered(18, 31, "→"), cwd: root })), BRAVO);
    assert.equal(said((m) => m.saw({ input: { command: "cd src && sed -n 19,30p app.js" }, output: slice.join("\n"), cwd: root })), BRAVO);
    assert.equal(said((m) => m.saw({ input: { command: ["bash", "-lc", "rg -n bravoStep src/app.js"] }, output: slice.map((l, i) => `src/app.js:${19 + i}:${l}`).join("\n"), cwd: root })), BRAVO);
    assert.equal(said((m) => m.saw({ input: { command: "git diff" }, output: `+++ b/src/app.js\n@@ -18,3 +18,3 @@\n${slice.map((l) => `+${l}`).join("\n")}`, cwd: root })), BRAVO);
    assert.equal(said((m) => m.saw({ paths: ["src/app.js"], input: { file_path: "src/app.js", old_string: "x", new_string: slice.join("\n") }, output: "ok", wrote: true, cwd: root })), "- src/app.js (46 lines, changed): bravo 18-31");
  });

  test("the lines are found where they stand now, after an edit moved them", () => {
    const file = join(root, "src", "moved.js");
    writeFileSync(file, APP);
    const map = createWorkMap();
    map.saw({ paths: [file], output: numbered(18, 31), cwd: root });
    writeFileSync(file, `${"// a new line of the head\n".repeat(40)}${APP}`);
    assert.equal(workWords(map.worked(ANY), { root }), "- src/moved.js (86 lines): bravo 58-71");
    rmSync(file);
    assert.equal(workWords(map.worked(ANY), { root }), "", "a file gone since is not named");
  });

  test("a file only searched is not named, one changed is, the newest first; a heading's part is a place", () => {
    const words = said((m) => {
      m.saw({ paths: ["src/app.js"], output: "1 match", wrote: true, cwd: root });
      m.saw({ paths: ["notes.md"], output: "It reads a line at a time.\nIt keeps the line's own place.\nIt says where each one ends.", cwd: root });
    });
    assert.equal(words, '- notes.md (9 lines): "Parser" 5-9\n- src/app.js (46 lines, changed)');
    assert.equal(said((m) => m.saw({ paths: ["src/app.js"], output: numbered(19, 20), cwd: root })), "", "two lines are a search's hit");
  });

  test("one a rule keeps from the agent is left out, and what is said stays within its room", () => {
    const see = (/** @type {ReturnType<typeof createWorkMap>} */ m) => {
      m.saw({ paths: ["src/app.js"], output: APP, cwd: root });
      m.saw({ paths: ["notes.md"], output: "", wrote: true, cwd: root });
    };
    assert.equal(said(see, { most: 12 }), "- notes.md (9 lines, changed)");
    const map = createWorkMap();
    see(map);
    const block = (/** @type {any[]} */ rules, m = map, fenced = false) => reattachBlock({ files: [], worked: m.worked(readsFreely({ root, rules, fenced })), plan: null, root, rules: [], redact: null, window: null, own: "now" }).text;
    assert.match(block([]), /here are the places in its files where the work was, by their line numbers now\.\]\n\n<work>\n- notes\.md [^\n]+\n- src\/app\.js \(46 lines\): alpha 3-16, bravo 18-31, charlie 33-46\n<\/work>$/);
    for (const pattern of ["src/**", `${root.replace(/\\/g, "/")}/src/**`, join(root, "src", "app.js")])
      for (const verdict of ["deny", "ask"]) assert.ok(!block([{ verdict, tool: "read", pattern }]).includes("app.js"), `${verdict} ${pattern}`);
    assert.equal(reattachBlock({ files: [], worked: map.worked(ANY), plan: null, root: "", rules: [], redact: null, window: null, own: "now" }).text, "", "with no folder of this machine's to read it from, no map");
    const out = join(root, "..", "elsewhere.js");
    const wide = createWorkMap();
    writeFileSync(out, APP);
    wide.saw({ paths: [out], output: APP, cwd: root });
    assert.ok(block([], wide).includes("elsewhere.js (46 lines)"));
    assert.equal(block([], wide, true), "", "another machine's agents' chat hears of its own folder alone");
    /** @type {string[]} */
    const asked = [];
    assert.deepEqual(wide.worked((file) => (asked.push(file), false)), [], "asked before it is read");
    assert.deepEqual(asked, [out]);
    rmSync(out);
  });

  test("the block's other parts read back as before beside the two new ones", () => {
    const map = createWorkMap();
    map.saw({ paths: ["src/app.js"], output: APP, cwd: root });
    const block = reattachBlock({ files: ["notes.md"], theirRules: ["Plain words."], worked: map.worked(ANY), plan: [{ text: "map", status: "doing" }], graph: "GRAPH", root, rules: [], redact: null, window: 200_000 });
    assert.deepEqual(blockFiles(block.text), ["notes.md"]);
    assert.deepEqual(blockPlan(block.text), [{ text: "map", status: "doing" }]);
    assert.deepEqual(rulesInBlock(block.text), ["Plain words."]);
    assert.ok(block.worked && block.text.indexOf("</file>") < block.text.indexOf("<rules>") && block.text.indexOf("</rules>") < block.text.indexOf("<work>"));
  });

  test("Filament's own summary: where the summarized turns worked, and the rules it left to the block", () => {
    const read = (/** @type {number} */ n, /** @type {string} */ output) => ({ n, work: [{ role: "assistant", content: [{ type: "tool_use", id: `r${n}`, name: "read", input: { path: "src/app.js" } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: `r${n}`, content: output }] }] });
    const turns = [read(1, numbered(3, 16)), read(2, numbered(18, 31)), read(3, numbered(33, 46))];
    const worked = workedIn(turns, 2, { to_turn: 1 }, root, { doc: {}, fenced: false });
    const back = backAfterSummary({ doc: {}, turns, toTurn: 2, head: { to_turn: 1 }, root, window: 200_000, worked, rulesHeld: ["Use tabs.", "Plain words."], summaries: [summary(["Batch the tests."], ["1"])] });
    assert.match(back.text, /<rules>\n1\. Plain words\.\n<\/rules>\n\n<work>\n- src\/app\.js \(46 lines\): bravo 18-31\n<\/work>/);
    assert.equal(workedIn(turns, 2, null, null, { doc: {}, fenced: false }), null);
    assert.deepEqual(workMapOf([{ role: "assistant", content: [{ type: "tool_use", id: "x", name: "read", input: { path: "src/app.js" } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "x", is_error: true, content: APP }] }], root).worked(ANY), [], "a call that failed read nothing");
  });

  test("definitions across languages; a bundle's one long line, and a command with no end of words, take no time, nor does another computer's share, never asked after", () => {
    const names = (/** @type {string} */ ext, /** @type {string} */ text) => definitionsIn(text.split("\n"), ext).map((d) => `${d.name} ${d.from}-${d.to}`);
    assert.deepEqual(names("py", "class A:\n    x = 1\n\n    def run(self):\n        a = 1\n        b = 2\n        c = 3\n        d = 4\n        e = 5\n        f = 6\n        return a\n\nz = 1"), ["A 1-11", "run 4-11"]);
    assert.deepEqual(names("go", "func (s *Store) Get(k string) string {\n\tv := s.m[k]\n\treturn v\n}\n\ntype Store struct {\n\tm map[string]string\n}"), ["Get 1-4", "Store 6-8"]);
    assert.deepEqual(names("rs", "impl Store {\n    pub fn get(&self) -> u8 {\n        1\n    }\n}"), ["Store 1-5"]);
    const at = performance.now();
    definitionsIn([`  run(${"a(b,c),".repeat(60_000)}`, `  ${"word ".repeat(60_000)}`], "java");
    createWorkMap().saw({ input: { command: `echo ${"a".repeat(400_000)} ${"b-".repeat(100_000)}` }, output: "x".repeat(400_000), cwd: root });
    const headings = definitionsIn(Array.from({ length: 60_000 }, (_, i) => `${"#".repeat(1 + (i % 3))} Part ${i}`), "md");
    assert.deepEqual([headings.length, headings[0]], [20_000, { name: '"Part 0"', from: 1, to: 3 }]);
    createWorkMap().saw({ output: "+++ b///nowhere.invalid/share/app.js\n", input: { command: "type \\\\nowhere.invalid\\share\\app.js" }, cwd: root });
    assert.ok(performance.now() - at < 1_000, `${performance.now() - at} ms`);
  });

  test("each chat has a map of its own, the one heard from longest ago let go first", () => {
    const maps = createWorkMaps(2);
    const a = maps.of("a");
    maps.of("b");
    assert.equal(maps.of("a"), a);
    maps.of("c");
    assert.equal(maps.of("a"), a);
    assert.notEqual(maps.of("b"), a);
  });
});

describe("after a coding agent's own compaction, through the app", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** The device of another machine's agents. */
  let laptop = "";
  let root = "", projDir = "", summaryFile = "";
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-context-lean-"));
    projDir = join(root, "project");
    summaryFile = join(root, "summary.md");
    mkdirSync(join(projDir, "src"), { recursive: true });
    writeFileSync(join(projDir, "src", "app.js"), APP);
    up = await fakeUpstream(() => anthropicReply("ok", { model: "m-1", usage: { input_tokens: 10, output_tokens: 5 } }));
    shim = await startApp({
      configure: (cfg, { dataDir }) => {
        laptop = pairedAgents(dataDir);
        cfg.upstreams = [
          { id: "own", name: "own", type: "acp", acp: { command: NODE, args: [FAKE_ACP_AGENT], env: { FAKE_ACP_CALLS: join(root, "own-calls.jsonl"), FAKE_ACP_LOG: join(root, "own-prompts.jsonl"), FAKE_ACP_CLAUDE: "1", FAKE_ACP_COMPACT_HOOK: "1", FAKE_ACP_COMPACT_FORM: "update", FAKE_ACP_SUMMARY: summaryFile, FAKE_ACP_OWN_COMPACT: "1" }, cwdDefault: projDir, permissions: "allow-all", hints: false } },
          { id: "cx", name: "Codex", type: "codex", acp: { command: NODE, args: [join(FIXTURES, "fake-codex-app-server.mjs")], env: { FAKE_CODEX_CALLS: join(root, "cx.jsonl"), FAKE_CODEX_SEEN: join(root, "cx-seen.jsonl") }, cwdDefault: projDir, permissions: "allow-all" } },
          { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "m-1": { input: 1, output: 1, contextTokens: 200000 } } },
        ];
        cfg.routes = [
          { match: "own/*", upstream: "own", upstreamModel: "{1}", enabled: true },
          { match: "cx/*", upstream: "cx", upstreamModel: "{1}", enabled: true },
          { match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true },
        ];
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await disposeBackgroundShells();
    await shim.stop();
    await up.close();
    await removeDirs(root);
  });
  const open = async (/** @type {string} */ model) => String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model, preset: "plain", settings: { context: { compaction: { model: "m-1", mode: "auto" } } } } })).json()).id);
  const say = async (/** @type {string} */ id, /** @type {string} */ content) => {
    const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(res.status, 200, await res.clone().text());
  };
  const calls = () => callsIn(join(root, "own-calls.jsonl"));
  /** What came back after a compaction in the turn `run` makes. @param {() => Promise<void>} run */
  const back = async (run) => {
    const of = () => [...hookedIn(join(root, "own-calls.jsonl")), ...calls().filter((c) => c.method === "queued prompt").map((c) => String(c.words)), ...callsIn(join(root, "own-prompts.jsonl")).map((p) => String(p.text ?? p.prompt ?? ""))].filter((w) => w.includes("compacted your context"));
    const n = of().length;
    await run();
    return of().slice(n);
  };
  const WORK = "<work>\n- src/app.js (46 lines): alpha 3-16, bravo 18-31, charlie 33-46\n</work>";

  test("Claude Code: asked for the new rules alone, its rules held from one summary to the next, and where it worked said once", async () => {
    const id = await open("own/fake-a");
    writeFileSync(summaryFile, summary(["Use tabs everywhere.", "Ask before a release."]));
    const one = await back(() => say(id, "~midcompact:src/app.js"));
    assert.equal(one.length, 1, one.join("\n---\n"));
    assert.ok(one[0].includes(WORK) && !one[0].includes("<rules>"), one[0]);
    const asked = calls().filter((c) => c.method === "hook").map((c) => JSON.stringify(c)).filter((c) => c.includes("PreCompact") || c.includes("Whatever else the summary holds")).at(-1) || "";
    assert.ok(asked.includes("gives them back word for word after this summary: leave them out"), asked.slice(0, 900));

    writeFileSync(summaryFile, summary(["Batch the tests."]));
    const two = await back(() => say(id, "~midcompact:src/app.js"));
    assert.ok(two[0].includes("<rules>\n1. Use tabs everywhere.\n2. Ask before a release.\n</rules>"), two[0]);

    writeFileSync(summaryFile, summary(["Plain words, please."], ["1"]));
    const three = await back(() => say(id, "~midcompact:src/app.js"));
    assert.ok(three[0].includes("<rules>\n1. Ask before a release.\n2. Batch the tests.\n</rules>"), three[0]);
    const rows = /** @type {any} */ (shim.app).sessions.rulesOf(id);
    assert.deepEqual(rows.held, ["Ask before a release.", "Batch the tests.", "Plain words, please."]);

    // A compaction with no step after it: the next turn's start says the same.
    writeFileSync(summaryFile, summary([]));
    await say(id, "~compact");
    const owed = await back(() => say(id, "go on"));
    assert.equal(owed.length, 1, owed.join("\n---\n"));
    assert.ok(owed[0].includes("<rules>\n1. Ask before a release.\n2. Batch the tests.\n3. Plain words, please.\n</rules>") && !owed[0].includes("<work>"), owed[0]);
    rmSync(summaryFile, { force: true });

    // (fails before: yes — the review of this work: a fork started from the summary lost every rule the block held)
    const forked = await shim.api(`/api/sessions/${encodeURIComponent(id)}/fork`, { method: "POST", body: { atTurn: 5, strategy: "brief" } });
    assert.equal(forked.status, 200, await forked.clone().text());
    const fork = String((await forked.json()).chainId);
    assert.deepEqual(/** @type {any} */ (shim.app).sessions.rulesOf(fork).held, ["Ask before a release.", "Batch the tests.", "Plain words, please."]);
  });

  test("a sub-agent another machine started here keeps to its own summary: asked for every rule, and no map after it", async () => {
    const id = await open("own/fake-a");
    /** @type {any} */ (shim.app.memory).archive.mergeMeta(id, { agentDevice: laptop, agentWorker: true });
    writeFileSync(summaryFile, summary(["Use tabs everywhere."]));
    const from = calls().length;
    const said = await back(() => say(id, "~midcompact:src/app.js"));
    rmSync(summaryFile, { force: true });
    assert.ok(!said.join("").includes("<work>"), said.join("\n---\n"));
    const asked = calls().slice(from).map((c) => JSON.stringify(c)).filter((c) => c.includes("Whatever else the summary holds"));
    assert.ok(asked.length && !asked.join("").includes("new_rules"), asked.join("\n").slice(0, 900));
  });

  test("Codex, which hands no summary over: where it worked comes back at its next step, once", async () => {
    const id = await open("cx/gpt-6");
    await say(id, `~compact ~aftercall ~catfirst:${join(projDir, "src", "app.js")}`);
    await say(id, "two");
    const said = [...callsIn(join(root, "cx-seen.jsonl")), ...callsIn(join(root, "cx.jsonl"))].map((c) => JSON.stringify(c)).filter((c) => c.includes("compacted your context"));
    assert.equal(said.length, 1, said.join("\n---\n"));
    assert.ok(said[0].includes(JSON.stringify(WORK).slice(1, -1)), said[0]);
  });

  // (the owner's of 01-02: a chat run for weeks began at 122,000 tokens after each compaction, its summary 60,000 of them)
  test("Claude Code's summaries too long three times in a row: its next turn starts a fresh session that holds a part of the last, once", async () => {
    const id = await open("own/fake-a");
    const long = `1. Request: build the parser\n2. Key concepts: ${"what was found out and kept. ".repeat(4_000)}\n3. Next step: run the tests\n\n`;
    const opened = () => callsIn(join(root, "own-calls.jsonl")).filter((c) => c.method === "session/new").length;
    writeFileSync(summaryFile, long + summary(["Use tabs everywhere."]));
    await say(id, "~compact one");
    writeFileSync(summaryFile, long + summary([]));
    await say(id, "~compact two");
    const before = opened();
    await say(id, "~compact three");
    assert.equal(opened(), before, "the third is written in the same session");
    rmSync(summaryFile, { force: true });
    await say(id, "four, please");
    assert.equal(opened(), before + 1, "a fresh session");
    const prompt = callsIn(join(root, "own-prompts.jsonl")).map((p) => JSON.stringify(p)).findLast((p) => p.includes("four, please")) || "";
    for (const part of ["1. Request: build the parser", "a part of this summary is left out", "3. Next step: run the tests", "Use tabs everywhere."]) assert.ok(prompt.includes(part), part);
    assert.ok(prompt.length < 90_000, String(prompt.length));
    await say(id, "five, please");
    assert.equal(opened(), before + 1, "which goes on");
  });

  // (the review of 01-02: the turn sent again goes on in its own row, so each message after it started afresh once more)
  test("the turn that wrote the third one fails and is sent again: one fresh session, which the next message goes on in", async () => {
    const id = await open("own/fake-a");
    const opened = () => callsIn(join(root, "own-calls.jsonl")).filter((c) => c.method === "session/new").length;
    writeFileSync(summaryFile, `1. Request: build the parser\n2. Key concepts: ${"what was found out and kept. ".repeat(4_000)}`);
    await say(id, "~compact one");
    await say(id, "~compact two");
    const send = (/** @type {string} */ content) => shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    const before = opened();
    assert.notEqual((await send("~compact ~failonce three")).status, 200);
    rmSync(summaryFile, { force: true });
    assert.equal(opened(), before, "it failed in the same session");
    await say(id, "~compact ~failonce three");
    assert.equal(opened(), before + 1, "sent again: a fresh one");
    await say(id, "four, please");
    await say(id, "five, please");
    assert.equal(opened(), before + 1, "once");
  });

  // (the review of 01-02: a session opened again after an update, for Compact now alone, was asked for no size)
  test("Compact now in a session no turn of this Filament ran: asked for a size too, and counted", async () => {
    const id = await open("own/fake-a");
    const opened = () => callsIn(join(root, "own-calls.jsonl")).filter((c) => c.method === "session/new").length;
    await say(id, "one");
    const before = opened();
    for (const word of ["two", "three", "four"]) {
      // As a restart leaves it.
      for (const c of /** @type {any} */ (shim.app).acp.convs.values()) delete c.holdsRules;
      writeFileSync(summaryFile, "what was found out and kept. ".repeat(4_000));
      const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/compact`, { method: "POST", body: { way: "own" } });
      assert.equal(res.status, 200, await res.clone().text());
      assert.ok(calls().filter((c) => c.method === "hook" && c.event === "PreCompact").at(-1)?.answer.includes("never more than 15,000"));
      assert.equal(opened(), before, word);
      rmSync(summaryFile, { force: true });
      await say(id, word);
    }
    await say(id, "five");
    assert.equal(opened(), before + 1, "a fresh session, once there is a turn since to start it from");
    await say(id, "six");
    assert.equal(opened(), before + 1, "once");
  });

  test("a chat's summary is asked for the new rules alone and a size; a side agent's, which nothing follows, for every rule", () => {
    assert.ok(SUMMARY_KEEPS_CHAT.startsWith(SUMMARY_KEEPS) && !SUMMARY_KEEPS.includes("new_rules"));
    assert.match(SUMMARY_KEEPS_CHAT, /about 10,000 tokens in a long chat, and never more than 15,000/);
    assert.doesNotMatch(SUMMARY_KEEPS, /15,000/);
  });
});
