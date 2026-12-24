// @ts-check
// One machine writes a chat (Continue on another machine, services/chat-owner.js): held as it is on its way to another
// machine, and that machine's once it is given. A lead and its threads stand so together, on the disk before anything
// acts on it, whatever a crash or a backup put back does; every door that writes in a chat refuses it, in words, while
// it is read as any chat.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { cancelComeBack, comeBackOf, keepComeBack, tellLater, untoldOf } from "../src/adapters/tools/hands.js";
import { createAgentTools } from "../src/app/agent-tools.js";
import { AWAY_TAKES } from "../src/http/admin/away.js";
import { createChatOwners } from "../src/services/chat-owner.js";
import { wireOwnTurns } from "../src/app/own-turns.js";

const root = mkdtempSync(join(tmpdir(), "filament-chat-owner-"));
after(() => removeDirs(root));
const id = (/** @type {number} */ n) => n.toString(16).padStart(32, "0");
const STUDIO = { id: "studio", name: "Studio" };

describe("whose a chat is", () => {
  let n = 0;
  const store = (dir = join(root, `owners-${++n}`)) => {
    /** @type {string[][]} */
    const told = [];
    /** @type {string[]} */
    const said = [];
    return { dir, told, said, owners: createChatOwners({ dir, onChange: (c) => told.push(c), log: (_l, m) => said.push(m) }), again: () => store(dir) };
  };

  test("held, let go of, held again and given, a lead and its threads together, as every start reads it", () => {
    const a = store();
    assert.equal(a.owners.awayOf("lead"), null);
    a.owners.hold({ transfer: id(1), chats: ["lead", "t1"], to: STUDIO });
    assert.deepEqual([a.owners.awayOf("lead")?.standing, a.owners.awayOf("t1")?.to, a.owners.awayOf("beside")], ["held", STUDIO, null]);
    assert.equal(a.again().owners.awayOf("t1")?.standing, "held", "a restart holds it still");
    assert.equal(a.owners.free(id(1)), true);
    assert.deepEqual([a.owners.awayOf("lead"), a.again().owners.awayOf("t1")], [null, null]);
    a.owners.hold({ transfer: id(2), chats: ["lead", "t1"], to: STUDIO });
    a.owners.give(id(2));
    assert.deepEqual(["lead", "t1"].map((c) => a.again().owners.awayOf(c)?.standing), ["given", "given"]);
    assert.equal(a.owners.free(id(2)), false, "what is given is never taken back here");
    assert.equal(a.again().owners.free(id(2)), false);
    assert.deepEqual(a.told, [["lead", "t1"], ["lead", "t1"], ["lead", "t1"], ["lead", "t1"]]);
  });

  test("asked again by the same transfer it stands as it does, and another transfer is refused", () => {
    const { owners } = store();
    owners.hold({ transfer: id(1), chats: ["lead"], to: STUDIO });
    owners.give(id(1));
    assert.equal(owners.hold({ transfer: id(1), chats: ["lead"], to: STUDIO }).standing, "given");
    assert.equal(owners.give(id(1)).standing, "given");
    assert.throws(() => owners.hold({ transfer: id(2), chats: ["beside", "lead"], to: STUDIO }), { status: 410, message: /continues on Studio now/ });
    assert.equal(owners.awayOf("beside"), null, "none of the refused transfer's is held");
    assert.throws(() => owners.give(id(3)), /no chats are held/);
  });

  test("brought back it is written here again, and an older word of it never takes it away", () => {
    const { owners, again } = store();
    owners.hold({ transfer: id(1), chats: ["lead"], to: STUDIO });
    owners.give(id(1));
    assert.throws(() => owners.take({ transfer: id(9), epoch: 1, chats: ["lead"], from: STUDIO }), /gone further since/);
    owners.take({ transfer: id(9), epoch: 2, chats: ["lead"], from: STUDIO });
    assert.deepEqual([owners.awayOf("lead"), again().owners.awayOf("lead"), again().owners.epochOf("lead")], [null, null, 2]);
    assert.equal(owners.hold({ transfer: id(4), chats: ["lead"], to: STUDIO }).epoch, 3);
    assert.equal(again().owners.awayOf("lead")?.transfer, id(4));
  });

  test("a crash before the word takes its name leaves the one before it, and one that cannot be read is said", () => {
    const a = store();
    a.owners.hold({ transfer: id(1), chats: ["lead"], to: STUDIO });
    writeFileSync(join(a.dir, `${id(1)}.json.new`), '{"transfer":');
    assert.equal(a.again().owners.awayOf("lead")?.standing, "held");
    writeFileSync(join(a.dir, `${id(2)}.json`), "{}");
    const b = a.again();
    assert.equal(b.owners.awayOf("lead")?.standing, "held");
    assert.match(b.said.join("\n"), new RegExp(`${id(2)}\\.json.*cannot be read`));
    assert.ok(readdirSync(a.dir).includes(`${id(2)}.json`), "nothing of it is thrown away");
    // A word that was whole once has its like, whichever of the two is lost.
    a.owners.give(id(1));
    for (const file of [`${id(1)}.json`, `${id(1)}.like.json`]) {
      const whole = readFileSync(join(a.dir, file));
      writeFileSync(join(a.dir, file), "");
      assert.equal(a.again().owners.awayOf("lead")?.standing, "given", file);
      writeFileSync(join(a.dir, file), whole);
    }
  });
});

test("a coding agent's own turn waits for the move to end, and is let go of once the chat is given", async () => {
  /** @type {any[]} */
  const said = [];
  /** @type {(() => void)[]} */
  const over = [];
  const answers = [{ status: 409, body: { away: { standing: "held" } } }, { status: 410, body: { error: "gone", away: { standing: "given" } } }];
  const http = await import("node:http");
  const door = http.createServer((_req, res) => {
    const a = /** @type {{ status: number, body: any }} */ (answers.shift());
    res.writeHead(a.status, { "content-type": "application/json" }).end(JSON.stringify(a.body));
  });
  await new Promise((r) => door.listen(0, "127.0.0.1", () => r(undefined)));
  try {
    /** @type {any} */
    const bridge = { ownAgain: (/** @type {string} */ s) => said.push(["again", s]), declineOwn: (/** @type {string} */ s, /** @type {string} */ why) => said.push(["let go", s, why]) };
    wireOwnTurns(bridge, {
      base: () => `http://127.0.0.1:${/** @type {any} */ (door.address()).port}`, log: () => {}, chainKeyOf: () => "k", questionOver: () => () => {},
      sessionTurns: /** @type {any} */ ({ onChange: () => assert.fail("no turn runs in it") }), moveOver: () => new Promise((r) => over.push(r)),
    });
    const cycle = { upstreamId: "ag", sessionId: "sess_1", chain: "lead", model: "ag/x", tasks: [] };
    bridge.onOwnCycle(cycle);
    await until(() => over.length === 1, "the wait for the move");
    assert.equal(said.length, 0);
    over[0]();
    await until(() => said.length === 1, "asked again");
    assert.deepEqual(said, [["again", "sess_1"]]);
    bridge.onOwnCycle(cycle);
    await until(() => said.length === 2, "refused for good");
    assert.match(said[1].join(" "), /^let go sess_1 HTTP 410: .*gone/);
  } finally {
    door.close();
  }
});

describe("a chat that is another machine's", () => {
  const folder = join(root, "game");
  /** Every write the admin door has that names a chat first, as the ratchet pins them. */
  const WRITES = readFileSync(new URL("./fixtures/admin-routes.txt", import.meta.url), "utf8").split(/\r?\n/).filter((l) => /^(?!GET)\w+ \/api\/(memory\/)?sessions\/\*/.test(l));
  /** @type {any} */
  let shim;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {string[]} */
  const dirs = [];
  let lead = "", thread = "", beside = "", transfers = 100;
  const archive = () => /** @type {import("../src/services/memory/archive.js").Archive} */ (shim.app.memory.archive);
  const owners = () => /** @type {import("../src/services/chat-owner.js").ChatOwners} */ (shim.app.chatOwners);
  const begin = async (/** @type {string | undefined} */ dataDir = undefined) => {
    await shim?.stop();
    shim = await startApp({
      memory: true, keep: true, ...(dataDir && { dataDir }),
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.memory.autopilot = { enabled: false };
        cfg.memory.capture = { ...cfg.memory.capture, learn: true };
        cfg.memory.backups = { ...cfg.memory.backups, folder: join(root, "backups") };
      },
    });
    if (!dataDir) dirs.push(shim.dataDir);
  };
  const call = async (/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body = undefined) => {
    const r = await shim.api(path, { method, ...(body !== undefined && { body }) });
    const text = await r.text();
    return { status: r.status, body: text.startsWith("{") ? JSON.parse(text) : text };
  };
  const ok = async (/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body = undefined) => {
    const r = await call(method, path, body);
    assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const chat = async (/** @type {any} */ o = { preset: "plain" }) => {
    const made = await ok("POST", "/api/sessions", { cwd: folder, model: "m-1", ...o });
    await ok("POST", `/api/sessions/${made.id}/turns`, { content: "the boss is a crab", stream: false });
    return String(made.id);
  };
  const hold = () => {
    const transfer = id(++transfers);
    owners().hold({ transfer, chats: [lead, thread], to: STUDIO });
    return transfer;
  };
  /** What the chat's rows come to, to tell that nothing wrote in it. */
  const rows = () => JSON.stringify([archive().getChain(lead), archive().turnBodies(lead), archive().lettersOf(lead)]);

  before(async () => {
    for (const f of [folder, join(root, "backups")]) mkdirSync(f, { recursive: true });
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
    await begin();
    [lead, beside] = [await chat(), await chat()];
    thread = String((await ok("POST", `/api/sessions/${lead}/threads`, { title: "Arena", brief: "Draw the arena." })).started.id);
    await until(() => archive().getTurns(thread).at(-1)?.ended_at && !shim.app.sessions.running().length, "the thread's first turn");
  });
  after(async () => {
    await shim?.stop();
    await up.close();
    await removeDirs(...dirs);
  });

  test("no row that writes in it takes it, held or given, whichever row it is", async () => {
    assert.ok(WRITES.length > 60, `${WRITES.length} rows`);
    const transfer = hold();
    const was = rows();
    /** The rows that took it. @param {string} chatId @param {number} status */
    const taken = async (chatId, status) => {
      const out = [];
      for (const line of WRITES) {
        const [method, path] = line.split(" ");
        let first = true;
        const at = path.replace(/\*/g, () => (first ? ((first = false), chatId) : "1"));
        const r = await call(method, at, {});
        if (!(r.status === status && r.body.away?.to?.name === "Studio" && /Studio/.test(r.body.error))) out.push(line.replace("/api", ""));
      }
      return out;
    };
    /** The rows of the door's own list, as the ratchet writes them. @param {boolean} given */
    const listed = (given) => Object.entries(AWAY_TAKES).filter(([row, o]) => (given || o.held) && !o.when && !row.includes("/delete")).map(([row]) => row.replace(/:\w+/g, "*")).sort();
    assert.deepEqual((await taken(lead, 409)).sort(), listed(false));
    assert.deepEqual((await taken(thread, 409)).sort(), listed(false));
    assert.equal((await call("PATCH", `/api/sessions/${lead}/settings`, { patch: { display: { pinned: true } } })).status, 409);
    assert.equal(rows(), was, "none of them wrote in it");
    owners().give(transfer);
    const line = WRITES.indexOf("POST /api/memory/sessions/*/delete");
    WRITES.splice(line, 1);
    assert.deepEqual((await taken(lead, 410)).sort(), listed(true));
    // Its row in the list is this machine's, archived by the row above and brought back; the chat's settings are not.
    await ok("PATCH", `/api/sessions/${lead}/settings`, { patch: { display: { archived: false } } });
    for (const patch of [{ display: { pinned: true }, model: { name: "m-2" } }, { "loop.permissions": "auto" }])
      assert.equal((await call("PATCH", `/api/sessions/${lead}/settings`, { patch })).status, 410);
  });

  test("Filament starts nothing in it, and no agent reaches it", async () => {
    assert.equal(owners().awayOf(lead)?.standing, "given");
    const was = rows();
    assert.equal(shim.app.sessions.notByItself(lead), "it continues on another machine");
    const wake = await call("POST", `/api/sessions/${lead}/turns`, { wake: true });
    assert.equal(wake.status, 410);
    assert.throws(() => archive().beginTurn(lead, { requestId: "r", model: "m-1", upstream: "m", userMessage: { role: "user", content: "hi" } }), /continues on Studio now/);
    const letter = shim.app.letters.send(beside, { to: lead, subject: "news", text: "It leaks." });
    assert.equal(letter.ok, false);
    assert.match(letter.text, /^Not sent: .+ continues on Studio now: here it is kept to read\.$/);
    const agent = shim.app.subagents.launch({ chainId: lead, prompt: "read the log", description: "read" });
    assert.match(agent.error, /continues on Studio now/);
    const attached = await call("POST", `/api/sessions/${beside}/attach`, { lead });
    assert.deepEqual([attached.status, /its new lead continues on Studio now/.test(attached.body.error)], [409, true]);
    await assert.rejects(shim.app.sessions.compact(lead, {}), /continues on Studio now/);
    assert.equal(rows(), was);
  });

  test("what asks for a turn in it without the admin door is refused the same", async () => {
    const { sessions } = shim.app;
    const gone = { status: 410, message: /continues on Studio now/ };
    await assert.rejects(sessions.turn(lead, { content: "go on" }, {}, {}), gone);
    await assert.rejects(sessions.ownTurn(lead, { upstream: "m", sessionId: "sess_1", model: "m-1" }, {}, {}), gone);
    await assert.rejects(sessions.move(lead, { to: root }), gone);
  });

  test("nothing that sets many chats at once moves its settings, and only its row here stays this machine's", () => {
    const { memory, sessions } = shim.app;
    assert.equal(owners().awayOf(lead)?.standing, "given");
    const was = JSON.stringify(archive().chainSettings(lead));
    const order = sessions.useOrderIn({ chats: [{ id: lead, on: false }] });
    assert.deepEqual([order.was, order.left.map((/** @type {any} */ l) => [l.id, /continues on Studio now/.test(l.error)])], [[], [[lead, true]]]);
    assert.match(memory.patchSessionSettings(lead, { patch: { "loop.permissions": "auto" } }).errors.join(), /continues on Studio now/);
    assert.equal(JSON.stringify(archive().chainSettings(lead)), was);
    assert.deepEqual(memory.patchSessionSettings(lead, { patch: { display: { pinned: true } } }).errors, []);
    assert.deepEqual(memory.patchSessionSettings(lead, { unset: ["display.pinned"] }).errors, []);
  });

  test("an agent's program still up in it is told so by every tool of Filament's", async () => {
    const tools = createAgentTools(/** @type {any} */ ({ memory: shim.app.memory, memoryToolsOn: () => true, turns: null, subagents: () => null, graphs: () => assert.fail("reached") }));
    for (const name of ["tasks", "come_back", "filament_recall"]) {
      const r = await tools.call(name, {}, /** @type {any} */ ({ chain: lead, graph: true, launch: true }));
      assert.deepEqual([r.isError, r.text], [true, "Not run: this chat continues on Studio now: here it is kept to read."]);
    }
  });

  test("a come-back that comes while its chat is on its way wakes it once the move is cancelled, and one given away waits for nothing here", async () => {
    const at = await chat();
    const turns = () => archive().getTurns(at).filter((/** @type {any} */ t) => t.ended_at).length;
    const comeBack = (/** @type {string} */ name, /** @type {number} */ ms) => assert.equal(keepComeBack(at, { id: name, at: Date.now() + ms, setAt: Date.now() - 60_000, note: "check the crab" }), "armed");
    let transfer = id(++transfers);
    owners().hold({ transfer, chats: [at], to: STUDIO });
    comeBack("wake_away1", 50);
    await until(() => !comeBackOf(at), "its time came");
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(turns(), 1, "nothing began in it");
    owners().free(transfer);
    await until(() => turns() === 2, "it went on");
    assert.match(JSON.stringify(archive().turnBodies(at)), /check the crab/);

    comeBack("wake_away2", 3_600_000);
    owners().hold({ transfer: (transfer = id(++transfers)), chats: [at], to: STUDIO });
    assert.ok(comeBackOf(at), "on its way it waits still");
    owners().give(transfer);
    assert.equal(comeBackOf(at), null);
  });

  test("what waits for a chat goes with it as it is given: nothing of it waits here, and its copy says it still", async () => {
    const at = await chat();
    tellLater({ session: at, agent: null }, { id: "bg_away", command: "npm test", code: 0, text: "[Filament: your command ended]" }, { wake: false });
    const owed = JSON.stringify(archive().metaOf(at, ["owedWakes"])?.owedWakes);
    assert.match(owed, /bg_away/);
    const transfer = id(++transfers);
    owners().hold({ transfer, chats: [at], to: STUDIO });
    assert.equal(untoldOf(at).length, 1, "on its way it waits still");
    owners().give(transfer);
    assert.deepEqual(untoldOf(at), []);
    assert.equal(JSON.stringify(archive().metaOf(at, ["owedWakes"])?.owedWakes), owed, "what was sent is what the copy says, should it be sent once more");
  });

  test("a start gives nothing back to a chat that is another machine's, till it is written here again", async () => {
    const at = await chat();
    const transfer = id(++transfers);
    owners().hold({ transfer, chats: [at], to: STUDIO });
    const stamp = Date.now();
    keepComeBack(at, { id: "wake_away3", at: stamp + 3_600_000, setAt: stamp, note: "look at the arena" });
    const owed = archive().metaOf(at, ["owedWakes"])?.owedWakes;
    assert.ok(owed?.comeBack);
    owners().give(transfer);
    archive().mergeMeta(at, { owedWakes: owed }); // as a stop in the midst of the handover leaves it
    cancelComeBack(at);
    archive().mergeMeta(at, { owedWakes: owed });
    await begin(shim.dataDir);
    assert.equal(comeBackOf(at), null);
    owners().take({ transfer: id(++transfers), epoch: 2, chats: [at], from: STUDIO });
    await until(() => comeBackOf(at), "its come-back, armed again");
    assert.equal(comeBackOf(at)?.note, "look at the arena");
    cancelComeBack(at);
  });

  test("a chat on its way is not deleted, nor its project; one that is gone may be", async () => {
    const own = join(root, "other-game");
    mkdirSync(own, { recursive: true });
    const at = await chat({ preset: "plain", cwd: own });
    const project = String(archive().getChain(at)?.project_id);
    const transfer = id(++transfers);
    owners().hold({ transfer, chats: [at], to: STUDIO });
    await assert.rejects(shim.app.memory.deleteSession(at), { status: 409, message: /on its way to Studio/ });
    const refused = await call("POST", `/api/memory/projects/${encodeURIComponent(project)}/delete`, {});
    assert.deepEqual([refused.status, /on its way to Studio/.test(refused.body.error)], [409, true]);
    assert.equal(archive().getTurns(at).length, 1);
    owners().give(transfer);
    await ok("POST", `/api/memory/projects/${encodeURIComponent(project)}/delete`, {});
    assert.equal(archive().hasChain(at), false);
  });

  test("memory learns nothing from it here, and a chat a move let go of again is read as before", async () => {
    const at = await chat({});
    await ok("PATCH", `/api/sessions/${at}/settings`, { patch: { "memory.learn": true, "privacy.learn": true } });
    const learner = /** @type {any} */ (shim.app.memory.learner);
    const { now } = learner;
    const transfer = id(++transfers);
    owners().hold({ transfer, chats: [at], to: STUDIO });
    assert.match((await shim.app.memory.learn(at)).skipped, /is on its way to Studio/);
    assert.equal(archive().metaOf(at, ["lastLearn"])?.lastLearn, undefined, "not a word of it in the chat");
    assert.ok(learner.pending.has(at));
    learner.now = () => now() + 24 * 3_600_000;
    try {
      const read = () => learner.recent.filter((/** @type {any} */ r) => r.chain === at && r.reason === "idle").length;
      await learner.tick();
      assert.deepEqual([learner.pending.has(at), read()], [true, 0], "it waits");
      owners().free(transfer);
      await learner.tick();
      assert.equal(read(), 1);
    } finally {
      learner.now = now;
    }
  });

  test("it is read as any chat, and a fork of it is a chat of its own", async () => {
    assert.equal((await ok("GET", `/api/sessions/${lead}`)).id ?? lead, lead);
    assert.match(JSON.stringify(await ok("GET", `/api/sessions/${lead}/transcript`)), /the boss is a crab/);
    const fork = await ok("POST", `/api/sessions/${lead}/fork`, { atTurn: 1 });
    const made = String(fork.id ?? fork.chainId ?? fork.fork?.id);
    assert.equal(owners().awayOf(made), null);
    await ok("POST", `/api/sessions/${made}/turns`, { content: "go on here", stream: false });
  });

  test("a turn that was getting ready as the chat was held goes no further, and gives the chat back", async () => {
    const turns = shim.app.sessionTurns;
    const { acquire } = turns;
    const at = await chat();
    const transfer = id(++transfers);
    turns.acquire = function (/** @type {any[]} */ ...a) {
      turns.acquire = acquire;
      owners().hold({ transfer, chats: [at], to: STUDIO });
      return acquire.apply(turns, a);
    };
    const r = await call("POST", `/api/sessions/${at}/turns`, { content: "go on", stream: false });
    assert.deepEqual([r.status, r.body.away?.standing ?? r.body.error?.away?.standing], [409, "held"]);
    assert.equal(turns.holder(archive().getChain(at)?.key ?? ""), null);
    owners().free(transfer);
    await ok("POST", `/api/sessions/${at}/turns`, { content: "go on", stream: false });
  });

  test("neither a restart nor a backup put back gives it back", async () => {
    const at = await chat();
    const { dir } = await ok("POST", "/api/memory/backup", {});
    const transfer = id(++transfers);
    owners().hold({ transfer, chats: [at], to: STUDIO });
    owners().give(transfer);
    await ok("POST", "/api/memory/restore", { dir });
    assert.ok(archive().hasChain(at));
    const refused = async () => (await call("POST", `/api/sessions/${at}/turns`, { content: "go on", stream: false })).status;
    assert.equal(await refused(), 410);
    await begin(shim.dataDir);
    assert.equal(await refused(), 410);
  });
});
