// @ts-check
// A website's messages for its visitors' chats (src/app/site-messages.js): each taken once by its id, into the turn at
// work or as the next one; a note its turn never read goes as the next turn, once, whoever sends it first and whether or
// not Filament stopped in between.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { SENDS_KEPT, createSiteMessages, noteSendId } from "../src/app/site-messages.js";
import { plainContent } from "../src/http/admin/embed.js";
import { createEventBus } from "../src/services/events.js";
import { createRunLog } from "../src/services/runs.js";
import { noteSendId as pageNoteSendId } from "../src/ui/harness/lib/queue-rules.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

const CHAT = "h1";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const json = (/** @type {number} */ status, /** @type {any} */ body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** @type {{ meta: Record<string, any>, turns: any[], live: string | null, ready: boolean, posts: { path: string, body: any }[], answer: (body: any) => Response, said: string[] }} */
let now;
/** @type {ReturnType<typeof createEventBus>} */
let events;
/** @type {ReturnType<typeof createRunLog>} */
let runs;
/** @type {ReturnType<typeof createSiteMessages>[]} */
let made = [];

beforeEach(() => {
  events = createEventBus();
  runs = createRunLog({ events, dataDir: scratchDir("filament-site-messages-"), config: () => ({}) });
  now = { meta: {}, turns: [], live: null, ready: true, posts: [], answer: () => json(200, {}), said: [] };
});
afterEach(async () => {
  for (const m of made.splice(0)) m.close();
  await runs.close?.();
});

const messages = () => {
  const m = createSiteMessages({
    archive: () => ({
      metaOf: () => structuredClone(now.meta),
      updateMeta: (/** @type {string} */ _id, /** @type {(m: any) => void} */ change) => (change(now.meta), structuredClone(now.meta)),
      getTurns: () => now.turns,
      visitorChats: () => [{ id: CHAT }],
    }),
    sessions: () => ({ liveState: () => ({ live: now.live ? { requestId: now.live } : null }) }),
    runs,
    events,
    call: async (path, body) => {
      now.posts.push({ path, body });
      const run = /^runs\/([^/]+)\/steer$/.exec(path)?.[1];
      if (!run) return now.answer(body);
      const out = runs.steer(run, /** @type {any} */ (body));
      return json(out.ok ? 200 : /has ended/.test(out.error) ? 409 : 400, out);
    },
    plain: plainContent,
    ready: () => now.ready,
    log: (_l, m) => now.said.push(m),
    againMs: 5,
  });
  made.push(m);
  return m;
};
/** A turn of the chat's at work: its run's mailbox. @param {string} id */
const turn = (id, kind = "agent-turn") => {
  runs.startRun({ id, kind, meta: { chain: CHAT, steerImages: true } });
  now.live = id;
  return runs.mailbox(id);
};
const ends = (/** @type {string} */ id) => {
  now.live = null;
  runs.endRun(id, { status: "done" });
};
const turnsPosted = () => now.posts.filter((p) => p.path === `sessions/${CHAT}/turns`).map((p) => p.body);

test("a note its turn read is done with; one it never read goes as the next turn, by the name a window sends it by", async () => {
  const m = messages();
  const box = turn("run-1");
  assert.equal((await m.send(CHAT, { id: "message-1", text: "in green" })).as, "note");
  box.read();
  assert.equal((await m.send(CHAT, { id: "message-2", text: "and larger" })).as, "note");
  const [, left] = now.meta.siteNotes;
  ends("run-1");
  await until(() => turnsPosted().length === 1, "the message to go");
  await m.settled();
  assert.deepEqual(turnsPosted(), [{ content: [{ type: "text", text: "and larger" }], stream: true, sendId: pageNoteSendId("run-1", left.note), sendAsIs: true, commands: false }]);
  assert.deepEqual(now.meta, { siteSends: ["message-1", "message-2"] });
  assert.equal((await m.send(CHAT, { id: "message-2", text: "and larger" })).again, true);
  assert.equal(noteSendId("run/1", "s2-ab"), pageNoteSendId("run/1", "s2-ab"));
});

test("a window that sent it first leaves nothing to send", async () => {
  const m = messages();
  turn("run-1");
  await m.send(CHAT, { id: "message-1", text: "in green" });
  now.answer = () => json(409, { error: "another window of this chat sent this message already", sent: true });
  ends("run-1");
  await until(() => !now.meta.siteNotes, "the note to be done with");
  assert.equal(turnsPosted().length, 1);
});

test("several left unread go one a turn, in the order sent, each waiting for the turn before it", async () => {
  const m = messages();
  turn("run-1");
  for (const n of [1, 2]) await m.send(CHAT, { id: `message-${n}`, text: `words ${n}` });
  now.answer = () => (turn("run-2"), json(200, {}));
  ends("run-1");
  await until(() => now.live === "run-2", "the first to go");
  await m.settled();
  assert.deepEqual(turnsPosted().map((b) => b.content[0].text), ["words 1"]);
  now.answer = () => json(200, {});
  ends("run-2");
  await until(() => !now.meta.siteNotes, "the second to go");
  assert.deepEqual(turnsPosted().map((b) => b.content[0].text), ["words 1", "words 2"]);
});

test("a turn that has the chat meanwhile is waited for; a refusal is said, and it is tried again as a turn ends", async () => {
  const m = messages();
  turn("run-1");
  await m.send(CHAT, { id: "message-1", text: "in green" });
  let refusals = 0;
  now.answer = () => (++refusals < 4 ? json(409, { error: "a turn is already running", holder: { window: "harness" } }) : json(409, { error: "the context is full", needsCompaction: true }));
  ends("run-1");
  await until(() => now.said.length === 1, "the refusal to be said");
  assert.match(now.said[0], /the context is full/);
  assert.equal(now.meta.siteNotes.length, 1, "kept");
  now.answer = () => json(200, {});
  turn("run-2");
  ends("run-2");
  await until(() => !now.meta.siteNotes, "the message to go");
});

test("one left unread as Filament stopped goes at the next start, and one taken back or changed is as it was left", async () => {
  const m = messages();
  turn("run-1");
  for (const n of [1, 2]) await m.send(CHAT, { id: `message-${n}`, text: `words ${n}` });
  const [first, second] = now.meta.siteNotes;
  runs.dropSteer("run-1", first.note);
  runs.editSteer("run-1", second.note, { text: "other words" });
  now.ready = false;
  ends("run-1");
  await m.settled();
  assert.deepEqual([turnsPosted().length, now.meta.siteNotes.length], [0, 2]);
  m.close();
  now.ready = true;
  messages().start();
  await until(() => !now.meta.siteNotes, "the message to go");
  assert.deepEqual(turnsPosted().map((b) => b.content), [[{ type: "text", text: "other words" }]]);
});

test("a picture goes with its words both times", async () => {
  const m = messages();
  turn("run-1");
  const picture = { type: "image", source: { type: "base64", media_type: "image/png", data: PNG } };
  await m.send(CHAT, { id: "message-1", content: [{ type: "text", text: "like this" }, picture] });
  ends("run-1");
  await until(() => turnsPosted().length === 1, "the message to go");
  assert.deepEqual(turnsPosted()[0].content, [picture, { type: "text", text: "like this" }]);
});

test("a message that meets a turn as it starts waits for its run; one its turn cannot take is not taken", async () => {
  const m = messages();
  let asked = 0;
  now.answer = () => {
    if (++asked === 2) turn("run-1");
    return json(409, { error: "a turn is already running in this session", holder: { window: "harness", requestId: null } });
  };
  assert.equal((await m.send(CHAT, { id: "message-1", text: "hello" })).as, "note");
  ends("run-1");
  runs.startRun({ id: "run-2", kind: "coding-agent", meta: { chain: CHAT, steer: "queue" } });
  now.live = "run-2";
  await assert.rejects(m.send(CHAT, { id: "message-2", text: "hello" }), (/** @type {any} */ e) => e.status === 409 && /takes no words/.test(e.message));
  assert.ok(!now.meta.siteSends.includes("message-2"));
});

test("the ids kept are the newest", async () => {
  const m = messages();
  for (let i = 0; i <= SENDS_KEPT; i++) await m.send(CHAT, { id: `message-${i}`, text: "x" });
  assert.equal(now.meta.siteSends.length, SENDS_KEPT);
  assert.equal(now.meta.siteSends[0], "message-1");
});
