// @ts-check
// The words an agent reads of who runs on what where its call names none (the owner's of 11-05: no tool's words left
// wrong to keep the cache): the agent tool's model and effort left out, in the order the server takes them
// (subagents.js `launch`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENT_TOOL } from "../src/app/agent/tools.js";

// (fails before: yes — the agent tool named its card and the session's list alone, never this chat's own models for its
// kind nor the main agent's model last)
test("the agent tool's model and effort left out name this chat's own first and the main agent's last", () => {
  const p = /** @type {any} */ (AGENT_TOOL).input_schema.properties;
  assert.match(p.model.description, /Left out: this chat's models for its kind where it sets any, else its card's where its kind names them, else this chat's list for agents, which is the main agent's model where the chat sets none; of that one list, the first that can run and has room\./);
  assert.match(p.effort.description, /Left out: the one set for that model in the list it runs from, else the main agent's effort\. /);
  // (fails before: yes — the owner's of 11-19: nothing told the agent the list was the person's, and TinyQuest's
  // agent named a model, and an effort, that took its launches off it)
  assert.match(p.model.description, /^The model it runs on: leave it out unless the person asks for a model\. Left out: .* Where the person set that list, a model named for a launch here only picks one of its rows, on that row's account at its effort, and one off it is refused\. /);
  assert.match(p.provider.description, / For a launch here on a list the person set, its order decides instead\.$/);
  assert.match(p.effort.description, / Where the person set an effort on the list's rows, a launch here runs at it: leave effort out, as another is refused\.$/);
});
