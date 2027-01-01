// A chat's browser as the phone keeps it: whose the page is, what a finger comes to, and what is given back.
import { createBrowser, type Stands } from "../../../src/panes/browser/browser";
import { Refused, type Ask } from "../../../src/acts/send";
import type { CastEars } from "../../../src/wire/line";

const TAB = { id: "t1", url: "https://shop.test/", title: "Shop", shown: true, size: { width: 1280, height: 800 } };
const stands = (more: Partial<Stands> = {}): Stands => ({ available: true, tabs: [TAB], taken: false, sites: [], busy: null, ...more });
const pass = (ms = 0) => jest.advanceTimersByTimeAsync(ms);

let told: any[];
let asked: { path: string; ask?: Ask }[];
let ears: CastEars;
let works: boolean;
let says: Stands | Error;
let slow: number;
let there: boolean;
const cast = { key: "r-1", stop: jest.fn(), seen: jest.fn(), again: jest.fn(), input: (one: any) => there && !!told.push(one) };
function make({ scope = "full", draws = true } = {}) {
  const line = { machine: () => ({ scope }), cast: jest.fn((_chain: string, heard: CastEars) => { ears = heard; return cast; }) };
  const browser = createBrowser({
    place: { machine: "pc", chain: "a/b" }, line: () => line as any, working: () => works, draws,
    send: async (_machine, path, ask) => {
      asked.push({ path, ask });
      if (slow) await new Promise((done) => setTimeout(done, slow));
      if (says instanceof Error) throw says;
      if (ask?.method === "POST") {
        const act = (ask.body as any).act;
        const took = act === "take" && !says.taken;
        if (took) says = { ...says, taken: true, takenAt: Date.now() };
        if (act === "give") says = { ...says, taken: false, takenAt: null };
        return { at: "pc", said: { ok: true, ...(act === "take" ? { took } : {}), state: says } };
      }
      return { at: "pc", said: says };
    },
  });
  return { browser, line };
}
/** One whose page is there. */
async function shown(more: Partial<Stands> = {}) {
  says = stands(more);
  const made = make();
  made.browser.start();
  await pass();
  ears.state({ on: true, tab: "t1" });
  made.browser.shown({ tab: "t1", width: 1280, height: 800 });
  return made.browser;
}
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  told = [];
  asked = [];
  works = false;
  slow = 0;
  there = true;
});
afterEach(() => jest.useRealTimers());

it("asks how it stands while it is looked at, and for its page as the phone takes it", async () => {
  says = stands();
  const { browser, line } = make();
  browser.start();
  browser.start();
  await pass(3100);
  expect(asked.map(({ path }) => path)).toEqual(Array(3).fill("/sessions/a%2Fb/browser"));
  expect(line.cast).toHaveBeenCalledTimes(1);
  expect(line.cast.mock.calls[0]!.slice(2)).toEqual([{ video: ["avc1.640033", "avc1.42e033"], sharp: 3 }]);
  expect(browser.now.get()).toMatchObject({ cast: "r-1", st: { tabs: [TAB] } });
  browser.stop();
  await pass(5000);
  expect(asked).toHaveLength(3);
  expect(cast.stop).toHaveBeenCalled();
  expect(browser.now.get()).toMatchObject({ cast: "", on: false, drawn: null });
});

it("presses as a mouse does, and counts presses near one another", async () => {
  const browser = await shown();
  expect(browser.tap({ x: 10, y: 20 })).toBe(true);
  expect(told.map(({ type, buttons, clickCount }) => [type, buttons, clickCount])).toEqual([["mouseMoved", undefined, undefined], ["mousePressed", 1, 1], ["mouseReleased", undefined, 1]]);
  browser.tap({ x: 18, y: 26 });
  expect(told.at(-1)).toMatchObject({ x: 18, y: 26, clickCount: 2, button: "left" });
  browser.tap({ x: 300, y: 26 });
  await pass(600);
  browser.tap({ x: 300, y: 26 });
  expect(told.filter(({ type }) => type === "mousePressed").map(({ clickCount }) => clickCount)).toEqual([1, 2, 1, 1]);
});

it("scrolls as often as the wheel turns, and loses none of the way", async () => {
  const browser = await shown();
  for (let i = 0; i < 6; i++) {
    browser.scroll({ x: 0, y: 10.4 }, { x: 5, y: i });
    await pass(10);
  }
  await pass(50);
  const turns = told.filter(({ type }) => type === "mouseWheel");
  expect(turns.length).toBeLessThan(5);
  expect(turns.reduce((sum, { deltaY }) => sum + deltaY, 0)).toBeGreaterThanOrEqual(60);
});

it("drags what is held, and lets it go wherever that ends", async () => {
  const browser = await shown();
  browser.drag({ x: 1, y: 1 });
  browser.press({ x: 10, y: 10 });
  browser.drag({ x: 60, y: 10 });
  browser.release();
  browser.release();
  expect(told.map(({ type, x }) => `${type} ${x}`)).toEqual(["mouseMoved 10", "mousePressed 10", "mouseMoved 60", "mouseReleased 60"]);
  browser.press({ x: 7, y: 7 });
  browser.stop();
  expect(told.at(-1)).toMatchObject({ type: "mouseReleased", x: 7 });
});

it("keeps the person's hands off a page an agent works on, until they take it", async () => {
  works = true;
  const browser = await shown({ tabs: [{ ...TAB, droveAt: Date.now() }], busy: { words: "Clicks Buy" } });
  expect(browser.tap({ x: 1, y: 1 })).toBe(false);
  browser.scroll({ x: 0, y: 50 }, { x: 1, y: 1 });
  browser.write([{ kind: "text", text: "x" }]);
  expect([told, browser.now.get().kept]).toEqual([[], 2]);
  expect(await browser.act({ act: "take" })).toBe("");
  expect(browser.tap({ x: 1, y: 1 })).toBe(true);
  // What this phone took goes back as it leaves, and nobody else's does.
  browser.stop();
  await pass();
  expect(asked.at(-1)!.ask!.body).toEqual({ act: "give", at: Date.now() });
  const other = await shown({ taken: true });
  asked = [];
  other.stop();
  await pass();
  expect(asked).toEqual([]);
});

it("gives back what it took though it left before it heard so, and never another's hold", async () => {
  const browser = await shown();
  slow = 900;
  void browser.act({ act: "take" });
  await pass(100);
  browser.stop();
  await pass(2000);
  expect(asked.map(({ ask }) => (ask?.body as any)?.act).filter(Boolean)).toEqual(["take", "give"]);
  // Taken elsewhere meanwhile: this phone's press took nothing.
  slow = 0;
  const late = await shown({ taken: true, takenAt: 5 });
  asked = [];
  await late.act({ act: "take" });
  late.stop();
  await pass();
  expect(asked.map(({ ask }) => (ask?.body as any)?.act)).toEqual(["take"]);
});

it("hears a computer that is slow to answer", async () => {
  slow = 4000;
  says = stands();
  const { browser } = make();
  browser.start();
  await pass(4100);
  expect(asked).toHaveLength(1);
  expect(browser.now.get().st).toMatchObject({ tabs: [TAB] });
  browser.stop();
});

it("says whether what was written left the phone", async () => {
  const browser = await shown();
  expect(browser.write([{ kind: "text", text: "a" }])).toBe(true);
  there = false;
  expect(browser.write([{ kind: "text", text: "b" }])).toBe(false);
  expect(browser.write([])).toBe(true);
});

it("presses nothing of a tab that is not the one drawn, nor before there is a page", async () => {
  says = stands();
  const { browser } = make();
  browser.start();
  await pass();
  expect(browser.tap({ x: 1, y: 1 })).toBe(false);
  ears.state({ on: true, tab: "t2" });
  browser.shown({ tab: "t2", width: 9, height: 9 });
  expect(browser.tap({ x: 1, y: 1 })).toBe(false);
  expect(told).toEqual([]);
});

it("hears what takes writing, that a press was refused, and that a video is no more", async () => {
  const browser = await shown();
  ears.field("email");
  ears.field("email");
  expect(browser.now.get().field).toEqual({ kind: "email", n: 2 });
  asked = [];
  ears.refused("The agent uses it");
  await pass();
  expect([browser.now.get().kept, asked.length]).toEqual([1, 1]);
  browser.lost("cut");
  browser.lost("broke");
  expect(cast.again.mock.calls).toEqual([[undefined], [[]]]);
  ears.state({ on: false, tab: null, why: "No page is open" });
  expect(browser.now.get()).toMatchObject({ on: false, off: "No page is open" });
});

it("says why something was not done, and what it last heard stays", async () => {
  const browser = await shown();
  says = new Refused("no tab t9 in this chat", 409);
  expect(await browser.act({ act: "select", tab: "t9" })).toBe("no tab t9 in this chat");
  await pass();
  expect(browser.now.get()).toMatchObject({ why: "no tab t9 in this chat", st: { tabs: [TAB] } });
});

it("draws pictures by itself where the phone has no view for them", async () => {
  says = stands();
  const { browser, line } = make({ draws: false });
  browser.start();
  expect((line.cast.mock.calls[0] as any)[2].video).toEqual([]);
  ears.frame({ tab: "t1", seq: 1, data: "AAAA", width: 1280, height: 800 });
  expect(browser.now.get()).toMatchObject({ picture: "data:image/jpeg;base64,AAAA", drawn: { tab: "t1", width: 1280 } });
});

it("asks nothing for a phone that may only look", async () => {
  says = stands();
  const { browser, line } = make({ scope: "view" });
  browser.start();
  await pass(3000);
  expect([asked, line.cast.mock.calls]).toEqual([[], []]);
  expect(browser.now.get().why).toMatch(/view-only/);
  expect(browser.tap({ x: 1, y: 1 })).toBe(false);
});
