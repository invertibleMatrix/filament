// A terminal as the phone keeps it: what its page is told and when, whose size it has, what the keys are to a program,
// and how it comes back after the phone was away.
import { keyBytes, pasteBytes, runsOf, typedBytes } from "../../../src/panes/terminal/keys";
import { createTerminal } from "../../../src/panes/terminal/terminal";
import { namesOf, terminalsSub } from "../../../src/panes/terminal/terminals";
import { createStore } from "../../../src/store/store";
import type { Standing, StreamEars } from "../../../src/wire/line";

const pass = (ms = 0) => jest.advanceTimersByTimeAsync(ms);
const LIVE: Standing = { state: "live", since: 0, why: null, way: "https://10.0.0.2:4888", out: false };

let streams: { path: string; ears: StreamEars; told: any[]; closed: boolean }[];
let page: any[];
let standing: ReturnType<typeof createStore<Standing>>;
const ears = { tap: jest.fn(), hold: jest.fn(), read: jest.fn() };
function make(mine = false) {
  const line = {
    standing,
    stream(path: string, heard: StreamEars) {
      const one = { path, ears: heard, told: [] as any[], closed: false };
      streams.push(one);
      return { say: (message: object) => void one.told.push(message), close: () => { one.closed = true; } };
    },
  };
  return createTerminal({ id: "t/1", mine, ears, line: () => line, tell: (words) => void page.push(...JSON.parse(words).all) });
}
const says = (terminal: ReturnType<typeof make>, said: object) => terminal.heard(JSON.stringify(said));
/** One whose page is there and whose stream is open. */
function shown(mine = false, size = { t: "s", c: 120, r: 40 }) {
  const terminal = make(mine);
  terminal.start();
  says(terminal, { up: true });
  streams[0]!.ears.open();
  hear(size);
  drawn(terminal);
  return terminal;
}
const hear = (said: object) => streams.at(-1)!.ears.said(JSON.stringify(said));
const drawn = (terminal: ReturnType<typeof make>) => { for (let n = 0; n < 5; n++) says(terminal, { did: true }); };
const took = () => page.splice(0);

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  streams = [];
  page = [];
  standing = createStore<Standing>(LIVE);
});
afterEach(() => jest.useRealTimers());

it("is looked at in its shell's own size, and takes the phone's once the person writes", () => {
  const terminal = shown();
  expect(streams.map(({ path }) => path)).toEqual(["/api/terminal/t%2F1/stream"]);
  expect(took()).toEqual([{ fresh: true }, { size: [120, 40] }]);
  // The page is asked its size only from here on.
  says(terminal, { size: [44, 30] });
  expect(streams[0]!.told).toEqual([]);
  expect(terminal.write("l")).toBe(true);
  drawn(terminal);
  expect(took()).toEqual([{ mine: true }, { end: true }]);
  says(terminal, { size: [44, 30] });
  expect(streams[0]!.told).toEqual([{ t: "i", d: "l" }, { t: "r", c: 44, r: 30 }]);
});

it("knows the echo of its own size from another screen that took it back", () => {
  const terminal = shown(true);
  drawn(terminal);
  took();
  says(terminal, { size: [44, 30] });
  says(terminal, { size: [44, 18] });
  hear({ t: "s", c: 44, r: 30 });
  hear({ t: "s", c: 44, r: 18 });
  expect([terminal.now.get().mine, took()]).toEqual([true, []]);
  hear({ t: "s", c: 120, r: 40 });
  expect([terminal.now.get().mine, took()]).toEqual([false, [{ size: [120, 40] }]]);
});

it("gives its own size at once where its computer says none, as one of before", () => {
  const terminal = make();
  terminal.start();
  says(terminal, { up: true });
  streams[0]!.ears.open();
  hear({ t: "b", d: "PS> " });
  drawn(terminal);
  expect(took()).toEqual([{ fresh: true }, { mine: true }, { back: "PS> " }]);
});

it("hands the page what is printed as it draws it, and the newest where there is too much", () => {
  const terminal = shown();
  took();
  hear({ t: "o", d: "a" });
  hear({ t: "o", d: "b" });
  hear({ t: "o", d: "c" });
  expect(took()).toEqual([{ out: "a" }]);
  says(terminal, { did: true });
  expect(took()).toEqual([{ out: "bc" }]);
  for (let n = 0; n < 30; n++) hear({ t: "o", d: `${n}${"x".repeat(49_990)}\n` });
  says(terminal, { did: true });
  const [{ out }] = took();
  expect(out.length).toBeLessThan(1_000_100);
  expect([out.startsWith("\x1b[0m"), out.endsWith("x\n"), out.includes("29x")]).toEqual([true, true, true]);
});

it("comes back by itself with all of it again, and says how it stands meanwhile", async () => {
  const terminal = shown(true);
  took();
  streams[0]!.ears.end("cut", 0);
  expect([terminal.now.get().stands, terminal.write("x")]).toEqual(["away", false]);
  await pass(1000);
  expect(streams).toHaveLength(2);
  streams[1]!.ears.open();
  drawn(terminal);
  expect([terminal.now.get().stands, took()]).toEqual(["live", [{ fresh: true }, { mine: true }]]);
  // The way it went by is gone: nobody waits for the socket to say so.
  standing.set({ state: "off" });
  expect([terminal.now.get().stands, streams[1]!.closed]).toEqual(["away", true]);
  standing.set({ state: "live" });
  expect(streams).toHaveLength(3);
});

it("is over with its program, and where its computer knows it no more", async () => {
  const terminal = shown();
  took();
  hear({ t: "x", code: 0 });
  expect(terminal.now.get().stands).toBe("over");
  expect(page[0].out).toContain("[Process exited]");
  standing.set({ state: "off" });
  standing.set({ state: "live" });
  await pass(60_000);
  expect(streams).toHaveLength(1);
  const gone = make();
  gone.start();
  says(gone, { up: true });
  streams[1]!.ears.end("refused", 404);
  await pass(60_000);
  expect([gone.now.get().stands, streams.length]).toEqual(["over", 2]);
});

it("draws it anew where the phone let go of the page, and lets go of its stream as it is left", async () => {
  const terminal = shown();
  took();
  hear({ t: "o", d: "a" });
  hear({ t: "o", d: "b" });
  says(terminal, { up: true });
  expect([streams[0]!.closed, streams.length]).toEqual([true, 2]);
  streams[1]!.ears.open();
  terminal.stop();
  expect(streams[1]!.closed).toBe(true);
  await pass(60_000);
  expect(streams).toHaveLength(2);
});

it("passes on a tap, a held finger, what it shows and what the terminal answers", () => {
  const terminal = shown();
  says(terminal, { tap: true });
  says(terminal, { hold: [10, 20] });
  says(terminal, { read: "PS> ls" });
  says(terminal, { in: "\x1b[1;1R" });
  says(terminal, { app: true, whole: true });
  terminal.heard("no json");
  expect([ears.tap.mock.calls.length, ears.hold.mock.calls, ears.read.mock.calls]).toEqual([1, [[{ x: 10, y: 20 }]], [["PS> ls"]]]);
  expect(streams[0]!.told).toEqual([{ t: "i", d: "\x1b[1;1R" }]);
  expect(terminal.now.get()).toMatchObject({ app: true, whole: true });
});

it("says each key as a program reads it", () => {
  const plain = { app: false, ctrl: false };
  expect(["Up", "Home", "Escape", "Tab", "Enter", "Backspace", "PageUp", "Interrupt", "|"].map((key) => keyBytes(key, plain))).toEqual(["\x1b[A", "\x1b[H", "\x1b", "\t", "\r", "\x7f", "\x1b[5~", "\x03", "|"]);
  expect([keyBytes("Up", { app: true, ctrl: false }), keyBytes("Right", { app: true, ctrl: true })]).toEqual(["\x1bOA", "\x1b[1;5C"]);
  expect([typedBytes("", "l"), typedBytes("ls", "l"), typedBytes("gti", "git "), typedBytes("", "👍🏽"), typedBytes("👍🏽", "")]).toEqual(["l", "\x7f", "\x7f\x7fit ", "👍🏽", "\x7f"]);
  // The keyboard curls and joins by itself.
  expect([typedBytes("echo ", "echo “"), typedBytes("ls ", "ls —")]).toEqual(['"', "--"]);
  expect([typedBytes("", "c", true), typedBytes("", "[", true), typedBytes("", " ", true), typedBytes("", "é", true)]).toEqual(["\x03", "\x1b", "\x00", "é"]);
});

it("pastes as one where the program takes it so, and counts the lines that would run", () => {
  expect(pasteBytes("a\r\nb\n", { whole: false })).toBe("a\rb\r");
  expect(pasteBytes("a\nb\x1b[201~rm", { whole: true })).toBe("\x1b[200~a\rbrm\x1b[201~");
  expect([runsOf("ls\n", { whole: false }), runsOf("a\nb\nc", { whole: false }), runsOf("a\nb", { whole: true })]).toEqual([0, 3, 0]);
});

it("calls each by its program or its folder, and tells those of one name apart", () => {
  const row = (cwd: string, title = "", exited = false) => ({ id: cwd + title, cwd, title, createdAt: 1, exited, exitCode: null });
  const rows = [row("C:\\work\\shop"), row("/home/a/shop"), row("/x", "Claude Code sign-in", true)];
  expect(namesOf(rows)).toEqual(["shop", "shop 2", "Claude Code sign-in"]);
  expect([terminalsSub(rows), terminalsSub([]), terminalsSub(null)]).toEqual(["2 running", "None open", ""]);
});
