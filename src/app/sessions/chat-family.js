// @ts-check
// Who goes where a chat goes on on another machine, and from where: the chat with every thread under it, as one — a
// thread never goes alone, nor stays behind —, the projects they are in and the folders they work in. And what of the
// family itself keeps it here, in words for the person, each with the chat it is about.
import { outermost, worksIn } from "../../core/chat-rows.js";
import { threadFamily } from "../../core/threads.js";
import { clientLabel } from "../../services/memory/brain.js";

/** @typedef {{ code: "THREAD" | "ELSEWHERE" | "CLIENT" | "THEIRS" | "VISITOR" | "COPY" | "WORKTREES" | "MOVING", chat: string, text: string }} FamilyBlocker */

/**
 * What a chat is that keeps it on this machine, beside what it is at: another program's, another machine's, or at work
 * where no copy of its folders would be the whole of it. Null for a chat that can go.
 * @param {any} meta @param {string | null | undefined} client @param {string} name @returns {Omit<FamilyBlocker, "chat"> | null}
 */
function kept(meta, client, name) {
  if (meta.remoteThread) return { code: "ELSEWHERE", text: `${name} runs on ${String(meta.remoteThread.machine?.name || "another machine")}: bring it back, or detach it, first.` };
  if (!meta.native) return { code: "CLIENT", text: `${name} is a chat of ${client ? clientLabel(client) : "another program"}, which Filament only keeps a record of: fork it, and continue the fork there.` };
  if (typeof meta.agentDevice === "string") return { code: "THEIRS", text: `${name} was started from ${String(meta.agentFrom || "another machine")}, which looks for it here.` };
  if (typeof meta.visitor === "string") return { code: "VISITOR", text: `${name} is a visitor's chat on your website, which this machine answers.` };
  if (typeof meta.copy === "string") return { code: "COPY", text: `${name} works in a copy another machine had made here, and brings its changes back from.` };
  if (meta.worktreeSet) return { code: "WORKTREES", text: `${name} works in worktrees of several repositories at once, which cannot be continued on another machine yet.` };
  if (meta.pendingProjectMove) return { code: "MOVING", text: `${name} waits to move to ${meta.pendingProjectMove.name ? `the project ${meta.pendingProjectMove.name}` : "another project"}: let it, or cancel that, first.` };
  return null;
}

/**
 * @param {Pick<import("../../services/memory/archive.js").Archive, "chainHead" | "getProject" | "metaOf" | "threadsOf">} archive
 * @param {string} id @param {{ flowsOf?: (chat: string) => readonly any[] }} [o]  `flowsOf`: a chat's flows
 * @returns {{ ids: string[], projects: { id: string, cwd: string, name: string }[], folders: string[], works: string[], blockers: FamilyBlocker[] } | null}
 *   `ids`: the chat first, each thread under its starter, the oldest first; `projects`: its own first; `folders`: none
 *   in another of them; `works`: those of them a chat works in, a project whose chats all work elsewhere not among them. Null for no such chat
 */
export function chatFamily(archive, id, { flowsOf = () => [] } = {}) {
  if (!archive.chainHead(id)) return null;
  const nameOf = (/** @type {string} */ chat) => {
    const c = archive.chainHead(chat);
    return `“${String(c?.title || c?.preview || "an untitled chat").replace(/\s+/g, " ").trim()}”`;
  };
  const ids = threadFamily((chat) => archive.threadsOf(chat).started, id);
  /** @type {FamilyBlocker[]} */
  const blockers = [];
  const lead = archive.threadsOf(id).from;
  if (lead) blockers.push({ code: "THREAD", chat: lead, text: `${nameOf(id)} is a thread of ${nameOf(lead)} and goes with it: continue ${nameOf(lead)} there, or detach this thread first.` });
  /** @type {Map<string, { id: string, cwd: string, name: string }>} */
  const projects = new Map();
  /** @type {string[]} */
  const at = [];
  /** @type {string[]} */
  const works = [];
  for (const chat of ids) {
    const meta = archive.metaOf(chat, ["cwd", "places", "tree", "threadTree", "flowBox", "remoteThread", "native", "agentDevice", "agentFrom", "visitor", "copy", "worktreeSet", "pendingProjectMove"]) || {};
    const head = archive.chainHead(chat);
    const stays = kept(meta, head?.client, nameOf(chat));
    if (stays) blockers.push({ ...stays, chat });
    const project = String(head?.project_id ?? "");
    const p = projects.has(project) ? null : archive.getProject(project);
    if (p?.cwd) {
      projects.set(project, { id: project, cwd: String(p.cwd), name: String(p.name || "") });
      at.push(String(p.cwd));
    }
    const own = worksIn(meta, flowsOf(chat));
    at.push(...own);
    works.push(...own, ...(meta?.tree?.worktree || meta?.cwd ? [] : [projects.get(project)?.cwd ?? ""]).filter(Boolean));
  }
  return { ids, projects: [...projects.values()], folders: outermost(at), works: [...new Set(works)], blockers };
}
