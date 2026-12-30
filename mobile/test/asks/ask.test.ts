/** @jest-environment node */
// Every kind of ask as the phone reads it, and its answers as the machine's own rules take them (src/adapters/agents/asks.js).
import { checkAnswer, fromCodexQuestion, fromCursorPlan, fromCursorQuestion, fromElicitation, fromGrokQuestion } from "../../../src/adapters/agents/asks.js";
import { answerOf, askOf, denied, firstPick, planAnswer, problemOf, type Ask, type Permission, type Plan, type Questions } from "../../src/asks/ask";
import { offerOf } from "../../src/asks/offer";
import { isOffer, rowOf, waitsOn, type Waits } from "../../src/asks/waiting";
import { isLong, longOf, readWhole } from "../../src/asks/whole";
import { headOf, subOf } from "../../src/asks/words";
import { sampleAsks } from "../../src/sample/asks";
import { feedOf } from "../chats/given";

const OPTIONS = [
  { id: "allow", label: "Allow" },
  { id: "deny", label: "Deny" },
];
const PERMIT = { id: "run1", kind: "permission", from: "chat", tool: "bash", question: "May I run this command?", command: "npm test", options: OPTIONS, words: true, at: 5 };
const QUESTION = {
  id: "run2",
  kind: "question",
  from: "chat",
  tool: "ask",
  question: "Which channel?",
  options: [
    { id: "1", label: "Testers (Recommended)", description: "No review." },
    { id: "2", label: "Closed track" },
  ],
  words: true,
  at: 6,
};
const read = (ask: object) => askOf("pc", { id: "ask:x", chain: "touch", ask });
/** A coding agent's ask, as its chat lists it (services/runs.js). */
const formed = (form: any, more: object = {}) => read({ id: "run.q1", kind: form.kind, from: "coding-agent", tool: "ask", question: form.title, options: [], words: false, at: 1, form, ...more })!;
const change = (file: string, more: object = {}) => ({ file, patch: "@@ -1 +1,2 @@\n one\n+two", added: 1, removed: 0, created: false, deleted: false, every: false, omitted: 0, ...more });
const all = sampleAsks("touch", 1_800_000_000_000).map((row): Waits => (row.id.startsWith("card:") ? offerOf("pc", row) : askOf("pc", row))!);

describe("a permission", () => {
  it("says its command, why it is asked, and takes a yes, a no, and a no with why", () => {
    expect(read({ ...PERMIT, judged: { reason: "It writes outside the folder" } })).toMatchObject({
      id: "run1",
      machine: "pc",
      chain: "touch",
      agent: null,
      kind: "permission",
      command: "npm test",
      says: "It writes outside the folder",
      words: true,
      always: false,
      rule: null,
      stuck: "",
      part: null,
      at: 5,
    });
  });

  it("shows each file it would change by what changes in it", () => {
    const one = read({ ...PERMIT, tool: "edit", command: undefined, judged: { changes: [change("src/a.js"), change("b.md", { created: true, omitted: 12 })], changesLeft: 3 } });
    expect(one).toMatchObject({
      command: "",
      changes: [
        { name: "a.js", dir: "src", tag: "", added: 1 },
        { name: "b.md", tag: "New file", more: expect.stringMatching(/12/) },
      ],
      more: expect.stringMatching(/3/),
    });
  });

  it("says where a yes to it once is a yes from then on", () => {
    const once = read({ ...PERMIT, from: "coding-agent", form: { judged: { always: true, only: ["always"] } } });
    expect(once).toMatchObject({ kind: "permission", always: true });
  });

  it("offers for later what the machine would keep, each of it whole", () => {
    const rule = (judged: object) => (read({ ...PERMIT, judged }) as any).rule;
    expect(rule({ offer: { tool: "bash", shape: "npm test *", itemId: null } })).toEqual({ project: true, kept: ["npm test *"], body: { tool: "bash", shape: "npm test *" }, item: "" });
    expect(rule({ offer: { tool: "write", shape: "*.txt", itemId: 41 } })).toMatchObject({ kept: ["Write *.txt files"], item: "41" });
    expect(rule({ offer: { tool: "edit", shape: "(no extension)", itemId: null } })).toMatchObject({ kept: ["Edit files without an extension"] });
    expect(rule({ keeps: { commands: ["git push", "npm test"] } })).toMatchObject({ project: false, kept: ["git push", "npm test"], body: { keeps: { commands: ["git push", "npm test"] } } });
  });

  it("takes why with a no: with the answer where its agent hears it, else as the chat's next message, and not for a sub-agent that would not read it", () => {
    const why = (more: object) => { const one = read({ ...PERMIT, ...more }) as Permission; return one.words && denied(one, "Too wide"); };
    expect(why({})).toEqual({ choice: "deny", words: "Too wide" });
    expect(why({ from: "coding-agent", form: { judged: { hears: true } } })).toEqual({ choice: "deny", words: "Too wide" });
    expect(why({ from: "coding-agent", form: { judged: {} } })).toEqual({ choice: "deny", next: "Too wide" });
    expect(why({ from: "sa_1", id: "sa_1.2" })).toEqual({ choice: "deny", words: "Too wide" });
    expect(why({ from: "sa_1", id: "sa_1.2", form: { judged: {} } })).toBe(false);
  });

  it("is not allowed where the machine cut its command", () => {
    expect(read({ ...PERMIT, command: "echo 1\n…[truncated 900 chars]" })!.stuck).toMatch(/Read it on the computer/);
  });
});

describe("a question", () => {
  it("is asked with its choices, the recommended one chosen", () => {
    const one = read(QUESTION) as Questions;
    expect(one.questions).toMatchObject([
      {
        says: "Which channel?",
        words: "text",
        several: false,
        required: true,
        choices: [
          { id: "1", label: "Testers", line: "No review.", best: true },
          { id: "2", label: "Closed track", line: "", best: false },
        ],
      },
    ]);
    expect(firstPick(one.questions[0]!)).toEqual({ chosen: ["1"], words: "" });
    expect(answerOf(one, { "": { chosen: ["2"], words: "" } })).toEqual({ choice: "2" });
    expect(answerOf(one, { "": { chosen: ["2"], words: " Both " } })).toEqual({ words: "Both" });
  });

  const choices = ["Postgres", "SQLite"].map((label) => ({ const: label, title: label }));
  const FORMS: [string, any, Record<string, { chosen: string[]; words: string }>][] = [
    [
      "Claude's with words beside it",
      fromElicitation(
        { mode: "form", message: "Which database?", requestedSchema: { type: "object", properties: { question_0: { type: "string", title: "Database", oneOf: choices }, question_0_custom: { type: "string", title: "Other" } } } },
        { agent: "Claude" },
      ),
      { question_0: { chosen: [], words: "DuckDB" } },
    ],
    [
      "Claude's several",
      fromElicitation({
        mode: "form",
        message: "Please answer",
        requestedSchema: { type: "object", properties: { a: { type: "string", title: "Database", oneOf: choices }, b: { type: "array", title: "Extras", items: { anyOf: choices } } } },
      }),
      { a: { chosen: ["SQLite"], words: "" }, b: { chosen: ["Postgres", "SQLite"], words: "" } },
    ],
    [
      "a server's form",
      fromElicitation({
        mode: "form",
        message: "Deploy",
        requestedSchema: { type: "object", required: ["name", "count"], properties: { name: { type: "string", title: "Name" }, count: { type: "integer", title: "How many", minimum: 1 }, on: { type: "boolean", title: "Now?" } } },
      }),
      { name: { chosen: [], words: "nightly" }, count: { chosen: [], words: "3" }, on: { chosen: [], words: "" } },
    ],
    [
      "Cursor's",
      fromCursorQuestion({
        toolCallId: "c",
        title: "Setup",
        questions: [
          { id: "db", prompt: "Which?", options: [{ id: "pg", label: "Postgres" }], allowMultiple: false },
          { id: "x", prompt: "Extras?", options: [{ id: "auth", label: "Auth" }], allowMultiple: true },
        ],
      }),
      { db: { chosen: ["pg"], words: "" }, x: { chosen: ["auth"], words: "" } },
    ],
    ["Codex's", fromCodexQuestion({ itemId: "i", questions: [{ id: "q", header: "Key", question: "The token?", isOther: false, isSecret: true, options: null }] }), { q: { chosen: [], words: "t0ken" } }],
    ["Grok's", fromGrokQuestion({ toolCallId: "g", questions: [{ question: "Which one?", options: [{ label: "A" }, { label: "B" }], multiSelect: false }] }), {}],
  ];
  it.each(FORMS)("of %s form is answered as the machine takes it", (_name, form, given) => {
    const one = formed(form) as Questions;
    expect(one).toMatchObject({ kind: "question", form: true, stuck: "" });
    expect(one.questions.map((q) => q.id)).toEqual(form.questions.map((q: any) => q.id));
    const picks = Object.fromEntries(one.questions.map((q) => [q.id, given[q.id] ?? { chosen: [q.choices[0]!.id], words: "" }]));
    for (const q of one.questions) expect(problemOf(q, picks[q.id]!)).toBe("");
    expect(checkAnswer(form, answerOf(one, picks) as any)).toBe("");
    expect(checkAnswer(form, { outcome: "skipped" })).toBe("");
  });

  it("says why an answer is none yet, by the desktop's own rules", () => {
    const [name, count] = (formed(FORMS[2]![1]) as Questions).questions;
    expect(problemOf(name!, { chosen: [], words: " " })).not.toBe("");
    expect(problemOf(count!, { chosen: [], words: "three" })).not.toBe("");
    expect(problemOf(count!, { chosen: [], words: "3" })).toBe("");
  });

  it("comes with what its form has chosen already, and nothing where several may be", () => {
    const form = {
      kind: "question",
      title: "Go",
      questions: [
        {
          id: "a",
          prompt: "A?",
          choices: [
            { id: "x", label: "X (Recommended)" },
            { id: "y", label: "Y" },
          ],
          preset: ["y"],
        },
        { id: "b", prompt: "B?", choices: [{ id: "x", label: "X (Recommended)" }], several: true },
        { id: "c", prompt: "C?", words: "text", presetWords: "as it was" },
      ],
    };
    expect((formed(form) as Questions).questions.map(firstPick)).toEqual([
      { chosen: ["y"], words: "" },
      { chosen: [], words: "" },
      { chosen: [], words: "as it was" },
    ]);
  });
});

describe("a plan", () => {
  const cursor = fromCursorPlan({ toolCallId: "c", name: "Add auth", overview: "Sessions", plan: "# Add auth\n\n1. Sessions", todos: [{ id: "t", content: "Sessions", status: "in_progress" }] }) as any;
  it("is read with its steps, and accepted or sent back as the machine takes it", () => {
    const plan = formed(cursor, { readOnly: true }) as Plan;
    expect(plan).toMatchObject({ kind: "plan", name: "Add auth", overview: "Sessions", ways: [], lifts: true, todos: [{ text: "Sessions", state: "doing" }], stuck: "" });
    expect(plan.text).toMatch(/1\. Sessions/);
    expect(checkAnswer(cursor, planAnswer(plan, "yes") as any)).toBe("");
    expect(checkAnswer(cursor, planAnswer(plan, "no", " Smaller ") as any)).toBe("");
    expect([planAnswer(plan, "yes", "lost"), planAnswer(plan, "no", " Smaller "), planAnswer(plan, "no")]).toEqual([{ outcome: "accepted" }, { outcome: "rejected", reason: "Smaller" }, { outcome: "rejected" }]);
    // One with nothing to answer it by is no plan this app can go on with.
    expect(read({ id: "p", from: "chat", kind: "plan", question: "Go on?" })).toMatchObject({ kind: "plan", stuck: expect.stringMatching(/on the computer/) });
  });
  it("offers its agent's own ways on, and words only with the one whose agent reads them", () => {
    const form = {
      ...cursor,
      questions: [
        {
          id: "way",
          header: "",
          prompt: "Ready to code?",
          several: false,
          words: "text",
          required: true,
          choices: [
            { id: "go", label: "Yes, and edit", description: "", kind: "allow_once" },
            { id: "no", label: "No, keep planning", description: "", kind: "reject_once", hears: true },
          ],
        },
      ],
    };
    const plan = formed(form) as Plan;
    const [go, no] = plan.ways;
    expect([
      [go!.back, go!.hears],
      [no!.back, no!.hears],
    ]).toEqual([
      [false, false],
      [true, true],
    ]);
    expect(planAnswer(plan, go!, "lost")).toEqual({ outcome: "answered", answers: { way: { chosen: ["go"] } } });
    expect(planAnswer(plan, no!, "Smaller")).toEqual({ outcome: "answered", answers: { way: { chosen: ["no"], words: "Smaller" } } });
    expect(planAnswer(plan, { ...no!, hears: false }, "Smaller")).toEqual({ outcome: "answered", answers: { way: { chosen: ["no"] } }, next: "Smaller" });
    for (const way of [go!, no!]) expect(checkAnswer(form as any, planAnswer(plan, way, "Smaller") as any)).toBe("");
  });
});

describe("a link, a secret, and what is not known", () => {
  const link = (url: string) => formed({ kind: "link", title: "Sign in", questions: [], link: { url } });
  it("says where a link leads, and whether that is the computer itself", () => {
    expect(link("https://example.com/login")).toMatchObject({ kind: "link", host: "example.com", there: false, stuck: "" });
    for (const url of ["http://localhost:4181/x", "http://127.0.0.1/", "http://[::1]:80/", "https://a.example/o?redirect_uri=http%3A%2F%2Flocalhost%3A1%2Fback"]) expect(link(url)).toMatchObject({ there: true });
    expect(link("vscode://file/x").stuck).toMatch(/on the computer/);
  });
  it("answers a link and a secret as the machine takes it", () => {
    const form = fromElicitation({ mode: "url", url: "https://example.com/login", message: "Sign in" }) as any;
    for (const outcome of ["accepted", "declined"]) expect(checkAnswer(form, { outcome })).toBe("");
    expect(checkAnswer({ kind: "secret", questions: [], secret: {} } as any, { outcome: "declined" })).toBe("");
  });
  it("says what it does not know, and answers none of it", () => {
    for (const ask of [
      { id: "a", kind: "vote", question: "Which icon?" },
      { id: "a", from: "coding-agent", form: { kind: "link", title: "x", link: { url: "no address" } } },
      { id: "a", from: "coding-agent", form: { kind: "secret" } },
      {
        ...PERMIT,
        options: [
          { id: "once", label: "Yes" },
          { id: "never", label: "No" },
        ],
      },
    ])
      expect(read(ask)).toMatchObject({ kind: "other", stuck: expect.stringMatching(/on the computer/) });
    expect(read({ ...QUESTION, options: [], words: false })!.stuck).toMatch(/on the computer/);
  });
  it("reads nothing of what is no ask", () => {
    for (const ask of [null, {}, { id: "../x" }, "x"]) expect(askOf("pc", { id: "ask:x", chain: "a", ask })).toBeNull();
    for (const card of [null, {}, { held: { launches: [] } }, { side: { tasks: [] } }, { worker: {} }]) expect(offerOf("pc", { id: "card:x", chain: "a", card })).toBeNull();
  });
  it("answers nothing of Filament's own agent while another one is the chat's", () => {
    expect(read({ ...QUESTION, options: [], words: false, loopOnly: true })!.stuck).toMatch(/Switch the chat back/);
  });
});

it("names the agent that asks, and none for the chat's own", () => {
  expect([read({ ...PERMIT, from: "coding-agent", form: { agent: "Codex", judged: {} } }), read({ ...PERMIT, id: "sa_1.2", from: "sa_1" })].map((one) => [one!.agent, one!.who])).toEqual([
    [null, "Codex"],
    ["sa_1", ""],
  ]);
});

it("calls each kind by a title, by what its chat does, and by who asks", () => {
  expect(all.map((one) => [headOf(one).title, headOf(one).says, subOf(one, "")])).toEqual([
    ["Change stick.js?", "asks to change stick.js", "The chat asks before it changes files"],
    ["Change several files?", "asks to change several files", "The chat asks before it changes files"],
    ["Run a command?", "asks to run a command", "It writes outside the folder"],
    ["Before I build the controls", "has 3 questions", "Claude Code waits for your answer"],
    ["Touch controls that feel native", "has a plan for you", "Claude Code proposes a plan"],
    ["Open play.google.com?", "asks you to open a link", "Codex asks you to open a link"],
    ["The store's upload key", "asks for a secret", "Codex asks for a secret"],
    ["What shall the level be called?", "has a question", "Your agent waits for your answer"],
    ["It waits for you", "waits for you", "Your agent waits for your answer"],
    ["Your agent asks to run two sub-agents in parallel", "asks to start 2 sub-agents", ""],
    ["Your agent suggests running two tasks in parallel", "suggests 2 tasks in parallel", ""],
    ["Builder needs a Codex answer to start", "a sub-agent waits to start", "Port the collision code to the worker"],
  ]);
  expect(subOf(all[0]!, "Builder")).toBe("Builder waits for your answer");
  expect(headOf(read({ ...QUESTION, question: "Why? ".repeat(40) })!).title).toBe("A question for you");
});

it("says of what is long that a card shows only its head", () => {
  const long = (ask: object) => longOf(read(ask) as Ask) !== "";
  expect(long(PERMIT)).toBe(false);
  expect(long({ ...PERMIT, command: "a\n".repeat(12) })).toBe(true);
  expect(long({ ...PERMIT, command: "a".repeat(701) })).toBe(true);
  const edit = (changes: object[]) => ({ ...PERMIT, command: undefined, tool: "edit", judged: { changes } });
  expect([long(edit([change("a")])), long(edit([change("a"), change("b")])), long(edit([change("a", { patch: `@@ -1 +1,20 @@\n${"+x\n".repeat(20)}` })]))]).toEqual([false, true, true]);
  expect(isLong("x".repeat(700))).toBe(false);
  expect(() => readWhole(read(PERMIT)!)).not.toThrow();
});

it("lists what waits of a feed, and an offer only while its machine is heard", () => {
  const rows = sampleAsks("touch");
  const waits = (current: boolean) => waitsOn("pc", feedOf([...rows, { id: "chat:touch", chain: "touch" }], { current })).map(({ one }) => rowOf(one));
  expect(waits(true)).toEqual(rows.map((row) => row.id));
  expect(waits(false)).toEqual(rows.filter((row) => row.ask).map((row) => row.id));
  expect(all.filter(isOffer).map((one) => one.kind)).toEqual(["held", "side", "worker"]);
});
