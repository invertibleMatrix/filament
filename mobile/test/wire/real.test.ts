/** @jest-environment node */
// The line against a real Filament, on scratch data (test/transport/real.mjs), over TLS and a socket of its own: what
// machine.ts plays, asked of the one it plays.
import { spawn, type ChildProcess } from "node:child_process";
import * as http from "node:http";
import * as https from "node:https";
import { join } from "node:path";
import type { Machine } from "../../modules/filament-transport";
import { createLine, type Line, type News } from "../../src/wire/line";
import { overNode } from "./node";

jest.setTimeout(60_000);

let there: ChildProcess;
let told: string;
let machine: Machine;
let net: ReturnType<typeof overNode>;
let line: Line;
/** The feed as a list keeps it. */
const rows = new Map<string, any>();
const heard: News[] = [];

const json = { "content-type": "application/json" };
/** Asked past the app, whose own `fetch` stands in for Node's here. */
const ask = (url: string, body?: object) =>
  new Promise<any>((done, fail) => {
    const by = url.startsWith("https") ? https : http;
    const req = by.request(url, { method: body ? "POST" : "GET", headers: json, rejectUnauthorized: false } as https.RequestOptions, (res) => {
      let text = "";
      res.on("data", (piece) => (text += piece)).on("end", () => done(JSON.parse(text)));
    });
    req.on("error", fail).end(body && JSON.stringify(body));
  });
const tell = (what: string) => ask(told + what);
const until = async <T>(what: string, read: () => T | Promise<T>): Promise<NonNullable<T>> => {
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((done) => setTimeout(done, 25))) {
    const now = await read();
    if (now) return now;
  }
  throw new Error(`never: ${what}`);
};
/** A message sent as the app sends one: the run that answers it, and the answer once whole. */
function turn(chat: string, content: string) {
  let begun: (run: string) => void;
  const run = new Promise<string>((done) => (begun = done));
  const answered = line.call(`/api/sessions/${chat}/turns`, { headers: json, body: JSON.stringify({ content, stream: true }) }, { head: (_status, headers) => begun(headers["x-filament-request-id"]!) });
  return { run, answered };
}
const chatRow = (chat: string) => rows.get(`chat:${chat}`);

beforeAll(async () => {
  there = spawn(process.execPath, ["--no-warnings", join(__dirname, "../transport/real.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
  const said: any = JSON.parse(await new Promise((done) => there.stdout!.once("data", (line) => done(String(line)))));
  told = `${said.told}`;
  const paired = await ask(`${said.origin}/api/remote/claim`, { code: await tell("/code"), name: "Galaxy" });
  machine = { id: paired.machine.id, device: paired.device.id, scope: "full", name: paired.machine.name, origins: [said.origin], locked: false };
  net = overNode(paired.token, said.print);
  line = createLine(net.transport, machine, "phone", Date.now);
  line.known(machine);
  line.feed(null, {
    news(news) {
      heard.push(news);
      if (news.whole) rows.clear();
      for (const id of news.gone) rows.delete(id);
      for (const row of news.rows) rows.set(row.id, row);
    },
    none: () => { throw new Error("no feed"); },
  });
});
afterAll(async () => {
  line?.close();
  if (!there) return;
  const over = new Promise((done) => there.on("close", done));
  there.stdin!.end();
  await over;
});

it("lists its chats, whole once and then as they move", async () => {
  await until("the first news", () => heard[0]);
  expect([line.standing.get().state, heard[0]!.whole]).toEqual(["live", true]);
  const chat = await tell("/chat");
  await until("the new chat's row", () => chatRow(chat));
  expect(heard.slice(1).some((news) => news.whole)).toBe(false);
});

it("sends a turn, follows its run from the first word to the last, and reads its answer", async () => {
  const chat = await tell("/chat");
  expect(await line.show(chat)).toMatchObject({ you: true });
  const { run, answered } = turn(chat, "hello");
  const frames: any[] = [];
  let ended: string | null | undefined;
  line.follow(await run, { words: true }, { frame: (frame) => frames.push(frame), end: (status) => (ended = status) });
  expect((await answered).status).toBe(200);
  await until("the run's end", () => ended);
  expect(ended).toBe("done");
  expect(frames[0]).toMatchObject({ type: "hello" });
  expect(JSON.stringify(frames)).toContain("Here it is.");
  const numbered = frames.map((frame) => frame.n).filter(Boolean);
  expect(numbered).toEqual([...new Set(numbered)].sort((a, b) => a - b));
});

it("a chat that ends its work in sight is seen; with the app out of sight it is not, until it is back", async () => {
  const chat = await tell("/chat");
  await line.show(chat);
  await turn(chat, "hello").answered;
  await new Promise((done) => setTimeout(done, 1_000));
  expect(chatRow(chat)?.unread ?? false).toBe(false);
  const { run, answered } = turn(chat, "wait for it");
  await run;
  line.rest(true);
  await until("its model asked", async () => (await tell("/waits")) || null);
  await tell("/answer");
  await answered;
  await until("its mark", () => chatRow(chat)?.unread);
  line.rest(false);
  await until("its mark gone", () => !chatRow(chat)?.unread);
});

it("a line that is cut comes back by itself, and hears only what moved meanwhile", async () => {
  const before = heard.length;
  const chat = await tell("/chat");
  await until("its row", () => chatRow(chat));
  const states: string[] = [];
  const unhear = line.standing.subscribe(() => states.push(line.standing.get().state));
  net.cut();
  const meanwhile = await tell("/chat");
  await until("the row of a chat begun meanwhile", () => states.at(-1) === "live" && chatRow(meanwhile));
  unhear();
  expect(states).toEqual(["off", "joining", "live"]);
  expect(heard.slice(before).some((news) => news.whole)).toBe(false);
});

it("a machine that lets the phone in no more says so, and is asked nothing again", async () => {
  await tell("/revoke");
  await until("its word", () => line.standing.get().out);
  expect(line.standing.get()).toMatchObject({ state: "off", why: "refused" });
});
