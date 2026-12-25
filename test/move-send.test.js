// A project's copy from one side to the other (services/move): what arrives is what was there, byte for byte, whatever
// was cut on the way, and only what is lacking is sent again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import { UNIT_BYTES } from "../src/core/move-wire.js";
import { removeFileSync, removeTreeSync } from "../src/files/remove-tree.js";
import { createLanding } from "../src/services/move/landing.js";
import { copy } from "../src/services/move/pump.js";
import { endOf, landingCalls, sourceCalls } from "../src/services/move/sides.js";
import { createSource } from "../src/services/move/source.js";
import { scratchDir } from "./helpers/scratch.js";

/** Every file, folder and link under a folder, with a file's hash. @param {string} root */
function treeOf(root) {
  /** @type {Record<string, string>} */
  const out = {};
  const walk = (/** @type {string} */ rel) => {
    for (const n of readdirSync(join(root, rel))) {
      const p = rel ? `${rel}/${n}` : n;
      const st = lstatSync(join(root, p));
      if (st.isSymbolicLink()) out[p] = `-> ${readlinkSync(join(root, p)).replaceAll("\\", "/")}`;
      else if (st.isDirectory()) (out[p] = "folder"), walk(p);
      else out[p] = createHash("sha256").update(readFileSync(join(root, p))).digest("hex");
    }
  };
  walk("");
  return out;
}
/** @param {string} root @param {Record<string, string | Uint8Array>} files */
function put(root, files) {
  for (const [p, b] of Object.entries(files)) {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), b);
  }
}

/**
 * Both sides of a copy in this process. `wrap` stands between the pump and a side, as the wire does.
 * @param {import("node:test").TestContext} t
 * @param {{ wrapLanding?: (end: any) => any, wrapSource?: (end: any) => any, bootedAt?: number }} [o]
 */
async function bench(t, o = {}) {
  const dir = scratchDir("move-send");
  const [from, to] = [join(dir, "from"), join(dir, "to")];
  mkdirSync(from, { recursive: true });
  /** @type {{ close: () => Promise<void> }[]} */
  let open = [];
  const close = async () => {
    for (const s of open) await s.close();
    open = [];
  };
  t.after(close);
  return {
    dir,
    from,
    to,
    close,
    /** One copy with both sides opened anew, as after a restart of both. @param {{ wrapLanding?: (end: any) => any, wrapSource?: (end: any) => any, bootedAt?: number, take?: string[], leave?: string[], lend?: string[], passes?: number, signal?: AbortSignal, pace?: () => number, onProgress?: (p: any) => void }} [now] */
    async copy(now = {}) {
      await close();
      const source = createSource({ file: join(dir, "source.sqlite") });
      const landing = createLanding({ file: join(dir, "landing.sqlite"), ...((now.bootedAt ?? o.bootedAt) ? { bootedAt: now.bootedAt ?? o.bootedAt } : {}) });
      open = [source, landing];
      landing.open({ project: { at: to, final: to, ...(now.lend ? { lend: now.lend } : {}) } });
      const { calls } = sourceCalls(source, { roots: [{ key: "project", path: from }], take: now.take, leave: now.leave });
      /** @type {Record<string, number>} */
      const asked = {};
      const counted = (/** @type {any} */ end) => (/** @type {any} */ head, /** @type {any} */ body) => ((asked[head.op] = (asked[head.op] || 0) + 1), end(head, body));
      const [s, l] = [endOf(calls), endOf(landingCalls(landing).calls)];
      const out = await copy({
        source: counted((now.wrapSource ?? o.wrapSource ?? ((/** @type {any} */ e) => e))(s)),
        landing: counted((now.wrapLanding ?? o.wrapLanding ?? ((/** @type {any} */ e) => e))(l)),
        signal: now.signal ?? new AbortController().signal,
        ...(now.passes ? { passes: now.passes } : {}),
        ...(now.pace ? { pace: now.pace } : {}),
        ...(now.onProgress ? { onProgress: now.onProgress } : {}),
      });
      return { ...out, asked };
    },
  };
}
/** A small project: nested folders, an empty one, an empty file, a file of several blocks, names of other scripts. */
const project = () => ({
  "README.md": "# hello\n".repeat(200),
  "src/main.c": "int main(void) { return 0; }\n",
  "src/deep/er/still/x.txt": "x",
  "empty.txt": "",
  "Ünïcødé/日本語 ファイル.txt": "names",
  "big.bin": randomBytes(3 * UNIT_BYTES + 12_345),
  "exact.bin": randomBytes(2 * UNIT_BYTES),
  "edge.bin": randomBytes(UNIT_BYTES),
  "flat.bin": Buffer.alloc(2 * UNIT_BYTES + 1, 7),
});

test("a project arrives as it is: files, empty folders, a large file's every block", async (t) => {
  const b = await bench(t);
  put(b.from, project());
  mkdirSync(join(b.from, "nothing/in/here"), { recursive: true });
  const old = new Date("2021-03-04T05:06:07Z");
  utimesSync(join(b.from, "src/main.c"), old, old);
  /** @type {any[]} */
  const said = [];
  const out = await b.copy({ onProgress: (p) => said.push(p) });
  assert.equal(out.settled, true);
  assert.equal(out.passes, 1);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
  assert.equal(statSync(join(b.to, "src/main.c")).mtimeMs, old.getTime(), "a file keeps when it was changed");
  assert.equal(out.files, 9);
  assert.ok(out.sentBytes < out.bytes, "what presses well goes pressed");
  assert.deepEqual([...new Set(said.map((p) => p.phase))], ["look", "list", "send", "check"]);
});

test("a second copy sends only what changed, and takes away what is gone", async (t) => {
  const b = await bench(t);
  put(b.from, project());
  await b.copy();
  put(b.from, { "src/main.c": "int main(void) { return 1; }\n", "src/new.c": "new", "turned": "a file that was a folder" });
  rmSync(join(b.from, "README.md"));
  removeTreeSync(join(b.from, "src/deep"));
  // One block of a large file changed: that block alone goes.
  const big = readFileSync(join(b.from, "big.bin"));
  big[UNIT_BYTES + 5] ^= 1;
  writeFileSync(join(b.from, "big.bin"), big);
  const out = await b.copy();
  assert.equal(out.settled, true);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
  assert.ok(out.sentBytes < 1.2 * UNIT_BYTES, `one block and three small files, not ${out.sentBytes} bytes`);
  // A file that becomes a folder, and a folder that becomes a file.
  rmSync(join(b.from, "turned"));
  put(b.from, { "turned/inside.txt": "now a folder" });
  removeTreeSync(join(b.from, "src"));
  put(b.from, { src: "now a file" });
  assert.equal((await b.copy()).settled, true);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
  // Nothing changed: nothing goes.
  const none = await b.copy();
  assert.equal(none.files, 0);
  assert.equal(none.asked.unit ?? 0, 0);
});

test("a name that changes its case alone arrives so", async (t) => {
  const b = await bench(t);
  put(b.from, { "Readme.md": "one", "Dir/a.txt": "a" });
  await b.copy();
  renameSync(join(b.from, "Readme.md"), join(b.from, "README.md"));
  renameSync(join(b.from, "Dir"), join(b.from, "dir"));
  assert.equal((await b.copy()).settled, true);
  assert.deepEqual(Object.keys(treeOf(b.to)).sort(), ["README.md", "dir", "dir/a.txt"]);
});

test("a copy cut at any call goes on from what is there", async (t) => {
  const b = await bench(t);
  /** @type {Record<string, string>} */
  const many = {};
  for (let i = 0; i < 3000; i++) many[`many/${i % 40}/${i}.txt`] = `file ${i}\n`.repeat(1 + (i % 50));
  put(b.from, { ...project(), ...many });
  // The link ends after so many calls there, a little later each time; both sides are opened anew after it.
  let sent = 0;
  let cuts = 0;
  for (let after = 3; ; after += 5) {
    let n = 0;
    try {
      const out = await b.copy({
        pace: () => 3,
        wrapLanding: (end) => async (/** @type {any} */ head, /** @type {any} */ body) => {
          if (++n > after) throw new Error("the link was cut");
          const a = await end(head, body);
          if (head.op === "put") sent += body?.length ?? 0;
          // Every fourth answer is lost after its work was done there.
          if (n === after && after % 4 === 0) throw new Error("the answer was lost");
          return a;
        },
      });
      assert.equal(out.settled, true);
      break;
    } catch (e) {
      assert.match(String(e), /cut|lost/);
      cuts++;
    }
  }
  assert.ok(cuts >= 4, `${cuts} cuts`);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
  const all = Object.values(project()).reduce((n, x) => n + x.length, 0);
  assert.ok(sent < 2 * all, `what was there was not sent again (${sent} of ${all})`);
});

test("a file that changes as it is copied is read again, and one that never stops is named", async (t) => {
  const b = await bench(t);
  put(b.from, { ...project(), "log.txt": "first" });
  let writes = 0;
  const writer = (/** @type {number} */ most) => (/** @type {any} */ end) => async (/** @type {any} */ head, /** @type {any} */ body) => {
    // Between the look at the folder and the read of its files.
    if (head.op === "unit" && head.paths?.includes("project/log.txt") && writes < most) writeFileSync(join(b.from, "log.txt"), `line ${++writes}`.padEnd(20 + writes));
    return end(head, body);
  };
  const out = await b.copy({ wrapSource: writer(2) });
  assert.equal(out.settled, true);
  assert.equal(out.passes, 3);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
  writes = 0;
  writeFileSync(join(b.from, "log.txt"), "again");
  const never = await b.copy({ wrapSource: writer(1000), passes: 3 });
  assert.equal(never.settled, false);
  assert.deepEqual(never.moving, ["project/log.txt"]);
});

test("bytes that came wrong are sent again, that unit alone, and never kept", async (t) => {
  const b = await bench(t);
  put(b.from, project());
  let puts = 0;
  let spoiled = 0;
  const spoil = (/** @type {(head: any) => boolean} */ when) => (/** @type {any} */ end) => (/** @type {any} */ head, /** @type {any} */ body) => {
    if (head.op !== "put") return end(head, body);
    puts++;
    if (body?.length && !head.z && when(head)) {
      spoiled++;
      body = Buffer.from(body);
      body[body.length - 1] ^= 1;
    }
    return end(head, body);
  };
  const out = await b.copy({ wrapLanding: spoil((h) => h.path === "project/big.bin" && h.i === 1 && spoiled === 0) });
  assert.equal(out.settled, true);
  assert.equal(spoiled, 1);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
  const first = puts;
  // One that comes wrong every time ends the copy, in words, and the file is not taken for whole.
  put(b.from, { "big.bin": randomBytes(3 * UNIT_BYTES) });
  await assert.rejects(b.copy({ wrapLanding: spoil((h) => h.path === "project/big.bin" && h.i === 0) }), (/** @type {any} */ e) => e.code === "HASH");
  assert.ok(puts - first < 10);
  assert.equal((await b.copy()).settled, true);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
});

test("a part sent again while the drive still writes it, or once it is there, is written once", async (t) => {
  const b = await bench(t);
  put(b.from, { "a.txt": "a", "b.txt": "b", "big.bin": randomBytes(UNIT_BYTES * 2 + 77) });
  const kinds = new Set();
  await b.copy({
    wrapLanding: (end) => async (/** @type {any} */ head, /** @type {any} */ body) => {
      if (!["put", "whole"].includes(head.op)) return end(head, body);
      kinds.add(head.kind ?? head.op);
      // The same request, by a machine whose answer did not come in time; were its bytes read, they would be refused.
      const other = body && Buffer.alloc(body.length, 7);
      const [first, second] = await Promise.all([end(head, body), end(head, other)]);
      assert.deepEqual([second.head, first.head.failed], [first.head, []]);
      const inode = () => ["a.txt", "b.txt", "big.bin"].map((n) => lstatSync(join(b.to, n), { bigint: true, throwIfNoEntry: false })?.ino);
      // What stands is written no more; another part of the copy may land meanwhile.
      const had = inode();
      assert.deepEqual((await end(head, other)).head, first.head);
      const now = inode();
      assert.deepEqual(had.map((ino, i) => ino && now[i]), had);
      return first;
    },
  });
  assert.deepEqual([...kinds].sort(), ["block", "pack", "whole"]);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
});

test("a large file taken away in the middle of its copy arrives whole all the same, never with a hole in it", async (t) => {
  for (const [at, n] of /** @type {const} */ ([["whole", 1], ["block", 1], ["block", 2], ["block", 3], ["block", 4], ["block", 5]])) {
    const b = await bench(t);
    put(b.from, { "big.bin": randomBytes(UNIT_BYTES * 5 + 77) });
    let left = n;
    const { settled } = await b.copy({
      wrapLanding: (end) => async (/** @type {any} */ head, /** @type {any} */ body) => {
        if (at === "whole" && head.op === "whole" && left-- === n) removeFileSync(join(b.to, "big.bin"));
        const said = await end(head, body);
        if (at === "block" && head.kind === "block" && --left === 0) removeFileSync(join(b.to, "big.bin"));
        return said;
      },
    });
    assert.deepEqual([settled, treeOf(b.to)], [true, treeOf(b.from)], `${at} ${n}`);
  }
});

test("after the machine went off, what the journal says is there is read again", async (t) => {
  const b = await bench(t, { bootedAt: 1_000_000_000 });
  put(b.from, project());
  await b.copy();
  // What a power cut leaves: a file's name and size there, its bytes not.
  const lose = (/** @type {string} */ p, at = 0) => {
    const st = statSync(join(b.to, p));
    const bytes = readFileSync(join(b.to, p));
    bytes.fill(0, at, Math.min(bytes.length, at + 4096));
    writeFileSync(join(b.to, p), bytes);
    utimesSync(join(b.to, p), st.atime, st.mtime);
  };
  lose("README.md");
  lose("big.bin", 2 * UNIT_BYTES);
  const same = await b.copy();
  assert.equal(same.files, 0, "the same start of the machine: its journal is believed");
  const out = await b.copy({ bootedAt: 2_000_000_000 });
  assert.equal(out.files, 2);
  assert.ok(out.sentBytes < 1.1 * UNIT_BYTES, `the one block lost, not the file (${out.sentBytes})`);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
});

test("what a guard takes away as it lands is sent once more, then named", async (t) => {
  const b = await bench(t);
  put(b.from, project());
  let left = 1;
  const guard = (/** @type {any} */ end) => async (/** @type {any} */ head, /** @type {any} */ body) => {
    if (head.op === "finish" && !head.at && left-- > 0) rmSync(join(b.to, "src/main.c"));
    return end(head, body);
  };
  assert.equal((await b.copy({ wrapLanding: guard })).settled, true);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
  left = 100;
  put(b.from, { "src/main.c": "int main(void) { return 2; }\n" });
  await assert.rejects(b.copy({ wrapLanding: guard }), (/** @type {any} */ e) => e.code === "LOST" && e.files[0].path === "project/src/main.c");
});

test("a folder of the same project there lends its equal files, and what differs is sent", async (t) => {
  const b = await bench(t);
  const mine = project();
  put(b.from, mine);
  const there = join(b.dir, "their-copy");
  const big = Buffer.from(mine["big.bin"]);
  big[2 * UNIT_BYTES + 9] ^= 1;
  put(there, { ...mine, "big.bin": big, "src/main.c": "int main(void) { return 9; }\n", "theirs.txt": "stays theirs" });
  chmodSync(join(there, "README.md"), 0o444);
  const before = treeOf(there);
  const out = await b.copy({ lend: [there, join(b.dir, "no-such-folder")] });
  assert.equal(out.settled, true);
  assert.ok(out.sentBytes < 1.1 * UNIT_BYTES, `one block and one small file, not ${out.sentBytes} bytes`);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
  assert.deepEqual(treeOf(there), before, "the folder that lends is left as it was");
  assert.notEqual(statSync(join(b.to, "README.md")).mode & 0o200, 0, "a lent file takes this one's marks");
  chmodSync(join(there, "README.md"), 0o644);
  // Lent, then changed here, then as it was lent again: what is there by then is this side's change, not the lent one.
  writeFileSync(join(b.from, "Ünïcødé/日本語 ファイル.txt"), "nomes");
  assert.equal((await b.copy({ lend: [there] })).settled, true);
  writeFileSync(join(b.from, "Ünïcødé/日本語 ファイル.txt"), "names");
  assert.equal((await b.copy({ lend: [there] })).settled, true);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
});

test("a full drive stops the copy in words, and the next goes on with what is left", async (t) => {
  const b = await bench(t);
  put(b.from, project());
  let room = 3;
  const full = (/** @type {any} */ end) => (/** @type {any} */ head, /** @type {any} */ body) => {
    if (head.op === "put" && room-- <= 0) throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    return end(head, body);
  };
  await assert.rejects(b.copy({ wrapLanding: full, pace: () => 1 }), (/** @type {any} */ e) => e.code === "FULL" && /make room on it/.test(e.message));
  const out = await b.copy();
  assert.equal(out.settled, true);
  assert.equal(out.asked.put, 9, "three of the twelve were there");
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
});

test("a copy stops when it is told to, and goes on later", async (t) => {
  const b = await bench(t);
  put(b.from, project());
  const stop = new AbortController();
  let n = 0;
  await assert.rejects(
    b.copy({ signal: stop.signal, wrapLanding: (end) => (/** @type {any} */ h, /** @type {any} */ x) => (h.op === "put" && ++n === 2 && stop.abort(new Error("told to stop")), end(h, x)) }),
    /told to stop/,
  );
  assert.equal((await b.copy()).settled, true);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
});

test("links inside the project arrive as links, one that leads out is named and stops the copy", async (t) => {
  const b = await bench(t);
  put(b.from, project());
  try {
    symlinkSync("src", join(b.from, "code"), "dir");
  } catch {
    symlinkSync(join(b.from, "src"), join(b.from, "code"), "junction");
  }
  assert.equal((await b.copy()).settled, true);
  assert.ok(lstatSync(join(b.to, "code")).isSymbolicLink());
  assert.equal(readFileSync(join(b.to, "code/main.c"), "utf8"), readFileSync(join(b.from, "src/main.c"), "utf8"));
  symlinkSync(join(b.dir), join(b.from, "out"), "junction");
  await assert.rejects(b.copy(), (/** @type {any} */ e) => e.code === "AMISS" && e.files[0].path === "project/out" && /links out/.test(e.files[0].why));
  assert.equal((await b.copy({ leave: ["project/out"] })).settled, true);
  assert.equal(existsSync(join(b.to, "out")), false);
});

test("a read-only file arrives read-only, and a newer one takes its place", async (t) => {
  const b = await bench(t);
  put(b.from, { "locked.txt": "one" });
  chmodSync(join(b.from, "locked.txt"), 0o444);
  await b.copy();
  assert.equal(statSync(join(b.to, "locked.txt")).mode & 0o222, 0);
  chmodSync(join(b.from, "locked.txt"), 0o644);
  writeFileSync(join(b.from, "locked.txt"), "two!");
  assert.equal((await b.copy()).settled, true);
  assert.equal(readFileSync(join(b.to, "locked.txt"), "utf8"), "two!");
  chmodSync(join(b.to, "locked.txt"), 0o644);
});

test("a copy steps back for a chat at work on either machine, and stands still while it is paused", async (t) => {
  const b = await bench(t);
  put(b.from, Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`f${i}.bin`, randomBytes(700_000)])));
  let [now, most, sent] = [0, 0, 0];
  const slow = (/** @type {any} */ end) => async (/** @type {any} */ head, /** @type {any} */ body) => {
    if (head.op !== "put") return end(head, body);
    most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, 20));
    const out = await end(head, body);
    now--;
    sent++;
    return out;
  };
  // Paused from the start: the folders are read and the lists compared, and nothing is sent.
  let paused = true;
  const under = b.copy({ wrapLanding: slow, pace: () => (paused ? 0 : 8) });
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(sent, 0);
  paused = false;
  assert.equal((await under).settled, true);
  assert.deepEqual(treeOf(b.to), treeOf(b.from));
  assert.ok(most <= 8);
  // The other machine is at work, and says so with its answers.
  put(b.from, Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`g${i}.bin`, randomBytes(700_000)])));
  const atWork = (/** @type {any} */ end) => async (/** @type {any} */ head, /** @type {any} */ body) => {
    const out = await slow(end)(head, body);
    return { ...out, head: { ...out.head, busy: true } };
  };
  most = 0;
  assert.equal((await b.copy({ wrapLanding: atWork })).settled, true);
  assert.equal(most, 3);
  // A pause given up ends at once, and in the copy's own words.
  put(b.from, { "h.bin": randomBytes(700_000) });
  const stop = new AbortController();
  setTimeout(() => stop.abort(Object.assign(new Error("the copy was stopped"), { code: "STOPPED" })), 300);
  await assert.rejects(b.copy({ pace: () => 0, signal: stop.signal }), (/** @type {any} */ e) => e.code === "STOPPED");
});

test("what will be missing there is named before what is made again, however small", async (t) => {
  const b = await bench(t);
  put(b.from, { "package.json": "{}", "node_modules/a/index.js": "x".repeat(50_000), ".env": "KEY=1\n" });
  const s = createSource({ file: join(b.dir, "named.sqlite") });
  t.after(() => s.close());
  await s.scan({ roots: [{ key: "project", path: b.from }], signal: new AbortController().signal });
  assert.deepEqual(s.summary().stays.map((/** @type {any} */ x) => [x.path, x.made]), [["project/.env", false], ["project/node_modules", true]]);
});
