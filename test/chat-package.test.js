// A chat goes to another machine's archive as a package (src/services/memory/chat-pack.js): packed, taken in and packed
// again it has one digest, the row numbers it names are the other archive's, no key or yes of the person's leaves the
// machine, and one refused or cut short leaves the other archive as it was.
import { test, after, describe } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { createResultStore } from "../src/app/result-store.js";
import { createChatPackages } from "../src/app/sessions/chat-package.js";
import { pathsThere } from "../src/core/chat-rows.js";
import { sha256 } from "../src/core/hash.js";
import { createArtifactStore } from "../src/services/artifacts.js";
import { Archive } from "../src/services/memory/archive.js";
import { openBytes, openText, sealBytes, sealText } from "../src/services/memory/archive-body.js";
import { CHAT_FORMAT, settleChats, settleFiles } from "../src/services/memory/chat-pack.js";
import { createFlowStore } from "../src/services/flow-store.js";
import { createTaskNotes } from "../src/services/task-notes.js";
import { removeDirs } from "./helpers/wait.js";
import { layerAway, layerBack } from "../src/services/session-settings.js";

const root = mkdtempSync(join(tmpdir(), "filament-chat-package-"));
/** @type {any[]} */
const machines = [];
after(async () => {
  for (const m of machines) {
    m.archive.close();
    m.results.close();
  }
  await removeDirs(root);
});

const SECRETS = { token: "tok-NEVER-ON-THE-WIRE", always: "rm -rf NEVER-ALLOWED-THERE", granted: "npm run NEVER-GRANTED-THERE", rule: "NEVER-UNASKED-THERE *", folder: "C:\\NEVER-READ-THERE", hook: "NEVER-RUN-THERE" };
const user = (/** @type {string} */ text) => ({ role: "user", content: [{ type: "text", text }] });
const says = (/** @type {string} */ text) => ({ role: "assistant", content: [{ type: "text", text }] });
const calls = (/** @type {string} */ id, /** @type {string} */ command) => ({ role: "assistant", content: [{ type: "tool_use", id, name: "bash", input: { command } }] });
const answers = (/** @type {string} */ id, /** @type {any} */ content) => ({ role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] });

/** A machine's data folder: its archive, under a key of its own, and its stores. `others` chats have rows there already. */
function machine(/** @type {string} */ name, { others = 0, key = /** @type {Buffer | null} */ (randomBytes(32)) } = {}) {
  const dir = join(root, `${name}-${machines.length}`);
  mkdirSync(dir);
  const archive = new Archive({ file: join(dir, "archive.db"), key, secretKey: key ?? randomBytes(32) });
  const results = createResultStore({ dir: join(dir, "results"), sweepEveryMs: null });
  const notes = createTaskNotes({ dir: join(dir, "task-notes") });
  const artifacts = createArtifactStore({ dataDir: dir, four: () => "k7m2" });
  const flows = createFlowStore({ dir: join(dir, "flows") });
  const m = { dir, archive, results, notes, artifacts, flows, chats: createChatPackages({ archive: () => archive, results, notes, artifacts, flows }) };
  machines.push(m);
  for (let i = 0; i < others; i++) {
    const c = archive.chainForKey(`h:other-${i}`, { cwd: join(dir, `other${i}`), client: "test", model: "m" });
    turn(archive, c.id, `other ${i}`, []);
    archive.addCompaction(c.id, { fromTurn: 1, toTurn: 1, summaryText: `other ${i}, in short`, method: "summary" });
  }
  return m;
}
/** A finished turn. @param {Archive} a @param {string} chat @param {string} text @param {any[]} work */
function turn(a, chat, text, work) {
  const { turnId } = a.beginTurn(chat, { requestId: `r-${text}`, model: "m", upstream: "u", userMessage: user(text) });
  a.addWork(turnId, work);
  a.finishTurn(turnId, { finalMessage: says(`answer to ${text}`), requestId: `f-${text}` });
  return turnId;
}
const run = (/** @type {Archive} */ a, /** @type {string} */ sql, /** @type {any[]} */ ...args) => a.db.prepare(sql).run(...args);
const one = (/** @type {Archive} */ a, /** @type {string} */ sql, /** @type {any[]} */ ...args) => /** @type {any} */ (a.db.prepare(sql).get(...args));

/** A message as it is kept, but for when. */
const kept = (/** @type {Archive} */ a, /** @type {string} */ hash) => ({ ...a.getMessage(hash), createdAt: 0 });

const HOME = "H:\\games\\TinyQuest";
const THERE = "/Users/me/games/TinyQuest";

/** A chat that holds one of everything a package carries. */
async function fullChat(/** @type {ReturnType<typeof machine>} */ m) {
  const a = m.archive;
  const { id } = a.chainForKey("n:full", { cwd: HOME, client: "harness", model: "m" });
  const project = one(a, "SELECT project_id AS p FROM chains WHERE id = ?", id).p;
  const known = a.items.add({ projectId: project, chainId: id, kind: "fact", text: "The boss of level two is a crab.", origin: "person", status: "confirmed" }).id;
  const other = a.chainForKey("n:beside", { cwd: HOME, client: "harness", model: "m" });
  const big = "x".repeat(1_200_000);
  const picture = { type: "image", source: { type: "base64", media_type: "image/png", data: randomBytes(900_000).toString("base64") } };
  const turns = [
    turn(a, id, "one", [calls("tu_1", "ls"), answers("tu_1", "a.js\nb.js")]),
    turn(a, id, "two, with a picture", [calls("tu_2", "shot"), answers("tu_2", [picture])]),
    turn(a, id, "three, kept cut", [calls("tu_3", "cat big"), answers("tu_3", big)]),
    turn(a, id, "four", [calls("tu_4", "ls"), answers("tu_4", "lone \ud83d half, tab\tand\nline")]),
  ];
  const fold = a.compactTurns(id, { turnIds: turns.slice(0, 2), kind: "fold", method: "fold", fromTurn: 1, toTurn: 2 });
  const gone = a.addCompaction(id, { fromTurn: 1, toTurn: 2, summaryText: "undone since", method: "summary" });
  const last = a.addCompaction(id, { fromTurn: 1, toTurn: 3, summaryText: "the first three, in short", method: "summary", attached: "files read again" });
  a.undoCompaction(id, gone.id);
  a.mergeTurnMeta(turns[3], { composed: { compactions: [{ id: gone.id }, { id: last.id }] }, accountRecoveryOf: turns[2], said: { n: 1, head: 1, hash: a.putMessage("user", user("[Filament: said at its start]")).hash, files: { head: last.id } } });

  a.mergeTurnMeta(turns[1], { failed: { cause: "the line broke", kept: { changed: [`${HOME}\\src\\a.js`], unread: [], drift: { sinceList: [["h:/games/tinyquest/src/a.js", `${HOME}\\src\\a.js`]] } } } });

  const talk = [user("look at a.js"), says("looked")].map((x) => a.putMessage(x.role, x).hash);
  const convoHash = a.putMessage("system", { role: "system", content: JSON.stringify({ convo: talk }) }).hash;
  const promptHash = a.putMessage("system", { role: "system", content: "the helper's brief" }).hash;
  a.mergeMeta(id, {
    cwd: HOME, places: [HOME, "C:\\elsewhere"], briefingHead: last.id, instructionsRead: { head: fold.id, root: HOME }, goalPinned: { harness: { head: last.id, text: "goal" } },
    loopPrefix: { head: last.id, hash: sha256("prefix"), build: "b1", context: "c1" }, environment: { system: "Windows" }, agentPrintSent: { head: 0 }, metaParallel: { head: 0 }, goal: { text: "ship it", state: "on" },
    subagentQueue: [{ hash: a.putMessage("user", user("a report that waits")).hash, wakes: false }],
    alwaysRun: [SECRETS.always], shellsRunning: [{ id: "sh1" }], copy: "a-copy-here",
    tree: { snapshotRef: "refs/filament/x", worktree: HOME }, diesAgain: turns[2], takenIn: { by: "codex", turn: turns[1], head: fold.id }, instructionsTold: { head: last.id, hashes: { "AGENTS.md": "h1" } },
    moves: [{ id: "mv1", atTurn: 2, from: { place: "H:\\games\\old", cwd: "H:\\games\\old" }, to: { place: HOME, cwd: HOME }, rounds: { turnId: turns[3], seqs: [0] }, was: { cwd: "H:\\games\\old", worktree: null, places: [HOME] } }],
    graph: { startedAt: 5, goal: "ship", tasks: [{ id: "t1", state: "done", base: { repo: HOME, folder: `${HOME}\\src` } }] }, briefingSeat: { harness: { head: last.id, ids: [`i${known}`] } }, briefingIds: [`i${known}`],
    subagentThreads: [{ id: "sa_00000001", cwd: `${HOME}\\sub`, convoHash, exchanges: [{ promptHash }], grants: { check: [SECRETS.granted] } }],
  });
  a.keepLoopPrefix(id, sha256("prefix"), { system: "you are…", tools: [] });
  a.keepPrompt(id, "harness", { id: "p1", head: last.id, scope: { head: last.id, turn: turns[3], project: "p" }, cuts: turns.map((t, i) => [t, i * 2, i * 2, 0]), answerNotes: [{ ask: turns[0], answer: turns[1] }], messages: [["a"]] });
  a.keepPrompt(id, "gone", { id: "p2", cuts: [[987_654, 0, 0, 0]], messages: [] });
  a.addChainVisual(id, { id: "v1", title: "a map", code: "<svg/>" });
  a.setBlock(id, sha256("one"), `<memory>- [i${known} fact] is kept as read</memory>`, 1, "turn");
  a.setTitle(id, "The full one");
  a.setChainSettings(id, { plugins: { mcp: [{ name: "tracker", url: "https://mcp.example/x", headers: { Authorization: `Bearer ${SECRETS.token}` } }] }, model: { name: "m" },
    loop: { permissions: "ask", rules: [{ tool: "bash", pattern: SECRETS.rule, verdict: "allow" }, { tool: "bash", pattern: "git push*", verdict: "deny" }], addedFolders: [SECRETS.folder] }, subagents: { parallelize: true },
    hooks: [{ on: "turn-end", command: SECRETS.hook }] });
  a.putWithheld(["tu:tu_4", "tu:nobody's"], JSON.stringify({ v: 1, format: "anthropic", prefix: [a.putMessage("assistant", says("memory's own call")).hash] }));
  a.keepLetter({ id: "lt_1", from: id, to: other.id, subject: "hello", text: "a letter", at: 10 });
  a.link(id, other.id, "thread", 1);
  run(a, "INSERT INTO local_texts VALUES (?, ?, 'cue', 1)", id, sha256("cue"));
  run(a, "INSERT INTO learning_spans (chain_id, through_n, learned_n, project_id, cwd) VALUES (?, 2, 2, ?, ?)", id, project, HOME);
  const shown = run(a, "INSERT INTO injections (request_id, chain_id, turn_id, kind, ids_json, tokens, used, created_at) VALUES ('r', ?, ?, 'briefing', ?, 5, 0, 1)", id, turns[1], `["i${known}"]`).lastInsertRowid;
  run(a, "INSERT INTO injection_ids VALUES (?, ?, 1)", shown, `i${known}`);
  run(a, "INSERT INTO outcomes (at, chain_id, turn_id, kind, model, did, counts_json, ended, rounds, calls, tokens_in, tokens_out, ms) VALUES (1, ?, ?, 'chat', 'm', 'built', '{}', 'done', 1, 1, 1, 1, 1)", id, turns[2]);
  run(a, "INSERT INTO round_changes (chain_id, turn_id, seq, place, base, own_json, at) VALUES (?, ?, 0, ?, 'c0', '[\"src/a.js\"]', 3)", id, turns[3], HOME);
  run(a, "INSERT INTO round_windows VALUES (?, 0, 2, 1)", turns[3]);
  const ref = await m.results.put(`chain:${id}`, "a tool's whole answer");
  m.notes.keepNote(id, 5, "t1", { title: "Why", text: "because", by: "agent" });
  m.notes.keepFile(id, 5, "t1", { name: "build.tmp", data: Buffer.from("kept under that name"), by: "agent" });
  const tree = { kind: "worktree", name: "ship", branch: "flow/ship", folder: `${HOME}\\.trees\\ship`, cwd: `${HOME}\\.trees\\ship\\src` };
  for (const chat of [id, other.id]) m.flows.put(chat, /** @type {any} */ ({ id: "fl_1", title: "Ship it", state: "holds", place: tree, steps: [{ boxes: [{ id: "plan", state: "done", place: tree, result: { text: "a plan", at: 7 } }] }] }));
  const made = m.artifacts.publish({ title: "Board", files: [{ path: "index.html", data: Buffer.from("<p>v1</p>") }], by: { chain: id, model: "m", folder: HOME, helper: null, call: null }, who: id });
  assert.ok("artifact" in made);
  return { id, turns, known, last: last.id, gone: gone.id, fold: fold.id, ref, artifact: made.artifact.name, big };
}

const seal = randomBytes(32);
/** A package's rows. */
const rowsIn = (/** @type {string} */ pack, /** @type {any} */ packed) =>
  packed.parts.rows.flatMap((/** @type {string} */ p) => gunzipSync(openBytes(readFileSync(join(pack, "parts", p)), seal)).toString("utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));
const steps = (/** @type {string} */ name) => ({ pack: join(root, `${name}-pack`), at: join(root, `${name}-staged`) });
/** A package changed by a sender that lies: `fn` over the lines of its rows or messages, in one part, all named and sealed as it should be. */
function forge(/** @type {string} */ pack, /** @type {"rows" | "turns"} */ list, /** @type {(lines: string[]) => string[]} */ fn) {
  const packed = JSON.parse(openBytes(readFileSync(join(pack, "chat.bin")), seal).toString("utf8"));
  const lines = packed.parts[list].flatMap((/** @type {string} */ p) => gunzipSync(openBytes(readFileSync(join(pack, "parts", p)), seal)).toString("utf8").split("\n").slice(0, -1));
  const part = Buffer.from(fn(lines).map((l) => `${l}\n`).join(""));
  packed.parts[list] = [sha256(part)];
  packed.digest = sha256(JSON.stringify([CHAT_FORMAT, packed.id, packed.parts]));
  writeFileSync(join(pack, "parts", packed.parts[list][0]), sealBytes(gzipSync(part), seal));
  writeFileSync(join(pack, "chat.bin"), sealBytes(Buffer.from(JSON.stringify(packed)), seal));
}
/** Every row of an archive, by table, for "nothing changed". @param {Archive} a */
const everything = (a) => Object.fromEntries(["chains", "turns", "messages", "compactions", "chain_bulk", "blocks", "last_prompts", "loop_prefixes", "loop_pins", "letters", "links", "injections", "outcomes", "round_changes", "withheld", "fts_text"].map((t) => [t, one(a, `SELECT COUNT(*) AS n FROM ${t}`).n]));

describe("a chat's package", () => {
  for (const [name, key] of /** @type {[string, Buffer | null][]} */ ([["sealed archives", randomBytes(32)], ["plaintext archives", null]]))
    test(`${name}: packed, taken in and packed again, it is the same chat, each number the other archive's`, async () => {
      const here = machine("here", { others: 2, key }), there = machine("there", { others: 7, ...(key ? {} : { key: null }) });
      const was = await fullChat(here);
      const { pack, at } = steps(`same-${key ? 1 : 0}`);
      const packed = await here.chats.pack([was.id], { out: pack, seal });
      assert.equal(packed.counts.turns, 4);
      assert.equal(packed.unread, 0);
      assert.deepEqual(packed.servers, ["tracker"], "the server that needs its sign-in there is named");
      assert.deepEqual(packed.stays, ["alwaysRun", "grants", "loop.rules", "loop.addedFolders", "subagents.parallelize", "hooks"], "and each standing yes that stays");

      const before = everything(there.archive);
      const staged = await there.chats.stage({ from: pack, seal, at });
      assert.equal(staged.digest, packed.digest);
      assert.deepEqual(everything(there.archive), before, "a staged chat is not in the machine's archive");

      const project = there.archive.ensureProject(THERE).id;
      const o = { at, ids: [was.id], transfer: "t1", projects: [project], homes: [{ was: HOME, now: THERE }] };
      assert.deepEqual(await there.chats.settle(o), { put: true, apart: [] });
      const a = there.archive, chat = a.getChain(was.id), turns = a.getTurns(was.id);
      const [fold, last] = a.getCompactions(was.id).map((c) => c.id);
      assert.notEqual(last, was.last, "the other archive gives its own numbers");
      assert.equal(chat.project_id, project);
      assert.deepEqual([chat.meta.briefingHead, chat.meta.loopPrefix.head, chat.meta.goalPinned.harness.head, chat.meta.briefingSeat.harness.head], [last, last, last, last]);
      assert.equal(chat.meta.metaParallel.head, 0, "before the first stays before the first");
      const { takenIn, diesAgain, moves: [moved] } = chat.meta;
      assert.deepEqual([chat.meta.instructionsRead, chat.meta.instructionsTold, chat.meta.environment, chat.meta.agentPrintSent, chat.meta.loopPrefix.context], [undefined, undefined, undefined, undefined, null], "what its prompt was told of that machine is read anew here");
      assert.notDeepEqual(turns.map((t) => t.id), was.turns);
      assert.deepEqual([takenIn.turn, takenIn.head, diesAgain, moved.rounds.turnId, turns[3].meta.accountRecoveryOf], [turns[1].id, fold, turns[2].id, turns[3].id, turns[2].id]);
      assert.deepEqual(turns.map((t) => t.meta.compacted?.id), [fold, fold, undefined, undefined]);
      const [undone, stands] = turns[3].meta.composed.compactions.map((/** @type {any} */ c) => c.id);
      assert.equal(stands, last);
      assert.ok(undone > fold && undone < last && !one(a, "SELECT 1 FROM compactions WHERE id = ?", undone), "an undone one keeps its place, and names no row");
      const next = a.addCompaction(was.id, { fromTurn: 4, toTurn: 4, summaryText: "later", method: "summary" });
      assert.ok(next.id > last);
      a.undoCompaction(was.id, next.id);
      const prompt = a.lastPrompt(was.id, "harness");
      assert.deepEqual(prompt.cuts.map((/** @type {any} */ c) => c[0]), turns.map((t) => t.id));
      assert.deepEqual([prompt.head, prompt.scope.turn, prompt.answerNotes[0]], [last, turns[3].id, { ask: turns[0].id, answer: turns[1].id }]);
      assert.equal(a.lastPrompt(was.id, "gone"), null, "one that names a turn the chat has not got is left out");

      // What it holds reads as it did.
      const old = here.archive.getTurns(was.id);
      for (const [i, t] of turns.entries()) for (const h of [t.user_hash, ...t.work, t.final_hash]) assert.deepEqual(kept(a, h), kept(here.archive, h), `turn ${i + 1}`);
      assert.deepEqual(turns.map((t) => [t.n, t.started_at, t.ended_at, t.work]), old.map((t) => [t.n, t.started_at, t.ended_at, t.work]));
      assert.equal(a.getMessage(turns[2].work[1]).truncated, true);
      const [helper] = chat.meta.subagentThreads;
      const convo = JSON.parse(a.getMessage(helper.convoHash).message.content).convo;
      assert.deepEqual(convo.map((/** @type {string} */ h) => a.getMessage(h).message), [user("look at a.js"), says("looked")]);
      assert.ok(a.getMessage(helper.exchanges[0].promptHash) && a.getMessage(chat.meta.subagentQueue[0].hash) && a.getMessage(chat.meta.visuals[0].hash));
      assert.deepEqual([...a.withheldFor(["tu:tu_4", "tu:nobody's"]).keys()], ["tu:tu_4"], "another chat's is not taken along");
      assert.ok(a.getMessage(a.withheldFor(["tu:tu_4"]).get("tu:tu_4").prefix[0]));
      assert.equal(a.lettersOf(was.id)[0].text, "a letter");
      assert.deepEqual(a.readLoopPrefix(was.id, sha256("prefix")), { system: "you are…", tools: [] });
      assert.deepEqual([chat.meta.tree, moved.to, moved.was.places, moved.from.cwd], [{ snapshotRef: "refs/filament/x", worktree: THERE }, { place: THERE, cwd: THERE }, [THERE], "H:\\games\\old"]);
      assert.deepEqual([chat.meta.graph.tasks[0].base, turns[1].meta.failed.kept.changed], [{ repo: THERE, folder: `${THERE}/src` }, [`${THERE}/src/a.js`]]);
      assert.deepEqual([chat.meta.cwd, chat.meta.places, helper.cwd, one(a, "SELECT place FROM round_changes WHERE chain_id = ?", was.id).place], [THERE, [THERE, "C:\\elsewhere"], `${THERE}/sub`, THERE]);
      assert.equal(chat.settings.plugins.mcp[0].headers.Authorization, "");
      assert.deepEqual(chat.settings.loop, { permissions: "ask", rules: [{ tool: "bash", pattern: "git push*", verdict: "deny" }] }, "its mode and what it forbids go with it");
      assert.ok(one(a, "SELECT COUNT(*) AS n FROM fts_text WHERE chain_id = ?", was.id).n >= 8, "its words are searched there");
      assert.equal(there.notes.note(was.id, 5, "t1", "Why")?.text, "because");
      assert.equal(there.artifacts.get(was.artifact)?.versions.length, 1);
      const [file] = there.notes.list(was.id, 5, "t1").files;
      assert.equal(readFileSync(join(/** @type {string} */ (there.notes.folder(was.id)), "5", "t1", "files", file.name), "utf8"), "kept under that name", "a file named as a half-written one is may be a real one");
      assert.equal(there.results.get(`chain:${was.id}`, was.ref), "a tool's whole answer");

      const [flow] = there.flows.list(was.id);
      for (const place of [flow.place, flow.steps[0].boxes[0].place]) assert.deepEqual(place, { kind: "worktree", name: "ship", branch: "flow/ship", folder: `${THERE}/.trees/ship`, cwd: `${THERE}/.trees/ship/src` });
      assert.deepEqual([flow.state, flow.steps[0].boxes[0].result, there.flows.chats()], ["holds", { text: "a plan", at: 7 }, [was.id]], "its flows, and no other chat's");

      // Asked again by the same transfer it changes nothing.
      const now = everything(a);
      assert.deepEqual(await there.chats.settle(o), { put: false, apart: [] });
      assert.deepEqual(everything(a), now);
    });

  test("settled in an archive with other rows and its folders the same, it packs to the digest it came with", async () => {
    const here = machine("round", { others: 2 }), there = machine("round-there", { others: 5 });
    const { id } = await fullChat(here);
    const { pack, at } = steps("round");
    const packed = await here.chats.pack([id], { out: pack, seal });
    await there.chats.stage({ from: pack, seal, at });
    await there.chats.settle({ at, ids: [id], transfer: "t1", projects: [there.archive.ensureProject(THERE).id], homes: [] });
    const again = await there.chats.pack([id], { out: `${pack}-back`, seal });
    assert.deepEqual(rowsIn(`${pack}-back`, again), rowsIn(pack, packed));
    assert.equal(again.digest, packed.digest);
  });

  test("a chat that comes back takes the place of the copy it left: its turns keep their numbers, and what the person allowed it here holds again", async () => {
    const here = machine("back", { others: 2 }), there = machine("back-there", { others: 5 });
    const was = await fullChat(here), { id } = was, a = here.archive;
    const { pack, at } = steps("back");
    const left = { chat: a.getChain(id), indexed: a.db.prepare("SELECT turn_id, role, text FROM fts_text WHERE chain_id = ? ORDER BY turn_id, role").all(id) };
    run(a, "UPDATE items SET turn_id = ? WHERE id = ?", was.turns[1], was.known);
    await here.chats.pack([id], { out: pack, seal });
    await there.chats.stage({ from: pack, seal, at });
    const homes = [{ was: HOME, now: THERE }];
    await there.chats.settle({ at, ids: [id], transfer: "t1", projects: [there.archive.ensureProject(THERE).id], homes });

    // It goes on there: a turn more, its last one said anew, and a note written over.
    const b = there.archive, [, , , fourth] = b.getTurns(id);
    run(b, "UPDATE turns SET final_hash = ? WHERE id = ?", b.putMessage("assistant", says("another answer to four")).hash, fourth.id);
    turn(b, id, "five, said there", []);
    there.notes.keepNote(id, 5, "t1", { title: "Why", text: "for another reason", by: "agent" });
    there.flows.put(id, /** @type {any} */ ({ ...there.flows.list(id)[0], state: "done" }));
    assert.equal(b.getChain(id).meta.alwaysRun, undefined);
    const packed = await there.chats.pack([id], { out: `${pack}-2`, seal });
    await here.chats.stage({ from: `${pack}-2`, seal, at: `${at}-2` });
    const o = { at: `${at}-2`, ids: [id], transfer: "t2", projects: [String(left.chat.project_id)], homes: [{ was: THERE, now: HOME }] };
    const before = everything(a);
    await assert.rejects(here.chats.settle(o), { code: "THERE" }, "only where the caller knows that it left");
    assert.deepEqual(everything(a), before);
    assert.deepEqual(await here.chats.settle({ ...o, back: true }), { put: true, apart: [] });

    const chat = a.getChain(id), turns = a.getTurns(id);
    assert.deepEqual(turns.slice(0, 4).map((t) => t.id), was.turns);
    assert.ok(turns.length === 5 && turns[4].id > was.turns[3]);
    assert.equal(one(a, "SELECT turn_id AS t FROM items WHERE id = ?", was.known).t, was.turns[1], "a memory names the turn it named");
    assert.deepEqual([chat.settings, chat.meta.alwaysRun, chat.meta.subagentThreads[0].grants], [left.chat.settings, left.chat.meta.alwaysRun, { check: [SECRETS.granted] }]);
    assert.deepEqual([chat.meta.cwd, chat.meta.subagentThreads[0].cwd], [HOME, `${HOME}\\sub`]);
    const indexed = a.db.prepare("SELECT turn_id, role, text FROM fts_text WHERE chain_id = ? ORDER BY turn_id, role").all(id);
    assert.deepEqual(indexed.slice(0, 6), left.indexed.slice(0, 6), "each turn is in the index once");
    assert.deepEqual(indexed.slice(6).map((r) => r.text), ["another answer to four", "four", "answer to five, said there", "five, said there"]);
    assert.equal(here.notes.note(id, 5, "t1", "Why")?.text, "for another reason");
    assert.deepEqual(here.flows.list(id).map((f) => f.state), ["done"]);
    for (const table of ["compactions", "injections", "outcomes", "round_changes", "blocks", "local_texts", "learning_spans"]) assert.equal(one(a, `SELECT COUNT(*) AS n FROM ${table} WHERE chain_id = ?`, id).n, one(b, `SELECT COUNT(*) AS n FROM ${table} WHERE chain_id = ?`, id).n, table);
    const again = await here.chats.pack([id], { out: `${pack}-3`, seal });
    assert.deepEqual([again.counts.turns, again.counts.memories], [packed.counts.turns, packed.counts.memories]);
    assert.deepEqual(await here.chats.settle({ ...o, back: true }), { put: false, apart: [] }, "done once");
  });

  test("a message and a note the chat took are known there by the names they were sent by", async () => {
    const here = machine("names"), there = machine("names-there");
    const { id } = here.archive.chainForKey("n:names", { cwd: HOME, client: "harness", model: "m" });
    const asked = { requestId: "r-1", model: "m", upstream: "u", userMessage: user("build it"), send: "phone-message" };
    const { turnId } = here.archive.beginTurn(id, asked);
    here.archive.keepSent(id, "phone-note", { run: "run-1", message: { id: "m1" } });
    here.archive.finishTurn(turnId, { finalMessage: says("built"), requestId: "r-1" });
    const { pack, at } = steps("names");
    await here.chats.pack([id], { out: pack, seal });
    await there.chats.stage({ from: pack, seal, at });
    await there.chats.settle({ at, ids: [id], transfer: "t1", projects: [there.archive.ensureProject(THERE).id], homes: [{ was: HOME, now: THERE }] });
    for (const { archive } of [here, there]) {
      assert.deepEqual(archive.sentAs(id, "phone-message"), { turn: 1, requestId: "r-1" });
      assert.deepEqual(archive.sentAs(id, "phone-note"), { run: "run-1", message: { id: "m1" } });
      assert.equal(archive.sentAs(id, "phone-other"), null);
    }
    assert.deepEqual(there.archive.getTurns(id)[0].meta.sends, ["phone-message"], "the note is no message the turn began with");
  });

  test("a turn with no mark of who began it is read as it was where the chat came from, in its forks too", async () => {
    const here = machine("since"), there = machine("since-there", { others: 1 });
    here.archive.schemaMetaSet("bySince", 12_345);
    const { id } = await fullChat(here);
    const { pack, at } = steps("since");
    await here.chats.pack([id], { out: pack, seal });
    await there.chats.stage({ from: pack, seal, at });
    await there.chats.settle({ at, ids: [id], transfer: "t1", projects: [there.archive.ensureProject(THERE).id], homes: [] });
    const a = there.archive, fork = a.forkChain(id, { atTurn: 2, key: "n:forked" });
    assert.deepEqual([a.bySince(id), a.bySince(fork.id)], [12_345, 12_345]);
    assert.ok(a.bySince(/** @type {string} */ (a.chainIdForKey("h:other-0"))) > 12_345, "every other chat's is the archive's own");
  });

  test("a sender that lies plants nothing: a message under another's hash, a file named twice, a line that is none", async () => {
    const here = machine("lies"), there = machine("lies-there", { others: 1 });
    const { id } = await fullChat(here);
    const before = everything(there.archive);
    const message = (/** @type {any} */ truncated) => (/** @type {string[]} */ [first, ...rest]) => {
      const [head, text] = first.split("\t");
      const other = text.replace("one", "two");
      return [`${JSON.stringify({ ...JSON.parse(head), truncated, own: sha256(other) })}\t${other}`, ...rest];
    };
    const twice = (/** @type {string[]} */ lines) => [...lines, /** @type {string} */ (lines.find((l) => l.startsWith('["file"')))];
    for (const [name, list, fn, code] of /** @type {[string, "rows" | "turns", (lines: string[]) => string[], string][]} */ ([["planted", "turns", message(0), "DAMAGED"], ["planted by a word for no", "turns", message("0"), "DAMAGED"], ["twice", "rows", twice, "NAMES"], ["torn", "rows", (/** @type {string[]} */ l) => [...l, '["turn",{'], "DAMAGED"]])) {
      const { pack, at } = steps(`lies-${name}`);
      await here.chats.pack([id], { out: pack, seal });
      forge(pack, list, fn);
      await assert.rejects(there.chats.stage({ from: pack, seal, at }), { code }, name);
    }
    assert.deepEqual(everything(there.archive), before);
  });

  test("its memories go with it, each with its history, files and calls: its project's, those of every project it was shown, no always-allow", async () => {
    const here = machine("memories"), there = machine("memories-there", { others: 1 });
    const { id, known, turns } = await fullChat(here);
    const a = here.archive, b = there.archive;
    const project = one(a, "SELECT project_id AS p FROM chains WHERE id = ?", id).p;
    const add = (/** @type {string} */ text, o = {}) => a.items.add({ projectId: project, chainId: id, kind: "fact", text, origin: "model", status: "inferred", ...o }).id;
    const old = add("The save file is save.json.", { turnId: turns[1] });
    const now = add("The save file is save.dat.", { turnId: turns[2], quoted: { quote: "it is save.dat", turn: 3, by: "model" } });
    a.items.setStatus(old, "superseded", { by: "model", reason: `see i${now}`, replacement: now });
    a.anchors.add(now, [{ path: `${HOME}\\src\\save.js`, name: "src/save.js", kind: "file", hash: "h", size: 1, mtime: 2, symbols: ["save"] }, { path: "D:\\tools\\x.js", name: "x.js", kind: "file", symbols: [] }, { path: `${HOME}\\dist\\save.js`, name: "dist/save.js", kind: "file", symbols: [] }]);
    a.triggers.set(now, "words", [{ tool: "bash", shape: "rm", args: "save.dat" }]);
    const everywhere = add("The person writes Urdu.", { projectId: null, chainId: "elsewhere" });
    const unseen = add("Said in every project, never to this chat.", { projectId: null, chainId: "elsewhere" });
    const allowed = add("bash npm test", { kind: "permission", status: "confirmed" });
    const others = add("Another project's.", { projectId: a.ensureProject("H:\\games\\Else").id, chainId: "elsewhere" });
    a.injections.add({ requestId: null, chainId: id, turnId: turns[3], kind: "search", ids: [`i${everywhere}`, `i${others}`, `i${allowed}`], tokens: 1 });
    const taken = b.items.add({ projectId: b.ensureProject("/Users/me/else").id, chainId: "x", kind: "fact", text: "A memory there has the first number.", origin: "model" }).id;
    assert.equal(taken, known);

    // Its folder stands there as the copy left it: git ignores one of the files, so it has not come.
    const copy = join(root, "memories-home");
    mkdirSync(join(copy, "src"), { recursive: true });
    writeFileSync(join(copy, "src", "save.js"), "save");
    const { pack, at } = steps("memories");
    const packed = await here.chats.pack([id], { out: pack, seal });
    assert.deepEqual([packed.counts.memories, packed.counts.memoriesStay], [4, 2]);
    assert.ok(!JSON.stringify(rowsIn(pack, packed)).includes("npm test") && !JSON.stringify(rowsIn(pack, packed)).includes("never to this chat"));
    await there.chats.stage({ from: pack, seal, at });
    const home = b.ensureProject(copy).id;
    await there.chats.settle({ at, ids: [id], transfer: "t1", projects: [home], homes: [{ was: HOME, now: copy }] });

    const got = (/** @type {number} */ n) => /** @type {any} */ (b.items.get(Number(String(b.refs.here(id, `i${n}`)).slice(1))));
    assert.equal(b.items.get(taken).text, "A memory there has the first number.");
    for (const n of [known, old, now, everywhere]) {
      const { id: _a, project_id: p, chain_id: _c, turn_id: _t, superseded_by: _s, ...was } = a.items.get(n);
      const { id: _b, project_id, chain_id: _d, turn_id: _u, superseded_by: _v, ...is } = got(n);
      assert.deepEqual(is, was);
      assert.equal(project_id, p === null ? null : home);
    }
    const at2 = b.getTurns(id).map((t) => t.id);
    assert.deepEqual([got(old).turn_id, got(now).turn_id, got(old).superseded_by], [at2[1], at2[2], got(now).id]);
    const events = b.items.events(got(old).id);
    assert.deepEqual(events.map((e) => [e.action, e.by]), a.items.events(old).map((e) => [e.action, e.by]));
    assert.deepEqual([events.at(-1).reason, events.at(-1).detail.replacement], [`see i${got(now).id}`, got(now).id], "its history names it by its number there");
    assert.equal(b.items.events(got(now).id)[0].detail.turn, 3, "the person said it in turn three there too");
    assert.deepEqual(b.anchors.of(got(now).id).map((x) => x.path), [join(copy, "src", "save.js")], "a file that has not come is not looked for there");
    assert.deepEqual(b.triggers.of(got(now).id).map((t) => [t.tool, t.shape, t.args]), [["bash", "rm", "save.dat"]]);
    for (const n of [others, allowed]) assert.equal(b.refs.here(id, `i${n}`), null);
    const chat = b.getChain(id), first = `i${got(known).id}`;
    assert.deepEqual([chat.meta.briefingIds, chat.meta.briefingSeat.harness.ids], [[first], [first]]);
    assert.deepEqual(new Set(b.injections.shownIn(id, 0)), new Set([first, `i${got(everywhere).id}`]));
    assert.ok(b.db.prepare("SELECT COUNT(*) AS n FROM engine_outbox WHERE op = 'mirror' AND item_id = ?").get(got(now).id)?.n, "the engine there is to have its copy");

    // Sent on as it is there, it is one more machine's chat with the numbers it always knew.
    const third = machine("memories-third"), on = steps("memories-on");
    await there.chats.pack([id], { out: on.pack, seal });
    await third.chats.stage({ from: on.pack, seal, at: on.at });
    await third.chats.settle({ at: on.at, ids: [id], transfer: "t2", projects: [third.archive.ensureProject(HOME).id], homes: [{ was: copy, now: HOME }] });
    const c = third.archive;
    assert.equal(c.items.get(Number(String(c.refs.here(id, `i${now}`)).slice(1)))?.text, "The save file is save.dat.");
    assert.equal(c.refs.here(id, `i${others}`), null);

    // What no archive holds is refused: an always-allow, a number none gives, a standing none has.
    const planted = [[/"kind":"fact"/, '"kind":"permission"'], [/"n":\d+/, `"n":${Number.MAX_SAFE_INTEGER}`], [/"n":\d+/, '"n":1000000007'], [/"status":"\w+"/, '"status":"mine"'], [/"origin":"\w+"/, '"origin":"god"']];
    for (const [i, [what, by]] of /** @type {[RegExp, string][]} */ (planted).entries()) {
      const bad = join(root, `memories-bad-${i}`);
      await here.chats.pack([id], { out: bad, seal });
      forge(bad, "rows", (lines) => lines.map((l) => (l.startsWith('["memory"') ? l.replace(what, by) : l)));
      await assert.rejects(third.chats.stage({ from: bad, seal, at: `${on.at}-${i}` }), { code: "DAMAGED" }, by);
    }
  });

  test("a session taken in on both machines stays two chats, and another chat's artifact of that name stays its own", async () => {
    const here = machine("both"), there = machine("both-there");
    const { id } = await fullChat(here);
    here.archive.rekeyChain(id, "cc:one-session");
    const own = there.archive.chainForKey("cc:one-session", { cwd: THERE, client: "claude-code", model: "m" });
    const files = [{ path: "index.html", data: Buffer.from("<p>theirs</p>") }];
    const theirs = there.artifacts.publish({ title: "Board", files, by: { chain: own.id, model: "m", folder: THERE, helper: null, call: null }, who: own.id });
    assert.ok("artifact" in theirs);
    const { name } = theirs.artifact;
    const next = here.artifacts.publish({ name, files, by: { chain: id, model: "m", folder: HOME, helper: null, call: null }, who: id });
    assert.ok("artifact" in next && next.artifact.versions.length === 2);
    const { pack, at } = steps("both");
    await here.chats.pack([id], { out: pack, seal });
    await there.chats.stage({ from: pack, seal, at });
    const { apart } = await there.chats.settle({ at, ids: [id], transfer: "t1", projects: [there.archive.ensureProject(THERE).id], homes: [] });
    assert.deepEqual(apart, [name], "said, so the person hears of it");
    assert.equal(there.archive.chainIdForKey("cc:one-session"), own.id);
    assert.equal(there.archive.getChain(id).key, `n:${id}`);
    assert.deepEqual(there.artifacts.get(name)?.versions.map((v) => v.by?.chain), [own.id]);
  });

  test("cut after its files were moved, the next settling still tells the stores what came", async () => {
    const here = machine("late"), there = machine("late-there");
    const { id, artifact } = await fullChat(here);
    const { pack, at } = steps("late");
    await here.chats.pack([id], { out: pack, seal });
    await there.chats.stage({ from: pack, seal, at });
    const project = there.archive.ensureProject(THERE).id;
    assert.deepEqual([there.artifacts.list(), there.artifacts.get(artifact), there.archive.getChain(id)], [[], null, null], "each store has looked");
    // What a settling that ended there leaves: its rows and its files in, its turns not searched, and no store told.
    const [db, chat] = [new DatabaseSync(there.archive.file), new DatabaseSync(join(at, "chat.db"), { readOnly: true })];
    settleChats(db, join(at, "chat.db"), chat, there.archive, { ids: [id], projects: [project], meta: { arrived: { transfer: "t1" } } });
    settleFiles(join(at, "files"), [{ name: "artifacts", dir: there.artifacts.dir }]);
    db.close();
    chat.close();
    assert.equal((await there.chats.settle({ at, ids: [id], transfer: "t1", projects: [project], homes: [] })).put, false);
    assert.equal(there.artifacts.get(artifact)?.versions.length, 1);
    assert.equal(there.artifacts.list().length, 1);
    assert.ok(one(there.archive, "SELECT COUNT(*) AS n FROM fts_text WHERE chain_id = ?", id).n >= 8);
  });

  test("what a store is writing as the chat is packed is no file of it", async () => {
    const here = machine("half");
    const { id, artifact } = await fullChat(here);
    const { pack } = steps("half");
    const first = await here.chats.pack([id], { out: pack, seal });
    const notes = /** @type {string} */ (here.notes.folder(id)), made = join(here.artifacts.dir, artifact);
    mkdirSync(join(made, ".v2.4242.ab12.tmp"));
    for (const at of [join(made, ".v2.4242.ab12.tmp", "index.html"), join(made, "artifact.json.4242.tmp"), join(notes, "5", "t1", "index.json.4242.tmp"), join(here.results.folder(`chain:${id}`), ".r1.txt.4242.7.part")]) writeFileSync(at, "half");
    assert.equal((await here.chats.pack([id], { out: pack, seal })).digest, first.digest);
    });

  test("no key, sign-in or yes of the person's is in it, and the parts are sealed", async () => {
    const here = machine("secret");
    const { id } = await fullChat(here);
    const { pack } = steps("secret");
    const packed = await here.chats.pack([id], { out: pack, seal });
    let all = JSON.stringify(packed);
    for (const p of readdirSync(join(pack, "parts"))) {
      const bytes = readFileSync(join(pack, "parts", p));
      assert.ok(!bytes.includes("answer to one"));
      all += gunzipSync(openBytes(bytes, seal)).toString("utf8");
    }
    assert.ok(all.includes("answer to one") && all.includes("tracker"));
    for (const [what, words] of Object.entries(SECRETS)) assert.ok(!all.includes(words), `${what} stays`);
    assert.ok(!all.includes("shellsRunning"));
  });

  test("packed again after one more turn, only what that turn changed is written", async () => {
    const here = machine("again");
    const { id } = await fullChat(here);
    const { pack } = steps("again");
    const first = await here.chats.pack([id], { out: pack, seal });
    const parts = join(pack, "parts");
    const were = new Set(readdirSync(parts));
    assert.equal((await here.chats.pack([id], { out: pack, seal })).digest, first.digest);
    assert.deepEqual(new Set(readdirSync(parts)), were);
    turn(here.archive, id, "five", []);
    const next = await here.chats.pack([id], { out: pack, seal });
    assert.notEqual(next.digest, first.digest);
    assert.deepEqual(new Set(readdirSync(parts)), new Set(Object.values(next.parts).flat()), "what it no longer names is gone");
    assert.deepEqual(next.parts.files, first.parts.files);
  });

  test("a package that was changed, or is of another version, is refused, and the archive there is as it was", async () => {
    const here = machine("bad"), there = machine("bad-there", { others: 1 });
    const { id } = await fullChat(here);
    const { pack, at } = steps("bad");
    const packed = await here.chats.pack([id], { out: pack, seal });
    const before = everything(there.archive);
    const part = join(pack, "parts", packed.parts.kept[0]);
    const whole = readFileSync(part);
    for (const [bytes, why] of /** @type {[Buffer, string][]} */ ([[whole.subarray(0, whole.length - 9), "cut"], [readFileSync(join(pack, "parts", packed.parts.rows[0])), "another part's bytes"]])) {
      writeFileSync(part, bytes);
      await assert.rejects(there.chats.stage({ from: pack, seal, at }), { code: "DAMAGED" }, why);
    }
    writeFileSync(part, whole);
    await assert.rejects(there.chats.stage({ from: pack, seal: randomBytes(32), at }), { code: "DAMAGED" }, "another transfer's seal");
    assert.deepEqual(everything(there.archive), before);
  });

  test("a chat of that id there is never written over, and a settling cut short goes on to the whole", async () => {
    const here = machine("cut"), there = machine("cut-there", { others: 3 });
    const { id } = await fullChat(here);
    const { pack, at } = steps("cut");
    await here.chats.pack([id], { out: pack, seal });
    await there.chats.stage({ from: pack, seal, at });
    const project = there.archive.ensureProject(THERE).id;
    const o = { at, ids: [id], transfer: "t1", projects: [project], homes: [] };

    const stop = new AbortController();
    const cut = there.chats.settle({ ...o, signal: stop.signal });
    stop.abort(new Error("Filament is stopping"));
    await assert.rejects(cut, /Filament is stopping/);
    assert.equal(there.archive.getChain(id), null, "cut short, it is not there at all");
    assert.deepEqual(await there.chats.settle(o), { put: true, apart: [] });
    assert.equal(there.archive.getTurns(id).length, 4);

    const now = everything(there.archive);
    await assert.rejects(there.chats.settle({ ...o, transfer: "t2" }), { code: "THERE" });
    assert.deepEqual(everything(there.archive), now);
    there.archive.putMessage("user", user("the archive is free to write"));
  });

  test("a message kept cut there is made whole by the chat's own", async () => {
    const here = machine("whole"), there = machine("whole-there");
    const { id } = here.archive.chainForKey("n:whole", { cwd: HOME, client: "harness", model: "m" });
    const text = "y".repeat(5000);
    turn(here.archive, id, "one", [calls("tu_9", "cat"), answers("tu_9", text)]);
    const hash = sha256(JSON.stringify(answers("tu_9", text)));
    there.archive.caps.messageBytes = 100;
    there.archive.putMessage("user", answers("tu_9", text));
    assert.equal(there.archive.getMessage(hash)?.truncated, true);
    const { pack, at } = steps("whole");
    await here.chats.pack([id], { out: pack, seal });
    await there.chats.stage({ from: pack, seal, at });
    await there.chats.settle({ at, ids: [id], transfer: "t1", projects: [there.archive.ensureProject(THERE).id], homes: [] });
    assert.deepEqual(kept(there.archive, hash), kept(here.archive, hash));
  });

  test("a chat of 70,000 messages goes while the server answers", async () => {
    const here = machine("long"), there = machine("long-there");
    const a = here.archive;
    const { id } = a.chainForKey("n:long", { cwd: HOME, client: "harness", model: "m" });
    const put = a.db.prepare("INSERT INTO messages (hash, role, kind, bytes, truncated, body, created_at) VALUES (?, ?, ?, ?, 0, ?, 0)");
    for (let t = 0; t < 70; t++) {
      const { turnId } = a.beginTurn(id, { requestId: `r${t}`, model: "m", upstream: "u", userMessage: user(`ask ${t}`) });
      const work = [];
      a.db.exec("BEGIN");
      for (let i = 0; i < 500; i++)
        for (const m of [calls(`c${t}-${i}`, `cat src/part-${i}.js`), answers(`c${t}-${i}`, `line ${t}.${i} of the file `.repeat(12))]) {
          const json = JSON.stringify(m);
          work.push(sha256(json));
          put.run(sha256(json), m.role, m.role === "user" ? "tool_result" : "tool_use", Buffer.byteLength(json), sealText(json, a.key));
        }
      a.db.exec("COMMIT");
      run(a, "UPDATE turns SET work_json = ? WHERE id = ?", JSON.stringify(work), turnId);
      a.finishTurn(turnId, { finalMessage: says(`done ${t}`), requestId: `f${t}` });
    }
    // Each machine's own thread meanwhile, writing its archive as a server does.
    const beside = there.archive.chainForKey("n:beside", { cwd: HOME, client: "harness", model: "m" });
    let worst = 0, last = performance.now(), n = 0;
    const timer = setInterval(() => {
      there.archive.putMessage("user", user(`meanwhile ${n++}`));
      there.archive.mergeMeta(beside.id, { mark: n });
      worst = Math.max(worst, performance.now() - last - 5);
      last = performance.now();
    }, 5);
    const { pack, at } = steps("long");
    try {
      const packed = await here.chats.pack([id], { out: pack, seal });
      assert.equal(packed.counts.messages, 70 * 1002);
      await there.chats.stage({ from: pack, seal, at });
      await there.chats.settle({ at, ids: [id], transfer: "t1", projects: [there.archive.ensureProject(THERE).id], homes: [] });
    } finally {
      clearInterval(timer);
    }
    assert.ok(n > 50 && worst < 1000, `the server's thread waited ${Math.round(worst)} ms at most`);
    assert.equal(there.archive.getTurns(id).length, 70);
    assert.equal(openText(one(there.archive, "SELECT body FROM messages WHERE hash = ?", sha256(JSON.stringify(says("done 69")))).body, there.archive.key), JSON.stringify(says("done 69")));
    assert.ok(existsSync(join(at, "chat.db")));
  });
});

test("a path stands in the copy of the folder it was in, joined as it is there", () => {
  const there = pathsThere([{ was: "H:\\games\\Tiny", now: "/Users/me/Tiny" }, { was: "H:\\games\\Tiny\\.wt\\a", now: "/Users/me/a" }]);
  assert.equal(there("h:/Games/tiny/src/a.js"), "/Users/me/Tiny/src/a.js");
  assert.equal(there("H:\\games\\Tiny\\.wt\\a\\b.js"), "/Users/me/a/b.js", "the innermost folder's");
  assert.equal(there("H:\\games\\Tiny\\"), "/Users/me/Tiny");
  assert.equal(there("H:\\games\\TinyTwo\\a"), "H:\\games\\TinyTwo\\a", "a name that only begins alike is another folder");
  assert.equal(there("relative/a.js"), "relative/a.js");
  const back = pathsThere([{ was: "/Users/me/Tiny", now: "H:\\games\\Tiny" }]);
  assert.equal(back("/Users/me/Tiny/src/a.js"), "H:\\games\\Tiny\\src\\a.js");
  assert.equal(back("/users/me/tiny/src"), "/users/me/tiny/src", "case tells folders apart where it does there");
});

// (fails before: yes — a thread starts with its lead's list of folders, empty where the lead has none: said on the sheet
// as a yes that stays, and dropped, it read what that machine's own settings add)
test("a layer that comes back holds what was allowed here again, but where the person said otherwise since", () => {
  const allow = { tool: "bash", pattern: "npm *", verdict: "allow" }, deny = { tool: "bash", pattern: "rm *", verdict: "deny" }, ask = { tool: "bash", pattern: "npm publish*", verdict: "ask" };
  const left = { loop: { rules: [allow, deny], addedFolders: ["D:\\art"] }, subagents: { parallelize: true }, plugins: { on: [{ id: "a@b", hooks: true }] } };
  assert.deepEqual(layerBack(layerAway(left).layer, left), left);
  const came = { loop: { rules: [ask, deny] }, subagents: { parallelize: false }, plugins: { on: [{ id: "a@b" }, { id: "c@d" }] } };
  assert.deepEqual(layerBack(came, left), { loop: { rules: [ask, deny, allow], addedFolders: ["D:\\art"] }, subagents: { parallelize: false }, plugins: { on: [{ id: "a@b", hooks: true }, { id: "c@d" }] } });
  assert.deepEqual(layerBack({ model: { name: "m" } }, { model: { name: "n" } }), { model: { name: "m" } });
});
test("a list that gives nothing is no standing yes: it goes with the chat as it is", () => {
  const none = { loop: { addedFolders: [], rules: [] }, hooks: {} };
  assert.deepEqual(layerAway(none), { layer: none, stays: [] });
  assert.deepEqual(layerAway({ loop: { addedFolders: ["/w"] } }).stays, ["loop.addedFolders"]);
});
