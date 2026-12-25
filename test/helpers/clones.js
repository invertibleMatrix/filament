// @ts-check
// Two Filaments of their own, the second with a clone of the first's project: what the tests of a chat that goes on in
// such a clone, and comes home from it, share (app/project-clone.js).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { anthropicReply, fakeUpstream } from "./app.js";
import { moveOver, pairMachines, startTwoMachines } from "./two-machines.js";
import { scratchDir } from "./scratch.js";
import { until } from "./wait.js";

const ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
export const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: ENV, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
let ids = 0;
export const nextId = () => (++ids).toString(16).padStart(32, "c");
export const put = (/** @type {string} */ folder, /** @type {Record<string, string>} */ files) => {
  for (const [p, words] of Object.entries(files)) {
    mkdirSync(join(folder, p, ".."), { recursive: true });
    writeFileSync(join(folder, p), words);
  }
};
export const textOf = (/** @type {string[]} */ ...p) => readFileSync(join(...p), "utf8");
export const commit = (/** @type {string} */ folder, /** @type {Record<string, string>} */ files, /** @type {string} */ words) => (put(folder, files), git(folder, "add", "."), git(folder, "commit", "-qm", words), git(folder, "rev-parse", "HEAD"));
/** How a working folder stands: its commit, what is changed, and what is staged. */
export const standing = (/** @type {string} */ f) => [git(f, "rev-parse", "HEAD"), git(f, "status", "--porcelain"), git(f, "diff"), git(f, "diff", "--cached"), textOf(f, "src/crab.txt")];
/** What stands beside a clone, and what git holds in it for a move. */
export const beside = (/** @type {string} */ there) => [readdirSync(join(there, "..")).filter((f) => f !== "Game").sort(), git(there, "for-each-ref", "--format=%(refname)", "refs/filament")];

/** @param {string} name  its scratch folder's */
export async function startCloned(name) {
  const dir = scratchDir(name);
  /** @type {any[]} */
  const asked = [];
  const up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? (asked.push(c.body), anthropicReply("OK", { model: "m-1" })) : undefined));
  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.memory.autopilot = { enabled: false };
    cfg.memory.capture = { ...cfg.memory.capture, learn: false };
  };
  const overrides = { handover: { restMs: 50, againMs: [200] }, handoverThere: { againMs: [200] } };
  const two = await startTwoMachines({ here: { memory: true, configure, overrides }, there: { memory: true, configure, overrides } });
  /** The way back. */
  const home = { here: two.there, there: two.here, ...(await pairMachines(two.there, two.here)) };
  /** @param {typeof two.here} m @param {string} method @param {string} path @param {any} [body] */
  const call = async (m, method, path, body) => {
    const r = await m.api(path, { method, ...(body === undefined ? {} : { body }) });
    return { status: r.status, body: await r.json() };
  };
  const says = async (/** @type {typeof two.here} */ m, /** @type {string} */ id, /** @type {string} */ content) => (await call(m, "POST", `/api/sessions/${id}/turns`, { content, stream: false })).status;
  const chatIn = async (/** @type {typeof two.here} */ m, /** @type {string} */ cwd) => {
    const id = String((await call(m, "POST", "/api/sessions", { cwd, model: "m-1", preset: "plain" })).body.id);
    assert.equal(await says(m, id, "the boss is a crab"), 200);
    return id;
  };
  let n = 0;
  /** A project here, and a clone of it there, a project of that machine's as well, which stands one commit behind; then work here. */
  const both = async () => {
    const [here, there] = ["here", "there"].map((m) => join(dir, `${m}${n}`, "Game"));
    n++;
    put(here, { "src/crab.txt": "a crab\n", "notes.txt": "notes\n", "old.txt": "old\n", ".gitignore": "dist/\n.env\n" });
    git(here, "init", "-q", "-b", "main");
    git(here, "config", "core.autocrlf", "false");
    git(here, "add", ".");
    git(here, "commit", "-qm", "first");
    mkdirSync(join(there, ".."));
    git(dir, "clone", "-q", "-c", "core.autocrlf=false", here, there);
    await chatIn(two.there, there);
    commit(here, { "src/claw.txt": "a claw\n" }, "claw");
    put(here, { "src/crab.txt": "a staged crab\n" });
    git(here, "add", "src/crab.txt");
    put(here, { "src/crab.txt": "a changed crab\n", "new.txt": "of nobody's\n", "dist/game.exe": "built", ".env": "KEY=1\n" });
    return { here, there, id: await chatIn(two.here, here) };
  };
  /** A move from its sheet to its end; `comes`: asked for by the machine it goes to, the first of `way`; `again`: how often it fails and is tried again. @param {Omit<typeof two, "stop">} way @param {string} id @param {any} [body] @param {{ sheet?: (s: any) => void, pressed?: () => void, comes?: boolean, again?: number }} [o] */
  const moved = async (way, id, body = {}, { sheet, pressed, comes = false, again = 0 } = {}) => {
    const move = moveOver(way, nextId(), { comes });
    const seen = await move.look(id, { ...body, ...(comes ? { at: way.there.machine } : {}) });
    assert.equal(seen.state, "asked", JSON.stringify(seen.error));
    assert.deepEqual(seen.sheet.blockers, []);
    sheet?.(seen.sheet);
    await move.go(seen.print, comes ? { folder: seen.sheet.there.folder } : {});
    pressed?.();
    // The machine that has the chat drives it, and keeps its end.
    let done = /** @type {any} */ (null);
    const ended = () => until(async () => ["done", "failed"].includes((done = (await call(comes ? way.there : way.here, "GET", `/api/moves/${move.transfer}`)).body).state), "the move's end", { timeoutMs: 60_000 });
    for (await ended(); again && done.state === "failed"; again--) (await move.again(), await ended());
    assert.notEqual(done.state, "failed", JSON.stringify(done.error));
    await until(() => ![two.here, two.there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what was kept of the move gone");
    return { transfer: move.transfer, done };
  };
  /** What changed there brought here, of a chat that went by `transfer`: read, then put with `press`. @param {string} transfer */
  const brought = async (transfer) => {
    const at = `/api/moves/${transfer}/bring`;
    const bring = nextId();
    const r = await two.ask("/api/moves/tickets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transfer: bring, role: "source", from: two.here.machine }) });
    const { ticket } = /** @type {any} */ (await r.json());
    const said = await call(two.here, "POST", at, { bring, ways: [{ url: two.there.far, fingerprint: two.remote.fingerprint }], ticket });
    assert.equal(said.status, 200, JSON.stringify(said.body));
    const get = async () => (await call(two.here, "GET", at)).body;
    let b = await get();
    await until(async () => (b = await get()).now?.state !== "reading", "what changed there");
    const over = async (/** @type {string} */ step, /** @type {string} */ state) => {
      assert.equal((await call(two.here, "POST", `${at}/${step}`, { bring })).status, 200);
      await until(async () => (await get()).last?.state === state, `the files ${state}`);
    };
    return { now: b.now, press: () => over("put", "done"), undo: () => over("undo", "undone"), cancel: async () => void (await call(two.here, "POST", `${at}/cancel`, { bring })) };
  };
  const metaOf = (/** @type {typeof two.here} */ m, /** @type {string} */ id) => /** @type {any} */ (m.app.memory.archive?.metaOf(id, ["cwd", "tree"]) ?? {});
  const projectOf = (/** @type {typeof two.here} */ m, /** @type {string} */ id) => m.app.memory.archive?.getProject(String(m.app.memory.archive.chainHead(id)?.project_id))?.cwd;
  const stop = async () => {
    await two.stop();
    await up.close();
  };
  return { dir, two, home, asked, call, says, chatIn, both, moved, brought, metaOf, projectOf, stop };
}
