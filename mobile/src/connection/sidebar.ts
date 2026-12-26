import { chatKey, idOf } from "../../../src/ui/rules/family.js";
import type { Device, FilamentTransport, Request } from "../../modules/filament-transport";
import type { InboxChat } from "../model/inbox/read";
import { record, sessionPath } from "../model/session";
import { movePlan, worktrees, type Move } from "./move";
import { locked, type Draft } from "./turns/draft";
import { readSpaces } from "../model/library";
import type { Grant } from "./turns/steer";

type Simple = "delete" | "pin" | "unread" | "archive" | "child" | "detach" | "fork" | "restore";
export const watcherRequest = "Propose a watcher that reviews each turn of this chat against what I asked for, and guides it when it drifts. Use the space tool's supervisor example.";
export type Action = Move | { kind: "places" } | { kind: "watch" } | { [K in Simple]: { kind: K } }[Simple]
  | { kind: "rename"; title: string };
type Target = Grant & { native: FilamentTransport; device: Device; chat: InboxChat; draft?: Draft };
let sequence = 0;

function planned(value: unknown) {
  const row = record(value);
  const id = idOf(row.id);
  if (!id) throw new Error("Unknown thread");
  const title = typeof row.title === "string" ? row.title || id : id;
  const folder = row.folder ? record(row.folder) : undefined;
  if (folder && typeof folder.away !== "boolean") throw new Error("Unknown folder state");
  const detail = [row.branch, row.base && "from " + row.base,
    typeof row.ahead === "number" && "+" + row.ahead,
    folder && (folder.away ? "Put away folder, keep branch" : "Keep folder · " + folder.why),
  ].filter(Boolean).join(" · ");
  return { id, title, detail };
}

export function draftBlock(draft: Draft, action: Action) {
  const value = draft.get();
  if (action.kind === "delete" && (locked(value) || value.queue?.length || value.steering?.status === "waiting"))
    return "Finish or clear pending messages first";
  if (action.kind === "watch") {
    if (locked(value) || value.steering) return "Finish the pending message first";
    if ([value.text, watcherRequest].filter(Boolean).join("\n\n").length > 65536) return "Shorten the draft first";
  }
  if ((action.kind === "project" && !("cancel" in action.target)) || action.kind === "worktree" || action.kind === "places") {
    if (locked(value) || value.queue?.length || value.steering?.status === "waiting") return "Finish or clear pending messages first";
  }
}

export function sidebar({ native, device, chat, grant, editor, draft }: Target, action: Action) {
  const chain = chat.there.chain;
  const path = sessionPath(chain);
  const writer = editor.writer;
  let closed = false, sent = false;
  let pending = "";
  const restoring = action.kind === "restore";
  const active = () => !closed && !editor.signal.aborted &&
    (restoring ? chat.history === "Archived" : !chat.history) && !chat.away && !chat.runsOn &&
    chat.machine.scope === "full" && chat.machine.status === "online" && chat.machine.id === device.machineId &&
    chat.key === chatKey(device.machineId, chain) && writer.owns(grant, device, chain) && writer.canSend(grant);
  function close() {
    closed = true;
    if (pending) native.cancel(pending);
    editor.signal.removeEventListener("abort", close);
  }
  editor.signal.addEventListener("abort", close);

  async function get(url: Request["path"], body?: object) {
    if (!active()) throw new Error("Lost control");
    pending = "sidebar-" + ++sequence;
    const result = await native.request(device.handle, pending, {
      method: body ? "POST" : "GET", tab: grant.tab, path: url, ...(body && { body: JSON.stringify(body) }),
    });
    pending = "";
    if (!active() || result.status !== 200 || result.body.length > 4 * 1024 * 1024) throw new Error("Unavailable");
    return record(JSON.parse(result.body));
  }

  async function preview() {
    const move = action.kind === "project" || action.kind === "worktree";
    const approval = action.kind === "project" && !("cancel" in action.target);
    if (!active() || (draft && draftBlock(draft, action)) || !await editor.verify(approval)) throw new Error("Unavailable");
    const settings = await get(`${path}/settings`);
    const display = record(record(settings.effective).display);
    if (settings.chainId !== chain || display.archived !== restoring || typeof settings.hash !== "string" ||
        (!restoring && display.pinned !== chat.pinned) || (display.title && display.title !== (chat.originalTitle ?? chat.title)))
      throw new Error("Chat changed");
    let rows: ReturnType<typeof planned>[] = [];
    let lead = "", turn = 0;
    let detail = "";
    let plan: Awaited<ReturnType<typeof movePlan>> | undefined;
    let choices: Awaited<ReturnType<typeof worktrees>> | undefined;
    let makeSpace = false;
    if (move) {
      plan = await movePlan(chat, action, get, grant.tab);
      detail = plan.detail;
    } else if (action.kind === "places") {
      choices = await worktrees(chat, get);
      detail = choices.cwd;
    } else if (action.kind === "watch") {
      const project = chat.projectId;
      const current = await get(`/api/memory/sessions?limit=1&kind=interactive,fork,team&ids=${encodeURIComponent(chain)}`);
      const row = Array.isArray(current.sessions) && record(current.sessions[0]);
      if (!row || row.id !== chain || !project || row.project !== project || row.away || row.archived ||
          project === "." || project === ".." || /[/\\%?#]/.test(project)) throw new Error("Project changed");
      const spaces = await readSpaces(async (path) => ({ status: 200, body: JSON.stringify(await get(path)) }));
      if (spaces.deleted.has(project)) throw new Error("Space deleted");
      makeSpace = !spaces.projects.has(project);
      detail = (makeSpace ? "Create a Space for " + chat.project + " and add this to your draft." :
        "Add this to your draft.") + " Review it in Compose before sending.\n\n" + watcherRequest;
    } else if (restoring) {
      detail = "Bring back this chat, threads archived with it and their working folders. Archived projects stay archived.";
    } else if (action.kind === "delete") {
      const head = await get(`${path}/transcript?work=held&limit=1`);
      if (head.chainId !== chain || "remote" in head || head.away || head.live !== null || head.paused !== null ||
          !Array.isArray(head.turns))
        throw new Error("Chat changed");
      const live = await get(`${path}/live-state`);
      const requests = await get(`${path}/asks`);
      if (live.live !== null || live.archived !== false || requests.chainId !== chain ||
          !Array.isArray(requests.asks) || requests.asks.length) throw new Error("Busy chat");
      const last = head.turns.length ? record(head.turns.at(-1)) : null;
      if (last && (!Number.isSafeInteger(last.turnId) || last.open)) throw new Error("Last turn unavailable");
      turn = Number(last?.turnId ?? 0);
      detail = "Permanently delete this chat, its archive, task notes, related side conversations, workflow chats and this phone’s draft. Its running workflows stop. This cannot be undone. The computer may complete deletion even if control changes.\n\nChat ID · " + chain;
    } else if (action.kind === "archive") {
      const plan = await get(`${path}/archive`);
      if (!Array.isArray(plan.threads)) throw new Error("Unknown threads");
      rows = [planned(plan.lead), ...plan.threads.map(planned)];
      if (rows[0].id !== chain || new Set(rows.map((r) => r.id)).size !== rows.length) throw new Error("Wrong chat");
    } else if (action.kind === "detach") {
      const family = await get(`${path}/threads`);
      const parent = record(family.lead);
      lead = idOf(parent.id);
      if (family.id !== chain || !lead || chat.leadThere || chatKey(device.machineId, lead) !== chat.threadOf)
        throw new Error("Wrong lead");
      detail = "Remove the link and stop letters with " + (parent.title || lead) + ". The chat keeps its folder. This applies to its current lead even if reassigned.";
    } else if (action.kind === "child" || action.kind === "fork") {
      const head = await get(`${path}/transcript?work=held&limit=1`);
      if (head.chainId !== chain || head.away || "remote" in head || typeof head.cwd !== "string" || !head.cwd)
        throw new Error("Unavailable chat");
      if (action.kind === "fork") {
        if (head.live || head.paused || !Array.isArray(head.turns)) throw new Error("Chat is busy");
        const last = record(head.turns.at(-1));
        if (!Number.isSafeInteger(last.n) || Number(last.n) < 1 || last.open) throw new Error("No completed turn");
        turn = Number(last.n);
        detail = "Copy the conversation through turn " + turn + " in this folder. The fork inherits chat settings and can complete even if control moves.";
      } else detail = "Start an empty thread here. It waits for your first message.";
      detail += "\n" + head.cwd;
    } else if (action.kind === "rename") {
      if (!action.title.trim()) throw new Error("Name required");
      detail = action.title;
    }
    return { rows, lead, turn, detail, choices, plan, makeSpace,
      key: JSON.stringify([chain, settings.hash, display, lead, rows, turn, detail, plan?.key, makeSpace]) };
  }

  async function submit(seen: Awaited<ReturnType<typeof preview>>, threads = false) {
    if (sent || !active()) return "blocked";
    sent = true;
    let posted = false;
    try {
      const latest = await preview();
      if (latest.key !== seen.key) return "changed";
      await writer.verify(grant);
      if (!active() || (draft && draftBlock(draft, action))) return "blocked";
      const tab = grant.tab;
      let request: Request;
      if (action.kind === "places") return "blocked";
      if (action.kind === "project" || action.kind === "worktree") {
        if (!latest.plan || latest.plan.blocked) return "blocked";
        request = latest.plan.request;
      } else if (action.kind === "watch") {
        if (!latest.makeSpace) return "draft";
        request = { method: "POST", path: `/api/space/${encodeURIComponent(chat.projectId)}`, tab, body: '{"need":true}' };
      } else if (action.kind === "delete") {
        if (!await editor.verify() || !active()) return "blocked";
        request = { method: "POST", path: `/api/memory/sessions/${encodeURIComponent(chain)}/delete`, tab, body: "{}" };
      } else if (action.kind === "archive" || action.kind === "child" || action.kind === "detach") {
        request = { method: "writerPost", path: `${path}/${action.kind}` as const, tab,
          body: JSON.stringify(action.kind === "archive" ? { threads } : action.kind === "child" ? { tell: false } : {}) };
      } else if (action.kind === "fork") {
        request = { method: "writerPost", path: `${path}/fork` as const, tab,
          body: JSON.stringify({ atTurn: seen.turn, strategy: "ditto", settings: "inherit", worktree: false }) };
      } else {
        const display = action.kind === "pin" ? { pinned: !chat.pinned } : action.kind === "unread" ? { unread: true }
          : action.kind === "restore" ? { archived: false } : { title: action.title.trim() };
        request = { method: "writerPatch", path: `${path}/settings` as const, tab, body: JSON.stringify({ patch: { display } }) };
      }
      pending = "sidebar-write-" + ++sequence;
      posted = true;
      const result = await native.request(device.handle, pending, request);
      pending = "";
      if (result.status >= 400 && result.status < 500) return "blocked";
      if (result.status !== 200 || !active()) return "unknown";
      const out = record(JSON.parse(result.body));
      if (action.kind === "project" || action.kind === "worktree") return latest.plan!.result(out);
      if (action.kind === "delete") return out.deleted === "session" && out.id === chain ? "done" : "unknown";
      if (action.kind === "watch") return out.ok === true ? "draft" : "unknown";
      if (action.kind === "archive") {
        if (!Array.isArray(out.archived)) return "unknown";
        const ids = new Set(out.archived);
        const expected = threads ? seen.rows : seen.rows.slice(0, 1);
        return expected.length === ids.size && expected.every((r) => ids.has(r.id)) ? "done" : "partial";
      }
      if (action.kind === "detach") return out.id === chain && out.lead === seen.lead ? "done" : "unknown";
      if (action.kind === "child") return out.ok && idOf(record(out.thread).id) ? "done" : "unknown";
      if (action.kind === "fork") return idOf(out.chainId) ? "done" : "unknown";
      const saved = record(out.flat);
      if (action.kind === "restore") {
        if (out.ok !== true || saved["display.archived"] !== false) return "unknown";
        if (Array.isArray(out.foldersNotMade) && out.foldersNotMade.length) return "folders";
        return Array.isArray(out.threadsBack) && out.threadsBack.length ? "family" : "done";
      }
      const matches = action.kind === "pin" ? saved["display.pinned"] === !chat.pinned :
        action.kind === "unread" ? saved["display.unread"] === true : saved["display.title"] === action.title.trim();
      return out.ok === true && matches ? "done" : "unknown";
    } catch {
      return posted ? "unknown" : "blocked";
    }
  }
  return { close, preview, submit };
}
