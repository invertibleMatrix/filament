// @ts-check
// What the desktop's chat shares with the phone's app: a tool call's row described in plain values (lib/tool-row.js) by
// what the call says of itself (lib/tool-calls.js) and how calls stand together (lib/tool-groups.js) — the words each
// kind of row says, that the desktop draws those words, and that none of it reaches the page.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { cardOf } from "../src/core/tool-vocab.js";
import { roundRows } from "../src/ui/harness/conversation/tools/render.js";
import { ICONS } from "../src/ui/harness/lib/icons.js";
import { describeAgent, describeCall, describeGroup, heldWords } from "../src/ui/harness/lib/tool-row.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { pageFree } from "./helpers/page-free.js";

// (fails before: yes — a call's words were made with the page's elements, in conversation/tools/render.js)
test("the chat's shared rules reach no element, no server call and no feed of the page", () => {
  for (const f of ["tool-calls.js", "tool-groups.js", "tool-row.js"]) pageFree(f);
});

const T = 1_700_000_000_000;
/** A call as a run's events leave it, carded as the server cards it. @param {string} name @param {any} input @param {any} [more] */
const call = (name, input, more = {}) => ({ id: "c1", name, args: input, card: cardOf(name, input), state: "done", preview: "", chars: null, at: T, ...more });

/** A part of a row's words as a reader has it. @param {import("../src/ui/harness/lib/tool-row.js").RowWords} p */
const words = (p) => {
  if (typeof p === "string") return p;
  if (p.is === "file") return p.path.split(/[\\/]/).pop() || p.path;
  if (p.is === "counts") return "";
  if (p.is === "link") return p.url.replace(/^https:\/\//, "");
  return p.is === "chat" ? p.title : p.is === "marks" ? p.text.replace(/`([^`\n]+)`|\*\*([^*\n]+)\*\*/g, "$1$2") : p.text;
};
/** @param {string | import("../src/ui/harness/lib/tool-row.js").RowWords[]} s */
const flat = (s) => (typeof s === "string" ? s : s.map(words).join(""));
/** A row in a line: its icon, its words, and its status. @param {import("../src/ui/harness/lib/tool-row.js").CallRow} r */
const said = (r) => [r.icon, r.kind, flat(r.primary), flat(r.secondary), r.status?.word].filter(Boolean).join(" | ");
/** Every block a body holds, its boxes opened. @param {any} b @returns {any[]} */
const blocks = (b) => (!b ? [] : b.is === "box" ? b.parts.flatMap(blocks) : [b]);

/** One call of each kind, and what its row says. @type {[string, any, any, string][]} */
const ROWS = [
  ["read", { path: "src/app.js" }, { preview: "one\ntwo" }, "search | Read | app.js | 2 lines"],
  ["Read", { file_path: "C:\\w\\shot.png" }, { images: [{ ref: "r/1.png", label: "PNG", bytes: 56_000 }] }, "search | Read | shot.png | PNG image, 55 KB"],
  ["grep", { pattern: "retry", path: "src" }, { preview: "a.js:1: retry\na.js-2- near\nb.js:4: retry" }, "search | Search | “retry” | in src · 2 hits"],
  ["glob", { pattern: "**/*.md" }, { preview: "a.md" }, "search | List | **/*.md | 1 hit"],
  ["edit", { path: "src/app.js", edits: [] }, { lsp: { errors: 2, lines: ["src/app.js:3:5: error: no such name"] }, ms: 1500 }, "pencil | Edit | app.js | 2 errors · 1.5s"],
  ["bash", { command: "cd /w && npm test" }, { state: "failed", exitCode: 2, ms: 65_000 }, "terminal | Run | npm test · 1m 5s | Exit 2"],
  ["Bash", { command: "npm test", description: "Run every test" }, {}, "terminal | Run every test | npm test"],
  ["bash_output", { id: "bg_1a" }, {}, "terminal | Read output | bg_1a"],
  ["background_command", { command: "npm test" }, { state: "running" }, "terminal | Starting in the background | npm test"],
  ["ask", { question: "Which `one`?" }, { answer: "Red" }, "circleHelp | Ask | Which one?"],
  ["plan", { items: [{ text: "One", status: "done" }] }, {}, "listTodo | Plan | 1 item"],
  ["ExitPlanMode", { plan: "# The plan" }, { state: "declined", answer: "Change step two" }, "listTodo | Propose a plan | The plan | Change step two"],
  ["web_fetch", { url: "https://a.b/c" }, { state: "running" }, "globe | Fetch | https://a.b/c"],
  ["agent", { agent_id: "sa_1", stop: true }, {}, "bot | Stopped sub-agent | sa_1"],
  ["generateImage", { description: "a red car" }, { file: "out/car.png" }, "image | Generated an image | car.png | a red car"],
  ["show_visual", { title: "How it flows" }, { state: "failed", preview: "Not drawn: too long" }, "palette | Not drawn | How it flows | Not drawn: too long | Failed"],
  ["wait", { seconds: 90 }, { state: "running" }, "timer | Waiting for agents | up to 90 s"],
  ["envelope", { count: 3 }, {}, "mailOpen | Opened envelopes | the 3 oldest"],
  ["envelope", { to: "lead", subject: "The plan" }, { preview: "Sent: letter lt_1 to the main agent." }, "mail | Wrote a letter | The plan | to the main agent"],
  ["tasks", { action: "start", ids: ["a"] }, {}, "network | Start a task | a"],
  ["thread", { title: "Advisor" }, { preview: 'Started the thread "Advisor" (k1abc) on m1 at high effort in /w/app: it reads your brief now.' }, "messagesSquare | Started a thread | Advisor | m1 · high effort · in app"],
  ["thread", { action: "move", machine: "Studio" }, { preview: "Not offered: Studio is off" }, "laptop | Move not offered | to Studio | Studio is off"],
  ["thread", { action: "machines" }, { preview: "Machines a thread of this chat may run on (2):" }, "laptop | Asked your machines | which answer now"],
  ["thread", { action: "machines", machine: "Studio", model: "Kimi K3", provider: "Moonshot", effort: "high" }, { state: "running" }, "laptop | Asking your machines | Studio | Kimi K3 · at Moonshot · high effort"],
  ["thread", { action: "machines", machine: "Attic" }, { state: "failed", preview: "Error: no machine \"Attic\" for this Filament's agents" }, "laptop | Machines not asked | Attic | no machine \"Attic\" for this Filament's agents | Failed"],
  ["space", { action: "routine", title: "Watch CI", trigger: {} }, { preview: 'Watcher r3 "Watch CI" is proposed' }, "eye | Proposed a watcher | Watch CI"],
  ["filament_memory_search", { query: "the retry" }, {}, "sparkles | Recalled | the retry"],
  ["filament_memory_remember", { text: "a rule" }, { state: "refused", rule: "no memory" }, "sparkles | Remember | a rule | Refused"],
  ["Artifact", { title: "My page" }, { preview: "Published My page at https://claude.ai/code/artifact/a-1" }, "appWindow | Publish on claude.ai | My pageclaude.ai/code/artifact/a-1"],
  ["mcp__github__list_issues", { owner: "a", labels: ["x", "y"] }, {}, "wrench | List issues | github · owner: a · labels: x, y"],
];

describe("a call's row, described", () => {
  test("each kind says what it did, to what, and how it ended", () => {
    for (const [name, input, more, line] of ROWS) assert.equal(said(describeCall(call(name, input, more))), line, name);
  });

  test("every icon a row names is one the pages have", () => {
    for (const [name, input, more] of ROWS) assert.ok(/** @type {any} */ (ICONS)[describeCall(call(name, input, more)).icon], name);
    for (const family of ["explore", "changes", "terminal", "work"]) assert.ok(/** @type {any} */ (ICONS)[describeGroup([call("read", {})], family).icon], family);
  });

  test("opened, a call shows what it was given and what came back, a cut result said so", () => {
    /** @param {any} t @param {any} [o] */
    const at = (t, o) => blocks(describeCall(t, o).body);
    assert.deepEqual(at(call("bash", { command: "npm test" }, { preview: "ok", chars: 9000 })), [{ is: "command", text: "npm test" }, { is: "output", text: "ok", fail: false, held: false }]);
    assert.deepEqual(at(call("bash", { command: "npm start" }, { state: "running", live: "listening" })).map((b) => b.is), ["command", "live", "note"], "a running one's output so far");
    assert.deepEqual(at(call("web_fetch", { url: "u" }, { preview: "words", chars: 9000 })), [{ is: "result", text: "words" }, { is: "note", text: "Preview of 9000 characters. The whole result is in the request." }]);
    assert.deepEqual(at(call("edit", { path: "a.js" }, { lsp: { errors: 3, lines: ["a.js:3:5: error: no such name", "odd"] } }), { change: true }), [
      { is: "errors", list: [{ at: "3:5", text: "no such name" }, { at: "", text: "odd" }], more: "1 more" }, { is: "change", path: "a.js" }]);
    assert.deepEqual(at(call("TodoWrite", { todos: [{ content: "One", status: "completed" }, { content: "Two", status: "in_progress" }, { content: "Three" }] }), { live: true }),
      [{ is: "plan", items: [{ text: "One", state: "done" }, { text: "Two", state: "doing" }, { text: "Three", state: "pending" }], live: true }]);
    assert.deepEqual(at(call("mcp__a__b", { q: 1 }, { preview: "r", asked: [{ form: { from: "filament-secret", title: "The key" }, answer: "Kept" }, { form: { from: "other" } }] })).map((b) => b.text),
      ["The key", "Kept", "Parameters", '{"q":1}', "Result", "r"], "a question asked in the middle of it stands over what arrived");
  });

  test("the pictures a call showed stand open in place of its words, and another machine's are said to be there", () => {
    const shot = call("mcp__browser__screenshot", {}, { images: [{ ref: "r/1.png" }], preview: "[image 1, shown below]" });
    const row = describeCall(shot);
    assert.deepEqual([row.open, blocks(row.body).map((b) => b.is)], [true, ["pictures"]]);
    assert.deepEqual(blocks(row.body)[0].list, [{ ref: "r/1.png", alt: "mcp__browser__screenshot" }]);
    assert.deepEqual(blocks(describeCall({ ...shot, preview: "It says more" }).body).map((b) => b.is), ["pictures", "more"]);
    const there = describeCall(call("read", { path: "a.png" }, { images: [{ ref: "r/1.png" }, { ref: "r/2.png" }] }), { there: { name: "Studio" } });
    assert.deepEqual(blocks(there.body), [{ is: "pictures", list: [], gone: "", lost: "", away: "2 pictures it was shown, on Studio: its chat there shows them." }]);
  });

  test("where the host draws how each call ended, a command's end is a mark of its own", () => {
    const at = (/** @type {any} */ more) => describeCall(call("bash", { command: "npm test" }, more), { outcomes: true });
    assert.deepEqual(at({ exitCode: 0, chars: 12 }).outcome, { ok: true, word: "12 chars", title: "It exited with 0" });
    const bad = at({ state: "failed", exitCode: 2 });
    assert.deepEqual([bad.outcome?.word, bad.status, bad.secondary], ["exit 2", undefined, "npm test"], "said once");
    assert.equal(at({ state: "refused" }).status?.soft, false, "a refused one's status is red as a failure's");
  });
});

describe("a sub-agent's row, described", () => {
  const read = { id: "k1", name: "read", state: "done", card: cardOf("read", { path: "a.js" }) };
  const bash = { id: "k2", name: "bash", state: "running", at: Date.now(), card: cardOf("bash", { command: "npm test" }) };
  /** @param {any} sub @param {any[]} [calls] */
  const launch = (sub, calls = [read, bash]) => call("agent", { description: "Look at it" }, { state: "running", sub: { agentId: "sa_1", state: "running", card: { name: "Reviewer" }, order: calls.map((c) => c.id), tools: new Map(calls.map((c) => [c.id, c])), ...sub } });

  test("while it runs its line keeps its count, and names the call it makes once that has run a moment", () => {
    const row = describeAgent(launch({}));
    assert.deepEqual([said(row), row.thread, row.naming?.id, row.naming?.words], ["bot | Reviewer | Look at it | 2 tool uses", "sa_1", "k2", "Run npm test"]);
    assert.ok(Number(row.naming?.ms) > 0);
    const late = describeAgent(launch({}, [read, { ...bash, at: T }]));
    assert.deepEqual([late.secondary, late.naming], ["Run npm test", null], "already long enough: named at once");
  });

  test("ended, it says its uses, tokens and time; one nobody told the end of says so", () => {
    assert.equal(said(describeAgent({ ...launch({ state: "done", ms: 65_000, tokens: 41_000 }), state: "done" })), "bot | Reviewer | Look at it | 2 tool uses · 41,000 tokens · 1m 5s");
    const lost = describeAgent(launch({ left: true }), { end: { state: "stopped", status: "forgotten", asking: null, gone: true, unread: "the disk is full" } });
    assert.deepEqual([lost.running, lost.status?.word, lost.status?.soft], [false, "End unknown", true]);
    assert.match(String(lost.status?.title), /reading it failed \(the disk is full\)$/);
  });

  test("a coding agent's own opens its thread by the run it ran in", () => {
    assert.equal(describeAgent(launch({ agentId: "" }), { run: "r7" }).thread, "r7~c1");
    assert.equal(describeAgent(call("agent", { description: "x" })).thread, "", "an archived call without its events opens nothing");
  });
});

test("a group's row: what its calls did and what they were of, and what else it holds while one runs", () => {
  const run = [call("read", { path: "src/a.js" }), call("grep", { pattern: "x" }, { state: "failed" })];
  const row = describeGroup(run, "explore");
  assert.deepEqual([row.icon, row.kind, row.primary, row.secondary, row.status?.word], ["search", "Explore", ["1 file · 1 search"], "a.js, “x”", "1 failed"]);
  assert.deepEqual([describeGroup([...run, call("bash", { command: "ls" })], "work").kind, describeGroup(run, "work").fit], ["Read 1 file, ran 1 command, and made 1 other call", true]);
  assert.deepEqual(heldWords(2), { word: "+2", title: "This row holds 2 more calls besides the one that runs: open it for each" });
});

describe("the desktop draws what is described", () => {
  /** @type {() => void} */
  let restore;
  before(() => { ({ restore } = stubDocument()); });
  after(() => restore());

  test("each kind's row says the described words, in their order, whatever its state", () => {
    for (const [name, input, more] of ROWS)
      for (const state of ["done", "failed", "refused", "stopped", "cut"]) {
        const t = call(name, input, { ...more, state, id: `${name}-${state}` });
        const [row] = roundRows({ round: 1, order: [t.id], tools: new Map([[t.id, t]]), plan: null });
        const d = describeCall(t);
        const line = /** @type {any} */ (row.classList.contains("rp-call") ? row.children[0] : row).children[0];
        const want = [d.kind, flat(d.primary), flat(d.secondary), d.status?.word || ""].join("");
        assert.equal(line.textContent.replace(/\s+/g, " ").trim(), want.replace(/\s+/g, " ").trim(), `${name} ${state}`);
      }
  });
});
