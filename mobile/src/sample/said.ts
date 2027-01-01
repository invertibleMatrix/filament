// What was said in the made-up chats, as their machines would answer it (src/http/admin/sessions.js): each chat's turns,
// the log of a turn's run, its work and what it changed. One chat holds everything a turn can; the others a few plain ones.
import type { Row } from "../store/disk";
import { LONG_ANSWER } from "./answer";
import type { SampleRun } from "./run";

type Call = {
  name: string; kind: string; title: string; subject?: string; said?: string; args?: unknown; preview?: string; ms?: number; exit?: number;
  images?: number; agent?: { name: string; does: string; calls: number; ms: number };
};
/** One round of a turn: what it said or thought first, then its calls, then what else its run told of it. */
type Step = { says?: string; thinks?: string; calls?: Call[]; tells?: Record<string, unknown>[] };
export type Said = { ask: string; steps?: Step[]; answer: string; took?: number; cost?: number; changed?: readonly [string, string, number, number][]; error?: string; more?: Record<string, unknown> };

const read = (file: string, lines: number): Call => ({ name: "Read", kind: "read", title: "Read", subject: file, preview: `${lines} lines`, ms: 90 });
const find = (what: string, hits: string): Call => ({ name: "Grep", kind: "search", title: "Search", subject: what, preview: hits, ms: 140 });
const edit = (file: string): Call => ({ name: "Edit", kind: "edit", title: "Edit", subject: file, ms: 60 });
const run = (command: string, said: string, preview: string, ms: number, exit = 0): Call => ({ name: "Bash", kind: "shell", title: "Bash", subject: command, said, args: { command }, preview, ms, exit });

const TESTS = [
  "> orbit-drift@0.4.0 test", "> vitest run input/stick", "", " RUN  v3.2.4 /w/orbit-drift", "",
  ...Array.from({ length: 14 }, (_, i) => ` ✓ stick ${["drags", "taps while dragging", "drops a second finger", "rests at 3 points", "reaches full speed at 48", "survives a turn of the phone", "ignores a palm"][i % 7]} at ${360 + i * 24} px  ${3 + (i % 5)}ms`),
  "", " Test Files  1 passed (1)", "      Tests  14 passed (14)", "   Duration  8.21s",
].join("\n");
const TOUCH: readonly Said[] = [
  {
    ask: "The belt level is unplayable on a phone. Add touch controls, and have someone check it on a small screen while you work.",
    steps: [
      { thinks: "The ship is steered in one place. If touch gives the same two numbers as the keys do, nothing else has to know.", says: "I'll read how the ship is steered now.", calls: [read("src/input/keys.ts", 88), read("src/ship.ts", 214), find("getAxis", "src/ship.ts:41: const [x, y] = getAxis();\nsrc/input/keys.ts:12: export function getAxis() {"), read("src/camera.ts", 131)] },
      {
        says: "Input is read in one place, so touch can feed the same axes. Someone checks it on a small screen while I write the stick.",
        calls: [
          { name: "Agent", kind: "subagent", title: "Agent", subject: "Check the belt at 360 px", agent: { name: "Reviewer", does: "Check the belt at 360 px", calls: 9, ms: 100_000 }, ms: 100_000 },
          { name: "Write", kind: "write", title: "Write", subject: "src/input/stick.ts", ms: 70 }, edit("src/input/keys.ts"),
        ],
      },
      { calls: [run("npx vitest run input/stick", "Run the stick's tests", TESTS, 8_210), run("npx playwright test belt.spec.ts --project=phone", "Play the belt on a phone", "Error: expect(locator).toBeVisible() failed\n\nLocator: getByRole('button', { name: 'Pause' })\nReceived: hidden\n\n  1 failed\n    [phone] belt.spec.ts:18 the pause button can be reached", 21_400, 1)] },
      {
        says: "The pause button sat under the right thumb. I move it to the top.",
        calls: [edit("src/hud.ts"), run("npx playwright test belt.spec.ts --project=phone", "Play it again", "  6 passed (19.8s)", 19_800), { name: "mcp__browser__screenshot", kind: "mcp", title: "Take a screenshot", subject: "localhost:5173/belt", images: 3, preview: "3 screenshots", ms: 900 }],
        tells: [{ type: "compaction", own: true, trigger: "auto", summary: "The stick feeds the same two numbers as the keys. The pause button is at the top now.", before: 168_000, after: 21_000, ms: 9_000 }],
      },
      { calls: [{ name: "WebFetch", kind: "web", title: "Fetch", subject: "https://developer.mozilla.org/docs/Web/CSS/touch-action", preview: "touch-action: none keeps the browser from panning and zooming the element under the finger.", ms: 640 }, read("src/index.html", 40)] },
    ],
    answer: LONG_ANSWER, took: 192_000, cost: 1.3,
    changed: [["src/hud.ts", "modified", 6, 4], ["src/input/keys.ts", "modified", 12, 40], ["src/input/stick.ts", "added", 148, 0]],
  },
  {
    ask: "Make the stick float: it should appear where the thumb lands.",
    steps: [{ thinks: "A few seconds' work: the first touch sets the origin.", calls: [read("src/input/stick.ts", 148), edit("src/input/stick.ts")] }, { says: "The boss on the smallest screen is a day of its own, so it gets a thread.", calls: [{ name: "mcp__filament__thread", kind: "thread", title: "Thread", subject: "Warden boss balance", preview: 'Started the thread "Warden boss balance" (boss) on claude-opus-5-6 on branch balance/warden: it reads your brief now.', ms: 420 }] }, { calls: [run("npx vitest run input/stick", "Run the stick's tests", " Test Files  1 passed (1)\n      Tests  14 passed (14)", 7_900)] }],
    answer: "The stick now appears where your thumb lands and fades when you lift it. **All 14 touch tests pass**, the 360 px one included.\n\nTry it at http://localhost:5173/belt on your phone.",
    took: 64_000, cost: 0.52, changed: [["src/input/stick.ts", "modified", 31, 9]],
  },
];
const PLAIN = ["Done, and checked. The change is small and its tests pass.", "I looked at each of the three places it could come from. It is the second one, and one line puts it right.", "It is in. The old name still works, and says once that it has a new one."];
const plain = (ask: string, i: number): Said => ({
  ask, answer: PLAIN[i % PLAIN.length]!, took: 45_000 + i * 7_000, cost: 0.12 + i * 0.03,
  steps: [{ says: "I read what is there first.", calls: [read("src/index.ts", 96), find("export", "12 hits")] }, { calls: [edit("src/index.ts"), run("npm test", "Run the tests", " 61 passed", 8_200)] }],
  changed: [["src/index.ts", "modified", 4 + i, 2]],
});
/** How many turns each long one has: enough to go back through. */
const MANY: Record<string, number> = { mob: 240, arena: 60 };
const FOLLOWS = ["And the small phones?", "What about the boss?", "Try it with two fingers.", "Good. Tidy the names.", "Does it hold on an old phone?"];

export function turnsOf(chain: string, title: string): readonly Said[] {
  if (chain === "touch") return TOUCH;
  if (chain === "crab") return [plain(title, 0), plain("And its claws too.", 1), { ask: "Make the crab boss twice as big, and keep the fight fair.", answer: "", error: "DeepSeek stopped answering after 40 s" }];
  if (chain === "store") return [{ ...plain("Make the store page: screenshots, feature graphic and the words.", 0), answer: "The page is ready to paste in. I shot the **left bar, a running chat and the Inbox**, since those say what the app is in three pictures.", took: 840_000, cost: 2.18, steps: [{ calls: [{ name: "mcp__phone__screenshot", kind: "mcp", title: "Take screenshots", subject: "the Inbox", images: 15, preview: "15 screenshots", ms: 4_000 }], tells: [{ type: "artifact", id: "art-1", name: "store", v: 2, title: "Store page" }, { type: "visual", id: "vis-1", title: "feature_graphic" }] }], changed: [] }];
  return Array.from({ length: MANY[chain] ?? 2 }, (_, i) => plain(i ? FOLLOWS[i % FOLLOWS.length]! : `${title}, please.`, i));
}

const MIN = 60_000;
const cardOf = ({ kind, title, subject, said }: Call) => ({ kind, title, ...(subject ? { subject } : {}), ...(said ? { said } : {}) });
const idOf = (n: number, round: number, i: number) => `call-${n}-${round}-${i}`;
const work = (n: number, steps: readonly Step[]) =>
  steps.map(({ thinks, says, calls = [] }, at) => ({
    role: "assistant",
    content: [...(thinks ? [{ type: "thinking", thinking: thinks }] : []), ...(says ? [{ type: "text", text: says }] : []), ...calls.map(({ name }, i) => ({ type: "tool_use", id: idOf(n, at + 1, i), name, input: {} }))],
    ...(calls.length ? { tools: calls.map((call, i) => ({ id: idOf(n, at + 1, i), name: call.name, card: cardOf(call), ...(call.preview ? { result: call.preview.slice(0, 400), resultChars: call.preview.length } : {}) })) } : {}),
  }));

/** What a machine answers of one of its chats, the turns that ran in it since (`runsOf`) among them: null for an address that is none of these. */
export function sampleSaid(rows: readonly Row[], path: string, runsOf: (chain: string) => readonly SampleRun[] = () => []): unknown {
  const at = new URL(path, "https://sample");
  const row = (chain: string) => rows.find((one) => one.id === `chat:${chain}`);
  const [, run] = /^\/api\/runs\/([^/]+)(?:\/(?:events|changes))?$/.exec(at.pathname) ?? [];
  const [chain, runTurn] = run ? run.split(".") : [];
  const [, chat = chain ?? "", n = runTurn ?? at.searchParams.get("turn"), rest = ""] = /^\/api\/(?:memory\/)?sessions\/([^/]+)(?:\/turns\/(\d+))?\/(.+)$/.exec(at.pathname) ?? [];
  if (!chat || !row(chat)) return null;
  const ran = runsOf(chat);
  const runs = ran.at(-1);
  const said = [...turnsOf(chat, String(row(chat)!.title)), ...ran.map((one) => one.said)];
  if (rest === "live-state") return { live: runs && !runs.over() ? liveOf(runs) : null };
  const ofRun = ran.find((one) => one.id === run);
  if (ofRun && at.pathname.endsWith(run!)) return { run: { kind: "coding-agent", endedAt: ofRun.over() ? ofRun.endedAt() : null, events: ofRun.log.length, meta: { model: "claude-opus-5-6", upstream: "claude" } } };
  if (ofRun && at.pathname.endsWith("/events")) return { status: ofRun.over() ? "done" : "running", events: ofRun.log.filter((event) => Number(event.n) > Number(at.searchParams.get("since"))) };
  const turn = said[Number(n) - 1];
  const steps = turn?.steps ?? [];
  if (at.pathname.endsWith("/transcript")) return transcript(chat, said, at.searchParams, Number(row(chat)!.when), ran);
  if (!turn) return null;
  if (rest === "work") return { n: Number(n), from: 0, next: null, total: steps.length, work: work(Number(n), steps) };
  if (at.pathname.endsWith("/events")) return { status: "done", events: Number(at.searchParams.get("since")) ? [] : eventsOf(Number(n), turn) };
  if (rest === "changes") {
    const files = (turn.changed ?? []).map(([path, status, added, removed]) => ({ path, status, added, removed }));
    return { totals: { files: files.length, added: files.reduce((sum, file) => sum + file.added, 0), removed: files.reduce((sum, file) => sum + file.removed, 0) }, files };
  }
  // A run's own changes, a round's or all: this one keeps none, so the call says its own.
  if (at.pathname.endsWith("/changes")) return { rounds: [] };
  if (rest.endsWith("/change")) return { n: Number(n), id: "", patch: PATCH, added: 5, removed: 3 };
  if (rest.endsWith("/result")) return { result: TESTS, chars: TESTS.length };
  return null;
}
const PATCH = `--- a/src/input/stick.ts
+++ b/src/input/stick.ts
@@ -21,9 +21,11 @@
 /** A drag as the ship reads it: where to, and how hard. */
-export function steer(to: Point, reach = 48): Steer {
-  const [x, y] = [to.x - LEFT, to.y - LOW];
+export function steer(from: Point, to: Point, reach = 48): Steer {
+  const [x, y] = [to.x - from.x, to.y - from.y];
   const far = Math.hypot(x, y);
-  if (far < 1) return REST;
+  // A finger at rest is never still.
+  if (far < 3) return REST;
+
   return { angle: Math.atan2(y, x), power: Math.min(1, (far / reach) ** 2) };
 }`;

const liveOf = ({ id, startedAt }: SampleRun) => ({ window: "harness", requestId: id, startedAt });
function transcript(chain: string, said: readonly Said[], asked: URLSearchParams, when: number, ran: readonly SampleRun[]) {
  const runs = ran.at(-1);
  const of = (i: number) => ran.find((one) => one.n === i + 1);
  const began = (i: number) => of(i)?.startedAt ?? when - (said.length - i) * 9 * MIN;
  const goes = !!runs && !runs.over();
  const all = said.map(({ ask, steps = [], answer, took = 0, cost, error, more }, i) => ({
    n: i + 1, turnId: i + 1, user: { role: "user", content: [{ type: "text", text: ask }] },
    ...(error || (goes && i + 1 === runs.n) ? { open: true } : { final: { role: "assistant", content: [{ type: "text", text: of(i)?.stopped() ? of(i)!.words() : answer }] }, run: true }),
    ...(of(i)?.send ? { sends: [of(i)!.send] } : {}), ...(of(i)?.stopped() ? { stopped: { by: "you" } } : {}),
    requestIds: [`${chain}.${i + 1}`], startedAt: began(i), endedAt: of(i)?.over() ? of(i)!.endedAt() : began(i) + took, workCount: steps.length,
    tally: { calls: steps.reduce((sum, step) => sum + (step.calls?.length ?? 0), 0), legs: steps.length },
    facts: { model: "claude-opus-5-6", upstream: "anthropic", tokens: { input: 1_240, output: 3_180, cacheRead: 96_400, cacheWrite: 4_100 }, held: 63_100, context: { source: "agent", held: 63_100, window: 200_000 }, durationMs: took, ...(cost ? { costUsd: cost } : {}), ...(error ? { error } : {}), changes: i ? ["The tools' results of turn 1 went as one line each"] : [] },
    ...more,
  }));
  const from = Number(asked.get("from")) || 0;
  const before = Number(asked.get("before")) || all.length + 1;
  const some = all.filter((turn) => turn.n < before && turn.n >= from).slice(from ? 0 : -(Number(asked.get("page")) || all.length));
  const boundaries = chain === "touch" ? [
    { type: "settings", beforeTurn: 2, at: began(1), changes: [{ path: "model.name", from: "claude-sonnet-5-6", to: "claude-opus-5-6" }] },
    { type: "letter", id: "lt_1", afterTurn: 2, at: began(1) + 90_000, way: "in", subject: "The arena uses the same stick now", text: "I took your stick for the arena level. It needs **no change** on your side.\n\nOne thing: at 320 px it covers the score.", chars: 118, words: true, with: { id: "arena", title: "Arena level" } },
  ] : [];
  return { version: "sample.1", ...(goes ? { live: liveOf(runs) } : {}), turns: some, earlier: (some[0]?.n ?? 1) - 1, boundaries: boundaries.filter((b) => some.some((turn) => turn.n === (b.beforeTurn ?? b.afterTurn))) };
}

export function eventsOf(n: number, { steps = [], took = 0, answer }: Said): Record<string, unknown>[] {
  const all: Record<string, unknown>[] = [{ type: "run-start" }];
  /** What was said and thought before a round, by which its calls find their place. */
  let blocks = 0;
  steps.forEach(({ says, thinks, calls = [], tells = [] }, at) => {
    const round = at + 1;
    const tell = (event: Record<string, unknown>) => all.push({ round, ...event });
    tell({ type: "round-start", blocksBefore: blocks });
    tell({ type: "round-cache", input: 900, cacheRead: 63_000 + at * 6_400, cacheWrite: 6_100, ttlMs: 5 * MIN });
    tell({ type: "held", tokens: 70_000 + at * 6_400, window: 200_000 });
    tell({ type: "speed", tps: 58 + ((at * 7) % 20) });
    blocks += Number(!!thinks) + Number(!!says);
    if (thinks) tell({ type: "round-thinking", thinking: thinks });
    if (says) tell({ type: "round-text", text: says });
    calls.forEach((call, i) => {
      const id = idOf(n, round, i);
      tell({ type: "tool-start", id, name: call.name, card: cardOf(call), args: call.args });
      if (call.agent) {
        tell({ type: "subagent-start", parent: id, agentId: `sa_${id}`, description: call.agent.does, agent: call.agent.name, callsApart: call.agent.calls });
        tell({ type: "subagent-end", parent: id, ok: true, status: "done", ms: call.agent.ms, tokensIn: 41_000, tokensOut: 2_300 });
      }
      tell({ type: "tool-end", id, name: call.name, ok: !call.exit, ms: call.ms, preview: call.preview, chars: call.preview?.length, ...(call.kind === "shell" ? { exitCode: call.exit ?? 0 } : {}), ...(call.images ? { images: Array.from({ length: call.images }, (_, k) => ({ ref: `sample-${k}`, type: "image/bmp" })) } : {}) });
    });
    tells.forEach(tell);
  });
  const last = steps.length + 1;
  if (answer) all.push({ type: "round-start", round: last, blocksBefore: blocks }, { type: "round-text", round: last, text: answer });
  return [...all, { type: "run-end", status: "done" }].map((event, i) => ({ n: i + 1, ts: Date.now() - took, ...event }));
}

/** A picture of a phone's screen, drawn here, as the address of its own bytes. */
export function samplePicture(ref: string): string {
  const k = Number(/\d+$/.exec(ref)?.[0]) || 0;
  const [wide, high] = k % 4 === 3 ? [64, 36] : [36, 64];
  const [from, to] = [[[59, 99, 201], [26, 34, 71]], [[161, 79, 196], [48, 24, 74]], [[31, 157, 139], [14, 47, 59]], [[217, 120, 79], [74, 31, 42]]][k % 4]!;
  const line = Math.ceil((wide * 3) / 4) * 4;
  const bytes = new Uint8Array(54 + line * high);
  const head = new DataView(bytes.buffer);
  bytes.set([0x42, 0x4d]);
  for (const [place, value] of [[2, bytes.length], [10, 54], [14, 40], [18, wide], [22, high], [34, line * high]] as const) head.setUint32(place, value, true);
  head.setUint16(26, 1, true);
  head.setUint16(28, 24, true);
  for (let y = 0; y < high; y++)
    for (let x = 0; x < wide; x++) {
      const part = 1 - (y / high + x / wide) / 2;
      const lit = Math.hypot(x - wide / 2, y - high * 0.4) < 7 ? 90 : 0;
      for (let hue = 0; hue < 3; hue++) bytes[54 + y * line + x * 3 + hue] = Math.min(255, from![2 - hue]! * (1 - part) + to![2 - hue]! * part + lit);
    }
  return `data:image/bmp;base64,${btoa(String.fromCharCode(...bytes))}`;
}
