// @ts-check
// A key typed in the message box costs the same in a long chat as in a new one (the performance pass of 11-29): it
// writes no height (the box takes its words' own), paints the live figures again only where the typed estimate moved —
// the draft's own readers hear every change of it — and counts the chat's finished turns once per read of them.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stubDocument } from "./helpers/dom-stub.js";
import { createComposer } from "../src/ui/harness/composer/composer.js";
import { fmt } from "../src/ui/lib/format.js";

const g = /** @type {any} */ (globalThis);
/** @type {ReturnType<typeof stubDocument>} */
let doc;
beforeEach(() => {
  doc = stubDocument();
  /** @type {Map<string, string>} */
  const kept = new Map();
  g.localStorage = { getItem: (/** @type {string} */ k) => kept.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => kept.set(k, v), removeItem: (/** @type {string} */ k) => kept.delete(k) };
});
afterEach(() => {
  delete g.localStorage;
  doc.restore();
});

/** The composer on the stub document over `chat`, its live and draft callbacks counted. @param {any} chat */
function box(chat) {
  const host = /** @type {any} */ (doc.document.createElement("div"));
  const heard = { live: 0, draft: 0 };
  const c = createComposer(host, { onSend: () => true, onStop: () => {}, getChat: () => chat, onLive: () => void heard.live++, onDraft: () => void heard.draft++ });
  const ta = host.querySelector(".composer-input");
  /** The words typed one key at a time, each key's input heard as the box's. @param {string} words */
  const type = (words) => {
    for (const ch of words) {
      ta.value += ch;
      ta.dispatch("input", {});
    }
  };
  return { c, ta, heard, type };
}

// (fails before: yes — every key wrote the box's height 0, read its scrollHeight back and wrote it again: a layout of
// the page forced at each key)
test("a key writes no height on the box: it takes its words' own, up to its max-height", () => {
  const { ta, type } = box({ chainId: "c1", turns: [] });
  type("hello there");
  assert.equal(ta.style.height || "", "");
  const aqua = readFileSync(new URL("../src/ui/harness/aqua.css", import.meta.url), "utf8");
  assert.match(aqua, /\.composer-shell \.composer-input \{ min-height: 46px; padding: 1px 4px 2px;/, "the 2px the measure gave, as padding");
});

// (fails before: yes — each key set the estimate again and the page painted every live figure, the same figure)
test("a key whose estimate stands paints no live figure, and still tells the draft's readers", () => {
  const { heard, type } = box({ chainId: "c1", turns: [] });
  const keys = "a long message, typed one key at a time";
  type(keys);
  assert.ok(heard.live > 0 && heard.live < keys.length / 2, `the figures painted where the estimate moved alone (${heard.live} of ${keys.length})`);
  assert.equal(heard.live + heard.draft, keys.length, "every key heard once by the draft's readers");
});

// (fails before: no — the count was whole at every key; this holds the kept count to the whole one as the chat moves)
test("the typed estimate counts every turn's words and the draft's, as the chat's turns move", () => {
  const turns = [
    { userText: "abcd".repeat(50), blocks: [{ text: "efgh".repeat(100) }] },
    { userText: "ij".repeat(80), blocks: [{ text: "kl".repeat(300) }, { text: "" }] },
  ];
  const chat = { chainId: "c1", turns };
  const { c, type } = box(chat);
  const whole = () => chat.turns.reduce((n, t) => n + t.userText.length + t.blocks.reduce((m, b) => m + b.text.length, 0), 0);
  type("x".repeat(40));
  assert.equal(c.live().estimate, fmt.tokens(whole() + 40));
  // The newest turn's words grow as it streams; a turn added; a read that makes the list anew.
  turns[1].blocks[1].text = "m".repeat(400);
  type("y");
  assert.equal(c.live().estimate, fmt.tokens(whole() + 41), "the newest turn as it grows");
  turns.push({ userText: "n".repeat(120), blocks: [{ text: "o".repeat(500) }] });
  type("z");
  assert.equal(c.live().estimate, fmt.tokens(whole() + 42), "a turn added");
  chat.turns = turns.map((t) => ({ ...t, blocks: [{ text: "p".repeat(90) }] }));
  type("w");
  assert.equal(c.live().estimate, fmt.tokens(whole() + 43), "the turns read anew");
});
