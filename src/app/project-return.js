// @ts-check
// A chat that comes back to the machine it went from finds its project where it left it. What changed on the other
// machine since comes alone, and is joined to what stands here: the files by three looks (services/move/put-in-place.js),
// what git keeps by git (adapters/git/repo-back.js). The chat's is taken where both changed one, and this machine's own is
// kept: a file in the data folder for a month, a branch beside the other. All that can fail is tried while the chat is
// still the other machine's — the commits taken in and proven whole, room, no file held by a program —, so that nothing
// here is touched for a chat that then stays there; and what is begun is gone on with until it is done.
import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { real } from "../adapters/git/move-repo.js";
import { ROWS_PAGE, UNIT_BYTES, copyFailure, isWirePath } from "../core/move-wire.js";
import { removeTree } from "../files/remove-tree.js";
import { linesOwned } from "./own-lines.js";
import { renamesKept } from "../services/move/one-file.js";
import { KEPT_DIR, asItWas, keptFile, openKept, untouched } from "../services/move/kept-list.js";
import { FILE, GONE, longPath } from "../services/move/scan.js";

/** The folder on the wire what git keeps comes in, and where it lands in the transfer's own. */
export const GIT_ROOT = "git";
/** How many of the files that were kept, or left, are named; the rest are counted. */
const TOLD = 50;

/**
 * What the machine a chat went from says of its project, for the chat to come back to it: the transfer that took it
 * away (`of`), the folders that stand still, each by its key, and what the reading of them was told as they went.
 * @typedef {{ of: string, folder: string, roots: Record<string, string>, take: string[], marks: boolean }} Standing
 * What a return did beside putting the chat's version in place. @typedef {{ was: string, aside: { files: number, paths: string[] }, saved: { tree: string, name: string, as: string }[], notes: string[], left: { path: string, why: string }[] }} Returned
 *   `was`: the folder this machine's own files are kept in; `saved`: its own branches and tags, by the name each has now
 */

const BRINGING = "changes are being brought back into the project now";

/**
 * @param {{ dataDir: string, copiers: import("../services/move/copiers.js").Copiers, arrivals: import("./project-arrival.js").Arrivals, owners: import("../services/chat-owner.js").ChatOwners,
 *   brings: { busy: (of: string) => boolean, over: (of: string) => Promise<void> }, git: Pick<typeof import("../adapters/git/repo-back.js"), "gitOf" | "tipsOf" | "busyIn" | "takeGit" | "dropGit" | "joinGit" | "linesThere"> & Pick<typeof import("../adapters/git/move-repo.js"), "runMarks" | "branchFor"> & Pick<typeof import("../adapters/git/by-git.js"), "standsAs">,
 *   atWork: (folder: string) => string, machine: () => { id: string, name: string } }} o  `brings`: Bring back changes, of the same folders; `atWork`: why no chat's work may be put in a folder now
 */
export function createReturns({ dataDir, copiers, arrivals, owners, brings, git, atWork, machine }) {
  const isDir = (/** @type {string} */ p) => !!statSync(longPath(p), { throwIfNoEntry: false })?.isDirectory();
  /** @template T @param {string} of @param {(list: ReturnType<typeof openKept>) => T} look @returns {T} */
  const listOf = (of, look) => {
    const list = openKept(keptFile(dataDir, of));
    try {
      return look(list);
    } finally {
      list.close();
    }
  };
  /**
   * The project of a chat that went to the machine that asks, as it stands here still; null where it does not, and the
   * chat comes with a whole copy of it. @param {string} chat @param {string} from  that machine @returns {Standing | null}
   */
  const standing = (chat, from) => {
    const away = owners.awayOf(chat);
    if (away?.standing !== "given" || away.to.id !== from || !existsSync(keptFile(dataDir, away.transfer))) return null;
    const facts = listOf(away.transfer, (l) => l.facts());
    const roots = Object.fromEntries(Object.entries(facts.roots).filter(([, folder]) => isDir(folder)));
    return roots.project ? { of: away.transfer, folder: roots.project, roots, take: facts.take ?? [], marks: facts.marks } : null;
  };
  /** @param {string} chat @param {string} from @returns {Standing} */
  const stands = (chat, from) => {
    const s = standing(chat, from);
    if (!s) throw copyFailure(`the project does not stand on ${machine().name} as the chat left it any more: look at it again`, "CHANGED");
    return s;
  };
  /**
   * Why a project that went into a clone, or from one, is not taken for the chat's as it stands here now; "" where it is.
   * The clone's own folder is the person's: once anyone has worked in it since, the chat comes to it as it did at first.
   * @param {Standing} s
   */
  const notAsLeft = async (s) => {
    const { clone, stood, shared, none = [] } = listOf(s.of, (l) => l.facts());
    if (!clone && !shared) return "";
    for (const [k, folder] of Object.entries(s.roots)) if (!none.includes(k) && !(await git.branchFor(folder))) return `git reads no repository in ${folder} any more`;
    if (!clone || real(clone.folder) !== real(s.roots.project) || none.includes("project")) return "";
    return atWork(clone.folder) || (stood && isDeepStrictEqual(await git.standsAs(clone.folder), stood) ? "" : `${clone.folder} was worked in since`);
  };
  /** Where a repository's folder that comes stands here, by its name on the wire. @param {string} transfer */
  const placeOf = (transfer) => {
    const roots = new Map((arrivals.of(transfer)?.roots ?? []).filter((r) => r.kind !== "chat").map((r) => [r.key, r.final]));
    return (/** @type {string} */ wire) => {
      const [key, ...rest] = wire.split("/");
      const root = roots.get(key);
      if (!root || (rest.length && !isWirePath(wire))) throw copyFailure(`${wire} is no folder of this project`, "BAD");
      return join(root, ...rest);
    };
  };
  /** One of the two puts files in the project at a time. @param {string} of */
  const alone = (of) => {
    if (brings.busy(of)) throw copyFailure(`on ${machine().name}, ${BRINGING}`, "BRINGING");
  };
  const gitAt = (/** @type {string} */ transfer) => join(copiers.folderOf(transfer), GIT_ROOT);
  const call = async (/** @type {string} */ transfer, /** @type {string} */ op, /** @type {any} */ o = {}) => (await copiers.call(transfer, { op, ...o })).head;
  /** @param {string} transfer @param {boolean} anew  what was weighed before is let go of @param {AbortSignal} [signal] */
  const weigh = async (transfer, anew, signal) => {
    for (let after = "", first = true; first || after != null; first = false) {
      signal?.throwIfAborted();
      after = (await call(transfer, "weigh", { after, ...(first && anew ? { anew } : {}) })).after;
    }
  };

  /** Whether the chat of a move is on its way back here, from the first of it that comes until it is here or was let go of. @param {string} of  that move */
  const returning = (of) => copiers.transfers().some((t) => arrivals.of(t)?.back?.of === of);

  return {
    standing,
    returning,
    /** …and the branch each of its repositories' folders is on now, for the person to be told which one it leaves. @param {string} chat @param {string} from */
    async standsNow(chat, from) {
      const s = standing(chat, from);
      if (!s || (await notAsLeft(s))) return null;
      const heads = await Promise.all(Object.keys(listOf(s.of, (l) => l.facts()).git?.trees ?? {}).map(async (w) => {
        const [key, ...rest] = w.split("/");
        return [w, s.roots[key] ? (await git.branchFor(join(s.roots[key], ...rest)))?.on : null];
      }));
      return { ...s, heads: Object.fromEntries(heads.filter(([, on]) => on)) };
    },
    /** Why it cannot come back now. @param {string} chat @param {string} from @returns {Promise<{ code: string, words: string }[]>} */
    async blockers(chat, from) {
      const s = standing(chat, from);
      if (!s) return [{ code: "CHANGED", words: `the project does not stand on ${machine().name} as the chat left it any more` }];
      if (brings.busy(s.of)) return [{ code: "BRINGING", words: `on ${machine().name}, ${BRINGING}` }];
      const no = await notAsLeft(s);
      if (no) return [{ code: "CHANGED", words: `on ${machine().name}, ${no}: look at it again` }];
      const trees = Object.keys(listOf(s.of, (l) => l.facts()).git?.trees ?? {}).flatMap((w) => {
        const [key, ...rest] = w.split("/");
        return s.roots[key] ? [join(s.roots[key], ...rest)] : [];
      });
      return (await git.busyIn(trees)).map((b) => ({ ...b, words: `on ${machine().name}, ${b.words}` }));
    },
    /** A page of what this machine took of the project since, or did not want, for that alone to come that changed after. @param {string} chat @param {string} from @param {string} after */
    brought(chat, from, after) {
      const { of } = stands(chat, from);
      if (returning(of)) alone(of); // what is said here holds until the chat is here: none is brought, or taken back, from now on
      const rows = listOf(of, (l) => l.brought(after, ROWS_PAGE));
      return { rows: rows.map((r) => [r.path, r.kind, r.size, r.mtime, r.mode, r.target, r.sha ? Buffer.from(r.sha).toString("hex") : null]), next: rows.length < ROWS_PAGE ? "" : rows[rows.length - 1].path };
    },
    /**
     * Those of a page of changed files this machine changed too. @param {string} chat @param {string} from
     * @param {any[][]} rows  `[path, kind, size, mtime]` as they are there
     */
    async clash(chat, from, rows) {
      const { of, roots } = stands(chat, from);
      /** @type {{ path: string, here: { size: number, mtime: number } | null }[]} */
      const files = [];
      const list = openKept(keptFile(dataDir, of));
      try {
        const { read } = list.facts();
        for (const [path, kind, size, mtime] of rows.slice(0, ROWS_PAGE)) {
          if (![FILE, GONE].includes(kind) || !isWirePath(path) || !roots[path.slice(0, path.indexOf("/"))]) continue;
          const at = longPath(join(roots[path.slice(0, path.indexOf("/"))], path.slice(path.indexOf("/") + 1)));
          const st = await lstat(at).catch(() => null);
          const base = list.get(path);
          const was = base?.kind === FILE ? base : null;
          if (st ? !st.isFile() || (was && (untouched(was, { size: st.size, mtime: st.mtimeMs, ctime: st.ctimeMs }, read) || (was.size === st.size && was.sha && (await shaOf(at, st.size))?.equals(was.sha)))) : !was) continue;
          if (kind === GONE ? !st : st && asItWas({ size, mtime }, { size: st.size, mtime: st.mtimeMs })) continue; // the same there
          files.push({ path, here: st ? { size: st.size, mtime: st.mtimeMs } : null });
        }
      } finally {
        list.close();
      }
      return { files };
    },
    /** What the repositories here have already, by the folders the other machine names. @param {string} transfer @param {string[]} trees @param {AbortSignal} signal */
    async tips(transfer, trees, signal) {
      const place = placeOf(transfer);
      return git.tipsOf(await git.gitOf(Object.fromEntries(trees.map((w) => [w, place(w)])), { signal }));
    },
    /** All that came taken in and weighed, before the chat is given: nothing that stands here is changed. @param {string} transfer @param {AbortSignal} signal */
    async prove(transfer, signal) {
      const of = String(arrivals.of(transfer)?.back?.of);
      try {
        alone(of);
        const place = placeOf(transfer);
        await git.takeGit({ at: gitAt(transfer), place, transfer, signal });
        await linesOwned((op, o) => call(transfer, op, o), (await git.linesThere(gitAt(transfer))).flatMap((t) => (isDir(place(t.wire)) ? [{ ...t, folder: place(t.wire) }] : [])), signal);
        await weigh(transfer, true, signal);
        for (let after = ""; after != null; ) {
          signal.throwIfAborted();
          after = (await call(transfer, "able", { after })).after;
        }
        alone(of);
      } catch (/** @type {any} */ e) {
        throw ["HELD", "UNDER_WAY"].includes(e?.code) ? copyFailure(`on ${machine().name}, ${e.message}`, e.code, e.files, e.more) : e;
      }
    },
    /**
     * The chat is this machine's, and its project's changes are put where it stands: from wherever it was cut short.
     * @param {string} transfer @param {{ of: string, from: string, windows: boolean }} o  `from`: the other machine's name; `windows`: whether it is one, which keeps no run marks
     * @returns {Promise<Returned & { shared: import("../core/move-wire.js").Common | null }>}  `shared`: what the repository here has in common with the one there, where one of the two is the person's own
     */
    async put(transfer, { of, from, windows }) {
      alone(of);
      if (!(await call(transfer, "plan")).begun) await weigh(transfer, false);
      try {
        while ((await call(transfer, "settle")).more);
      } catch (/** @type {any} */ e) {
        // What came is not whole here any more: all of it is let go of, to be sent again.
        if (e?.code === "GONE") for (const r of arrivals.of(transfer)?.roots ?? []) if (r.kind !== "chat") await removeTree(r.at, { tries: 10, delayMs: 200 });
        throw e;
      }
      const place = placeOf(transfer);
      const { git: base = null, shared = null } = listOf(of, (l) => l.facts());
      const { saved, notes, trees, common } = await git.joinGit({ at: gitAt(transfer), place, transfer, base, common: shared, here: machine().name, there: from });
      if (windows && process.platform !== "win32") {
        const made = async (/** @type {string[]} */ paths) => /** @type {string[]} */ ((await call(transfer, "made", { paths })).paths);
        for (const w of trees) await git.runMarks(place(w), { came: async (paths) => (await made(paths.map((p) => `${w}/${p}`))).map((p) => p.slice(w.length + 1)) });
      }
      for (const r of arrivals.of(transfer)?.roots ?? []) if (r.kind !== "chat") renamesKept(r.final);
      const { aside, left } = await call(transfer, "plan");
      return { was: join(dataDir, KEPT_DIR, transfer), aside: { files: aside.files, paths: aside.paths.slice(0, TOLD) }, saved, notes, left: left.slice(0, TOLD), shared: common };
    },
    /** What was taken in of a chat that stays there after all let go of. @param {string} transfer */
    async drop(transfer) {
      if (arrivals.of(transfer)?.back) await git.dropGit({ at: gitAt(transfer), place: placeOf(transfer), transfer });
    },
    /** The chat is here: nothing is brought back of it any more, nor taken back. @param {string} of */
    over: (of) => brings.over(of),
  };
}

/** @typedef {ReturnType<typeof createReturns>} Returns */

/** A file's hash as a copy's lists have it: of its bytes, or of its blocks' hashes where it is a large one. @param {string} file @param {number} size @returns {Promise<Buffer | null>} */
async function shaOf(file, size) {
  const fd = await open(file, "r").catch(() => null);
  if (!fd) return null;
  try {
    const whole = createHash("sha256");
    const block = Buffer.alloc(Math.min(size, UNIT_BYTES));
    for (let from = 0; from < size; ) {
      const bytes = block.subarray(0, Math.min(block.length, size - from));
      if ((await fd.read(bytes, 0, bytes.length, from)).bytesRead !== bytes.length) return null;
      whole.update(size > UNIT_BYTES ? createHash("sha256").update(bytes).digest() : bytes);
      from += bytes.length;
    }
    return whole.digest();
  } finally {
    await fd.close();
  }
}
