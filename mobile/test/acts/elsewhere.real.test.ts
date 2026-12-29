/** @jest-environment node */
// A chat that goes on on another machine, from one real Filament to a second: what the sheet reads, the yes, and the
// phone's next word to it, which goes where the chat is by then.
import { moveLook } from "../../../src/ui/harness/lib/move-look.js";
import { open, sheetWords } from "../../../src/ui/harness/lib/move-on.js";
import { filament, until } from "../wire/filament";
import { app, type App } from "./there";

jest.setTimeout(60_000);

let pc: Awaited<ReturnType<typeof filament>>;
let mac: typeof pc;
let phone: App;
beforeAll(async () => {
  [pc, mac] = await Promise.all([filament("PC"), filament("Mac")]);
  phone = await app([pc, mac]);
});
afterAll(async () => {
  await phone?.close();
  await Promise.all([pc?.stop(), mac?.stop()]);
});

it("reads what would go, goes on a yes, and is followed there", async () => {
  const [on, to] = phone.all.map(({ id }) => id) as [string, string];
  const { id: chain }: { id: string } = await pc.tell("/repository");
  const chat = { machine: on, chain };
  await until("the chat", () => phone.row(chain, on));
  await phone.wire.at(on)!.call(`/api/sessions/${chain}/turns`, { headers: { "content-type": "application/json" }, body: JSON.stringify({ content: "hello", stream: true }) });
  const calls = phone.acts.movingOn(chat);
  expect(await calls.places()).toEqual([]);
  // It listens on this computer alone: its links name the network's address.
  const [link] = await mac.tell("/links");
  await pc.tell(`/keep?${encodeURIComponent(link.replace(new URL(link).origin, mac.origin))}`);
  expect(await calls.places()).toMatchObject([{ id: to, name: "Mac" }]);
  const place = (await calls.place(to))!;
  expect([open(place), place.name, await phone.acts.model(chat)]).toEqual([true, "Mac", "m-1"]);

  const going = jest.fn();
  const look = () => moveLook({ chat: chain, machine: to, calls, newTransfer: () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join(""), paint: () => {}, onGoing: going });
  const read = async (one: ReturnType<typeof look>) => {
    void one.look();
    await until("the sheet", () => {
      one.poll();
      if (one.words) throw new Error(one.words);
      return one.isRead();
    });
  };
  // Only looked at, it ends there as it began.
  const first = look();
  await read(first);
  expect(first.move.sheet.blockers).toEqual([]);
  const { goes, stays } = sheetWords(first.move);
  expect([goes[0], stays[0]!.head]).toEqual([{ head: "The conversation", sub: "1 turn" }, "The project on PC"]);
  first.end();
  await until("no move of it", () => calls.get(first.transfer).then(({ state }) => state === "cancelled", ({ status }) => status === 404));
  expect(phone.fed(chain, on)?.away).toBeFalsy();

  const second = look();
  await read(second);
  phone.net.lose(`POST /api/moves/${second.transfer}/go`);
  await second.go();
  await until("the yes taken, though its answer was lost", () => going.mock.calls.length);
  expect((await calls.end(second.transfer)).words).toMatch(/ goes on on Mac$/);
  await until("the chat there", () => phone.fed(chain, to));
  // What names the PC's own row still, a menu open on it, a chat on screen, has the Mac's by now.
  const now = await until("it by the name it had", () => [phone.row(chain, on)].find((chat) => chat?.machine === to));
  await phone.acts.pin(now, true);
  await until("its pin there", () => phone.fed(chain, to)?.pinned);
});
