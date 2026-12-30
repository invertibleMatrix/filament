// What the Inbox's presses ask of the machines, and what they leave where one comes to nothing.
import { createActs } from "../../src/acts/acts";
import { Refused, type Ask, type Send } from "../../src/acts/send";
import { createOutcomes } from "../../src/inbox/outcomes";
import { given } from "../chats/given";

let made: ReturnType<typeof given>;
let asked: { machine: string; path: string; ask: Ask }[];
let answers: Record<string, unknown>;
let acts: ReturnType<typeof createActs>;
const box = { post: jest.fn(), hold: jest.fn() };
beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  made = given();
  asked = [];
  answers = {};
  const send: Send = async (machine, path, ask = {}) => {
    asked.push({ machine, path, ask });
    const key = Object.keys(answers).find((one) => path.startsWith(one));
    const answer = key === undefined ? {} : answers[key];
    if (answer instanceof Error) throw answer;
    return { at: machine, said: answer };
  };
  acts = createActs({ send, changes: made.changes, box, desk: made, machines: made.machines, library: made.library, lists: { again: () => {} } });
});
afterEach(() => {
  made.close();
  jest.useRealTimers();
});
const cards = () => made.inbox.get().cards.map((card) => card.chain);
const done = () => made.inbox.get().done.map((one) => one.chain);
const touch = () => { const card = made.inbox.get().cards[0]!; if (card.kind !== "ask") throw new Error("no ask"); return card.ask; };
const crab = { machine: "srv", chain: "crab" };
const store = { machine: "mac", chain: "store" };

it("answers an ask, whose card is gone at once", async () => {
  const over = acts.answer(touch(), { choice: "deny", words: "Use the unit tests" });
  expect(cards()).toEqual(["night", "crab"]);
  expect(await over).toEqual({ words: "" });
  expect(asked).toMatchObject([{ machine: "pc", path: "/sessions/touch/asks/touch-1/answer", ask: { method: "POST", body: { choice: "deny", words: "Use the unit tests", stream: true }, begins: true } }]);
  // The feed never said that it goes: it waits still.
  await jest.advanceTimersByTimeAsync(5_000);
  expect(cards()).toEqual(["touch", "night", "crab"]);
});

it("takes one answered on another screen as answered, and brings back one that was refused", async () => {
  answers["/sessions/touch/asks"] = new Refused("ask touch-1 waits no more: it was answered, or what asked it ended", 409);
  expect((await acts.answer(touch(), { choice: "allow" })).words).toMatch("waits no more");
  expect(cards()).toEqual(["night", "crab"]);
  await jest.advanceTimersByTimeAsync(5_000);
  answers["/sessions/touch/asks"] = new Refused("Main PC does not answer. Nothing was changed.");
  await expect(acts.answer(touch(), { choice: "allow" })).rejects.toThrow("does not answer");
  expect(cards()).toEqual(["touch", "night", "crab"]);
});

it("asks the machine whether the ask waits still, where its refusal leaves that open", async () => {
  answers["/sessions/touch/asks/touch-1/answer"] = new Refused("a turn is already running in this session", 409);
  answers["/sessions/touch/asks"] = { asks: [{ id: "touch-1" }] };
  await expect(acts.answer(touch(), { choice: "allow" })).rejects.toThrow("already running");
  expect(cards()).toEqual(["touch", "night", "crab"]);
  answers["/sessions/touch/asks"] = { asks: [{ id: "touch-2" }] };
  expect((await acts.answer(touch(), { choice: "allow" })).words).toMatch("waits no more");
  expect(cards()).toEqual(["night", "crab"]);
});

it("reads a second asking, after a lost answer, as answered by the first", async () => {
  await acts.answer(touch(), { choice: "allow" });
  const { been } = asked[0]!.ask.again!;
  expect(been!(new Refused("ask touch-1 waits no more: it was answered, or what asked it ended", 409))).toEqual({});
  expect(been!(new Refused("this chat is open for writing on another screen", 409))).toBeUndefined();
});

const failed = (more: object = {}) => ({ turns: [{ n: 3, turnId: "t3", user: { role: "user", content: [{ type: "text", text: "Make it bigger" }] }, open: true, facts: { error: "no answer" }, ...more }] });

it("sends the message of a failed turn again, as the computer's Retry does", async () => {
  answers["/sessions/crab/transcript"] = failed();
  expect(await acts.again(crab, 3)).toEqual({ words: "Make the crab boss bigger goes on" });
  expect(cards()).toEqual(["touch", "night"]);
  const { path, ask } = asked.at(-1)!;
  expect([path, ask]).toEqual(["/sessions/crab/turns", expect.objectContaining({
    begins: true, headers: { "x-filament-asks": "none" },
    body: { content: [{ type: "text", text: "Make it bigger" }], continues: 3, sendId: expect.stringMatching(/^phone-[a-z0-9]{8,}$/), stream: true },
  })]);
  expect(ask.again!.been!(new Refused("this message went already", 409, { sent: true }))).toEqual({});
  expect(ask.again!.been!(new Refused("busy", 409, {}))).toBeUndefined();
});

it("sends nothing where the chat went on since, or its message is not the person's to send", async () => {
  answers["/sessions/crab/transcript"] = failed();
  await expect(acts.again(crab, 2)).rejects.toThrow("The chat went on since");
  // Sent again elsewhere, it went on in its own row, and ended well.
  for (const now of [failed({ open: false, final: { role: "assistant", content: "Done." } }), { turns: [] }]) {
    answers["/sessions/crab/transcript"] = now;
    await expect(acts.again(crab, 3)).rejects.toThrow("The chat went on since");
  }
  expect(asked.every(({ path }) => path.includes("/transcript"))).toBe(true);
  expect(cards()).toContain("crab");
});

it("sends the pictures of a failed message again with its words, and whose answers it overruled", async () => {
  const picture = { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } };
  answers["/sessions/crab/transcript"] = failed({ user: { role: "user", content: [picture, { type: "text", text: "Like this" }] }, overrules: [{ agentId: "sa_1", exchange: 2, name: "PM" }] });
  await acts.again(crab, 3);
  expect(asked[0]!.path).toBe("/sessions/crab/transcript?limit=1&work=0");
  const { content, overrules } = asked.at(-1)!.ask.body as any;
  expect(content).toEqual(expect.arrayContaining([expect.objectContaining(picture), { type: "text", text: "Like this" }]));
  expect(overrules).toMatchObject([{ agentId: "sa_1", exchange: 2, name: "PM" }]);
});

it("leaves a message in its chat with what its machine asks before it goes again", async () => {
  answers["/sessions/crab/transcript"] = failed({ overrules: [{ agentId: "sa_1", exchange: 2, name: "PM" }] });
  const cold = new Refused("The cache has gone cold.", 409, { resumeQuestion: { why: "cold" } });
  answers["/sessions/crab/turns"] = cold;
  expect((await acts.again(crab, 3)).words).toMatch(/asks you something first/);
  expect(box.hold.mock.calls).toEqual([[crab, "Make it bigger", cold, { continues: 3, overrules: [expect.objectContaining({ agentId: "sa_1" })] }]]);
  // The phone cannot keep a picture with it.
  answers["/sessions/crab/transcript"] = failed({ user: { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }, { type: "text", text: "Like this" }] } });
  await expect(acts.again(crab, 3)).rejects.toThrow("The cache has gone cold.");
  expect(box.hold).toHaveBeenCalledTimes(1);
});

it("puts a failed chat's card back where its message was refused", async () => {
  answers["/sessions/crab/transcript"] = failed();
  answers["/sessions/crab/turns"] = new Refused("A call waits there.", 409);
  await expect(acts.again(crab, 3)).rejects.toThrow("A call waits there.");
  expect(cards()).toContain("crab");
});

const TO = { upstream: "codex-work", name: "Codex · Work", went: "Switched to Codex · Work" };
const MODELS = [
  { id: "codex-work/gpt-6.3-astra-high", upstream: "codex-work", codingAgent: true, source: "effort-variant" }, { id: "codex/gpt-6.3-astra", upstream: "codex", codingAgent: true },
  { id: "codex-work/gpt-6.3-mini", upstream: "codex-work", codingAgent: true }, { id: "codex-work/gpt-6.3-astra", upstream: "codex-work", codingAgent: true },
];
const wrote = () => asked.filter(({ ask }) => ask.method).map(({ path, ask }) => [ask.method, path, path.endsWith("/settings") ? ask.body : (ask.body as any).content]);

it.each([["the model it ran", "codex/gpt-6.3-astra", "codex-work/gpt-6.3-astra"], ["the first there is, where that account has not that one", "codex/gpt-5", "codex-work/gpt-6.3-mini"]])("goes on with another account on %s, and sends the message that failed", async (_, was, to) => {
  Object.assign(answers, { "/sessions/crab/transcript": failed(), "/sessions/crab/settings": { effective: { model: { name: was } } }, "/models": { models: MODELS } });
  expect(await acts.goOn(crab, 3, TO)).toEqual({ words: "Switched to Codex · Work" });
  expect(wrote()).toEqual([["PATCH", "/sessions/crab/settings", { patch: { model: { name: to } } }], ["POST", "/sessions/crab/turns", [{ type: "text", text: "Make it bigger" }]]]);
  expect(cards()).toEqual(["touch", "night"]);
});

it("moves no chat that went on, or to an account that offers no model, and says where one moved but its message did not go", async () => {
  Object.assign(answers, { "/sessions/crab/transcript": failed(), "/sessions/crab/settings": { effective: { model: { name: "codex/gpt-6.3-astra" } } }, "/models": { models: MODELS } });
  await expect(acts.goOn(crab, 2, TO)).rejects.toThrow("The chat went on since");
  await expect(acts.goOn(crab, 3, { ...TO, upstream: "claude", name: "Claude Code" })).rejects.toThrow("Claude Code offers no model right now");
  // A watcher's own message is its machine's to send again.
  answers["/sessions/crab/transcript"] = failed({ watched: { id: "w1" }, watch: { id: "w1", project: "game" } });
  await expect(acts.goOn(crab, 3, TO)).rejects.toThrow("This message is not sent again from here");
  expect(wrote()).toEqual([]);
  answers["/sessions/crab/transcript"] = failed();
  answers["/sessions/crab/turns"] = new Refused("A call waits there.", 409);
  await expect(acts.goOn(crab, 3, TO)).rejects.toThrow("The chat runs on Codex · Work now, but its message did not go: A call waits there.");
  expect(cards()).toContain("crab");
});

it.each([["reset", true, /windows are reset/], ["alreadyRedeemed", true, /already reset/], ["nothingToReset", false, /no credit was used/], ["noCredit", false, /no reset credit is left/]])("says what came of a reset credit: %s", async (outcome, free, words) => {
  answers["/agent-accounts/codex/reset-credit"] = { outcome };
  expect(await acts.reset("srv", "codex")).toEqual({ words: expect.stringMatching(words), free });
  // One that is spent is spent: its answer lost, it is not asked for again.
  expect(asked).toEqual([{ machine: "srv", path: "/agent-accounts/codex/reset-credit", ask: { method: "POST" } }]);
});

it("clears just the chats it is given, and Undo brings them back as they stood beside one that came meanwhile", async () => {
  const before = made.inbox.get().done;
  const over = acts.clear(before);
  expect(done()).toEqual([]);
  // Now lets go of it as well, without its quiet minute.
  expect(made.desk.get().now.map((r) => r.key)).not.toContain("m:mac/chat:store");
  const cleared = await over;
  expect(cleared.words).toBe("Store page and screenshots is marked seen");
  const gone = ["now:chat:store", "end:store"];
  made.say("mac", [{ id: "chat:store", unread: false }, { id: "now:chat:ship", key: "chat:ship", chain: "ship", thread: null, group: "done", title: "Ship upgrade screen", project: "orbit-drift", fact: "finished", tone: "", at: Date.now(), under: [] }], gone);
  expect(done()).toEqual(["ship"]);
  const back = cleared.undo!();
  expect(done()).toEqual(["ship", "store"]);
  expect(made.inbox.get().done[1]).toEqual(before[0]);
  await back;
  expect(asked.map(({ path, ask }) => [path, (ask.body as any).patch.display])).toEqual([["/sessions/store/settings", { unread: false }], ["/sessions/store/settings", { unread: true, unreadStays: true }]]);
});

it("takes what failed off the Inbox once it is seen, a chat or an agent of one", async () => {
  await acts.clear([crab]);
  expect(cards()).toEqual(["touch", "night"]);
  made.say("pc", [{ id: "now:thread:sa_9", key: "thread:sa_9", chain: "rel", thread: "sa_9", group: "needs", title: "Scout", project: "x", fact: "failed", tone: "error", at: 1, under: [] }]);
  expect(cards()).toContain("rel");
  await acts.seeAgent({ machine: "pc", chain: "rel" }, "sa_9");
  expect(cards()).not.toContain("rel");
  expect(asked.at(-1)!.path).toBe("/sessions/rel/subagents/sa_9/seen");
});

it("clears nothing where it may only look", async () => {
  made.machines.set({ all: made.machines.get().all!.map((machine) => ({ ...machine, scope: "view" as const })) });
  await expect(acts.clear([store])).rejects.toThrow("may only look");
  expect([asked, done()]).toEqual([[], ["store"]]);
});

it("says what a turn changed and made, reads it once, and asks again of a machine that did not answer", async () => {
  answers["/memory/sessions/store/changes"] = { totals: { files: 2, added: 96, removed: 31 } };
  answers["/sessions/store/made"] = { made: [{ turn: 3 }, { turn: 3, closed: true }, { turn: 2 }, { turn: 3 }] };
  expect(await acts.outcome(store, 3)).toEqual({ files: 2, added: 96, removed: 31, made: 2 });
  answers["/memory/sessions/store/changes"] = new Refused("no such turn", 404);
  expect(await acts.outcome(store, 3)).toEqual({ files: 0, added: 0, removed: 0, made: 2 });
  answers["/sessions/store/made"] = new Refused("MacBook Pro does not answer.");
  await expect(acts.outcome(store, 3)).rejects.toThrow("does not answer");

  const read = jest.fn(async (_chat: object, turn: number) => {
    if (turn === 9) throw new Error("lost");
    return { files: 1, added: turn, removed: 0, made: 0 };
  });
  const outcomes = createOutcomes(read);
  for (const turn of [1, 2, 3, 4, 5, 1]) outcomes.want(store, turn);
  expect(read).toHaveBeenCalledTimes(3);
  await jest.advanceTimersByTimeAsync(0);
  expect([read.mock.calls.length, Object.keys(outcomes.known.get().by).length]).toEqual([5, 5]);
  outcomes.want(store, 9);
  await jest.advanceTimersByTimeAsync(0);
  outcomes.want(store, 9);
  expect(read).toHaveBeenCalledTimes(7);
});
