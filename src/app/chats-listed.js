// @ts-check
// The person's chats and projects as every list of them says them: the page's and another machine's app's
// (http/admin/memory.js), and the feed of this machine's chats (services/chat-feed.js). Each is memory's row with what
// memory does not know: whose agents started a chat, the machine that has it, a thread's state on another machine, its
// repository's remote.
import { isAbsolute } from "node:path";
import { remoteKeys } from "../adapters/git/inspect.js";
import { networkShare } from "./agent/turn.js";

/** How long a list asked its remotes' keys (`?remotes=1`) waits for the folders not read yet: the rest come at the next ask. */
export const REMOTES_WAIT_MS = 1500;

/**
 * @param {{ memory: any, devices?: any, chatOwners?: any, remoteThreads?: any, threadTool?: { theirDepth?: (chat: string) => number | null }, everything?: any, remoteKeys?: ReturnType<typeof remoteKeys> }} a
 */
export function createChatsListed(a) {
  const { memory } = a;
  /** Each project's folder's remote's key, for the lists that are asked them (`withRemotes`). */
  const folderKeys = a.remoteKeys ?? remoteKeys();
  /**
   * Rows with their repository's remote's key (`remoteKey`), where a list asks (the remote desk of 11-22: another
   * machine's app lists a repository's chats and projects on every machine as one): read from each project's folder — a
   * chat's from its project's, else its own —, never a network share's, kept five minutes, the list waiting
   * `waitMs` at most for those not kept; one read past it is said at the next ask. Null where the folder has
   * no remote; none where it is not known yet.
   * @template {{ cwd?: string | null, project?: string | null }} R @param {R[]} rows @param {(row: R) => string} folderOf
   * @param {number} waitMs @returns {Promise<(R & { remoteKey?: string | null })[]>}
   */
  const keyed = async (rows, folderOf, waitMs) => {
    const folders = rows.map((row) => folderOf(row)).map((f) => (f && isAbsolute(f) && !networkShare(f) ? f : ""));
    const keys = await folderKeys.of(folders, { waitMs });
    return rows.map((row, i) => {
      const key = folders[i] ? keys.get(folders[i]) : undefined;
      return key === undefined ? row : { ...row, remoteKey: key };
    });
  };
  /**
   * Whose agents started a chat, by the agents' device that did (the remote-agents plan's s-ui): the machine's name — the
   * full device it was minted by — else the agents' device's own; null once this machine keeps neither.
   * @param {string} id
   */
  const agentsName = (id) => {
    const d = a.devices?.get?.(id) ?? null;
    return d?.from || (d?.of ? a.devices.get(d.of)?.name : null) || null;
  };
  /**
   * A list's rows, each thread on another machine's stand-in as its pages show it (`there`, app/remote-threads.js
   * `standIn`): its record's row joined with what its follower knows of it now — its state there, its machine away —, and
   * each chat that is another machine's, or on its way there, with which (`away`, services/chat-owner.js).
   * @param {any[]} rows
   */
  const standInsThere = (rows) =>
    rows.map((row) => {
      const away = row ? a.chatOwners?.awayOf(String(row.id)) : null;
      if (away) return { ...row, away };
      if (!row?.remoteThread) return row;
      const { remoteThread: rt, ...rest } = row;
      return { ...rest, there: a.remoteThreads?.standIn(String(row.id), { rt, archived: !!row.archived }) ?? null };
    });
  /** Mark only Filament's own project, even if another has its name. @param {any[]} rows */
  const markOutside = (rows) => {
    const id = a.everything?.projectId?.();
    return id ? rows.map((p) => p?.id === id ? { ...p, outside: true } : p) : rows;
  };
  /**
   * …and each that the agents of another of the person's own machines started with how deep it stands among the threads
   * (`fromAgents.depth`), by which a page offers a new child thread of it. @param {any[]} rows
   */
  const withDepth = (rows) =>
    rows.map((row) => {
      const depth = row?.fromAgents ? a.threadTool?.theirDepth?.(String(row.id)) ?? null : null;
      return depth === null ? row : { ...row, fromAgents: { ...row.fromAgents, depth } };
    });
  return {
    /**
     * The chats memory's list answers (`memory.sessions`), one another machine's agents started saying whose
     * (`fromAgents`), by name alone. @param {string} words @param {Record<string, any>} o @returns {any[]}
     */
    sessions: (words, o) => withDepth(standInsThere(memory.sessions(words, { ...o, agentsOf: agentsName }))),
    /** Those chats with their repository's remote's key. @param {any[]} rows @param {number} [waitMs] */
    withRemotes: (rows, waitMs = REMOTES_WAIT_MS) => {
      const folders = new Map((memory.projects() || []).map((/** @type {any} */ p) => [String(p.id), String(p.cwd || "")]));
      return keyed(rows, (s) => folders.get(String(s.project ?? "")) || String(s.cwd || ""), waitMs);
    },
    /** @returns {any[]} */
    projects: () => markOutside(memory.projects() || []),
    /** The projects with their repository's remote's key. @param {any[]} rows @param {number} [waitMs] */
    projectsWithRemotes: (rows, waitMs = REMOTES_WAIT_MS) => keyed(rows, (p) => String(p.cwd || ""), waitMs),
    markOutside,
  };
}
