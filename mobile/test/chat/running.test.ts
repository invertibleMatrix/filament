// A turn that runs, followed to its end: whatever is cut on the way, and whoever looks away, the end is the same.
import v8 from "node:v8";
import vm from "node:vm";
import type { Row } from "../../src/chat/rows";
import { createLaying } from "../../src/chat/lay";
import { createGauge } from "../../src/chat/gauge";
import { createRunning } from "../../src/chat/running";
import { random, RUN, runs, turnOf, type Did } from "./run";
import { call, KEY, said, settle, type Event } from "./there";

beforeEach(() => { jest.useFakeTimers({ now: 1_800_000_600_000 }); });
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

type Made = ReturnType<typeof runs>;
const rows = (made: Made) => made.chat.rows.get();
const mine = (made: Made) => rows(made).filter((row) => row.turn.n === 4);
const lines = (made: Made) => mine(made).map(said);
const coming = (made: Made) => rows(made).find((row): row is Extract<Row, { kind: "coming" }> => row.kind === "coming");
async function opened(did: readonly Did[] = []) {
  const made = runs();
  for (const one of did) made.does(one);
  made.chats.show(KEY);
  await settle();
  return made;
}
/** The turn plays to its end, a word or a step every few moments; `now` is told of each. */
async function plays(made: Made, did: readonly Did[], now: (i: number) => void = () => {}) {
  for (const [i, one] of did.entries()) {
    now(i);
    made.does(one);
    if (i % 4 === 0) await settle(40);
  }
  made.ends();
  await settle(12_000);
}

describe("a turn that runs", () => {
  it("says that its agent compacts, for as long as it does", async () => {
    const made = await opened();
    made.does({ type: "round-start", round: 1 });
    made.does({ type: "compacting", round: 1, own: true, by: "Claude Code" });
    await settle(200);
    expect(made.chat.now.get().live).toMatchObject({ state: "Claude Code is compacting its own context…" });
    made.does({ type: "compaction", round: 1, own: true, trigger: "auto", before: 100_000, after: 20_000 });
    await settle(200);
    expect(made.chat.now.get().live).toMatchObject({ state: "" });
  });
  it("is shown as it goes: its steps, what is written now, and what it does", async () => {
    const made = await opened();
    expect(lines(made)).toEqual(["mine: Go on"]);
    expect(made.chat.now.get().live).toMatchObject({ asks: false, state: "" });
    made.does({ type: "round-start", round: 1 });
    made.does({ word: "thinking", text: "Where is it" });
    await settle(200);
    expect(lines(made)).toEqual(["mine: Go on", "fold: The work so far", "  coming: thinking, Where is it"]);
    made.does({ word: "text", text: "I will read" });
    made.does({ word: "text", text: " it." });
    made.does("stop");
    const [start, end] = call("a", "Bash", { subject: "npm test" });
    made.does({ round: 1, type: "turn-state", to: "acting", why: "1 tool call" });
    made.does({ round: 1, ...start! });
    await settle(200);
    expect(lines(made)).toEqual(["mine: Go on", "fold: The work so far · 1 tool call", "  thought: Where is it", "text: I will read it.", "  call: a running"]);
    expect(made.chat.now.get().live!.state).toBe("running 1 tool call");
    made.does({ round: 1, ...end! });
    made.does({ round: 2, type: "turn-state", to: "planning" });
    made.does({ type: "round-start", round: 2 });
    made.does({ word: "text", text: "It is" });
    await settle(200);
    expect(lines(made)).toEqual(["mine: Go on", "fold: The work so far · 1 tool call", "  thought: Where is it", "  text: I will read it.", "  call: a done", "coming: text, It is"]);
    // Folded by the person, it says what goes on in it.
    made.chat.turn(`${RUN}|fold`);
    expect(lines(made)).toEqual(["mine: Go on", "fold: The work so far · thinking", "coming: text, It is"]);
  });

  it("adds the words that come to what is written now, and lays no row again for them", async () => {
    const made = await opened([{ type: "round-start", round: 1 }, { word: "text", text: "One" }]);
    const before = rows(made);
    const { now } = coming(made)!.coming;
    const heard: string[] = [];
    now.subscribe(() => heard.push(now.get().words));
    for (let i = 0; i < 50; i++) {
      made.does({ word: "text", text: ` ${i}` });
      await settle(10);
    }
    await settle(200);
    expect(rows(made)).toBe(before);
    expect(heard.at(-1)).toBe(`One ${Array.from({ length: 50 }, (_, i) => i).join(" ")}`);
    // Ten times a second at most.
    expect(heard.length).toBeLessThanOrEqual(8);
  });

  it("ends as its chat's record has it, with nothing read again and nothing moved", async () => {
    const did = turnOf(6, 3);
    const made = await opened();
    let last: Row[] = [];
    await plays(made, did, (i) => { if (i === did.length - 1) last = mine(made); });
    const keys = (some: readonly Row[]) => some.filter((row) => row.step || row.kind === "fold" || row.kind === "mine" || row.kind === "text" || row.kind === "coming").map((row) => row.key);
    expect(made.chat.now.get().turns.at(-1)!.status).toBe("done");
    expect(keys(mine(made))).toEqual(keys(last));
    made.chat.near(made.chat.now.get().turns);
    await settle();
    expect(made.took(new RegExp(`/work|${RUN}/events`))).toEqual([]);
    expect(made.chat.now.get().live).toBeNull();
    // Read anew, as one who comes later reads it, it says the same.
    const later = runs();
    Object.assign(later.has, { turns: made.has.turns, rest: {} });
    Object.assign(later.answers, made.answers);
    later.chats.show(KEY);
    await settle();
    later.chat.near(later.chat.now.get().turns);
    await settle();
    for (const row of mine(later)) if (row.kind === "fold") later.chat.turn(row.key);
    await settle();
    for (const row of mine(made)) if (row.kind === "fold" && !row.open) made.chat.turn(row.key);
    expect(lines(made)).toEqual(lines(later));
  });

  it("keeps the names of its rows as the chat goes on after it", async () => {
    const made = await opened();
    await plays(made, turnOf(3, 5));
    const keys = mine(made).map((row) => row.key);
    made.has.turns = [...made.has.turns, { n: 5, turnId: 5, user: { role: "user", content: [{ type: "text", text: "And now?" }] }, final: { role: "assistant", content: [{ type: "text", text: "Yes." }] }, requestIds: ["r5"], startedAt: 1, endedAt: 2, workCount: 0, tally: null }];
    made.moved(9);
    await settle();
    expect(rows(made).at(-1)!.turn.n).toBe(5);
    expect(mine(made).map((row) => row.key)).toEqual(keys);
  });

  it("folds the work of the turn before as the next one begins, unless the person opened it", async () => {
    const made = await opened();
    await plays(made, turnOf(3, 5));
    const fold = `${RUN}|fold`;
    expect(made.chat.unfolded.get()).toMatchObject({ mine: false });
    expect(made.chat.unfolded.get().keys.has(fold)).toBe(true);
    const next = { n: 5, turnId: 5, user: { role: "user", content: [] }, open: true, requestIds: ["r5"], startedAt: 1 };
    made.has.turns = [...made.has.turns, next];
    made.has.rest = { live: { window: "harness", requestId: "r5", startedAt: 1 } };
    made.moved(9);
    await settle();
    expect([...made.chat.unfolded.get().keys]).toEqual(["r5|fold"]);
  });

  it("waits for a run that has no name yet, and for one its machine does not hold yet", async () => {
    const made = runs();
    const { live } = made.has.rest as any;
    made.has.rest = { live: { ...live, requestId: null, phase: { kind: "agent", step: "starting", agent: "Claude Code" } } };
    made.holds(false);
    made.chats.show(KEY);
    await settle();
    expect(made.chat.now.get().live).toMatchObject({ state: "starting Claude Code" });
    made.has.rest = { live };
    await settle(2600);
    expect(made.asked).toHaveLength(1);
    made.holds(true);
    made.does({ type: "round-start", round: 1 });
    made.does({ word: "text", text: "Here" });
    await settle(5200);
    expect(lines(made)).toEqual(["mine: Go on", "coming: text, Here"]);
    made.does("stop");
    made.does({ type: "run-end", status: "done" });
    made.ends();
    await settle();
    expect(lines(made)).toEqual(["mine: Go on", "text: Here", "foot: Claude Opus 5.6"]);
  });

  it("goes on at the record's word where the record is slower than the run", async () => {
    const made = await opened([{ type: "round-start", round: 1 }, { word: "text", text: "Here" }]);
    const { turns, rest } = made.has;
    made.does("stop");
    made.does({ type: "run-end", status: "done" });
    made.ends();
    const after = made.has.turns;
    Object.assign(made.has, { turns, rest });
    await settle(1500);
    expect(lines(made)).toEqual(["mine: Go on", "text: Here"]);
    expect(made.chat.now.get().live).not.toBeNull();
    Object.assign(made.has, { turns: after, rest: {} });
    await settle(2500);
    expect(lines(made)).toEqual(["mine: Go on", "text: Here", "foot: Claude Opus 5.6"]);
  });

  it("leaves a turn that another program runs to its own word", async () => {
    const made = runs();
    made.has.rest = { live: { window: "claude-code", requestId: RUN, startedAt: 1 } };
    made.chats.show(KEY);
    await settle();
    expect([made.asked, made.chat.now.get().live]).toEqual([[], null]);
  });
});

describe("a turn that has run for long as its chat is opened", () => {
  it("shows its words at once, and its steps together once they are here", async () => {
    const did = turnOf(1200, 7).slice(0, -20);
    const made = runs();
    for (const one of did) made.does(one);
    let answer = (_: unknown) => {};
    const pages = made.answers[`/api/runs/${RUN}/events`] as (path: string) => { events: unknown[] };
    made.answers[`/api/runs/${RUN}/events`] = (path: string) => new Promise((done) => { answer = () => done(pages(path)); });
    made.chats.show(KEY);
    await settle();
    expect(made.log.length).toBeGreaterThan(5000);
    expect(made.chat.now.get().live).toMatchObject({ state: "loading what it did so far" });
    expect(lines(made).some((line) => line.includes("text: Round"))).toBe(true);
    expect(lines(made).some((line) => line.includes("call:"))).toBe(false);
    answer(null);
    await settle();
    expect(lines(made).some((line) => line.includes("call:"))).toBe(false);
    // Nor as the chat is read again meanwhile.
    made.moved(9);
    await settle();
    expect(lines(made).some((line) => line.includes("call:"))).toBe(false);
    for (let i = 0; i < 3; i++) {
      answer(null);
      await settle();
    }
    expect(mine(made).flatMap((row) => (row.kind === "call" ? [row.call.id] : row.kind === "group" ? row.calls.map((one) => one.id) : []))).toEqual(made.log.filter((one) => one.type === "tool-start").map((one) => one.id));
    // By pages, not by thirty thousand frames: then from where they ended.
    expect(made.took(/since=\d+/)).toEqual(["since=0", "since=5000", ...(made.log.length > 10_000 ? ["since=10000"] : []), ...(made.log.length > 15_000 ? ["since=15000"] : [])]);
    expect(made.asked).toEqual([{ run: RUN, since: 0 }, { run: RUN, since: made.log.length }]);
  });
});

describe("however it ends", () => {
  /** A round that says its number and calls something. */
  const round = (n: number, many = 1): Did[] => [
    { type: "round-start", round: n }, { word: "text", text: `Round ${n}` }, "stop",
    ...Array.from({ length: many }, (_, i) => call(`c${n}.${i}`, "Bash")).flat().map((event) => ({ round: n, ...event })),
  ];
  const roundsIn = (made: Made) => lines(made).flatMap((line) => /text: (Round \d+)$/.exec(line)?.[1] ?? []);
  const upTo = (n: number, from = 1) => Array.from({ length: n - from + 1 }, (_, i) => `Round ${from + i}`);
  const does = (made: Made, did: readonly Did[]) => { for (const one of did) made.does(one); };
  /** All of the work that is folded, unfolded and read. */
  async function unfolded(made: Made) {
    made.chat.near(made.chat.now.get().turns);
    await settle();
    for (const row of mine(made)) if (row.kind === "fold" && !row.open) made.chat.turn(row.key);
    for (const row of mine(made)) if (row.kind === "reading") made.chat.words(row.turn);
    await settle();
  }

  it("shows the steps of the turn after a long one as they come", async () => {
    const made = await opened([1, 2, 3, 4, 5].flatMap((n) => round(n, 40)));
    does(made, [{ type: "run-end", status: "done" }]);
    made.ends();
    await settle(3000);
    made.begins("r5");
    await settle(900);
    does(made, [{ type: "round-start", round: 1 }, { round: 1, ...call("z", "Bash")[0]! }]);
    await settle(200);
    expect(rows(made).map(said).slice(-3)).toEqual(["mine: Go on", "fold: The work so far · 1 tool call", "  call: z running"]);
    expect(made.chat.now.get().live!.state).not.toContain("loading");
  });

  it.each([
    ["while the person was away", async (made: Made) => {
      made.chats.show("");
      does(made, [4, 5, 6, 7, 8].flatMap((n) => round(n)));
      made.ends("error");
      await settle(5000);
      made.chats.show(KEY);
    }, 8],
    ["while the line was cut", async (made: Made) => {
      made.cut();
      does(made, [4, 5].flatMap((n) => round(n)));
      made.ends("error");
    }, 5],
    ["before the person's eyes", async (made: Made) => { made.ends("error"); }, 3],
  ] as const)("has every word of a turn that failed %s", async (_, fails, last) => {
    const made = await opened([1, 2, 3].flatMap((n) => round(n)));
    await fails(made);
    await settle(12_000);
    await unfolded(made);
    expect(made.chat.now.get().turns.at(-1)!.status).toBe("error");
    expect(roundsIn(made)).toEqual(upTo(last));
    expect(lines(made).filter((line) => line.includes("call:"))).toHaveLength(last);
  });

  it("goes on under what a turn did before it was tried again, and has all of it at the end", async () => {
    const made = await opened([1, 2].flatMap((n) => round(n)));
    made.ends("error");
    await settle(3000);
    made.begins("r4b", true);
    await settle(3000);
    for (const row of mine(made)) if (row.kind === "reading") made.chat.words(row.turn);
    await settle();
    expect(lines(made)).toEqual(["mine: Go on", "fold: The work so far", "  text: Round 1", "  call: c1.0 done", "text: Round 2", "  call: c2.0 done"]);
    does(made, [{ type: "round-start", round: 3 }, { word: "text", text: "Round 3" }, "stop", ...call("d", "Bash").map((event) => ({ round: 3, ...event })), { type: "round-start", round: 4 }, { word: "text", text: "Round 4" }]);
    await settle(200);
    expect(lines(made)).toEqual(["mine: Go on", "fold: The work so far · 1 tool call", "  text: Round 1", "  call: c1.0 done", "  text: Round 2", "  call: c2.0 done", "  text: Round 3", "  call: d done", "coming: text, Round 4"]);
    expect(new Set(rows(made).map((row) => row.key)).size).toBe(rows(made).length);
    made.does("stop");
    made.ends();
    await settle(12_000);
    await unfolded(made);
    expect(roundsIn(made)).toEqual(upTo(4));
  });

  it.each([
    ["on a line of Filament's own", (made: Made) => {
      does(made, [{ type: "notice", kind: "stopped", text: "Filament: stopped." }, { word: "text", text: "Filament: stopped." }, "stop"]);
      made.ends();
    }, []],
    ["with nothing said", (made: Made) => { made.ends("done", "(Filament: the agent finished without saying anything)"); }, ["text: (Filament: the agent finished without saying anything)"]],
  ] as const)("moves no row of a turn that ends %s", async (_, ends, more) => {
    const made = await opened([1, 2].flatMap((n) => round(n)));
    if (!more.length) does(made, [{ type: "round-start", round: 3 }, { word: "text", text: "Round 3" }, "stop"]);
    ends(made);
    const texts = () => mine(made).filter((row) => row.kind === "text").map((row) => `${row.key} ${said(row).trim()}`);
    // As it stood as its last word came, before its chat said how it ended.
    const before = texts();
    made.took(/./);
    await settle(12_000);
    expect(before.length).toBeGreaterThan(1);
    expect(made.chat.now.get().turns.at(-1)!.status).toBe("done");
    expect(texts().slice(0, before.length)).toEqual(before);
    expect(texts().slice(before.length).map((line) => line.slice(line.indexOf(" ") + 1))).toEqual(more);
    expect(made.took(/\/work/)).toEqual([]);
  });

  it("reads how it ended again where that did not get through", async () => {
    const made = await opened(round(1));
    const lost = () => { delete made.answers["/api/sessions/c/transcript"]; return new Error("The line broke"); };
    made.answers["/api/sessions/c/transcript"] = lost;
    made.ends("error");
    await settle(6000);
    expect(made.chat.now.get().live).toBeNull();
    // Nor is it asked for on and on once nobody looks.
    const later = await opened(round(1));
    const { turns, rest } = later.has;
    later.ends();
    Object.assign(later.has, { turns, rest, slow: 300 });
    later.took(/./);
    while (!later.took(/transcript/).length) await settle(50);
    later.chats.show("");
    await settle(1000);
    later.took(/./);
    await settle(20_000);
    expect(later.took(/transcript/)).toEqual([]);
  });
});

it("reads the log of a long turn in smaller parts where they do not get through", async () => {
  const made = runs();
  for (const one of turnOf(300, 7).slice(0, -20)) made.does(one);
  const pages = made.answers[`/api/runs/${RUN}/events`] as (path: string) => unknown;
  made.answers[`/api/runs/${RUN}/events`] = (path: string) => (Number(/limit=(\d+)/.exec(path)![1]) > 700 ? new Error("It took too long") : pages(path));
  made.chats.show(KEY);
  await settle(20_000);
  expect(mine(made).filter((row) => row.kind === "call" || row.kind === "group").length).toBeGreaterThan(100);
  expect(made.chat.now.get().live!.state).not.toContain("loading");
});

describe("a step", () => {
  it("says of a round that is past what is known of it by now", async () => {
    const made = await opened();
    const notes = () => lines(made).filter((line) => line.startsWith("  note: ")).map((line) => line.slice(8));
    const tells = async (round: number, ...events: Event[]) => {
      for (const event of events) made.does({ round, ...event });
      await settle(200);
      return notes();
    };
    const [start, end] = call("w", "agent");
    await tells(1, { type: "round-start" }, start!, { type: "subagent-start", parent: "w", agentId: "sa_9", description: "Read the docs", background: true }, end!);
    const arrival = "(check) Agent “Read the docs” reported";
    expect(await tells(2, { type: "round-start" }, { type: "subagent-arrival", agentId: "sa_9", description: "Read the docs", status: "done" })).toEqual([`${arrival} — the main agent reads it at its next step`]);
    await tells(3, { type: "round-start" }, ...call("b", "Bash"));
    expect(await tells(3, { type: "subagent-report", agentId: "sa_9", kind: "report" })).toEqual([`${arrival} — the main agent read it before round 4`]);
    expect((await tells(3, { type: "subagent-report", agentId: "sa_9", kind: "report" }))[1]).toContain("report joined the conversation here");
    expect((await tells(1, { type: "subagent-end", parent: "w", agentId: "sa_9", ok: false, status: "failed", error: "It lost its line" }))[1]).toBe("(x) Agent “Read the docs” failed — its error joined the conversation here");
  });

  /** What a run can tell besides its calls, some of it of a round that is long past. */
  const others = (n: number, roll: () => number): Event[] => {
    const past = Math.max(1, n - Math.floor(roll() * 5));
    const agent = `sa_${Math.max(1, n - Math.floor(roll() * 5))}`;
    const some: Event[][] = [
      [{ type: "plan", items: [{ text: `Step ${n}`, status: "doing" }] }], [{ type: "graph", graph: { tasks: [] } }], [{ type: "hook", on: "PreToolUse", tool: "Bash", command: "check.sh", verdict: "allow", exit: 0, ms: 12 }], [{ type: "vetoed", tasks: 2 }],
      [{ type: "subagent-start", parent: `c${n}.0`, agentId: `sa_${n}`, description: `Look ${n}` }, { type: "subagent-tool-start", parent: `c${n}.0`, id: `in${n}`, name: "Read" }],
      [{ type: "subagent-tool-end", parent: `c${past}.0`, id: `in${past}`, name: "Read", ok: true, round: past }], [{ type: "subagent-end", parent: `c${past}.0`, agentId: `sa_${past}`, ok: roll() < 0.5, status: "failed", error: "It lost its line", round: past }],
      [{ type: "subagent-dispatch", agentId: agent, description: "Look" }], [{ type: "subagent-arrival", agentId: agent, description: "Look", status: "done" }], [{ type: "subagent-report", agentId: agent, kind: roll() < 0.5 ? "notice" : "report" }], [{ type: "subagent-detached", agentId: agent }],
      [{ type: "envelope-sealed", envelope: n, agentId: agent, sender: "sub-agent", subject: "All is well", description: "Look" }], [{ type: "envelope-opened", envelope: past, by: "tool", agentId: agent, description: "Look" }], [{ type: "envelope-reminder", envelopes: [past] }],
      [{ type: "tool-end", id: `c${past}.0`, name: "Bash", ok: false, preview: "Late", round: past }], [{ type: "tool-output", id: `c${past}.0`, text: "late\n", round: past }], [{ type: "tool-errors", id: `c${past}.0`, lsp: { errors: 1 }, round: past }],
      [{ type: "compacting" }], [{ type: "compaction", trigger: "auto", before: 100_000, after: 20_000 }], [{ type: "compaction", own: true, trigger: "auto", before: 100_000, after: 20_000 }], [{ type: "switched", changed: ["model"], model: "claude-opus-5-6", words: "Opus 5.6 from here" }],
      [{ type: "steer", id: `k${n}`, kind: "note", text: `Note ${n}`, at: n, round: 0 }], [{ type: "steer", id: `l${n}`, kind: "note", text: `Now ${n}`, at: n, round: 0 }, { type: "steer-read", ids: [`l${n}`] }], [{ type: "steer-read", ids: [`k${past}`] }], [{ type: "steer-edit", id: `k${past}`, text: "Another" }], [{ type: "steer-drop", ids: [`k${past}`] }],
      [{ type: "instructions-told", files: [{ file: "AGENTS.md", as: "the project's", text: "Be brief" }] }], [{ type: "shell-exit", shells: [{ id: "b1", command: "npm run dev", code: 1 }] }], [{ type: "notice", kind: "stopped", text: "Filament: stopped." }],
      [{ type: "visual-writing", id: `v${n}`, title: "a_drawing", chars: 10 }], [{ type: "visual", id: `v${past}`, title: "a_drawing" }], [{ type: "artifact", id: `p${n}`, title: "A page", v: 1 }], [{ type: "ask", id: `q${n}`, waits: true, call: `c${n}.0`, form: {} }], [{ type: "ask-end", id: `q${past}`, call: `c${past}.0`, words: ["Yes"], round: past }],
      [{ type: "snapshot" }], [{ type: "turn-state", to: "acting", why: "sub-agent reports", woke: true }], [{ type: "agent-notice", title: "A server is down" }], [{ type: "place", place: "H:/there" }], [{ type: "something-new" }],
    ];
    return some[Math.floor(roll() * some.length)]!;
  };
  it.each([["model's", false, 12, [1, 2, 3, 4, 5, 6]], ["coding agent's", true, 12, [7, 8, 9, 10, 11, 12]], ["long", true, 110, [13]]] as const)("of a %s turn is laid as the whole turn would be", async (_, agent, rounds, seeds) => {
    for (const seed of seeds) {
      const roll = random(seed);
      const made = await opened([{ type: "run-start", kind: agent ? "coding-agent" : "agent", meta: { agent: "Codex" } }]);
      const whole = (some: readonly Row[]) => some.map((row) => [row.key, row.step, said(row), JSON.stringify(row, (name, value) => (name === "turn" ? value.n : value instanceof Map ? [...value] : value))]);
      for (const [i, one] of turnOf(rounds, seed).slice(1, -20).entries()) {
        made.does(one);
        const n = typeof one === "object" && "type" in one && one.type === "tool-end" ? Number(one.round) : 0;
        if (n && roll() < 0.8) for (let many = 0; many < 3; many++) for (const other of others(n, roll)) made.does({ round: n, ...other });
        if (roll() < 0.6 || (rounds > 50 && i < 700)) continue;
        await settle(200);
        const some = mine(made).filter((row) => "open" in row);
        if (some.length && roll() < 0.4) made.chat.turn(some[Math.floor(roll() * some.length)]!.key);
        expect(whole(rows(made))).toEqual(whole(createLaying(made.chat.now, made.chat.unfolded)()));
      }
      made.over();
    }
  });
});

describe("cut off", () => {
  /** What stands of the turn just before its end, and after it. */
  async function told(seed: number, cuts: ((made: Made, i: number, roll: () => number) => void) | null) {
    const did = turnOf(4, seed % 10);
    const roll = random(seed);
    const made = await opened();
    // An end to its cuts, so that what is told before the last word is told of a line that stands.
    const stands = did.length - 2;
    for (const [i, one] of did.entries()) {
      if (i < stands) cuts?.(made, i, roll);
      made.does(one);
      if (i % 4 === 0) await settle(40);
      if (i === stands) {
        made.cutAfter(Infinity);
        made.chats.show(KEY);
        await settle(12_000);
      }
    }
    const before = mine(made).map((row) => `${row.key} ${said(row)}`);
    made.ends();
    await settle(12_000);
    const after = mine(made).map((row) => `${row.key} ${said(row)}`);
    const rounds = [...made.chat.now.get().turns.at(-1)!.aligned.byRound.values()].map((cell: any) => [cell.round, cell.blocksBefore, cell.order, [...cell.tools.values()].map(({ id, state, live, preview }: any) => [id, state, live, preview])]);
    made.over();
    return { before, after, rounds, status: made.chat.now.get().turns.at(-1)!.status };
  }
  const uncut = new Map<number, Awaited<ReturnType<typeof told>>>();
  it.each(Array.from({ length: 20 }, (_, i) => i))("at random, the end is the one of a turn that never was (%i)", async (part) => {
    for (let seed = part * 10; seed < part * 10 + 10; seed++) {
      if (!uncut.has(seed % 10)) uncut.set(seed % 10, await told(seed % 10, null));
      const whole = uncut.get(seed % 10)!;
      expect(whole.status).toBe("done");
      const cut = await told(seed, (made, _i, roll) => {
        const what = roll();
        if (what < 0.06) made.cut();
        else if (what < 0.16) made.cutAfter(1 + Math.floor(roll() * 12));
        else if (what < 0.2) made.chats.show("");
        else if (what < 0.32) made.chats.show(KEY);
      });
      expect(cut).toEqual(whole);
    }
  });
});

it("holds no more after an hour than what its calls did", () => {
  jest.useRealTimers();
  v8.setFlagsFromString("--expose-gc");
  const gc = vm.runInNewContext("gc") as () => void;
  let ears = {} as { frame: (data: object) => void };
  const running = createRunning({ gauge: createGauge(), at: () => ({ follow: (_run, _o, to) => { ears = to; return () => {}; } }), lives: async () => ({ live: null }), ask: async () => ({}), drawn: () => {}, reread: () => {}, began: () => {} });
  const open: any = { turnId: 1, status: "open", requestIds: [RUN], blocks: [], past: true };
  running.meet([open], { requestId: RUN, startedAt: 1 });
  running.back();
  ears.frame({ type: "hello", run: { events: 0 } });
  let n = 0;
  let blocks = 0;
  const event = (one: object) => ears.frame({ n: ++n, ts: n, round: 1, ...one });
  const minutes = (many: number) => {
    for (let i = 0; i < many * 6; i++) {
      const [start, end] = call(`c${n}`, "Bash");
      event(start!);
      for (let k = 0; k < 50; k++) event({ type: "tool-output", id: start!.id, text: `${n} ${"output ".repeat(40)}\n` });
      event(end!);
      for (let k = 0; k < 100; k++) ears.frame({ type: "words", piece: { block: blocks, type: "text", text: "word " } });
      blocks++;
      ears.frame({ type: "words", end: true });
    }
    gc();
    return process.memoryUsage().heapUsed;
  };
  const first = minutes(10);
  const last = minutes(50);
  expect(n).toBeGreaterThan(18_000);
  // The six thousand events a call's output came in are gone; its last lines, its words and its row are what is left.
  expect((last - first) / (50 * 6)).toBeLessThan(16_000);
  running.leave();
});
