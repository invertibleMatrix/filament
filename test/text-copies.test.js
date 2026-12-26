// @ts-check
// The copies of what files held as agents saw them (adapters/tools/text-copies.js): once for every agent, packed, and
// bounded for all of them together.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedSightings, createSightingsKeeper, sightFile } from "../src/adapters/tools/hands.js";
import { createTextCopies, textCopies } from "../src/adapters/tools/text-copies.js";
import { removeDirs, until } from "./helpers/wait.js";

test("a copy is kept once, packed off the thread, and read back as it was; the least recently used goes past the bound", async () => {
  const c = createTextCopies({ most: 30_000 });
  const text = "a line of code — with a dash\n".repeat(700), bytes = Buffer.from(text);
  const key = c.keep("s1", bytes);
  assert.equal(c.keep("s1", Buffer.from(text)), key);
  assert.deepEqual([c.memory().copies, c.text(key)], [1, text]);
  await until(() => c.memory().bytes < 2_000, "packed");
  assert.equal(c.text(key), text);
  const small = c.keep("s2", Buffer.from("short ".repeat(166)));
  c.text(key);
  // Bytes that pack no smaller stay as they are.
  const loud = Buffer.from(Array.from({ length: 29_000 }, (_, i) => String.fromCharCode(33 + ((i * 7919 + i * i) % 90))).join(""));
  const big = c.keep("s3", loud);
  assert.deepEqual([c.text(small), c.text(key), c.text(big)], [null, text, loud.toString()], "the one used longest ago went");
  assert.deepEqual([c.text(null), c.text("none")], [null, null]);
});

test("many agents that saw the same files hold one copy of each, and each is told its own change", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fil-copies-"));
  try {
    const keeper = createSightingsKeeper(), files = Array.from({ length: 6 }, (_, i) => join(dir, `f${i}.txt`));
    files.forEach((f, i) => writeFileSync(f, `file ${i} — ${"word ".repeat(4000)}\n`));
    const before = textCopies.memory().copies;
    const seen = Array.from({ length: 20 }, (_, i) => keeper(`chat\nagent ${i}`));
    for (const s of seen) for (const f of files) await sightFile(s, f);
    assert.equal(textCopies.memory().copies - before, 6);
    writeFileSync(files[2], "another now\n");
    for (const s of [seen[0], seen[19]]) assert.deepEqual((await changedSightings(s)).map((x) => [x.abs, x.was?.slice(0, 8), x.now]), [[files[2], "file 2 —", "another now\n"]]);
  } finally {
    await removeDirs(dir);
  }
});
