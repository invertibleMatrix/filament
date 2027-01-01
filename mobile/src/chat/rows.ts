// A chat as its page draws it: a list of rows, each light until it is drawn. A turn is many of them, so that one of six
// hundred calls is no longer to draw than one of six. A row that says what it said is the same object, by which the
// list knows it stands.
import type { PlanLimit } from "../../../src/ui/harness/lib/limit-ask.js";
import type { CallRow } from "../../../src/ui/harness/lib/tool-row.js";
import type { Capsule } from "../../../src/ui/harness/lib/turn-words.js";
import type { footSaid, treeSaid } from "../../../src/ui/harness/lib/turn-foot.js";
import type { failureWords } from "../../../src/ui/harness/lib/failure.js";
import type { RanOn } from "../look/Mark";
import type { IconName } from "../look/shapes";
import { steady } from "../store/store";
import type { Turn } from "./reading";
import type { Coming } from "./running";

/** Where a row leads. */
export type Goes = { chat: string } | { agent: string } | { web: string };
/** A line among a turn's work or between turns. What the app does not know yet is one too, so nothing goes unsaid. */
export type Note = {
  /** Its sign; without one it is a dot. */
  icon?: IconName;
  tone?: "ok" | "warn" | "err" | "accent";
  head?: string;
  words: string;
  facts?: string;
  /** What it opens to, and what that is called. */
  under?: string;
  called?: string;
  goes?: Goes;
  /** The compaction it tells of, by its id, where that can be taken back. */
  undo?: number;
};
export type Letter = { way: string; name: string; subject: string; machine: string; text: string; note: string; at: number; chat: string };
export type Started = { head: string; mode: string; threads: { id: string; title: string; sub: string; on: RanOn }[] };
export type Picture = { alt: string } & ({ ref: string } | { path: string } | { data: string } | { file: string; cwd: string });

type Kinds = {
  note: { note: Note; open: boolean };
  mine: { said: { text: string; files: string[]; pictures: Picture[]; marks: string[] } };
  capsule: { capsule: Capsule; open: boolean };
  brief: { said: { from: string; chat: string; machine: string; text: string }; open: boolean };
  /** A line that opens the turn's work, or a part of it. `bare`: there is nothing behind it. */
  fold: { said: { words: string; counts: string }; open: boolean; bare: boolean };
  text: { words: string; by: "agent" | "filament" };
  thought: { words: string; took: string; open: boolean };
  /** The text or the thought that is written now. The rows after it stand under it as it grows. */
  coming: { coming: Coming; open: boolean };
  /** `round`: the one of its run it was made in, where that is known. */
  call: { call: any; rev: string; round: number | null; live: boolean; open: boolean };
  group: { calls: any[]; rev: string; family: string; open: boolean };
  plan: { items: any[]; live: boolean };
  /** A message sent into its work. */
  steer: { said: { /** Its name in its run, and whether the person can still take it back. */ id: string; waits: boolean; /** It did not come to its agent, or may not have, and nobody sends it again by itself. */ left: boolean; text: string; state: string; tone: string; from: string; action: boolean; files: string[]; pictures: Picture[]; answer: string } };
  letter: { letter: Letter; open: boolean };
  threads: { started: Started };
  pictures: { pictures: Picture[] };
  /** What it drew or published. */
  piece: { piece: { what: "drawing" | "page"; id: string; title: string; /** A page's artifact, "" where that is not told. */ name: string } };
  sites: { sites: { url: string; title: string }[] };
  files: { said: NonNullable<ReturnType<typeof treeSaid>>; open: boolean };
  /** `limit`: what of its agent's plan stopped it. `again`: its message is the person's to send again. */
  fault: { said: ReturnType<typeof failureWords>; limit: PlanLimit | null; again: boolean; open: boolean };
  /** What its agent asks for once its turn is over: a message drawn as a workflow, a plan first, a go for the plan it made, the chat on another machine. `stands`: the person wrote nothing since. */
  offer: { offer: { what: "flow" | "ready" | "move"; words: string } | { what: "plan"; depth: string }; stands: boolean };
  foot: { said: ReturnType<typeof footSaid> };
  /** Work that is not read yet: read as this row is drawn where `more`. */
  reading: { said: { words: string; action: string; more: boolean } };
};
export type Row = { [K in keyof Kinds]: { kind: K; key: string; turn: Turn; /** How far in the turn's work it stands. */ step: 0 | 1 | 2 } & Kinds[K] }[keyof Kinds];
export type RowOf<K extends Row["kind"]> = Extract<Row, { kind: K }>;
export type { CallRow };

/** The run's own objects, known by identity: a call holds maps, and may be long. */
const OWN = new Set(["turn", "call", "calls", "items", "coming"]);
/** The same thing, or a list of the same things. */
export const alike = (a: unknown, b: unknown) => Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((one, i) => Object.is(one, b[i])));

/** The rows with each that says what it did before being the one it was. One that is that already costs no more than a look. */
export function standing(was: readonly Row[] | undefined, now: Row[]): Row[] {
  if (!was?.length) return now;
  const had = new Map(was.filter((row, i) => row !== now[i]).map((row) => [row.key, row as Record<string, any>]));
  const rows = now.map((row, i) => {
    const old = row === was[i] ? row : had.get(row.key);
    if (!old || old === row || old.kind !== row.kind) return row;
    const next = row as Record<string, any>;
    let stands = true;
    for (const name of Object.keys(next)) {
      const piece = OWN.has(name) ? (alike(old[name], next[name]) ? old[name] : next[name]) : steady(old[name], next[name]);
      if (Object.is(piece, old[name])) next[name] = piece;
      else stands = false;
    }
    return stands ? (old as Row) : row;
  });
  return rows.length === was.length && rows.every((row, i) => row === was[i]) ? (was as Row[]) : rows;
}
