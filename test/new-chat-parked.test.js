// @ts-check
// A new chat set up and left before its first send stands as it was left when New chat brings the person back (the
// owner's of 11-25: the worktree's name, the model, the effort and the compaction line reset on coming back from another
// chat; only the box's words stayed, kept by their folder). (fails before: yes — every New chat made another chat, its
// choices the defaults again, and the chat left behind kept them where nothing showed it again.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parkedNewChat, putChat, state } from "../src/ui/harness/state.js";

/** @param {any} c */
const chat = (c) => putChat({ id: `c${Math.random().toString(36).slice(2, 8)}`, cwd: "H:/work/proj", ...c });

test("New chat shows the chat set up in its folder again, the one shown last where several wait", () => {
  state.chats.clear();
  const older = chat({ shownAt: 1, worksIn: { folder: "H:/work/proj", name: "fix-login", make: true } });
  const left = chat({ shownAt: 2, model: "glm-5.3", held: { "compaction.line": 0.6 } });
  assert.equal(parkedNewChat(state.chats.values(), "H:/work/proj"), left);
  assert.equal(parkedNewChat(state.chats.values(), "h:\\work\\proj\\"), left, "the same folder however it is written");
  assert.equal(parkedNewChat(state.chats.values(), "H:/work/other"), null, "another folder's New chat is its own");
  left.shownAt = 0;
  assert.equal(parkedNewChat(state.chats.values(), "H:/work/proj"), older);
});

test("never a chat with a session, one being made, one with turns, or one a Space's task or another chat started", () => {
  state.chats.clear();
  for (const c of [{ chainId: "s1" }, { making: Promise.resolve("s2") }, { turns: [{ id: "t" }] }, { spaceTask: { project: "p", id: "t1" } }, { from: { space: "me" } }, { kind: "open" }, { load: { id: "s3" } }, { forkedFrom: { from: "s4", fromTitle: null, atTurn: 1 } }])
    chat(c);
  assert.equal(parkedNewChat(state.chats.values(), "H:/work/proj"), null);
});

// (fails before: yes — the review of 11-25: a Space's Start a chat on this took the chat set up and left in its folder,
// its worktree, held changes and mode with it)
test("the page brings it back, keeps the model picked on it, and a Space's task or words take a chat of their own", () => {
  const app = readFileSync(new URL("../src/ui/harness/app.js", import.meta.url), "utf8");
  assert.match(app, /const parked = fresh \|\| model \|\| worksIn \|\| held \? null : parkedNewChat\(state\.chats\.values\(\), \(cwd \?\? folderIn\.value\)\.trim\(\)\);\s*if \(parked\) \{\s*selectChat\(parked\.id\);/);
  // A model picked over an orchestrator's own list is the person's (`backingTouched`); Use the default goes back to it.
  assert.match(app, /if \(path === "model\.name"\) \{\s+if \(value === null\) \{[\s\S]{0,400}?\} else \{\s+chat\.backingTouched = true;\s+chat\.model = composer\.modelName\(\) \|\| chat\.model;\s+\}/);
  // (changed with the review of 12-10: the act is done inside `leaving`, which asks a page that holds unsaved work first)
  assert.ok(app.includes("const chat = newChat({ cwd, fresh: true, ...(model ? { model } : {}) });\n    chat.spaceTask = { project, id: task.id };"), "Start a chat on this");
  assert.ok(app.includes("const chat = newChat({ cwd, fresh: true, ...(model ? { model } : {}), ...(lane ?"), "Catch me up, a pulled issue");
});
