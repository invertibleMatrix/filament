// A folder read for its copy to another machine (services/move/scan.js, core/stays-behind.js): everything goes but what
// its own program makes again and what holds a secret, each named with why and how much; never by a name alone, never
// what git tracks, and always what the person ticked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitElsewhere } from "../src/adapters/git/snapshot.js";
import { scanRoots } from "../src/services/move/scan.js";
import { createSource } from "../src/services/move/source.js";
import { scratchDir } from "./helpers/scratch.js";

/** @param {string} root @param {(string | [string, string])[]} files */
function put(root, files) {
  for (const f of files) {
    const [p, b] = typeof f === "string" ? [f, f] : f;
    mkdirSync(join(root, p, ".."), { recursive: true });
    if (!p.endsWith("/")) writeFileSync(join(root, p), b);
    else mkdirSync(join(root, p), { recursive: true });
  }
}
/** @param {string} root @param {any} [o] */
async function read(root, o = {}) {
  /** @type {string[]} */
  const goes = [];
  /** @type {Record<string, string>} */
  const stays = {};
  /** @type {Record<string, string>} */
  const troubles = {};
  /** @type {Record<string, [number, number]>} */
  const sizes = {};
  await scanRoots({
    roots: [{ key: "project", path: root }],
    signal: new AbortController().signal,
    measure: true,
    onEntry: (e) => goes.push(e.path.slice(8)),
    onStay: (s) => (stays[s.path.slice(8)] = s.kind),
    onTrouble: (p, why) => (troubles[p.slice(8)] = why),
    onMeasure: (p, files, bytes) => (sizes[p.slice(8)] = [files, bytes]),
    ...o,
  });
  return { goes: goes.sort(), stays, troubles, sizes };
}
const git = (/** @type {string} */ cwd, /** @type {string[]} */ ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" });

/** Each engine's project, what of it stays, and a look-alike with none of its own files, which goes whole. */
const ENGINES = [
  { kind: "unity", mark: ["Assets/a.cs", "ProjectSettings/ProjectVersion.txt"], stays: ["Library", "Temp", "Logs", "obj", "Builds"] },
  { kind: "unreal", mark: ["Game.uproject"], stays: ["DerivedDataCache", "Intermediate"] },
  { kind: "unreal", mark: ["Tool.uplugin"], stays: ["Intermediate"] },
  { kind: "godot", mark: ["project.godot"], stays: [".godot", ".import"] },
  { kind: "node", mark: ["package.json"], stays: ["node_modules"] },
  { kind: "rust", mark: ["Cargo.toml"], stays: ["target"] },
  { kind: "gradle", mark: ["build.gradle.kts"], stays: ["build"] },
  { kind: "xcode", mark: ["Game.xcodeproj/project.pbxproj"], stays: ["DerivedData"] },
];
for (const { kind, mark, stays } of ENGINES)
  test(`${kind}: what it makes again stays, and a folder of that name beside none of its files goes`, async () => {
    const inside = stays.map((f) => `${f}/deep/cache.bin`);
    // One folder down, as a repository that holds several projects has it.
    const real = scratchDir("scan-real");
    put(real, [...mark, ...inside].map((p) => `games/one/${p}`));
    const a = await read(real);
    assert.deepEqual(a.stays, Object.fromEntries(stays.map((f) => [`games/one/${f}`, kind])));
    for (const f of stays) assert.equal(a.sizes[`games/one/${f}`][0], 1, "and is measured");
    for (const m of mark) assert.ok(a.goes.includes(`games/one/${m}`), m);
    const alike = scratchDir("scan-alike");
    put(alike, inside);
    const b = await read(alike);
    assert.deepEqual(b.stays, {});
    for (const p of inside) assert.ok(b.goes.includes(p), p);
  });

test("Unity's folders go where the project's own version file is not there", async () => {
  const root = scratchDir("scan-unity");
  put(root, ["Assets/a.cs", "ProjectSettings/other.txt", "Library/books.txt"]);
  const r = await read(root);
  assert.deepEqual(r.stays, {});
  assert.ok(r.goes.includes("Library/books.txt"));
});

test("a Python environment, compiled files and a marked cache stay by what stands in them", async () => {
  const root = scratchDir("scan-python");
  put(root, [
    "env/pyvenv.cfg", "env/lib/x.py", "pkg/__pycache__/a.cpython-313.pyc", "mixed/__pycache__/notes.txt",
    ["cache/CACHEDIR.TAG", "Signature: 8a477f597d28d172789f06886806bc55\n# made by a tool"], "cache/x", ["fake/CACHEDIR.TAG", "not one"], "fake/x",
  ]);
  const r = await read(root);
  assert.deepEqual(r.stays, { env: "python", "pkg/__pycache__": "python", cache: "cache" });
  assert.ok(r.goes.includes("mixed/__pycache__/notes.txt"));
  assert.ok(r.goes.includes("fake/x"));
});

test("what git tracks goes whatever a rule says, from a repository of its own too", async () => {
  const root = scratchDir("scan-git");
  put(root, ["package.json", "node_modules/ours/patched.js", "node_modules/theirs/x.js", ".env", ".env.shared", "sub/Cargo.toml", "sub/target/keep.txt", "sub/target/out.o", "sub/env/pyvenv.cfg", "sub/env/kept.py", "sub/env/other.py"]);
  git(root, "init", "-q");
  git(root, "add", "-f", "package.json", "node_modules/ours/patched.js", ".env.shared");
  git(join(root, "sub"), "init", "-q");
  git(join(root, "sub"), "add", "-f", "Cargo.toml", "target/keep.txt", "env/kept.py");
  const r = await read(root, { git: await gitElsewhere() });
  assert.deepEqual(r.stays, { node_modules: "node", ".env": "secret", "sub/target": "rust", "sub/env": "python" });
  for (const p of ["node_modules/ours", "node_modules/ours/patched.js", ".env.shared", "sub/target", "sub/target/keep.txt", "sub/env/kept.py", ".git/HEAD", "sub/.git/HEAD"]) assert.ok(r.goes.includes(p), p);
  for (const p of ["node_modules/theirs/x.js", "sub/target/out.o", "sub/env/other.py", ".env"]) assert.ok(!r.goes.includes(p), p);
});

// (fails before: yes — an ignored folder of old builds, 25 GB of it, went along)
test("what git ignores stays, each folder of it once with its size, and what a rule or a secret's name says of one is said first", async () => {
  const root = scratchDir("scan-ignored");
  put(root, [[".gitignore", "dist/\n*.log\n/libs/\nnode_modules/\n.env\n.agents/\n"], "package.json", "src/a.js", "dist/win/setup.exe", "dist/mac/app.dmg", "src/run.log", "tracked.log", "node_modules/x/i.js", ".env", "src/dist/x"]);
  put(root, ["libs/engine/.git/HEAD", "libs/engine/core.c", "libs/notes/n.txt", ".agents/one/src/a.js", ".agents/one/dist/x", ".agents/two/b.js"]);
  git(root, "init", "-q");
  git(root, "add", "-f", "tracked.log", ".gitignore", "package.json", "src/a.js");
  const o = { git: await gitElsewhere() };
  const a = await read(root, { ...o, works: ["project/.agents/one"] });
  assert.deepEqual(a.stays, { "dist": "ignored", "libs": "ignored", "src/run.log": "ignored", "src/dist": "ignored", "node_modules": "node", ".env": "secret", ".agents/two": "ignored" });
  assert.deepEqual([a.sizes.dist, a.sizes["src/run.log"]], [[2, 34], [1, 11]]);
  for (const p of ["tracked.log", "src/a.js", ".agents/one/src/a.js", ".agents/one/dist/x"]) assert.ok(a.goes.includes(p), `${p}: tracked, or in the folder a chat works in`);
  assert.ok(!a.goes.some((p) => /^(dist|libs|\.agents\/two)(\/|$)/.test(p)));
  // A repository git ignores where it stands is a project of its own, no by-product of this one.
  put(root, [[".gitignore", "libs/engine/\n"]]);
  const b = await read(root, o);
  assert.ok(b.goes.includes("libs/engine/core.c") && !("libs/engine" in b.stays));
});

test("what git ignores goes where the person ticks it or all of it, where it went along before, and where there is no git", async () => {
  const root = scratchDir("scan-ignored");
  put(root, [[".gitignore", "dist/\n*.log\n"], "a.js", "dist/setup.exe", "run.log", "tmp.log"]);
  git(root, "init", "-q");
  const o = { git: await gitElsewhere() };
  assert.deepEqual((await read(root, { ...o, take: ["project/dist"] })).stays, { "run.log": "ignored", "tmp.log": "ignored" });
  assert.deepEqual((await read(root, { ...o, take: [":ignored"] })).stays, {});
  assert.deepEqual((await read(root, { ...o, went: (/** @type {string} */ p) => p === "project/dist" })).stays, { "run.log": "ignored", "tmp.log": "ignored" });
  assert.deepEqual((await read(root)).stays, {});
});

test("what the person ticks goes, what they leave stays, and a chat's own folder goes whole", async () => {
  const root = scratchDir("scan-pick");
  put(root, ["package.json", "node_modules/a/x.js", ".env", "raw/huge.psd", "notes.txt", ".aws/credentials", "bin/.hidden"]);
  const plain = await read(root);
  assert.deepEqual(plain.stays, { node_modules: "node", ".env": "secret", ".aws": "secret" });
  const r = await read(root, { take: ["project/node_modules", "project/.env"], leave: ["project/raw", "project/notes.txt"] });
  assert.deepEqual(r.stays, { ".aws": "secret", raw: "left", "notes.txt": "left" });
  assert.deepEqual(r.goes, [".env", "bin", "bin/.hidden", "node_modules", "node_modules/a", "node_modules/a/x.js", "package.json"]);
  assert.deepEqual(r.sizes["notes.txt"], [1, 9]);
  const whole = await read(root, { roots: [{ key: "project", path: root, whole: true }] });
  assert.deepEqual(whole.stays, {});
  assert.ok(whole.goes.includes(".aws/credentials"));
});

test("a link that leads out is named, one inside goes, and a loop of links is not followed", async () => {
  const root = scratchDir("scan-links");
  put(root, ["a/x.txt"]);
  symlinkSync(join(root, "a"), join(root, "a/loop"), "junction");
  symlinkSync(join(root, ".."), join(root, "out"), "junction");
  const r = await read(root);
  assert.deepEqual(r.goes, ["a", "a/loop", "a/x.txt"]);
  assert.match(r.troubles.out, /links out of the project/);
});

test("a folder past Windows' 260 characters is read", async () => {
  const root = scratchDir("scan-long");
  const deep = Array.from({ length: 12 }, (_, i) => `${i}-${"x".repeat(30)}`).join("/");
  const at = process.platform === "win32" ? `\\\\?\\${join(root, deep)}` : join(root, deep);
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, "end.txt"), "end");
  const r = await read(root);
  assert.ok(r.goes.includes(`${deep}/end.txt`));
});

test("reading stops at once when it is told to", async () => {
  const root = scratchDir("scan-stop");
  put(root, Array.from({ length: 400 }, (_, i) => `d${i}/a/b/c.txt`));
  const stop = new AbortController();
  let n = 0;
  await assert.rejects(read(root, { signal: stop.signal, onEntry: () => ++n === 50 && stop.abort(new Error("stop now")) }), /stop now/);
  assert.ok(n < 400, `${n} rows after the stop`);
});

test("the list says what goes, what stays with its size, and what the other machine cannot hold", async (t) => {
  const root = scratchDir("scan-list");
  put(root, ["package.json", "node_modules/a/x.js", "src/a.txt", "src/b.txt"]);
  const s = createSource({ file: join(scratchDir("scan-db"), "copy.sqlite") });
  t.after(() => s.close());
  const roots = [{ key: "project", path: root }];
  await s.scan({ roots, measure: true, signal: new AbortController().signal });
  const sum = s.summary();
  assert.equal(sum.files, 3);
  assert.equal(sum.measured, true);
  assert.deepEqual(sum.stays.map((x) => [x.path, x.files, x.bytes]), [["project/node_modules", 1, 19]]);
  // Ticked, it goes; the list says so at the next reading.
  await s.scan({ roots, take: ["project/node_modules"], measure: true, signal: new AbortController().signal });
  assert.equal(s.summary().files, 4);
  assert.deepEqual(s.summary().stays, []);
  // A name is weighed by the system it goes to: on a case-telling one two stand where the other machine holds one.
  if (process.platform === "linux") {
    put(root, ["src/A.txt", "src/what?.txt", "Src/a.txt"]);
    await s.scan({ roots, signal: new AbortController().signal });
    const why = Object.fromEntries(s.amiss({ platform: "win32", links: true }).files.map((x) => [x.path, x.why]));
    assert.match(why["project/src/what?.txt"], /holds \?/);
    assert.match(why["project/src"], /one name/);
    assert.match(why["project/src/a.txt"] ?? "", /^$/);
  }
  assert.deepEqual(s.amiss({ platform: "win32", links: true }).files.length === 0, process.platform !== "linux");
});
