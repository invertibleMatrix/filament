/** @jest-environment node */
// The line against a real Filament, on scratch data (test/transport/real.mjs), over TLS and a socket of its own: what
// machine.ts plays, asked of the one it plays.
import { createLine, type Line, type News } from "../../src/wire/line";
import { engineOf } from "../../src/panes/terminal/page";
import { filament, until } from "./filament";
import { overNode } from "./node";

jest.setTimeout(60_000);

let there: Awaited<ReturnType<typeof filament>>;
const net = overNode();
let line: Line;
/** The feed as a list keeps it. */
const rows = new Map<string, any>();
const heard: News[] = [];

const json = { "content-type": "application/json" };
const tell = (what: string) => there.tell(what);
/** A message sent as the app sends one: the run that answers it, and the answer once whole. */
function turn(chat: string, content: string) {
  let begun: (run: string) => void;
  const run = new Promise<string>((done) => (begun = done));
  const answered = line.call(`/api/sessions/${chat}/turns`, { headers: json, body: JSON.stringify({ content, stream: true }) }, { head: (_status, headers) => begun(headers["x-filament-request-id"]!) });
  return { run, answered };
}
const chatRow = (chat: string) => rows.get(`chat:${chat}`);

beforeAll(async () => {
  there = await filament();
  const { machine } = await net.transport.pair("pair", there, await tell("/code"), "Galaxy");
  line = createLine(net.transport, machine!, "phone", Date.now);
  line.known(machine!);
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
  await there?.stop();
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

it("a terminal there is a shell one types in, drawn by what its machine hands over", async () => {
  const { code, style } = await engineOf(line);
  expect([code.includes("bracketedPasteMode"), style.includes(".xterm")]).toEqual([true, true]);
  const post = async (path: string, body: object) => JSON.parse((await line.call(`/api${path}`, { headers: json, body: JSON.stringify(body) })).body);
  const { terminal } = await post("/terminal", { cwd: await tell("/folder"), cols: 90, rows: 25 });
  const said: any[] = [];
  const ends: unknown[] = [];
  let open = false;
  const stream = line.stream(`/api/terminal/${terminal.id}/stream`, { open: () => { open = true; }, said: (text) => void said.push(JSON.parse(text)), end: (why, status) => void ends.push([why, status]) });
  await until("its first word", () => open && said[0]);
  expect(said[0]).toEqual({ t: "s", c: 90, r: 25 });
  stream.say({ t: "r", c: 48, r: 30 });
  stream.say({ t: "i", d: 'node -p "641 * 7"\r' });
  await until("its new size", () => said.find(({ t, c }) => t === "s" && c === 48));
  await until("what the shell made of it", () => said.map(({ d = "" }) => d).join("").includes("4487"));
  await post(`/terminal/${terminal.id}/kill`, {});
  const gone = line.stream(`/api/terminal/${terminal.id}/stream`, { open: () => {}, said: () => {}, end: (why, status) => void ends.push([why, status]) });
  await until("that there is none", () => ends.find((end) => (end as any)[1] === 404));
  stream.close();
  gone.close();
});

it("a machine that lets the phone in no more says so, and is asked nothing again", async () => {
  await tell("/revoke");
  await until("its word", () => line.standing.get().out);
  expect(line.standing.get()).toMatchObject({ state: "off", why: "refused" });
});
