// @ts-check
// A project and a clone of it whose gits write a text's line ends differently, as a PC's and a Mac's do: each has every
// file as its own git writes it, there, home and brought back, and none reads as changed for its line ends alone.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { commit, git, put, standing, startCloned, textOf } from "./helpers/clones.js";

describe("a chat between two machines whose gits write line ends differently", () => {
  /** @type {Awaited<ReturnType<typeof startCloned>>} */
  let they;
  before(async () => void (they = await startCloned("chat-clone-ends")));
  after(() => they?.stop());

  /** …the clone's with CRLF. */
  const both = async () => {
    const w = await they.both();
    git(w.there, "config", "core.autocrlf", "true");
    for (const n of readdirSync(w.there)) if (n !== ".git") removeTreeSync(join(w.there, n));
    git(w.there, "checkout", "-q", ".");
    assert.equal(textOf(w.there, "old.txt"), "old\r\n");
    return w;
  };
  /** @param {string} folder @param {string[]} paths */
  const texts = (folder, ...paths) => paths.map((p) => textOf(folder, p));
  /** …of git's, whose words are the same on both. @param {string} f */
  const stands = (f) => standing(f).slice(0, 4).map((s) => s.replaceAll("\r", ""));

  test("there and home, and there again", async () => {
    const w = await both();
    put(w.here, { "art/logo.bin": "\0\n\r\n", "art/new.txt": "a\nnew one\n" });
    await they.moved(they.two, w.id);
    assert.deepEqual(texts(w.there, "src/crab.txt", "src/claw.txt", "new.txt", "art/new.txt", "art/logo.bin"), ["a changed crab\r\n", "a claw\r\n", "of nobody's\r\n", "a\r\nnew one\r\n", "\0\n\r\n"]);
    assert.deepEqual(stands(w.there), stands(w.here));

    commit(w.there, { "tide.txt": "a tide\r\n" }, "tide");
    put(w.there, { "old.txt": "old\r\nolder\r\n", "notes 2.txt": "two\r\nlines\r\n", "art/logo.bin": "\0\r\n\r\n" });
    await they.moved(they.home, w.id);
    assert.deepEqual(texts(w.here, "tide.txt", "old.txt", "notes 2.txt", "art/logo.bin", "new.txt", "src/crab.txt"), ["a tide\n", "old\nolder\n", "two\nlines\n", "\0\r\n\r\n", "of nobody's\n", "a changed crab\n"]);
    assert.deepEqual(stands(w.here), stands(w.there));

    put(w.here, { "notes 2.txt": "two\nlines\nand one\n" });
    await they.moved(they.two, w.id);
    assert.deepEqual(texts(w.there, "notes 2.txt", "new.txt", "old.txt"), ["two\r\nlines\r\nand one\r\n", "of nobody's\r\n", "old\r\nolder\r\n"]);
    assert.deepEqual(stands(w.there), stands(w.here));
  });

  test("one that may only be read, one that is no text, and words of the project's that come along", async () => {
    const w = await both();
    put(w.here, { ".gitattributes": "*.raw -text\n*.png text\n", "far/as it is.raw": "a\nb\n", "locked.txt": "one\ntwo\n", "art/crab.png": "\0PNG\n\r\n" });
    chmodSync(join(w.here, "locked.txt"), 0o444);
    await they.moved(they.two, w.id);
    assert.deepEqual(texts(w.there, "locked.txt", "far/as it is.raw", "art/crab.png"), ["one\r\ntwo\r\n", "a\nb\n", "\0PNG\n\r\n"]);

    put(w.there, { ".gitattributes": "*.raw -text\r\n*.png text\r\n*.log2 -text\r\n", "far/later.log2": "a\r\nb\r\n", "locked too.txt": "one\r\ntwo\r\n", "art/claw.png": "\0PNG\r\n" });
    chmodSync(join(w.there, "locked too.txt"), 0o444);
    await they.moved(they.home, w.id);
    assert.deepEqual(texts(w.here, "locked.txt", "locked too.txt", "far/later.log2", "art/claw.png"), ["one\ntwo\n", "one\ntwo\n", "a\r\nb\r\n", "\0PNG\r\n"]);
  });

  test("git begun there in a project that has none here: home again, with it", async () => {
    const here = join(they.dir, "plain", "Reef");
    put(here, { "reef.txt": "a reef\n" });
    const id = await they.chatIn(they.two.here, here);
    const { done } = await they.moved(they.two, id);
    const there = done.sheet.there.folder;
    git(there, "init", "-q", "-b", "main");
    // Another word than this machine's git has, whatever that is.
    git(there, "config", "core.eol", "crlf");
    git(there, "config", "core.autocrlf", "input");
    commit(there, { "fish.txt": "a fish\n" }, "first");
    put(there, { "later.txt": "later\n" });
    await they.moved(they.home, id);
    assert.deepEqual([texts(here, "reef.txt", "fish.txt", "later.txt"), git(here, "rev-parse", "HEAD")], [["a reef\n", "a fish\n", "later\n"], git(there, "rev-parse", "HEAD")]);
  });

  test("brought back: what changed there comes as this machine's git writes it, once, and is taken back whole", async () => {
    const w = await both();
    const { transfer, done } = await they.moved(they.two, w.id);
    const at = done.sheet.there.folder;
    commit(at, { "tide.txt": "a tide\r\n" }, "tide");
    put(at, { "old.txt": "old\r\nolder\r\n", "notes 2.txt": "two\r\nlines\r\n" });
    put(w.here, { "old.txt": "older\nold\n" }); // both changed it, at two ends
    const was = stands(w.here);
    const first = await they.brought(transfer);
    assert.deepEqual([first.now.state, first.now.error, first.now.sheet.plan.plain, first.now.sheet.plan.open], ["asked", null, { new: 2 }, { merge: 1 }]);
    await first.press();
    assert.deepEqual(texts(w.here, "tide.txt", "notes 2.txt", "old.txt"), ["a tide\n", "two\nlines\n", "older\nold\nolder\n"]);
    const again = await they.brought(transfer);
    assert.deepEqual([again.now.sheet.plan.plain, again.now.sheet.plan.open], [{}, {}], "nothing more changed there");
    await again.cancel();
    await first.undo();
    assert.deepEqual([stands(w.here), existsSync(join(w.here, "tide.txt"))], [was, false]);
  });
});
