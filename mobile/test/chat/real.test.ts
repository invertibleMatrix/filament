/** @jest-environment node */
// A chat read from a real Filament on scratch data (test/transport/real.mjs): its turns a page at a time, what its agent
// did, and what moves in it while it is open.
import { createOpenChats, type OpenChat, type OpenChats } from "../../src/chat/open";
import type { Row } from "../../src/chat/rows";
import { app, type App } from "../acts/there";
import { filament, until } from "../wire/filament";
import { said } from "./there";

jest.setTimeout(90_000);

let there: Awaited<ReturnType<typeof filament>>;
let phone: App;
let chats: OpenChats;
let chain: string;
let chat: OpenChat;
const asked: string[] = [];
beforeAll(async () => {
  there = await filament();
  phone = await app([there]);
  chain = await there.tell("/worked");
  for (let n = 2; n <= 14; n++) await there.tell(`/say?${chain} hello ${n}`);
  const machine = phone.all[0]!.id;
  const line = phone.wire.at(machine)!;
  const wire = { show: phone.wire.show, at: () => ({ ...line, request: (path: string, more?: object) => { asked.push(path); return line.request(path, more); } }) };
  await until("the chat", () => phone.row(chain));
  chats = createOpenChats({ wire: wire as never, kept: phone.kept, feeds: phone.kept.feeds });
  const key = `m:${machine}/chat:${chain}`;
  chat = chats.at(key)!;
  chats.show(key);
  await until("its words", () => chat.now.get().state === "there");
});
afterAll(async () => {
  chats?.close();
  await phone?.close();
  await there?.stop();
});

const turns = () => chat.now.get().turns;
const row = <K extends Row["kind"]>(kind: K, is: (row: Extract<Row, { kind: K }>) => boolean = () => true) =>
  chat.rows.get().find((one): one is Extract<Row, { kind: K }> => one.kind === kind && is(one as Extract<Row, { kind: K }>));

it("reads the newest turns, and the older ones as they are asked for", async () => {
  expect([turns().map((turn) => turn.n), chat.now.get().earlier]).toEqual([[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], 2]);
  chat.older();
  await until("the older ones", () => chat.now.get().earlier === 0);
  expect(turns().map((turn) => turn.n)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
  expect(new Set(chat.rows.get().map((one) => one.key)).size).toBe(chat.rows.get().length);
});

it("shows what its agent said and did, what it wrote and all of what it read", async () => {
  chat.near([turns()[0]!]);
  const files = await until("the files it changed", () => row("files"));
  expect(files.said.head).toMatch(/^1 file /);
  const fold = await until("its work", () => row("fold"));
  chat.turn(fold.key);
  const words = await until("what it said meanwhile", () => row("text", (one) => one.words.includes("Then I read it.")) && chat.rows.get().filter((one) => one.turn.n === 1).map(said));
  expect(words.slice(0, 1)).toEqual(["mine: WRITE"]);
  expect(words.filter((one) => /^ *(text|call):/.test(one))).toEqual(["  text: I write it first.", "  call: w1 done", "  text: Then I read it.", "  call: r1 done", "text: It said: Line 1"]);

  const write = row("call", (one) => one.call.id === "w1")!;
  const change = chat.behind.change(write.turn, "w1", "notes.txt", null);
  await chat.behind.want(change);
  const changed = chat.behind.get(change)!;
  expect([changed.patch.split("\n").filter((one) => /^\+Line/.test(one)).length, changed.words[0]]).toEqual([300, "200 more lines not shown."]);
  const all = chat.behind.result(write.turn, "r1");
  await chat.behind.want(all);
  expect(chat.behind.get(all)).toMatchObject({ text: expect.stringMatching(/Line 1 of the notes[^]*Line 500 of the notes/), words: "" });
});

it("hears of a turn said elsewhere, and reads that one alone", async () => {
  const before = turns();
  const keys = chat.rows.get().map((one) => one.key);
  asked.length = 0;
  await there.tell(`/effort?${chain}`);
  await there.tell(`/say?${chain} hello from the desktop`);
  await until("the new turn", () => turns().length === 15 && turns().at(-1)!.status !== "open");
  expect(turns().slice(0, 14)).toEqual(before);
  // The one the new turn came after is made anew by what comes after it.
  expect(turns().filter((turn, at) => at < 14 && turn !== before[at]).map((turn) => turn.n)).toEqual([14]);
  expect(chat.rows.get().slice(0, keys.length).map((one) => one.key)).toEqual(keys);
  expect(asked.filter((path) => path.includes("/transcript")).every((path) => path.includes("written="))).toBe(true);
  expect(chat.rows.get().filter((one) => one.kind === "note").map(said)).toEqual([expect.stringMatching(/effort/i)]);
  expect(said(chat.rows.get().findLast((one) => one.kind === "text")!)).toBe("text: Here it is.");
});

it("shows a picture the person sent, from where its machine keeps it", async () => {
  const id: string = await there.tell("/pictured");
  await until("the chat", () => phone.row(id));
  await until("its answer", async () => (await there.tell(`/turns?${id}`)) === 1);
  const pictured = chats.at(`m:${phone.all[0]!.id}/chat:${id}`)!;
  chats.show(`m:${phone.all[0]!.id}/chat:${id}`);
  const mine = await until("its message", () => pictured.rows.get().find((one) => one.kind === "mine"));
  const [picture] = (mine as Extract<Row, { kind: "mine" }>).said.pictures;
  expect(picture).toMatchObject({ path: expect.stringMatching(/^\/api\/sessions\/.*\/files\/[0-9a-f]+-0$/) });
  expect((await phone.wire.at(phone.all[0]!.id)!.request((picture as { path: string }).path)).status).toBe(200);
});

it("follows a turn that runs as it is written, left and come back to, to what its record says of it", async () => {
  const id: string = await there.tell("/slowly");
  const key = `m:${phone.all[0]!.id}/chat:${id}`;
  await until("the chat", () => phone.row(id));
  const slow = chats.at(key)!;
  const kept: { rows: readonly Row[]; over: boolean }[] = [];
  const stop = slow.rows.subscribe(() => kept.push({ rows: slow.rows.get(), over: slow.now.get().live === null }));
  chats.show(key);
  const written = await until("its answer as it is written", () => slow.rows.get().find((one): one is Extract<Row, { kind: "coming" }> => one.kind === "coming" && one.coming.now.get().words.startsWith("It is done")));
  const heard: string[] = [];
  written.coming.now.subscribe(() => heard.push(written.coming.now.get().words));
  await until("more of it", () => heard.length > 2);
  chats.show("");
  await new Promise((done) => setTimeout(done, 400));
  const left = heard.length;
  chats.show(key);
  await until("more of it once back", () => heard.length > left + 2);
  asked.length = 0;
  await until("its end", () => slow.now.get().turns.at(-1)!.status === "done");
  stop();
  const whole = `It is done: ${Array.from({ length: 120 }, (_, i) => `word${i}`).join(" ")}`;
  expect(heard.every((words, i) => whole.startsWith(words) && words.length >= (heard[i - 1]?.length ?? 0))).toBe(true);
  // What stood as it ended stands under the same names, and nothing of it was read again.
  slow.near(slow.now.get().turns);
  await new Promise((done) => setTimeout(done, 300));
  const last = kept.findLast((one) => !one.over)!.rows.map((one) => one.key);
  expect(slow.rows.get().map((one) => one.key).slice(0, last.length)).toEqual(last);
  expect(asked.filter((path) => /\/work|\/events/.test(path))).toEqual([]);
  // One who comes later reads the same.
  const later = createOpenChats({ wire: { at: phone.wire.at, show: async () => null } as never, kept: { page: async () => null, keepPage: async () => {} } as never, feeds: phone.kept.feeds });
  const anew = later.at(key)!;
  later.show(key);
  await until("its words", () => anew.now.get().state === "there");
  anew.near(anew.now.get().turns);
  anew.turn((await until("its work", () => anew.rows.get().find((one) => one.kind === "fold"))).key);
  await until("all of its work", () => !anew.now.get().turns.at(-1)!.held?.next && anew.rows.get().filter((one) => one.kind === "call").length === 2 && anew.rows.get().some((one) => one.kind === "files") && slow.rows.get().some((one) => one.kind === "files"));
  expect(slow.rows.get().map(said)).toEqual(anew.rows.get().map(said));
  expect(slow.rows.get().map(said)).toEqual(expect.arrayContaining(["  thought: Where is it kept? I look before I write.", "  text: I write it down first.", "  call: w9 done", "  text: Now I read it again.", "  call: r9 done", `text: ${whole}`]));
  later.close();
});

it("opens at once with what it kept, where its machine is away", async () => {
  await until("the newest page kept", async () => ((await phone.kept.page(phone.all[0]!.id, chain)) as { turns?: unknown[] } | null)?.turns?.length === 12);
  const away = createOpenChats({ wire: { at: () => undefined, show: async () => null }, kept: phone.kept, feeds: phone.kept.feeds });
  const kept = away.at(`m:${phone.all[0]!.id}/chat:${chain}`)!;
  await until("its kept words", () => kept.now.get().state === "there");
  expect([kept.now.get().turns.map((turn) => turn.n), kept.now.get().earlier]).toEqual([[4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], 3]);
  away.close();
});
