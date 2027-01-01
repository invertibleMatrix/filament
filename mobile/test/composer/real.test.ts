/** @jest-environment node */
// The phone's messages over a real Filament: each is there once and in the order it was written, though answers are lost,
// the app is closed on the way, or the turn it was meant for ends as it goes.
import { roomOptions } from "../../../src/ui/harness/lib/room-ways.js";
import { pieces } from "./pieces";
import { Refused } from "../../src/acts/send";
import { createBehind } from "../../src/chat/behind";
import { movedBy } from "../../src/chat/open";
import { createOutbox, type Outbox, type Row } from "../../src/composer/outbox";
import { app, type App } from "../acts/there";
import { filament, until } from "../wire/filament";

jest.setTimeout(60_000);

let there: Awaited<ReturnType<typeof filament>>;
let phone: App;
let box: Outbox;
const open = () => (box = createOutbox({ written: phone.kept.written, send: phone.send, feeds: phone.kept.feeds, moved: movedBy, pieces: pieces().here }));
beforeAll(async () => {
  there = await filament("PC");
  phone = await app([there]);
  open();
});
afterAll(async () => {
  box?.close();
  await phone?.close();
  await there?.stop();
});

let count = 0;
type Chat = { machine: string; chain: string; name: string };
async function chat(): Promise<Chat> {
  const chain = String(await there.tell("/loop"));
  return { machine: phone.all[0]!.id, chain, name: `chat-${++count}` };
}
const post = (at: Chat, words: string, row?: Row) => void box.post(at, `${at.name} ${words}`, row);
const heard = (at: Chat): Promise<string[]> => there.tell(`/heard?${at.name}`);
const hears = (at: Chat, words: string) => until(`${words} to be heard`, async () => (await heard(at)).includes(words.split(" ")[0]!));
const live = () => until("the line to be there", () => phone.wire.at(phone.all[0]!.id)!.standing.get().state === "live");
const over = (at: Chat) => until("nothing to be on its way", async () => box.sending(at).every(({ state }) => state === "taken") && !box.queue(at).items.length && !(await box.liveIn(at)));

it("sends ten in a row in their order: the first begins the turn, the rest go into it or after it", async () => {
  const at = await chat();
  const ten = Array.from({ length: 10 }, (_, i) => `M${i}`);
  for (const words of ten) post(at, `${words}${words === "M0" ? " SLOWLY" : ""}`);
  await hears(at, "M9");
  await over(at);
  expect(await heard(at)).toEqual(ten);
});

it("is taken once though the answer to each is lost and the app is closed on the way", async () => {
  const at = await chat();
  await live();
  phone.net.lose(`POST /api/sessions/${at.chain}/turns`);
  post(at, "One SLOWLY");
  await until("its answer to be lost", () => !phone.net.lost());
  box.close();
  open();
  const { run } = await until("it to be known as taken", () => box.sending(at).find(({ state }) => state === "taken") ?? (box.sending(at).length ? null : { run: "" }));
  const id = run || (await until("the turn", () => box.liveIn(at))).requestId;
  await live();
  phone.net.lose(`POST /api/runs/${id}/steer`);
  post(at, "Two");
  post(at, "Three");
  await until("the second to be lost", () => !phone.net.lost());
  box.close();
  open();
  await hears(at, "Three");
  await over(at);
  expect(await heard(at)).toEqual(["One", "Two", "Three"]);
});

it("holds one for the end of the turn, and lets a stop hold it until the person goes on", async () => {
  const at = await chat();
  post(at, "One SLOWLY");
  await hears(at, "One");
  post(at, "Two", "when-done");
  post(at, "Three", "when-done");
  await box.stop(at);
  await until("the queue to say why it waits", () => box.queue(at).paused && box.queue(at).why === "stopped");
  expect(box.queue(at).items).toHaveLength(2);
  box.goOn(at);
  await over(at);
  expect(await heard(at)).toEqual(["One", "Two", "Three"]);
});

it("has the room weighed, makes it in the way that is possible and then sends the message once", async () => {
  const at = await chat();
  for (const words of [`One ${"and on ".repeat(6000)}`, "Two", "Three", "Four"]) {
    post(at, words);
    await over(at);
  }
  const { said } = await createBehind({ at: () => phone.wire.at(at.machine), chain: at.chain }).room().read();
  expect(roomOptions(said.preview, { kind: "cold" } as never, { agentName: "", chosen: said.chosen, now: Date.now() })).toMatchObject({ same: "m-1", tokens: expect.any(Number) });
  // No tool said anything in them: there is nothing to fold.
  expect(said.preview.compaction).toMatchObject({ turns: 4, methods: { fold: { possible: false }, summary: { possible: true } } });
  box.hold(at, `${at.name} Five`, new Refused("Its cache has gone cold", 409, { resumeQuestion: { why: "cold" } }));
  const made = () => phone.send(at.machine, `/sessions/${at.chain}/transcript?work=0`).then(({ said }) => said.boundaries.filter(({ type }: any) => type === "compaction").length);
  expect(await made()).toBe(0);
  const again = (method: "fold" | "summary") => box.again(at, box.sending(at).find(({ state }) => state === "stopped")!.id, { room: { method, words: "Making room" } });
  again("fold");
  await until("it to be said that no room was made", () => box.sending(at).some(({ why, asks }) => /^Room was not made: /.test(why ?? "") && asks));
  again("summary");
  await over(at);
  expect([await made(), (await heard(at)).filter((words) => words === "Five")]).toEqual([1, ["Five"]]);
});

it("stops the turn and sends the message first", async () => {
  const at = await chat();
  post(at, "One SLOWLY");
  await hears(at, "One");
  post(at, "Later", "when-done");
  post(at, "Now", "stop-and-send");
  await over(at);
  expect(await heard(at)).toEqual(["One", "Now", "Later"]);
});

it("sends each as the turn before it ends, again and again, and none twice", async () => {
  const at = await chat();
  const words = Array.from({ length: 12 }, (_, i) => `T${i}`);
  for (const one of words) {
    post(at, one);
    await new Promise((done) => setTimeout(done, 40 + Math.random() * 120));
  }
  await hears(at, "T11");
  await over(at);
  expect(await heard(at)).toEqual(words);
});
