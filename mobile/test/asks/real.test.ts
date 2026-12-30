/** @jest-environment node */
// Every kind of ask and offer raised by a real Filament and answered from the phone: with no network it is answered by
// nothing and waits on; then once, though the machine's word of it is lost; and from another phone after that by nothing.
import type { Ask, Answer, Leads, Permission, Plan, Questions, Secret } from "../../src/asks/ask";
import { answerOf, firstPick, planAnswer } from "../../src/asks/ask";
import type { Offer } from "../../src/asks/offer";
import type { Waits } from "../../src/asks/waiting";
import type { Done } from "../../src/acts/acts";
import { app, type App } from "../acts/there";
import { filament, until } from "../wire/filament";

jest.setTimeout(60_000);

let there: Awaited<ReturnType<typeof filament>>;
let phone: App;
let other: App;
beforeAll(async () => {
  there = await filament("PC");
  [phone, other] = [await app([there]), await app([there])];
});
afterAll(async () => {
  await other?.close();
  await phone?.close();
  await there?.stop();
});

type Chat = { machine: string; chain: string };
const begin = async (how: string, words = ""): Promise<Chat> => ({ machine: phone.all[0]!.id, chain: String(await there.tell(`/${how}?${encodeURIComponent(words)}`)) });
const cardOf = (one: App, { chain }: Chat) => one.inbox.get().cards.find((card) => card.chain === chain && card.kind === "ask");
const waitsIn = (one: App, chat: Chat) => until(`what waits in ${chat.chain}`, () => { const card = cardOf(one, chat); return card?.kind === "ask" ? card.ask : null; });
const lastOf = (chat: Chat, name = chat.chain) => until(`the last words of ${name}`, () => { const done = phone.inbox.get().done.find((one) => one.chain === chat.chain); return done?.turn ? done.words : ""; });

type Case = {
  /** What raises it, and what it is asked of the phone. */
  how: string; words: string; is: object;
  answer: (one: App, waits: Waits) => Promise<Done>;
  /** Where its answer goes: the call whose word is lost. */
  to: (chain: string, id: string) => string;
  /** What its agent heard, by the chat's last words, or by what stands there after it. */
  heard?: RegExp; after?: (chat: Chat) => Promise<unknown>;
};
const asks = (chain: string, id: string) => `/api/sessions/${chain}/asks/${encodeURIComponent(id)}/answer`;
const says = (answer: (ask: any) => Answer, lifts = false) => (one: App, ask: Waits) => one.acts.answer(ask, answer(ask), lifts);
const allow = says(() => ({ choice: "allow" }));
const modeOf = ({ chain }: Chat) => there.tell(`/mode?${chain}`);

const KINDS: Record<string, Case> = {
  "a command, always allowed in its chat": {
    how: "asks", words: "RUN it", is: { kind: "permission", command: `node -e "console.log('wait')"`, rule: { project: false } },
    answer: (one, ask) => one.acts.always(ask as Permission), to: asks,
    async after(chat) {
      await until("the model to wait", () => there.tell("/waits"));
      await there.tell("/answer");
      expect(await lastOf(chat)).toBe("It said: wait");
    },
  },
  "a new file": { how: "asks", words: "WRITE", is: { kind: "permission", changes: [{ name: "notes.txt", tag: "New file", added: 500 }] }, answer: allow, to: asks, heard: /^It said: Line 1/ },
  "a coding agent's command": { how: "asks", words: "~permbash", is: { kind: "permission", command: "rm -rf build", who: "coder" }, answer: allow, to: asks, heard: /permbash: allow-once/ },
  "a coding agent's change, refused": { how: "asks", words: "~permedit", is: { kind: "permission", changes: [{ name: "README.md" }] }, answer: says(() => ({ choice: "deny" })), to: asks, heard: /permedit: reject/ },
  "a question with words of the person's own": {
    how: "asks", words: "~elicit", is: { kind: "question", form: true, questions: [{ says: "Which database?" }] },
    answer: says((ask: Questions) => answerOf(ask, { question_0: { chosen: [], words: "DuckDB" } })), to: asks, heard: /"question_0_custom":"DuckDB"/,
  },
  "two questions, one of several choices": {
    how: "asks", words: "~cursorask", is: { kind: "question", questions: [{ id: "db" }, { id: "extras", several: true }] },
    answer: says((ask: Questions) => answerOf(ask, { db: { chosen: ["lite"], words: "" }, extras: { chosen: ["auth", "jobs"], words: "" } })), to: asks, heard: /lite.*auth.*jobs/s,
  },
  "a plan, accepted": { how: "asks", words: "~cursorplan", is: { kind: "plan", name: "Add auth", ways: [], todos: [{ text: "Sessions" }, {}] }, answer: says((plan: Plan) => planAnswer(plan, "yes"), true), to: asks, heard: /accepted/, after: async (chat) => expect(await modeOf(chat)).toBe("ask") },
  "a plan with its agent's ways on": { how: "asks", words: "~permexit", is: { kind: "plan", ways: [{ id: "exit-plan-default", back: false }, {}, { id: "reject", back: true }] }, answer: says((plan: Plan) => planAnswer(plan, plan.ways[0]!)), to: asks, heard: /permexit: exit-plan-default/ },
  "a link": { how: "asks", words: "~link", is: { kind: "link", url: "https://example.com/login", there: false }, answer: says((_link: Leads) => ({ outcome: "accepted" })), to: asks, heard: /link: accept/ },
  "a secret, left for another time": { how: "agent", words: "SECRET", is: { kind: "secret", label: "Keyed's API key", replaces: true }, answer: says(() => ({ outcome: "declined" })), to: asks, heard: /said Not now/, after: async () => expect(await there.tell("/key")).toBe("old") },
  "a sub-agent's command": { how: "sub", words: "TRY it", is: { kind: "permission", agent: expect.stringMatching(/^sa_/) }, answer: says(() => ({ choice: "deny" })), to: asks, after: (chat) => until("its end", async () => (await there.tell(`/subagents?${chat.chain}`)).every((one: any) => one.status !== "running")) },
  "a sub-agent held for a yes": {
    how: "agent", words: "LAUNCH", is: { kind: "held", held: { launches: [{ description: "Say hello there" }] } },
    answer: (one, offer) => one.acts.offer(offer as Offer, "accept"), to: (chain, id) => `/api/sessions/${chain}/held-launches/${id}`,
    after: async (chat) => expect(await there.tell(`/subagents?${chat.chain}`)).toHaveLength(1),
  },
  "a sub-agent that needs an answer about its account": {
    how: "worker", words: "", is: { kind: "worker", worker: { task: "Review it" } },
    answer: (one, offer) => one.acts.offer(offer as Offer, "decline"), to: (chain, id) => `/api/sessions/${chain}/worker-choices/${id}`,
    after: async (chat) => expect(await there.tell(`/subagents?${chat.chain}`)).toEqual([]),
  },
  "two tasks side by side, left to the agent": {
    how: "agent", words: "SPLIT", is: { kind: "side", side: { tasks: [{ id: "api", writes: ["src/api.js"] }, { id: "ui" }] } },
    answer: (one, offer) => one.acts.offer(offer as Offer, "decline"), to: (chain) => `/api/sessions/${chain}/graph/side-offer/ignore`,
    after: async (chat) => expect(await there.tell(`/subagents?${chat.chain}`)).toEqual([]),
  },
};

it("answers every kind once: by nothing without a network, by one of two answers with it, and by none after", async () => {
  const all = await Promise.all(Object.entries(KINDS).map(async ([name, kind]) => ({ name, kind, chat: await begin(kind.how, kind.words) })));
  const raised = await Promise.all(all.map(async (one) => ({ ...one, here: await waitsIn(phone, one.chat), too: await waitsIn(other, one.chat) })));
  for (const { kind, here } of raised) expect(here).toMatchObject(kind.is);
  expect(await phone.acts.left(raised.find(({ here }) => here.kind === "held")!.here as Offer)).toBeGreaterThan(20_000);

  const { standing } = phone.wire.at(phone.all[0]!.id)!;
  phone.net.away(true);
  await until("the line to be gone", () => standing.get().state !== "live");
  const refused = await Promise.all(raised.map(({ kind, here }) => kind.answer(phone, here).then(() => "answered", (why) => String(why.message))));
  expect(new Set(refused)).toEqual(new Set(["PC does not answer. Nothing was changed."]));
  phone.net.away(false);
  await until("the line to be back", () => standing.get().state === "live");
  // Every card stands again, the offers as their machine is heard.
  await Promise.all(raised.map(({ chat }) => waitsIn(phone, chat)));

  // One after another: a lost answer takes the line with it, and all that others asked on that.
  for (const { name, kind, chat, here, too } of raised) {
    phone.net.lose(`POST ${kind.to(chat.chain, here.id)}`);
    expect([name, (await kind.answer(phone, here)).words]).toEqual([name, name.includes("always") ? "Always allowed in this chat" : ""]);
    expect([name, phone.net.lost()]).toEqual([name, 0]);
    expect(cardOf(phone, chat)).toBeUndefined();
    expect([name, (await kind.answer(other, too)).words]).toEqual([name, expect.stringMatching(/waits no more/)]);
  }
  await Promise.all(raised.map(async ({ name, kind, chat }) => {
    if (kind.heard) expect(await lastOf(chat, name)).toMatch(kind.heard);
    await kind.after?.(chat);
  }));
});

it("runs what was always allowed without a card from then on", async () => {
  const chat = await begin("asks", "RUN it");
  await phone.acts.always((await waitsIn(phone, chat)) as Permission);
  const run = async () => {
    await until("the model to wait", () => there.tell("/waits"));
    await there.tell("/answer");
  };
  await run();
  await lastOf(chat);
  const again = there.tell(`/say?${chat.chain} RUN it`);
  await run();
  await again;
  expect(cardOf(phone, chat)).toBeUndefined();
});

it("starts tasks side by side at a yes", async () => {
  const chat = await begin("agent", "SPLIT");
  const { words } = await phone.acts.offer((await waitsIn(phone, chat)) as Offer, "accept");
  expect(words).toMatch(/api.*ui/);
  await until("both to start", async () => (await there.tell(`/subagents?${chat.chain}`)).length === 2);
  await until("the card to go", () => !cardOf(phone, chat));
});

it("sends a secret once: not kept, it is typed again; its word lost, the card goes as its machine says so", async () => {
  const chat = await begin("agent", "SECRET");
  const ask = (await waitsIn(phone, chat)) as Secret;
  await expect(phone.acts.keep(ask, "k-bad")).rejects.toThrow(/refused this key/);
  expect([await there.tell("/key"), cardOf(phone, chat)?.kind]).toEqual(["old", "ask"]);
  const cut = ask.id.lastIndexOf(".");
  phone.net.lose(`POST /api/runs/${ask.id.slice(0, cut)}/asks/${ask.id.slice(cut + 1)}/secret`);
  await expect(phone.acts.keep(ask, "k-good")).rejects.toThrow(/may be done/);
  await until("the card to go", () => !cardOf(phone, chat));
  expect([await there.tell("/key"), await lastOf(chat)]).toEqual(["k-good", "It said: Kept:"]);
  expect((await phone.acts.keep(ask, "k-late")).words).toMatch(/waits no more/);
  expect(await there.tell("/key")).toBe("k-good");
});

it("asks nothing it recommends before the person: its first pick is what a press of Answer sends", async () => {
  const chat = await begin("agent", "PICK one");
  const ask = (await waitsIn(phone, chat)) as Questions & Ask;
  await phone.acts.answer(ask, answerOf(ask, { "": firstPick(ask.questions[0]!) }));
  expect(await lastOf(chat)).toBe("It said: Red");
});
