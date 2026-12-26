import { listed, type Row } from "../../../../src/ui/rules/lists.js";
import { deskMarks, listedNow, NOW_GROUPS, type NowGroup } from "../../../../src/ui/rules/now.js";
import { located } from "./places";
import type { Space } from "../library";
import type { Inbox, InboxChat } from "./read";

type Activity = { chain: string; key: string; group: NowGroup; at: number; thread: null; seen: boolean };
type ChatLine = { kind: "chat"; chat: InboxChat; depth: number; behind?: string };
type Line = ChatLine | { kind: "finished"; rows: ChatLine[]; depth: number; key: string };
export type ProjectSite = { machine: InboxChat["machine"]; id: string; name: string; space?: Space; canRestore?: boolean; spaceKnown: boolean; outside?: boolean; archived?: boolean };
export type ProjectInfo = { sites: ProjectSite[]; now: number; pinned: number };
type ProjectLine = Line | { kind: "heading"; title: string; key: string; project?: ProjectInfo };
export type InboxLine = (Line & { group: NowGroup }) | (ProjectLine & { owner: string });

function activity(chat: InboxChat): Activity {
  return {
    key: chat.key,
    chain: chat.key,
    group: chat.group ?? "done",
    at: chat.last?.at || chat.when,
    thread: null,
    seen: !chat.fresh && !chat.unread && !chat.last?.failed,
  };
}

export function inboxLists(machines: Inbox[], hidden = new Set<string>(), byMachine = false, foldNow = false) {
  const desk = { here: { machine: "" }, machines };
  const chats = new Map(machines.flatMap((m) => m.recent.map((chat) => [chat.key, located(chat, m.folders)] as const)));
  const rows: Record<NowGroup, Activity[]> = { needs: [], works: [], done: [] };
  for (const chat of chats.values()) {
    if (chat.group && !hidden.has(chat.machine.id)) rows[chat.group].push(activity(chat));
  }
  for (const group of NOW_GROUPS) rows[group].sort((a, b) => b.at - a.at);
  const current = listedNow(desk, rows, {
    hidden,
    made: activity,
    settled: (row) => row.group === "done" && row.seen,
  });
  const rest = listed(desk, { hidden, marks: deskMarks(rows), inNow: foldNow ? new Set<string>() : current.shown, byMachine });

  const now: (Line & { group: NowGroup })[] = [];
  for (const group of NOW_GROUPS) {
    for (const { row, threads } of current[group]) {
      const chat = chats.get(row.chain);
      if (!chat) continue;
      now.push({ group, kind: "chat", chat, depth: 0 });
      const finished: ChatLine[] = [];
      for (const child of threads) {
        const thread = chats.get(child.row.chain);
        if (!thread) continue;
        const line: ChatLine = { kind: "chat", chat: thread, depth: child.step };
        if (child.behind) finished.push(line);
        else now.push({ ...line, group });
      }
      if (finished.length) now.push({ group, kind: "finished", rows: finished, depth: 1, key: row.key });
    }
  }

  const info = new Map<string, ProjectInfo>();
  const seen = new Set<string>();
  function place(chat: InboxChat, section: "home" | "now" | "pinned") {
    if (chat.shelved || chat.aside || chat.away || chat.runsOn || hidden.has(chat.machine.id)) return;
    const key = !byMachine && chat.merge ? "repo:" + chat.merge
      : "m:" + chat.machine.id + "/project:" + (chat.projectId || chat.project || "none");
    let project = info.get(key);
    if (!project) {
      project = { sites: [], now: 0, pinned: 0 };
      info.set(key, project);
    }
    if (section !== "home") project[section]++;
    const site = JSON.stringify([key, chat.machine.id, chat.projectId]);
    if (chat.projectId && !seen.has(site)) {
      const source = machines.find((m) => m.id === chat.machine.id);
      const spaces = source?.spaces;
      project.sites.push({
        machine: chat.machine, id: chat.projectId, name: chat.project, spaceKnown: !!spaces,
        archived: source?.projects?.get(chat.projectId)?.archived, outside: source?.projects?.get(chat.projectId)?.outside,
        space: spaces?.projects.get(chat.projectId), canRestore: spaces?.deleted.has(chat.projectId),
      });
      seen.add(site);
    }
  }
  if (!foldNow) for (const item of now) {
    if (item.kind === "chat") place(item.chat, "now");
    else for (const line of item.rows) place(line.chat, "now");
  }

  const other: (ProjectLine & { owner: string })[] = [];
  function add(owner: string, group: Row<InboxChat>[], depth = 0, behind?: string) {
    for (const row of group) {
      place(row.chat, owner ? "home" : "pinned");
      other.push({ kind: "chat", owner, chat: chats.get(row.chat.key) ?? row.chat, depth, behind });
      add(owner, row.threads, depth + 1, behind);
      add(owner, row.finished, depth + 1, row.chat.key);
    }
  }
  if (rest.pinned.length) {
    other.push({ kind: "heading", key: "pinned", title: "Pinned", owner: "" });
    add("", rest.pinned);
  }
  for (const project of rest.projects) {
    const owner = project.machines[0]?.id ?? "";
    other.push({ kind: "heading", key: project.key, title: project.name || "Other chats", owner });
    add(owner, project.rows);
  }
  for (const line of other) {
    if (line.kind === "heading" && info.has(line.key)) line.project = info.get(line.key);
  }
  return { now, chats: other };
}
