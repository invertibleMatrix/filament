// The agents of a made-up chat, each with its own work: one that is at it, and one that failed and can be asked again.
// What is written to them, stopped, chosen and brought in here stays so while the app runs.
import { eventsOf, type Said } from "./said";
import { sampleRun, type SampleRun } from "./run";

const MIN = 60_000;
const read = (subject: string, lines: number) => ({ name: "Read", kind: "read", title: "Read", subject, preview: `${lines} lines`, ms: 1_400 });
const edit = (subject: string) => ({ name: "Edit", kind: "edit", title: "Edit", subject, ms: 900 });
const shell = (subject: string, said: string, preview: string, ms = 9_000) => ({ name: "Bash", kind: "shell", title: "Bash", subject, said, args: { command: subject }, preview, ms });
const BUILDS: Said = {
  ask: "Draw the stick and the fire button for touch, in src/input. Both must be reachable with the thumbs on a phone of 360 px, and the keys must go on working. Run the input tests before you report.",
  steps: [
    { thinks: "The keys and the stick must give the ship the same two numbers.", says: "I read how the ship takes its input first.", calls: [read("src/input/keys.ts", 88), read("src/ship.ts", 214)] },
    { says: "The stick stands on its own, so the keys are not touched by it.", calls: [edit("src/input/stick.ts"), edit("src/input/fire.ts")] },
    { thinks: "A finger that rests still moves a little.", calls: [shell("npx vitest run input", "Run the input tests", "      Tests  14 passed (14)", 22_000)] },
  ],
  answer: "The stick and the fire button are in.\n\n- The **stick** stands where the left thumb first touches, and reads 48 px of reach.\n- The **fire button** is 64 px, lower right, and fires while it is held.\n- All 14 input tests pass, the keys' among them.", took: 90_000,
};
const REVIEWS: Said = {
  ask: "Play the belt at 360 px and say what the thumbs cannot reach.",
  steps: [{ says: "I open the level at 360 px.", calls: [shell("npx playwright test belt.spec.ts --project=phone", "Play the belt at 360 px", "  6 passed (19.8s)", 12_000)] }],
  answer: "Everything the thumbs need can be reached at 360 px. One thing to look at: the score lies 4 px under the camera on phones with a notch.", took: 30_000,
};
const FAILURE = "Codex stopped answering";
const PATCHES: Record<string, string> = {
  "src/input/stick.ts": "@@ -1,4 +1,6 @@\n import { LEFT, LOW } from \"./place\";\n \n-export const stick = null;\n+export function stick(from: Point, to: Point) {\n+  return steer(from, to, 48);\n+}\n ",
  "src/input/fire.ts": "@@ -8,3 +8,4 @@\n export const fire = button({\n-  size: 48,\n+  size: 64,\n+  holds: true,\n });",
};
const FILES = [{ path: "src/input/stick.ts", status: "A", added: 41, removed: 0 }, { path: "src/input/fire.ts", status: "M", added: 9, removed: 2 }];
const OVERLAP = { path: "src/input/fire.ts", kind: "lines", why: "1 change overlaps yours", overlaps: 1, choices: ["yours", "its", "both"] };

export function createSampleAgents() {
  const began = Date.now();
  const runs = new Map<string, SampleRun>();
  const all = new Map<string, any[]>();
  function starts(row: any, said: Said, more: object = {}) {
    const n = row.exchanges.length + 1;
    const exchange: any = { prompt: said.ask, description: row.description, by: "agent", status: "running", startedAt: Date.now(), endedAt: null, delivery: null, rounds: 0, toolCalls: 0, runId: `${row.id}.${n}`, ...more };
    const run = sampleRun(row.id, n, said, () => {
      const stopped = run.stopped();
      Object.assign(exchange, { status: stopped ? "stopped" : "done", report: stopped ? run.words() : said.answer, endedAt: Date.now(), ms: Date.now() - exchange.startedAt, toolCalls: 3, rounds: 3, tokensIn: 41_000, tokensOut: 2_300, delivery: row.origin === "agent" && n === 1 ? "auto" : "held" });
      Object.assign(row, { status: exchange.status, endedAt: Date.now(), progress: null });
      if (row.may === "edit" && !stopped) row.work = { pending: 2, added: 50, removed: 2, files: FILES, folder: "C:/Users/you/.filament/filament-worktrees/sa_builder", applied: 0, lastApplied: null, sig: `s${n}` };
    });
    runs.set(run.id, run);
    row.exchanges.push(exchange);
    Object.assign(row, { status: "running", startedAt: exchange.startedAt, endedAt: null, runId: run.id });
  }
  function of(chain: string): any[] {
    if (!all.has(chain)) {
      const base = { chainId: chain, origin: "agent", asked: false, background: true, view: "none", running: false, changes: null, memory: false, pause: false, aside: false, shares: null, work: null, team: null, task: null };
      const builder = {
        ...base, id: `${chain}-builder`, model: "claude/claude-sonnet-5-6", provider: "Claude", effort: "high", card: { tag: "builder", name: "Builder" }, may: "edit", description: "Stick and fire button", exchanges: [],
        progress: { round: 2, tool: { name: "Edit", args: "src/input/fire.ts" }, context: { tokens: 48_000, window: 200_000, usable: 170_000 } },
      };
      const reviewer = {
        ...base, id: `${chain}-reviewer`, model: "codex/gpt-6.3-astra", provider: "Codex", card: { tag: "reviewer", name: "Reviewer" }, may: "read", description: "Check it at 360 px", status: "failed", startedAt: began - 9 * MIN, endedAt: began - 7 * MIN, runId: null, progress: null, error: FAILURE,
        exchanges: [{ prompt: REVIEWS.ask, description: "Check it at 360 px", by: "agent", status: "failed", error: FAILURE, startedAt: began - 9 * MIN, endedAt: began - 7 * MIN, ms: 2 * MIN, rounds: 0, toolCalls: 0, runId: null, delivery: null }],
      };
      all.set(chain, [builder, reviewer]);
      starts(builder, BUILDS);
    }
    return all.get(chain)!;
  }
  return {
    of,
    run: (id: string) => runs.get(id),
    leave: (key: string) => { for (const run of runs.values()) run.leave(key); },
    /** What the machine of that chat answers of one of them; undefined for what is none of theirs. */
    answer(method: string, path: string, body: any): { said: unknown; status?: number } | undefined {
      const ran = /^\/api\/runs\/([^/?]+)\/events/.exec(path)?.[1];
      if (ran) {
        const run = runs.get(ran);
        return run && { said: { status: run.over() ? "done" : "running", events: path.includes("since=0") || !path.includes("since=") ? run.over() ? eventsOf(run.n, run.said) : run.log : [] } };
      }
      const [, chain = "", id = "", does = ""] = /^\/api\/sessions\/([^/?]+)\/subagents\/([^/?]+)(?:\/([^?]+))?/.exec(path) ?? [];
      const row = chain && of(chain).find((one) => one.id === decodeURIComponent(id));
      if (!row) return;
      const choices = JSON.parse(new URL(path, "https://c").searchParams.get("choices") ?? "null") ?? body?.choices ?? {};
      const way = choices[OVERLAP.path];
      const run = runs.get(row.runId);
      if (method === "GET") {
        if (!does) return { said: { subagent: JSON.parse(JSON.stringify(row)) } };
        if (does === "changes") return { said: { diff: PATCHES[new URL(path, "https://c").searchParams.get("path") ?? ""] ?? "" } };
        if (does === "apply-preview") return { said: { ok: true, repo: "starlight", folder: "C:/work/starlight", files: 2, came: [{ path: "src/input/stick.ts", how: "took" }, ...(way ? [{ path: OVERLAP.path, how: way === "yours" ? "kept" : way === "its" ? "replaced" : "markers" }] : [])], conflicts: way ? [] : [OVERLAP], yours: way ? {} : { [OVERLAP.path]: "y1" } } };
        return { said: { n: 1, id: "", patch: PATCHES["src/input/stick.ts"], added: 3, removed: 1 } };
      }
      if (does === "stop") run?.stop();
      if (does === "message") {
        if (!run || run.over()) return { said: { error: "It is done: ask it more" }, status: 409 };
        run.note(body.text, `m${Date.now()}`);
        return { said: { ok: true, told: null, asking: null } };
      }
      if (does === "follow-up") starts(row, body.again ? REVIEWS : { ...REVIEWS, ask: body.prompt }, { by: body.again ? "agent" : "owner" });
      if (does === "send") row.exchanges.at(-1).delivery = "sent";
      if (does === "apply") {
        if (!way) return { said: { error: "src/input/fire.ts overlaps your edits", conflicts: [OVERLAP] }, status: 409 };
        Object.assign(row.work, { pending: 0, applied: 2, lastApplied: { at: Date.now(), by: "owner", files: 2, came: { took: 1, merged: [], deleted: 0, same: 0, [way === "yours" ? "kept" : way === "its" ? "replaced" : "markers"]: [OVERLAP.path] } } });
      }
      if (does === "mark-applied") Object.assign(row.work, method === "DELETE" ? { pending: 2, lastApplied: null } : { pending: 0, lastApplied: { at: Date.now(), by: "owner", files: 2, hand: true, undo: true } });
      if (does === "detach") row.background = true;
      return { said: { ok: true, into: "queue" } };
    },
  };
}
