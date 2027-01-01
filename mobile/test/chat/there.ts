// A chat on a machine, both played: its turns as the machine would answer them (src/http/admin/sessions.js), their runs'
// logs, and every address the phone asked.
import { Refused, type Send } from "../../src/acts/send";
import { pieces } from "../composer/pieces";
import { createWaits } from "../../src/asks/waiting";
import { createOpenChats, movedBy } from "../../src/chat/open";
import type { Picture, Row } from "../../src/chat/rows";
import { createOutbox } from "../../src/composer/outbox";
import type { Mine } from "../../src/machines/mine";
import type { Feed } from "../../src/store/feeds";
import { createStore } from "../../src/store/store";
import { createWritten } from "../../src/store/written";
import type { Line } from "../../src/wire/line";
import { feedOf } from "../chats/given";

export const KEY = "m:pc/chat:c";
export type Event = Record<string, unknown> & { type: string };
/** An answer of a test's own that is a refusal. */
export class Refusal {
  constructor(readonly status: number) {}
}
type Work = { says?: string; thinks?: string; calls?: string[] }[];

/** One turn as it is sent. `events`: its run's log, a round after another; `work`: what its messages said. */
export const turn = (n: number, { ask = `Ask ${n}`, answer = `Answer ${n}`, ...more }: Record<string, unknown> = {}) => ({
  n, turnId: n, user: { role: "user", content: [{ type: "text", text: ask }] },
  final: { role: "assistant", content: [{ type: "text", text: answer }] }, run: true, requestIds: [`r${n}`],
  startedAt: 1_800_000_000_000 + n * 60_000, endedAt: 1_800_000_030_000 + n * 60_000, workCount: 1, tally: { calls: 1, legs: 1 },
  facts: { model: "claude-opus-5-6", upstream: "anthropic" }, ...more,
});
/** A run's log of these rounds, told in the order given, and of the one that answered. Each says how much was said and thought before it. */
export const logOf = (worked: readonly (readonly Event[])[]): Event[] => logged([...worked, [{ type: "round-text" }]]);
const logged = (rounds: readonly (readonly Event[])[]): Event[] =>
  [{ type: "run-start" }, ...rounds.flatMap((events, i) => [{ type: "round-start", round: i + 1, blocksBefore: rounds.slice(0, i).flat().filter((event) => event?.type === "round-text" || event?.type === "round-thinking").length }, ...events.map((event) => ({ round: i + 1, ...event }))]), { type: "run-end", status: "done" }].map((event, i) => ({ n: i + 1, ts: 1_800_000_000_000 + i * 1000, ...event }));
/** A call from its start to its end. */
export const call = (id: string, name: string, card: Record<string, unknown> = {}, end: Record<string, unknown> = {}): Event[] => [
  { type: "tool-start", id, name, card: { kind: "shell", title: name, ...card } },
  { type: "tool-end", id, name, ok: true, ms: 1200, preview: "done", chars: 4, ...end },
];
const message = ({ says, thinks, calls = [] }: Work[number]) => ({
  role: "assistant",
  content: [...(thinks ? [{ type: "thinking", thinking: thinks }] : []), ...(says ? [{ type: "text", text: says }] : []), ...calls.map((id) => ({ type: "tool_use", id, name: "Bash", input: {} }))],
  ...(calls.length ? { tools: calls.map((id) => ({ id, name: "Bash", card: { kind: "shell", title: "Bash" }, result: "kept", resultChars: 4 })) } : {}),
});

export function there({ turns = [turn(1)], logs = {}, works = {}, bounds = [], changes = {}, rest = {}, page, line: by }: {
  turns?: any[]; logs?: Record<number, Event[]>; works?: Record<number, Work>; bounds?: any[]; changes?: Record<number, unknown>; rest?: Record<string, unknown>; /** What the phone kept of it. */ page?: unknown; /** The line a run is followed on, and whose standing it is. */ line?: Pick<Line, "standing" | "follow">;
} = {}) {
  const has = { turns, logs, works, bounds, changes, rest, version: 1, /** How long an answer takes. */ slow: 0 };
  const asked: string[] = [];
  /** The turns there were at each version it told. */
  const told = new Map<string, any[]>();
  const shown: (string | null)[] = [];
  const standing = createStore<{ state: string }>({ state: "live" });
  const feeds = createStore<{ by: Record<string, Feed> }>({ by: { pc: feedOf([{ id: "chat:c", chain: "c", when: 1 }]) } });
  const pages: unknown[] = page ? [page] : [];
  /** Answers of a test's own, by the start of their address, or what makes one of it. An error is a line that broke; undefined, nothing there. */
  const answers: Record<string, unknown> = {};
  function answer(path: string): unknown {
    const own = Object.keys(answers).find((start) => path.startsWith(start));
    if (own !== undefined) return typeof answers[own] === "function" ? answers[own](path) : answers[own];
    const at = new URL(path, "https://c");
    const n = Number(/\/turns\/(\d+)\//.exec(at.pathname)?.[1] ?? /\/runs\/r(\d+)\//.exec(at.pathname)?.[1] ?? at.searchParams.get("turn"));
    if (at.pathname.endsWith("/transcript")) {
      const [from, before, size] = ["from", "before", "page"].map((name) => Number(at.searchParams.get(name)) || 0);
      const some = has.turns.filter((t) => (!before || t.n < before!) && (!from || t.n >= from!)).slice(from ? 0 : -(size || Infinity));
      const [first, last] = [some[0]?.n ?? 0, some.at(-1)?.n ?? 0];
      const version = `v.${has.version}`;
      const since = told.get(at.searchParams.get("written") ?? "");
      told.set(version, has.turns);
      // To one that says what it holds, the turns that moved since, and the names of all.
      const moved = since ? { written: at.searchParams.get("written"), ids: some.map((t) => t.turnId), runs: some.filter((t) => t.run).map((t) => t.turnId), turns: some.filter((t) => !since.includes(t)) } : { turns: some };
      return { version, ...moved, earlier: has.turns.filter((t) => t.n < first).length, boundaries: has.bounds.filter((b) => { const by = b.type === "settings" ? b.beforeTurn - 1 : b.afterTurn; return !(by < first - (from || before ? 0 : 1)) && !(by > last); }), ...has.rest };
    }
    if (at.pathname.endsWith("/events")) return has.logs[n] ? { events: Number(at.searchParams.get("since")) ? [] : has.logs[n] } : undefined;
    if (at.pathname.endsWith("/work")) return { n, from: 0, next: null, total: has.works[n]?.length ?? 0, work: (has.works[n] ?? []).map(message) };
    if (at.pathname.endsWith("/changes")) return has.changes[n] ?? { totals: { files: 0 }, files: [], rounds: [] };
    return undefined;
  }
  const line = {
    standing: by?.standing ?? standing,
    follow: by?.follow,
    async request(path: string, { file = false } = {}) {
      asked.push(path);
      if (has.slow) await new Promise((done) => setTimeout(done, has.slow));
      const said = await answer(path);
      if (said instanceof Error) throw said;
      if (said instanceof Refusal) return { status: said.status, headers: {}, body: "{}", file: null };
      if (file) return { status: said ? 200 : 404, headers: {}, body: "", file: said ? `file:///${path}` : null };
      return { status: said === undefined ? 404 : 200, headers: {}, body: JSON.stringify(said ?? { error: "Not here" }), file: null };
    },
  };
  const kept = { page: async () => pages.at(-1) ?? null, keepPage: async (_machine: string, _chain: string, page: unknown) => void pages.push(page) };
  const wire = { at: (id: string) => (id === "pc" ? line : undefined), show: async (_machine: string | null, chain: string | null) => void shown.push(chain) };
  const chats = createOpenChats({ wire: wire as never, kept: kept as never, feeds });
  return {
    has, asked, shown, standing, feeds, pages, answers, chats, chat: chats.at(KEY)!,
    /** What was asked since, by what of it a test looks at. */
    took: (what: RegExp) => asked.splice(0).flatMap((path) => what.exec(path)?.[0] ?? []),
    /** The chat's machine tells that it moved. */
    moved(when: number) {
      has.version++;
      feeds.set(({ by }) => ({ by: { ...by, pc: feedOf([{ id: "chat:c", chain: "c", when }]) } }));
    },
  };
}

/** What the phone sends to that machine, through its own outbox. `says`: its answers by the end of what is asked, a refusal among them once. */
export function sends({ feeds }: Pick<ReturnType<typeof there>, "feeds">) {
  const asked: { ask: string; body: any }[] = [];
  const says: Record<string, unknown> = {};
  const send: Send = async (machine, path, { method = "GET", body } = {}) => {
    const ask = `${method} ${path}`;
    if (method !== "GET") asked.push({ ask, body });
    const key = Object.keys(says).find((end) => ask.endsWith(end));
    const said = key === undefined ? undefined : says[key];
    if (said instanceof Refused) {
      delete says[key!];
      throw said;
    }
    return { at: machine, said: (await said) ?? (path.endsWith("/turns") ? { turn: 9, run: "r9" } : {}) };
  };
  const box = createOutbox({ written: createWritten({ words: [], write: async () => {} } as never), send, feeds, moved: movedBy, pieces: pieces().here });
  return { box, says, mine: { box, send, waits: createWaits(feeds) } as unknown as Mine, /** What was sent since. */ did: () => asked.splice(0).map(({ ask, body }) => [ask.replace("/sessions/c/", ""), body]) };
}

/** Everything that is under way, come to its end: the phone's waits are played. */
export const settle = async (ms = 1000) => { await jest.advanceTimersByTimeAsync(ms); };

const pictureWords = (pictures: readonly Picture[]) => pictures.map((one) => ("ref" in one ? one.ref : one.alt)).join(", ");
/** A row as a line of a test: its kind, how far in it stands, and what it says. */
export function said(row: Row): string {
  const words = (): unknown => {
    switch (row.kind) {
      case "note": return [row.note.icon && `(${row.note.icon})`, row.note.head, row.note.words, row.note.facts && `· ${row.note.facts}`, row.note.under?.trim() && `[${row.note.called}: ${row.note.under}]`, row.note.goes && `→ ${JSON.stringify(row.note.goes)}`].filter(Boolean).join(" ");
      case "mine": return [row.said.text, ...row.said.files, pictureWords(row.said.pictures), ...row.said.marks].filter(Boolean).join(" | ");
      case "fold": return [row.said.words, row.said.counts].filter(Boolean).join(" · ");
      case "text":
      case "thought": return row.words;
      case "coming": return `${row.coming.block.type}, ${row.coming.now.get().words}`;
      case "call": return `${row.call.id} ${row.call.state}`;
      case "group": return row.calls.map((one) => one.id).join(" ");
      case "plan": return row.items.map((item) => item.text ?? item.content).join(" / ");
      case "steer": return [row.said.from, row.said.text, row.said.state].filter(Boolean).join(" | ");
      case "letter": return [row.letter.way, row.letter.name, row.letter.subject, row.letter.text].join(" | ");
      case "threads": return row.started.threads.map((one) => one.title).join(" / ");
      case "pictures": return pictureWords(row.pictures);
      case "piece": return `${row.piece.what} ${row.piece.title}`;
      case "sites": return row.sites.map((site) => site.url).join(" ");
      case "files": return row.said.head;
      case "fault": return row.said.head;
      case "foot": return row.said.when && row.said.meta.map((fact) => fact.text).join(" · ");
      case "reading": return row.said.words;
      case "capsule": return JSON.stringify(row.capsule);
      case "brief": return `${row.said.from}: ${row.said.text}`;
    }
  };
  return `${"  ".repeat(row.step)}${row.kind}: ${String(words() ?? "")}`;
}
