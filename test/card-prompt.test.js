// @ts-check
// An agent's words as the system prompt (Settings › Experimental, `experimental.cardPrompt`): on Filament's own loop they
// take the place of the default role, manners and report; what the tools need stays, and a change of agent or of its words
// writes the prompt again at the next message. Off, no request moves a byte (the golden and orchestrator tests hold that).
// (fails before: yes — the words rode the conversation alone, beside a prompt that called every agent a coding agent)
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { META_MOVED_TEXT, metaContextText, metaHeardIn, metaToSay, personaOf } from "../src/core/meta-words.js";
import { PROMPT, systemPromptFor } from "../src/app/agent/prompt.js";
import { loopSystem } from "../src/app/agent/system.js";
import { PARALLEL_CONSENT } from "../src/core/task-graph.js";
import { cutWords } from "../src/app/agent/tool-tail.js";
import { signed, text, use, wireChat } from "./helpers/loop-wire.js";

const ON = { experimental: { cardPrompt: true } };
const WORDS = "You are Roo, who makes games with people who have never written code.\n\nSpeak plainly.";
const roo = { tag: "roo", meta: true, name: "Roo", goodFor: "Makes games", may: "edit", thinks: WORDS, toolsOff: ["shell"], workers: { parallelize: true, ask: ["artist"] } };
const systemOf = (/** @type {any} */ body) => (typeof body.system === "string" ? body.system : body.system.map((/** @type {any} */ b) => b.text).join("\n\n"));
const wordsOf = (/** @type {any} */ m) => (typeof m.content === "string" ? [m.content] : m.content.filter((/** @type {any} */ b) => b.type === "text").map((/** @type {any} */ b) => b.text));

describe("the words", () => {
  test("its own first, then what Filament holds it to and its skills; none with the switch off, no card or no words", () => {
    const text = personaOf(ON, roo, "# Skills\npaint", { reads: false, toolsOff: roo.toolsOff, servers: null });
    assert.ok(text.startsWith(`${WORDS}\n\nFilament runs this chat as the Roo orchestrator.\n`), text);
    assert.match(text, /Disabled tool groups for this orchestrator: shell\./);
    assert.doesNotMatch(personaOf(ON, roo), /Disabled tool groups/, "a chat the person gives it has every tool");
    assert.match(text, /may ask on its own via saved_agent on the agent tool: artist\./);
    assert.ok(text.endsWith("\n\n# Skills\npaint"));
    assert.doesNotMatch(text, /filament-context|not background/);
    const reviewer = personaOf(ON, { ...roo, meta: false, name: "Reviewer", toolsOff: [], workers: null });
    assert.match(reviewer, /as the Reviewer agent\.\nThis chat's permission mode alone decides what you may change\. Where the words above speak of your brief/);
    assert.deepEqual([personaOf({}, roo), personaOf(ON, null), personaOf(ON, { ...roo, thinks: "  " })], ["", "", ""]);
  });

  // (fails before: yes — the owner's of 12-26: "a switch on agent card would be nice to override that rule"; one switch
  // held for every agent)
  test("its card's own switch goes over every agent's, either way", () => {
    assert.ok(personaOf({}, { ...roo, ownPrompt: true }).startsWith(WORDS));
    assert.equal(personaOf(ON, { ...roo, ownPrompt: false }), "");
    assert.ok(personaOf(ON, { ...roo, ownPrompt: null }).startsWith(WORDS), "a card that says neither has every agent's");
    assert.equal(personaOf({}, { ...roo, ownPrompt: true, thinks: " " }), "", "no words of its own");
  });

  test("a block said earlier is ended once, and is said again once the words leave the prompt", () => {
    const block = metaContextText(roo);
    const heard = [{ role: "user", content: [{ type: "text", text: "hi" }, { type: "text", text: block }] }];
    assert.equal(metaToSay("", metaHeardIn(heard), true), META_MOVED_TEXT);
    const ended = [...heard, { role: "user", content: [{ type: "text", text: "more" }, { type: "text", text: META_MOVED_TEXT }] }];
    assert.equal(metaToSay("", metaHeardIn(ended), true), "");
    assert.equal(metaToSay("", metaHeardIn([]), true), "");
    assert.equal(metaToSay(block, metaHeardIn(ended)), block);
  });

  test("the prompt keeps what the tools need, in words for whoever talks with it, and none of a coding agent's manners", () => {
    const base = { root: "/games", delegateRead: false, web: { fetch: true, search: true }, graph: true, asks: true, launches: "Who it launches", browser: true, environment: "# Environment\nWindows" };
    const own = systemPromptFor({ ...base, persona: personaOf(ON, roo) });
    assert.ok(own.startsWith(WORDS));
    for (const gone of ["role", "headWork", "work", "ambiguity", "askFirst", "agentRecipes", "threadOrAgent", "talk", "report"])
      assert.ok(!own.includes(/** @type {any} */ (PROMPT)[gone]), gone);
    for (const kept of ["Working folder: /games", "# Your tools", "permission mode", "Who it launches", "# Your task graph", "# Care with actions", "Markdown renders", "compacts the older part", "# Environment\nWindows"])
      assert.ok(own.includes(kept), kept);
    assert.match(own, /never invent a file's content or a command's output/);
    assert.doesNotMatch(own, /the developer/i);
    assert.equal(systemPromptFor({ ...base, persona: "" }), systemPromptFor(base));
    assert.ok(systemPromptFor({ ...base, persona: WORDS, overlay: "Say only what is true." }).includes(`\n\nSay only what is true.\n\n`), "the operator's own words still hold");
    assert.equal(systemPromptFor({ ...base, subagent: true, persona: WORDS }), systemPromptFor({ ...base, subagent: true }), "a sub-agent keeps its own");
  });

  // (fails before: yes — the note a warm chat hears of its saved agents brought back when to ask one)
  test("what a warm chat hears of its saved agents leaves when to ask one to its own words", () => {
    const base = { cfg: {}, doc: null, root: "/games", asks: true, launches: "Who it launches" };
    assert.equal(loopSystem(base).launches, `Who it launches\n${PROMPT.askFirst}\n${PROMPT.agentAsk}`);
    const led = loopSystem({ ...base, persona: WORDS }).launches;
    assert.match(led, /^Who it launches\nA saved agent you ask sees/);
    assert.ok(!led.includes(PROMPT.askFirst) && !/the developer/i.test(led), led);
  });

  test("the longest words an agent takes reach a coding agent whole, over as many of its hooks as they need", () => {
    const block = metaContextText({ ...roo, thinks: Array.from({ length: 640 }, (_, i) => `Rule ${i}: ${"é".repeat(38)}`).join("\n").slice(0, 32_000) });
    /** @type {any} */
    let left = block;
    let got = "";
    let hooks = 0;
    for (; left?.text ?? left; hooks++) {
      const { now, rest } = cutWords(left, 9000);
      assert.ok(Buffer.byteLength(now.text, "utf8") <= 9000);
      got += now.text.replace(/^\[Filament: the rest of the words from your last step\.\]\n\n/, "").replace(/\n\n\[Filament: the rest of these words comes with your next step\.\]$/, "\n");
      left = rest.text ? rest : null;
    }
    assert.ok(hooks > 3 && hooks < 12, String(hooks));
    assert.equal(got.replace(/\n+/g, "\n").trim(), block.replace(/\n+/g, "\n"));
  });
});

describe("a chat on Filament's loop", () => {
  const say = (/** @type {any} */ chat, /** @type {any} */ body, method = "POST", path = "/api/agents") => chat.app.api(path, { method, body }).then(async (/** @type {any} */ r) => assert.equal(r.status, 200, await r.text()));
  const settle = (/** @type {any} */ chat, /** @type {any} */ body) => say(chat, body, "PATCH", `${chat.api}/settings`);
  const rewrites = (/** @type {any} */ chat) => chat.app.app.usage.records.flatMap((/** @type {any} */ r) => (r.promptRewrites || []).map((/** @type {any} */ w) => w.event));
  const blocks = (/** @type {any} */ body) => body.messages.flatMap(wordsOf).filter((/** @type {string} */ t) => /kind="(orchestrator|custom-agent)"/.test(t));

  test("its words lead the prompt from the first message and stand; a change of them, or of the agent, writes it again at the next", () => wireChat({
    strict: true, configure: (cfg) => { cfg.experimental = { ...cfg.experimental, ...ON.experimental }; },
  }, async (chat) => {
    await say(chat, { tag: "roo", name: "Roo", goodFor: "Makes games", thinks: WORDS, meta: true, may: "edit" });
    await settle(chat, { patch: { model: { meta: "roo" } } });
    const first = await chat.send("start");
    assert.ok(systemOf(first).startsWith(WORDS), systemOf(first).slice(0, 200));
    assert.ok(!systemOf(first).includes(PROMPT.role));
    const second = await chat.send("go on");
    assert.deepEqual([second.system, rewrites(chat), blocks(second)], [first.system, [], []]);
    await chat.restart();
    assert.deepEqual((await chat.send("after a restart")).system, first.system);
    assert.deepEqual((await chat.app.app.sessions.preview(chat.id, {})).current.printChanged, []);

    await say(chat, { thinks: `${WORDS}\n\nAsk one thing at a time.` }, "PUT", "/api/agents/roo");
    const edited = await chat.send("with new words");
    assert.match(systemOf(edited), /Ask one thing at a time\./);
    assert.deepEqual([...new Set(rewrites(chat))], ["agent"]);

    await settle(chat, { unset: ["model.meta"] });
    const plain = await chat.send("on my own");
    assert.ok(systemOf(plain).startsWith(PROMPT.role));
    assert.deepEqual(blocks(plain), [], "nothing was said in the conversation, so nothing ends there");
    assert.deepEqual([...new Set(rewrites(chat))], ["agent"]);
  }));

  // (fails before: yes — the prompt written anew kept the line on parallel work of the agent before: "enabled" and "off" at once)
  test("another agent's words bring their own line on parallel work, and the message says before it goes that the prompt moved", () => wireChat({
    strict: true, configure: (cfg) => { cfg.experimental = { ...cfg.experimental, ...ON.experimental }; },
  }, async (chat) => {
    await say(chat, { tag: "roo", name: "Roo", goodFor: "Makes games", thinks: WORDS, meta: true, may: "edit", workers: { parallelize: true } });
    await say(chat, { tag: "solo", name: "Solo", goodFor: "Makes games alone", thinks: "You are Solo.", meta: true, may: "edit" });
    const lines = (/** @type {any} */ body) => ["Parallel workers are enabled", PARALLEL_CONSENT.slice(0, 60), "Parallelize tasks is off"].map((w) => systemOf(body).includes(w));
    const [LEADS, ALONE] = [[true, true, false], [false, false, true]];
    assert.deepEqual(lines(await chat.send("start")), ALONE);
    await settle(chat, { patch: { model: { meta: "roo" } } });
    assert.deepEqual((await chat.app.app.sessions.preview(chat.id, {})).current.printChanged, ["the agent whose words lead its prompt"]);
    assert.deepEqual(lines(await chat.send("with roo", { sendAsIs: true })), LEADS);
    assert.deepEqual((await chat.app.app.sessions.preview(chat.id, {})).current.printChanged, []);
    await settle(chat, { patch: { model: { meta: "solo" } } });
    const solo = await chat.send("with solo", { sendAsIs: true });
    assert.ok(systemOf(solo).startsWith("You are Solo.") && !systemOf(solo).includes(WORDS));
    assert.deepEqual(lines(solo), ALONE);
    assert.deepEqual((await chat.send("again")).system, solo.system);
    assert.deepEqual(rewrites(chat), ["agent", "agent"]);
  }));

  // (fails before: yes — an answer given after the switch moved ran on without the agent's words, or with them twice)
  test("switched while its agent waits for an answer, the turn goes on as it began; the next message follows the switch", async () => {
    for (const began of [true, false]) {
      let on = began;
      await wireChat({
        strict: true, configure: (cfg) => { cfg.experimental = { ...cfg.experimental, cardPrompt: on }; },
        answer: (body, n) => signed(body, n === 1 ? use("ask", "ask", { question: "Proceed?" }) : text()),
      }, async (chat) => {
        await say(chat, { tag: "roo", name: "Roo", goodFor: "Makes games", thinks: WORDS, meta: true, may: "edit" });
        await settle(chat, { patch: { model: { meta: "roo" } } });
        const first = await chat.send("start");
        on = !began;
        await say(chat, { set: { "experimental.cardPrompt": on } }, "PATCH", "/api/config/fields");
        const resumed = await chat.send("yes", { sendAsIs: true });
        assert.deepEqual([resumed.system, blocks(resumed)], [first.system, blocks(first)]);
        const next = await chat.send("go on", { sendAsIs: true });
        assert.equal(systemOf(next).startsWith(WORDS), !began);
        assert.deepEqual(blocks(next).slice(blocks(first).length), began ? [metaContextText(roo).replace(/Disabled.*\n|Parallel.*\n|Saved worker.*\n/g, "")] : [META_MOVED_TEXT]);
      });
    }
  });

  test("switched on in a chat that heard the words, the earlier block is ended once; switched off, they are said again", () => {
    let on = false;
    return wireChat({ strict: true, configure: (cfg) => { cfg.experimental = { ...cfg.experimental, cardPrompt: on }; } }, async (chat) => {
      await say(chat, { tag: "roo", name: "Roo", goodFor: "Makes games", thinks: WORDS, meta: true, may: "edit" });
      await settle(chat, { patch: { model: { meta: "roo" } } });
      const before = await chat.send("start");
      assert.ok(systemOf(before).startsWith(PROMPT.role));
      assert.equal(blocks(before).length, 1);
      const set = (/** @type {boolean} */ to) => { on = to; return say(chat, { set: { "experimental.cardPrompt": to } }, "PATCH", "/api/config/fields"); };
      await set(true);
      const led = await chat.send("now by your own words", { sendAsIs: true });
      assert.ok(systemOf(led).startsWith(WORDS));
      assert.deepEqual(blocks(led).slice(1), [META_MOVED_TEXT]);
      assert.equal(blocks(await chat.send("again")).length, 2);
      await set(false);
      const back = await chat.send("and back", { sendAsIs: true });
      assert.ok(systemOf(back).startsWith(PROMPT.role));
      assert.deepEqual([blocks(back).length, blocks(back)[2]], [3, blocks(before)[0]]);
    });
  });

  // (fails before: yes — the card had no switch: every agent's words led, or none's)
  test("one card's switch on: its words lead the chat it runs, another's beside it stay in the conversation; off again, the next message says them", () => wireChat({ strict: true }, async (chat) => {
    await say(chat, { tag: "roo", name: "Roo", goodFor: "Makes games", thinks: WORDS, meta: true, may: "edit", ownPrompt: true });
    await say(chat, { tag: "solo", name: "Solo", goodFor: "Makes games alone", thinks: "You are Solo.", meta: true, may: "edit" });
    await settle(chat, { patch: { model: { meta: "roo" } } });
    const led = await chat.send("start");
    assert.ok(systemOf(led).startsWith(WORDS));
    assert.equal(blocks(led).length, 0);
    await say(chat, { ownPrompt: null }, "PUT", "/api/agents/roo");
    assert.deepEqual((await chat.app.app.sessions.preview(chat.id, {})).current.printChanged, ["the agent whose words lead its prompt"]);
    const beside = await chat.send("and now", { sendAsIs: true });
    assert.ok(systemOf(beside).startsWith(PROMPT.role));
    assert.equal(blocks(beside).length, 1);
    await say(chat, { ownPrompt: true }, "PUT", "/api/agents/roo");
    await settle(chat, { patch: { model: { meta: "solo" } } });
    const solo = await chat.send("with solo", { sendAsIs: true });
    assert.ok(systemOf(solo).startsWith(PROMPT.role), "Solo's card says nothing: as every agent's");
    assert.match(blocks(solo).at(-1), /You are Solo\./);
  }));

  test("an agent with no words of its own keeps Filament's prompt and is said in the conversation, as ever", () => wireChat({
    strict: true, configure: (cfg) => { cfg.experimental = { ...cfg.experimental, ...ON.experimental }; },
  }, async (chat) => {
    await say(chat, { tag: "bare", name: "Bare", goodFor: "Nothing yet", thinks: "", meta: true, may: "edit" });
    await settle(chat, { patch: { model: { meta: "bare" } } });
    const body = await chat.send("start");
    assert.ok(systemOf(body).startsWith(PROMPT.role));
    assert.equal(blocks(body).length, 1);
  }));
});
