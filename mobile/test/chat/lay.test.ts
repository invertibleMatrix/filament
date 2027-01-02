import * as foot from "../../../src/ui/harness/lib/turn-foot.js";
import { call, KEY, logOf, said, settle, there, turn, type Event } from "./there";

beforeEach(() => { jest.useFakeTimers({ now: 1_800_000_600_000 }); });
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** The chat as it stands once its turns are near the screen, with every part of the work unfolded where `open`. */
async function laid(o: Parameters<typeof there>[0], open = true) {
  const made = there(o);
  made.chats.show(KEY);
  await settle();
  made.chat.near(made.chat.now.get().turns);
  await settle();
  const folds = made.chat.rows.get().filter((row) => row.kind === "fold");
  if (open) for (const { key } of folds) made.chat.turn(key);
  await settle();
  return { ...made, rows: made.chat.rows.get, lines: () => made.chat.rows.get().map(said) };
}
/** The one line it makes of the turn's log, among its work. */
const notesOf = async (...events: Event[]) => (await laid({ logs: { 1: logOf([[...call("a", "Bash"), ...events]]) } })).lines().filter((line) => line.startsWith("  note")).map((line) => line.slice(8));

it("stands everything a turn did where it happened", async () => {
  const rounds: Event[][] = [
    [{ type: "round-thinking" }, { type: "round-text" }, ...call("a", "Bash"), { type: "hook", on: "PreToolUse", tool: "Bash", command: "check.sh", verdict: "allow", exit: 0, ms: 12 }],
    [{ type: "round-text" }, ...call("b", "Edit", { kind: "edit", subject: "a.ts" }), { type: "compaction", trigger: "auto", before: 100_000, after: 20_000 }],
    [{ type: "steer", id: "s1", kind: "note", text: "And the claws", at: 1 }, { type: "steer-read", ids: ["s1"] }],
    [...call("c", "Bash"), { type: "artifact", id: "p1", name: "a-page", title: "A page", v: 1 }, { type: "visual", id: "v1", title: "a_drawing" }],
  ];
  const { lines } = await laid({
    logs: { 1: logOf(rounds) }, works: { 1: [{ thinks: "Hm.", says: "First.", calls: ["a"] }, { says: "Second.", calls: ["b"] }, { calls: ["c"] }] },
    changes: { 1: { totals: { files: 1, added: 2, removed: 1 }, files: [{ path: "a.ts", status: "modified", added: 2, removed: 1 }] } },
    turns: [turn(1, { answer: "It is in: see https://example.com/crab.", tally: { calls: 3, legs: 3 } })],
  });
  expect(lines()).toEqual([
    "mine: Ask 1",
    "fold: Worked · 2 tool calls",
    "  thought: Hm.",
    "  text: First.",
    "  call: a done",
    "  note: (anchor) hook PreToolUse(Bash): check.sh → allowed (exit 0, 12 ms)",
    "  text: Second.",
    "  call: b done",
    "  note: (foldVertical) Compacted at the line: the older rounds summarized into one, the newest kept whole",
    "  steer: And the claws | Conversation steered",
    "fold: Worked for 1m 16s · 1 tool call",
    "  call: c done",
    "piece: drawing a_drawing",
    "piece: page A page",
    "text: It is in: see https://example.com/crab.",
    "files: 1 file changed",
    "sites: https://example.com/crab",
    "foot: Claude Opus 5.6",
  ]);
});

it("stands a round's calls before what was said after them, where that round said nothing itself", async () => {
  const { lines } = await laid({ logs: { 1: logOf([[{ type: "round-thinking" }, ...call("a", "Bash")], [{ type: "round-text" }, ...call("b", "Edit", { kind: "edit", subject: "a.ts" })], call("c", "Bash")]) }, works: { 1: [{ thinks: "Hm.", calls: ["a"] }, { says: "Then that.", calls: ["b"] }, { calls: ["c"] }] } });
  expect(lines().filter((line) => line.startsWith("  "))).toEqual(["  thought: Hm.", "  call: a done", "  text: Then that.", "  group: b c"]);
});

it.each<[string, Event[], string[]]>([
  ["a hook that blocked", [{ type: "hook", on: "PreToolUse", tool: "Bash", command: "no.sh", verdict: "block", exit: 2, ms: 4 }], ["(anchor) hook PreToolUse(Bash): no.sh → blocked (exit 2, 4 ms)"]],
  ["an agent sent off", [{ type: "subagent-dispatch", agentId: "sa_1", description: "Look at the tests" }], ["(cornerUpRight) You sent Agent “Look at the tests” off"]],
  ["an agent back", [{ type: "subagent-arrival", agentId: "sa_1", description: "Look at the tests", status: "done", ms: 9000 }], ["(check) Agent “Look at the tests” reported — the main agent reads it at its next step · 9s"]],
  ["an agent back with nothing", [{ type: "subagent-arrival", agentId: "sa_1", description: "Look", status: "failed", error: "It lost its line" }], [expect.stringMatching(/^\(warning\) .*“Look”.*\[why: It lost its line\]$/) as unknown as string]],
  ["an agent back with an answer that waits for the person", [{ type: "subagent-arrival", agentId: "sa_1", description: "Look", status: "done", delivery: "held" }], ["(check) Agent “Look” reported — its report was kept for you"]],
  ["one put in the background", [{ type: "subagent-detached", agentId: "sa_1", report: true }], [expect.stringMatching(/^\(cornerDownRight\) You sent .* to the background/) as unknown as string]],
  ["what it read of an agent's changes", [{ type: "subagent-report", agentId: "sa_1", kind: "applied", description: "Look" }], ["(cornerDownRight) The main agent read here that you applied the changes of “Look”"]],
  ["a task that ended", [{ type: "subagent-report", agentId: "", kind: "task", task: "t1", state: "done", description: "Parse the file" }], ["(check) Task “Parse the file” is done"]],
  ["a shell that ended", [{ type: "shell-exit", shells: [{ id: "bg_1", command: "npm run dev", code: 1 }] }], ["(cornerDownRight) Background shell bg_1 (npm run dev) exited with code 1 — the agent heard of it here"]],
  ["a look at its agents", [{ type: "look", workers: [{ id: "sa_1", fromRound: 1, toRound: 3 }], tokens: 900 }], ["(eye) The agent looked at the agent on its task · ≈900 tokens [what it saw: sa_1 · rounds 1–3]"]],
  ["a sealed envelope", [{ type: "envelope-sealed", envelope: 1, agentId: "sa_2", description: "Read the docs", subject: "Three things" }], ["(mail) Envelope 1 from “Read the docs” Three things · Not opened in this run"]],
  ["an envelope from a chat", [{ type: "envelope-sealed", envelope: 1, agentId: "s7", via: "chat", description: "Arena", subject: "The stick" }], [expect.stringMatching(/The stick · Not opened in this run → \{"chat":"s7"\}$/) as unknown as string]],
  ["one opened later", [{ type: "envelope-opened", envelope: 9, agentId: "sa_3", description: "Read the code", by: "tool" }], ["(mailOpen) The agent opened envelope 9, from “Read the code”: its report joined the conversation here"]],
  ["a word on those sealed", [{ type: "envelope-reminder", envelopes: [1] }], ["(mail) Filament told the agent once that envelope 1 is still sealed, as its turn would end"]],
  ["a folder's instructions", [{ type: "instructions-told", files: [{ file: "src/AGENTS.md", as: "AGENTS.md", how: "read", text: "Use tabs." }] }], ["(fileText) Told the agent src/AGENTS.md, as it read AGENTS.md [what it was told: Use tabs.]"]],
  ["calls the person vetoed", [{ type: "vetoed", tasks: 2 }], ["(pencil) You vetoed 2 calls this round before any ran"]],
  ["a request it cannot explain", [{ type: "prompt-rewrite", event: "unexplained" }], ["Filament couldn’t explain a change. Please report this change."]],
])("says %s", async (_what, events, words) => {
  expect(await notesOf(...events)).toEqual(words);
});

it("says each row between turns, and one of a kind it does not know yet", async () => {
  const at = Date.UTC(2027, 0, 15);
  const launch = { n: 1, description: "Fix the parser", kind: "builder", model: "", where: "copy" };
  const { lines } = await laid({
    turns: [turn(1, { workCount: 0, tally: null }), turn(2, { workCount: 0, tally: null })],
    logs: {},
    bounds: [
      { type: "settings", beforeTurn: 2, changes: [{ path: "model.effort", from: "medium", to: "high" }] },
      { type: "compaction", id: "k1", afterTurn: 1, fromTurn: 1, toTurn: 1, kind: "plain", method: "summary", chars: 4200, text: "What came before." },
      { type: "moved", afterTurn: 1, from: "game", to: "game-fix", branch: "fix", files: 3 },
      { type: "machine", id: "m1", at, afterTurn: 1, from: "Main PC", to: "MacBook", left: ["node_modules"] },
      { type: "copied", afterTurn: 1, into: "game-fix", paths: [".env"], state: "done", ms: 1000, result: { copied: [".env"], skipped: [], failed: [], failedMore: 0, bytes: 20, files: 1, total: 20, cut: null } },
      { type: "team", id: "x1", event: "fired", afterTurn: 1 },
      { type: "side", at: 5, afterTurn: 1, turn: 1 },
      { type: "engine", afterTurn: 1 },
      { type: "letter", id: "lt_1", afterTurn: 2, at, way: "in", subject: "The stick", text: "It is yours.", words: true, with: { id: "arena", title: "Arena" } },
      { type: "threads", afterTurn: 2, at, mode: null, threads: [{ id: "s8", title: "Props" }] },
      { type: "held", id: "h1", afterTurn: 2, at, until: at, left: 0, turn: 2, onTimeout: "accept", why: "", launches: [launch], state: "waiting", by: null, answeredAt: null, started: [], failed: [] },
      { type: "of-tomorrow", afterTurn: 1 },
    ],
  }, false);
  expect(lines()).toEqual([
    "mine: Ask 1",
    "text: Answer 1",
    "foot: Claude Opus 5.6",
    "note: Something this app does not know yet happened here (of-tomorrow)",
    "note: (slidersHorizontal) Effort → High",
    expect.stringMatching(/^note: \(foldVertical\) .*4k chars \[summary: What came before\.\]$/),
    "note: (gitFork) Moved from game to game-fix (fix) · 3 files carried",
    expect.stringMatching(/^note: \(laptop\) Continued on MacBook, from Main PC · .*node_modules/),
    "note: (copy) Copied .env into game-fix · 20 bytes, 1 file, 1s",
    "note: (users) A team was sent on the side of this chat",
    "note: (layers) Its agent offered to run tasks side by side",
    "mine: Ask 2",
    "text: Answer 2",
    "foot: Claude Opus 5.6",
    "letter: From | Arena | The stick | It is yours.",
    "threads: Props",
    expect.stringMatching(/^note: \(bot\) Your agent asks to hand this to a sub-agent It waits for your answer \[what it asked: Fix the parser/),
  ]);
});

describe("messages sent while it worked", () => {
  const steer = (id: string, text: string, more: object = {}): Event => ({ type: "steer", id, kind: "note", text, at: 1, ...more });
  const read = (id: string): Event => ({ type: "steer-read", ids: [id] });
  const steers = (lines: string[]) => lines.filter((line) => /^ *steer/.test(line));

  it("keeps one its run never read, under the work", async () => {
    const { lines } = await laid({ turns: [turn(1, { stopped: true })], logs: { 1: logOf([[...call("a", "Bash"), steer("s1", "And the claws")]]) } }, false);
    expect(steers(lines())).toEqual([expect.stringMatching(/^steer: And the claws \| .*(before|not|never)/i)]);
    expect(lines().findIndex((line) => line.startsWith("steer"))).toBeLessThan(lines().findIndex((line) => line.startsWith("text")));
  });

  it("shows one of another agent's under the work that is folded, and in it once it is open", async () => {
    const { chat, lines } = await laid({ logs: { 1: logOf([[...call("a", "Bash")], [steer("s1", "Wait for the art", { from: "lead" }), read("s1"), ...call("b", "Edit", { kind: "edit", subject: "a.ts" })]]) } }, false);
    expect(steers(lines())).toEqual([expect.stringContaining("Wait for the art")]);
    expect(lines().filter((line) => line.startsWith("fold"))).toHaveLength(1);
    chat.turn("r1|fold");
    expect(steers(lines())).toEqual([expect.stringMatching(/^ {2}steer: .*Wait for the art/)]);
  });

  it("shows each of several once, whichever of the folds between them are open", async () => {
    const { chat, rows, lines } = await laid({ logs: { 1: logOf([[...call("a", "Bash"), steer("s1", "One"), read("s1")], [...call("b", "Bash"), steer("s2", "Two"), read("s2")], [...call("c", "Bash")]]) } }, false);
    const folds = rows().filter((row) => row.kind === "fold").map((row) => row.key);
    expect(folds).toEqual(["r1|fold", "r1|fold:1", "r1|fold:2"]);
    for (const which of [[], [0], [1], [0, 1], [2], [0, 2], [1, 2], [0, 1, 2]]) {
      for (const i of which) chat.turn(folds[i]!);
      expect({ which, steers: rows().filter((row) => row.kind === "steer").map((row) => `${row.key} ${row.step}`) }).toEqual({ which, steers: [`r1|steer:s1 ${which.includes(0) ? 1 : 0}`, `r1|steer:s2 ${which.includes(1) ? 1 : 0}`] });
      expect(lines().findIndex((line) => line.includes("One"))).toBeLessThan(lines().findIndex((line) => line.includes("Two")));
      for (const i of which) chat.turn(folds[i]!);
    }
  });
});

it("says that turns were taken back over the first of them that is here, and shows them on a press", async () => {
  const rewound = { line: "L1", from: 3, to: 20, by: "harness", what: "both" };
  const { chat, rows, lines } = await laid({ turns: Array.from({ length: 20 }, (_, i) => turn(i + 1, { workCount: 0, tally: null, ...(i > 1 ? { rewound } : {}) })) }, false);
  expect(lines()).toEqual(["note: (rotateCcw) You rewound turns 3–20 and their files"]);
  const [line] = rows();
  chat.older();
  await settle();
  expect(lines().at(-1)).toBe("note: (rotateCcw) You rewound turns 3–20 and their files");
  expect(rows().map((row) => row.kind)).toEqual(["mine", "text", "foot", "mine", "text", "foot", "note"]);
  expect(rows().at(-1)!.key).toBe(line!.key);
  chat.turn(line!.key);
  expect(rows().filter((row) => row.kind === "mine")).toHaveLength(20);
});

it("says what it cannot read, and leaves the rest of the chat as it is", async () => {
  const { footSaid } = foot;
  jest.spyOn(foot, "footSaid").mockImplementation((one) => { if (one.n === 2) throw new Error("odd"); return footSaid(one); });
  const { chat, lines } = await laid({
    turns: [turn(1, { workCount: 0, tally: null }), turn(2, { workCount: 0, tally: null }), turn(3)],
    logs: { 3: logOf([call("a", "Bash")]) }, works: { 3: [{ says: "I look.", calls: ["a"] }] },
    bounds: [{ type: "held", id: "h1", afterTurn: 1 }, { type: "threads", afterTurn: 1 }, { type: "of-tomorrow" }],
  }, false);
  expect(lines().slice(0, 5)).toEqual(["mine: Ask 1", "text: Answer 1", "foot: Claude Opus 5.6", "note: Something this app could not read happened here (held)", "note: Something this app does not know yet happened here (of-tomorrow)"]);
  const two = lines().slice(lines().indexOf("mine: Ask 2"), lines().indexOf("mine: Ask 3"));
  expect(two).toEqual(["mine: Ask 2", expect.stringMatching(/^note: \(warning\) Something in this turn/), "text: Answer 2"]);
  chat.turn("r3|fold");
  expect(lines()).toContain("  call: a done");
});

it("keeps the name of a row between turns, and what it opened to, as the next turn comes", async () => {
  const bounds = [
    { type: "compaction", id: "k1", afterTurn: 1, fromTurn: 1, toTurn: 1, kind: "plain", method: "summary", chars: 4200, text: "What came before." },
    { type: "team", id: "x1", event: "fired", afterTurn: 1 }, { type: "team", id: "x1", event: "finished", afterTurn: 1 },
    { type: "moved", afterTurn: 1, from: "game", to: "a" }, { type: "moved", afterTurn: 1, from: "a", to: "game" },
  ];
  const made = await laid({ turns: [turn(1)], bounds }, false);
  const notes = () => made.rows().filter((row) => row.kind === "note");
  const before = notes();
  expect(new Set(before.map((row) => row.key)).size).toBe(5);
  made.chat.turn(before[0]!.key);
  expect(notes()[0]).toMatchObject({ open: true });
  made.has.turns = [...made.has.turns, turn(2)];
  made.moved(2);
  await settle();
  expect(made.rows().at(-1)).toMatchObject({ turn: { n: 2 } });
  expect(notes().map((row) => row.key)).toEqual(before.map((row) => row.key));
  expect(notes()[0]).toMatchObject({ open: true });
});

it("keeps what its agent proposed where the run's log is there no more", async () => {
  const proposed = { id: "p", name: "mcp__filament__space", card: { kind: "other", title: "space" }, result: 'Watcher r3 "The tests" waits for your yes', resultChars: 40 };
  const made = there({ turns: [turn(1)], works: { 1: [{ calls: ["p"] }] } });
  made.answers["/api/sessions/c/turns/1/work"] = { n: 1, from: 0, next: null, total: 1, work: [{ role: "assistant", content: [{ type: "tool_use", id: "p", name: "mcp__filament__space", input: {} }], tools: [proposed] }] };
  made.chats.show(KEY);
  await settle();
  made.chat.near(made.chat.now.get().turns);
  await settle();
  made.chat.turn("r1|fold");
  expect(made.chat.rows.get().map(said)).toContain("  call: p done");
});

it("says that an agent failed whose error joined the conversation", async () => {
  const lines = await notesOf(
    { type: "tool-start", id: "w", name: "agent", card: { kind: "subagent", title: "agent" } }, { type: "subagent-start", parent: "w", agentId: "sa_9", description: "Read the docs", background: true },
    { type: "subagent-end", parent: "w", agentId: "sa_9", ok: false, status: "failed", error: "It lost its line" }, { type: "subagent-report", agentId: "sa_9", kind: "report", description: "Read the docs" },
  );
  expect(lines).toEqual(["(x) Agent “Read the docs” failed — its error joined the conversation here"]);
});

it("opens a turn with what began it, where that is not the person", async () => {
  const { lines } = await laid({
    logs: {},
    turns: [
      turn(1, { brief: { from: "s1" }, user: { role: "user", content: [{ type: "text", text: "Make the arena." }] } }),
      turn(2, { woke: true, deliveries: 1, shellExits: 1, user: { role: "user", content: [{ type: "text", text: "[Background shell bg_1 exited]" }, { type: "text", text: "[Filament: a background command has ended]" }] } }),
      turn(3, { open: true, final: null, run: false, facts: { error: "The provider said no", errorDetail: "429" } }),
      turn(4, { open: true, final: null, run: false, cutOff: true }),
      turn(5, { command: true, final: { role: "assistant", content: [{ type: "text", text: "Nothing to compact." }] }, run: false, workCount: 0, tally: null }),
    ],
    rest: { threads: { from: { id: "s1", title: "Mobile launch plan" } } },
  }, false);
  const of = (n: number) => lines().slice(lines().findIndex((line) => line.endsWith(`Ask ${n}`)));
  expect(lines()[0]).toMatch(/^brief: Mobile launch plan: /);
  expect(lines().some((line) => line.startsWith("capsule: ") && line.includes("bg_1"))).toBe(true);
  expect(of(3).slice(0, 4)).toEqual(expect.arrayContaining(["mine: Ask 3", "fault: The provider said no"]));
  expect(of(4).some((line) => line.startsWith("note: (scissors) "))).toBe(true);
  expect(of(5).some((line) => line === "text: Nothing to compact.")).toBe(true);
});

it("keeps what its log and its record both miss in the turn's own words", async () => {
  const { lines, chat, asked } = await laid({ works: { 1: [{ says: "I look.", calls: ["a", "b"] }] } });
  expect(asked.filter((path) => path.includes("/runs/"))).toHaveLength(1);
  expect(lines()).toEqual(["mine: Ask 1", expect.stringMatching(/^fold: Worked/), "  text: I look.", expect.stringMatching(/^ {2}group: /), "text: Answer 1", "foot: Claude Opus 5.6"]);
  chat.turn(chat.rows.get().find((row) => row.kind === "group")!.key);
  expect(lines().filter((line) => line.startsWith("    call: "))).toHaveLength(2);
});

it("makes a row of its own of each of six hundred calls, and none before their fold is open", async () => {
  const calls = Array.from({ length: 600 }, (_, i) => call(`c${i}`, "Bash", { subject: `run ${i}` }));
  const { chat, rows } = await laid({ logs: { 1: logOf([calls.flat()]) } }, false);
  const closed = rows();
  expect(closed.map((row) => row.kind)).toEqual(["mine", "fold", "text", "foot"]);
  chat.turn(closed[1]!.key);
  await settle();
  const group = rows().find((row) => row.kind === "group")!;
  expect(group).toMatchObject({ family: "terminal", open: false });
  chat.turn(group.key);
  const open = rows();
  expect(open.filter((row) => row.kind === "call")).toHaveLength(600);
  expect(new Set(open.map((row) => row.key)).size).toBe(open.length);
  // Every other row is the one it was: the list draws the new ones alone.
  for (const row of closed) if (row.kind !== "fold") expect(open).toContain(row);
});

it("keeps every row's key as its turn ends, and the rows of the turns before", async () => {
  const events = logOf([[...call("a", "Bash"), ...call("b", "Read", { kind: "read" })], [{ type: "steer", id: "s1", kind: "note", text: "And the claws", at: 1 }, { type: "steer-read", ids: ["s1"] }, ...call("c", "Bash")]]);
  const [one, two] = [turn(1), turn(2)];
  const made = await laid({ turns: [one, two, turn(3, { open: true, final: null, facts: null })], logs: { 1: events, 2: events, 3: events }, works: { 1: [{ says: "I look.", calls: ["a", "b"] }, { calls: ["c"] }] }, bounds: [{ type: "compaction", id: "k1", afterTurn: 2, fromTurn: 1, toTurn: 2, kind: "plain", method: "summary", chars: 4200, text: "Before." }] });
  const before = made.rows();
  made.has.turns = [one, two, turn(3)];
  made.moved(2);
  await settle();
  made.chat.near(made.chat.now.get().turns);
  await settle();
  const after = made.rows();
  for (const row of before) if (row.turn.n === 1) expect(after).toContain(row);
  const keys = after.map((row) => row.key);
  expect(new Set(keys).size).toBe(keys.length);
  for (const { key } of before) expect(keys).toContain(key);
});
