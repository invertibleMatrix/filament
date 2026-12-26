import type { Request } from "../../modules/filament-transport";
import type { InboxChat } from "../model/inbox/read";
import { record, sessionPath } from "../model/session";

type Project = { to: string } | { outside: true } | { folder: string } | { undo: string } | { cancel: true };
type Tree = { place: string } | { name: string; omit?: string[] } | { back: string };
export type Move = { kind: "project"; target: Project } | { kind: "worktree"; target: Tree };
type Data = Record<string, unknown>;
type Fetch = (path: Request["path"], body?: object) => Promise<Data>;
type Plan = {
  copies?: { path: string; on: boolean; missing: boolean; size: number }[];
  detail: string; blocked?: boolean; key: string; request: Request;
  result: (out: Data) => "done" | "queued" | "unknown" | "left";
};

function word(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Missing move detail");
  return value;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Missing move list");
  return value;
}
function lines(...parts: unknown[]) {
  return parts.filter(Boolean).join("\n");
}

export async function worktrees(chat: InboxChat, get: Fetch) {
  const chain = chat.there.chain;
  const head = await get(`${sessionPath(chain)}/transcript?work=held&limit=1`);
  if (head.chainId !== chain || head.away || "remote" in head || head.live || head.paused) throw new Error("Chat busy");
  const cwd = word(head.cwd);
  const git = await get(`/api/git/places?cwd=${encodeURIComponent(cwd)}`);
  if (git.ok !== true) throw new Error("No repository");
  const all = list(git.places).map(record).filter((r) => r.ok && !r.missing);
  const normalized = (path: string) => path.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();
  const current = normalized(cwd);
  const here = all.map((r) => normalized(word(r.path))).filter((p) => current === p || current.startsWith(p + "/"))
    .sort((a, b) => b.length - a.length)[0];
  const places = all.filter((r) => normalized(word(r.path)) !== here).map((r) => ({
    path: word(r.path), label: [r.name, r.branch].filter(Boolean).join(" · ") || word(r.path),
  }));
  const previous = list(head.boundaries ?? []).map(record).find((b) => b.type === "moved" && b.undoable === true);
  const back = previous && { id: word(previous.id), from: word(previous.from), to: word(previous.to), files: previous.files };
  return { cwd, places, back };
}

export async function movePlan(chat: InboxChat, action: Move, get: Fetch, tab: string): Promise<Plan> {
  const chain = chat.there.chain;
  const root = sessionPath(chain);
  if (action.kind === "project") {
    const target = action.target;
    const path = `/api/memory/sessions/${encodeURIComponent(chain)}/move` as const;
    if ("cancel" in target) {
      const now = await get(`/api/memory/sessions?limit=1&kind=interactive,fork,team&ids=${encodeURIComponent(chain)}`);
      const row = record(list(now.sessions)[0]);
      const waiting = record(row.moveWaits);
      if (row.id !== chain || row.away || row.project !== chat.projectId || waiting.name !== chat.moveWaits)
        throw new Error("Move changed");
      return {
        detail: "Cancel the pending move to " + word(waiting.name) + ". This cancels the current request even if replaced.",
        key: JSON.stringify(waiting), request: { method: "POST", path, tab, body: JSON.stringify(target) },
        result: (out) => out.id === chain && out.cancelled === true && out.name === waiting.name ? "done" : "unknown",
      };
    }
    // Older hosts treat 'project' as an immediate move, including on a preview.
    const p = await get(path, { ...target, preview: true });
    if (p.id !== chain || p.from !== chat.projectId || p.lead || p.from === p.to ||
        ("to" in target && p.to !== target.to) || ("undo" in target && p.undo !== target.undo) ||
        ("folder" in target && p.folder !== target.folder) || typeof p.waiting !== "boolean")
      throw new Error("Wrong project");
    const version = word(p.version);
    const memories = list(p.memories).map(record);
    if (p.items !== memories.length || !word(p.to)) throw new Error("Missing memories");
    const reset = list(p.reset).map(word);
    const links = list(p.detach ?? []).map(word);
    const details = lines(
      [p.fromName, "→", word(p.name)].join(" "), word(p.fromCwd), "→ " + word(p.cwd),
      p.resolvedCwd && p.resolvedCwd !== p.cwd && "Resolves to " + p.resolvedCwd,
      p.make && "Creates the destination project.",
      "Files stay in the original folder. The next turn uses the destination’s permissions.",
      "Permissions · " + [p.fromPermissions, p.permissions].map((v) => typeof v === "string" ? v : JSON.stringify(v)).join(" → "),
      reset.length && "Reset · " + reset.join(", "),
      p.handoff && "The agent starts a new session with a handoff.",
      p.worktree && "The thread leaves its worktree behind. This cannot be undone.",
      links.length && "Detach linked chats · " + links.join(", ") + ". This cannot be undone.",
      "undo" in target && "Previously cleared approvals and settings stay cleared.",
      p.waiting && "Moves after this turn finishes. Memories added later stay behind.",
      "The computer can finish this action even if control moves.",
      memories.length && "Memories moving · " + memories.length,
      ...memories.map((m) => word(m.kind) + " · " + word(m.text)),
    );
    return {
      detail: details, key: JSON.stringify(p),
      request: { method: "POST", path, tab, body: JSON.stringify("undo" in target ? target : { ...target, version }) },
      result: (out) => out.id !== chain || out.from !== p.from || out.to !== p.to || out.cwd !== p.cwd ? "unknown"
        : out.queued === true ? "queued" : out.items === p.items ? "done" : "unknown",
    };
  }

  const target = action.target;
  if ("back" in target) {
    const { back, cwd } = await worktrees(chat, get);
    if (!back || back.id !== target.back) throw new Error("Move expired");
    return {
      detail: lines(back.to + " → " + back.from, cwd, "Return this chat and " + back.files +
        " files. The computer may remove the worktree it created if still unused."),
      key: JSON.stringify([cwd, back]),
      request: { method: "writerPost", path: `${root}/move/back` as const, tab, body: JSON.stringify({ id: back.id }) },
      result: (out) => out.ok === true && out.cwd ? out.left ? "left" : "done" : "unknown",
    };
  }
  const query = "place" in target ? "place=" + encodeURIComponent(word(target.place)) : "name=" + encodeURIComponent(word(target.name));
  const p = await get(`${root}/move?${query}`);
  const from = record(p.from), to = record(p.to);
  const blocked = list(p.blocked).map(word);
  if ("place" in target ? to.place !== target.place || to.new !== false : to.new !== true)
    throw new Error("Wrong worktree");
  const goes = list(p.goes).map(record);
  const files = goes.map((file) => word(file.path));
  const stays = list(p.stays).map(record);
  const running = list(p.running).map(record);
  const ignored = record(p.ignored);
  const paths = list(ignored.names).map(word);
  const label = (file: Data) => [file.oldPath, word(file.path)].filter(Boolean).join(" → ");
  let copies: Plan["copies"];
  if ("name" in target && !blocked.length) {
    const t = await get(`/api/git/places/template?cwd=${encodeURIComponent(word(from.cwd))}`);
    if (!t.ok || t.place !== from.place) throw new Error("Wrong copy template");
    copies = list(t.entries).map((v) => {
      const entry = record(v);
      const path = word(entry.path);
      return { path, missing: !!entry.missing, on: !entry.missing && !target.omit?.includes(path), size: Number(entry.bytes) || 0 };
    });
  }
  const toTree = "place" in target ? target : { name: target.name, copy: copies?.filter((c) => c.on).map((c) => c.path) ?? [] };
  return {
    copies,
    key: JSON.stringify([p, copies]), blocked: !!blocked.length,
    detail: lines(...blocked, word(from.cwd), "→ " + (blocked.length ? to.cwd || to.name : word(to.cwd)),
      to.new ? "Create a worktree and branch " + to.branch + " from the current commit." :
        "Branch · " + (to.branch || "detached"),
      "Committed changes stay on their branch.",
      "Moving · " + files.length, ...goes.map(label),
      stays.length && "Staying here", ...stays.map((f) => label(f) + " · " + word(f.why)),
      p.others && "Other changes staying here · " + p.others,
      paths.length && "Ignored · " + paths.join(", ") + (ignored.more ? " and " + ignored.more + " more" : ""),
      ...running.map((r) => "Still running here · " + word(r.command))),
    request: { method: "writerPost", path: `${root}/move` as const, tab, body: JSON.stringify({ to: toTree, files }) },
    result: (out) => out.ok === true && out.cwd === to.cwd && record(out.move).type === "moved" &&
      record(out.move).files === files.length ? "done" : "unknown",
  };
}
