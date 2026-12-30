// What a made-up machine asks before it takes a message, by a word in it: "cold", "full", "lost", "switch", "order",
// "paid" or "nowhere".

const HOUR = 60 * 60_000;
const forms = Object.fromEntries([["plain", 121_000], ["fold+2", 64_000], ["fold", 38_000], ["words", 9_000]].map(([id, tokens]) => [id, { tokens, whole: Number(tokens) + 9_000, fixed: 9_000 }]));
const CLAUDE = { upstream: "claude", model: null, spent: true };
const HELD: Record<string, () => { error: string } & Record<string, unknown>> = {
  cold: () => ({ error: "The chat's cache has gone cold.", resumeQuestion: { why: "cold", reads: { kind: "model", name: "Claude Opus 5.6", from: "copy" }, cache: { state: "cold", idleMs: 3 * HOUR, ttlMs: HOUR, leftMs: 0 }, tokens: 131_000, usable: 170_000, window: 200_000 } }),
  full: () => ({ error: "The chat is past its line.", needsCompaction: true, reads: { kind: "model", name: "Claude Opus 5.6", from: "copy" }, cache: { state: "warm", idleMs: 60_000, ttlMs: HOUR, leftMs: 52 * 60_000 }, sentTokens: 178_000, estimated: true, usable: 170_000, window: 200_000 }),
  lost: () => ({ error: "Claude Code no longer has a session of this chat.", forms, resumeQuestion: { why: "lost", reads: { kind: "agent", name: "Claude Code", from: "copy" }, cache: null, tokens: 130_000, usable: 170_000, window: 200_000, carry: "plain" } }),
  switch: () => ({
    error: "You switched to GPT-6.3 Astra from Claude Opus 5.6. It starts a new session from Filament's copy of the chat.", forms,
    switchQuestion: {
      from: { upstream: "anthropic", name: "claude-opus-5-6", model: "claude-opus-5-6" }, to: { upstream: "codex", name: "Codex", model: "gpt-6.3-astra" }, account: false, sameModel: false, resumes: false, compacted: false,
      suggested: "fold", session: "plain", window: 200_000, usable: 120_000, own: 9_000, handoff: { way: "summary", by: "claude-opus-5-6", cache: { state: "warm", idleMs: 60_000, ttlMs: HOUR, leftMs: 41 * 60_000 } }, side: { way: "side", by: "glm-5.3", cache: null },
    },
  }),
  order: () => ({ error: "Work is out of room.", fallbackQuestion: { ranOut: CLAUDE, until: Date.now() + 2 * HOUR, out: [{ ...CLAUDE, until: Date.now() + 2 * HOUR }], next: { upstream: "codex", model: "gpt-6.3-astra" }, carry: { way: "form", form: "fold", tokens: 38_000 }, confirm: "sample" } }),
  paid: () => ({ error: "Work is out of room.", fallbackQuestion: { ranOut: CLAUDE, until: Date.now() + 2 * HOUR, out: [{ ...CLAUDE, until: Date.now() + 2 * HOUR }], next: { upstream: "openrouter", model: "glm-5.3", paid: true }, carry: { way: "form", form: "fold", tokens: 38_000 }, cost: 0.08, confirm: "sample" } }),
  nowhere: () => ({ error: "No account can take this.", accountUnavailable: true, fallback: { out: [{ ...CLAUDE, until: Date.now() + 2 * HOUR }] } }),
};
const OFFERS: readonly [RegExp, Record<string, unknown>][] = [
  [/^\/plan\b/, { planReady: { tasks: 4, steps: 0, goal: "Ship the belt on a phone" } }], [/\bagents\b/i, { flowOffer: true }], [/\bcomplex\b/i, { planOffer: { depth: "standard" } }], [/\bcarry on\b/i, { moveOffer: { to: { name: "MacBook" } } }],
];
/** What its agent offers as it answers one that says "agents", "complex" or "carry on", or asks for a plan. */
export function sampleOffer(words: string) {
  const more = OFFERS.find(([says]) => says.test(words))?.[1];
  return more && { answer: "I looked at what is there. It touches the input, the HUD and the camera.", more };
}
export const sampleHeld = (words: string) => Object.entries(HELD).find(([word]) => new RegExp(`\\b${word}\\b`, "i").test(words))?.[1]();

const summary = (model: string, cost: number, reads: string) => ({ after: 9_000, exact: false, headTurns: 12, transcriptTokens: 110_000, reads, slices: 1, model, fork: reads === "fork", cost, possible: true, window: 200_000 });
/** The chat weighed, and the order's rows, as a machine says them. */
export const SAMPLE_WEIGHED = {
  current: { whole: 131_000, usable: 170_000 },
  compaction: {
    native: true, now: 131_000, window: 200_000, line: 170_000, mode: "ask", method: "summary", writer: null, instantTokens: 20_000, recommended: "model", fromTurn: 1, turns: 12,
    methods: { fold: { after: 38_000, exact: true, turns: 11, earlier: 18_000, calls: 0, cost: 0, possible: true, instant: true }, summary: summary("claude-opus-5-6", 0.51, "whole") },
    writers: { session: summary("claude-opus-5-6", 0.51, "whole"), side: summary("glm-5.3", 0.06, "whole"), cache: { state: "cold", leftMs: 0, tokens: 131_000, model: "claude-opus-5-6", forkRoom: null } },
  },
};
export const SAMPLE_ORDER = { rows: [{ ...CLAUDE, payment: { billing: "plan" } }, { upstream: "codex", model: "gpt-6.3-astra", payment: { billing: "plan" } }, { upstream: "openrouter", model: "glm-5.3", payment: { billing: "metered", review: "sample", month: 3.42 } }] };
