// The left bar as the lines it is drawn in, top to bottom: data in, lines out. A line names its chat and where it stands;
// what the chat says of itself its row reads by itself, so a step more changes no line.
import type { Desk, Family, Group, Under, View } from "./types";

/**
 * Where a row stands on the lines that join a lead to its threads: its step in, 0 for the lead; whether its next stands
 * under it (`lead`); whether it is the last at its step (`last`); and the steps before its own whose lines go on past it
 * (`past`, a bit each).
 */
export type Branch = { step: number; lead: boolean; last: boolean; past: number };
export type Line =
  | { kind: "section"; id: string; title: "Now" | "Pinned" | "Spaces" | "Projects" | "Library"; waiting: number; open: boolean; quiet: boolean }
  /** No machine is paired. */
  | { kind: "alone"; id: string }
  /** A machine whose chats the phone never heard. */
  | { kind: "unheard"; id: string; machine: string }
  | { kind: "group"; id: string; group: Group }
  | { kind: "now"; id: string; chat: string; group: Group; lead: boolean }
  /** `elsewhere`: on another machine than its lead. */
  | ({ kind: "under"; id: string; chat: string; of: string; elsewhere: boolean } & Branch)
  | { kind: "earlier"; id: string; n: number }
  /** `threads`: how many it has, folded or not, and `stack` those whose marks it wears while they are folded. */
  | ({ kind: "chat"; id: string; chat: string; of: string; threads: number; stack: readonly string[]; said: string } & Branch)
  | ({ kind: "finished"; id: string; chat: string; n: number; open: boolean; now: boolean } & Branch)
  | { kind: "project"; id: string; project: string; open: boolean }
  | { kind: "older"; id: string; project: string; n: number; shown: number }
  | { kind: "space"; id: string; space: string }
  | { kind: "library"; id: string; entry: string };

const GROUPS: readonly Group[] = ["needs", "works", "done"];
const NONE: readonly string[] = [];
/** The projects that stand open where nothing was set by hand, and the rows of one drawn at first: the desktop's. */
const OPEN_FIRST = 2;
export const ROWS_SHOWN = 50;

/** How each of a lead's rows stands under it, by their steps in. */
export function branches(steps: readonly number[]): Branch[] {
  const goesOn = (from: number, step: number) => {
    for (let i = from + 1; i < steps.length && steps[i]! >= step; i++) if (steps[i] === step) return true;
    return false;
  };
  return steps.map((step, i) => {
    let past = 0;
    for (let s = 1; s < step; s++) if (goesOn(i, s)) past |= 1 << s;
    return { step, lead: (steps[i + 1] ?? 0) > step, last: !goesOn(i, step), past };
  });
}

export function barLines(desk: Desk, view: View): Line[] {
  if (!desk.machines) return [];
  if (!desk.machines.length) return [{ kind: "alone", id: "alone" }];
  const lines: Line[] = [];
  const runsAt = (key: string) => desk.chats[key]?.runs?.name;
  const section = (title: Extract<Line, { kind: "section" }>["title"], waiting = 0, open = true, quiet = false) =>
    lines.push({ kind: "section", id: title, title, waiting, open, quiet });

  /** What stands under a lead: its threads, then the line its finished ones are behind, and those where it is open. */
  function under({ key, threads, finished }: Pick<Family, "key" | "threads" | "finished">, row: (one: Under, at: Branch) => Line, at: string) {
    const open = view.finished.includes(key);
    const all: (Under | null)[] = [...threads, ...(finished.length ? [null] : []), ...(open ? finished : [])];
    const stands = branches(all.map((one) => one?.step ?? 1));
    all.forEach((one, i) => lines.push(one ? row(one, stands[i]!) : { kind: "finished", id: `${at}${key}/finished`, chat: key, n: finished.length, open, now: at === "now/", ...stands[i]! }));
  }
  function family(one: Family, at: string) {
    const { key, of, threads, finished, stack, said } = one;
    const n = threads.length + finished.length;
    const lead = n > 0 && view.open.includes(key);
    lines.push({ kind: "chat", id: at + key, chat: key, of, threads: n, stack: lead ? NONE : stack, said, step: 0, lead, last: true, past: 0 });
    if (lead) under(one, ({ key: chat, of = "" }, stands) => ({ kind: "chat", id: at + chat, chat, of, threads: 0, stack: NONE, said: "", ...stands }), at);
  }

  section("Now", desk.needs, view.nowOpen, desk.quiet);
  for (const group of GROUPS) {
    const rows = desk.now.filter((row) => row.group === group);
    if (rows.length) lines.push({ kind: "group", id: `now/${group}`, group });
    for (const row of rows) {
      lines.push({ kind: "now", id: `now/${row.key}`, chat: row.key, group, lead: row.threads.length + row.finished.length > 0 });
      under(row, ({ key: chat, of = "" }, stands) => ({ kind: "under", id: `now/${chat}`, chat, of, elsewhere: runsAt(chat) !== runsAt(row.key), ...stands }), "now/");
    }
  }
  if (desk.earlier) lines.push({ kind: "earlier", id: "now/earlier", n: desk.earlier });

  if (desk.pinned.length) section("Pinned");
  for (const one of desk.pinned) family(one, "pinned/");
  section("Spaces");
  for (const { id } of desk.spaces) lines.push({ kind: "space", id: `space/${id}`, space: id });
  section("Projects");
  for (const id of desk.unheard) lines.push({ kind: "unheard", id: `unheard/${id}`, machine: id });
  desk.projects.forEach((project, i) => {
    const open = view.projects[project.id] ?? i < OPEN_FIRST;
    lines.push({ kind: "project", id: `project/${project.id}`, project: project.id, open });
    if (!open) return;
    const shown = view.older[project.id] ?? ROWS_SHOWN;
    for (const one of project.rows.slice(0, shown)) family(one, "");
    if (project.rows.length > shown) lines.push({ kind: "older", id: `older/${project.id}`, project: project.id, n: project.rows.length - shown, shown });
  });
  section("Library");
  for (const { id } of desk.library) lines.push({ kind: "library", id: `library/${id}`, entry: id });
  return lines;
}

const alike = (a: unknown, b: unknown) =>
  Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));

/** `next`, with each line that says what it said before being the one from before: only a line that moved is drawn again. */
export function keepLines(was: Line[] | undefined, next: Line[]): Line[] {
  if (!was) return next;
  const before = new Map(was.map((line) => [line.id, line]));
  const kept = next.map((line) => {
    const old = before.get(line.id);
    return old && old.kind === line.kind && Object.entries(line).every(([key, value]) => alike(value, old[key as keyof Line])) ? old : line;
  });
  return kept.length === was.length && kept.every((line, i) => line === was[i]) ? was : kept;
}
