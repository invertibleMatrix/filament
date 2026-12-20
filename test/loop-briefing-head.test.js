// @ts-check
// Memory's briefing rides the head of a loop chat's conversation, never its system prompt (the owner's of 12-20): the
// system prompt and the tools stay the bytes the provider cached whatever memory holds, and the briefing is renewed with
// the summary a compaction puts at the head. An older system briefing migrates once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateTokens } from "../src/core/tokens.js";
import { signed, text, ticks, use, wireChat } from "./helpers/loop-wire.js";
import { sha256 } from "../src/core/hash.js";
import { systemSent, withHead } from "../src/app/agent/system.js";
import { promptCache } from "./helpers/prompt-cache.js";

const weigh = ({ cache_control: _, ...block }) => estimateTokens(JSON.stringify(block));
const BRIEFING = /<filament-memory kind="briefing">/;
const systemOf = (/** @type {any} */ body) => (typeof body.system === "string" ? [text(body.system)] : body.system || []);
const blocksOf = (/** @type {any} */ m) => (typeof m?.content === "string" ? [text(m.content)] : m?.content || []);
/** A part's bytes without the cache marks, which move from request to request where the provider reads (core/shaping.js). */
const bare = (/** @type {any} */ v) => JSON.stringify(v, (k, x) => (k === "cache_control" ? undefined : x));
/** A request as these tests read it: the briefing in its system, the briefing on its first message, the bytes of both. */
const read = (/** @type {any} */ body) => {
  const head = blocksOf(body.messages[0]);
  return {
    inSystem: systemOf(body).filter((/** @type {any} */ b) => BRIEFING.test(b.text || "")).map((/** @type {any} */ b) => b.text).join(""),
    atHead: head.filter((/** @type {any} */ b) => BRIEFING.test(b.text || "")).map((/** @type {any} */ b) => b.text).join(""),
    headLast: BRIEFING.test(head.filter((/** @type {any} */ b) => b.type === "text").at(-1)?.text || ""),
    system: bare(body.system),
    head: bare(body.messages[0]),
  };
};
test("putting the briefing on a request twice keeps it once and leaves a quoted example alone", () => {
  const head = '<filament-memory kind="briefing">Current</filament-memory>';
  const words = text('<filament-memory kind="briefing">Example</filament-memory> is the format I mean.');
  const messages = [{ role: "user", content: [words] }];
  assert.deepEqual(withHead(withHead(messages, head), head)[0].content, [words, text(head)]);
  assert.deepEqual(messages[0].content, [words]);
});

const seed = (/** @type {any} */ chat, /** @type {string} */ words) =>
  chat.archive.items.add({ projectId: chat.archive.getChain(chat.id).project_id, kind: "rule", origin: "person", status: "confirmed", text: words });
/** A tool call, then the answer: two requests a turn. @param {any} body */
const twoRounds = (body) => (body.messages.at(-1).content?.some?.((/** @type {any} */ b) => b.type === "tool_result") ? signed(body, text()) : signed(body, use("r" + body.messages.length)));

// (fails before: yes — the briefing closed the system prompt, so the system changed wherever memory renewed it)
test("a chat's briefing rides the head of its conversation, its system prompt carries none, and every request sends the same head", async () => {
  /** @type {ReturnType<typeof read>[]} */
  const rows = [];
  await wireChat({ strict: true, answer: (body) => (rows.push(read(body)), twoRounds(body)) }, async (chat) => {
    seed(chat, "When reading files use cyan mode for all exports.");
    await chat.send("read a.txt");
    await chat.send("read it again");
  });
  assert.ok(rows.length >= 4, JSON.stringify(rows.length));
  assert.match(rows[0].atHead, /cyan mode/, "the briefing on the first message");
  for (const r of rows) {
    assert.equal(r.inSystem, "", "no briefing in the system prompt");
    assert.ok(r.headLast, "the briefing closes the first message");
  }
  assert.equal(new Set(rows.map((r) => r.head)).size, 1, JSON.stringify([...new Set(rows.map((r) => r.head))]));
  assert.equal(new Set(rows.map((r) => r.system)).size, 1, "every request sends the same system prompt");
});

// (fails before: yes — the renewed briefing went in the system prompt, which the provider then wrote again)
test("after a compaction the renewed briefing rides the summary at the head, and the system prompt and the tools are read from cache", async () => {
  const cache = promptCache(weigh);
  /** @type {(ReturnType<typeof read> & { read: number, tools: number, systemTokens: number })[]} */
  const rows = [];
  await wireChat({
    strict: true,
    answer: (body, n) => {
      rows.push({ ...read(body), ...cache(body, n), tools: (body.tools || []).reduce((s, /** @type {any} */ b) => s + weigh(b), 0), systemTokens: systemOf(body).reduce((s, /** @type {any} */ b) => s + weigh(b), 0) });
      return twoRounds(body);
    },
  }, async (chat) => {
    seed(chat, "When reading files use cyan mode for all exports.");
    await chat.send("read a.txt");
    await chat.send("read it again");
    seed(chat, "When reading files use post-fold-omega mode for all exports.");
    chat.archive.addCompaction(chat.id, { fromTurn: 1, toTurn: 2, summaryText: "Earlier work complete", kind: "autofit", method: "summary", window: "harness" });
    const before = rows.length;
    await chat.send("read a.txt once more", { sendAsIs: true });
    const after = rows.slice(before);
    assert.doesNotMatch(rows[before - 1].atHead, /post-fold-omega/);
    for (const r of after) {
      assert.match(r.head, /Earlier work complete/, "the summary heads the conversation");
      assert.match(r.atHead, /post-fold-omega/, "the compaction renewed the briefing, on the summary");
      assert.equal(r.inSystem, "");
      assert.equal(r.system, rows[0].system, "the system prompt as it went out before the compaction");
    }
    assert.equal(after[0].read, after[0].tools + after[0].systemTokens, "the tools and the system prompt come from cache");
  });
});

/**
 * The chat's held prefix as a build before this one kept it: in layout 2, memory's part after the standing prompt,
 * its bytes printed as that layout sent them. @param {any} chat @param {Record<string, unknown>} [more]
 */
const asLayout2 = (chat, more = {}) => {
  const pin = chat.archive.getChain(chat.id).meta.loopPrefix;
  const held = chat.archive.readLoopPrefix(chat.id, pin.hash);
  const sent = sha256(JSON.stringify([systemSent(held.request, held.system), [...held.tools, ...held.memory]]));
  chat.archive.mergeMeta(chat.id, { loopPrefix: { ...pin, layout: 2, sent, ...more } });
};

// (fails before: yes — the layout had no step after 2, and the briefing closed the system prompt)
test("a briefing held in the old system prompt migrates once, then stays at the head across compactions", async () => {
  /** @type {ReturnType<typeof read>[]} */
  const rows = [];
  await wireChat({ answer: (body) => (rows.push(read(body)), twoRounds(body)) }, async (chat) => {
    seed(chat, "When reading files use cyan mode for all exports.");
    await chat.send("read a.txt");
    asLayout2(chat, { build: "a build before" });
    const before = rows.length;
    await chat.send("read it again", { sendAsIs: true });
    await chat.send("and once more");
    const held = rows.slice(before);
    for (const r of held) {
      assert.equal(r.inSystem, "");
      assert.match(r.atHead, /cyan mode/);
    }
    assert.equal(new Set(held.map((r) => r.system)).size, 1, "the same system prompt: the update moved none of its bytes");
    assert.equal(new Set(held.map((r) => r.head)).size, 1);
    assert.equal(chat.archive.getChain(chat.id).meta.loopPrefix.layout, 3);
    chat.archive.addCompaction(chat.id, { fromTurn: 1, toTurn: 3, summaryText: "Earlier work complete", kind: "autofit", method: "summary", window: "harness" });
    const at = rows.length;
    await chat.send("read a.txt after the summary", { sendAsIs: true });
    for (const r of rows.slice(at)) {
      assert.equal(r.inSystem, "", "the compaction took it out of the system prompt");
      assert.match(r.atHead, /cyan mode/, "on the summary at the head");
      assert.match(r.head, /Earlier work complete/);
    }
    assert.equal(chat.archive.getChain(chat.id).meta.loopPrefix.layout, 3);
  });
});

// (fails before: yes — as above)
test("a settings edit on an older chat moves its briefing once, with no unexplained prompt changes", async () => {
  /** @type {ReturnType<typeof read>[]} */
  const rows = [];
  await wireChat({ answer: (body) => (rows.push(read(body)), twoRounds(body)) }, async (chat) => {
    seed(chat, "When reading files use cyan mode for all exports.");
    await chat.send("read a.txt");
    asLayout2(chat);
    const before = rows.length;
    await chat.send("change the tools", { settingsPatch: { loop: { tools: { bash: false } } }, sendAsIs: true });
    for (const r of rows.slice(before)) {
      assert.equal(r.inSystem, "");
      assert.match(r.atHead, /cyan mode/);
    }
    const check = ticks(chat).at(-2).promptChecks[0];
    assert.ok(check.changes.every((/** @type {any} */ c) => c.event === "update" || c.event === "settings"), JSON.stringify(check.changes));
    assert.equal(check.unexplained, 0, JSON.stringify(check.changes));
  });
});
