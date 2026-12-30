// What stands beside the made-up chats' words: what each holds, has cost and keeps in its cache, who and what works for
// it, and where. What is ended here stays ended while the app runs.
import type { Row } from "../store/disk";

const MIN = 60_000;
const PRICE = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 };
/** Of its prompt of 63,100 tokens, by whom: a coding agent's window as its machine reads it. */
const HELD = [["own", 9_400], ["files", 6_200], ["filament", 4_900], ["summary", 5_300], ["person", 3_100], ["agent", 8_700], ["work", 19_800], ["thinking", 3_900], ["rest", 1_800]] as const;
const coder = (row: Row) => ["claude", "codex", "anthropic", "openai"].includes(String((row.ranOn as { upstream?: string })?.upstream ?? ""));

/** What a chat's settings say of it beside its settings. */
export function sampleFigures(row: Row, model: string) {
  const at = Number(row.when) || Date.now() - 4 * MIN;
  const [input, cacheRead, cacheWrite, output] = [18_200, 2_950_000, 84_000, 41_300];
  const parts = { output: 1.0325, write: 0.525, read: 1.475, input: 0.091 };
  const listUsd = Object.values(parts).reduce((sum, one) => sum + one, 0);
  return {
    native: true, price: PRICE, engine: { coder: coder(row) },
    window: { tokens: 200_000, source: "card", model, sent: model, settable: true, own: false },
    cache: { ttl: "5m", settable: !coder(row), same: { is: true, at } },
    usage: {
      usd: 0, listUsd, requests: 61, turns: 4, input, output, cacheRead, cacheWrite, cacheSeen: input + cacheRead + cacheWrite, parts, splitCalls: 61, unpriced: 0, listUnpriced: 0,
      savedUsd: 13.2, savedRequests: 61, agents: { usd: 0, listUsd: 0.62, requests: 9 },
      byModel: { [model]: { usd: 0, listUsd: listUsd - 0.62, requests: 52, inputTokens: 15_000, outputTokens: 36_100, cacheReadTokens: 2_600_000 }, "claude-sonnet-5-6": { usd: 0, listUsd: 0.62, requests: 9, inputTokens: 3_200, outputTokens: 5_200, cacheReadTokens: 350_000 } },
      last: { at, input: 1_240, cacheRead: 58_900, cacheWrite: 2_960, cacheWrite1h: 0, cacheSeen: true },
    },
  };
}

export function createBeside() {
  const began = Date.now();
  const ended = new Set<string>();
  const agents = (chain: string) => [
    {
      id: `${chain}-builder`, chainId: chain, origin: "agent", model: "claude/claude-sonnet-5-6", effort: "high", card: { tag: "builder", name: "Builder" }, asked: false, may: "copy", description: "Stick and fire button", background: true,
      status: "running", startedAt: began - 126_000, endedAt: null, runId: null, progress: { round: 7, tool: { name: "Edit", args: "src/input/fire.ts" }, context: { tokens: 48_000, window: 200_000, usable: 170_000 } },
      exchanges: [{ startedAt: began - 126_000, status: "running", description: "Stick and fire button" }],
    },
    {
      id: `${chain}-reviewer`, chainId: chain, origin: "agent", model: "codex/gpt-6.3-astra", card: { tag: "reviewer", name: "Reviewer" }, asked: false, may: "read", description: "Check it at 360 px", background: true,
      status: "failed", startedAt: began - 9 * MIN, endedAt: began - 7 * MIN, runId: null, progress: null, error: "Codex stopped answering", exchanges: [{ startedAt: began - 9 * MIN, endedAt: began - 7 * MIN, status: "error", error: "Codex stopped answering" }],
    },
  ].filter(({ id }) => !ended.has(id));
  const lines = ["hmr update /src/ui/hud.css", "hmr update /src/input/stick.ts", "page reload index.html"];
  const commands = (chain: string) => [{ id: `${chain}-dev`, chainId: chain, command: "npm run dev", startedAt: began - 14 * MIN, line: lines[Math.floor(Date.now() / 4000) % lines.length], cwd: "", agent: null }].filter(({ id }) => !ended.has(id));
  let held = false;
  const goal = () => ({
    status: "active", revision: "r1", slice: "The belt level can be played with two thumbs on a phone of 360 px.", instructions: "Every touch test passes.\nNothing the thumbs need lies under the camera or the bar.\nThe keys still work as they did.",
    drive: held ? { round: 3, halted: true, words: "Held at round 3." } : { round: 3, halted: false, words: "Round 3 of at most 8: it goes on by itself until the goal is met." },
  });

  /** What a machine answers of these; undefined for what is none of them. */
  return function answer(method: string, path: string, body: any, rows: readonly Row[]): unknown {
    if (path.startsWith("/api/git/place")) return { ok: true, branch: "main", base: "main", sinceBase: { files: 4, added: 197, removed: 55 } };
    const [, chain = "", rest = ""] = /^\/api\/sessions\/([^/?]+)\/([^?]*)/.exec(path) ?? [];
    const row = rows.find((one) => one.id === `chat:${chain}`);
    if (!row) return;
    const busy = chain === "touch";
    if (method === "GET") {
      if (rest === "subagents") return { subagents: busy ? agents(chain) : [], queued: busy ? 1 : 0, cache: { state: "warm", leftMs: 5 * MIN - ((Date.now() - began) % (5 * MIN)), ttlMs: 5 * MIN } };
      if (rest === "commands") return { commands: busy ? commands(chain) : [] };
      if (rest === "goal") return { goal: busy ? goal() : null };
      if (rest === "window") return { window: { parts: HELD.map(([part, tokens]) => ({ part, tokens, n: 1 })), last: { turn: 1, at: began - 40 * MIN, before: 168_000, after: 21_000, summary: 5_300, back: 4_100 } } };
      return;
    }
    const [, id] = /^(?:subagents|commands|agent-tasks)\/([^/]+)\/stop$/.exec(rest) ?? [];
    if (id) return ended.add(decodeURIComponent(id)), { ok: true };
    if (rest === "goal/hold") return held = true, { drive: { round: 3 } };
    if (rest === "reset") return { way: "fold", note: "its next turn starts a fresh session from the instant fold" };
    if (rest === "window") return undefined;
  };
}
