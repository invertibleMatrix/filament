// The open chat where its machine's feed leaves it out: read once, and kept out of every list.
import { createOpened } from "../../src/store/opened";
import { rowsFrom } from "../../src/store/shelf";
import { AWAY, LIVE, machinesOf, refused, session } from "./there";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const ONE = "pc GET /memory/sessions?";
const begin = (said: unknown) => {
  const there = machinesOf({ [ONE]: said });
  const opened = createOpened({ wire: there.wire, feeds: there.made.feeds, view: there.made.view });
  return { ...there, opened, rows: () => opened.now.get().by.pc!.rows, show: (chat: string) => there.made.view.set({ chat }) };
};
const OLD = { sessions: [session("old", "Long ago", { archived: true })] };

it("is read where the feed has it not, and not where it has it", async () => {
  const { rows, show, asked, made } = begin(OLD);
  show("m:pc/chat:touch");
  await pass(0);
  expect(asked).toEqual([]);
  show("m:pc/chat:old");
  await pass(0);
  expect(rows()["open:old"]).toMatchObject({ chain: "old", title: "Long ago", archived: true });
  expect(asked).toHaveLength(1);
  made.say("pc", [{ id: "chat:touch", title: "Moved" }]);
  await pass(60_000);
  expect(asked).toHaveLength(1);
  // The feed has it now: its own row is the one.
  made.say("pc", [{ id: "chat:old", chain: "old", title: "Back again" }]);
  expect(rows()["open:old"]).toBeUndefined();
  show("m:pc/chat:touch");
  expect(Object.keys(rows()).some((id) => id.startsWith("open:"))).toBe(false);
});

it("stands at once when its machine said it already", async () => {
  const { rows, show, asked, opened } = begin(refused());
  opened.open("m:pc/chat:old", rowsFrom("open", OLD.sessions)[0]!);
  show("m:pc/chat:old");
  await pass(0);
  expect(rows()["open:old"]).toMatchObject({ title: "Long ago" });
  expect(asked).toEqual([]);
});

it("waits for its machine, and asks again after it could not be read", async () => {
  const { rows, show, asked, answers, stands, made } = begin(refused(500));
  stands("pc", AWAY);
  show("m:pc/chat:old");
  await pass(0);
  expect(asked).toEqual([]);
  stands("pc", LIVE);
  made.say("pc", [{ id: "chat:touch", title: "One" }]);
  await pass(0);
  expect(asked).toHaveLength(1);
  answers[ONE] = OLD;
  made.say("pc", [{ id: "chat:touch", title: "Two" }]);
  await pass(0);
  expect(asked).toHaveLength(1);
  await pass(31_000);
  made.say("pc", [{ id: "chat:touch", title: "Three" }]);
  await pass(0);
  expect(rows()["open:old"]).toBeDefined();
});

it("is read again after an act on its machine, and goes with the chat", async () => {
  const { show, rows, opened, answers, asked } = begin(OLD);
  show("m:pc/chat:old");
  await pass(0);
  const was = rows()["open:old"];
  opened.again("mac");
  opened.again("pc");
  await pass(0);
  expect(asked).toHaveLength(2);
  // Nothing of it moved: it is the same row.
  expect(rows()["open:old"]).toBe(was);
  answers[ONE] = { sessions: [session("old", "Another name")] };
  opened.again("pc");
  await pass(0);
  expect(rows()["open:old"]).toMatchObject({ title: "Another name" });
  answers[ONE] = { sessions: [] };
  opened.again("pc");
  await pass(0);
  expect(rows()["open:old"]).toBeUndefined();
});

it("is read again as its machine goes on, and as the feed lets it go", async () => {
  const { show, rows, answers, made, asked } = begin(OLD);
  show("m:pc/chat:old");
  await pass(0);
  answers[ONE] = { sessions: [session("old", "Named at the computer")] };
  made.say("pc", [{ id: "chat:touch", title: "One" }]);
  await pass(0);
  expect(asked).toHaveLength(1);
  await pass(31_000);
  made.say("pc", [{ id: "chat:touch", title: "Two" }]);
  await pass(0);
  expect(rows()["open:old"]).toMatchObject({ title: "Named at the computer" });
  made.say("pc", [{ id: "chat:old", chain: "old", title: "Worked again" }]);
  answers[ONE] = { sessions: [session("old", "Worked again", { archived: true })] };
  made.say("pc", [], ["chat:old"]);
  await pass(0);
  expect(rows()["open:old"]).toMatchObject({ title: "Worked again", archived: true });
});

it("lets go of an answer that comes after another chat was opened", async () => {
  let late = (_: unknown) => {};
  const { rows, show } = begin(() => new Promise((done) => (late = done)));
  show("m:pc/chat:old");
  show("m:pc/chat:touch");
  late(OLD);
  await pass(0);
  expect(rows()["open:old"]).toBeUndefined();
});
