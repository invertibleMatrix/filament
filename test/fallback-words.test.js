// @ts-check
// The words over the message box where the Fallback order stopped a send (src/ui/harness/lib/fallback-words.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { noneWords, rowNames, stopWords } from "../src/ui/harness/lib/fallback-words.js";

const login = (/** @type {string} */ upstream, /** @type {string} */ label) => /** @type {any} */ ({ upstream, agent: "claude", agentName: "Claude Code", label });
const names = rowNames({ accounts: [login("work", "Work"), login("personal", "Personal")], models: [{ id: "open/fast", upstream: "open", upstreamName: "OpenRouter" }],
  rows: [{ upstream: "work" }, { upstream: "personal" }, { upstream: "open", model: "open/fast" }] });
const now = new Date(2026, 0, 5, 12, 0).getTime();
const until = now + 60 * 60_000;
const next = { upstream: "open", model: "open/fast" };

test("a row says what a chat runs at there: its own effort and window, else the chat's", () => {
  const families = [{ id: "open/fast", upstream: "open", name: "Fast", effort: { via: "setting", levels: ["low", "high"] }, members: [{ id: "open/fast" }] }];
  const n = rowNames({ accounts: [], models: [], families });
  const said = (/** @type {any} */ more) => n.runs({ ...next, ...more });
  assert.deepEqual([said({}), said({ effort: "high" }), said({ effort: "model" }), said({ window: 1_000_000 }), said({ runs: { effort: "low" } }), n.model({ ...next, effort: "high" }), n.runs({ upstream: "open", model: null })],
    ["Fast · the chat's effort", "Fast · High", "Fast · Auto", "Fast · the chat's effort · 1M", "Fast · Low", "Fast", ""]);
  assert.equal(names.runs(next), "Fast", "a model no list knows has no effort to say");
});

// (fails before: yes — a login signed out was said to be out of room)
test("a stop says out of room only where a limit was reached, else why the connection can't run", () => {
  const spent = { upstream: "work", model: null, reason: "Limit", spent: true };
  assert.match(stopWords({ ranOut: spent, out: [spent], until, next, carry: null }, names, now).title, /^Work is out of room until \d/);
  const out = { upstream: "personal", model: null, reason: "Sign in to this login." };
  assert.equal(stopWords({ ranOut: out, out: [], until: null, next, carry: null }, names, now).title, "Personal can't take this message. Sign in to this login.");
  assert.match(stopWords({ ranOut: { upstream: "work", model: null }, out: [], next: { ...next, paid: true }, carry: null }, names, now).title, /is paid use\.$/);
});

// (fails before: yes — a chat on a provider's model was told its logins are signed out)
test("with nothing left in the order, a provider's connection is named as a login is", () => {
  const said = noneWords([{ upstream: "open", model: "open/fast", until }, { upstream: "work", model: null, until: until + 60_000 }], names, now);
  assert.match(said.title, /^OpenRouter and Work are out of room until \d/);
  assert.equal(said.until, until);
  assert.equal(noneWords([], names, now).title, "Nothing in your order can take this message.");
});
