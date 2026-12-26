// The left bar as the lines it is drawn in, top to bottom: data in, lines out. A line names its chat and where it stands;
// what the chat says of itself its row reads by itself, so a step more changes no line.
import type { Desk, Group, View } from "./types";

/** Where a row stands on the lines that join a lead to its threads. */
export type Place = "lead" | "thread" | "last" | "alone";
export type Line =
  | { kind: "section"; id: string; title: "Now" | "Pinned" | "Spaces" | "Projects" | "Library"; waiting: number; open: boolean }
  | { kind: "group"; id: string; group: Group }
  | { kind: "now"; id: string; chat: string; group: Group; place: Place }
  | { kind: "under"; id: string; chat: string; place: Place }
  | { kind: "chat"; id: string; chat: string; place: Place; threads: readonly string[] }
  | { kind: "finished"; id: string; chat: string }
  | { kind: "project"; id: string; project: string; open: boolean }
  | { kind: "space"; id: string; space: string }
  | { kind: "library"; id: string; entry: string }
  | { kind: "limits"; id: string };

const GROUPS: readonly Group[] = ["needs", "works", "done"];
const NONE: readonly string[] = [];

export function barLines(desk: Desk, view: View): Line[] {
  const lines: Line[] = [];
  const here = (key: string) => !!desk.chats[key] && (!view.machine || desk.chats[key].machine === view.machine);
  const section = (title: Extract<Line, { kind: "section" }>["title"], waiting = 0, open = true) =>
    lines.push({ kind: "section", id: title, title, waiting, open });

  function family(key: string, at: string) {
    const chat = desk.chats[key];
    const threads = chat.threads?.filter((thread) => desk.chats[thread]) ?? NONE;
    const open = threads.length > 0 && view.open.includes(key);
    lines.push({ kind: "chat", id: at + key, chat: key, place: open ? "lead" : "alone", threads });
    if (!open) return;
    threads.forEach((thread, i) =>
      lines.push({ kind: "chat", id: at + thread, chat: thread, threads: NONE, place: !chat.finished && i === threads.length - 1 ? "last" : "thread" }));
    if (chat.finished) lines.push({ kind: "finished", id: at + key + "/finished", chat: key });
  }

  const now = desk.now.filter((row) => here(row.chat));
  section("Now", now.filter((row) => row.group === "needs").length, view.nowOpen);
  if (view.nowOpen)
    for (const group of GROUPS) {
      const rows = now.filter((row) => row.group === group);
      if (rows.length) lines.push({ kind: "group", id: "now/" + group, group });
      for (const { chat, under } of rows) {
        const threads = under.filter((thread) => desk.chats[thread]);
        lines.push({ kind: "now", id: "now/" + chat, chat, group, place: threads.length ? "lead" : "alone" });
        threads.forEach((thread, i) => lines.push({ kind: "under", id: "now/" + thread, chat: thread, place: i === threads.length - 1 ? "last" : "thread" }));
      }
    }

  const pinned = desk.pinned.filter(here);
  if (pinned.length) section("Pinned");
  for (const key of pinned) family(key, "pinned/");
  section("Spaces");
  for (const { id } of desk.spaces) lines.push({ kind: "space", id: "space/" + id, space: id });
  section("Projects");
  const apart = new Set(pinned);
  for (const project of desk.projects) {
    const open = view.projects.includes(project.id);
    lines.push({ kind: "project", id: "project/" + project.id, project: project.id, open });
    if (open) for (const key of project.rows) if (here(key) && !apart.has(key)) family(key, "");
  }
  section("Library");
  for (const { id } of desk.library) lines.push({ kind: "library", id: "library/" + id, entry: id });
  if (desk.limits.length) lines.push({ kind: "limits", id: "limits" });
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
