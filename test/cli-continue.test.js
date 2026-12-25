// @ts-check
// `filament chats continue` and `filament chats bring` (cli/continue-tools.js), between two Filaments of their own: a
// chat goes on on another machine and comes home from the command line, each yes to the sheet it was shown; what changed
// there is brought back and taken back; and while the desktop app runs, that yes is the person's press, by a link.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { setPressKey } from "../src/http/guards.js";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { scratchDir } from "./helpers/scratch.js";
import { keptForAgents, startMachine } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";

describe("a chat continued on another machine from the command line", () => {
  /** @type {Awaited<ReturnType<typeof startMachine>>} */
  let here;
  /** @type {Awaited<ReturnType<typeof keptForAgents>>} */
  let studio;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  let dir = "";
  before(async () => {
    dir = scratchDir("cli-continue");
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
    const configure = (/** @type {any} */ cfg) => {
      cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
      cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
      cfg.memory.autopilot = { enabled: false };
      cfg.memory.capture = { ...cfg.memory.capture, learn: false };
    };
    here = await startMachine({ name: "Laptop", memory: true, configure, overrides: { handover: { restMs: 50 } } });
    studio = await keptForAgents(here, { there: { name: "Studio", memory: true, configure, overrides: { handover: { restMs: 50 } } } });
  });
  after(async () => {
    await studio?.stop();
    await here?.stop();
    await up?.close();
  });

  /** A command as an agent runs it: no terminal. @param {string[]} argv */
  const run = async (...argv) => {
    /** @type {string[]} */
    const said = [];
    const term = /** @type {any} */ ({ input: Readable.from([]), output: new PassThrough(), tty: false });
    const code = await runCli(["chats", ...argv], { dataDir: here.dataDir, term, out: (s) => said.push(s), err: (s) => said.push(s), write: () => {} });
    return { code, text: said.join("\n") };
  };
  const says = async (/** @type {any} */ m, /** @type {string} */ id, /** @type {string} */ content) => (await m.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false } })).status;
  let n = 0;
  const chat = async () => {
    const folder = join(dir, `Game${++n}`);
    const there = join(dir, `studio${n}`, "Game");
    for (const f of [folder, join(there, "..")]) mkdirSync(f);
    for (const [p, words] of [["crab.txt", "a crab\n"], ["boss.txt", "a boss\n"]]) writeFileSync(join(folder, p), words);
    const { id } = await (await here.api("/api/sessions", { method: "POST", body: { cwd: folder, model: "m-1", preset: "plain" } })).json();
    assert.equal(await says(here, id, "the boss is a crab"), 200);
    return { id: String(id), folder, there };
  };
  const value = (/** @type {string} */ text) => /--confirm (\S+)$/.exec(text)?.[1] ?? "";
  const rests = (/** @type {string} */ id, /** @type {RegExp} */ says_) => until(async () => says_.test((await run("continue", id)).text), String(says_));

  test("there and home again, each by the value of the sheet it was shown", async () => {
    const c = await chat();
    const alone = await run("continue", c.id);
    assert.deepEqual([alone.code, /Studio: it can continue there/.test(alone.text)], [EXIT.ok, true], alone.text);
    const sheet = await run("continue", c.id, "--to", "studio", "--folder", c.there);
    assert.equal(sheet.code, EXIT.ok, sheet.text);
    assert.match(sheet.text, /this machine → Studio[\s\S]*Goes +1 turn, its goal and task graph[\s\S]*a copy, 2 files/);
    assert.equal(await says(here, c.id, "still here"), 200, "nothing goes by a look");
    // The chat went on since: that sheet is no more what would go, or it is still, and then it goes.
    const again = await run("continue", c.id, "--to", "Studio", "--folder", c.there);
    const went = await run("continue", c.id, "--to", "Studio", "--confirm", value(again.text));
    assert.equal(went.code, EXIT.ok, went.text);
    await rests(c.id, /continues on Studio now/);
    assert.deepEqual([await says(here, c.id, "and here?"), readFileSync(join(c.there, "crab.txt"), "utf8")], [410, "a crab\n"]);
    writeFileSync(join(c.there, "crab.txt"), "a bigger crab\n");
    writeFileSync(join(c.folder, "crab.txt"), "my crab\n");
    const home = await run("continue", c.id, "--here");
    assert.match(home.text, /Studio → this machine[\s\S]*back into the one it left[\s\S]*Both changed +crab\.txt: the one on Studio goes into place/, home.text);
    assert.equal((await run("continue", c.id, "--here", "--confirm", value(home.text))).code, EXIT.ok);
    await rests(c.id, /it can continue there/);
    assert.deepEqual([await says(here, c.id, "home"), readFileSync(join(c.folder, "crab.txt"), "utf8")], [200, "a bigger crab\n"]);
  });

  // (fails before: yes — a chat that never was here had no way here from the command line)
  test("one that never was here comes from the machine named, by the value of its sheet", async () => {
    const [there, comes] = [join(dir, "studio-own", "Bay"), join(dir, "own", "Bay")];
    for (const f of [there, join(comes, "..")]) mkdirSync(f, { recursive: true });
    writeFileSync(join(there, "reef.txt"), "a reef\n");
    const { id } = await (await studio.api("/api/sessions", { method: "POST", body: { cwd: there, model: "m-1", preset: "plain" } })).json();
    assert.equal(await says(studio, id, "the reef is red"), 200);
    const none = await run("continue", id, "--here");
    assert.deepEqual([none.code === EXIT.ok, none.text.includes(`chats continue ${id} --here --from <machine>`)], [false, true], none.text);
    const sheet = await run("continue", id, "--here", "--from", "studio", "--folder", comes);
    assert.equal(sheet.code, EXIT.ok, sheet.text);
    assert.match(sheet.text, /Studio → this machine[\s\S]*a copy, 1 file, [^\n]*The one on Studio stays/, sheet.text);
    const went = await run("continue", id, "--here", "--from", "Studio", "--confirm", value(sheet.text));
    assert.equal(went.code, EXIT.ok, went.text);
    await rests(id, /it can continue there/);
    assert.deepEqual([await says(here, id, "and here?"), await says(studio, id, "and there?"), readFileSync(join(comes, "reef.txt"), "utf8")], [200, 410, "a reef\n"]);
    assert.equal((await run("continue", id, "--here", "--from", "Studio")).code, EXIT.usage, "it is here");
  });

  test("what changed there brought back, one file both changed said of, and taken back again", async () => {
    const c = await chat();
    await run("continue", c.id, "--to", "Studio", "--confirm", value((await run("continue", c.id, "--to", "Studio", "--folder", c.there)).text));
    await rests(c.id, /continues on Studio now/);
    for (const [f, words] of [["crab.txt", "their crab\n"], ["claw.txt", "a claw\n"]]) writeFileSync(join(c.there, f), words);
    writeFileSync(join(c.folder, "crab.txt"), "my crab\n");
    const look = await run("bring", c.id);
    assert.match(look.text, /0 files changed, 1 new, 0 deleted\.[\s\S]*Both changed crab\.txt: not said yet/, look.text);
    assert.equal((await run("bring", c.id, "--take", "nothing.txt")).code, EXIT.usage);
    assert.match((await run("bring", c.id, "--take", "crab.txt")).text, /Both changed crab\.txt: theirs/);
    const put = await run("bring", c.id, "--put");
    assert.match(put.text, /Brought back 2 files from Studio/, put.text);
    assert.deepEqual([readFileSync(join(c.folder, "crab.txt"), "utf8"), existsSync(join(c.folder, "claw.txt"))], ["their crab\n", true]);
    const undone = await run("bring", c.id, "--undo");
    assert.match(undone.text, /2 files taken back/, undone.text);
    assert.deepEqual([readFileSync(join(c.folder, "crab.txt"), "utf8"), existsSync(join(c.folder, "claw.txt"))], ["my crab\n", false]);
  });

  test("what git ignores is left out with its size, and goes by its name or all of it at once", async () => {
    const c = await chat();
    execFileSync("git", ["init", "-q"], { cwd: c.folder });
    for (const [p, words] of [[".gitignore", "dist/\n*.log\n"], ["dist/setup.exe", "x".repeat(3000)], ["run.log", "ran\n"]]) {
      mkdirSync(join(c.folder, p, ".."), { recursive: true });
      writeFileSync(join(c.folder, p), words);
    }
    const to = ["continue", c.id, "--to", "Studio", "--folder", c.there];
    const sheet = await run(...to);
    assert.match(sheet.text, /Git ignores +dist \(3 KB\), run\.log \(1 KB\): not sent, 3 KB in all\. --take <paths> sends them too, and --take :ignored all of it/, sheet.text);
    assert.match((await run(...to, "--take", "dist")).text, /Git ignores +run\.log \(1 KB\): not sent/);
    const all = await run(...to, "--take", ":ignored");
    assert.doesNotMatch(all.text, /Git ignores/);
    assert.equal((await run("continue", c.id, "--to", "Studio", "--confirm", value(all.text))).code, EXIT.ok);
    await rests(c.id, /continues on Studio now/);
    assert.deepEqual(["dist/setup.exe", "run.log"].map((p) => existsSync(join(c.there, p))), [true, true]);
  });

  test("what the sheet leaves out goes by its name there: what is missing there apart from what is made again; another name is said to be none", async () => {
    const c = await chat();
    for (const [p, words] of [["package.json", "{}\n"], ["node_modules/a, b/index.js", "x"], [".env", "KEY=1\n"]]) {
      mkdirSync(join(c.folder, p, ".."), { recursive: true });
      writeFileSync(join(c.folder, p), words);
    }
    const to = ["continue", c.id, "--to", "Studio", "--folder", c.there];
    const sheet = await run(...to);
    assert.match(sheet.text, /Not sent +\.env: not made again there\. --take <paths> sends them too/, sheet.text);
    assert.match(sheet.text, /Left out +node_modules: made again there\./);
    assert.match(sheet.text, /Permissions +/);
    const none = await run(...to, "--take", ".env,Library");
    assert.deepEqual([none.code, /Library is none of what is left out: /.test(none.text)], [EXIT.usage, true], none.text);
    const taken = await run(...to, "--take", '[".env", "node_modules/"]');
    assert.equal(taken.code, EXIT.ok, taken.text);
    assert.doesNotMatch(taken.text, /Not sent|Left out/);
    assert.equal((await run("continue", c.id, "--to", "Studio", "--confirm", value(taken.text))).code, EXIT.ok);
    await rests(c.id, /continues on Studio now/);
    assert.deepEqual([".env", "node_modules/a, b/index.js"].map((p) => readFileSync(join(c.there, p), "utf8")), ["KEY=1\n", "x"]);
  });

  test("on a new branch there: the sheet says it, or why it cannot be; home again, which branch the project here goes to", async () => {
    const c = await chat();
    const git = (/** @type {string} */ at, /** @type {string[]} */ ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { cwd: at, encoding: "utf8" }).trim();
    for (const args of [["init", "-q", "-b", "main"], ["add", "."], ["commit", "-q", "-m", "first"]]) git(c.folder, ...args);
    const to = ["continue", c.id, "--to", "Studio", "--folder", c.there];
    assert.match((await run(...to, "--branch", "main")).text, /the project has a branch main already/);
    const sheet = await run(...to, "--branch", "work/claw");
    assert.match(sheet.text, /Branch +work\/claw, new, from main, which stays as it is/, sheet.text);
    assert.equal((await run("continue", c.id, "--to", "Studio", "--confirm", value(sheet.text), "--branch", "other")).code, EXIT.usage, "the value is the yes to that sheet alone");
    assert.equal((await run("continue", c.id, "--to", "Studio", "--confirm", value(sheet.text))).code, EXIT.ok);
    await rests(c.id, /continues on Studio now/);
    assert.deepEqual([git(c.there, "branch", "--show-current"), git(c.folder, "branch", "--show-current")], ["work/claw", "main"]);
    assert.match((await run("continue", c.id, "--here")).text, /Branch +the project here goes from main to work\/claw: main stays as it is/);
  });

  test("into the project there: the sheet says where and what goes by git, and --where asks for another way", async () => {
    const c = await chat();
    const git = (/** @type {string} */ at, /** @type {string[]} */ ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { cwd: at, encoding: "utf8" }).trim();
    for (const args of [["init", "-q", "-b", "main"], ["config", "core.autocrlf", "false"], ["add", "."], ["commit", "-q", "-m", "first"]]) git(c.folder, ...args);
    git(dir, "clone", "-q", "-c", "core.autocrlf=false", c.folder, c.there);
    assert.equal((await studio.api("/api/sessions", { method: "POST", body: { cwd: c.there, model: "m-1", preset: "plain" } })).status, 200);
    writeFileSync(join(c.folder, "claw.txt"), "a claw\n");
    git(c.folder, "add", ".");
    git(c.folder, "commit", "-q", "-m", "claw");
    writeFileSync(join(c.folder, "new.txt"), "new\n");
    const to = ["continue", c.id, "--to", "Studio"];
    const sheet = await run(...to);
    assert.match(sheet.text, /Where +in the project there, on main\. --where worktree or --where copy asks for another\n[\s\S]*Project +1 commit and the uncommitted work, by git, and 1 file git does not track/, sheet.text);
    assert.equal((await run(...to, "--where", "elsewhere")).code, EXIT.usage);
    assert.match((await run(...to, "--where", "copy")).text, /Where +in a copy of its own: the project there, on main, stays as it is\. --where in or --where worktree asks for another\n[\s\S]*Project +a copy, \d+ files/);
    writeFileSync(join(c.there, "crab.txt"), "the person's\n");
    const beside = await run(...to);
    assert.match(beside.text, /Where +in a worktree beside the project there, on main, which stays as it is \(not in it: it has changes of its own that are not committed\)\. --where copy asks for another/, beside.text);
    assert.equal((await run(...to, "--confirm", value(beside.text))).code, EXIT.ok);
    await rests(c.id, /continues on Studio now/);
    assert.deepEqual([git(c.there, "worktree", "list").split("\n").length, readFileSync(join(c.there, "crab.txt"), "utf8")], [2, "the person's\n"]);
  });

  test("a sheet that could not be read is no move that stopped", async () => {
    const c = await chat();
    const { landing } = studio.app.moveSteps;
    const { look } = landing;
    landing.look = async () => { throw Object.assign(new Error("the drive said no"), { code: "NO" }); };
    try {
      const r = await run("continue", c.id, "--to", "Studio");
      assert.deepEqual([r.code === EXIT.ok, /the drive said no/.test(r.text)], [false, true], r.text);
    } finally {
      landing.look = look;
    }
    const after = await run("continue", c.id);
    assert.match(after.text, /Studio: it can continue there/);
    assert.doesNotMatch(after.text, /stopped/);
    assert.match((await run("continue", c.id, "--to", "Studio", "--no-summary")).text, /Repeat with --no-summary --confirm \S+$/);
  });

  test("a value is the yes to the sheet it ended, of that chat and that way, with nothing chosen beside it", async () => {
    const [c, other] = [await chat(), await chat()];
    const v = value((await run("continue", c.id, "--to", "Studio", "--folder", c.there)).text);
    const wrong = await run("continue", other.id, "--to", "Studio", "--confirm", v);
    assert.deepEqual([wrong.code, /That value is of another sheet: of chat /.test(wrong.text)], [EXIT.usage, true], wrong.text);
    for (const beside of [["--folder", c.there], ["--take", ".env"]]) assert.equal((await run("continue", c.id, "--to", "Studio", "--confirm", v, ...beside)).code, EXIT.usage);
    assert.deepEqual([await says(here, c.id, "still here"), await says(here, other.id, "and here")], [200, 200]);
  });

  test("a chat whose folder is gone: why it cannot go, and nothing else", async () => {
    const c = await chat();
    removeTreeSync(c.folder);
    const r = await run("continue", c.id, "--to", "Studio");
    assert.equal(r.code, EXIT.failed, r.text);
    assert.match(r.text, /In the way +/);
    assert.doesNotMatch(r.text, /--confirm/);
    const j = await run("continue", c.id, "--to", "Studio", "--json");
    assert.deepEqual([j.code, JSON.parse(j.text).confirm], [EXIT.failed, null], "a program reads the same");
  });

  test("both changes, for those where they fit together; what is not there to put or take back is said", async () => {
    const c = await chat();
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
    for (const f of ["one.txt", "two.txt"]) writeFileSync(join(c.folder, f), `${lines.join("\n")}\n`);
    // What both began from is git's to say.
    for (const args of [["init", "-q"], ["config", "core.autocrlf", "false"], ["add", "."], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "first"]]) execFileSync("git", args, { cwd: c.folder, windowsHide: true });
    await run("continue", c.id, "--to", "Studio", "--confirm", value((await run("continue", c.id, "--to", "Studio", "--folder", c.there)).text));
    await rests(c.id, /continues on Studio now/);
    const changed = (/** @type {number} */ at, /** @type {string} */ words) => `${lines.with(at, words).join("\n")}\n`;
    for (const [folder, one, two] of [[c.there, changed(2, "theirs"), changed(9, "theirs")], [c.folder, changed(27, "mine"), changed(9, "mine")]]) {
      writeFileSync(join(folder, "one.txt"), one);
      writeFileSync(join(folder, "two.txt"), two);
    }
    const none = await run("bring", c.id, "--undo");
    assert.deepEqual([none.code === EXIT.ok, /Nothing that was brought back/.test(none.text)], [false, true], none.text);
    assert.match((await run("bring", c.id, "--put")).text, /Look first/);
    await run("bring", c.id);
    const both = await run("bring", c.id, "--merge", "all");
    assert.match(both.text, /one\.txt: both changes[\s\S]*two\.txt: not said yet/, both.text);
    // One named is said more of than all are.
    assert.match((await run("bring", c.id, "--take", "two.txt", "--keep", "all")).text, /one\.txt: the one here[\s\S]*two\.txt: theirs/);
    assert.match((await run("bring", c.id, "--take", "two.txt", "--merge", "all")).text, /one\.txt: both changes[\s\S]*two\.txt: theirs/);
    assert.match((await run("bring", c.id, "--take", "two.txt", "--keep", "two.txt")).text, /two\.txt is said twice/);
    assert.equal((await run("bring", c.id, "--put")).code, EXIT.ok);
    assert.equal(readFileSync(join(c.folder, "one.txt"), "utf8"), `${lines.with(2, "theirs").with(27, "mine").join("\n")}\n`);
  });

  test("while the desktop app runs, the yes is the person's press: a link to the sheet, for a reply", async () => {
    const c = await chat();
    setPressKey("the app's");
    try {
      const on = await run("continue", c.id, "--to", "Studio");
      assert.deepEqual([on.code, on.text.includes(`[Continue on another machine](continue:${c.id}/on-${studio.machine.id})`)], [EXIT.needsPerson, true], on.text);
      assert.doesNotMatch(on.text, /choose them in it/);
      const more = await run("continue", c.id, "--to", "Studio", "--folder", c.there, "--take", ".env");
      assert.ok(more.text.includes(`choose them in it: the folder ${c.there}; to send .env too.`), more.text);
      const theirs = await run("continue", "never-here", "--here", "--from", "Studio");
      assert.ok(theirs.text.includes(`[Continue here](continue:never-here/here-${studio.machine.id})`), theirs.text);
    } finally {
      setPressKey("");
    }
  });

  test("typed wrong, or of a chat it is not true of, it is said and nothing is asked", async () => {
    const c = await chat();
    for (const words of [["--to", "Studio", "--here"], ["--folder", "x"], ["--to"], ["--again", "--cancel"], ["--to", "Studio", "--take"], ["--to", "Nowhere"], ["--here"], ["--from", "Studio"], ["--to", "Studio", "--from", "Studio"], ["--here", "--from"]]) {
      const r = await run("continue", c.id, ...words);
      assert.equal(r.code, EXIT.usage, `${words}: ${r.text}`);
    }
    assert.match((await run("continue", c.id, "--cancel")).text, /No move of chat/);
    assert.match((await run("bring", c.id)).text, /is on this machine/);
  });
});
