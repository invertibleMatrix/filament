// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { Archive } from "../src/services/memory/archive.js";
import { eventAudience, eventCatalog, eventFilter, eventOccurrence, eventVisible, inputEvent, turnEvent, flowEvent } from "../src/core/mcp-events.js";

const chatId = "abcd1234";
const projectId = "42c0ffee1234";
const now = 1800000000000;
const grant = { id: "read-1", projectId, chatId: null, events: ["turn.settled", "input.needed", "input.resolved", "flow.changed"], issuedAt: now - 1, expiresAt: now + 100 };
const row = { id: chatId, project_id: projectId, kind: "interactive", meta: {}, child: false, title: "private title" };
const archive = {
  eventChat: () => row,
  agentsChat: () => false,
};
const audience = () => eventAudience(chatId, archive, () => false);
const extra = { question: "private question", words: ["private answer"], tool: "private command", secret: "private key", summary: "private output" };

test("a subscription has to name an allowed event and can only narrow its grant", () => {
  assert.deepEqual(eventCatalog(null, now), []);
  assert.deepEqual(eventCatalog({ ...grant, expiresAt: now }, now), []);
  assert.deepEqual(eventCatalog({ ...grant, events: ["input.needed"] }, now).map((e) => e.name), ["input.needed"]);
  for (const type of eventCatalog(grant, now)) {
    assert.equal(type.inputSchema.additionalProperties, false);
    assert.equal(type.payloadSchema.additionalProperties, false);
    assert.deepEqual(type.delivery, ["poll", "push"]);
  }
  assert.deepEqual(eventFilter(grant, "turn.settled", {}, now), { name: "turn.settled", chatId: null });
  assert.deepEqual(eventFilter(grant, "turn.settled", { chatId }, now), { name: "turn.settled", chatId });
  const one = { ...grant, chatId };
  assert.deepEqual(eventFilter(one, "turn.settled", undefined, now), { name: "turn.settled", chatId });
  for (const args of [null, [], "any", { projectId }, { chatId: "" }, { chatId: "efgh5678" }, { includeChildren: true }])
    assert.equal(eventFilter(one, "turn.settled", args, now), null);
  assert.equal(eventFilter(grant, "tool.output", {}, now), null);
  assert.equal(eventFilter({ ...grant, events: [] }, "turn.settled", {}, now), null);
  assert.equal(eventFilter({ ...grant, projectId: "none" }, "turn.settled", {}, now), null);
});

test("only settled turns, person-facing input transitions and known flow states have a public shape", () => {
  assert.equal(turnEvent(chatId, { turn: 7, paused: true }), null);
  assert.equal(turnEvent(chatId, { turn: null }), null);
  assert.equal(turnEvent(chatId, { turn: -1 }), null);
  for (const outcome of ["done", "failed", "stopped"]) {
    const fact = turnEvent(chatId, { ...extra, turn: 7, failed: outcome !== "done", stopped: outcome === "stopped" });
    assert.deepEqual(fact, { name: "turn.settled", data: { chatId, turn: 7, outcome } });
  }
  assert.equal(inputEvent(chatId, { id: "123", open: true, to: "lead" }), null);
  assert.equal(inputEvent(chatId, { id: "123", open: true, kind: "lead" }), null);
  const input = { ...extra, id: "private request id", open: true };
  const start = inputEvent(chatId, input);
  const end = inputEvent(chatId, { ...input, open: false });
  assert.ok(start && end);
  assert.equal(start.name, "input.needed");
  assert.equal(end.name, "input.resolved");
  assert.deepEqual(start.data, end.data);
  assert.match(start.data.inputId, /^[0-9a-f]{32}$/);
  assert.doesNotMatch(JSON.stringify([start, end]), /private/);
  assert.notEqual(inputEvent("efgh5678", input)?.data.inputId, start.data.inputId);
  for (const state of ["draft", "running", "holds", "stopped", "done", "cut", "removed"]) {
    const fact = flowEvent(chatId, { ...extra, state, id: "fl-0123abcd" });
    assert.deepEqual(fact, { name: "flow.changed", data: { chatId, flowId: "fl-0123abcd", state } });
  }
  assert.equal(flowEvent(chatId, { id: "private", state: "running" }), null);
  assert.equal(flowEvent(chatId, { id: "fl-0123abcd", state: "private" }), null);
  assert.equal(turnEvent("private path", { turn: 4 }), null);
});

test("an occurrence keeps the same id on replay and is filtered at delivery, including after a move or revocation", () => {
  const who = audience();
  const fact = turnEvent(chatId, { turn: 9, ...extra });
  assert.ok(who && fact);
  const event = eventOccurrence(fact, now);
  assert.equal(event.timestamp, new Date(now).toISOString());
  assert.notEqual(eventOccurrence(fact, now).eventId, event.eventId);
  assert.deepEqual(Object.keys(event).sort(), ["data", "eventId", "name", "timestamp"]);
  const record = { grantId: grant.id, audience: who, event };
  const filter = { name: fact.name, chatId: null };
  const replay = JSON.parse(JSON.stringify(record));
  assert.ok(eventVisible(grant, filter, replay, who, now));
  assert.equal(replay.event.eventId, event.eventId);
  assert.doesNotMatch(JSON.stringify(record), /private/);
  for (const denied of [null, { ...grant, id: "new" }, { ...grant, events: [] }, { ...grant, expiresAt: now }, { ...grant, issuedAt: now + 1 }, { ...grant, chatId: "efgh5678" }, { ...grant, projectId: "aabbccddeeff" }])
    assert.equal(eventVisible(denied, filter, replay, who, now), false);
  for (const moved of [null, { ...who, projectId: "aabbccddeeff" }, { ...who, chatId: "efgh5678" }, { ...who, child: true }])
    assert.equal(eventVisible(grant, filter, replay, moved, now), false);
  assert.equal(eventVisible(grant, { ...filter, chatId: "efgh5678" }, replay, who, now), false);
  assert.equal(eventVisible(grant, { ...filter, name: "input.needed" }, replay, who, now), false);
  assert.equal(eventVisible({ ...grant, issuedAt: now + 1 }, filter, replay, who, now + 2), false);
  replay.event.data.words = extra.words;
  assert.equal(eventVisible(grant, filter, replay, who, now), false);
  assert.throws(() => eventOccurrence(replay.event, now), /event/i);
});

test("malformed saved events are skipped without interrupting replay", () => {
  const who = audience();
  const fact = turnEvent(chatId, { turn: 3 });
  assert.ok(who && fact);
  const record = { grantId: grant.id, audience: who, event: eventOccurrence(fact, now) };
  const filter = { name: fact.name, chatId: null };
  for (const corrupt of [null, { ...record, event: null }, { ...record, audience: null },
    { ...record, event: { ...record.event, timestamp: {} } }, { ...record, event: { ...record.event, data: null } }])
    assert.equal(eventVisible(grant, filter, JSON.parse(JSON.stringify(corrupt)), who, now), false);
});

test("changing a returned schema cannot change the public values", () => {
  const first = eventCatalog(grant, now);
  const before = structuredClone(first);
  first[0].delivery.push("other");
  const flow = first.find((type) => type.name === "flow.changed");
  assert.ok(flow);
  const fields = /** @type {Record<string, any>} */ (flow.payloadSchema.properties);
  fields.state.enum.push("other");
  assert.equal(flowEvent(chatId, { id: "fl-00112233", state: "other" }), null);
  assert.deepEqual(eventCatalog(grant, now), before);
});

test("unreadable visibility flags never grant access to a chat", () => {
  const db = new Archive({ file: ":memory:" });
  try {
    const chat = db.chainForKey("broken", { cwd: "/project" });
    const read = () => eventAudience(chat.id, db, () => false);
    assert.ok(read());
    for (const bad of ["{", "[]", "true", "null", '"text"']) {
      db.db.prepare("UPDATE chains SET meta_json = ? WHERE id = ?").run(bad, chat.id);
      assert.equal(read(), null, bad);
    }
  } finally {
    db.close();
  }
});

test("a parent column or a legacy beside link identifies a child without any flags", () => {
  const db = new Archive({ file: ":memory:" });
  try {
    const lead = db.chainForKey("lead", { cwd: "/project" });
    const child = db.chainForKey("child", { cwd: "/project", parentId: lead.id });
    const beside = db.chainForKey("beside", { cwd: "/project" });
    db.link(beside.id, lead.id, "beside");
    for (const chat of [child, beside]) assert.equal(eventAudience(chat.id, db, () => false)?.child, true);
    assert.equal(eventAudience(lead.id, db, () => false)?.child, false);
  } finally {
    db.close();
  }
});

test("a live archive changes the same chat's eligibility on link, privacy change and archive", () => {
  const db = new Archive({ file: ":memory:" });
  try {
    const lead = db.chainForKey("lead", { cwd: "/project" });
    const thread = db.chainForKey("thread", { cwd: "/project" });
    const read = () => eventAudience(thread.id, db, () => false);
    assert.deepEqual(read(), { chatId: thread.id, projectId: lead.project_id, child: false });
    const fact = turnEvent(thread.id, { turn: 1 });
    const who = read();
    assert.ok(fact && who);
    const record = { grantId: grant.id, event: eventOccurrence(fact, now), audience: who };
    const replay = () => eventVisible({ ...grant, projectId: who.projectId }, { name: fact.name, chatId: null }, record, read(), now);
    assert.ok(replay());
    db.setProjectArchived(who.projectId, true);
    assert.equal(replay(), false);
    db.setProjectArchived(who.projectId, false);
    assert.ok(replay());
    db.mergeMeta(thread.id, { hidden: true });
    assert.equal(replay(), false);
    db.mergeMeta(thread.id, { hidden: false });
    db.link(thread.id, lead.id, "thread");
    assert.equal(read()?.child, true);
    assert.equal(replay(), false);
    db.mergeMeta(thread.id, { namedApart: true });
    assert.equal(read(), null);
    db.mergeMeta(thread.id, { namedApart: false, archived: true });
    assert.equal(read(), null);
    db.mergeMeta(thread.id, { archived: false, agentDevice: "agent" });
    assert.equal(read(), null);
  } finally {
    db.close();
  }
});

test("a project grant does not include child chats, even if a filter names one", () => {
  const child = eventAudience(chatId, { ...archive, eventChat: () => ({ ...row, child: true }) }, () => false);
  assert.ok(child?.child);
  const fact = flowEvent(chatId, { id: "fl-00112233", state: "holds" });
  assert.ok(fact);
  const record = { grantId: grant.id, audience: child, event: eventOccurrence(fact, now) };
  const filter = { name: fact.name, chatId };
  assert.equal(eventVisible(grant, filter, record, child, now), false);
  assert.equal(eventVisible({ ...grant, chatId }, filter, record, child, now), true);
  assert.equal(eventVisible(grant, filter, record, audience(), now), false);
  assert.equal(eventAudience(chatId, { ...archive, eventChat: () => ({ ...row, kind: "fork" }) }, () => false)?.child, true);
  for (const key of ["flowBox", "beside"])
    assert.equal(eventAudience(chatId, { ...archive, eventChat: () => ({ ...row, meta: { [key]: {} } }) }, () => false)?.child, true);
});

test("missing, hidden, remote worker and private chats cannot supply an audience", () => {
  assert.deepEqual(audience(), { projectId, chatId, child: false });
  for (const key of ["archived", "hidden", "routine", "agentDevice", "namedApart", "ask", "remoteThread"])
    assert.equal(eventAudience(chatId, { ...archive, eventChat: () => ({ ...row, meta: { [key]: true } }) }, () => false), null, key);
  for (const chain of [null, { ...row, kind: "other" }, { ...row, project_id: "none" }, { ...row, id: "efgh5678" }])
    assert.equal(eventAudience(chatId, { ...archive, eventChat: () => chain }, () => false), null);
  assert.equal(eventAudience(chatId, { ...archive, agentsChat: () => true }, () => false), null);
  assert.equal(eventAudience(chatId, archive, () => true), null);
  assert.equal(eventAudience(chatId, archive, () => { throw new Error("unreadable"); }), null);
});
