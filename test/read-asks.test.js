// @ts-check
// A chat's waiting asks as a small card reads them (src/ui/harness/lib/read-asks.js), the Threads pane's: each field
// checked, and one a card could show only a part of answered in its chat alone.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readAsks } from "../src/ui/harness/lib/read-asks.js";

const PERMIT = { id: "run1", kind: "permission", from: "chat", runId: "run1", tool: "bash", question: "May I run this command?", command: "npm test", options: [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }], words: true, at: 5 };
const WORKER = { id: "sa_1.2", kind: "question", from: "sa_1", runId: "r9", tool: "ask_lead", question: "Which branch?", options: [{ id: "1", label: "main" }, { id: "2", label: "dev" }], words: true, at: 6 };

describe("a chat's waiting asks, as a small card reads them (readAsks)", () => {
  // (fails before: yes — s1g: there was no inbox)
  test("ids by their pattern, words clipped, kinds known; an answer is any words but control characters — a coding agent's are its labels; none for what is no list", () => {
    const got = readAsks({
      asks: [
        PERMIT,
        { ...WORKER, question: "a\u0007b\nc".padEnd(5000, "z"), options: [{ id: "Use Postgres", label: "Use Postgres" }, { id: "1", label: 7 }, ...Array.from({ length: 10 }, (_, i) => ({ id: `o${i}`, label: `o${i}` }))] },
        { id: "../../remote/devices", kind: "question" },
        { id: "run1", kind: "question", question: "the same id again" },
        { id: "c.q1", kind: "evil", from: "<b>", question: 5, words: "yes", at: "soon" },
        null,
        "ask",
      ],
    });
    assert.deepEqual(got.map((a) => a.id), ["run1", "sa_1.2", "c.q1"]);
    assert.deepEqual(got[0], { id: "run1", kind: "permission", question: "May I run this command?", command: "npm test", options: [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }], apart: "" });
    assert.equal(got[1].question.length, 2000);
    assert.ok(got[1].question.startsWith("a b\nc"), "control characters gone, its lines kept");
    assert.deepEqual(got[1].options.slice(0, 2), [{ id: "Use Postgres", label: "Use Postgres" }, { id: "1", label: "1" }], "a label is an answer's id; one with no words says its id");
    assert.equal(got[1].options.length, 12);
    assert.deepEqual(got[2], { id: "c.q1", kind: "other", question: "", command: "", options: [], apart: "Answer it in its chat" }, "a kind this page does not know is answered in its chat");
    for (const j of [null, {}, { asks: "x" }, "asks", []]) assert.deepEqual(readAsks(j), []);
    assert.equal(readAsks({ asks: Array.from({ length: 50 }, (_, i) => ({ id: `a${i}` })) }).length, 20);
  });

  // (fails before: yes — the review of s1g: a card showed a part of what Allow answered, or some of its answers)
  test("what a card would show a part of is answered in its chat alone: a plan, a link, a secret, a command too long, an answer that cannot be sent", () => {
    const [plan, proposal, link, secret, long, odd, fits, moved, change] = readAsks({
      asks: [
        { id: "sa_1.3", kind: "plan", from: "sa_1", question: "1. Read the parser…", options: [{ id: "go", label: "Go: let it start" }], words: true },
        { id: "r3.p1", kind: "proposal", from: "coding-agent", question: "Refactor the parser", options: [{ id: "exit-plan-accept", label: "Accept" }], words: false },
        { id: "r3.l1", kind: "link", from: "coding-agent", question: "Sign in", options: [{ id: "opened", label: "Opened it" }], words: false },
        { id: "r3.s1", kind: "question", from: "coding-agent", question: "Your API key?", options: [], words: true, form: { questions: [{ id: "k", words: "secret" }] } },
        { ...PERMIT, id: "run9", command: `rm -rf build && ${"x".repeat(20001)}` },
        { ...WORKER, id: "sa_1.4", options: [{ id: "1", label: "main" }, { id: "line\nbreak", label: "dev" }] },
        { ...PERMIT, id: "run8", command: "x".repeat(20000) },
        { id: "run7", kind: "question", from: "chat", question: "Which?", options: [], words: false, loopOnly: true },
        { ...PERMIT, id: "run6", judged: { changes: [{ file: "a.js", patch: "+a" }] } },
      ],
    });
    for (const [a, why] of /** @type {[any, string][]} */ ([[plan, "Its plan is read whole in its chat"], [proposal, "Its plan is read whole in its chat"], [link, "Answer it in its chat"], [secret, "It asks for a secret: answer it in its chat"], [long, "Its command is too long to show here"], [odd, "Answer it in its chat"], [moved, "It waits for Filament's agent: switch its chat back to answer it"], [change, "Its changes are shown in its chat"]])) {
      assert.deepEqual([a.apart, a.options], [why, []], a.id);
    }
    assert.equal(long.command.length, 20000);
    assert.deepEqual([fits.apart, fits.options.length, fits.command.length], ["", 2, 20000], "a command said whole is answered on a card");
    // (fails before: yes — the hunt on s1g: a command its machine cut came within the cap, its mark and all, and Allow showed)
    const [cut, short, said] = readAsks({
      asks: [
        { ...PERMIT, id: "run6", command: `${"x".repeat(19978)}…[truncated 32 chars]` },
        { ...PERMIT, id: "run5", command: "cat big.log…[truncated 9 chars]" },
        { ...PERMIT, id: "run4", command: "echo '…[truncated 9 chars]' && ls" },
      ],
    });
    for (const a of [cut, short]) assert.deepEqual([a.apart, a.options], ["Its command is too long to show here", []], a.id);
    assert.deepEqual([said.apart, said.options.length], ["", 2], "the mark within its words, not at its end: its own words");
    // An edit's permission — its diff its chat's alone —, a tool's with no command, a coding agent's that changes files;
    // and a question of more answers than a card holds.
    const [edit, judgedEdit, left, many] = readAsks({
      asks: [
        { ...PERMIT, id: "run7", tool: "write", question: "May it write src/x.js?", command: undefined },
        { ...PERMIT, id: "r4.j1", from: "coding-agent", command: "apply_patch", form: { kind: "permission", judged: { command: "apply_patch", changes: [{ path: "src/x.js" }] } } },
        { ...PERMIT, id: "r4.j2", from: "coding-agent", command: "apply_patch", form: { judged: { changes: [], changesLeft: 3 } } },
        { ...WORKER, id: "sa_1.5", options: Array.from({ length: 13 }, (_, i) => ({ id: `o${i}`, label: `o${i}` })) },
      ],
    });
    for (const a of [edit, judgedEdit, left]) assert.deepEqual([a.apart, a.options], ["Its changes are shown in its chat", []], a.id);
    assert.deepEqual([many.apart, many.options], ["Answer it in its chat", []], "never twelve of its thirteen as if they were all");
  });
});
