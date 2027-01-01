/** @jest-environment node */
// What an agent made, over a real Filament: its page at an address the phone may show, that opens it alone; its file; a
// drawing's code. For a phone that does all and for one that only looks.
import { request } from "node:https";
import { GROUPS } from "../../../src/around/holdings";
import { createMade } from "../../../src/panes/artifact/made";
import { app, type App } from "../../acts/there";
import { filament, until } from "../../wire/filament";

jest.setTimeout(60_000);

let there: Awaited<ReturnType<typeof filament>>;
let phone: App;
let looks: App;
let chain: string;
beforeAll(async () => {
  there = await filament("PC");
  [phone, looks] = [await app([there]), await app([there], "/code-view")];
  // It tells an address of the network's to whoever reached it by one, as a phone does; here all are reached at 127.0.0.1.
  for (const { net } of [phone, looks]) {
    const asks = net.transport.request;
    net.transport.request = (id, machine, ask) => asks(id, machine, { ...ask, headers: { ...ask.headers, host: "192.168.1.20" } });
  }
  chain = String(await there.tell("/loop"));
  for (const words of ["PUBLISH", "DRAW"]) await there.tell(`/say?${encodeURIComponent(`${chain} ${words}`)}`);
});
afterAll(async () => {
  await looks?.close();
  await phone?.close();
  await there?.stop();
});
const of = (one: App) => ({ machine: one.all[0]!.id, made: createMade({ wire: one.wire, machines: one.machines, shows: true }) });
/** As the web view asks: with nothing of the phone's but the address. */
const open = (url: string) => new Promise<{ status: number; text: string; policy: string }>((done, fail) => {
  request(url, { rejectUnauthorized: false, agent: false }, (res) => {
    let text = "";
    res.setEncoding("utf8").on("data", (piece) => (text += piece)).on("end", () => done({ status: res.statusCode!, text, policy: String(res.headers["content-security-policy"]) }));
  }).on("error", fail).end();
});
const listed = async (one: App) => (await one.send(one.all[0]!.id, `/sessions/${chain}/made`, { again: {} })).said as { made: { kind: string; id: string; name: string; turn: number }[] };

it("shows an artifact at an address that opens it and nothing else", async () => {
  const page = (await until("the page", async () => (await listed(phone)).made.find(({ kind }) => kind === "artifact")))!;
  for (const one of [phone, looks]) {
    const { machine, made } = of(one);
    const url = await made.address(machine, page.name);
    expect(new URL(url).pathname).toMatch(new RegExp(`^/${page.name}/~[\\w-]+\\.[\\w-]+/$`));
    const got = await open(url);
    expect([got.status, got.text.includes("<h1>Launch week</h1>")]).toEqual([200, true]);
    // The phone frames it in a page of its own, whose address is that origin's.
    expect(got.policy).toMatch(/frame-ancestors [^;]*https:/);
    expect((await open(await made.address(machine, page.name, 1))).status).toBe(200);
    for (const other of [new URL("/another/", url).href, url.replace(`/${page.name}/`, "/another/")]) expect((await open(other)).text).not.toContain("Launch week");
  }
  const { machine, made } = of(phone);
  await expect(made.address(machine, page.name, 9).then(open).then(({ status }) => status)).resolves.toBe(404);
  // It is a row of the Library that opens.
  const { said } = await phone.send(machine, "/artifacts", { again: {} });
  expect(GROUPS.artifacts(said)[0]!.entries).toEqual([expect.objectContaining({ name: "Launch week", artifact: page.name })]);
  // And a file to keep.
  const { status, headers, body } = await phone.wire.at(machine)!.request(`/api/artifacts/${page.name}/download`);
  expect([status, headers["content-disposition"], body.includes("<h1>Launch week</h1>")]).toEqual([200, expect.stringContaining(`filename="`), true]);
});

it("reads a drawing's code, with its turn and without", async () => {
  const drawing = (await until("the drawing", async () => (await listed(phone)).made.find(({ kind }) => kind === "picture")))!;
  for (const one of [phone, looks]) {
    const { machine, made } = of(one);
    for (const turn of [drawing.turn, null]) expect(await made.drawing({ machine, chain }, drawing.id, turn)).toEqual({ title: "difficulty_curve", code: expect.stringContaining("M0 9L9 0") });
  }
});
