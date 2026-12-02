// @ts-check
// `filament threads` (the owner's of 12-02: everything new in Filament is reached from the CLI too): a chat's threads and
// its lead, a thread started as its agent's thread tool starts one — held to the tool's checks, the person's yes for a
// folder not the chat's own on the command line —, the chat's letters with its threads; and `filament chat` on a
// thread's stand-in for its chat on another machine says so, never "busy".
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { EXIT } from "../src/cli/client.js";
import { runCli } from "../src/cli/main.js";
import { anthropicReply, startApp, fakeUpstream } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
const git = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", env: GIT_ENV, windowsHide: true }).trim();

describe("filament threads, against a running Filament", () => {
  /** @type {string} */
  let root;
  /** @type {string} */
  let repo;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-cli-threads-"));
    repo = join(root, "repo");
    git(root, ["init", "-q", "-b", "main", repo]);
    writeFileSync(join(repo, "a.txt"), "one\n");
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", "init"]);
    up = await fakeUpstream((/** @type {any} */ call) => (call.kind === "anthropic" ? anthropicReply(call.body?.tools?.length ? "Done." : "A title", { model: "brain-model" }) : undefined));
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-model", upstream: "m", upstreamModel: "brain-model", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(root);
  });

  /** A command as an agent runs it: no terminal. @param {string[]} argv */
  const run = async (argv) => {
    /** @type {{ out: string[], err: string[] }} */
    const said = { out: [], err: [] };
    const term = /** @type {any} */ ({ input: Readable.from([]), output: new PassThrough(), tty: false });
    const code = await runCli(argv, { dataDir: shim.dataDir, term, out: (s) => said.out.push(s), err: (s) => said.err.push(s), write: () => {} });
    return { code, ...said, text: [...said.out, ...said.err].join("\n") };
  };
  /** @returns {any} */
  const app = () => /** @type {any} */ (shim.app);
  /** A chat of its own in the repository's folder. @param {string} title @param {any} [settings] */
  const chat = (title, settings) => String(app().sessions.create({ cwd: repo, model: "brain-model", title, preset: "plain", ...(settings ? { settings } : {}) }).id);
  /** The threads a chat's agent started. @param {string} id @returns {string[]} */
  const threadsOf = (id) => app().memory.archive.threadsOf(id).started.map(String);
  /** A chat at rest: no turn of it runs. @param {string} id */
  const rests = (id) => until(() => !app().sessions.live(id), `chat ${id} at rest`, { timeoutMs: 20_000 });

  // (fails before: yes — no command started a thread or listed a chat's threads: what the thread tool does had no way in
  // from the command line)
  test("a thread started as its agent's tool starts one, on its own branch; the lead lists it, and it names its lead", async () => {
    const lead = chat("Lead");
    const none = await run(["threads", lead]);
    assert.equal(none.code, 0, none.text);
    assert.equal(none.text, `Chat "Lead" (${lead}): no threads. filament threads start ${lead} --brief <words> starts one.`);
    const said = await run(["threads", "start", lead, "--brief", "Review each diff I send you.", "--title", "Advisor"]);
    assert.equal(said.code, 0, said.text);
    const [t] = threadsOf(lead);
    assert.ok(t, "linked to its lead");
    assert.match(said.text, new RegExp(`^Started the thread "Advisor" \\(${t}\\) on \\S*brain-model in .+, on its own branch thread/advisor made from this folder's last commit: it reads its brief now\\. filament threads ${lead} lists it; filament chat --chat ${t} writes in it\\.$`));
    await rests(t);
    const listed = await run(["threads", lead]);
    assert.equal(listed.text, `Chat "Lead" (${lead}): 1 thread\n- ${t}  Advisor  rests · branch thread/advisor`);
    const json = JSON.parse((await run(["threads", "list", lead, "--json"])).out.join("\n"));
    assert.deepEqual(json, { id: lead, title: "Lead", lead: null, threads: [{ id: t, title: "Advisor", state: "rests", branch: "thread/advisor", archived: false }] });
    assert.equal((await run(["threads", t])).text, `Chat "Advisor" (${t}), a thread of "Lead" (${lead}): no threads. filament threads start ${t} --brief <words> starts one.`);
  });

  // (fails before: yes — as above)
  test("a new project folder waits on --yes, nothing started meanwhile; the chat's switch for the tool holds; a brief is needed", async () => {
    const lead = chat("Site lead");
    const fresh = join(root, "site");
    const asked = await run(["threads", "start", lead, "--brief", "Build the site.", "--folder", fresh]);
    assert.equal(asked.code, EXIT.usage, asked.text);
    assert.equal(asked.text, `filament threads: A new project folder, ${fresh}, takes your yes: run it again with --yes to start the thread there.`);
    assert.deepEqual(threadsOf(lead), []);
    assert.equal(existsSync(fresh), false);
    const yes = await run(["threads", "start", lead, "--brief", "Build the site.", "--folder", fresh, "--yes"]);
    assert.equal(yes.code, 0, yes.text);
    assert.match(yes.text, /, a new project the person allowed: it reads its brief now\./);
    assert.equal(existsSync(fresh), true);
    const off = chat("Off", { loop: { tools: { thread: false } } });
    const refused = await run(["threads", "start", off, "--brief", "x"]);
    assert.equal(refused.code, EXIT.failed, refused.text);
    assert.match(refused.text, /the thread tool is switched off for this chat \(its Tools\): switch it on to start one \(HTTP 403\)/);
    const bare = await run(["threads", "start", lead]);
    assert.equal(bare.code, EXIT.usage);
    assert.match(bare.text, /--brief takes the thread's first message/);
  });

  // (fails before: yes — every refusal of a start was answered 409, which the command line reads as a busy chat: exit 5,
  // which a script waits on and tries again; a thread's stand-in started threads here; --yes made a folder for a chat
  // that may only read, and a chat in Full access waited on it, where its agent's tool starts one there unasked)
  test("a refused start ends with exit 1 in its words, never as a busy chat; --yes is judged by the chat's mode as its agent's write there would be", async () => {
    const lead = chat("Strict");
    const bogus = await run(["threads", "start", lead, "--brief", "x", "--effort", "bogus"]);
    assert.equal(bogus.code, EXIT.failed, bogus.text);
    assert.match(bogus.text, /effort is one of .+ \(HTTP 400\)/);
    const standIn = chat("Far lead");
    app().memory.archive.mergeMeta(standIn, { remoteThread: { machine: { id: "m1", name: "Box" }, chat: "c9" } });
    const far = await run(["threads", "start", standIn, "--brief", "x"]);
    assert.equal(far.code, EXIT.failed, far.text);
    assert.match(far.text, /this thread runs on Box, and starts its threads there: write in it there, or send it a letter with the envelope tool \(HTTP 403\)/);
    assert.deepEqual(threadsOf(standIn), []);
    // Read only refuses a write there: refused, whether or not the person said yes, and nothing made.
    const reader = chat("Reader", { loop: { permissions: "read-only" } });
    const shut = join(root, "shut");
    for (const yes of [[], ["--yes"]]) {
      const said = await run(["threads", "start", reader, "--brief", "x", "--folder", shut, ...yes]);
      assert.equal(said.code, EXIT.failed, said.text);
      assert.ok(said.text.includes(`the thread did not start in ${shut}: this chat's mode or one of its rules refuses a write there (HTTP 403)`), said.text);
    }
    assert.equal(existsSync(shut), false);
    assert.deepEqual(threadsOf(reader), []);
    // Full access starts it unasked, as its agent's tool does.
    const full = chat("Full", { loop: { permissions: "auto" } });
    const open = join(root, "open");
    const went = await run(["threads", "start", full, "--brief", "x", "--folder", open]);
    assert.equal(went.code, 0, went.text);
    assert.match(went.text, /, a new project made unasked as this chat's mode lets it: it reads its brief now\./);
    assert.equal(existsSync(open), true);
  });

  // (fails before: yes — as above)
  test("the letters between a chat and its threads, each with whom and which way", async () => {
    const lead = chat("Writer");
    assert.equal((await run(["threads", "start", lead, "--brief", "Say when done.", "--title", "Helper"])).code, 0);
    const [t] = threadsOf(lead);
    await rests(t);
    const sent = app().letters.send(t, { to: lead, subject: "Done", text: "All reviewed.\nMore below." });
    assert.ok(sent.ok, sent.text);
    const said = await run(["threads", "letters", lead]);
    assert.equal(said.code, 0, said.text);
    assert.match(said.text, new RegExp(`^\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d  from "Helper" \\(${t}\\)  Done: All reviewed\\.$`));
    assert.equal((await run(["threads", "letters", chat("Quiet")])).text.endsWith("has no letters with its threads or its lead."), true);
  });

  // (fails before: yes — a stand-in's refusal read as a busy chat: exit 5, which a script waits on and tries again)
  test("filament chat on a thread's stand-in for its chat on another machine says where it runs, and is no busy chat", async () => {
    const standIn = chat("Far");
    app().memory.archive.mergeMeta(standIn, { remoteThread: { machine: { id: "m1", name: "Box" }, chat: "c9" } });
    const said = await run(["chat", "--chat", standIn, "hello"]);
    assert.equal(said.code, EXIT.failed, said.text);
    assert.match(said.text, /this thread runs on Box: write in it there, or send it a letter with the envelope tool \(HTTP 409\)/);
  });
});
