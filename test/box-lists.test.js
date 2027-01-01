// @ts-check
// What the box's lists, its attachments and its instruments say, in plain rows and words, as the page's box and the
// phone's app show them alike: the `/`, `@`, `#` and `$` lists (lib/slash-rows.js), what a message carries beside its
// words (lib/attached.js), a queue's line (lib/queue-rules.js), with no page here. The page's own drawing of them:
// test/mentions.test.js, dollar-skills.test.js, composer-keys.test.js, queue-per-chat.test.js, window-one-number.test.js.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { attachedSaid, messageContent, pastDoor } from "../src/ui/harness/lib/attached.js";
import { queueState, whyWords } from "../src/ui/harness/lib/queue-rules.js";
import { agentCommandRows, cardRows, chatRows, listEmpty, listHead, mentionParts, mentionRows, modelRow, PASTED_IN, symbolRows } from "../src/ui/harness/lib/slash-rows.js";
import { pageFree } from "./helpers/page-free.js";

test("the box's rules are page-free, as the phone needs them", () => {
  for (const f of ["queue-rules.js", "slash-rows.js", "tag-words.js", "modes.js", "attached.js", "context-figures.js", "cache-words.js", "flow-words.js", "../../lib/cost.js", "../../lib/figures.js"]) pageFree(f);
});

describe("the box's lists", () => {
  test("a list's head and its empty words follow what an @ may name where it stands", () => {
    assert.deepEqual([listHead("/"), listHead("@"), listHead("@", { agents: true }), listHead("@", { use: true })], ["Commands", "Chats and files", "Agents, chats and files", "For your agent to use"]);
    assert.deepEqual([listEmpty("@"), listEmpty("@", { use: true }), listEmpty("/", { use: true })], ["No matching chats or files", "No matching agents, chats or files", "No matching commands"]);
  });

  test("an @ holds a path and its lines, of a range half typed what is whole", () => {
    assert.deepEqual([mentionParts("src/a"), mentionParts("a.js#L10-40"), mentionParts("a.js#l3-"), mentionParts("a.js#x")], [{ path: "src/a", range: "" }, { path: "a.js", range: "#L10-40" }, { path: "a.js", range: "#L3" }, { path: "a.js", range: "" }]);
  });

  test("files take the lines typed after them; a folder is typed in and opened on, and one in quotes is tagged whole", () => {
    const files = [{ path: "src/a b.js", name: "a b.js" }, { path: "src/c.js" }], folders = [{ name: "app", path: "src/app/" }, { name: "my app", path: "src/my app/" }];
    const rows = mentionRows({ files, folders }, "#L3");
    assert.deepEqual(rows.map((r) => [r.section, r.label, r.insert, r.again]), [["Files", "a b.js", '@"src/a b.js"#L3 ', undefined], ["Files", "src/c.js", "@src/c.js#L3 ", undefined], ["Folders", "app/", "@src/app/", true], ["Folders", "my app/", '@"src/my app/" ', false]]);
    assert.deepEqual(mentionRows({ under: "src/", files, folders }, "").map((r) => [r.section, r.kind]), [["In src/", "folder"], ["In src/", "folder"], ["In src/", "file"], ["In src/", "file"]], "inside a folder, its folders come first");
    assert.deepEqual(mentionRows(null, ""), []);
  });

  test("a past chat is tagged for a model with memory tools, else pasted in by its first line", () => {
    const got = { sessions: [{ id: "s1", title: "Fix the bar" }, { id: "s2" }] };
    assert.deepEqual(chatRows(got, true).map((r) => [r.section, r.label, r.insert, r.prefixLine]), [["Chats", "Fix the bar", "[Fix the bar](chat:s1) ", undefined], ["Chats", "s2", "[s2](chat:s2) ", undefined]]);
    assert.deepEqual(chatRows(got, false).map((r) => [r.section, r.insert, r.prefixLine]), [[PASTED_IN, "", "@mem load s1"], [PASTED_IN, "", "@mem load s2"]]);
  });

  test("agents by tag or name; a coding agent's own commands without either name of the workflow's; names with their lines", () => {
    const cards = [{ tag: "skeptic", name: "The Skeptic", goodFor: "doubts" }, { tag: "pm", name: "Product" }];
    assert.deepEqual([cardRows(cards, "prod").map((r) => r.insert), cardRows(cards, "").length], [["@pm "], 2]);
    const commands = ["review", "flow", "workflow", "compact"].map((name) => ({ name, hint: "[x]" }));
    assert.deepEqual(agentCommandRows({ agent: "Codex", commands }, "").map((r) => [r.section, r.label, r.detail]), [["Codex's commands", "/review", "[x]"], ["Codex's commands", "/compact", "[x]"]]);
    assert.deepEqual(agentCommandRows(null, ""), []);
    assert.deepEqual(symbolRows({ symbols: [{ name: "draw", kind: "function", path: "a.js", line: 4, end: 9, container: "Box" }, { name: "x", kind: "const", path: "b.js" }] }).map((r) => [r.insert, r.detail]), [["@a.js#L4-9 ", "function in Box · a.js:4"], ["@b.js ", "const · b.js"]]);
  });

  test("the way to the model stands where its words or a model's are typed, and hands the picker what was typed", () => {
    const cb = { onOpenModel() {}, modelMatches: (/** @type {string} */ q) => q === "opus", modelKey: () => "" };
    assert.deepEqual([modelRow(cb, "")[0].picker, modelRow(cb, "mod")[0].picker, modelRow(cb, "Opus")[0].picker, modelRow(cb, "deploy"), modelRow({}, "")], ["", "", "Opus", [], []]);
  });
});

describe("what a message carries beside its words", () => {
  test("its attachments, its words, then a thread's brief; one empty text where it has none", () => {
    const at = [{ kind: "image", type: "image/png", data: "p" }, { kind: "pdf", data: "d" }, { kind: "text", name: "n.md", text: "z" }];
    assert.deepEqual(messageContent("hi", at, "brief").map((b) => b.type === "text" ? b.text : b.type), ["image", "document", "\n\nFile: n.md\n```\nz\n```", "hi", "brief"]);
    assert.deepEqual(messageContent("", []), [{ type: "text", text: "" }]);
  });

  test("a card names its kind and size, and a picture made smaller says from what", () => {
    const MB = 1024 * 1024;
    assert.deepEqual(attachedSaid({ kind: "text", name: "notes.markdown", size: 2048 }), { name: "notes.markdown", facts: "MARK · 2 KB", title: "notes.markdown · 2 KB" });
    const pic = attachedSaid({ kind: "image", name: "a.heic", type: "image/png", size: 3 * MB, smaller: { from: 9.5 * MB, type: "image/heic" } });
    assert.deepEqual([pic.facts, pic.title], ["PNG · 3 MB · made smaller", "a.heic · 3 MB · made smaller from 9.5 MB, to fit the 3.75 MB a picture may be"]);
  });

  test("past what one request takes, the one that would take it there is refused by name; no door known refuses nothing", () => {
    const a = { kind: "image", name: "a.png", data: "x".repeat(60) }, b = { kind: "text", name: "b.txt", text: "y".repeat(60) };
    assert.match(String(pastDoor([a], 100, b)), /^b\.txt would take this message to 120 bytes, past the 100 bytes Filament takes in one request/);
    assert.match(String(pastDoor([a, b], 100)), /^This message's attachments come to 120 bytes, .*take some out and send again$/);
    assert.deepEqual([pastDoor([a, b], 120), pastDoor([a, b], 0)], [null, null]);
    assert.match(String(pastDoor([a, { kind: "image", name: "c.png", carries: 60 }], 100)), /come to 120 bytes/, "the phone's app holds a picture's bytes in a file, and says its length alone");
  });
});

test("a paused queue says why, and Continue only where it could send the message as it is", () => {
  const st = (/** @type {Partial<import("../src/ui/harness/lib/queue-rules.js").QueueState>} */ o) => ({ ...queueState(), paused: true, ...o });
  assert.equal(whyWords(st({ why: "stopped" }), {}), "Paused — the last turn was stopped. Continue sends the next message.");
  assert.equal(whyWords(st({ why: "error" }), {}), "Paused — the last turn failed. Continue sends the next message.");
  const [again, not] = [true, false].map((x) => whyWords(st({ why: "refused", said: "The plan is spent.", again: x }), {}));
  assert.match(again, /The plan is spent\..*Continue/);
  assert.doesNotMatch(not, /Continue/);
});
