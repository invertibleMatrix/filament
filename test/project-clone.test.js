// @ts-check
// A clone a chat's work was half put into, and that is not there as it is gone on with (app/project-clone.js): waited
// for, but not for ever.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClones, putIn } from "../src/app/project-clone.js";
import { scratchDir } from "./helpers/scratch.js";

const HOUR = 60 * 60_000;

/** The project's arrival into a clone in `folder`, which git reads or not; `begun`: its files were begun to be put there. @param {string} folder @param {boolean} begun */
function half(folder, begun) {
  const root = { key: "project", at: folder, final: folder, kind: "project", ...(begun ? { begun: { at: 0, was: "a" } } : {}) };
  const arrival = { folder, roots: [root], clone: { folder, main: folder, by: { project: "in" }, names: {} } };
  const its = { clock: 1000, read: false, root: /** @type {any} */ (root) };
  const clones = createClones(/** @type {any} */ ({
    dataDir: folder, atWork: () => "", now: () => its.clock,
    arrivals: { turned: (/** @type {string} */ _, /** @type {(a: any) => void} */ change) => (change(arrival), arrival) },
    copiers: { folderOf: () => folder },
    git: { cloneAt: async () => (its.read ? { folder } : null), takeWork: async () => Promise.reject(new Error("it goes on")) },
  }));
  return { its, put: () => clones.put("t", { from: "Laptop" }).then(() => "", (e) => e.code ?? e.message) };
}

test("a clone the chat's work was half put into is waited for while its drive or its git is away, an hour at most each time", async () => {
  const dir = scratchDir("project-clone");
  mkdirSync(join(dir, "Unread", ".git"), { recursive: true });
  for (const folder of [join(dir, "not there", "Game"), join(dir, "Unread")]) {
    const { its, put } = half(folder, true);
    assert.equal(await put(), "AWAY");
    its.clock += HOUR - 1;
    assert.equal(await put(), "AWAY");
    its.read = true;
    assert.equal(await put(), "it goes on");
    its.read = false;
    its.clock += HOUR;
    assert.equal(await put(), "AWAY", "counted anew");
    its.clock += HOUR;
    assert.deepEqual([await put(), its.root.begun.was], ["GONE", "a"]);
  }
});

test("one that nothing was put into yet, or whose folder alone is gone, is not waited for", async () => {
  const dir = scratchDir("project-clone-gone");
  mkdirSync(join(dir, "Unread", ".git"), { recursive: true });
  assert.equal(await half(join(dir, "not there", "Game"), false).put(), "GONE");
  assert.equal(await half(join(dir, "Unread"), false).put(), "GONE");
  assert.equal(await half(join(dir, "Game"), true).put(), "GONE");
});

// (fails before: yes — nothing at where it came from was read as there already, and it stayed under another name)
test("a file from another drive that a stop left whole beside its place has its name as it is gone on with, and none that stands is touched", async () => {
  const dir = scratchDir("clone-put");
  const [from, to] = [join(dir, "from"), join(dir, "to")];
  for (const d of [from, join(to, "art")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(to, "art", "big.bin.filament-tmp"), "whole");
  writeFileSync(join(to, "theirs.txt"), "the person's");
  writeFileSync(join(to, "theirs.txt.filament-tmp"), "older");
  writeFileSync(join(from, "waits.txt"), "waits");
  assert.deepEqual(await putIn(from, to, ["art/big.bin", "theirs.txt", "waits.txt", "gone.txt"]), []);
  assert.deepEqual(["art/big.bin", "theirs.txt", "waits.txt"].map((p) => readFileSync(join(to, p), "utf8")), ["whole", "the person's", "waits"]);
  assert.deepEqual([existsSync(join(to, "gone.txt")), existsSync(join(to, "art", "big.bin.filament-tmp"))], [false, false]);
});
