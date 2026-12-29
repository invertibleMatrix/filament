// Search: names at once, then each machine's own, one search at a time, and never a chat twice.
import { createSearch, pieces } from "../../src/around/search";
import { AWAY, LIVE, machinesOf, session, type Answers } from "./there";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const SEARCH = "GET /memory/sessions?";
const begin = (answers: Answers = {}) => {
  const there = machinesOf({ [`pc ${SEARCH}`]: { sessions: [] }, [`mac ${SEARCH}`]: { sessions: [] }, [`srv ${SEARCH}`]: { sessions: [] }, ...answers });
  const search = createSearch({ desk: there.made.desk, wire: there.wire, machines: there.made.machines });
  return { ...there, search, now: () => search.found.get(), words: () => there.asked.map(({ machine, ask }) => `${machine} ${new URLSearchParams(ask.split("?")[1]).get("q")}`) };
};
const titles = (now: ReturnType<ReturnType<typeof begin>["now"]>) => now.there.map(({ machine, hits }) => [machine, ...hits.map((hit) => hit.title)]);

it("shows the names it has at once, and asks the machines once typing rests", async () => {
  const { search, now, words, asked, made } = begin();
  // Nothing typed: every chat, the newest first, and nobody asked.
  expect(now().names.slice(0, 2).map((chat) => chat.title)).toEqual(["Touch controls on phones", "Filament mobile apps"]);
  // A thread on another machine than its lead's has a row at both, and is one chat.
  expect(made.desk.get().chats["m:mac/chat:sync-there"]).toMatchObject({ standsFor: "m:pc/chat:sync" });
  expect(now().names.filter((chat) => chat.title === "Shared sync core").map((chat) => chat.key)).toEqual(["m:pc/chat:sync"]);
  search.type("Touch");
  expect(now().names.map((chat) => chat.title)).toEqual(["Touch controls on phones"]);
  expect(now().out).toEqual(["pc", "mac", "srv"]);
  await pass(200);
  search.type("Touch  CONTROLS ");
  await pass(200);
  expect(asked).toEqual([]);
  await pass(100);
  expect(words()).toEqual(["pc touch controls", "mac touch controls", "srv touch controls"]);
  expect(now()).toMatchObject({ out: [], silent: [], none: false });
  search.type("nobody said this");
  await pass(300);
  expect(now()).toMatchObject({ names: [], there: [], none: true });
});

it("finds what is older, archived or said, each once, in the order the machines answer", async () => {
  let late = (_: unknown) => {};
  const { search, now } = begin({
    [`pc ${SEARCH}`]: () => new Promise((done) => (late = done)),
    [`mac ${SEARCH}`]: { sessions: [session("old", "Login loops", { archived: true }), session("said", "Friday", { matches: [{ snippet: "the [login] page [sic]" }] }), session("mob", "Filament mobile apps")] },
  });
  search.type("login");
  await pass(300);
  expect(now().out).toEqual(["pc"]);
  late({ sessions: [session("deep", "Login, long ago")] });
  await pass(0);
  // `mob` is no name match and stands on the phone's own list as well: it is found where it was said.
  expect(titles(now())).toEqual([["mac", "Login loops", "Friday", "Filament mobile apps"], ["pc", "Login, long ago"]]);
  const [old, said] = now().there[0]!.hits;
  expect(old).toMatchObject({ key: "m:mac/chat:old", project: "filament", at: Date.UTC(2026, 11, 1), on: { model: "claude-opus-5-6" }, archived: true, said: null });
  expect(said!.said).toEqual([{ words: "the ", hit: false }, { words: "login", hit: true }, { words: " page [sic]", hit: false }]);
  search.type("filament mobile");
  await pass(300);
  expect(now().names.map((chat) => chat.key)).toContain("m:mac/chat:mob");
  expect(titles(now()).flat()).not.toContain("Filament mobile apps");
});

it("asks a machine one thing at a time, and shows no find of words that are gone", async () => {
  const waits: ((said: unknown) => void)[] = [];
  const { search, now, words } = begin({ [`pc ${SEARCH}`]: () => new Promise((done) => waits.push(done)) });
  search.type("log");
  await pass(300);
  search.type("logi");
  await pass(300);
  search.type("login");
  await pass(300);
  expect(words().filter((one) => one.startsWith("pc"))).toEqual(["pc log"]);
  waits[0]!({ sessions: [session("a", "Logs"), session("b", "Login page")] });
  await pass(0);
  // Its find for "log" stands as far as it holds "login" too, until it is back with that.
  expect(titles(now())).toEqual([["pc", "Login page"]]);
  expect(now().out).toEqual(["pc"]);
  expect(words().filter((one) => one.startsWith("pc"))).toEqual(["pc log", "pc login"]);
  search.type("");
  waits[1]!({ sessions: [session("b", "Login page")] });
  await pass(0);
  expect(now()).toMatchObject({ there: [], out: [], silent: [] });
});

it("says which machines were not searched", async () => {
  const { search, now, stands, asked } = begin({ [`srv ${SEARCH}`]: new Error("cut") });
  stands("mac", AWAY);
  search.type("zzz");
  expect(now().silent).toEqual(["mac"]);
  await pass(300);
  expect(now()).toMatchObject({ silent: ["mac", "srv"], out: [], none: true });
  expect(asked.map(({ machine }) => machine)).toEqual(["pc", "srv"]);
});

it("says that nobody was asked where nobody answers, and asks each as it comes", async () => {
  const { search, now, stands, asked, answers, words } = begin();
  for (const id of ["pc", "mac", "srv"]) stands(id, AWAY);
  search.type("spring");
  await pass(300);
  expect(now()).toMatchObject({ silent: ["pc", "mac", "srv"], out: [], none: true });
  expect(asked).toEqual([]);
  answers[`mac ${SEARCH}`] = new Error("cut");
  stands("mac", LIVE);
  expect(now().out).toEqual(["mac"]);
  await pass(0);
  expect(now().silent).toEqual(["pc", "mac", "srv"]);
  // It was lost over it, and is asked again once it is back.
  stands("mac", AWAY);
  answers[`mac ${SEARCH}`] = { sessions: [session("s", "Spring talk")] };
  stands("mac", LIVE);
  await pass(0);
  expect(titles(now())).toEqual([["mac", "Spring talk"]]);
  expect(words()).toEqual(["mac spring", "mac spring"]);
  // Gone after it answered: what it found stands.
  stands("mac", AWAY);
  expect(now()).toMatchObject({ silent: ["pc", "srv"], there: [{ machine: "mac" }] });
  search.close();
  stands("pc", LIVE);
  await pass(300);
  expect(asked).toHaveLength(2);
});

it("opens a chat that went on where it is now, if this phone has that machine", async () => {
  const away = (id: string) => ({ away: { standing: "given", to: { id, name: "there" } } });
  const { search, now } = begin({ [`pc ${SEARCH}`]: { sessions: [session("went", "Zebra one", away("mac")), session("far", "Zebra two", away("unknown")), session("here", "Zebra three", { threadOf: "x", there: { machine: { id: "srv", name: "build-1 server" }, chat: "there", state: "rests" } })] } });
  search.type("zebra");
  await pass(300);
  expect(now().there.flatMap(({ hits }) => hits.map((hit) => [hit.key, !!hit.row]))).toEqual([["m:mac/chat:went", false], ["m:pc/chat:far", true], ["m:srv/chat:there", false]]);
});

it("marks the found words alone", () => {
  expect(pieces("see [x] of\n the [Belt]s", "belt")).toEqual([{ words: "see [x] of the ", hit: false }, { words: "Belt", hit: true }, { words: "s", hit: false }]);
  expect(pieces("nothing", "belt")).toEqual([{ words: "nothing", hit: false }]);
});
