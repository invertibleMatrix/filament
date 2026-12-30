import * as foot from "../../../src/ui/harness/lib/turn-foot.js";
import { Lost } from "../../src/wire/line";
import { call, KEY, logOf, Refusal, said, settle, there, turn } from "./there";

beforeEach(() => { jest.useFakeTimers({ now: 1_800_000_600_000 }); });
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const many = (n: number) => Array.from({ length: n }, (_, i) => turn(i + 1, { workCount: 0, tally: null }));
const numbers = (made: ReturnType<typeof there>) => made.chat.now.get().turns.map((one) => one.n);
const span = (made: ReturnType<typeof there>) => { const all = numbers(made); return [all[0], all.at(-1), all.length]; };

describe("a chat that is opened", () => {
  it("shows what the phone kept of it before its machine answers, and keeps the newest turns after", async () => {
    const first = there({ turns: many(40) });
    first.chats.show(KEY);
    await settle();
    first.chat.older();
    await settle();
    expect(span(first)).toEqual([9, 40, 32]);
    first.moved(2);
    await settle();
    expect(span(first)).toEqual([9, 40, 32]);
    const page = first.pages.at(-1) as { turns: { n: number }[]; earlier: number };
    expect([page.turns[0]!.n, page.turns.length, page.earlier]).toEqual([29, 12, 28]);

    const again = there({ turns: many(41), page: JSON.parse(JSON.stringify(page)) });
    again.standing.set({ state: "connecting" });
    again.chats.show(KEY);
    await settle();
    expect(span(again)).toEqual([29, 40, 12]);
    expect(again.asked).toEqual([]);
    again.standing.set({ state: "live" });
    await settle();
    expect(numbers(again).at(-1)).toBe(41);
    expect(again.chat.now.get().earlier).toBe(numbers(again)[0]! - 1);
  });

  it("reads older turns a page at a time, each once, to the first", async () => {
    const made = there({ turns: many(50) });
    made.chats.show(KEY);
    await settle();
    expect(span(made)).toEqual([39, 50, 12]);
    const held = made.chat.now.get().turns.at(-1);
    for (const [first, earlier] of [[19, 18], [1, 0]]) {
      made.chat.older();
      made.chat.older();
      await settle();
      expect(span(made)).toEqual([first, 50, 51 - first!]);
      expect(made.chat.now.get().earlier).toBe(earlier);
    }
    made.took(/./);
    made.chat.older();
    await settle();
    expect(made.asked).toEqual([]);
    expect(made.chat.now.get().turns.at(-1)).toBe(held);
  });

  it("says that an older page could not be read, and reads it as it is asked again", async () => {
    const made = there({ turns: many(20) });
    made.chats.show(KEY);
    await settle();
    made.answers["/api/sessions/c/transcript"] = new Lost("cut");
    made.chat.older();
    await settle();
    expect(made.chat.now.get().older).toBe("failed");
    expect(span(made)).toEqual([9, 20, 12]);
    delete made.answers["/api/sessions/c/transcript"];
    made.chat.older();
    await settle();
    expect(made.chat.now.get().older).toBe("");
    expect(span(made)).toEqual([1, 20, 20]);
  });

  it("says why it could not be read, and that its machine has it no more", async () => {
    const made = there();
    made.answers["/api/sessions/c/transcript"] = new Lost("cut");
    made.chats.show(KEY);
    await settle();
    expect(made.chat.now.get()).toMatchObject({ state: "reading", why: "The connection was lost" });
    delete made.answers["/api/sessions/c/transcript"];
    made.chat.again();
    await settle();
    expect(made.chat.now.get()).toMatchObject({ state: "there", why: "" });
    const gone = there();
    gone.answers["/api/sessions/c/transcript"] = undefined;
    gone.chats.show(KEY);
    await settle();
    expect(gone.chat.now.get().state).toBe("gone");
  });

  it("goes back five thousand turns to the first, and lays each once", async () => {
    const made = there({ turns: many(5000) });
    const laid = jest.spyOn(foot, "footSaid");
    made.chats.show(KEY);
    await settle();
    let pages = 0;
    for (; made.chat.now.get().earlier; pages++) {
      made.chat.older();
      await settle(0);
      made.chat.rows.get();
    }
    expect(pages).toBe(250);
    expect(span(made)).toEqual([1, 5000, 5000]);
    const rows = made.chat.rows.get();
    expect(rows).toHaveLength(15_000);
    // The first of a page is laid again as the one before it comes: what answers now is said against it.
    expect(laid.mock.calls.length).toBeLessThanOrEqual(5000 + pages);
    expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length);
  });
});

describe("the chat before the person", () => {
  it("is read again as its machine tells that it moved, once for many words, and only then", async () => {
    const made = there({ turns: many(3) });
    const transcripts = () => made.took(/transcript.*/);
    made.chats.show(KEY);
    await settle();
    expect(transcripts()).toHaveLength(1);
    // The step it is at moves none of its words.
    made.feeds.set(({ by }) => ({ by: { pc: { ...by.pc!, rows: { ...by.pc!.rows, "now:chat:c": { id: "now:chat:c", group: "works", fact: "step 1" } } } } }));
    await settle();
    transcripts();
    made.feeds.set(({ by }) => ({ by: { pc: { ...by.pc!, rows: { ...by.pc!.rows, "now:chat:c": { id: "now:chat:c", group: "works", fact: "step 2" } } } } }));
    await settle();
    expect(transcripts()).toEqual([]);
    for (const when of [2, 3, 4]) made.moved(when);
    await settle();
    expect(transcripts()).toEqual([expect.stringContaining("written=v.1")]);
    // Left, it waits; before the person again, it is read.
    made.chats.show("");
    made.moved(5);
    await settle();
    expect(transcripts()).toEqual([]);
    // Nor for something done in it whose answer came late.
    made.chat.again();
    await settle();
    expect(transcripts()).toEqual([]);
    made.chats.show(KEY);
    await settle();
    expect(transcripts()).toHaveLength(1);
  });

  it("keeps nothing of what ran in it, or was to come, for when its machine is away", async () => {
    const made = there({ rest: { compacting: { since: 1 }, agentTasks: [{ id: "t" }], commands: [{ id: "c" }], comeBack: { at: 1 }, idleWake: { at: 1 }, wakeAgain: { at: 1 }, windows: [] } });
    made.chats.show(KEY);
    await settle();
    expect(made.chat.now.get().rest.compacting).toBeTruthy();
    expect((made.pages.at(-1) as { rest: object }).rest).toEqual({ windows: [] });
  });

  it("is told to its machine once its words are there, and that it was left", async () => {
    const made = there();
    made.standing.set({ state: "connecting" });
    made.chats.show(KEY);
    await settle();
    expect(made.shown).toEqual([]);
    made.standing.set({ state: "live" });
    await settle();
    expect(made.shown).toEqual(["c"]);
    made.chats.show("");
    expect(made.shown).toEqual(["c", null]);
  });

  it("is held with three others, and those left longest ago go", async () => {
    const made = there();
    made.chats.show(KEY);
    const others = ["a", "b", "d"].map((id) => made.chats.at(`m:pc/chat:${id}`));
    expect(made.chats.at(KEY)).toBe(made.chat);
    made.chats.at("m:pc/chat:e");
    expect(made.chats.at("m:pc/chat:b")).toBe(others[1]);
    expect(made.chats.at("m:pc/chat:a")).not.toBe(others[0]);
    expect(made.chats.at(KEY)).toBe(made.chat);
    expect(made.chats.at("no key")).toBeNull();
  });
});

describe("what stands behind a turn", () => {
  const three = () => there({ turns: [1, 2, 3].map((n) => turn(n)), logs: { 1: logOf([[{ type: "round-text" }, ...call("a", "Bash")]]), 3: logOf([call("c", "Bash")]) }, works: { 1: [{ says: "I look.", calls: ["a"] }], 2: [{ says: "It is kept.", calls: ["b"] }], 3: [{ calls: ["c"] }] } });
  const open = async (made: ReturnType<typeof there>) => {
    made.chats.show(KEY);
    await settle();
    made.took(/./);
  };

  it("is read as the turn nears the screen, the newest first, and not again", async () => {
    const made = three();
    await open(made);
    made.chat.near(made.chat.now.get().turns.slice(1));
    await settle();
    expect(made.took(/runs\/r\d|turn=\d/).sort()).toEqual(["runs/r2", "runs/r3", "turn=2", "turn=3"]);
    made.chat.near(made.chat.now.get().turns);
    await settle();
    expect(made.took(/runs\/r\d|turn=\d/).sort()).toEqual(["runs/r1", "turn=1"]);
    made.moved(2);
    await settle();
    made.chat.near(made.chat.now.get().turns);
    await settle();
    expect(made.took(/runs\/r\d|turn=\d/)).toEqual([]);
  });

  it("is not read of a turn that was gone by before its turn came, nor once the chat is left", async () => {
    const made = there({ turns: many(12).map((one) => ({ ...one, tally: { calls: 1, legs: 1 } })) });
    await open(made);
    const all = made.chat.now.get().turns;
    const slow = new Promise((done) => setTimeout(done, 100));
    for (const n of [12, 11]) made.answers[`/api/runs/r${n}/`] = slow.then(() => ({ events: [] }));
    made.chat.near(all);
    made.chat.near(all.slice(0, 2));
    await settle();
    expect(made.took(/runs\/r\d+/).sort()).toEqual(["runs/r1", "runs/r11", "runs/r12", "runs/r2"]);
    made.chat.near(all.slice(0, 3));
    await settle();
    expect(made.took(/runs\/r\d+/)).toEqual(["runs/r3"]);
    made.chats.show("");
    made.chat.near([]);
    made.chats.show("");
    await settle();
    expect(made.took(/runs\/r\d+/)).toEqual([]);
  });

  it("holds through each reading of a turn that was cut off", async () => {
    const cut = turn(2, { open: true, final: null, cutOff: true });
    const made = there({ turns: [turn(1), cut], logs: { 1: logOf([call("a", "Bash")]), 2: logOf([call("b", "Bash")]) } });
    await open(made);
    made.chat.near(made.chat.now.get().turns);
    await settle();
    const rows = made.chat.rows.get().filter((row) => row.turn.n === 2).map(said);
    made.took(/./);
    made.moved(2);
    await settle();
    made.chat.near(made.chat.now.get().turns);
    await settle();
    expect(made.took(/runs\/r\d|turn=\d/)).toEqual([]);
    expect(made.chat.rows.get().filter((row) => row.turn.n === 2).map(said)).toEqual(rows);
  });

  it("names the files its calls changed as soon as its machine says that it keeps no change of them", async () => {
    const made = there({ logs: { 1: logOf([call("a", "Edit", { kind: "edit", subject: "a.ts" }).map((event) => ({ ...event, args: "a.ts" }))]) } });
    await open(made);
    made.answers["/api/memory/sessions/c/changes"] = new Promise((done) => setTimeout(done, 200)).then(() => ({ totals: { files: 0 }, files: [] }));
    made.chat.near(made.chat.now.get().turns);
    await settle(100);
    expect(made.chat.rows.get().some((row) => row.kind === "files")).toBe(false);
    await settle();
    expect(made.chat.rows.get().map(said)).toContain("files: 1 file changed");
  });

  it("is its work's words where the log is none this app can read, and says so where they are not either", async () => {
    const made = there({ logs: { 1: [null, 3] as never }, works: { 1: [{ says: "I look.", calls: ["a"] }] } });
    await open(made);
    made.chat.near(made.chat.now.get().turns);
    await settle();
    made.chat.turn("r1|fold");
    expect(made.chat.rows.get().map(said)).toContain("  text: I look.");
    const odd = there();
    odd.answers["/api/sessions/c/turns/1/work"] = { from: 0, next: null, work: [null] };
    await open(odd);
    odd.chat.turn("r1|fold");
    await settle();
    expect(odd.chat.rows.get().find((row) => row.kind === "reading")).toMatchObject({ said: { action: "Try again" } });
  });

  it("is asked for again after the line was lost, and not where the machine has it no more", async () => {
    const made = three();
    await open(made);
    made.answers["/api/runs/r3"] = new Lost("cut");
    made.chat.near(made.chat.now.get().turns.slice(1));
    await settle();
    made.took(/./);
    delete made.answers["/api/runs/r3"];
    made.chat.near(made.chat.now.get().turns.slice(1));
    await settle();
    expect(made.took(/runs\/r\d/)).toEqual(["runs/r3"]);
  });

  it("is what the chat's own record kept, where the run is there no more", async () => {
    const made = three();
    await open(made);
    made.chat.near(made.chat.now.get().turns.slice(1, 2));
    await settle();
    expect(made.took(/turns\/\d\/work/)).toEqual(["turns/2/work"]);
    made.chat.turn("r2|fold");
    expect(made.chat.rows.get().filter((row) => row.turn.n === 2).map(said)).toEqual(["mine: Ask 2", "fold: Worked for 30s · 1 tool call", "  text: It is kept.", expect.stringMatching(/^ {2}call: /), "text: Answer 2", "foot: Claude Opus 5.6"]);
  });

  it("is its work's words too as any part of the work is opened, once", async () => {
    const made = three();
    await open(made);
    made.chat.near(made.chat.now.get().turns.slice(0, 1));
    await settle();
    expect(made.took(/work/)).toEqual([]);
    made.chat.turn("r1|fold");
    expect(made.chat.rows.get().map(said)).toContain("  reading: Reading this turn's work…");
    await settle();
    expect(made.took(/turns\/\d\/work/)).toEqual(["turns/1/work"]);
    expect(made.chat.rows.get().map(said)).toEqual(expect.arrayContaining(["  text: I look.", "  call: a done"]));
    made.chat.turn("r1|fold");
    made.chat.turn("r1|fold");
    await settle();
    expect(made.took(/work/)).toEqual([]);
  });

  it("says that its words could not be read, and reads them as they are asked again", async () => {
    const made = three();
    await open(made);
    made.answers["/api/sessions/c/turns/1/work"] = new Lost("cut");
    made.chat.turn("r1|fold");
    await settle();
    const failed = made.chat.rows.get().find((row) => row.kind === "reading");
    expect(failed).toMatchObject({ said: { words: "This turn's work could not be read: the connection was lost", action: "Try again" } });
    delete made.answers["/api/sessions/c/turns/1/work"];
    made.chat.words(failed!.turn);
    await settle();
    expect(made.chat.rows.get().some((row) => row.kind === "reading")).toBe(false);
  });
});

describe("what stands behind a row", () => {
  it("is asked for once while it is held, three at a time, the newest first", async () => {
    const made = there();
    const { behind } = made.chat;
    let running = 0;
    let most = 0;
    const order: number[] = [];
    const slow = (n: number) => ({ key: `k${n}`, read: async () => {
      order.push(n);
      most = Math.max(most, ++running);
      await new Promise((done) => setTimeout(done, 10));
      running--;
      return { said: n, kept: true };
    } });
    const all = [1, 2, 3, 4, 5].map((n) => behind.want(slow(n)));
    void behind.want(slow(5));
    await settle();
    await Promise.all(all);
    expect(most).toBe(3);
    expect(order).toEqual([1, 2, 3, 5, 4]);
    expect(behind.get(slow(4))).toBe(4);
    await behind.want(slow(4));
    expect(order).toHaveLength(5);
  });

  it("is not read for a row that is gone before its turn came", async () => {
    const made = there();
    const { behind } = made.chat;
    const read = jest.fn(async () => ({ said: 1, kept: true }));
    const slow = (key: string) => ({ key, read: () => new Promise<{ said: number; kept: boolean }>((done) => setTimeout(done, 10, { said: 0, kept: true })) });
    for (const key of ["a", "b", "c"]) void behind.want(slow(key));
    const over = behind.want({ key: "d", read });
    behind.leave("d");
    await settle();
    await over;
    expect(read).not.toHaveBeenCalled();
    await behind.want({ key: "d", read });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("is a result's rest, unless its machine says that it kept none", async () => {
    const made = there();
    const { behind } = made.chat;
    const result = behind.result(turn(1) as never, "a");
    await behind.want(result);
    expect(behind.get(result)!.words).toBe("The rest is not in the turn's record: only its head was kept.");
    made.answers["/api/sessions/c/turns/1/calls/b/result"] = new Refusal(503);
    const busy = behind.result(turn(1) as never, "b");
    await behind.want(busy);
    expect(behind.get(busy)).toBeUndefined();
    made.answers["/api/sessions/c/turns/1/calls/b/result"] = { result: "All of it", chars: 9 };
    await behind.want(busy);
    expect(behind.get(busy)).toEqual({ text: "All of it", words: "" });
  });

  it("is asked for again where it may say another thing by now, or came to nothing", async () => {
    const made = there();
    const { behind } = made.chat;
    const [one] = [turn(1)] as never[];
    const lost = { key: "lost", read: jest.fn(async () => { throw new Lost("cut"); }) };
    for (const _ of [1, 2]) await behind.want(lost);
    expect(lost.read).toHaveBeenCalledTimes(2);
    expect(behind.get(lost)).toBeUndefined();
    made.answers["/api/sessions/c/turns/1/calls/a/result"] = { why: "later" };
    const result = behind.result(one!, "a");
    await behind.want(result);
    expect(behind.get(result)).toEqual({ text: "", words: "The rest is not in the turn's record yet." });
    made.answers["/api/sessions/c/turns/1/calls/a/result"] = { result: "x".repeat(50_000), chars: 90_000 };
    await behind.want(result);
    expect(behind.get(result)!.text).toHaveLength(40_000);
    expect(behind.get(result)!.words).toBe("The first 40,000 of 90,000 characters. The rest is on its computer.");
  });

  it("is an edit's change from its round, and from the call itself where the run says none", async () => {
    const made = there();
    const { behind } = made.chat;
    const one = { turnId: 1, n: 1, runId: "r1" } as never;
    const patch = "--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n-one\n+two\n+three\n";
    made.answers["/api/runs/r1/changes"] = { rounds: [] };
    made.answers["/api/sessions/c/turns/1/calls/a/change"] = { patch, added: 2, removed: 1 };
    const change = behind.change(one, "a", "a.ts", 2);
    await behind.want(change);
    expect(behind.get(change)).toMatchObject({ counts: [2, 1], patch });
    expect(made.took(/runs.*|calls.*/)).toEqual([expect.stringContaining("runs/r1/changes"), expect.stringContaining("runs/r1/changes"), "calls/a/change"]);
  });

  it("is a picture as a file of the phone's, or why there is none", async () => {
    const made = there();
    const { behind } = made.chat;
    made.answers["/api/runs/images/here"] = true;
    const here = behind.picture({ alt: "", ref: "here" });
    const gone = behind.picture({ alt: "", ref: "gone" });
    await Promise.all([behind.want(here), behind.want(gone)]);
    expect(behind.get(here)).toEqual({ uri: "file:////api/runs/images/here", why: "" });
    expect(behind.get(gone)).toEqual({ uri: "", why: "No longer kept" });
  });
});
