import { createLine, type News } from "../../src/wire/line";
import { PC, played, reply } from "./machine";

const [LAN, TAIL] = PC.origins as [string, string];
/** Lets what is under way settle, then the clock go on. */
const pass = async (ms = 0) => { await jest.advanceTimersByTimeAsync(ms); };

let now: ReturnType<typeof played>;
let line: ReturnType<typeof createLine>;
let touchedAt = 0;
const make = (machine = PC) => {
  line = createLine(now.transport, machine, "phone", () => touchedAt);
  line.known(machine);
  return line;
};
const state = () => line.standing.get().state;

beforeEach(() => {
  jest.useFakeTimers();
  touchedAt = Date.now();
  now = played();
});
afterEach(() => {
  line.close();
  jest.useRealTimers();
});

describe("which way", () => {
  it("goes by the first that answers, a slow one losing to the next, and starts there the next time", async () => {
    now.play.ways = { [LAN]: "silent" };
    make();
    await pass(300);
    expect([state(), now.play.trying()]).toEqual(["joining", [LAN]]);
    await pass(200);
    expect(line.standing.get()).toMatchObject({ state: "live", way: TAIL });
    expect(now.play.trying()).toEqual([]);
    now.play.cut();
    await pass();
    expect(line.standing.get()).toMatchObject({ state: "live", way: TAIL });
  });

  it("tries the next at once where nobody answers, then again and again, later each time", async () => {
    now.play.ways = { [LAN]: "nobody", [TAIL]: "nobody" };
    const connect = jest.spyOn(now.transport, "connect");
    make();
    await pass();
    expect(connect.mock.calls.map((call) => call[2])).toEqual([LAN, TAIL]);
    expect(line.standing.get()).toMatchObject({ state: "off", why: "unreachable" });
    await pass(1_300);
    expect(connect).toHaveBeenCalledTimes(4);
    connect.mockClear();
    await pass(10 * 60_000);
    // Half a minute between two tries, give or take.
    expect(connect.mock.calls.length / 2).toBeGreaterThan(14);
    expect(connect.mock.calls.length / 2).toBeLessThan(34);
    now.play.ways = {};
    line.wake();
    await pass();
    expect(state()).toBe("live");
  });

  it("asks a short question by the way it has, then by the others where nothing had left the phone", async () => {
    make();
    await pass();
    await line.request("/api/state");
    expect(now.play.asked.at(-1)).toMatchObject({ origin: LAN, path: "/api/state", headers: { "x-filament-tab": "phone" } });
    now.play.ways = { [LAN]: "nobody" };
    await line.request("/api/state", { method: "POST", body: "{}" });
    expect(now.play.asked.at(-1)).toMatchObject({ origin: TAIL, method: "POST" });
    now.play.ways = {};
    const asked = now.play.asked.length;
    now.play.answer = () => Promise.reject(Object.assign(new Error(), { code: "late" }));
    await expect(line.request("/api/state", { method: "POST" })).rejects.toMatchObject({ code: "late" });
    expect(now.play.asked.length).toBe(asked + 1);
  });
});

describe("where an artifact is shown from", () => {
  let at: Record<string, string | null>;
  const states = () => now.play.asked.filter(({ path }) => path === "/api/state").map(({ origin }) => origin);
  beforeEach(async () => {
    at = { [LAN]: "https://10.0.0.2:4889/{name}/", [TAIL]: "https://pc.tail.ts.net:4889/{name}/" };
    now.play.answer = ({ origin }) => reply({ artifacts: at[origin] && { page: at[origin] } });
    make();
    await pass();
  });

  it("is what its machine says on the way the phone has, asked once", async () => {
    expect(await line.page("plan")).toEqual({ url: "https://10.0.0.2:4889/plan/~pass/", status: 302 });
    expect(await line.page("plan", 2)).toEqual({ url: "https://10.0.0.2:4889/plan/_filament/v/2/~pass/", status: 302 });
    expect(states()).toEqual([LAN]);
  });

  it("is asked anew once nothing answers there, and sought on the other way", async () => {
    await line.page("plan");
    now.play.shows = (page) => page.startsWith("https://10.") ? Promise.reject(Object.assign(new Error(), { code: "unreachable" })) : Promise.resolve({ url: page, status: 302 });
    expect(await line.page("plan")).toEqual({ url: "https://pc.tail.ts.net:4889/plan/", status: 302 });
    now.play.shows = async (page) => ({ url: page, status: 302 });
    await line.page("plan");
    expect(states()).toEqual([LAN, TAIL, LAN]);
  });

  it("is nowhere for a machine that shows none, and for one whose address no certificate holds", async () => {
    for (const page of [null, "http://{name}.art.localhost:4888/"]) {
      at[LAN] = page;
      expect(await line.page("plan")).toEqual({ url: null, status: 0 });
    }
    expect(now.play.pages).toEqual([]);
  });

  it("is never at another machine's, which may answer at one of its addresses", async () => {
    now.play.shows = (page) => page.startsWith("https://10.") ? Promise.reject(Object.assign(new Error(), { code: "trust" })) : Promise.resolve({ url: page, status: 302 });
    expect(await line.page("plan")).toMatchObject({ url: "https://pc.tail.ts.net:4889/plan/" });
    now.play.shows = () => Promise.reject(Object.assign(new Error(), { code: "trust" }));
    await expect(line.page("plan")).rejects.toMatchObject({ code: "trust" });
  });
});

describe("whether it is there", () => {
  it("asks after two missed beats, and comes back by itself where nothing answers", async () => {
    make();
    await pass();
    for (let i = 0; i < 4; i++) {
      await pass(15_000);
      now.play.say({ beat: true });
    }
    now.play.took("here");
    await pass(30_900);
    expect(now.play.took("here")).toEqual([]);
    now.play.deaf = true;
    await pass(200);
    expect(state()).toBe("live");
    await pass(2_500);
    // Given up and opened again in the same breath: it had held long.
    expect([state(), now.play.open().length, line.standing.get().since]).toEqual(["live", 1, Date.now() - 100]);
  });

  it("asked as the phone wakes, a live one stays and a dead one is opened again in 2.5 s", async () => {
    make();
    await pass(60_000);
    const [first] = now.play.open();
    line.wake();
    await pass(5_000);
    expect(now.play.open()).toEqual([first]);
    now.play.deaf = true;
    line.wake();
    await pass(2_400);
    expect(now.play.open()).toEqual([first]);
    await pass(200);
    expect(now.play.open()).toHaveLength(1);
    expect(now.play.open()).not.toEqual([first]);
  });

  it("one that ends as soon as it opens is not opened without end", async () => {
    make();
    const connect = jest.spyOn(now.transport, "connect");
    for (let i = 0; i < 200; i++) {
      now.play.cut();
      await pass(100);
    }
    expect(connect.mock.calls.length).toBeLessThan(8);
  });
});

describe("whether the phone is let in", () => {
  it("only the machine's own word ends it, and pairing again begins it anew", async () => {
    now.play.ways = { [LAN]: { refuses: 403 }, [TAIL]: { refuses: 403 } };
    now.play.answer = () => reply({ error: "host not allowed" }, 403);
    make();
    await pass(60_000);
    expect(line.standing.get()).toMatchObject({ out: false, why: "refused" });
    expect(now.play.asked.at(-1)!.path).toBe("/api/remote/me");
    now.play.answer = () => reply({ error: "pair this device" }, 403, { "x-filament-stranger": "1" });
    await pass(60_000);
    expect(line.standing.get()).toMatchObject({ out: true, state: "off" });
    const connect = jest.spyOn(now.transport, "connect");
    line.wake();
    await pass(600_000);
    expect(connect).not.toHaveBeenCalled();
    now.play.ways = {};
    line.known({ ...PC, device: "d2" });
    await pass();
    expect(line.standing.get()).toMatchObject({ out: false, state: "live" });
  });

  it("without the token's key it does not try", async () => {
    const connect = jest.spyOn(now.transport, "connect");
    make({ ...PC, locked: true });
    await pass(60_000);
    expect(connect).not.toHaveBeenCalled();
    await expect(line.call("/api/x")).rejects.toMatchObject({ code: "unreachable" });
  });
});

/** The machine's side of what is followed: a run of ten events, and rows that move with each. */
function works() {
  const events = Array.from({ length: 10 }, (_, i) => ({ n: i + 1, type: "text" }));
  let version = 0;
  const rows = () => [{ id: "chat:a", n: version }];
  /** What is said now: each word may be the last that arrives. */
  let left = Infinity;
  const say = (words: object) => {
    now.play.say(words);
    if (--left) return;
    left = Infinity;
    now.play.cut();
  };
  now.play.hear = (message) => {
    const { key } = message;
    if (message.op === "here") return say({ key, here: true });
    if (message.op === "tab") return say({ key, tab: true });
    if (message.op === "feed") {
      const whole = message.since === null;
      say({ key, feed: { version: `v.${version}`, whole, rows: whole || message.since !== `v.${version}` ? rows() : [], gone: [] } });
      version++;
      return say({ key, feed: { version: `v.${version}`, whole: false, rows: rows(), gone: [] } });
    }
    if (message.op === "follow") {
      say({ key, data: { type: "hello" } });
      for (const event of events.filter(({ n }) => n > message.since)) say({ key, data: event });
      say({ key, data: { type: "ended", status: "done" } });
      return say({ key, end: true });
    }
    if (message.op === "ask") {
      say({ key, head: { status: 200, words: "OK", headers: {} } });
      say({ key, text: "one " });
      say({ key, text: "two" });
      return say({ key, end: true });
    }
  };
  return { cutAfter: (words: number) => (left = words), version: () => version };
}

describe("cut off after any word", () => {
  it.each(Array.from({ length: 24 }, (_, i) => i + 1))("after word %i each part goes on from where it stood", async (words) => {
    const there = works();
    there.cutAfter(words);
    make();
    const seen: number[] = [];
    const ends: (string | null)[] = [];
    line.follow("r1", { words: true }, { frame: (data) => { if (data.n) seen.push(data.n); }, end: (status) => ends.push(status) });
    const rows = new Map<string, any>();
    let at = "";
    line.feed(null, { none: () => ends.push("none"), news: (news: News) => {
      if (news.whole) rows.clear();
      for (const row of news.rows) rows.set(row.id, row);
      at = news.version;
    } });
    const answer = line.call("/api/sessions/a/turns", { body: "{}" }).then((said) => said.body, (e) => e.code);
    await pass(10_000);
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(ends).toEqual(["done"]);
    expect([rows.get("chat:a").n, at]).toEqual([there.version(), `v.${there.version()}`]);
    // A call is answered whole, or cut: never asked twice.
    expect(["one two", "cut", "unreachable"]).toContain(await answer);
    expect(now.play.took("ask").length).toBeLessThan(2);
  });

  it("asks again for what the machine could not read, and lets go of what it does not hold", async () => {
    make();
    await pass();
    const ends: any[] = [];
    now.play.hear = ({ op, key }) => { if (op === "follow" || op === "feed") now.play.say({ key, failed: "busy" }); };
    line.follow("r1", { since: 7 }, { frame() {}, end: (status) => ends.push(status) });
    line.feed("v.3", { news() {}, none: () => ends.push("none") });
    await pass(900);
    expect([now.play.took("follow").length, now.play.took("feed").length]).toEqual([1, 1]);
    now.play.hear = ({ op, key }) => { if (op === "follow" || op === "feed") now.play.say({ key, missing: true }); };
    await pass(200);
    expect([now.play.took("follow")[0], now.play.took("feed")[0]]).toMatchObject([{ since: 7 }, { since: "v.3" }]);
    expect(ends).toEqual([null, "none"]);
    now.play.cut();
    await pass();
    expect([state(), now.play.took("follow"), now.play.took("feed")]).toEqual(["live", [], []]);
  });

  it("a live browser is asked for again, and a click that finds no line is dropped", async () => {
    make();
    await pass();
    const frames: number[] = [];
    const cast = line.cast("a", { state() {}, frame: (frame) => frames.push(frame.seq), field() {}, refused() {} }, { video: [], sharp: 1 });
    await pass();
    const { key } = now.play.took("cast")[0];
    now.play.say({ key, frame: { seq: 1 } });
    now.play.ways = { [LAN]: "nobody", [TAIL]: "nobody" };
    now.play.cut();
    expect(cast.input({ kind: "press" })).toBe(false);
    now.play.ways = {};
    line.wake();
    await pass();
    expect(now.play.took("cast")).toHaveLength(1);
    expect(now.play.took("input")).toEqual([]);
    cast.stop();
    await pass();
    expect(now.play.took("stop")).toEqual([{ op: "stop", key }]);
  });
});

describe("a live browser", () => {
  it("is asked for as the phone takes it, says what was drawn and what takes writing, and begins again without a video", async () => {
    make();
    await pass();
    const fields: string[] = [];
    const cast = line.cast("a", { state() {}, frame() {}, field: (kind) => fields.push(kind), refused() {} }, { video: ["avc1.640033"], sharp: 3 });
    await pass();
    const { key } = now.play.took("cast")[0];
    expect(key).toBe(cast.key);
    expect(key).toMatch(/-[a-z0-9]{6,}$/);
    now.play.say({ key, field: "email" });
    now.play.say({ key, field: "" });
    cast.seen(12);
    cast.again([]);
    now.play.cut();
    await pass();
    expect(fields).toEqual(["email", ""]);
    expect(now.play.took("seen")).toEqual([{ op: "seen", key, seq: 12 }]);
    // What it is asked for as the line comes back is what it came to.
    const asked = now.play.took("cast");
    expect(asked.length).toBeGreaterThan(1);
    for (const one of asked) expect(one).toEqual({ op: "cast", key, chain: "a", video: [], sharp: 3, fields: true });
  });
});

describe("a call that answers over time", () => {
  it("hands its answer over as it comes, and stops when told", async () => {
    make();
    await pass();
    const pieces: string[] = [];
    const answer = line.call("/api/a", { body: "{}", headers: { "content-type": "application/json" } }, { text: (piece) => pieces.push(piece), head: (status) => pieces.push(String(status)) });
    await pass();
    const { key, ...asked } = now.play.took("ask")[0];
    expect(asked).toEqual({ op: "ask", method: "POST", path: "/api/a", headers: { "x-filament-tab": "phone", "content-type": "application/json" }, body: "{}" });
    now.play.say({ key, head: { status: 200, words: "OK", headers: {} } });
    now.play.say({ key, text: "a" });
    expect(pieces).toEqual(["200", "a"]);
    now.play.say({ key, end: true });
    expect(await answer).toEqual({ status: 200, headers: {}, body: "" });
    const stop = new AbortController();
    const other = line.call("/api/b", { signal: stop.signal });
    await pass();
    stop.abort();
    await expect(other).rejects.toMatchObject({ code: "cancelled" });
    expect(now.play.took("stop")).toHaveLength(1);
  });

  it("goes as a request of its own with files, and may be over with its answer's head", async () => {
    make();
    await pass();
    now.play.answer = () => reply("", 200);
    const carries = { "carried-a": "own:1.png" };
    const heads: number[] = [];
    await line.call("/api/a", { body: "{}", carries, head: true }, { head: (status) => heads.push(status) });
    expect(now.play.took("ask")).toEqual([]);
    expect(now.play.asked.at(-1)).toMatchObject({ path: "/api/a", body: "{}", carries, head: true, limit: 600_000 });
    await line.call("/api/a", { body: "{}", carries });
    expect(now.play.asked.at(-1)).toMatchObject({ carries, limit: 0 });
    expect(heads).toEqual([200]);
  });

  it("tells a call that may have arrived from one that never left", async () => {
    make();
    await pass();
    const cut = line.call("/api/a");
    await pass();
    now.play.cut();
    await expect(cut).rejects.toMatchObject({ code: "cut" });
    await pass();
    now.play.full = true;
    const unsaid = line.call("/api/a");
    await expect(unsaid).rejects.toMatchObject({ code: "unreachable" });
    now.play.full = false;
    now.play.ways = { [LAN]: "nobody", [TAIL]: "nobody" };
    now.play.cut();
    await pass();
    await expect(line.call("/api/a")).rejects.toMatchObject({ code: "unreachable" });
  });

  it("is not said to a machine silent for a while before it answers", async () => {
    make();
    await pass(25_000);
    now.play.took("here");
    now.play.deaf = true;
    const call = line.call("/api/a").catch((e) => e.code);
    await pass(1_000);
    now.play.deaf = false;
    now.play.hear = (message) => { if (message.op === "here") now.play.say({ key: message.key, here: true }); };
    expect(now.play.took("ask")).toEqual([]);
    await pass(2_000);
    expect(now.play.took("ask")).toHaveLength(1);
    now.play.cut();
    expect(await call).toBe("cut");
  });

  it("goes as a request where it is too large for the socket, or the socket carries none", async () => {
    make();
    await pass();
    now.play.answer = () => reply({ ok: true });
    const big = "x".repeat(9 * 1024 * 1024);
    expect((await line.call("/api/a", { body: big })).body).toBe('{"ok":true}');
    expect(now.play.asked.at(-1)).toMatchObject({ path: "/api/a", method: "POST", limit: 0 });
    now.play.say({ key: "here", here: false });
    await line.call("/api/b", { method: "PUT" });
    expect(now.play.asked.at(-1)).toMatchObject({ path: "/api/b", method: "PUT" });
    expect(now.play.took("ask")).toEqual([]);
  });
});

describe("what the person has before them", () => {
  const sights = () => now.play.took("ask").map((message) => JSON.parse(message.body));
  beforeEach(() => {
    const there = now.play.hear;
    now.play.hear = (message, say) => {
      there(message, say);
      if (message.op === "tab") say({ key: "tab", tab: true });
      if (message.op !== "ask") return;
      say({ key: message.key, head: { status: 200, words: "OK", headers: {} } });
      say({ key: message.key, text: JSON.stringify({ chainId: "a", you: true, writer: "phone", where: null }) });
      say({ key: message.key, end: true });
    };
  });

  it("is told with each chat, out of sight and back, and again on a new line", async () => {
    make();
    await pass();
    expect(sights()).toEqual([]);
    const said = line.show("a");
    await pass();
    expect(await said).toMatchObject({ you: true });
    expect(sights()).toEqual([{ chainId: "a", awayMs: 0 }]);
    await pass(3_000);
    void line.show("a", true);
    await pass();
    line.rest(true);
    await pass();
    line.rest(false);
    await pass();
    expect(sights()).toEqual([{ chainId: "a", take: true, awayMs: 3_000 }, { chainId: "a", peek: true, hidden: true, awayMs: 0 }, { chainId: "a", peek: true, awayMs: 3_000 }]);
    await pass(17_000);
    now.play.cut();
    await pass();
    expect(now.play.took("tab").length).toBe(2);
    expect(sights()).toEqual([{ chainId: "a", awayMs: 20_000 }]);
  });

  it("a phone that locked itself says for how long nobody had touched it", async () => {
    make();
    await pass();
    void line.show("a");
    await pass(24_000);
    line.rest(true);
    await pass();
    line.rest(false);
    await pass(6_000);
    line.rest(true);
    await pass();
    expect(sights().filter((said) => said.hidden).map((said) => said.awayMs)).toEqual([0, 30_000]);
  });

  it("a chat told of late says when the one before it was left", async () => {
    make();
    await pass();
    void line.show("a");
    await pass();
    const answers = now.play.hear;
    const held: any[] = [];
    now.play.hear = (message) => void held.push(message);
    void line.show("b");
    await pass(4_000);
    void line.show("c");
    await pass(1_000);
    now.play.hear = answers;
    for (const message of held) answers(message, now.play.say);
    await pass();
    expect(sights()).toEqual([{ chainId: "a", awayMs: 0 }, { chainId: "b", awayMs: 0, leftMs: 0 }, { chainId: "c", awayMs: 5_000, leftMs: 5_000 }]);
    void line.show(null);
    await pass();
    expect(sights()).toEqual([{ chainId: null, awayMs: 5_000, leftMs: 0 }]);
  });

  it("out of sight the line ends after a moment, but not under a call", async () => {
    make();
    await pass();
    void line.show("a");
    await pass();
    line.rest(true);
    await pass(9_000);
    expect(state()).toBe("live");
    await pass(2_000);
    expect(line.standing.get()).toMatchObject({ state: "off", why: null });
    await pass(120_000);
    expect(now.play.open()).toEqual([]);
    line.rest(false);
    await pass();
    expect(state()).toBe("live");
    const answers = now.play.hear;
    now.play.hear = (message, say) => { if (message.path !== "/api/turn") answers(message, say); };
    now.play.took("ask");
    const turn = line.call("/api/turn");
    await pass();
    const { key } = now.play.took("ask")[0];
    line.rest(true);
    await pass(14_000);
    expect(state()).toBe("live");
    now.play.say({ key, end: true });
    await turn;
    await pass(11_000);
    expect(state()).toBe("off");
  });

  it("a phone that only reads is no window of the person's", async () => {
    make({ ...PC, scope: "view" });
    await pass();
    expect(await line.show("a")).toBeNull();
    expect([now.play.took("tab"), sights()]).toEqual([[], []]);
  });
});
