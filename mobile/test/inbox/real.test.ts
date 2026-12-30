/** @jest-environment node */
// Asks answered and failures sent again over real Filaments: from two phones at once, with the answer lost on the way,
// and with the turn going on once the phone has let go of it.
import { limitGroups } from "../../../src/ui/harness/lib/limit-ask.js";
import type { Questions } from "../../src/asks/ask";
import { app, type App } from "../acts/there";
import { filament, until } from "../wire/filament";

jest.setTimeout(60_000);

let there: Awaited<ReturnType<typeof filament>>[] = [];
let phone: App;
let other: App;
beforeAll(async () => {
  there = await Promise.all([filament("PC"), filament("Laptop")]);
  phone = await app(there);
  other = await app([there[0]!]);
});
afterAll(async () => {
  await other?.close();
  await phone?.close();
  await Promise.all(there.map((one) => one.stop()));
});

/** A chat of one of the machines, given that to do. */
const begin = async (words: string, at = 0) => ({ machine: phone.all[at]!.id, chain: String(await there[at]!.tell(`/agent?${encodeURIComponent(words)}`)) });
type Chat = Awaited<ReturnType<typeof begin>>;
const cardOf = (one: App, { chain }: Chat) => one.inbox.get().cards.find((card) => card.chain === chain);
/** Every way the Inbox had a chat, one after another. */
function seen(one: App, chat: Chat) {
  const all: string[] = [];
  const look = () => {
    const kind = cardOf(one, chat)?.kind ?? "none";
    if (all.at(-1) !== kind) all.push(kind);
  };
  look();
  return { all, stop: one.inbox.subscribe(look) };
}
const askOf = async (one: App, chat: Chat) =>
  until("the ask", () => { const card = cardOf(one, chat); return card?.kind === "ask" ? card.ask : null; });
const doneOf = (one: App, { chain }: Chat) => one.inbox.get().done.find((x) => x.chain === chain);

it("allows a command from two phones at once: it runs once, and its turn goes on without either", async () => {
  const chat = await begin("RUN it");
  const watched = [phone, other].map((one) => seen(one, chat));
  const [here, too] = await Promise.all([askOf(phone, chat), askOf(other, chat)]);
  expect(here).toMatchObject({ kind: "permission", command: `node -e "console.log('wait')"`, words: true, stuck: "", id: too.id });
  const answered = Promise.all([phone.acts.answer(here, { choice: "allow" }), other.acts.answer(too, { choice: "allow" })]);
  expect([cardOf(phone, chat), cardOf(other, chat)]).toEqual([undefined, undefined]);
  const words = (await answered).map((one) => one.words);
  expect(words.filter((one) => one === "")).toHaveLength(1);
  expect(words.find(Boolean)).toMatch("waits no more");
  // Its command ran, and the model has its result: nobody holds the turn but the machine.
  await until("the model to wait", () => there[0]!.tell("/waits"));
  await there[0]!.tell("/answer");
  const done = await until("its last words", () => { const one = doneOf(phone, chat); return one?.turn ? one : null; });
  // The turn that asked, and the one its answer made of it.
  expect(done).toMatchObject({ words: "It said: wait", turn: 2 });
  expect(await there[0]!.tell(`/turns?${chat.chain}`)).toBe(2);
  expect(await phone.acts.outcome(chat, 2)).toEqual({ files: 0, added: 0, removed: 0, made: 0 });
  // Nothing else stood in its place, before it was told and after it was answered.
  expect(watched.map(({ all, stop }) => { stop(); return all; })).toEqual([["none", "ask", "none"], ["none", "ask", "none"]]);
});

it("denies with why, and answers a question by its choice, on two machines", async () => {
  const [run, pick] = [await begin("RUN it"), await begin("PICK one", 1)];
  const deny = await askOf(phone, run);
  const choose = await askOf(phone, pick);
  expect(choose).toMatchObject({ kind: "question", questions: [{ says: "Which colour?", choices: [{ label: "Red", best: true, line: "Warm" }, { label: "Blue", best: false }] }] });
  expect(new Set([run, pick].map((chat) => cardOf(phone, chat)!.machine)).size).toBe(2);
  await Promise.all([phone.acts.answer(deny, { choice: "deny", words: "wait for me" }), phone.acts.answer(choose, { choice: (choose as Questions).questions[0]!.choices[1]!.id })]);
  await until("the model to hear why", () => there[0]!.tell("/waits"));
  await there[0]!.tell("/answer");
  await until("both to end", () => doneOf(phone, run)?.turn && doneOf(phone, pick)?.turn);
  expect(doneOf(phone, pick)!.words).toBe("It said: Blue");
});

it("is answered once though the machine's word of it is lost on the way", async () => {
  const chat = await begin("PICK one");
  const ask = await askOf(phone, chat);
  phone.net.lose(`POST /api/sessions/${chat.chain}/asks/${encodeURIComponent(ask.id)}/answer`);
  expect(await phone.acts.answer(ask, { words: "Blue, please" })).toEqual({ words: "" });
  expect(phone.net.lost()).toBe(0);
  await until("its last words", () => doneOf(phone, chat)?.words === "It said: Blue");
});

it("sends a failed message again once, and clears what is done until Undo", async () => {
  await there[0]!.tell("/broken?yes");
  const chat = await begin("BREAK");
  const card = await until("the failure", () => { const one = cardOf(phone, chat); return one?.kind === "failed" && one.turn ? one : null; });
  expect(card.why).toMatch(/broken/);
  await there[0]!.tell("/broken?no");
  phone.net.lose(`POST /api/sessions/${chat.chain}/turns`);
  expect((await phone.acts.again(chat, card.turn)).words).toMatch("goes on");
  expect(phone.net.lost()).toBe(0);
  await until("its last words", () => doneOf(phone, chat)?.words === "Here it is.");
  expect(await there[0]!.tell(`/turns?${chat.chain}`)).toBeLessThanOrEqual(2);

  await there[0]!.tell("/broken?yes");
  const pictured = { machine: phone.all[0]!.id, chain: String(await there[0]!.tell("/pictured")) };
  const failed = await until("the failure of the other", () => { const one = cardOf(phone, pictured); return one?.kind === "failed" && one.turn ? one : null; });
  await there[0]!.tell("/broken?no");
  await phone.acts.again(pictured, failed.turn);
  await until("its last words", () => doneOf(phone, pictured)?.words === "Here it is.");
  expect(await there[0]!.tell(`/pictures?${pictured.chain}`)).toBe(1);
  // The card another phone still shows of it sends nothing a second time.
  await expect(phone.acts.again(pictured, doneOf(phone, pictured)!.turn)).rejects.toThrow("went on since");

  const { undo } = await phone.acts.clear([chat]);
  await until("the machine to say it was read", () => !phone.fed(chat.chain)?.unread && !doneOf(phone, chat) && !doneOf(other, chat));
  await undo!();
  expect(doneOf(phone, chat)).toMatchObject({ words: "Here it is." });
  await until("the machine to say it is unread", () => phone.fed(chat.chain)?.unread && doneOf(other, chat)?.words === "Here it is.");
});

it("goes on with another account of the agent whose plan is spent, once, from the message that failed", async () => {
  const chat = { machine: phone.all[0]!.id, chain: String(await there[0]!.tell("/spent?pick%20up%20the%20tests")) };
  const card = await until("the failure", () => { const one = cardOf(phone, chat); return one?.kind === "failed" && one.turn ? one : null; });
  const read = async (path: string) => JSON.parse((await phone.wire.at(chat.machine)!.request(path)).body);
  const { limit } = (await read(`/api/sessions/${chat.chain}/transcript?work=0`)).turns.at(-1).facts;
  const [group] = limitGroups(limit, (await read("/api/agent-accounts")).agents, Date.now());
  expect(group).toMatchObject({ label: "Switch to Claude · Work", rows: [{ upstream: "fresh" }] });
  const to = { upstream: "fresh", name: "Claude · Work", went: "Switched to Claude · Work" };

  phone.net.lose(`POST /api/sessions/${chat.chain}/turns`);
  expect(await phone.acts.goOn(chat, card.turn, to)).toEqual({ words: "Switched to Claude · Work" });
  expect(phone.net.lost()).toBe(0);
  const done = await until("its last words", () => { const one = doneOf(phone, chat); return one?.turn ? one : null; });
  expect(done.words).toMatch(/^echo\(1\): pick up the tests/);
  expect(await there[0]!.tell(`/model?${chat.chain}`)).toBe("fresh/fake-b");
  // The card another phone still shows of it moves nothing.
  await expect(other.acts.goOn(chat, card.turn, { ...to, upstream: "spent" })).rejects.toThrow("went on since");
  expect(await there[0]!.tell(`/model?${chat.chain}`)).toBe("fresh/fake-b");
});
