// @ts-check
// A text of ASCII alone is weighed from its characters' codes (core/tokens.js `asciiWeight`): the runs the class
// expression finds, costed as before and summed in the same order, to the last bit — the expressions were most of a
// long chat's first composition after a start (the owner's chats of 12-10: 3–10 s before the first turn of each chat
// after a restart). A long composition lets the server in between its turns (core/breather.js).
// (fails before: the speed is the change; the equality pins that nothing a count says moved)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { textWeight, estimateTokens } from "../src/core/tokens.js";
import { compose } from "../src/app/sessions/compose.js";
import { resolveSettings } from "../src/services/session-settings.js";

// The weight as the class expression gives it, transcribed from core/tokens.js before the ASCII path: the reference
// every text's weight must equal.
const CLASSES = /(\p{Script=Han}+|\p{Script=Hiragana}+|\p{Script=Katakana}+|\p{Script=Hangul}+|[\p{L}\p{M}]+|\p{Nd}+|[^\s\p{L}\p{M}\p{Nd}]+|\s+)/gu;
const isCjk = (/** @type {string} */ s) => /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u.test(s);
/** @param {string} t */
const runCost = (t) => {
  const len = t.length;
  if (/\s/u.test(t[0])) return len <= 2 ? 0 : len / 4;
  if (isCjk(t)) return len / (t.charCodeAt(0) >= 0xd800 ? 2 : 1);
  if (/\p{Nd}/u.test(t)) return Math.max(1, len / 3);
  if (/^[\p{L}\p{M}]/u.test(t)) return len <= 4 ? 1 : len <= 8 ? 1.5 : Math.max(2, len / 3.5);
  return Math.max(1, len / 1.5);
};
/** @param {string} s */
const reference = (s) => {
  let n = 0;
  CLASSES.lastIndex = 0;
  for (let m = CLASSES.exec(s); m; m = CLASSES.exec(s)) n += runCost(m[1]);
  return n;
};

/** A seeded generator, so a failure reproduces. @param {number} seed */
const rng = (seed) => () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);

test("every ASCII text weighs what the class expression weighs it, to the last bit: each code, runs of each class and length", () => {
  // Each of the 128 codes alone, and in runs of every length the costs change at.
  for (let c = 0; c < 128; c++)
    for (const len of [1, 2, 3, 4, 5, 8, 9, 10, 37]) {
      const s = String.fromCharCode(c).repeat(len);
      assert.equal(textWeight(s), reference(s), `code ${c} × ${len}`);
    }
  // Random texts over every ASCII code, weighted toward letters, digits, spaces and the symbols code is full of.
  const next = rng(7);
  const alphabet = [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789      \n\n\t{}()[];:.,=+-*/\"'`_<>|&!?#$%@\\^~\r\v\f"].concat(Array.from({ length: 32 }, (_, c) => String.fromCharCode(c)), ["\x7f"]);
  for (let k = 0; k < 3000; k++) {
    let s = "";
    const len = Math.floor(next() * 400);
    for (let i = 0; i < len; i++) s += alphabet[Math.floor(next() * alphabet.length)];
    assert.equal(textWeight(s), reference(s), JSON.stringify(s));
  }
  assert.equal(textWeight(""), 0);
});

test("the project's own sources weigh as before, ASCII ones and those with other scripts alike", () => {
  let texts = 0;
  let unicode = 0;
  for (const dir of ["src/core", "src/app/sessions", "docs"]) {
    for (const f of readdirSync(dir)) {
      if (!/\.(js|md)$/.test(f)) continue;
      const s = readFileSync(join(dir, f), "utf8");
      if (/[^\x00-\x7f]/.test(s)) unicode++;
      assert.equal(textWeight(s), reference(s), f);
      assert.equal(estimateTokens(s), Math.ceil(reference(s)), f);
      texts++;
    }
  }
  assert.ok(texts > 20 && unicode > 0, `${texts} texts, ${unicode} past ASCII`);
});

test("a long composition lets the server in between its turns: a timer runs while it composes", async () => {
  const long = (/** @type {string} */ s) => `${s} `.repeat(400);
  const turns = Array.from({ length: 60 }, (_, i) => ({
    turnId: 100 + i,
    n: i + 1,
    user: { role: "user", content: [{ type: "text", text: `turn ${i + 1}: ${long("look")}` }] },
    work: Array.from({ length: 80 }, (_, j) => [
      { role: "assistant", content: [{ type: "text", text: `step ${j}` }, { type: "tool_use", id: `t${i}_${j}`, name: "read", input: { path: `f${j}.txt` } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}_${j}`, content: long(`contents ${i} ${j}`) }] },
    ]).flat(),
    final: { role: "assistant", content: [{ type: "text", text: `turn ${i + 1} done` }] },
    meta: {},
  }));
  let ticks = 0;
  const timer = setInterval(() => ticks++, 1);
  const began = Date.now();
  try {
    await compose({ turns, settings: resolveSettings({ session: {} }).effective, newUser: { role: "user", content: "next" }, model: "m", window: 50_000_000, agentHolds: true });
  } finally {
    clearInterval(timer);
  }
  const took = Date.now() - began;
  assert.ok(took > 60, `the composition is long enough to need a pause (${took} ms)`);
  assert.ok(ticks >= 2, `the timer ran ${ticks} times in ${took} ms of composing`);
});
