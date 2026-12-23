// @ts-check
// Who goes where a chat goes on on another machine, and from where: the chat with every thread under it, as one — a
// thread never goes alone, nor stays behind —, the projects they are in and the folders they work in. And what of the
// family itself keeps it here, in words for the person, each with the chat it is about.
import { outermost, worksIn } from "../../core/chat-rows.js";
import { threadFamily } from "../../core/threads.js";

/** @typedef {{ code: "THREAD" | "ELSEWHERE", chat: string, text: string }} FamilyBlocker */

/**
 * @param {Pick<import("../../services/memory/archive.js").Archive, "chainHead" | "getProject" | "metaOf" | "threadsOf">} archive
 * @param {string} id @param {{ flowsOf?: (chat: string) => readonly any[] }} [o]  `flowsOf`: a chat's flows
 * @returns {{ ids: string[], projects: { id: string, cwd: string, name: string }[], folders: string[], blockers: FamilyBlocker[] } | null}
 *   `ids`: the chat first, each thread under its starter, the oldest first; `projects`: its own first; `folders`: none
 *   in another of them. Null for no such chat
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
  for (const chat of ids) {
    const meta = archive.metaOf(chat, ["cwd", "places", "tree", "threadTree", "flowBox", "remoteThread"]) || {};
    if (meta.remoteThread) {
      const on = String(meta.remoteThread.machine?.name || "another machine");
      blockers.push({ code: "ELSEWHERE", chat, text: `${nameOf(chat)} runs on ${on}: bring it back, or detach it, first.` });
    }
    const project = String(archive.chainHead(chat)?.project_id ?? "");
    const p = projects.has(project) ? null : archive.getProject(project);
    if (p?.cwd) {
      projects.set(project, { id: project, cwd: String(p.cwd), name: String(p.name || "") });
      at.push(String(p.cwd));
    }
    at.push(...worksIn(meta, flowsOf(chat)));
  }
  return { ids, projects: [...projects.values()], folders: outermost(at), blockers };
}
