// @ts-check
// The person's phones told of a chat while their app is out of sight (services/push, app/phone-notes.js): what a note
// says and when it may be answered from, when it is told and taken back, that Apple is handed nothing it can read, and
// the push key — on the person's own machines alone. Apple's service is a stand-in that speaks as it does.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import { join } from "node:path";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { byClass, detailOf, every, openMachines, press, settle, subOf, rowAt, unfold } from "./helpers/machines-page.js";
import { textOf } from "./helpers/fake-dom.js";
import { scratchDir } from "./helpers/scratch.js";
import { scaledMs, until } from "./helpers/wait.js";
import { createPhoneNotes } from "../src/app/phone-notes.js";
import { createApns } from "../src/services/push/apns.js";
import { PUSH_FILE, createPush } from "../src/services/push/index.js";
import { createRelay } from "../src/services/push/relay.js";
import { openNote } from "../src/services/push/seal.js";
import { notesOf } from "../src/ui/harness/lib/phone-notes.js";

const TEAM = "P35FZH78FU";
const KEY_ID = "ABC123DEFG";
const TOPIC = "com.example.app";
const made = generateKeyPairSync("ec", { namedCurve: "P-256" });
const PEM = made.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const bytes = randomBytes(32).toString("base64");
/** What a phone says of itself. @param {any} [o] */
const phoneSays = (o = {}) => ({ token: "a1".repeat(32), env: "sandbox", topic: TOPIC, team: TEAM, key: { id: "0123456789abcdef", bytes }, wants: { needs: true, finished: true }, ...o });
/** What the phone reads of a payload. @param {string} payload */
const read = (payload) => {
  const { k, n } = JSON.parse(payload);
  return JSON.parse(openNote(n, Buffer.from(bytes, "base64"), k));
};

/** Apple's service: what it was sent, each answered by `says`. */
async function apple() {
  /** @type {{ path: string, headers: any, payload: string }[]} */
  const got = [];
  const state = { says: /** @type {(one: any) => { status: number, reason?: string }} */ (() => ({ status: 200 })) };
  const server = http2.createServer();
  /** @type {Set<any>} */
  const open = new Set();
  server.on("session", (s) => open.add(s));
  server.on("stream", (stream, headers) => {
    let payload = "";
    stream.setEncoding("utf8");
    stream.on("data", (c) => (payload += c));
    stream.on("end", () => {
      const one = { path: String(headers[":path"]), headers, payload };
      const { status, reason } = state.says(one);
      if (!/^\/3\/device\/0{64}$/.test(one.path)) got.push(one);
      stream.respond({ ":status": status });
      stream.end(reason ? JSON.stringify({ reason }) : "");
    });
  });
  await new Promise((r) => void server.listen(0, "127.0.0.1", () => r(undefined)));
  const url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  return { got, state, hosts: { production: url, sandbox: url }, stop: () => (open.forEach((s) => s.destroy()), server.close()) };
}

/** A feed's rows, by their ids. @param {any[]} rows */
const feed = (rows) => new Map(rows.map((r) => [r.id, r]));
const CHAT = { id: "chat:c1", chain: "c1", title: "Fix the login", project: "shop" };
const OPTIONS = [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }];
/** An ask's row. @param {any} ask */
const asking = (ask) => ({ id: "ask:r1", chain: "c1", ask: { id: "r1", kind: "permission", from: "chat", tool: "bash", question: "Run it?", options: OPTIONS, ...ask } });

describe("what a note says", () => {
  const only = (/** @type {any[]} */ ...rows) => {
    const notes = notesOf(feed([CHAT, ...rows]), "MacBook");
    assert.equal(notes.length, 1, JSON.stringify(notes));
    return notes[0];
  };

  test("a command stands in it whole, with the answers its chat takes", () => {
    assert.deepEqual(only(asking({ command: "npm test" })), {
      id: "ask:r1", chain: "c1", kind: "needs", title: "Fix the login", sub: "shop on MacBook", body: "Run a command?\nnpm test",
      act: { path: "/sessions/c1/asks/r1/answer", allow: { choice: "allow", stream: true }, deny: { choice: "deny", stream: true } },
    });
  });

  test("nothing is allowed from it that it does not show whole, hides a part of, or would allow for good", () => {
    for (const command of ["x".repeat(401), Array.from({ length: 13 }, (_, i) => `echo ${i}`).join("\n"), `ls${" ".repeat(40)}; rm -rf ~`, "ls\n\n\n\nrm -rf ~", "ls \u202e; rm", "ls\u200b", "ls\r rm", "node a.js …[truncated 90 chars]"])
      assert.equal(only(asking({ command })).act, undefined, JSON.stringify(command.slice(0, 60)));
    assert.equal(only(asking({ command: "ls", judged: { always: true } })).act, undefined, "always");
    assert.equal(only(asking({ command: "ls", loopOnly: true })).act, undefined, "answered nowhere now");
    assert.equal(only(asking({ command: "ls", formApart: true })).act, undefined, "a part of it is left out");
    assert.equal(only(asking({ command: "ls", options: [...OPTIONS, { id: "project", label: "Always" }] })).act, undefined, "another set of answers");
  });

  test("a small change is shown by its lines, a large one or several by their names alone", () => {
    const patch = "--- a/src/a.js\n+++ b/src/a.js\n@@ -1,2 +1,2 @@\n one\n-- two\n+ three";
    const one = only(asking({ tool: "edit", judged: { changes: [{ file: "src/a.js", patch, added: 1, removed: 1 }] } }));
    assert.equal(one.body, "Change src/a.js?\n-- two\n+ three");
    assert.ok(one.act);
    const large = only(asking({ tool: "edit", judged: { changes: [{ file: "src/a.js", patch: `@@ @@\n${"+x\n".repeat(40)}`, added: 40, removed: 0 }] } }));
    assert.deepEqual([large.body, large.act], ["Change a.js?\n40 added, 0 removed", undefined]);
    const some = only(asking({ tool: "edit", judged: { changes: ["a.js", "b.js"].map((file) => ({ file, patch, added: 1, removed: 1 })) } }));
    assert.deepEqual([some.body, some.act], ["Change 2 files?\na.js, b.js", undefined]);
  });

  test("a question, a plan, a secret, a link, a card; an agent's is named with it", () => {
    assert.equal(only(asking({ kind: "question", question: "Which colour?", options: [] })).body, "Which colour?");
    assert.equal(only(asking({ kind: "question", options: [], form: { questions: [{ prompt: "Which one?" }, { prompt: "And then?" }] } })).body, "2 questions for you.\nWhich one?");
    assert.equal(only(asking({ kind: "plan", form: { kind: "plan", plan: { name: "Move the login" } } })).body, "It has a plan for you.\nMove the login");
    assert.equal(only(asking({ kind: "secret", form: { kind: "secret", secret: { label: "Stripe's key" } } })).body, "It asks for a secret: Stripe's key");
    assert.match(only({ id: "card:h1", chain: "c1", card: { held: { launches: [{ description: "Write the tests" }] } } }).body, /Write the tests$/);
    assert.equal(only(asking({ command: "ls", from: "s1" }), { id: "now:thread:s1", key: "thread:s1", chain: "c1", thread: "s1", group: "needs", tone: "asks", agent: "Reviewer" }).sub, "Reviewer · shop on MacBook");
  });

  test("a failure, what waits with no card, and a chat that finished; never one marked unread by hand, a thread its lead hears, or another machine's", () => {
    const now = (/** @type {any} */ o) => ({ id: "now:chat:c1", key: "chat:c1", chain: "c1", thread: null, ...o });
    assert.deepEqual([only(now({ group: "needs", tone: "error", fact: "failed" }), { id: "end:c1", chain: "c1", turn: 4, failed: true, why: "The model is out of credit" })].map((n) => [n.id, n.kind, n.body]), [["failed:chat:c1", "needs", "The model is out of credit"]]);
    assert.equal(only(now({ group: "needs", tone: "asks", fact: "waits for your yes" })).body, "It waits for your yes");
    const end = { id: "end:c1", chain: "c1", turn: 4, text: "**Done.** All `12` pass." };
    const done = now({ group: "done", fact: "finished" });
    assert.deepEqual([only(done, end)].map((n) => [n.id, n.kind, n.body]), [["end:c1:4", "finished", "Done. All 12 pass."]]);
    const none = (/** @type {any[]} */ ...rows) => assert.deepEqual(notesOf(feed(rows), "MacBook"), []);
    none(CHAT, done, { ...end, stays: true });
    none({ ...CHAT, threadOf: "lead" }, { ...CHAT, id: "chat:lead", chain: "lead" }, done, end);
    none({ ...CHAT, leadThere: { machine: "m", chat: "x" } }, done, end);
    none({ ...CHAT, runsOn: { chat: "x" } }, now({ group: "needs", tone: "asks", fact: "waits" }));
    none({ ...CHAT, away: { standing: "given" } }, asking({ command: "ls" }));
    assert.equal(notesOf(feed([{ ...CHAT, threadOf: "gone" }, done, end]), "MacBook").length, 1, "its lead is there no more");
  });
});

describe("when it is told", () => {
  /** The sender over a feed the test moves. @param {any} [o] */
  const rig = (o = {}) => {
    /** @type {any[]} */
    let rows = [CHAT, ...(o.rows ?? [])];
    let n = 0;
    /** @type {any} */
    let heard = null;
    /** @type {any[]} */
    const sent = /** @type {any[]} */ ([]);
    const phones = new Map(Object.entries(o.phones ?? { p1: { needs: true, finished: true } }));
    const state = { seen: new Set(), heard: () => !!heard };
    const notes = createPhoneNotes({
      feed: { since: async () => ({ version: `b.${++n}`, whole: true, rows, gone: [] }), listen: (fn) => ((heard = fn), () => (heard = null)) },
      push: /** @type {any} */ ({ told: () => [...phones.keys()], phone: (/** @type {string} */ id) => ({ wants: phones.get(id) }), note: async (/** @type {string} */ to, /** @type {any} */ note) => (sent.push([to, note]), true), takeBack: async (/** @type {string} */ to, /** @type {string} */ id) => (sent.push([to, `back ${id}`]), true) }),
      notes: notesOf, machine: () => ({ id: "m1", name: "MacBook" }), seenNow: (chain) => state.seen.has(chain), views: (id) => id === "view", stoodMs: scaledMs(60),
    });
    notes.moved();
    return { notes, sent, state, phones, move: (/** @type {any[]} */ ...now) => ((rows = [CHAT, ...now]), heard()) };
  };
  const settled = () => new Promise((r) => setTimeout(r, scaledMs(250)));
  const ONE = asking({ command: "npm test" });

  test("once it stood a moment, and once; taken back as it stands no more; what stood before is the Inbox's", async () => {
    const r = rig({ rows: [asking({ id: "r0", command: "old" })].map((x) => ({ ...x, id: "ask:r0" })) });
    await settled();
    assert.equal(r.sent.length, 0);
    r.move(ONE);
    await until(() => r.sent.length, "the note");
    r.move(ONE, { id: "now:chat:c1", key: "chat:c1", chain: "c1", thread: null, group: "needs", tone: "asks", fact: "waits" });
    await settled();
    assert.deepEqual(r.sent.map(([to, note]) => [to, note.id, note.machine, note.chat, !!note.act]), [["p1", "ask:r1", "m1", "c1", true]]);
    r.move();
    await until(() => r.sent.length === 2, "taken back");
    assert.deepEqual(r.sent[1], ["p1", "back ask:r1"]);
    r.notes.stop();
  });

  test("not one answered at once, nor one in sight until it is out of it; and to each phone what it wants, a phone that looks on no answers", async () => {
    const r = rig({ phones: { view: { needs: true, finished: true }, quiet: { needs: false, finished: true } } });
    await settled();
    r.move(ONE);
    await new Promise((d) => setTimeout(d, scaledMs(20)));
    r.move();
    await settled();
    assert.equal(r.sent.length, 0, "answered before it was told");
    r.state.seen.add("c1");
    r.move(ONE);
    await settled();
    assert.equal(r.sent.length, 0, "in sight");
    r.state.seen.clear();
    await until(() => r.sent.length, "out of sight");
    assert.deepEqual(r.sent.map(([to, note]) => [to, note.id, note.act]), [["view", "ask:r1", undefined]]);
    r.phones.clear();
    r.notes.moved();
    assert.equal(r.state.heard(), false, "no phone, and the feed is let go");
  });
});

describe("the line to Apple", () => {
  /** @type {Awaited<ReturnType<typeof apple>>} */ let its;
  before(async () => void (its = await apple()));
  after(() => its.stop());
  const keep = (/** @type {any} */ o = {}) => createPush({ dataDir: null, apns: createApns({ hosts: its.hosts, againMs: 1 }), ...o });

  test("it is signed by the person's key, and nothing Apple is handed can be read", async () => {
    const push = keep();
    push.take("d1", phoneSays());
    await push.setKey({ text: PEM, name: `AuthKey_${KEY_ID}.p8` });
    its.got.length = 0;
    const note = { id: "ask:r1", kind: "needs", machine: "m1", chat: "c1", title: "Fix the login", sub: "shop on MacBook", body: "Run a command?\nnpm test", act: { path: "/sessions/c1/asks/r1/answer", allow: {}, deny: {} } };
    assert.equal(await push.note("d1", note), true);
    assert.equal(await push.takeBack("d1", "ask:r1"), true);
    assert.equal(await push.note("d1", { ...note, id: "ask:r2" }), true);
    const [first, back, next] = its.got;
    assert.deepEqual([first.path, first.headers["apns-topic"], first.headers["apns-push-type"], first.headers["apns-priority"]], [`/3/device/${"a1".repeat(32)}`, TOPIC, "alert", "10"]);
    const [head, claims, mark] = String(first.headers.authorization).replace("bearer ", "").split(".");
    assert.deepEqual([JSON.parse(Buffer.from(head, "base64url").toString()), JSON.parse(Buffer.from(claims, "base64url").toString()).iss], [{ alg: "ES256", kid: KEY_ID }, TEAM]);
    assert.ok(createVerify("sha256").update(`${head}.${claims}`).verify({ key: made.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(mark, "base64url")));
    for (const one of its.got) assert.doesNotMatch(JSON.stringify(one), /login|shop|MacBook|npm|ask:|sessions|"c1"|"m1"/);
    assert.deepEqual(JSON.parse(first.payload).aps, { alert: { title: "Filament", body: "Open Filament to see what is new." }, "mutable-content": 1, sound: "default" });
    assert.deepEqual(read(first.payload), { ...note, gone: [] });
    assert.deepEqual([back.headers["apns-push-type"], JSON.parse(back.payload).aps, read(back.payload)], ["background", { "content-available": 1 }, { gone: ["ask:r1"] }]);
    assert.equal(back.headers["apns-collapse-id"], first.headers["apns-collapse-id"], "the same thing by the same mark");
    assert.notEqual(next.headers["apns-collapse-id"], first.headers["apns-collapse-id"]);
    assert.deepEqual(read(next.payload).gone, ["ask:r1"], "told again with the next: iOS may have kept the first back");
    push.stop();
  });

  test("a phone that says the same again moves nothing, over a restart too; another want does", () => {
    const dataDir = scratchDir("push-same-");
    let moved = 0;
    const o = { dataDir, onMoved: () => void moved++ };
    const push = keep(o);
    push.take("d1", phoneSays());
    push.take("d1", phoneSays());
    assert.equal(moved, 1);
    push.stop();
    const again = keep(o);
    again.take("d1", phoneSays());
    assert.equal(moved, 1);
    again.take("d1", { ...phoneSays(), wants: { needs: false, finished: true } });
    assert.deepEqual([moved, again.phone("d1")?.wants], [2, { needs: false, finished: true }]);
    again.stop();
  });

  test("a note too large for Apple goes without its answers, cut", async () => {
    const push = keep();
    push.take("d1", phoneSays());
    await push.setKey({ text: PEM, id: KEY_ID });
    its.got.length = 0;
    await push.note("d1", { id: "ask:r1", kind: "needs", body: "漢".repeat(1200), act: { path: "/x" } });
    assert.ok(Buffer.byteLength(its.got[0].payload) <= 4096);
    assert.deepEqual([read(its.got[0].payload).act, read(its.got[0].payload).body.length], [undefined, 301]);
    push.stop();
  });

  test("a phone Apple knows no more is let go; a key it does not take is said and not kept; one it was not asked about is", async () => {
    const push = keep();
    push.take("d1", phoneSays());
    its.state.says = () => ({ status: 403, reason: "InvalidProviderToken" });
    await assert.rejects(push.setKey({ text: PEM, name: `AuthKey_${KEY_ID}.p8` }), /Apple does not know this push key/);
    assert.equal(push.state().key, null);
    for (const text of ["", "nope", generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey.export({ type: "pkcs8", format: "pem" })]) await assert.rejects(push.setKey({ text, id: KEY_ID }), /no push key/);
    await assert.rejects(push.setKey({ text: PEM, name: "key.p8" }), /Which key is it/);
    its.state.says = () => ({ status: 400, reason: "BadDeviceToken" });
    assert.equal(await push.setKey({ text: PEM, name: `AuthKey_${KEY_ID}.p8` }), "", "a phone that is none: the key is taken");
    its.state.says = () => ({ status: 410, reason: "Unregistered" });
    assert.equal(await push.note("d1", { id: "x", body: "x" }), false);
    assert.deepEqual([push.state().phones, push.told()], [[], []]);
    let asked = 0;
    its.state.says = () => (asked++ ? { status: 200 } : { status: 503 });
    push.take("d1", phoneSays());
    assert.equal(await push.note("d1", { id: "x", body: "x" }), true, "asked once more where Apple was busy");
    push.stop();
    const far = createPush({ dataDir: null, apns: createApns({ hosts: { production: "http://127.0.0.1:9", sandbox: "http://127.0.0.1:9" }, againMs: 1 }) });
    far.take("d1", phoneSays());
    assert.match(await far.setKey({ text: PEM, id: KEY_ID }), /^Apple was not reached/);
    assert.equal(far.state().key?.id, KEY_ID);
  });

  test("it is kept sealed, over a restart; the person's other machine takes it, and lets it go as it is removed", async () => {
    its.state.says = () => ({ status: 200 });
    const dirs = [scratchDir("push-a-"), scratchDir("push-b-")];
    /** @type {ReturnType<typeof createPush>[]} */
    const on = [];
    on[0] = keep({ dataDir: dirs[0] });
    on[1] = keep({ dataDir: dirs[1], ask: async () => on[0].answer() });
    on[0].take("d1", phoneSays());
    await on[0].setKey({ text: PEM, name: `AuthKey_${KEY_ID}.p8` });
    const kept = readFileSync(join(dirs[0], PUSH_FILE), "utf8");
    assert.doesNotMatch(kept, /PRIVATE KEY/);
    assert.ok(!kept.includes(bytes));
    assert.deepEqual(keep({ dataDir: dirs[0] }).state(), on[0].state());
    assert.equal(on[1].said(), undefined);
    await on[1].heard("a", on[0].said());
    assert.equal(on[1].state().key?.id, KEY_ID);
    assert.doesNotMatch(JSON.stringify([on[0].said(), on[0].state()]), /PRIVATE|pem/, "said by its id alone, and asked for");
    on[1].dropKey();
    await on[0].heard("b", on[1].said());
    assert.deepEqual([on[0].state().key, on[0].answer(), on[0].told()], [null, null, []]);
    await on[1].heard("a", { id: KEY_ID, at: 1 });
    assert.equal(on[1].state().key, null, "an older word brings none back");
  });
});

describe("against the app", () => {
  /** @type {Awaited<ReturnType<typeof apple>>} */ let its;
  /** @type {any} */ let t;
  /** @type {any} */ let up;
  const FAR = { "x-forwarded-for": "100.64.0.9" };
  /** @param {string} path @param {any} [o] @returns {Promise<{ status: number, json: any, headers: any }>} */
  const ask = (path, { method = "GET", body, headers = {} } = {}) =>
    new Promise((resolve, reject) => {
      const port = Number(new URL(t.url).port);
      const req = http.request({ host: "127.0.0.1", port, path, method, headers: { host: `127.0.0.1:${port}`, "content-type": "application/json", ...headers } }, (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode || 0, headers: res.headers, json: /^[[{]/.test(text) ? JSON.parse(text) : text }));
      });
      req.on("error", reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  /** @param {"full" | "view"} scope */
  const paired = async (scope) => {
    const { json } = await ask("/api/remote/pair", { method: "POST", body: { scope } });
    const claimed = await ask("/api/remote/claim", { method: "POST", body: { code: json.code, name: `a ${scope} phone` }, headers: FAR });
    assert.equal(claimed.status, 200, JSON.stringify(claimed.json));
    return { id: claimed.json.device.id, headers: { ...FAR, authorization: `Bearer ${claimed.json.token}` } };
  };
  before(async () => {
    its = await apple();
    up = await fakeUpstream((/** @type {any} */ call) => {
      if (call.kind !== "anthropic") return undefined;
      const last = call.body.messages.at(-1);
      const result = Array.isArray(last?.content) && last.content.find((/** @type {any} */ c) => c?.type === "tool_result");
      const blocks = result ? [{ type: "text", text: "All is written." }] : [{ type: "tool_use", id: "c1", name: "bash", input: { command: `node -e "require('fs').writeFileSync('made.txt','1')"` } }];
      return anthropicReply("", { model: "brain-model", stop: result ? "end_turn" : "tool_use", blocks });
    });
    t = await startApp({
      memory: true, overrides: { push: { apns: createApns({ hosts: its.hosts, againMs: 1 }) } },
      configure: (cfg, { dataDir }) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [dataDir], readerModel: "" };
      },
    });
  });
  after(async () => {
    await t?.stop();
    await up?.close?.();
    its.stop();
  });

  test("a chat asks for a yes: both phones are told, the one that drives answers from the note, and it is taken back; then that it finished", async () => {
    const [full, view] = [await paired("full"), await paired("view")];
    const says = (/** @type {any} */ who, /** @type {any} */ o) => ask("/api/push/phone", { method: "POST", body: phoneSays(o), headers: who.headers });
    assert.deepEqual((await says(full, {})).json, { ready: false });
    const viewKey = { id: "fedcba9876543210", bytes };
    assert.equal((await says(view, { token: "b2".repeat(32), key: viewKey, wants: { needs: true, finished: false } })).status, 200);
    assert.equal((await says(full, { token: "../x" })).status, 400);
    assert.equal((await ask("/api/push/phone", { method: "POST", body: phoneSays() })).status, 403, "this computer is no phone");
    assert.equal((await ask("/api/push", { headers: view.headers })).status, 403);
    assert.equal((await ask("/api/push/key", { method: "POST", body: { text: PEM, id: KEY_ID }, headers: view.headers })).status, 403);
    const key = await ask("/api/push/key", { method: "POST", body: { text: PEM, name: `AuthKey_${KEY_ID}.p8` } });
    assert.deepEqual([key.status, key.json.key.id, key.json.phones.map((/** @type {any} */ p) => p.name).sort()], [200, KEY_ID, ["a full phone", "a view phone"]]);
    assert.doesNotMatch(JSON.stringify((await ask("/api/push")).json), /PRIVATE|a1a1/, "neither the key nor a phone's token is shown");

    const { json: chat } = await ask("/api/sessions", { method: "POST", body: { cwd: t.dataDir, model: "agent/brain-model", preset: "plain" } });
    await ask(`/api/sessions/${chat.id}/turns`, { method: "POST", body: { content: "write it", stream: false } });
    const to = (/** @type {string} */ token) => its.got.filter((x) => x.path.endsWith(token.repeat(32))).map((x) => ({ ...read(x.payload), kind_: x.headers["apns-push-type"] }));
    await until(() => to("a1").length && to("b2").length, "both notes", { timeoutMs: 20_000 });
    const [note] = to("a1");
    assert.match(note.body, /^Run a command\?\nnode -e .*made\.txt/);
    assert.equal(to("b2")[0].act, undefined, "it only looks on");
    const answered = await ask(`/api${note.act.path}`, { method: "POST", body: note.act.allow, headers: full.headers });
    assert.equal(answered.status, 200);
    await until(() => existsSync(join(t.dataDir, "made.txt")), "the command ran");
    await until(() => to("a1").some((x) => x.kind_ === "background" && x.gone.includes(note.id)), "taken back", { timeoutMs: 20_000 });
    await until(() => to("a1").some((x) => x.kind === "finished"), "the end", { timeoutMs: 20_000 });
    assert.equal(to("a1").find((x) => x.kind === "finished").body, "All is written.");
    assert.deepEqual(to("b2").filter((x) => x.kind === "finished"), [], "it did not ask to hear of that");

    assert.equal((await ask("/api/push/phone", { method: "DELETE", headers: view.headers })).status, 200);
    assert.equal((await ask(`/api/remote/devices/${full.id}`, { method: "DELETE" })).status, 200);
    assert.deepEqual((await ask("/api/push")).json.phones, [], "one signed out, one let go");
  });
});

describe("Filament's relay", () => {
  const OURS = "com.filamentdev.mobile";
  /** The relay, as it answers in turn. @param {(Response | Error)[]} answers */
  const relay = (...answers) => {
    /** @type {{ url: string, body: any }[]} */
    const got = [];
    const fetchImpl = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ o) => {
      got.push({ url, body: JSON.parse(o.body) });
      const a = answers[Math.min(got.length, answers.length) - 1];
      if (a instanceof Error) throw a;
      return a.clone();
    });
    return { got, relay: createRelay({ fetchImpl, againMs: 1 }) };
  };
  const said = (/** @type {number} */ status, reason = "") => Response.json({ status, reason });
  /** @type {any[]} */
  const direct = [];
  const apns = /** @type {any} */ ({ send: async (/** @type {any} */ key, /** @type {any} */ note) => (direct.push([key, note]), { ok: true, why: "" }), check: async () => "", stop() {} });
  const note = { id: "ask:r1", title: "Fix the login", body: "npm test" };

  // (fails before: false, and told nowhere)
  test("a phone with Filament's own app is told by it where the machine has no key: sealed, and where Apple finds it, nothing more", async () => {
    const r = relay(said(200));
    const push = createPush({ dataDir: null, apns, relay: r.relay });
    push.take("d1", phoneSays({ topic: OURS }));
    assert.deepEqual([push.told(), push.state().phones[0].relayed], [["d1"], true]);
    assert.equal(await push.note("d1", note), true);
    assert.equal(await push.takeBack("d1", "ask:r1"), true);
    const [first, back] = r.got;
    assert.equal(first.url, "https://push.filamentdev.com/v1/note");
    assert.deepEqual(Object.keys(first.body).sort(), ["collapse", "env", "k", "kind", "n", "token", "topic", "until"]);
    assert.doesNotMatch(JSON.stringify(r.got), /login|npm|ask:/);
    assert.equal(read(JSON.stringify(first.body)).body, "npm test");
    assert.deepEqual([first.body.kind, back.body.kind], ["alert", "background"]);
  });
  test("one with the person's own key goes to Apple directly; an app of another's is told only by a key", async () => {
    const r = relay(said(200));
    const push = createPush({ dataDir: null, apns, relay: r.relay });
    push.take("other", phoneSays({ token: "b2".repeat(32) }));
    assert.deepEqual([push.told(), await push.note("other", note)], [[], false]);
    push.take("d1", phoneSays({ topic: OURS }));
    await push.setKey({ text: PEM, name: `AuthKey_${KEY_ID}.p8`, team: "ABCDE12345" });
    await push.note("d1", note);
    assert.deepEqual([r.got.length, direct.length], [1, 0], "a key of another team's is not the app's");
    await push.setKey({ text: PEM, name: `AuthKey_${KEY_ID}.p8`, team: TEAM });
    assert.equal(push.state().phones.some((p) => p.relayed), false);
    await push.note("d1", note);
    assert.deepEqual([r.got.length, direct.length, direct[0][0].team], [1, 1, TEAM]);
  });
  test("a phone that is gone is let go; a busy or broken relay is asked once more, then said; one that refuses is not", async () => {
    const at = async (/** @type {(Response | Error)[]} */ ...answers) => {
      const r = relay(...answers);
      const push = createPush({ dataDir: null, apns, relay: r.relay });
      push.take("d1", phoneSays({ topic: OURS }));
      return { ok: await push.note("d1", note), asked: r.got.length, why: push.state().why, left: push.told().length };
    };
    assert.deepEqual(await at(said(410, "Unregistered")), { ok: false, asked: 1, why: "", left: 0 });
    assert.deepEqual(await at(said(503, "ServiceUnavailable"), said(200)), { ok: true, asked: 2, why: "", left: 1 });
    assert.deepEqual(await at(new TypeError("fetch failed"), said(200)), { ok: true, asked: 2, why: "", left: 1 });
    assert.match((await at(new TypeError("fetch failed"))).why, /^Filament's notification relay was not reached/);
    const slow = await at(Response.json({ why: "too many notes for one phone" }, { status: 429 }));
    assert.deepEqual([slow.asked, slow.why], [1, "Filament's notification relay did not take it (too many notes for one phone)"]);
    assert.match((await at(said(403, "InvalidProviderToken"))).why, /^Filament's notification relay can't reach Apple/);
  });
});

test("Settings › Machines: a phone the relay tells asks for no key, and says what goes where", async () => {
  const push = { key: null, why: "", phones: [{ device: "d1", team: TEAM, name: "My iPhone", wants: {}, at: 1, relayed: true }] };
  const leaf = { type: "boolean", default: false, description: "" };
  const api = async (/** @type {string} */ path) => (path === "/schema" ? { config: { server: { lan: { enabled: leaf } } } } : path === "/state" ? { machine: { name: "Workstation" }, viewer: "local", device: null, config: { server: {} } } : path === "/push" ? push : {});
  const p = await openMachines({ api, app: null, now: () => 1, confirm: async () => true }, {});
  await settle();
  assert.equal(subOf(rowAt(detailOf(p.body), "Notifications")), "My iPhone hears what needs you and what finished");
  assert.doesNotMatch(textOf(detailOf(p.body)), /Add the key/);
  await unfold(p.body, "Notifications");
  const more = textOf(byClass(detailOf(p.body), "mch-more")[0]);
  assert.match(more, /Filament's relay/);
  assert.doesNotMatch(more, /AuthKey_|push key/);
});

test("Settings › Machines: a phone that waits for a key, the file chosen, what Apple says of it, and the key removed", async () => {
  /** @type {any[]} */
  const calls = [];
  const phones = [{ device: "d1", team: TEAM, name: "My iPhone", wants: {}, at: 1 }];
  const state = { push: /** @type {any} */ ({ key: null, phones }), unasked: "" };
  const leaf = { type: "boolean", default: false, description: "" };
  const api = async (/** @type {string} */ path, /** @type {any} */ init = {}) => {
    if (init.method) calls.push([init.method, path, init.body]);
    if (path === "/schema") return { config: { server: { lan: { enabled: leaf } } } };
    if (path === "/state") return { machine: { name: "Workstation" }, viewer: "local", device: null, config: { server: {} } };
    if (path === "/push/key") state.push = { phones, key: init.method === "DELETE" ? null : { id: KEY_ID, team: TEAM, at: 1, why: "" } };
    if (path.startsWith("/push")) return { ...state.push, unasked: state.unasked };
    return {};
  };
  const p = await openMachines({ api, app: null, now: () => 1, confirm: async () => true }, {});
  const at = () => rowAt(detailOf(p.body), "Notifications");
  await settle();
  assert.match(subOf(at()), /My iPhone asks to hear of this computer's chats: Apple needs a push key/);
  const [input] = every(detailOf(p.body), (n) => n.attrs?.type === "file");
  await input.attrs.onchange({ target: { files: [{ name: `AuthKey_${KEY_ID}.p8`, text: async () => PEM }], value: "x" } });
  await settle();
  assert.deepEqual(calls.at(-1), ["POST", "/push/key", { name: `AuthKey_${KEY_ID}.p8`, text: PEM }]);
  assert.equal(subOf(at()), "My iPhone hears what needs you and what finished");
  await unfold(p.body, "Notifications");
  assert.match(textOf(byClass(detailOf(p.body), "mch-more")[0]), new RegExp(KEY_ID));
  await press(detailOf(p.body), "Remove the push key");
  assert.deepEqual(calls.at(-1).slice(0, 2), ["DELETE", "/push/key"]);
});
