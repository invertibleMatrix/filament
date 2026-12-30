import { createActs } from "../../src/acts/acts";
import { Refused, type Send } from "../../src/acts/send";
import { given } from "../chats/given";

let made: ReturnType<typeof given>;
let asked: { machine: string; path: string; body: any; answer: (said?: unknown) => Promise<void>; refuse: (words?: string) => Promise<void> }[];
let acts: ReturnType<typeof createActs>;
const again = jest.fn();
const tick = async () => { for (let i = 0; i < 10; i++) await null; };
const start = (o: Parameters<typeof given>[0] = {}) => {
  made = given(o);
  asked = [];
  const send: Send = (machine, path, ask) =>
    new Promise((done, fail) => asked.push({
      machine, path, body: ask?.body,
      answer: (said = {}) => (done({ at: machine, said }), tick()),
      refuse: (words = "No.") => (fail(new Refused(words, 409)), tick()),
    }));
  acts = createActs({ send, changes: made.changes, box: { post: jest.fn(), hold: jest.fn() }, desk: made, machines: made.machines, library: made.library, lists: { again } });
};
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  again.mockClear();
});
afterEach(() => {
  made.close();
  jest.useRealTimers();
});
const pc = (chain: string) => ({ machine: "pc", chain });
const row = (chain: string) => made.desk.get().chats[`m:pc/chat:${chain}`];
const pinned = () => made.desk.get().pinned.map((family) => family.key);
const done = () => made.desk.get().now.filter((r) => r.group === "done").map((r) => r.key);
const settings = (chain: string) => `/sessions/${chain}/settings`;

it("shows a press at once, and lets the machine's own word stand once it says so", async () => {
  start();
  const over = acts.pin(pc("cache"), true);
  expect([row("cache")!.pinned, pinned()]).toEqual([true, expect.arrayContaining(["m:pc/chat:cache"])]);
  await tick();
  expect(asked).toMatchObject([{ machine: "pc", path: settings("cache"), body: { patch: { display: { pinned: true } } } }]);
  await asked[0]!.answer();
  await over;
  expect(row("cache")!.pinned).toBe(true);
  made.say("pc", [{ id: "chat:cache", pinned: true }]);
  expect(row("cache")!.pinned).toBe(true);
  // Taken off on the computer: nothing of the press is left to stand over it.
  made.say("pc", [{ id: "chat:cache", pinned: false }]);
  expect(row("cache")!.pinned).toBe(false);
});

it("puts a refused press back, with the machine's words", async () => {
  start();
  const before = made.desk.get();
  const presses = [acts.pin(pc("cache"), true), acts.unread(pc("rel")), acts.rename(pc("tide"), "Tides"), acts.archive(pc("warden")), acts.remove(pc("launch")), acts.detach(pc("press"))];
  expect([row("cache")!.pinned, row("rel")!.badge, row("tide")!.title, row("warden"), row("launch"), row("press")!.thread]).toEqual([true, "unread", "Tides", undefined, undefined, false]);
  await tick();
  expect(asked.map((ask) => ask.path)).toEqual([settings("cache"), settings("rel"), settings("tide"), "/sessions/warden/archive", "/memory/sessions/launch/delete", "/sessions/press/detach"]);
  for (const ask of asked) void ask.refuse("Not now.");
  for (const press of presses) await expect(press).rejects.toThrow("Not now.");
  expect(made.desk.get()).toEqual(before);
});

it("believes the machine where it says something else than was pressed", async () => {
  start();
  const over = acts.rename(pc("tide"), "Tides");
  await tick();
  await asked[0]!.answer();
  await over;
  jest.advanceTimersByTime(4_900);
  expect(row("tide")!.title).toBe("Tides");
  jest.advanceTimersByTime(200);
  expect(row("tide")!.title).not.toBe("Tides");
});

it("holds what was done while the machine's feed is silent", async () => {
  start();
  const over = acts.pin(pc("cache"), true);
  await tick();
  made.stand("pc", false);
  await asked[0]!.answer();
  await over;
  jest.advanceTimersByTime(60_000);
  expect(row("cache")!.pinned).toBe(true);
  made.stand("pc", true);
  jest.advanceTimersByTime(5_100);
  expect(row("cache")!.pinned).toBe(false);
});

it("sends the presses on one chat one after another, and the last one stands", async () => {
  start();
  const both = [acts.pin(pc("cache"), true), acts.pin(pc("cache"), false)];
  await tick();
  expect([asked.length, row("cache")!.pinned]).toEqual([1, false]);
  await asked[0]!.answer();
  expect([asked.length, asked[1]!.body.patch.display.pinned, row("cache")!.pinned]).toEqual([2, false, false]);
  made.say("pc", [{ id: "chat:cache", pinned: true }]);
  expect(row("cache")!.pinned).toBe(false);
  await asked[1]!.answer();
  made.say("pc", [{ id: "chat:cache", pinned: false }]);
  await Promise.all(both);
  expect(row("cache")!.pinned).toBe(false);
});

it("is not taken for done by what the feed said before the press", async () => {
  start();
  // The feed still says that it is not pinned, of the time before both presses, and tells of the first one last.
  const both = [acts.pin(pc("cache"), true), acts.pin(pc("cache"), false)];
  await tick();
  await asked[0]!.answer();
  await asked[1]!.answer();
  await Promise.all(both);
  made.say("pc", [{ id: "chat:cache", pinned: true }]);
  expect(row("cache")!.pinned).toBe(false);
  made.say("pc", [{ id: "chat:cache", pinned: false }]);
  jest.advanceTimersByTime(1_600);
  made.say("pc", [{ id: "chat:cache", pinned: true }]);
  // Pinned on the computer since.
  expect(row("cache")!.pinned).toBe(true);
});

it("changes the row of a transcript, and of an archived chat, as any other", async () => {
  start({ view: { agents: true } });
  const like = made.feeds.get().by.pc!.rows["chat:cache"]!;
  made.say("pc", [{ ...like, id: "inside:round", chain: "round", key: "chat:round", inside: "round" }]);
  expect(row("round")).toMatchObject({ inside: "round", pinned: false });
  const over = acts.pin(pc("round"), true);
  expect(row("round")!.pinned).toBe(true);
  await tick();
  await asked[0]!.answer();
  await over;
  expect(row("round")!.pinned).toBe(true);
  const gone = acts.remove(pc("round"));
  expect(row("round")).toBeUndefined();
  await tick();
  await asked[1]!.answer();
  await gone;
  expect([row("round"), again.mock.calls.length]).toEqual([undefined, 2]);
});

it("holds no press back for a fork whose summary is being written", async () => {
  start();
  const fork = acts.fork(pc("cache"), { turn: 1, carry: "brief", results: null, files: false });
  const pin = acts.pin(pc("cache"), true);
  await tick();
  expect(asked.map(({ path }) => path)).toEqual(["/sessions/cache/fork", settings("cache")]);
  await asked[1]!.answer();
  await pin;
  await asked[0]!.answer({ chainId: "f1" });
  expect((await fork).chat).toEqual(pc("f1"));
});

it("takes a chat for a copy only once it is the other machine's", async () => {
  start();
  const away = (standing: string) => { made.say("pc", [{ id: "chat:cache", away: { standing, to: { id: "studio", name: "Studio" }, at: 1 } }]); return acts.about(pc("cache")).away; };
  expect([away("held"), away("given")]).toEqual(["", "Studio"]);
});

it("brings an archived project back with its chats", async () => {
  start({ view: { archived: true } });
  made.say("pc", [{ id: "project:crab-game", archived: true }, { id: "chat:tide", shelved: true }, { ...made.feeds.get().by.pc!.rows["chat:tide"]!, id: "shelf:tide" }]);
  const [at] = acts.projects("m:pc/project:crab-game");
  expect([at, row("tide")]).toMatchObject([{ archived: true }, { project: "crab-game" }]);
  const over = acts.unarchiveProject(at!);
  const { rows } = made.changes.now.get().by.pc!;
  expect([rows["project:crab-game"]!.archived, rows["chat:tide"]!.shelved, rows["shelf:tide"]]).toEqual([false, false, undefined]);
  await tick();
  expect(asked[0]).toMatchObject({ path: "/memory/projects/crab-game/archive", body: { archived: false } });
  await asked[0]!.answer();
  expect((await over).words).toBe("crab-game is back");
});

it("archives a chat with its threads, says what it said on the computer, and takes it back", async () => {
  start();
  const reading = acts.archiveAsked(pc("launch"));
  await tick();
  const one = (id: string, more = {}) => ({ id, title: row(id)?.title, branch: null, base: null, ahead: null, folder: null, ...more });
  await asked[0]!.answer({ lead: one("launch"), threads: [one("press", { branch: "thread/press", base: "main", ahead: 2 }), one("price")] });
  const ask = (await reading)!;
  expect(ask).toMatchObject({ title: "Archive Mobile launch plan?", all: "Archive all 3", only: "Only this chat", text: expect.stringContaining("thread/press has 2 commits not on main") });
  const over = acts.archive(pc("launch"), ask.plan, true);
  expect([row("launch"), row("press"), row("price")]).toEqual([undefined, undefined, undefined]);
  await tick();
  expect(asked[1]!.body).toEqual({ threads: true });
  await asked[1]!.answer({ archived: ["launch", "press", "price"], folders: [] });
  const { words, undo } = await over;
  expect(words).toBe("3 chats archived. The archive keeps them");
  made.say("pc", [], ["chat:launch", "chat:press", "chat:price"]);
  const back = undo!();
  expect([row("launch"), row("press"), row("price")]).toMatchObject([{ title: "Mobile launch plan" }, { thread: true }, { thread: true }]);
  await tick();
  expect(asked[2]).toMatchObject({ path: settings("launch"), body: { patch: { display: { archived: false } } } });
  await asked[2]!.answer({ threadsBack: ["press", "price"] });
  expect((await back).words).toBe("Mobile launch plan and its 2 threads are back");
});

it("asks after all where a chat it took to stand alone has threads", async () => {
  start();
  const over = acts.archive(pc("cache"));
  await tick();
  await asked[0]!.answer({ lead: { id: "cache", title: "Cache" }, threads: [{ id: "old", title: "Old", branch: null }] });
  await expect(over).rejects.toMatchObject({ ask: { all: "Archive all 2" } });
  expect([row("cache") !== undefined, asked.length]).toEqual([true, 1]);
});

it("takes an archive back while its own row had not gone from the feed yet", async () => {
  start();
  const over = acts.archive(pc("cache"));
  expect(row("cache")).toBeUndefined();
  await tick();
  await asked[0]!.answer({ lead: { id: "cache" }, threads: [] });
  await asked[1]!.answer({ archived: ["cache"], folders: [] });
  const back = (await over).undo!();
  expect(row("cache")).toBeDefined();
  await tick();
  await asked[2]!.answer();
  await back;
  expect(row("cache")).toBeDefined();
});

it("clears what is done at once, and leaves what waits, works or is open", async () => {
  start({ view: { chat: "m:pc/chat:cache" } });
  made.say("pc", ["cache", "tide"].map((chain) => ({ id: `now:chat:${chain}`, key: `chat:${chain}`, chain, thread: null, group: "done", title: chain, project: "x", fact: "finished", tone: "", at: Date.now(), under: [] })));
  made.say("pc", [{ id: "chat:cache", unread: true }, { id: "chat:tide", unread: true }]);
  expect(done()).toEqual(expect.arrayContaining(["m:pc/chat:cache", "m:pc/chat:tide", "m:mac/chat:store"]));
  const others = made.desk.get().now.filter((r) => r.group !== "done");
  const over = acts.clear();
  expect(done()).toEqual(["m:pc/chat:cache"]);
  expect(made.desk.get().now.filter((r) => r.group !== "done")).toEqual(others);
  await tick();
  expect(asked.map(({ machine, path, body }) => [machine, path, body.patch.display.unread]).sort()).toEqual([["mac", settings("store"), false], ["pc", settings("cache"), false], ["pc", settings("tide"), false]]);
  for (const ask of asked) void (ask.path === settings("tide") ? ask.refuse("It is gone.") : ask.answer());
  await expect(over).rejects.toThrow("1 of 3 were not marked seen. It is gone.");
  expect(done()).toContain("m:pc/chat:tide");
});

it("clears nothing on a machine it may only look at", async () => {
  start();
  made.machines.set({ all: made.machines.get().all!.map((machine) => (machine.id === "mac" ? { ...machine, scope: "view" } : machine)) });
  const over = acts.clear();
  await tick();
  expect([done(), asked]).toEqual([["m:mac/chat:store"], []]);
  await expect(over).rejects.toThrow("This phone may only look there");
});
