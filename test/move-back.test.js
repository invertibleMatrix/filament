// What changed on the machine a project went to, brought back into the project here (services/move): what comes is what
// changed and nothing else, a file of the person's own is never lost, and all of it can be taken back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs, { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, statSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ROWS_PAGE, UNIT_BYTES } from "../src/core/move-wire.js";
import { removeFileSync, removeTreeSync } from "../src/files/remove-tree.js";
import { openKept } from "../src/services/move/kept-list.js";
import { createLanding } from "../src/services/move/landing.js";
import { copy } from "../src/services/move/pump.js";
import { endOf, landingCalls, sourceCalls } from "../src/services/move/sides.js";
import { createSource } from "../src/services/move/source.js";
import { holdFiles } from "./helpers/held-files.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

/** Every file and folder under a folder, a file by its hash. @param {string} root */
function treeOf(root) {
  /** @type {Record<string, string>} */
  const out = {};
  const walk = (/** @type {string} */ rel) => {
    for (const n of readdirSync(join(root, rel))) {
      const p = rel ? `${rel}/${n}` : n;
      if (lstatSync(join(root, p)).isDirectory()) (out[p] = "folder"), walk(p);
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
const hashed = (/** @type {string} */ text) => createHash("sha256").update(text).digest("hex");
const textOf = (/** @type {string} */ root, /** @type {string} */ p) => readFileSync(join(root, p), "utf8");

/**
 * A project here, gone to another machine (`there`) with both lists kept, and what is brought back after.
 * @param {import("node:test").TestContext} t @param {Record<string, string | Uint8Array>} files
 */
async function gone(t, files) {
  const dir = scratchDir("move-back");
  const [here, there] = [join(dir, "here"), join(dir, "there")];
  const lists = { here: join(dir, "kept", "here.sqlite"), there: join(dir, "kept", "there.sqlite") };
  /** @type {{ close: () => Promise<void> }[]} */
  let open = [];
  const close = async () => {
    for (const s of open.splice(0)) await s.close();
  };
  t.after(close);
  put(here, files);
  mkdirSync(join(here, "Empty"), { recursive: true });
  const signal = new AbortController().signal;
  {
    const source = createSource({ file: join(dir, "out.sqlite") });
    const landing = createLanding({ file: join(dir, "in.sqlite") });
    open = [source, landing];
    landing.open({ project: { at: there, final: there } });
    const [s, l] = [sourceCalls(source, { roots: [{ key: "project", path: here }] }).calls, landingCalls(landing).calls];
    assert.equal((await copy({ source: endOf(s), landing: endOf(l), signal })).settled, true);
    const facts = { other: { id: "d1", name: "Studio" }, at: 1, marks: false };
    await s.keep({ to: lists.here, facts: { ...facts, roots: { project: here } } }, null);
    await l.keep({ to: lists.there, facts: { ...facts, roots: { project: there } } }, null);
    await close();
  }
  let n = 0;
  return {
    dir,
    here,
    there,
    lists,
    close,
    /**
     * What changed there fetched beside the project here and weighed: its plan, and the calls to go on with.
     * @param {{ again?: boolean, wins?: boolean, bootedAt?: number, sliceMs?: number }} [o]  `again`: the one before,
     *   opened anew; `wins`: its chat comes back with it
     */
    async bring({ again = false, wins = false, bootedAt, sliceMs } = {}) {
      await close();
      if (!again) n++;
      const id = join(dir, `bring-${n}`);
      mkdirSync(id, { recursive: true });
      const landing = createLanding({ file: join(id, "journal.sqlite"), bootedAt, sliceMs });
      open = [landing];
      landing.open({ project: { at: join(id, "came"), final: here, lend: [here] } }, !again);
      const calls = landingCalls(landing, { roots: { project: here }, kept: lists.here, was: join(id, "was"), marks: false, wins }).calls;
      const ask = async (/** @type {string} */ op, /** @type {any} */ o = {}) => calls[op](o, null);
      const all = async (/** @type {string} */ op) => {
        while ((await ask(op)).more);
        return ask("plan");
      };
      /** @type {any} */
      let sent = null;
      /** @type {any} */
      let look = null;
      /** @type {any} */
      let s = null;
      if (!again) {
        const source = createSource({ file: join(id, "source.sqlite") });
        open.push(source);
        s = sourceCalls(source, { roots: [{ key: "project", path: there }], since: { file: lists.there, marks: false, every: wins } }).calls;
        const kept = openKept(lists.here);
        for (let after = "", start = true, rows; start || rows?.length; start = false) {
          rows = kept.brought(after, ROWS_PAGE);
          if (rows.length || start) await s.known({ start, rows: rows.map((r) => [r.path, r.kind, r.size, r.mtime, r.mode, r.target, r.sha ? Buffer.from(r.sha).toString("hex") : null]) }, null);
          after = rows.at(-1)?.path ?? "";
        }
        kept.close();
        sent = await copy({ source: endOf(s), landing: endOf(calls), signal });
        assert.equal(sent.settled, true);
        look = await s.summary({}, null);
        for (let after = ""; after != null; ) after = (await ask("weigh", { after })).after;
      }
      const page = async (/** @type {string} */ of) => (await ask("page", { of })).files.map((/** @type {any} */ f) => f.path.slice("project/".length));
      /** The chat is here again: both machines' lists are of how the project stands now. */
      const listed = async () => {
        const facts = { other: { id: "d1", name: "Studio" }, at: 2, marks: false };
        let without = /** @type {string[]} */ ([]);
        for (const [side, calls_, root] of /** @type {const} */ ([["here", calls, here], ["there", s, there]])) {
          const to = join(dir, "kept", `${side}-${n}.sqlite`);
          await calls_.keep({ to, without, over: lists[side], facts: { ...facts, roots: { project: root } } }, null);
          lists[side] = to;
          const list = openKept(to);
          without = list.facts().left ?? [];
          list.close();
        }
      };
      return { sent, look, ask, page, plan: await ask("plan"), settle: () => all("settle"), undo: () => all("undo"), listed, repositories: () => s.repositories(), was: join(id, "was") };
    },
  };
}
const project = () => ({
  "README.md": "# hello\n".repeat(200),
  "src/main.c": "int main(void) { return 0; }\n",
  "src/other.c": "int other;\n",
  "src/deep/er/x.txt": "x",
  "Assets/Hero.prefab": "prefab 1",
  "Assets/Hero.prefab.meta": "guid: 1",
  "big.bin": randomBytes(UNIT_BYTES * 2 + 77),
});

test("what changed there comes, and nothing else: new, changed, gone, and a folder with what was in it", async (t) => {
  const w = await gone(t, project());
  const big = readFileSync(join(w.there, "big.bin"));
  big[UNIT_BYTES + 5] ^= 1;
  put(w.there, { "src/main.c": "int main(void) { return 1; }\n", "src/new/one.c": "one", "big.bin": big });
  removeTreeSync(join(w.there, "src/deep"));
  // Its time alone is another: git checked it out again.
  utimesSync(join(w.there, "README.md"), 1_700_000_000, 1_700_000_000);
  // Made again there by a program, and git's own: neither is anything to bring.
  put(w.there, { "node_modules/x/index.js": "x", "package.json": "{}", ".git/HEAD": "ref: refs/heads/main\n" });
  const b = await w.bring();
  assert.deepEqual(b.plan.plain, { changed: 2, gone: 1, new: 2 });
  assert.deepEqual(b.plan.open, {});
  assert.deepEqual([await b.page("new"), await b.page("changed"), await b.page("gone")], [["package.json", "src/new/one.c"], ["big.bin", "src/main.c"], ["src/deep/er/x.txt"]]);
  // The large file's changed block alone went over, not the file.
  assert.ok(b.sent.sentBytes < UNIT_BYTES * 1.5, String(b.sent.sentBytes));
  assert.deepEqual((await b.settle()).states, { put: 5 });
  const there = treeOf(w.there);
  for (const p of Object.keys(there)) if (p.startsWith(".git") || p.startsWith("node_modules")) delete there[p];
  assert.deepEqual(treeOf(w.here), there);
  // Nothing is left to bring, and what was brought is not asked for again.
  const next = await w.bring();
  assert.deepEqual([next.plan.plain, next.plan.open, next.sent.files], [{}, {}, 0]);
  await w.close();
  // Five files and three folders are known otherwise than as they went; the list of the other machine's is what it was.
  for (const [list, n] of /** @type {const} */ ([[w.lists.here, 8], [w.lists.there, 0]])) {
    const kept = openKept(list);
    assert.equal(kept.brought("", 100).length, n);
    kept.close();
  }
});

test("a file both changed waits for the person, and nothing of this machine's is written over", async (t) => {
  const w = await gone(t, project());
  put(w.there, { "src/main.c": "theirs", "src/other.c": "theirs too", "README.md": "there", "Assets/Hero.prefab": "prefab there" });
  removeFileSync(join(w.there, "src/deep/er/x.txt"));
  put(w.here, { "src/main.c": "mine", "src/other.c": "mine too", "README.md": "there", "src/deep/er/x.txt": "mine, longer", "Assets/Hero.prefab.meta": "guid: 2", "own.txt": "my own" });
  put(w.there, { "Assets/Hero.prefab.meta": "guid: 3", "own.txt": "one of the same name" });
  const b = await w.bring();
  // README.md is the same on both already: nothing to say of it.
  assert.deepEqual([b.plan.plain, b.plan.open], [{}, { wait: 5 }]);
  assert.deepEqual(await b.page("open"), ["Assets/Hero.prefab", "own.txt", "src/deep/er/x.txt", "src/main.c", "src/other.c"]);
  const prefab = (await b.ask("page", { of: "open" })).files[0];
  assert.deepEqual([prefab.why, prefab.meta], ["changed", true]);
  await b.ask("choose", { path: "project/src/main.c", act: "take" });
  await b.ask("choose", { path: "project/src/other.c", act: "keep" });
  await b.ask("choose", { path: "project/Assets/Hero.prefab", act: "take" });
  const out = await b.settle();
  assert.deepEqual([out.states, out.left], [{ put: 3, wait: 2 }, []]);
  assert.deepEqual(["src/main.c", "src/other.c", "own.txt", "src/deep/er/x.txt", "Assets/Hero.prefab", "Assets/Hero.prefab.meta"].map((p) => textOf(w.here, p)), ["theirs", "mine too", "my own", "mine, longer", "prefab there", "guid: 3"]);
  assert.equal(readFileSync(join(b.was, "project/src/main.c"), "utf8"), "mine", "what stood here is kept");
  // Those nobody decided come up again; the one said no to does not, until it changes there again.
  const next = await w.bring();
  assert.deepEqual([next.plan.plain, await next.page("open")], [{}, ["own.txt", "src/deep/er/x.txt"]]);
  put(w.there, { "src/other.c": "theirs, a third time" });
  assert.deepEqual(await (await w.bring()).page("open"), ["own.txt", "src/deep/er/x.txt", "src/other.c"]);
});

test("what was brought is taken back whole, but for what was changed here since", async (t) => {
  const w = await gone(t, project());
  const before = treeOf(w.here);
  put(w.there, { "src/main.c": "theirs", "README.md": "there", "src/new/one.c": "one", "src/new/two.c": "two" });
  removeTreeSync(join(w.there, "src/deep"));
  const b = await w.bring();
  await b.settle();
  put(w.here, { "README.md": "worked on since" });
  const out = await b.undo();
  assert.deepEqual([out.states.stays, out.left], [1, [{ path: "project/README.md", why: "CHANGED" }]]);
  const after = treeOf(w.here);
  assert.equal(textOf(w.here, "README.md"), "worked on since");
  delete after["README.md"];
  delete before["README.md"];
  assert.deepEqual(after, before);
  // Taken back, it is all there to bring again.
  assert.deepEqual((await w.bring()).plan.plain, { changed: 1, gone: 1, new: 2 });
});

test("a file changed here while the list was read is left as it is, and listed again", async (t) => {
  const w = await gone(t, project());
  put(w.there, { "src/main.c": "theirs", "src/other.c": "theirs too" });
  removeFileSync(join(w.there, "src/deep/er/x.txt"));
  const b = await w.bring();
  put(w.here, { "src/main.c": "saved just now", "src/deep/er/x.txt": "and this" });
  const out = await b.settle();
  assert.deepEqual(out.left, [{ path: "project/src/deep/er/x.txt", why: "MOVED" }, { path: "project/src/main.c", why: "MOVED" }]);
  assert.deepEqual([textOf(w.here, "src/main.c"), textOf(w.here, "src/deep/er/x.txt"), textOf(w.here, "src/other.c")], ["saved just now", "and this", "theirs too"]);
  assert.deepEqual(await (await w.bring()).page("open"), ["src/deep/er/x.txt", "src/main.c"]);
});

test("a file made a folder there, and a folder made a file", async (t) => {
  const w = await gone(t, { ...project(), "tools/run/a.txt": "a", "tools/run/b.txt": "b" });
  removeFileSync(join(w.there, "src/main.c"));
  put(w.there, { "src/main.c/part.c": "part" });
  removeTreeSync(join(w.there, "tools/run"));
  put(w.there, { "tools/run": "now a file" });
  const before = treeOf(w.here);
  const b = await w.bring();
  assert.deepEqual((await b.settle()).left, []);
  assert.deepEqual(treeOf(w.here), treeOf(w.there));
  assert.deepEqual((await b.undo()).left, []);
  assert.deepEqual(treeOf(w.here), before);
  // With a file of the person's own in it, the folder stays what it is.
  put(w.here, { "tools/run/mine.txt": "mine" });
  const again = await w.bring();
  assert.deepEqual((await again.settle()).left, [{ path: "project/tools/run", why: "FOLDER" }]);
  assert.equal(textOf(w.here, "tools/run/mine.txt"), "mine");
});

test("a name whose case alone changed there is that file still", { skip: process.platform === "linux" ? "names differ by case here" : false }, async (t) => {
  const w = await gone(t, project());
  renameSync(join(w.there, "src/main.c"), join(w.there, "src/Main.c"));
  renameSync(join(w.there, "Assets"), join(w.there, "assets"));
  const before = treeOf(w.here);
  const b = await w.bring();
  assert.deepEqual(b.plan.open, {});
  assert.deepEqual((await b.settle()).left, []);
  assert.deepEqual(treeOf(w.here), treeOf(w.there));
  assert.deepEqual((await b.undo()).left, []);
  assert.deepEqual(treeOf(w.here), before);
});

test("a putting cut short goes on where it was, at any file", async (t) => {
  const w = await gone(t, project());
  put(w.there, { "src/main.c": "theirs", "README.md": "there", "src/new/one.c": "one" });
  removeTreeSync(join(w.there, "src/deep"));
  const before = treeOf(w.here);
  const first = await w.bring();
  await w.close();
  // As the process ended between a step's journal and its end: what stood here set aside, the other's not there yet.
  const db = new DatabaseSync(join(first.was, "..", "journal.sqlite"));
  db.exec("UPDATE plan SET state=1, put=(SELECT json_object('kind', e.kind, 'size', e.size, 'mtime', e.mtime, 'target', e.target) FROM entries e WHERE e.path=plan.path AND e.kind<>3)");
  db.close();
  mkdirSync(join(first.was, "project/src"), { recursive: true });
  renameSync(join(w.here, "src/main.c"), join(first.was, "project/src/main.c"));
  // And one put, not said yet.
  mkdirSync(join(first.was, "project"), { recursive: true });
  renameSync(join(w.here, "README.md"), join(first.was, "project/README.md"));
  renameSync(join(first.was, "..", "came", "README.md"), join(w.here, "README.md"));
  const b = await w.bring({ again: true });
  assert.deepEqual((await b.settle()).left, []);
  assert.deepEqual(treeOf(w.here), treeOf(w.there));
  assert.deepEqual((await b.undo()).left, []);
  assert.deepEqual(treeOf(w.here), before);
});

test("a putting whose end could not be written down is taken back whole", async (t) => {
  const w = await gone(t, project());
  const before = treeOf(w.here);
  put(w.there, { "src/main.c": "theirs", "src/new/one.c": "one" });
  removeTreeSync(join(w.there, "src/deep"));
  const b = await w.bring();
  const lock = new DatabaseSync(w.lists.here);
  lock.exec("BEGIN EXCLUSIVE");
  await assert.rejects(b.settle(), /locked/);
  lock.exec("ROLLBACK");
  lock.close();
  assert.notDeepEqual(treeOf(w.here), before, "some of it was put");
  assert.deepEqual((await b.undo()).left, []);
  assert.deepEqual(treeOf(w.here), before);
});

/**
 * What the drive refuses, for as long as `no` names it. @param {import("node:test").TestContext} t
 * @param {(call: "rename" | "remove" | "write", path: string, to: string) => string | false | undefined} no  the code of the refusal
 */
function refusing(t, no) {
  const { renameSync: rename, unlinkSync: unlink, writeFileSync: write } = fs;
  const refused = (/** @type {string | false | undefined} */ code) => {
    if (code) throw Object.assign(new Error(code), { code });
  };
  fs.renameSync = (from, to) => (refused(no("rename", String(from), String(to))), rename(from, to));
  fs.unlinkSync = (path) => (refused(no("remove", String(path), "")), unlink(path));
  fs.writeFileSync = (path, ...how) => (refused(no("write", String(path), "")), write(path, ...how));
  syncBuiltinESMExports();
  t.after(() => {
    Object.assign(fs, { renameSync: rename, unlinkSync: unlink, writeFileSync: write });
    syncBuiltinESMExports();
  });
}

test("a file that stands nowhere for a moment, held both ways, is known for that before it is tried again", async (t) => {
  const w = await gone(t, project());
  const before = treeOf(w.here);
  put(w.there, { "src/main.c": "theirs" });
  const b = await w.bring();
  let tried = 0;
  let held = true;
  refusing(t, (call, _, to) => call === "rename" && held && to.endsWith(join("here", "src", "main.c")) && (tried++, "EBUSY"));
  const settled = b.settle();
  await until(() => tried === 2, "it to be neither put nor back in its place");
  const db = new DatabaseSync(join(b.was, "..", "journal.sqlite"));
  assert.deepEqual({ .../** @type {any} */ (db.prepare("SELECT state, round FROM plan WHERE path='project/src/main.c'").get()) }, { state: 1, round: 1 }, "begun: were it cut here, it is taken back");
  db.close();
  held = false;
  assert.deepEqual((await settled).left, []);
  assert.equal(textOf(w.here, "src/main.c"), "theirs");
  assert.deepEqual((await b.undo()).left, []);
  assert.deepEqual(treeOf(w.here), before);
});

test("held for a moment in the first of two slices, it is tried again in the next, and nobody is told to close anything", async (t) => {
  const w = await gone(t, project());
  put(w.there, { "src/main.c": "theirs", ...Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`zz/${i}.txt`, String(i)])) });
  const b = await w.bring({ sliceMs: 1 });
  let tried = 0;
  refusing(t, (call, _, to) => call === "rename" && to.endsWith(join("here", "src", "main.c")) && tried++ < 2 && "EBUSY");
  assert.deepEqual([(await b.settle()).left, tried, textOf(w.here, "src/main.c")], [[], 3, "theirs"]);
});

test("a project at the top of a drive, where folders may be made and no file: it is put, and taken back", async (t) => {
  const w = await gone(t, project());
  const before = treeOf(w.here);
  put(w.there, { "src/main.c": "theirs" });
  const b = await w.bring();
  refusing(t, (call, path) => call === "write" && dirname(path) === w.dir && "EPERM");
  assert.deepEqual([(await b.settle()).left, textOf(w.here, "src/main.c")], [[], "theirs"]);
  assert.deepEqual([(await b.undo()).left, treeOf(w.here), readdirSync(w.dir).filter((f) => f.startsWith("."))], [[], before, []]);
});

test("cut between a copy from another drive and what it was copied from: it is put, and nobody's own", async (t) => {
  const w = await gone(t, project());
  const before = treeOf(w.here);
  put(w.there, { "src/main.c": "theirs" });
  const first = await w.bring();
  await w.close();
  const came = join(first.was, "..", "came", "src", "main.c");
  const db = new DatabaseSync(join(first.was, "..", "journal.sqlite"));
  db.exec("UPDATE plan SET state=1");
  db.close();
  mkdirSync(join(first.was, "project/src"), { recursive: true });
  renameSync(join(w.here, "src/main.c"), join(first.was, "project/src/main.c"));
  fs.cpSync(came, join(w.here, "src/main.c"), { preserveTimestamps: true });
  const b = await w.bring({ again: true });
  assert.deepEqual((await b.settle()).left, []);
  assert.deepEqual([textOf(w.here, "src/main.c"), existsSync(came)], ["theirs", false]);
  assert.deepEqual((await b.undo()).left, []);
  assert.deepEqual(treeOf(w.here), before);
});

test("a program that runs from here cannot go to another drive: no copy of it is left there, however often it is tried", async (t) => {
  const w = await gone(t, project());
  put(w.there, { "src/main.c": "theirs" });
  put(w.here, { "src/main.c": "mine" });
  const b = await w.bring({ wins: true });
  const own = join("here", "src", "main.c");
  let runs = true;
  refusing(t, (call, path, to) => path.endsWith(own) && (call === "rename" ? to.includes(`${join("bring-1", "was")}`) && "EXDEV" : runs && "EPERM"));
  await assert.rejects(b.settle(), { code: "HELD" });
  assert.deepEqual([textOf(w.here, "src/main.c"), readdirSync(join(b.was, "project", "src"))], ["mine", []]);
  runs = false;
  assert.deepEqual((await b.settle()).aside, { files: 1, paths: ["project/src/main.c"] });
  assert.deepEqual([textOf(w.here, "src/main.c"), textOf(b.was, "project/src/main.c")], ["theirs", "mine"]);
});

test("the machine goes off as it is put, and the drive lost the last of it: that is made again, forth and back", async (t) => {
  const w = await gone(t, project());
  const before = treeOf(w.here);
  put(w.there, { "src/main.c": "theirs", "README.md": "there", "src/new/one.c": "one" });
  removeFileSync(join(w.there, "src/other.c"));
  const b = await w.bring({ bootedAt: 1 });
  const came = join(b.was, "../came");
  // The journal has it that all is put; of these the drive never heard.
  const lost = (/** @type {string} */ p) => {
    if (existsSync(join(w.here, p))) renameSync(join(w.here, p), join(came, p));
    if (existsSync(join(b.was, "project", p))) renameSync(join(b.was, "project", p), join(w.here, p));
  };
  await b.settle();
  for (const p of ["src/main.c", "src/new/one.c", "src/other.c"]) lost(p);
  const on = await w.bring({ again: true, bootedAt: Date.now() });
  assert.deepEqual((await on.settle()).left, []);
  assert.deepEqual(treeOf(w.here), treeOf(w.there));
  await on.undo();
  renameSync(join(w.here, "src/main.c"), join(b.was, "project/src/main.c"));
  writeFileSync(join(w.here, "src/main.c"), "theirs");
  const { mtimeMs } = statSync(join(w.there, "src/main.c"));
  utimesSync(join(w.here, "src/main.c"), mtimeMs / 1000, mtimeMs / 1000);
  assert.deepEqual((await (await w.bring({ again: true, bootedAt: Date.now() + 3600_000 })).undo()).left, []);
  assert.deepEqual(treeOf(w.here), before);
});

test("what comes is weighed to its end, whatever its first part has that cannot be put", async (t) => {
  const w = await gone(t, project());
  removeTreeSync(join(w.here, "Empty"));
  put(w.here, { Empty: "a file of the person's own" });
  put(w.there, { "Empty/x.txt": "x", ...Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`new/${i}.txt`, String(i)])) });
  const b = await w.bring({ sliceMs: 0 });
  assert.deepEqual([b.plan.plain, b.plan.left], [{ new: 600 }, [{ path: "project/Empty/x.txt", why: "WAY" }]]);
  assert.equal((await b.settle()).states.put, 600);
});

test("what could not be put is brought again once it can: neither machine takes it for come", async (t) => {
  const w = await gone(t, { ...project(), "Empty/old.txt": "as it went" });
  removeTreeSync(join(w.here, "Empty"));
  put(w.here, { Empty: "a file of the person's own" });
  put(w.there, { "Empty/x.txt": "x", "src/main.c": "theirs" });
  const b = await w.bring({ wins: true });
  assert.deepEqual((await b.settle()).left, [{ path: "project/Empty/x.txt", why: "WAY" }]);
  await b.listed();
  assert.deepEqual(rowsOf(w.lists.here), rowsOf(w.lists.there));
  removeFileSync(join(w.here, "Empty"));
  const next = await w.bring({ wins: true });
  assert.deepEqual(next.plan.plain, { new: 1 });
  await next.settle();
  assert.equal(textOf(w.here, "Empty/x.txt"), "x");
});

test("a file written again with its size and its time as they were is not taken for untouched, on either machine", async (t) => {
  const w = await gone(t, project());
  const again = (/** @type {string} */ root, /** @type {string} */ p, /** @type {string} */ text) => {
    const { mtimeMs } = statSync(join(root, p));
    writeFileSync(join(root, p), text);
    utimesSync(join(root, p), mtimeMs / 1000, mtimeMs / 1000);
  };
  again(w.there, "src/other.c", "int OTHER;\n");
  put(w.there, { "src/main.c": "theirs" });
  again(w.here, "src/main.c", project()["src/main.c"].replace("0", "1"));
  const b = await w.bring();
  assert.deepEqual([b.plan.plain, await b.page("open")], [{ changed: 1 }, ["src/main.c"]]);
  await b.settle();
  assert.deepEqual([textOf(w.here, "src/other.c"), textOf(w.here, "src/main.c")], ["int OTHER;\n", "int main(void) { return 1; }\n"]);
});

test("a file away for the moment the folder is read is not taken for gone", async (t) => {
  const w = await gone(t, project());
  const [at, away] = [join(w.there, "src/main.c"), join(w.dir, "away")];
  const source = createSource({ file: join(w.dir, "looked.sqlite") });
  t.after(() => source.close());
  const { signal } = new AbortController();
  // Back in its place by the time what was read is weighed.
  signal.throwIfAborted = () => void (existsSync(away) && renameSync(away, at));
  renameSync(at, away);
  put(w.there, { "src/new.c": "new" });
  await source.scan({ roots: [{ key: "project", path: w.there }], since: { file: w.lists.there, marks: false }, signal });
  const { files, gone: went, troubles } = source.summary();
  assert.deepEqual([files, went, troubles], [1, 0, []]);
});

test("a file a program holds for a moment only is put, and taken back, all the same", { skip: process.platform !== "win32" ? "nothing holds a file here" : false }, async (t) => {
  const w = await gone(t, project());
  const before = treeOf(w.here);
  put(w.there, { "src/main.c": "theirs" });
  const b = await w.bring();
  const held = async (/** @type {string} */ file, /** @type {() => Promise<any>} */ work) => {
    const release = await holdFiles([file]);
    const working = work();
    await release();
    return working;
  };
  assert.deepEqual((await held(join(b.was, "../came/src/main.c"), b.settle)).left, []);
  assert.equal(textOf(w.here, "src/main.c"), "theirs");
  assert.deepEqual((await held(join(b.was, "project/src/main.c"), b.undo)).left, []);
  assert.deepEqual(treeOf(w.here), before);
});

test("one that cannot be taken back while a program holds what stood there stays as it was put", { skip: process.platform !== "win32" ? "nothing holds a file here" : false }, async (t) => {
  const w = await gone(t, project());
  put(w.there, { "src/main.c": "theirs" });
  const b = await w.bring();
  await b.settle();
  const release = await holdFiles([join(b.was, "project/src/main.c")]);
  try {
    assert.deepEqual((await b.undo()).left, [{ path: "project/src/main.c", why: "HELD" }]);
    assert.equal(textOf(w.here, "src/main.c"), "theirs");
  } finally {
    await release();
  }
});

test("a file another program holds is left and named, the rest is put", { skip: process.platform !== "win32" ? "nothing holds a file here" : false }, async (t) => {
  const w = await gone(t, project());
  put(w.there, { "src/main.c": "theirs", "src/other.c": "theirs too" });
  const b = await w.bring();
  const release = await holdFiles([join(w.here, "src/main.c")]);
  try {
    const out = await b.settle();
    assert.deepEqual([out.left, textOf(w.here, "src/other.c")], [[{ path: "project/src/main.c", why: "HELD" }], "theirs too"]);
  } finally {
    await release();
  }
  assert.equal(textOf(w.here, "src/main.c"), project()["src/main.c"]);
  assert.deepEqual((await w.bring()).plan.plain, { changed: 1 });
});

/** Every row of a list, its hash in words. @param {string} file */
const rowsOf = (file) => {
  const db = new DatabaseSync(file, { readOnly: true });
  const rows = db.prepare("SELECT path, kind, size, mtime, hex(sha) sha, brought FROM entries ORDER BY path").all();
  db.close();
  return rows;
};

test("its chat comes back with it: nobody is asked, the chat's is taken where both changed one, and this machine's is kept", async (t) => {
  const w = await gone(t, project());
  put(w.there, { "src/main.c": "theirs", "src/other.c": "theirs too", "new.txt": "new there", "lib/.git/HEAD": "ref: refs/heads/main\n", "lib/l.txt": "l" });
  removeFileSync(join(w.there, "README.md"));
  put(w.here, { "src/main.c": "mine", "mine.txt": "only here", "new.txt": "new here", "src/deep/er/x.txt": "x, changed here" });
  const b = await w.bring({ wins: true });
  assert.deepEqual(await b.repositories(), { trees: ["project/lib"] });
  assert.deepEqual(b.plan.open, {}, "nothing waits for a word");
  assert.deepEqual(await b.ask("able"), { after: null });
  // Written once more after it was weighed: kept like any other.
  put(w.here, { "src/other.c": "mine, a moment ago" });
  const out = await b.settle();
  assert.deepEqual([out.left, out.aside], [[], { files: 3, paths: ["project/new.txt", "project/src/main.c", "project/src/other.c"] }]);
  assert.deepEqual(["src/main.c", "src/other.c", "new.txt", "mine.txt", "src/deep/er/x.txt"].map((p) => textOf(w.here, p)), ["theirs", "theirs too", "new there", "only here", "x, changed here"]);
  assert.equal(existsSync(join(w.here, "README.md")), false);
  assert.deepEqual(treeOf(b.was), { project: "folder", "project/src": "folder", "project/src/main.c": hashed("mine"), "project/src/other.c": hashed("mine, a moment ago"), "project/new.txt": hashed("new here") });

  await b.listed();
  const [here, there] = [rowsOf(w.lists.here), rowsOf(w.lists.there)];
  assert.deepEqual(here, there, "both know the project alike from now on");
  assert.ok(!here.some((r) => String(r.path).includes(".git/") || r.path === "project/README.md") && here.some((r) => r.path === "project/new.txt"));
  // Told by them, what changes next comes alone.
  put(w.there, { "src/main.c": "theirs, later" });
  const next = await w.bring();
  assert.deepEqual([next.plan.plain, next.plan.open], [{ changed: 1 }, {}]);
});

test("its chat comes back, and a program holds a file: it is said before anything is touched, and waited for", { skip: process.platform !== "win32" ? "nothing holds a file here" : false }, async (t) => {
  const w = await gone(t, project());
  put(w.there, { "src/main.c": "theirs", "src/other.c": "theirs too" });
  const b = await w.bring({ wins: true });
  const release = await holdFiles([join(w.here, "src/main.c")]);
  const held = (/** @type {string} */ then) => ({ code: "HELD", message: `a program holds project/src/main.c: close it, and ${then}` });
  try {
    await assert.rejects(b.ask("able"), held("try again"));
    await assert.rejects(b.settle(), held("it goes on"));
    assert.equal(textOf(w.here, "src/other.c"), "theirs too");
  } finally {
    await release();
  }
  const out = await (await w.bring({ again: true, wins: true })).settle();
  assert.deepEqual([out.left, out.aside.files, textOf(w.here, "src/main.c")], [[], 0, "theirs"]);
});

test("its chat comes back, and what came of a file is gone: that is said, for it to be sent again", async (t) => {
  const w = await gone(t, project());
  put(w.there, { "src/main.c": "theirs" });
  const b = await w.bring({ wins: true });
  removeFileSync(join(b.was, "../came/src/main.c"));
  await assert.rejects(b.settle(), { code: "GONE" });
  assert.equal(textOf(w.here, "src/main.c"), project()["src/main.c"]);
});

test("a project emptied or taken away there is said, not brought as everything gone", async (t) => {
  const w = await gone(t, project());
  for (const n of readdirSync(w.there)) removeTreeSync(join(w.there, n));
  await assert.rejects(w.bring(), /there is nothing in .* any more/);
  removeTreeSync(w.there);
  await assert.rejects(w.bring(), /is not at .* any more/);
});

test("a large file changed in place while it is brought ends as it stands there", async (t) => {
  const w = await gone(t, project());
  const fd = openSync(join(w.there, "big.bin"), "r+");
  writeSync(fd, Buffer.from("changed"), 0, 7, UNIT_BYTES * 2);
  closeSync(fd);
  const b = await w.bring();
  await b.settle();
  assert.equal(treeOf(w.here)["big.bin"], treeOf(w.there)["big.bin"]);
  assert.equal(statSync(join(w.here, "big.bin")).size, UNIT_BYTES * 2 + 77);
  assert.ok(existsSync(join(b.was, "project/big.bin")));
});
