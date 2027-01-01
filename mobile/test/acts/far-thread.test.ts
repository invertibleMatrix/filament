// A thread that runs on another machine than its lead: what the phone asks of which of the two.
import { createActs } from "../../src/acts/acts";
import { given } from "../chats/given";

let made: ReturnType<typeof given>;
let asked: { machine: string; path: string; body: any }[];
let acts: ReturnType<typeof createActs>;
let answers: Record<string, unknown>;
const again = jest.fn();
const mac = (chain: string) => ({ machine: "mac", chain });
const shown = (key: string) => made.desk.get().chats[key];
const paths = () => asked.splice(0).map(({ machine, path }) => `${machine} ${path}`);

beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  again.mockClear();
  made = given();
  [asked, answers] = [[], {}];
  acts = createActs({
    send: async (machine, path, ask) => (asked.push({ machine, path, body: ask?.body }), { at: machine, said: answers[path] ?? {} }),
    changes: made.changes, box: { post: jest.fn(), hold: jest.fn() }, desk: made, machines: made.machines, library: made.library, lists: { again },
  });
});
afterEach(() => {
  made.close();
  jest.useRealTimers();
});

it("archives it through its lead's machine, both its rows gone at once, and takes both back", async () => {
  answers["/sessions/frames-there/archive"] = { lead: { id: "frames-there" }, threads: [], archived: ["frames-there"], folders: [] };
  const over = acts.archive(mac("frames"));
  expect([shown("m:mac/chat:frames"), shown("m:pc/chat:frames-there")]).toEqual([undefined, undefined]);
  const { undo } = await over;
  expect(paths()).toEqual(["pc /sessions/frames-there/archive", "pc /sessions/frames-there/archive"]);
  expect(again.mock.calls.flat().sort()).toEqual(["mac", "pc"]);
  made.say("mac", [], ["chat:frames"]);
  made.say("pc", [], ["chat:frames-there"]);
  const back = undo!();
  expect(shown("m:mac/chat:frames")).toMatchObject({ title: "Phone frames" });
  expect((await back).words).toBe("Phone frames is back");
  expect(paths()).toEqual(["pc /sessions/frames-there/settings"]);
});

it("detaches and deletes it there too, and does the rest where it runs", async () => {
  expect([acts.about(mac("frames")).led, acts.about(mac("store")).led, acts.about({ machine: "pc", chain: "press" }).led]).toEqual([true, false, false]);
  expect(await acts.deletes(mac("frames"))).toMatch(/^It is on .+\. The session and its archive leave with it; this cannot be undone\. Its chat on .+ is archived there, and stays\.$/);
  asked = [];
  await acts.pin(mac("frames"), true);
  await acts.remove(mac("frames"));
  await acts.detach({ machine: "srv", chain: "night" });
  expect(paths()).toEqual(["mac /sessions/frames/settings", "pc /memory/sessions/frames-there/delete", "mac /sessions/night-there/detach"]);
});

it("archives it where it runs while its lead's machine does not answer", async () => {
  made.stand("pc", false);
  answers["/sessions/frames/archive"] = { lead: { id: "frames" }, threads: [], archived: ["frames"], folders: [] };
  await acts.archive(mac("frames"));
  expect(paths()).toEqual(["mac /sessions/frames/archive", "mac /sessions/frames/archive"]);
});

it("deletes what the question named, whatever machine is away by the time it is answered", async () => {
  const asks = acts.askedAt(mac("frames"));
  expect(asks).toEqual({ machine: "pc", chain: "frames-there" });
  expect(await acts.deletes(mac("frames"), asks)).toMatch(/is archived there, and stays\.$/);
  asked = [];
  made.stand("pc", false);
  await acts.remove(mac("frames"), asks);
  expect(paths()).toEqual(["pc /memory/sessions/frames-there/delete"]);
});

it("asks it where it runs while the phone may only look at its lead's machine", () => {
  made.machines.set(({ all }) => ({ all: all!.map((machine) => (machine.id === "pc" ? { ...machine, scope: "view" } : machine)) }));
  expect(acts.askedAt(mac("frames"))).toEqual(mac("frames"));
});

it.each([[["mac", "pc"], "pc /sessions/frames-there/settings"], [["mac"], "mac /sessions/frames/settings"]])("brings it back from the archived ones of %s through %s", async (on, asks) => {
  const shelve = (machine: string, chain: string) => {
    const { id, ...row } = made.feeds.get().by[machine]!.rows[`chat:${chain}`]!;
    made.say(machine, [{ ...row, id: `shelf:${chain}`, archived: true }], [id]);
  };
  for (const machine of on) shelve(machine, machine === "mac" ? "frames" : "frames-there");
  const back = acts.unarchive(mac("frames"));
  expect(shown("m:mac/chat:frames")).toMatchObject({ title: "Phone frames" });
  await back;
  expect(paths()).toEqual([asks]);
});

it("offers a thread of it where its machine says how deep it stands", () => {
  const noChild = () => acts.about(mac("frames")).noChild;
  expect(noChild()).toBe("not for a chat of another machine's agents");
  made.say("mac", [{ id: "chat:frames", fromDepth: 1 }]);
  expect(noChild()).toBeNull();
  made.say("mac", [{ id: "chat:frames", fromDepth: 2 }]);
  expect(noChild()).toMatch(/levels deep/);
});
