import { uuid } from "expo";
import { coordinate } from "../../src/connection/writer/coordinate";
import { drafts } from "../../src/connection/turns/draft";
import { delivery } from "../../src/connection/turns/delivery";

jest.mock("expo", () => ({ uuid: { v4: jest.fn() } }));

const device = { handle: "saved", machineId: "mac", deviceId: "phone" };
const identity = {
  who: "device", machine: { id: "mac" }, device: { id: "phone", scope: "full" },
};
const session = "/api/sessions/chat";
const ok = (body, status = 200) => ({ status, body: JSON.stringify(body) });
const ready = { chainId: "chat", live: null, paused: null, turns: [] };

async function setup(target = device, chain = "chat", guards = ["writer", "asks"]) {
  let emit, writer, n = 0;
  const here = { key: "device:phone" };
  const abort = new AbortController();
  const { signal } = abort;
  const changes = [];
  const calls = [];
  const posts = () => calls.filter((r) => r.path.endsWith("/turns"));
  const host = {
    claimed: false, guards, identity, history: ready, live: { archived: false, live: null }, asks: { chainId: "chat", asks: [] },
    post: ({ sendId }) => {
      host.history = { ...ready, turns: [{ turnId: 7, sends: ["another-id", sendId] }] };
      return ok({ type: "message" });
    },
  };
  const native = {
    addListener: (_, fn) => { emit = fn; return { remove() {} }; },
    cancel: jest.fn(),
    request: jest.fn(async (handle, id, req) => {
      if (req.path === "/api/tabs/open") {
        const { peek } = JSON.parse(req.body);
        if (!peek) host.claimed = true;
        return ok({ chainId: "chat", guards: host.guards, writer: host.claimed ? req.tab : null, you: host.claimed, here, where: here });
      }
      calls.push(req);
      if (req.path === "/api/remote/me") return ok(host.identity);
      if (req.path.endsWith("/settings?speed=1")) return ok({ chainId: "chat", hash: host.hash ?? "config", effective: { model: {} }, orderAgent: host.order });
      if (req.path.endsWith("/live-state")) return ok(host.live);
      if (req.path === "/api/runs/before") return ok({ run: host.prior });
      if (req.path === session + "/switch") return ok({ switch: host.change ?? null });
      if (req.path.endsWith("/asks")) return ok(host.asks);
      if (req.path.includes("/transcript?")) return ok(host.history);
      if (req.path.endsWith("/compose?dry=1&compaction=1")) return ok({
        chainId: "chat", compaction: { native: true, methods: { fold: { possible: true } }, writers: {} },
      });
      if (req.path.endsWith("/compact")) return host.compact(JSON.parse(req.body));
      if (req.path.endsWith("/turns")) return host.post(JSON.parse(req.body));
      throw new Error("Unexpected request");
    }),
  };
  const coord = coordinate(native, device, {
    access: { machineId: "mac", scope: "full" }, tab: "mobile", stream: "s", signal,
  }, (value) => { writer = value; });
  await coord.show("chat");
  await coord.compose(writer);
  const grant = writer;
  uuid.v4.mockImplementation(() => "mobile-id-" + ++n);
  const box = delivery(native, target, chain, (state) => changes.push(state));
  const send = (state = box.current(), text = "Hello", snapshot = grant) =>
    box.send(state, coord, snapshot, text, signal);
  const revoke = () => emit({ id: "s", type: "message",
    body: JSON.stringify({ type: "writer", chainId: "chat", tab: "desk" }) });
  return { box, send, host, coord, calls, posts, changes, native, abort, revoke, writer: () => writer };
}

it("uses the displayed grant once, preserves text and confirms only the exact send in history", async () => {
  const h = await setup();
  const start = h.box.current();
  await Promise.all([h.send(start, " /allow "), h.send(start)]);
  await h.send(start);
  expect(h.posts()).toEqual([{
    path: session + "/turns", method: "guardedTurn", tab: "mobile",
    body: JSON.stringify({ content: " /allow ", sendId: "mobile-id-1", commands: false, stream: false, previewOptions: true }),
  }]);
  expect(h.changes.map((s) => s.status)).toEqual(["pending", "confirmed"]);
  expect(h.box.current()).toEqual({ status: "confirmed", sendId: "mobile-id-1", turnId: 7 });
  expect(h.calls.every((r) => r.tab === "mobile")).toBe(true);
  await h.send();
  expect(h.posts()).toHaveLength(2);
  expect(h.box.current().sendId).toBe("mobile-id-2");
});

it.each([{ machineId: "pc" }, { deviceId: "other" }, { handle: "replaced" }, { chain: "other" }])(
  "rejects a grant belonging to another binding %j", async ({ chain, ...other }) => {
    const h = await setup({ ...device, ...other }, chain);
    await h.send();
    expect(h.calls).toHaveLength(0);
  },
);

it("rejects a copied grant, blank text and oversized text before a network call", async () => {
  const h = await setup();
  await h.send(h.box.current(), "Hello", { ...h.writer() });
  await h.send(h.box.current(), " \n ");
  await h.send(h.box.current(), "x".repeat(4 * 1024 * 1024));
  expect(h.calls).toHaveLength(0);
});

it.each([
  ["identity", { ...identity, device: { id: "phone", scope: "view" } }],
  ["identity", { ...identity, machine: { id: "pc" } }],
  ["live", { archived: true, live: null }],
  ["live", { archived: false, live: { requestId: "old" } }],
  ["live", {}],
  ["asks", { chainId: "chat", asks: [{ id: "ask" }] }],
  ["asks", { chainId: "elsewhere", asks: [] }],
  ["history", { ...ready, paused: { requestId: "card" } }],
  ["history", { ...ready, remote: null }],
  ["history", { ...ready, away: {} }],
  ["history", { ...ready, chainId: "other" }],
])("blocks when %s changes before dispatch (%j)", async (key, value) => {
  const h = await setup();
  h.host[key] = value;
  await h.send();
  expect(h.posts()).toHaveLength(0);
  expect(h.box.current().status).toBe("blocked");
});

it.each(["revoke", "abort"])("checks the original grant again after reads (%s)", async (action) => {
  const h = await setup();
  const sent = h.send();
  if (action === "abort") h.abort.abort();
  else h.revoke();
  await sent;
  expect(h.posts()).toHaveLength(0);
  expect(h.box.current().status).toBe("blocked");
});

it("rechecks the live tab without reclaiming after a silent events disconnect", async () => {
  const h = await setup();
  h.host.claimed = false;
  await h.send();
  expect(h.posts()).toHaveLength(0);
  expect(h.host.claimed).toBe(false);
  expect(h.writer().status).toBe("readonly");
  expect(h.box.current()).toEqual({ status: "blocked", reason: "writer" });
});

it.each([[{ guard: "asks" }, "busy"], [{ readOnly: true }, "writer"], [{ holder: { window: "harness" } }, "busy"]])(
  "surfaces host refusal %j without retry or takeover", async (body, reason) => {
    const h = await setup();
    h.host.post = () => ok(body, 409);
    await h.send();
    expect(h.posts()).toHaveLength(1);
    expect(h.box.current()).toEqual({ status: "blocked", reason });
    expect(h.writer().status).toBe(reason === "writer" ? "readonly" : "mine");
  },
);

it("retains only the ID on interruption and reconciles on a new connection without another POST", async () => {
  const h = await setup();
  h.host.post = () => { h.abort.abort(); throw new Error("offline"); };
  await h.send();
  const lost = h.box.current();
  expect(lost).toEqual({ status: "uncertain", sendId: "mobile-id-1" });
  const signal = new AbortController().signal;
  const receipt = { turnId: 9, sends: [lost.sendId] };
  for (const history of [
    { ...ready, turns: [{ turnId: 8, user: { content: "Hello" }, sends: ["another-id"] }] },
    { ...ready, turns: [receipt], chainId: "other" },
    { ...ready, turns: [receipt], remote: {} },
    { ...ready, turns: [{ sends: [lost.sendId] }] },
    { ...ready, turns: [receipt, { ...receipt, turnId: 10 }] },
  ]) {
    h.host.history = history;
    await h.box.check("newtab", signal);
    expect(h.box.current()).toEqual(lost);
  }
  h.host.history = { ...ready, turns: [receipt] };
  h.host.identity = { ...identity, machine: { id: "pc" } };
  await h.box.check("newtab", signal);
  expect(h.box.current()).toEqual(lost);
  h.host.identity = identity;
  await h.box.check("newtab", signal);
  expect(h.box.current()).toEqual({ status: "confirmed", sendId: lost.sendId, turnId: 9 });
  expect(h.posts()).toHaveLength(1);
});

it.each([200, 409, 500])("keeps an unproven response (%i) uncertain and prevents another send", async (status) => {
  const h = await setup();
  h.host.post = () => ok({}, status);
  await h.send();
  await h.send();
  expect(h.box.current().status).toBe("uncertain");
  expect(h.posts()).toHaveLength(1);
});

it.each([[null], [["writer"]], [["asks"]], ["writer,asks"]])(
  "requires a host with both native guards, given %j", async (guards) => {
    const h = await setup(device, "chat", guards);
    await h.send();
    expect(h.box.current()).toEqual({ status: "blocked", reason: "unsupported" });
    expect(h.calls).toHaveLength(0);
  },
);

it("will not post if the host no longer supports the guards at the last peek", async () => {
  const h = await setup();
  h.host.guards = [];
  await h.send();
  expect(h.posts()).toHaveLength(0);
  expect(h.box.current()).toEqual({ status: "blocked", reason: "unsupported" });
});

it("does not reuse the previous receipt or a send ID already in the chat", async () => {
  const h = await setup();
  await h.send();
  uuid.v4.mockReturnValue("mobile-id-1");
  await h.send();
  await h.send();
  expect(h.posts()).toHaveLength(1);
  expect(h.box.current().status).toBe("blocked");
});

it.each([true, "unknown", {}, { window: false }])("treats an unrecognized 409 holder %j as uncertain", async (holder) => {
  const h = await setup();
  h.host.post = () => ok({ holder }, 409);
  await h.send();
  await h.send();
  expect(h.box.current().status).toBe("uncertain");
  expect(h.posts()).toHaveLength(1);
});

it("loses control after dispatch without losing the receipt or reclaiming the chat", async () => {
  const h = await setup();
  let started, drop;
  const accepted = new Promise((resolve) => { started = resolve; });
  h.host.post = () => new Promise((_, reject) => { drop = reject; started(); });
  const sending = h.send();
  await accepted;
  h.revoke();
  drop(new Error("response lost"));
  await sending;
  expect(h.box.current().status).toBe("uncertain");
  h.host.history = { ...ready, turns: [{ turnId: 8, sends: ["mobile-id-1"] }] };
  await h.box.check("reader", new AbortController().signal);
  expect(h.box.current().status).toBe("confirmed");
  expect(h.writer().status).toBe("elsewhere");
  expect(h.posts()).toHaveLength(1);
});

it.each(["Hello", "  @mem check", " /status", "<tag> /set"])(
  "enables host command handling and routing only after explicit review of %s", async (text) => {
    const h = await setup();
    await h.send(h.box.current(), text);
    expect(JSON.parse(h.posts()[0].body)).toMatchObject({ content: text, commands: false });
    h.host.order = "coder";
    await h.box.send(h.box.current(), h.coord, h.writer(), text, h.abort.signal, { interpret: true });
    expect(JSON.parse(h.posts()[1].body)).toMatchObject({ content: text, commands: true });
  },
);

async function queued() {
  const h = await setup();
  const draft = drafts(h.native).forChat(device, "chat");
  const grant = h.writer();
  const control = { editor: { writer: h.coord, signal: h.abort.signal }, grant };
  h.host.prior = { id: "before", status: "done", meta: { chain: "chat" } };
  h.host.history = { ...ready, turns: [{ turnId: 3, requestIds: ["before"], final: { content: "Done" } }] };
  const file = { name: "read.md", type: "text/plain", data: "hello" };
  await draft.attach(async () => file);
  draft.edit("First");
  expect(draft.enqueue({ grant, after: "before" })).toBe(true);
  draft.edit("Second");
  expect(draft.enqueue()).toBe(true);
  draft.edit("Draft", { start: 2, end: 3 });
  const { queue: [head], arm } = draft.get();
  return { ...h, draft, file, control, head, arm, next: () => draft.next(control, head, arm) };
}

it("sends a queued attachment once, keeps a different draft and follows the confirmed turn only", async () => {
  const h = await queued();
  await Promise.all([h.next(), h.next()]);
  await h.next();
  const state = h.draft.get();
  expect(state).toMatchObject({ text: "Draft", selection: { start: 2, end: 3 },
    arm: { after: 7 }, receipt: { status: "confirmed" }, queue: [{ text: "Second" }] });
  expect(h.posts()).toHaveLength(1);
  expect(JSON.parse(h.posts()[0].body)).toMatchObject({ commands: false, content: [
    { type: "text", text: "\n\nFile: read.md\n```\nhello\n```" }, { type: "text", text: "First" },
  ] });
  await h.draft.next(h.control, state.queue[0], state.arm);
  expect(h.posts()).toHaveLength(1);
  expect(h.draft.get().arm).toBeUndefined();
});

it.each(["failed", "rewound", "switched", "moved", "asks", "lost", "stale", "disarmed", "unsupported"])(
  "does not drain the queue when the prior turn or writer changed (%s)", async (what) => {
    const h = await queued();
    if (what === "rewound") h.host.history.turns[0].rewound = { line: "moved" };
    if (what === "failed") h.host.prior.status = "failed";
    if (what === "switched") h.host.change = { pending: { problem: "Not available" } };
    if (what === "moved") h.host.prior.meta.chain = "other";
    if (what === "asks") h.host.asks = { chainId: "chat", asks: [{ id: "card" }] };
    if (what === "lost") h.revoke();
    if (what === "stale") h.host.history.turns[0].requestIds = ["later"];
    if (what === "disarmed") h.draft.pause();
    if (what === "unsupported") h.host.guards = [];
    await h.next();
    expect(h.posts()).toHaveLength(0);
    expect(h.draft.get().queue[0]).toBe(h.head);
  });

it("reconciles an uncertain queued upload after reconnect without draining a second item", async () => {
  const h = await queued();
  h.host.post = () => { throw new Error("lost"); };
  await h.next();
  expect(h.draft.get().receipt.status).toBe("uncertain");
  expect(h.draft.get().arm).toBeUndefined();
  h.draft.change(h.head, "edit");
  await h.draft.next(h.control, h.head);
  expect(h.draft.get().queue[0]).toBe(h.head);
  h.host.history = { ...ready, turns: [{ turnId: 4, sends: [h.draft.get().receipt.sendId] }] };
  await h.draft.sends.check("reopened-tab", h.abort.signal);
  expect(h.draft.get()).toMatchObject({ text: "Draft", queue: [{ text: "Second" }], receipt: { status: "confirmed" } });
  expect(h.draft.get().arm).toBeUndefined();
  expect(h.posts()).toHaveLength(1);
});

it("edits queued files into a draft and reorders or removes only the selected entry", async () => {
  const h = await queued();
  h.draft.change(h.head, "down");
  expect(h.draft.get().queue[1]).toBe(h.head);
  h.draft.change(h.head, "edit");
  expect(h.draft.get()).toMatchObject({ text: "First\n\nDraft", files: [h.file], queue: [{ text: "Second" }] });
  h.draft.change(h.draft.get().queue[0], "remove");
  h.draft.edit("/set unsafe");
  expect(h.draft.enqueue()).toBe(false);
  expect(h.draft.get().queue).toHaveLength(0);
  expect(h.posts()).toHaveLength(0);
});

it("disables configurable host commands for plain words and never silently skips automatic routing", async () => {
  const h = await setup();
  await h.send(h.box.current(), "!mem forget i123");
  expect(JSON.parse(h.posts()[0].body).commands).toBe(false);
  h.host.order = "coder";
  await h.send();
  expect(h.box.current()).toEqual({ status: "blocked", reason: "route" });
  expect(h.posts()).toHaveLength(1);
});

it.each([["switchQuestion", "handoff"], ["resumeQuestion", "handoff"], ["needsCompaction", "room"]])(
  "keeps the draft editable on documented pre-turn refusal %s", async (flag, reason) => {
    const h = await setup();
    h.host.post = () => ok({ [flag]: flag === "needsCompaction" ? true : { why: "model" } }, 409);
    await h.send();
    expect(h.box.current()).toEqual({ status: "blocked", reason });
  });

it("rechecks the predecessor after a writer peek before advancing the queue", async () => {
  const h = await queued();
  const original = h.native.request.getMockImplementation();
  h.native.request.mockImplementation((handle, id, req) => {
    if (req.path === "/api/tabs/open") h.host.history = { ...ready, turns: [{ turnId: 5, requestIds: ["later"] }] };
    return original(handle, id, req);
  });
  await h.next();
  expect(h.posts()).toHaveLength(0);
  expect(h.draft.get().queue[0]).toBe(h.head);
});

it("narrows a receipt read when the page containing older attachments exceeds the native limit", async () => {
  const h = await setup();
  const original = h.native.request.getMockImplementation();
  h.native.request.mockImplementation((handle, id, req) => req.path.endsWith("limit=40")
    ? Promise.reject({ code: "overflow" }) : original(handle, id, req));
  await h.send();
  expect(h.box.current().status).toBe("confirmed");
  expect(h.posts()).toHaveLength(1);
});

const switched = {
  switchQuestion: { from: { name: "First" }, to: { name: "Second" }, resumes: false, usable: 500, own: 100,
    suggested: "plain", handoff: { way: "summary", by: "First" }, side: { way: "side", by: "Small" } },
  forms: { plain: { tokens: 700 }, "fold+2": { tokens: 200 }, fold: { tokens: 100 }, words: { tokens: 80 } },
};
const cold = { resumeQuestion: { why: "cold", ways: ["fold", "way:self", "side"], held: 1200, usable: 3000 } };
const fallback = { fallbackQuestion: {
  next: { upstream: "backup", model: "local", paid: true, allowed: true },
  confirm: { hash: "config", upstream: "backup", model: "local", effort: null },
} };

async function asked(refusal = switched, inQueue = false) {
  const h = inQueue ? await queued() : await setup();
  const draft = h.draft ?? drafts(h.native).forChat(device, "chat");
  const grant = h.writer();
  const control = { editor: { writer: h.coord, signal: h.abort.signal }, grant };
  const accept = h.host.post;
  h.host.post = () => ok(refusal, 409);
  if (inQueue) await h.next();
  else {
    draft.edit("Hello");
    await draft.sends.send(draft.get().receipt, h.coord, grant, "Hello", h.abort.signal);
  }
  h.host.post = accept;
  const review = draft.review(grant);
  const answer = (choice) => draft.answer(control, choice);
  return { ...h, draft, grant, review, answer };
}

it("reviews the exact message and sends the chosen carry form with a fresh id", async () => {
  const h = await asked();
  const choice = h.review.choices.find((c) => c.carry === "fold+2");
  expect(choice.detail).toContain("300 tokens");
  expect(h.review.detail).toContain("First → Second");
  expect(h.posts()).toHaveLength(1);
  await Promise.all([h.answer(choice), h.answer(choice)]);
  expect(h.posts()).toHaveLength(2);
  expect(JSON.parse(h.posts()[1].body)).toEqual({ content: "Hello", sendId: "mobile-id-2", commands: false,
    stream: false, previewOptions: true, carry: "fold+2" });
  expect(h.draft.get().receipt.status).toBe("confirmed");
});

it.each(["edit", "attach", "writer", "changed", "turn", "asks", "forged"])("rejects a stale or invalid choice on %s", async (why) => {
  const h = await asked(cold);
  const choice = h.review.choices[0];
  if (why === "edit") h.draft.edit("Edited");
  if (why === "attach") await h.draft.attach(async () => ({ name: "a", data: "text", type: "text/plain" }));
  if (why === "writer") h.revoke();
  if (why === "changed") h.host.hash = "new";
  if (why === "turn") h.host.history = { ...ready, turns: [{ turnId: 99 }] };
  if (why === "asks") h.host.asks = { chainId: "chat", asks: [{ id: "pending" }] };
  await h.answer(why === "forged" ? { ...choice } : choice);
  expect(h.posts()).toHaveLength(1);
  expect(h.draft.get().text).toBe(why === "edit" ? "Edited" : "Hello");
});

it("sends the reviewed queue item alone, preserving the draft, attachments and remaining queue", async () => {
  const h = await asked(cold, true);
  expect(h.draft.subject().text).toBe("First");
  expect(h.draft.get().text).toBe("Draft");
  await h.answer(h.review.choices[0]);
  const body = JSON.parse(h.posts()[1].body);
  expect(body.sendAsIs).toBe(true);
  expect(body.content).toEqual(JSON.parse(h.posts()[0].body).content);
  expect(h.draft.get().queue.map((m) => m.text)).toEqual(["Second"]);
  expect(h.draft.get().arm).toBeUndefined();
  expect(h.draft.get().text).toBe("Draft");
});

it.each(["ok", "changed", "uncertain", "lost"])("only sends after the chosen handoff summary was confirmed (%s)", async (outcome) => {
  const h = await asked();
  h.host.compact = jest.fn(() => {
    if (outcome === "changed") h.host.history = { ...ready, turns: [{ turnId: 22 }] };
    if (outcome === "uncertain") throw new Error("Offline");
    return ok({ ok: true, compaction: { id: 22 } });
  });
  if (outcome === "lost") h.host.post = () => { throw new Error("Unconfirmed"); };
  const choice = h.review.choices.find((c) => c.title === "Summary by First");
  await h.answer(choice);
  await h.answer(choice);
  expect(h.host.compact).toHaveBeenCalledTimes(1);
  expect(h.host.compact).toHaveBeenCalledWith({ method: "summary", once: { writer: "session" },
    by: "last", sending: true, message: "Hello" });
  expect(h.posts()).toHaveLength(outcome === "ok" || outcome === "lost" ? 2 : 1);
  if (outcome === "lost") expect(h.draft.get().receipt.status).toBe("uncertain");
  if (outcome !== "ok") expect(h.draft.get().text).toBe("Hello");
});

it("answers a priced fallback only with the exact reviewed account", async () => {
  const h = await asked(fallback);
  await h.answer(h.review.choices[0]);
  expect(JSON.parse(h.posts()[1].body).fallback).toEqual(fallback.fallbackQuestion.confirm);
  const next = { ...fallback.fallbackQuestion.next, allowed: false };
  const blocked = await asked({ fallbackQuestion: { ...fallback.fallbackQuestion, next } });
  expect(blocked.review).toBeUndefined();
  expect(blocked.draft.get().receipt.reason).toBe("account");
});

it("carries the selected account order after explicit command review", async () => {
  const h = await setup();
  h.host.order = "coder";
  await h.box.send(h.box.current(), h.coord, h.writer(), "Hello", h.abort.signal, { interpret: true });
  expect(JSON.parse(h.posts()[0].body).orderAgent).toBe("coder");
});

it("keeps the same confirmed fallback while selecting how to carry the chat", async () => {
  const h = await asked(fallback);
  const accept = h.host.post;
  h.host.post = () => ok(switched, 409);
  await h.answer(h.review.choices[0]);
  h.host.post = accept;
  await h.answer(h.draft.review(h.grant).choices[0]);
  expect(JSON.parse(h.posts()[2].body)).toMatchObject({ carry: "plain", fallback: fallback.fallbackQuestion.confirm });
  expect(h.draft.get().receipt.status).toBe("confirmed");
});

it("leaves the draft editable on a pre-turn fallback change", async () => {
  const h = await asked(fallback);
  h.host.post = () => ok({ error: "The chat or the Fallback order changed. Check the next model again." }, 409);
  await h.answer(h.review.choices[0]);
  h.draft.edit("Try later");
  expect(h.draft.get().text).toBe("Try later");
  expect(h.draft.get().receipt.reason).toBe("account");
});

it("gets missing large-history choices and accepts an already-covered compaction", async () => {
  const h = await asked({ resumeQuestion: { why: "cold", held: null } });
  h.host.compact = () => ok({ covered: true }, 409);
  const choice = h.review.choices.find((c) => c.compact?.method === "fold");
  expect(choice).toBeDefined();
  await h.answer(choice);
  expect(h.draft.get().receipt.status).toBe("confirmed");
});

it("waits for review before enabling automatic routing for the queued item only", async () => {
  const h = await queued();
  h.host.order = "coder";
  await h.next();
  expect(h.posts()).toHaveLength(0);
  const review = h.draft.review(h.control.grant);
  expect(review.title).toBe("Use automatic accounts?");
  await h.draft.answer(h.control, review.choices[0]);
  const sent = JSON.parse(h.posts()[0].body);
  expect(sent).toMatchObject({ commands: true, orderAgent: "coder" });
  expect(sent.content.at(-1).text).toBe("First");
  expect(h.draft.get().text).toBe("Draft");
  expect(h.draft.get().arm).toBeUndefined();
});
