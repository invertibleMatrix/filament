// @ts-check
// `filament chats continue` and `filament chats bring` (cli/continue-tools.js), between two Filaments of their own: a
// chat goes on on another machine and comes home from the command line, each yes to the sheet it was shown; what changed
// there is brought back and taken back; and while the desktop app runs, that yes is the person's press, by a link.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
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

  test("while the desktop app runs, the yes is the person's press: a link to the sheet, for a reply", async () => {
    const c = await chat();
    setPressKey("the app's");
    try {
      const on = await run("continue", c.id, "--to", "Studio");
      assert.deepEqual([on.code, on.text.includes(`[Continue on another machine](continue:${c.id}/on-${studio.machine.id})`)], [EXIT.needsPerson, true], on.text);
    } finally {
      setPressKey("");
    }
  });

  test("typed wrong, or of a chat it is not true of, it is said and nothing is asked", async () => {
    const c = await chat();
    for (const words of [["--to", "Studio", "--here"], ["--folder", "x"], ["--to"], ["--again", "--cancel"], ["--to", "Nowhere"], ["--here"]]) {
      const r = await run("continue", c.id, ...words);
      assert.equal(r.code, EXIT.usage, `${words}: ${r.text}`);
    }
    assert.match((await run("continue", c.id, "--cancel")).text, /No move of chat/);
    assert.match((await run("bring", c.id)).text, /is on this machine/);
  });
});
