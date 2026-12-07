// @ts-check
// A main chat as a flow's box reads it at its start (core/chat-records.js): the record block first, the box's task
// last, and the words that tell such a block, and a team's result an older chat holds, from the person's own; and an
// older chat's `team` tool calls read one way. Teams are gone (the plan's p8); their chats stay readable.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { GRAPH_HEAD, RECORD_HEAD, RESULT_HEAD, besideAction, isRecordBlock, isTeamResult, recordBlock } from "../src/core/chat-records.js";

describe("a main chat's record, and what an older chat holds", () => {
  test("the record says what it holds, and whose box reads it; its block is told from the box's task", () => {
    const record = recordBlock({ box: "Bug Hunter", title: 'The "parser"', turns: 3, text: "user: build it", form: "fold", cut: true, running: { rounds: 2, tools: 5, text: "round 2" }, waiting: { question: "Which file?", said: "I looked." }, graph: "- t1 open" });
    assert.ok(record.startsWith(`${RECORD_HEAD} title="The 'parser'" turns="3">`));
    assert.match(record, /You work on Bug Hunter, a box of the person's flow beside their main chat/);
    assert.doesNotMatch(record, /team|lead/i, "no team leads it");
    assert.doesNotMatch(record, /\u2014/, "no em dash in what a model reads");
    assert.match(record, /condensed the way the chat's own compaction condenses them, so they fit, the oldest part left out, then the turn running now/);
    assert.match(record, /<running-turn rounds="2" calls="5">[\s\S]*round 2\n<\/running-turn>/);
    assert.match(record, /<waiting>[\s\S]*It asks:\nWhich file\?\n<\/waiting>/);
    assert.match(record, new RegExp(`${GRAPH_HEAD}[\\s\\S]*- t1 open\\n</task-graph>\\n</main-chat>$`));
    assert.match(recordBlock({ box: "B", title: "", turns: 0, text: "", form: "plain", cut: false, running: null, waiting: null }), /\n\(no finished turn yet\)\n<\/main-chat>$/);
    assert.equal(isRecordBlock({ type: "text", text: record }), true);
    assert.equal(isRecordBlock({ type: "text", text: "find bugs" }), false);
  });

  test("a team's result an older chat holds is told by its last text block", () => {
    const m = `${RESULT_HEAD}: the Bug Hunter team, which you sent beside this chat, was asked: "find bugs".]\n\n<team-result team="Bug Hunter">\nFound: 2\n</team-result>`;
    assert.equal(isTeamResult({ content: [{ type: "text", text: m }] }), true);
    assert.equal(isTeamResult({ content: m }), true);
    assert.equal(isTeamResult({ content: [{ type: "text", text: m }, { type: "text", text: "and mine" }] }), false);
    assert.equal(isTeamResult({ content: "find bugs" }), false);
  });

  test("an older chat's team tool call reads its act one way: any case, padded, and fire as send", () => {
    assert.deepEqual(["send", " Send ", "SEND", "fire", " Fire\n", "FIRE", "status", " Note ", "fired", "", null, undefined, 7].map(besideAction), ["send", "send", "send", "send", "send", "send", "status", "note", "fired", "", "", "", "7"]);
  });
});
