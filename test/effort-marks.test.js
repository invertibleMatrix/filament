// @ts-check
// Where a chat's effort changed, kept in its conversation (core/effort-marks.js; the owner's of 12-05: "i should be able
// to switch models and efforts in a running turn", no switch rewriting a cache it need not): the newest message marked
// where its level is not the one the conversation holds, and each wire sending the marks as it can. On a model that
// takes a level inside the conversation (Anthropic's per-message effort, probed 12-05 on Opus 5.5, Sonnet 5.5 and Fable
// 5.2) each mark is an entry of its own where it came, and the request's level stays where the cache was written; on
// any other, and on the OpenAI format, the marks are left out and the request carries the level.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { effortMark, isEffortMark, marksOf, markNewest, topOf } from "../src/core/effort-marks.js";
import { levelOfName } from "../src/core/model-caps.js";
import { runAgentTurn } from "../src/app/agent/loop.js";
import { toolSetFor } from "../src/app/agent/tools.js";
import { mergeRules, parseModelSuffix, shapeAnthropic, takesEffortInPlace, thinkingAsSent, thinkingOff } from "../src/core/shaping.js";
import { anthropicToOpenaiRequest } from "../src/core/wire/translate.js";
import { answersCallsOnly } from "../src/core/wire/flatten.js";
import { pinHashOf } from "../src/core/fold.js";
import { turnsOf } from "../src/app/agent/turn-said.js";
import { levelKeepsCache } from "../src/app/sessions/switch-runs-on.js";
import { levelOnOf } from "../src/app/agent/profile.js";
import { defaultConfig } from "../src/services/config/store.js";
import { loadedMessagesText } from "../src/services/memory/brain.js";

const rules = mergeRules();
const BETA = "mid-conversation-output-config-2026-07-01";
const user = (/** @type {string} */ text) => ({ role: "user", content: [{ type: "text", text }] });
const reply = (/** @type {string} */ text, sig = "s") => ({ role: "assistant", content: [{ type: "thinking", thinking: "weighing", signature: sig }, { type: "text", text }] });
const results = (/** @type {string} */ id) => ({ role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ran" }] });
const calls = (/** @type {string} */ id) => ({ role: "assistant", content: [{ type: "thinking", thinking: "t", signature: "c" }, { type: "tool_use", id, name: "read", input: {} }] });
/** A request at `model` (its level a suffix, as Filament's loop names it) with these messages, shaped. */
const shaped = (/** @type {string} */ model, /** @type {any[]} */ messages, r = rules) => {
  const body = { model, max_tokens: 4000, stream: true, system: "the prompt", messages };
  return { input: body, ...shapeAnthropic({ body, rules: r, requested: parseModelSuffix(model, r), upstreamModel: null }) };
};
const entry = (/** @type {string} */ effort) => ({ role: "system", content: [], output_config: { effort } });
const bare = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v, (k, x) => (k === "cache_control" ? undefined : x)));

// (fails before: yes — no mark existed: a change of level was the request's own level, and the cache was written again)
test("markNewest: the newest message is marked where its level is not the one the conversation holds, at the conversation's top", () => {
  const history = [user("one"), reply("a")];
  // Nothing holds a level (no request went out on this model): the request's own is the one.
  assert.deepEqual(markNewest([...history, user("two")], "low", undefined), { newest: user("two"), mark: null, top: "low" });
  // The previous request went at this level.
  assert.equal(markNewest([...history, user("two")], "high", "high").mark, null);
  // It went at high, and low is asked: low from here, the conversation at high.
  const low = markNewest([...history, user("two")], "low", "high");
  assert.deepEqual(low.mark, effortMark("low", "high"));
  assert.deepEqual(low.newest.content, [{ type: "text", text: "two" }, { type: "filament_effort", effort: "low", top: "high", on: null }], "the last block, never the first");
  // A message whose words are a string: one text block before its mark.
  assert.deepEqual(markNewest([...history, { role: "user", content: "two" }], "low", "high").newest.content, [{ type: "text", text: "two" }, effortMark("low", "high")]);
  // Earlier marks hold the level and the top; a base is read no more.
  const marked = [...history, low.newest, reply("b")];
  assert.equal(markNewest([...marked, user("three")], "low", "max").mark, null, "low holds");
  assert.deepEqual(markNewest([...marked, user("three")], "max", "low").mark, effortMark("max", "high"), "the top the earlier marks carry");
  // The model's own level is a level of its own.
  assert.deepEqual(markNewest([...history, user("two")], "low", null).mark, effortMark("low", null));
  assert.deepEqual(markNewest([...marked, user("three")], null, "high").mark, effortMark(null, "high"));
});

// (fails before: yes — as above)
test("markNewest: the newest message has not gone out, so a mark on it is set again; one that is not the user's is left alone; nothing is written on", () => {
  const history = [user("one"), reply("a")];
  const once = markNewest([...history, user("two")], "low", "high").newest;
  const frozen = structuredClone(once);
  assert.deepEqual(markNewest([...history, once], "high", "high"), { newest: user("two"), mark: null, top: "high" }, "changed back before it went: no mark");
  assert.deepEqual(markNewest([...history, once], "max", "high").newest.content.filter((/** @type {any} */ b) => b.type === "filament_effort"), [effortMark("max", "high")], "one mark, the newest level");
  assert.deepEqual(once, frozen, "the message it was handed is not written on");
  const ends = [...history];
  assert.deepEqual(markNewest(ends, "low", "high"), { newest: ends.at(-1), mark: null, top: "low" });
  assert.equal(topOf([...history, once], "low"), "high");
  assert.equal(topOf(history, "low"), "low");
  assert.deepEqual(marksOf([...history, once]), [{ at: 2, effort: "low", top: "high", on: null }]);
});

// (fails before: yes — markNewest said no top: the loop read the conversation's marks again for it at every round, and
// copied the conversation to read the earlier ones (the review of 12-06))
test("markNewest says the level the conversation's requests go at with the newest message, as topOf reads it then", () => {
  const opus = "claude-opus-5-5";
  const low = markNewest([user("one"), reply("a"), user("two")], "low", "high", opus).newest;
  const cases = /** @type {[any[], string | null, string | null | undefined, string | null][]} */ ([
    [[user("one"), reply("a"), user("two")], "low", undefined, opus],
    [[user("one"), reply("a"), user("two")], "low", "high", opus],
    [[user("one"), reply("a"), low, reply("b"), user("three")], "max", "low", opus],
    [[user("one"), reply("a"), low, reply("b"), user("three")], "max", undefined, "claude-sonnet-5-5"],
    [[user("one"), reply("a"), low, reply("b"), user("three")], "low", "max", opus],
    [[user("one"), reply("a")], "low", "high", opus],
  ]);
  for (const [messages, want, base, on] of cases) {
    const r = markNewest(messages, want, base, on);
    assert.equal(r.top, topOf([...messages.slice(0, -1), r.newest], want, on), JSON.stringify([want, base, on]));
  }
});

// (fails before: yes — a mark named no model: the old model's marks held the level and the top on the new one)
test("markNewest and topOf on a model: the marks asked on it hold there, another model's hold nothing, one that names none holds on every model", () => {
  const opus = "claude-opus-5-5";
  const sonnet = "claude-sonnet-5-5";
  const low = markNewest([user("one"), reply("a"), user("two")], "low", "high", opus);
  assert.deepEqual(low.mark, effortMark("low", "high", opus));
  assert.equal(low.mark?.on, opus);
  const history = [user("one"), reply("a"), low.newest, reply("b")];
  // On Sonnet nothing holds a level: the request's own is the one, no mark, the top its own.
  assert.deepEqual(markNewest([...history, user("three")], "max", undefined, sonnet), { newest: user("three"), mark: null, top: "max" });
  assert.equal(topOf(history, "max", sonnet), "max");
  assert.deepEqual(marksOf(history, sonnet), []);
  // Its own level changed: marked on Sonnet, at the top its own requests went at.
  assert.deepEqual(markNewest([...history, user("three")], "low", "max", sonnet).mark, effortMark("low", "max", sonnet));
  // Back on Opus: its own mark holds the level and the top, as it left them.
  assert.equal(markNewest([...history, user("three")], "low", undefined, opus).mark, null, "low holds on Opus");
  assert.deepEqual(markNewest([...history, user("three")], "high", undefined, opus).mark, effortMark("high", "high", opus));
  assert.equal(topOf(history, "max", opus), "high");
  // A model named in another case is the same model; a mark that names none holds on every model; none asked reads all.
  assert.equal(topOf(history, "max", "Claude-Opus-5-5"), "high");
  const unnamed = [user("one"), reply("a"), { ...user("two"), content: [...user("two").content, effortMark("low", "high")] }, reply("b")];
  assert.equal(topOf(unnamed, "max", sonnet), "high");
  assert.deepEqual(marksOf(history).map((m) => m.on), [opus]);
});

// (fails before: yes — no rule took a level inside the conversation, and an unknown block went to the provider)
test("a model that takes a level inside the conversation: each mark is its entry where it came, the request at the top, the beta asked, the cache marker on the message's own words", () => {
  const convo = [user("one"), reply("a"), { ...user("two"), content: [...user("two").content, effortMark("low", "high")] }];
  const { input, body, changes, extraBetas } = shaped("claude-opus-5-5-low", convo);
  assert.deepEqual(bare(body.messages), [user("one"), reply("a"), user("two"), entry("low")]);
  assert.equal(body.output_config.effort, "high", "the level the cache was written at");
  assert.ok(extraBetas.includes(BETA));
  assert.deepEqual(body.messages[2].content.at(-1).cache_control, { type: "ephemeral" }, "the marker on the message's last block, the mark gone from it");
  assert.equal(input.messages[2].content.at(-1).type, "filament_effort", "the body it was handed keeps its mark");
  assert.ok(changes.some((c) => c.startsWith("effort low from the conversation's newest mark, 1 change of level sent where it came; the request's own level stays high")), changes.join("\n"));
  // Two changes: two entries, one each where it came; a change to the model's own level at the level it uses.
  const two = [...convo, reply("b"), { ...user("three"), content: [...user("three").content, effortMark(null, "high")] }];
  const s2 = shaped("claude-opus-5-5", two);
  assert.deepEqual(bare(s2.body.messages).filter((/** @type {any} */ m) => m.role === "system"), [entry("low"), entry("medium")], "Opus 5.5 uses medium where none is sent");
  assert.deepEqual(bare(s2.body.messages).map((/** @type {any} */ m) => m.role), ["user", "assistant", "user", "system", "assistant", "user", "system"]);
  // A conversation written at the model's own level keeps none at the top.
  const fromDefault = shaped("claude-sonnet-5-5-low", [user("one"), reply("a"), { ...user("two"), content: [...user("two").content, effortMark("low", null)] }]);
  assert.equal(fromDefault.body.output_config?.effort, undefined);
  assert.deepEqual(bare(fromDefault.body.messages.at(-1)), entry("low"));
  // A level the rules do not allow is fitted as a request's is.
  const capped = shaped("claude-fable-5-2-max", [user("one"), reply("a"), { ...user("two"), content: [...user("two").content, effortMark("max", "high")] }], mergeRules({ effort: { allowed: ["low", "medium", "high"] } }));
  assert.deepEqual(bare(capped.body.messages.at(-1)), entry("high"));
  assert.ok(capped.changes.some((c) => c.includes('effort "max" not allowed for claude-fable-5-2, clamped to "high"')), capped.changes.join("\n"));
});

// (fails before: yes — every mark was sent to every model: the new model's request went at the old one's top, with the
// old one's entries)
test("a request sends its own model's marks alone: another model's are left out and said so; with none of its own, the request carries its level", () => {
  const onOpus = (/** @type {string} */ text, /** @type {string | null} */ effort) => ({ ...user(text), content: [...user(text).content, effortMark(effort, "high", "claude-opus-5-5")] });
  const convo = [user("one"), reply("a"), onOpus("two", "low"), reply("b"), user("three")];
  const s = shaped("claude-sonnet-5-5-max", convo);
  assert.deepEqual(bare(s.body.messages), [user("one"), reply("a"), user("two"), reply("b"), user("three")]);
  assert.equal(s.body.output_config.effort, "max", "the request's own level");
  assert.ok(!s.extraBetas.includes(BETA));
  assert.ok(s.changes.includes("1 effort mark of another model left out: a level asked on one model holds nothing on claude-sonnet-5-5"), s.changes.join("\n"));
  // Sonnet's own mark beside Opus's: its entry alone, at its own top.
  const both = [...convo.slice(0, -1), { ...user("three"), content: [...user("three").content, effortMark("low", "max", "claude-sonnet-5-5")] }];
  const s2 = shaped("claude-sonnet-5-5-low", both);
  assert.deepEqual(bare(s2.body.messages).filter((/** @type {any} */ m) => m.role === "system"), [entry("low")]);
  assert.deepEqual(bare(s2.body.messages).map((/** @type {any} */ m) => m.role), ["user", "assistant", "user", "assistant", "user", "system"]);
  assert.equal(s2.body.output_config.effort, "max");
  // On Opus, its own as it left them: its entry where it came, its top; Sonnet's left out.
  const s3 = shaped("claude-opus-5-5-low", both);
  assert.deepEqual(bare(s3.body.messages).map((/** @type {any} */ m) => m.role), ["user", "assistant", "user", "system", "assistant", "user"]);
  assert.equal(s3.body.output_config.effort, "high");
  // A routed name reaches its model bare: a mark asked on it holds there.
  const routed = shapeAnthropic({ body: { model: "agent-name-low", max_tokens: 4000, messages: convo }, rules, requested: parseModelSuffix("agent-name-low", rules), upstreamModel: "anthropic/claude-opus-5-5" });
  assert.deepEqual(bare(routed.body.messages).filter((/** @type {any} */ m) => m.role === "system"), [entry("low")]);
});

// (fails before: yes — the change of level was the request's own, which made the next request's prefix differ)
test("in place, a request and the next agree byte for byte on all the first sent, entries and level among it", () => {
  const first = [user("one"), reply("a"), user("two"), calls("r1"), { ...results("r1"), content: [...results("r1").content, { type: "text", text: "(switched)" }, effortMark("low", "high")] }];
  const a = shaped("claude-sonnet-5-5-low", first);
  const b = shaped("claude-sonnet-5-5-low", [...first, reply("done"), user("three")]);
  assert.deepEqual(bare(b.body.messages.slice(0, a.body.messages.length)), bare(a.body.messages));
  assert.deepEqual([a.body.output_config, b.body.output_config], [{ effort: "high" }, { effort: "high" }]);
});

// (fails before: yes — the mark went to the provider, which refuses a block it does not know)
test("a model that takes no level inside the conversation, a rule that names none, or thinking turned off by name: the marks are left out and the request carries its level", () => {
  const convo = [user("one"), reply("a"), { ...user("two"), content: [...user("two").content, effortMark("low", "high")] }];
  for (const [model, r, why] of /** @type {const} */ ([
    ["claude-haiku-5-5-low", rules, "Haiku 5.5 ignores the entry (12-05)"],
    ["claude-opus-5-low", rules, "Opus 5 was never probed"],
    ["claude-opus-5-5-low", mergeRules({ effort: { inPlaceModels: "" } }), "the rule names no model"],
  ])) {
    const s = shaped(model, convo, r);
    assert.deepEqual(bare(s.body.messages), [user("one"), reply("a"), user("two")], why);
    assert.equal(s.body.output_config.effort, "low", why);
    assert.ok(!s.extraBetas.includes(BETA), why);
    assert.ok(s.changes.some((c) => c.startsWith("1 effort mark left out")), why);
  }
  const off = shapeAnthropic({ body: { model: "claude-sonnet-5-5-low", max_tokens: 4000, thinking: { type: "disabled" }, messages: convo }, rules, requested: parseModelSuffix("claude-sonnet-5-5-low", rules), upstreamModel: null });
  assert.equal(off.body.thinking.type, "between_tools");
  assert.deepEqual(bare(off.body.messages), [user("one"), reply("a"), user("two")], "Anthropic's rule for the entry: not with thinking off");
  assert.deepEqual([takesEffortInPlace("claude-opus-5-5", rules), takesEffortInPlace("anthropic/claude-sonnet-5-5", rules), takesEffortInPlace("claude-fable-5-2", rules), takesEffortInPlace("claude-haiku-5-5", rules), takesEffortInPlace("gpt-5.6", rules), takesEffortInPlace("claude-opus-5-5", rules, { thinkingDisabled: true })], [true, true, true, false, false, false]);
});

// (fails before: yes — the entries went to any provider that speaks Anthropic's format: a gateway that refuses them, or
// drops them and the level with them, and another machine's Filament, whose own provider may take none)
test("a provider other than Anthropic's own API: the marks are left out and the request carries its level", () => {
  const convo = [user("one"), reply("a"), { ...user("two"), content: [...user("two").content, effortMark("low", "high")] }];
  const s = shapeAnthropic({ body: { model: "claude-opus-5-5-low", max_tokens: 4000, messages: convo }, rules, requested: parseModelSuffix("claude-opus-5-5-low", rules), upstreamModel: null, caps: { upstream: "gw", levelInPlace: false } });
  assert.deepEqual(bare(s.body.messages), [user("one"), reply("a"), user("two")]);
  assert.equal(s.body.output_config.effort, "low");
  assert.ok(!s.extraBetas.includes(BETA));
  assert.ok(s.changes.includes("1 effort mark left out: the provider at gw is not Anthropic's own API, the one seen to take a level inside the conversation, so the request's own level is the one"), s.changes.join("\n"));
  assert.deepEqual([takesEffortInPlace("claude-opus-5-5", rules, { caps: { levelInPlace: false } }), takesEffortInPlace("claude-opus-5-5", rules, { caps: { levelInPlace: true } })], [false, true]);
});

const cfgOf = (/** @type {any} */ rulesLayer = {}, /** @type {any[]} */ routes = []) => ({
  ...defaultConfig(),
  rules: mergeRules(rulesLayer),
  upstreams: [
    { id: "a", name: "a", type: "anthropic", baseUrl: "http://127.0.0.1:9", apiKey: "k", enabled: true },
    { id: "gw", name: "gw", type: "anthropic-compatible", baseUrl: "http://127.0.0.1:9", apiKey: "k", enabled: true },
    { id: "far", name: "far", type: "filament", machine: "m1", enabled: true },
  ],
  routes: [
    ...routes,
    { match: "far/*", upstream: "far", upstreamModel: "{1}", enabled: true },
    { match: "gw/*", upstream: "gw", upstreamModel: "{1}", enabled: true },
    { match: "claude-*", upstream: "a", upstreamModel: "{model}", enabled: true },
  ],
});

// (fails before: yes — the card read thinking.mode alone: Opus 5.5, which cannot turn thinking off, was said to write its
// cache again on a change of level its requests take in place; a gateway and another machine's Filament were said to keep
// it; a route that names the model alone was missed for the name's level suffix; a route sent in OpenAI's format was said
// to keep it)
test("the switch card weighs a change of level as the wire sends it: thinking as the model takes it, the route as planned, Anthropic's own API alone in place", () => {
  const plain = cfgOf();
  assert.deepEqual(
    ["agent/claude-opus-5-5-low", "agent/claude-sonnet-5-5", "agent/claude-haiku-5-5-low", "agent/far/claude-opus-5-5-low", "agent/gw/claude-opus-5-5-low"].map((n) => levelKeepsCache(plain, n)),
    [true, true, false, false, false],
  );
  // Thinking turned off by the rules: Sonnet 5.5 is sent between_tools (off), Opus 5.5 cannot turn it off and thinks.
  const off = cfgOf({ thinking: { mode: "disabled" } });
  assert.deepEqual(["agent/claude-opus-5-5-low", "agent/claude-sonnet-5-5-low"].map((n) => levelKeepsCache(off, n)), [true, false]);
  assert.equal(thinkingOff(thinkingAsSent(undefined, { rules: mergeRules({ thinking: { mode: "disabled" } }), model: "claude-opus-5-5" })), false);
  assert.equal(thinkingOff(thinkingAsSent(undefined, { rules: mergeRules({ thinking: { mode: "disabled" } }), model: "claude-sonnet-5-5" })), true);
  // A route that names the model alone, as the parse stage routes the name without its level; one sent in OpenAI's format.
  const exact = { ...cfgOf(), routes: [{ match: "claude-opus-5-5", upstream: "a", upstreamModel: "{model}", enabled: true }] };
  assert.equal(levelKeepsCache(exact, "agent/claude-opus-5-5-low"), true);
  const openai = cfgOf({}, [{ match: "claude-sonnet-5-5", upstream: "a", upstreamModel: "{model}", format: "openai", enabled: true }]);
  assert.equal(levelKeepsCache(openai, "agent/claude-sonnet-5-5-low"), false);
});

// (fails before: yes — a name without a level was read as the model's own, while its requests went at the rules' default)
test("levelOfName: the level a request named so asks, its suffix, else its route's rules' default, else the model's own", () => {
  const routed = cfgOf({}, [{ match: "claude-sonnet-5-5", upstream: "a", upstreamModel: "{model}", enabled: true, rules: { effort: { default: "high" } } }]);
  assert.deepEqual(["claude-sonnet-5-5", "claude-sonnet-5-5-low", "claude-opus-5-5"].map((n) => levelOfName(routed, n)), ["high", "low", null]);
  assert.equal(levelOfName(cfgOf({ effort: { default: "medium" } }), "claude-opus-5-5"), "medium");
});

// (fails before: yes — no mark named the model its level was asked on)
test("levelOnOf: the model a request so named reaches, bare, as the shaping of its request reads it; null where no route takes it", () => {
  const routed = cfgOf({}, [{ match: "opus", upstream: "a", upstreamModel: "claude-opus-5-5", enabled: true }]);
  assert.deepEqual(["claude-opus-5-5-low", "claude-opus-5-5", "opus-high", "gw/claude-sonnet-5-5-max"].map((n) => levelOnOf(routed, n)), ["claude-opus-5-5", "claude-opus-5-5", "claude-opus-5-5", "claude-sonnet-5-5"]);
  assert.equal(levelOnOf({ ...cfgOf(), routes: [] }, "claude-opus-5-5"), null);
});

const sink = { blocks: 0, text() {}, thinking() {}, signThinking() {}, endBlock() { this.blocks += 1; }, count() { return this.blocks; } };
/**
 * A turn of the loop at max on a conversation whose earlier mark holds low, its first round reading a file: the bodies it
 * sent, and the marks it handed `ownMark`. @param {(kept: any[]) => object} extra
 */
const markedTurn = async (extra) => {
  /** @type {any[]} */
  const bodies = [];
  /** @type {any[]} */
  const kept = [];
  const out = await runAgentTurn({
    messages: [{ ...user("one"), content: [...user("one").content, effortMark("low", "high")] }, reply("a"), user("two")],
    modeNow: () => "auto",
    root: tmpdir(),
    readerModel: "",
    profile: () => ({ model: "brain-model-max", system: "the prompt", tools: toolSetFor({ delegateRead: false }), maxTokens: 4000, thinking: null, effort: "max" }),
    call: async ({ body }) => {
      bodies.push(structuredClone(body));
      const content = bodies.length === 1 ? [{ type: "tool_use", id: "r1", name: "read", input: { path: "a.txt" } }] : [{ type: "text", text: "Done." }];
      return { ok: true, status: 200, json: { content, usage: { input_tokens: 10, output_tokens: 5 } }, id: null };
    },
    costOf: () => 0,
    runHand: async (/** @type {string} */ name) => `${name} ran`,
    delegateRead: null,
    mailbox: { read: () => [] },
    permissions: null,
    tree: null,
    onEvent: () => {},
    previewChars: 0,
    sink,
    signal: null,
    resume: null,
    ...extra(kept),
  });
  assert.equal(out.status, "done");
  return { bodies, kept };
};
const marksIn = (/** @type {any} */ m) => (Array.isArray(m.content) ? m.content.filter(isEffortMark) : []);

// (fails before: yes — a turn whose message could keep no mark had it marked all the same: its next turn sent the message
// bare, an entry gone from before a reply's thinking)
test("the loop marks a turn's message where the turn keeps the mark with it, never where it cannot: the level then holds from the turn's first results", async () => {
  const keeps = await markedTurn((kept) => ({ ownMark: (/** @type {any} */ m) => kept.push(m) }));
  assert.deepEqual(marksIn(keeps.bodies[0].messages.at(-1)), [effortMark("max", "high")]);
  assert.deepEqual(keeps.kept, [effortMark("max", "high")]);
  const cannot = await markedTurn(() => ({ ownUnmarked: true }));
  assert.deepEqual(marksIn(cannot.bodies[0].messages.at(-1)), [], "its message bare");
  assert.deepEqual(marksIn(cannot.bodies[1].messages.at(-1)), [effortMark("max", "high")], "the level from its first results");
});

// (fails before: yes — a message of results and the mark counted as the person's: the request's own turn, whose words an
// earlier turn shares, was read as that turn and given its start's lines)
test("a message of results with a mark is none of the person's: turns are matched past it", () => {
  const msg = (/** @type {string} */ text) => ({ role: "user", content: [{ type: "text", text }] });
  const leg = { ...results("r1"), content: [...results("r1").content, effortMark("low", "high")] };
  const messages = [msg("continue"), reply("a"), msg("continue"), calls("r1"), leg];
  assert.deepEqual([...turnsOf(messages, [{ n: 1, key: pinHashOf(msg("continue")) }])], [[0, 1]]);
});

// (fails before: yes — a load's full view, and a load a request asked for, put each message's blocks as JSON before the
// model, the mark among them)
test("a session loaded as text reads its messages without the marks of where the level changed", () => {
  const leg = { ...results("r1"), content: [...results("r1").content, effortMark("low", "high")] };
  assert.equal(loadedMessagesText([user("one"), leg, { role: "assistant", content: "done" }]), 'user: [{"type":"text","text":"one"}]\n\nuser: [{"type":"tool_result","tool_use_id":"r1","content":"ran"}]\n\nassistant: done');
});

// (fails before: yes — a message of results and a mark became tool messages and an empty user message after them)
test("the OpenAI format leaves the marks out: results and a mark are tool messages alone, words and a mark the words alone", () => {
  const src = {
    model: "gpt-5.6",
    max_tokens: 100,
    messages: [user("one"), calls("r1"), { ...results("r1"), content: [...results("r1").content, effortMark("low", "high")] }, reply("b"), { ...user("two"), content: [...user("two").content, effortMark("high", "high")] }],
  };
  const { body, notes } = anthropicToOpenaiRequest(src);
  assert.deepEqual(body.messages.map((/** @type {any} */ m) => m.role), ["user", "assistant", "tool", "assistant", "user"]);
  assert.equal(body.messages.at(-1).content, "two");
  assert.ok(notes.includes("2 effort marks left out: OpenAI format sends the level on the request alone"), notes.join("\n"));
  assert.ok(answersCallsOnly([{ type: "tool_result", tool_use_id: "r1", content: "ran" }, effortMark("low", "high")]), "a mark is none of the person's words");
});
