// One of a chat's agents, read as a chat is: each thing it was asked is a turn, its report the answer, and its run's log
// the work between. So the chat's own reading, following and drawing serve it (chat/reading.ts), its running work too.
import { attachedWords, statusTone, statusWord } from "../../../../src/ui/harness/lib/agent-words.js";
import { answeredOther, askedWords, deliveryFact, freshWords } from "../../../../src/ui/harness/lib/agent-facts.js";
import { formatWorkedFor, messageTimeLabel } from "../../../../src/ui/harness/lib/labels.js";
import { fmt } from "../../../../src/ui/lib/format.js";
import type { Source, Turn } from "../../chat/reading";
import type { Note } from "../../chat/rows";
import { createStore, steady, type Reads, type Store } from "../../store/store";

/** The agent as its machine says it (src/ui/harness/lib/subagents.js `SubagentRow`), null until it did. */
export type Agent = { row: any };

const FAILED = new Set(["failed", "aborted"]);
const runOf = (one: any): string => String(one.runId || one.mirror || "");
const words = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] });

/** One thing it was asked, as a chat's record says a turn. */
function turnOf(id: string, one: any, i: number) {
  const run = runOf(one);
  const failed = FAILED.has(one.status);
  return {
    n: i + 1, turnId: i + 1, user: { role: "user", content: [{ type: "text", text: String(one.prompt ?? "") }] }, requestIds: [run || `${id}.${i + 1}`], run: !!run,
    open: one.status === "running" || failed, ...(one.report && !failed ? { final: words(String(one.report)) } : {}),
    startedAt: one.startedAt, endedAt: one.endedAt, workCount: run && one.status !== "running" ? 1 : 0, tally: { calls: Number(one.toolCalls) || 0, legs: Number(one.rounds) || 0 },
    ...(failed ? { facts: { error: String(one.error || (one.status === "aborted" ? "It was cut off before it answered." : "It failed before it answered.")) }, failed: { failure: one.failure ?? null, text: String(one.report ?? "") } } : {}),
  };
}

/** What is said of it before its words, and after them. */
function saidOf(row: any, one: any, i: number): [Note[], Note[]] {
  const first: Note = { icon: one.by === "owner" || one.by === "command" ? "user" : "bot", head: askedWords(row, i, one), words: String((one.by === "self" && one.why) || ""), facts: messageTimeLabel(one.startedAt) };
  const before: Note[] = [...(one.fresh ? [{ icon: "rotateCcw", words: freshWords(one.fresh) } as Note] : []), first];
  if (one.by === "agent" && (one.files?.length || one.pictures?.length)) before.push({ icon: "paperclip", words: attachedWords(one) });
  if (one.status === "running") return [before, []];
  const tokens = (Number(one.tokensIn) || 0) + (Number(one.tokensOut) || 0);
  const facts = [one.ms ? formatWorkedFor(one.ms) : "", tokens ? `${fmt.k(tokens)} tokens` : "", one.spentUsd ? `$${Number(one.spentUsd).toFixed(one.spentUsd < 0.1 ? 3 : 2)}` : ""].filter(Boolean).join(" · ");
  const tone = statusTone(one.status);
  const other = answeredOther(row, i);
  const went = deliveryFact(one.delivery);
  return [before, [
    { icon: tone === "ok" ? "check" : tone === "error" ? "x" : "square", tone: tone === "ok" ? "ok" : tone === "error" ? "err" : "warn", words: statusWord(one.status), facts },
    ...(other ? [{ icon: "warning", tone: "warn", words: `${other.charAt(0).toUpperCase()}${other.slice(1)}` } as Note] : []),
    ...(went ? [{ icon: "cornerUpRight", words: went } as Note] : []),
  ]];
}

const bare = (text: unknown) => String(text ?? "").replace(/\s+/g, "");

export function createAgentSource(chain: string, id: string): Source & { now: Reads<Agent>; /** What is written to it and not sent. */ draft: Store<{ text: string }> } {
  const now = createStore<Agent>({ row: null });
  const path = `/api/sessions/${encodeURIComponent(chain)}/subagents/${encodeURIComponent(id)}`;
  /** What it was asked, as it was made into turns last: what did not move is the same turn. */
  let made: { said: string; turn: any }[] = [];
  async function look(ask: (path: string) => Promise<any>) {
    const row = (await ask(path)).subagent;
    now.set(({ row: was }) => ({ row: steady(was, row) }));
    return row;
  }
  const liveOf = (row: any) => {
    const last = row.exchanges.at(-1);
    return last?.status === "running" ? { window: "harness", requestId: runOf(last) || null, startedAt: last.startedAt } : null;
  };
  return {
    now,
    draft: createStore({ text: "" }),
    async read(ask) {
      const row = await look(ask);
      made = row.exchanges.map((one: any, i: number) => {
        const turn = turnOf(id, one, i);
        const said = JSON.stringify(turn);
        return made[i]?.said === said ? made[i] : { said, turn };
      });
      return { version: "", turns: made.map(({ turn }) => turn), bounds: [], rest: { live: liveOf(row) }, earlier: 0 };
    },
    live: async (ask) => ({ live: liveOf(await look(ask)) }),
    around(turn) {
      const { row } = now.get();
      const one = row?.exchanges[turn.n - 1];
      if (!one) return;
      if (turn.status === "done" && (one.status === "stopped" || one.status === "budget-stopped")) turn.status = "stopped";
      const [before, after] = saidOf(row, one, turn.n - 1).map((some) => some.map((note, i) => ({ type: "said", id: i, note })));
      turn.boundaries = before;
      turn.boundariesAfter = after;
    },
    work(turn, events) {
      const blocks: { type: string; text: string }[] = [];
      // Each round stands where its words do among those of its log, which holds a round's thoughts as one and its words as one.
      const told = events.map((event) => {
        if (event.type === "round-start") return { ...event, blocksBefore: blocks.length };
        if (event.type === "round-thinking" && event.thinking) blocks.push({ type: "thinking", text: String(event.thinking) });
        if (event.type === "round-text" && event.text) blocks.push({ type: "text", text: String(event.text) });
        return event;
      });
      const { held } = turn;
      if (held) {
        const answer = held.tail.blocks;
        // Its last words are its answer, which stands by itself.
        if (blocks.at(-1)?.type === "text" && bare(blocks.at(-1)!.text) === bare(answer.at(-1)?.text)) blocks.pop();
        Object.assign(held, { parts: blocks.map((block) => ({ block })), next: null, failed: "" });
        turn.blocks = [...blocks, ...answer];
      }
      return told;
    },
  };
}
