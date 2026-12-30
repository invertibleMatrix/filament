// @ts-check
// A chat that comes to a machine which has its project's repository already comes into that one, by git
// (adapters/git/by-git.js): into the clone's own folder, on its branch, where nothing of the person's there is touched by
// it; else as a worktree beside it. Which of them it can be is told before the person says yes (`look`). While the chat is
// still the other machine's the commits are taken in and proven, and a worktree is made under a name of its own
// (`prove`); the clone's folder changes only once the chat is here (`put`), and where that one was worked in meanwhile
// the chat's work stands beside it all the same, with why. What git does not track came as files (services/move), and is
// put in last, never over a file that stands.
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync } from "node:fs";
import { chmod, link, lstat, mkdir, readFile, readdir, rename, utimes, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pathsThere } from "../core/chat-rows.js";
import { inEnds, sameEnds } from "../core/line-ends.js";
import { copyFailure, noRoom } from "../core/move-wire.js";
import { removeFile, removeTree } from "../files/remove-tree.js";
import { ignoredOf } from "../adapters/git/by-git.js";
import { ATTRIBUTES, TEXT_MOST, linesHeard, linesIn, linesOf, saysWith } from "../adapters/git/line-ends.js";
import { real, same } from "../adapters/git/move-repo.js";
import { worktreeFolder } from "../adapters/git/places.js";
import { keptFile } from "../services/move/kept-list.js";
import { moved } from "../services/move/one-file.js";
import { longPath } from "../services/move/scan.js";
import { GIT_ROOT } from "./project-return.js";

const HEADS = "refs/heads/";
/** How many clones here are looked at, for how long each — one on a share gone offline says nothing —, and how many files put in at once. */
const LOOKED = 8;
const LOOK_MS = 15_000;
const AT_ONCE = 32;
/** How long a clone the chat's work was half put into is waited for: a drive that is not there yet, a git that does not answer. For good, its folder may have another name by now. */
const AWAY_MS = 60 * 60_000;

/**
 * What the machine a project comes from says of it: the first commit of its repository, its folder's name, and each folder that goes.
 * @typedef {{ repo: string, name?: string, trees: { key: string, work: boolean, branch: string, commit: string }[] }} Ours
 * How a clone here can take it. `commit`: what its folder is on, for the other machine to say whether the chat's has it;
 * `names`: what a worktree of each folder is called beside it; `no`: why not into its own folder, "" where nothing here
 * says no; `why`: why it takes nothing by git at all; `bad`: why it takes no new branch of the name asked for.
 * @typedef {{ folder: string, main: string, branch: string, commit: string, names: Record<string, string>, no: string, why: string, bad: string }} CloneHere
 */

/**
 * @param {{ dataDir: string, copiers: import("../services/move/copiers.js").Copiers, arrivals: import("./project-arrival.js").Arrivals, atWork: (folder: string) => string,
 *   git: Pick<typeof import("../adapters/git/by-git.js"), "cloneAt" | "inTheWay" | "branchThere" | "tipOf" | "takeWork" | "treeMade" | "treePlaced" | "putInPlace" | "takenBack"> & Pick<typeof import("../adapters/git/repo-back.js"), "gitOf"> & Pick<typeof import("../adapters/git/move-repo.js"), "branchFor">, now?: () => number }} o
 *   `atWork`: why no chat's work may be
 *   put in a folder now, "" where nobody is at work in it
 */
export function createClones({ dataDir, copiers, arrivals, atWork, git, now = Date.now }) {
  const nameOf = (/** @type {string} */ main, /** @type {string} */ branch) => basename(worktreeFolder(main, branch.replace(HEADS, "") || "copy"));
  /** The folder of a transfer git brings the project into of itself: the project's own. */
  const MAIN = "project";

  /**
   * The clone here a project would come into: the one the person named, else the first that can take it in its own
   * folder, else the first; null where there is none. @param {Ours} ours @param {{ folder?: string, from: string, branch?: string }} o  `branch`: a new one asked for @returns {Promise<CloneHere | null>}
   */
  const look = async (ours, { folder = "", from, branch = "" }) => {
    const work = ours.trees.find((t) => t.key === MAIN && t.work);
    /** @type {CloneHere[]} */
    const all = [];
    const tops = await arrivals.clonesOf(ours.repo, folder, LOOKED, ours.name);
    const named = folder && tops.find((t) => same(t) === same(real(folder)));
    const looked = await Promise.all(tops.map((top) => {
      /** @type {NodeJS.Timeout | undefined} */
      let late;
      const none = new Promise((/** @type {(v: null) => void} */ r) => (late = setTimeout(r, LOOK_MS, null)));
      // One git cannot read is none for this chat: another is, or the project comes as a copy.
      return Promise.race([git.cloneAt(top).catch(() => null), none]).finally(() => clearTimeout(late));
    }));
    for (const [i, top] of tops.entries()) {
      const c = looked[i];
      if (!c?.commit) continue;
      const no = !work ? "the chat works in a worktree" : c.half ? `it is in the middle of ${c.half}` : c.branch !== work.branch ? `it is on ${c.branch.replace(HEADS, "") || "no branch"}` : c.changes ? "it has changes of its own that are not committed" : atWork(c.folder);
      // Of one repository's folders the one that can take it, else its main one.
      const had = all.find((x) => x.main === c.main);
      if (had && (no || !had.no)) continue;
      if (had) all.splice(all.indexOf(had), 1);
      /** @type {Record<string, string>} */
      const names = {};
      for (const t of c.why ? [] : ours.trees) if (t.work) names[t.key] = nameOf(c.main, (t === work && branch) || (await git.branchThere(c.folder, { branch: t.branch, commit: t.commit, from })) || t.branch);
      const one = { folder: c.folder, main: c.main, branch: c.branch, commit: c.commit, names, no: c.why || no, why: c.why, bad: branch ? ((await git.branchFor(c.folder, branch))?.bad ?? "") : "" };
      if (top === named) return one;
      all.push(one);
    }
    return all.find((c) => !c.no) ?? all.find((c) => !c.why) ?? all[0] ?? null;
  };

  const rootOf = (/** @type {import("./project-arrival.js").Arrival} */ a, /** @type {string} */ key) => /** @type {import("./project-arrival.js").Standing} */ (a.roots.find((r) => r.key === key));
  /** Where git makes the worktree a folder will be: beside where it goes, in a folder of its own that says whose it is. @param {string} final @param {string} transfer */
  const treeAt = (final, transfer) => join(dirname(final), `.${basename(final)}.filament-tree-${transfer.slice(0, 8)}`, basename(final));
  /** One that was to go into the clone's own folder goes beside it. @param {string} transfer @param {string} branch @param {string} why */
  const asBeside = (transfer, branch, why) =>
    arrivals.turned(transfer, (a) => {
      const r = rootOf(a, MAIN);
      r.final = arrivals.freeName(dirname(a.clone.main), nameOf(a.clone.main, branch), [...a.roots.map((x) => x.final), ...arrivals.others(transfer)]);
      for (const k of /** @type {const} */ (["begun", "on", "to"])) delete r[k];
      a.folder = r.final;
      a.clone = { ...a.clone, by: { ...a.clone.by, [MAIN]: "beside" }, why };
    });
  /** @param {string} transfer @param {import("../adapters/git/by-git.js").Work} work @param {AbortSignal} [signal] */
  const made = async (transfer, work, signal) => {
    const a = arrivals.turned(transfer, (x) => void (rootOf(x, work.key).tree ??= treeAt(rootOf(x, work.key).final, transfer)));
    const r = rootOf(a, work.key);
    await git.treeMade({ top: a.clone.folder, at: String(r.tree), to: r.final, work, signal });
  };
  /** @param {string} transfer @param {import("./project-arrival.js").Into} clone @param {AbortSignal} [signal] */
  const saidIn = async (transfer, clone, signal) => {
    const said = await git.takeWork({ at: join(copiers.folderOf(transfer), GIT_ROOT), top: clone.folder, transfer, signal });
    // Each is one the person was shown a place for.
    const keys = said.trees.map((w) => w.key);
    if (new Set(keys).size < keys.length || keys.some((k) => !["in", "beside"].includes(clone.by[k]))) throw copyFailure("what came of the project is not what was said to come", "BAD");
    return said;
  };

  return {
    look,
    /**
     * All that came by git taken in, and every worktree made and proven, while the chat is the other machine's still.
     * @param {string} transfer @param {{ from: string, signal: AbortSignal }} o  `from`: that machine's name
     */
    async prove(transfer, { from, signal }) {
      let a = arrivals.turned(transfer, () => {});
      const top = a.clone.folder;
      const { trees } = await saidIn(transfer, a.clone, signal);
      for (const work of trees) {
        if (a.clone.by[work.key] === "in") {
          const no = atWork(top) || (await git.inTheWay({ top, work, transfer }));
          if (!no) continue;
          a = asBeside(transfer, (await git.branchThere(top, { branch: work.branch, commit: work.commit, from })) || work.branch, no);
        }
        await made(transfer, work, signal);
      }
      return arrivals.turned(transfer, () => {});
    },
    /**
     * The chat is this machine's, and its work is put where it goes on: from wherever it was cut short.
     * @param {string} transfer @param {{ from: string, branch?: { key: string, name: string } | null }} o  `branch`: a new one for one of the folders
     * @returns {Promise<{ branches: Record<string, string>, left: string[], kept: string[], not: string }>}  `branches`: what each folder is on now; `not`: why the new one was not made; of what git does not track, by its path on
     *   the wire: `left`, what could not be put in, a file or a folder that stood there; `kept`, what git ignores and was
     */
    async put(transfer, { from, branch = null }) {
      let a = arrivals.turned(transfer, () => {});
      const top = a.clone.folder;
      const there = !!(await git.cloneAt(top));
      // Half put into one, it is gone on with once the drive is there again, or git reads it.
      const half = a.roots.find((r) => r.begun && r.on == null)?.key;
      if (half && there === !!rootOf(a, half).begun?.away)
        a = arrivals.turned(transfer, (x) => {
          const begun = /** @type {NonNullable<import("./project-arrival.js").Standing["begun"]>} */ (rootOf(x, half).begun);
          if (there) delete begun.away;
          else begun.away = now();
        });
      if (!there) {
        const away = !!half && now() - Number(rootOf(a, half).begun?.away) < AWAY_MS && (existsSync(join(top, ".git")) || !existsSync(dirname(top)));
        throw copyFailure(`the project in ${top} is not there ${away ? "now" : "any more"}`, away ? "AWAY" : "GONE");
      }
      const { trees, lines } = await saidIn(transfer, a.clone);
      /** @type {Record<string, string>} */
      const branches = {};
      /** @type {string[]} */
      const left = [];
      /** @type {string[]} */
      const kept = [];
      /** What git brought of one stands: done again, what the person has done there since is theirs. @param {string} key @param {string} on */
      const stands = (key, on) => void (a = arrivals.turned(transfer, (x) => void (rootOf(x, key).on = on)));
      let not = "";
      for (const work of trees) {
        const turn = (/** @type {(r: import("./project-arrival.js").Standing) => void} */ change) => void (a = arrivals.turned(transfer, (x) => change(rootOf(x, work.key))));
        const { on: stood, final } = rootOf(a, work.key);
        if (stood != null && !existsSync(final)) {
          turn((r) => ["on", "begun", "free", "to"].forEach((k) => delete r[/** @type {"on"} */ (k)]));
          throw copyFailure(`what came for ${final} is gone`, "GONE");
        }
        /** The branch it goes on on, picked once: what is done to it is kept before, and it goes on from there alone. @param {string} on  the one its folder is on */
        const goesOn = async (on) => {
          if (!rootOf(a, work.key).to) {
            const asked = branch?.key === work.key ? `${HEADS}${branch.name}` : "";
            const no = asked && ((await git.branchFor(top, branch?.name))?.bad ?? "");
            const name = asked && !no ? asked : await git.branchThere(top, { branch: work.branch, commit: work.commit, from, on });
            const had = name && (await git.tipOf(top, name));
            turn((r) => void (r.to = { name, had, not: no }));
          }
          return /** @type {NonNullable<import("./project-arrival.js").Standing["to"]>} */ (rootOf(a, work.key).to);
        };
        /** One that went on meanwhile is picked anew the next time. @param {any} e */
        const unpicked = (e) => {
          if (e?.code === "MOVED") turn((r) => void delete r.to);
          return e;
        };
        if (a.clone.by[work.key] === "in" && rootOf(a, work.key).on == null) {
          const { begun, to: picked } = rootOf(a, work.key);
          // Cut short, its files stand, or what of them does is taken back and the folder looked at anew: it is the person's as it is then.
          const whole = !!begun && (await git.takenBack({ top, work, was: begun.was, branch: picked?.name, transfer }));
          if (begun && !whole) turn((r) => void delete r.begun);
          let no = whole ? "" : atWork(top) || (await git.inTheWay({ top, work, transfer }));
          if (!no) {
            const c = await git.cloneAt(top);
            const was = whole ? begun.was : String(c?.commit);
            const to = await goesOn(String(c?.branch ?? ""));
            try {
              await git.putInPlace({ top, work, branch: to.name, ...(to.name === work.branch ? {} : { had: to.had }), was, transfer, whole, begins: () => turn((r) => void (r.begun = { at: now(), was })) });
              stands(work.key, to.name);
            } catch (/** @type {any} */ e) {
              // Nothing is left of it in the person's folder, and the chat's work stands beside that.
              const on = whole || (rootOf(a, work.key).begun ? e?.code !== "WORKED" && (await git.takenBack({ top, work, was, branch: to.name, transfer })) : e?.code === "HELD");
              // A drive that is full takes nothing beside it either: it waits for room, and goes where the person said.
              if (on || noRoom(e)) throw unpicked(e);
              no = e?.code === "WORKED" ? e.message : `it could not be put there: ${e?.message || e}`;
            }
          }
          if (no) {
            a = asBeside(transfer, (await git.branchThere(top, { branch: work.branch, commit: work.commit, from })) || work.branch, no);
            await made(transfer, work);
            a = arrivals.turned(transfer, () => {});
          }
        }
        const r = rootOf(a, work.key);
        if (r.on == null) {
          if (!existsSync(join(r.final, ".git")) && lstatSync(r.final, { throwIfNoEntry: false }) && (await readdir(r.final)).length) throw copyFailure(`${r.final} has files in it now`, "TAKEN");
          const to = await goesOn(existsSync(join(r.final, ".git")) ? String((await git.cloneAt(r.final))?.branch ?? "") : "");
          await git.treePlaced({ top, at: String(r.tree), to: r.final, branch: to.name, had: to.had, commit: work.commit, moved: arrivals.moved }).catch((e) => Promise.reject(unpicked(e)));
          stands(work.key, to.name);
        }
        branches[work.key] = String(rootOf(a, work.key).on);
        not ||= rootOf(a, work.key).to?.not ?? "";
        // What goes where is kept before any of it does: a stop leaves the rest of it to be put, by the same word.
        const free = rootOf(a, work.key).free ?? (await freeIn(r.at, r.final));
        a = arrivals.turned(transfer, (x) => void (rootOf(x, work.key).free = free));
        await linesHere(r.at, r.final, free.made, linesHeard(lines));
        left.push(...[...free.left, ...(await putIn(r.at, r.final, free.made))].map((p) => `${work.key}/${p}`));
        kept.push(...(await ignoredOf(r.final, free.made)).map((p) => `${work.key}/${p}`));
      }
      return { branches, left, kept, not };
    },
    /**
     * What the project is as it came, kept for what changes here to be told by: read by a copy of its own.
     * @param {string} transfer @param {{ other: { id: string, name: string }, left: string[], kept: string[], shared: import("../core/move-wire.js").Common }} o  `left` and `kept` as `put` has them; `shared`: what the clone has in common with the repository there
     */
    async listed(transfer, { other, left, kept, shared }) {
      const { clone, roots } = arrivals.turned(transfer, () => {});
      const its = roots.filter((r) => r.kind !== "chat");
      const worked = its.filter((r) => clone.by[r.key] !== "clone");
      const own = randomBytes(16).toString("hex");
      try {
        await copiers.open(own, { role: "source", what: { roots: worked.map((r) => ({ key: r.key, path: r.final, byGit: true })), take: kept } });
        while (!(await copiers.call(own, { op: "scan", pass: "kept" })).head.done);
        const g = await git.gitOf(Object.fromEntries(worked.map((r) => [r.key, r.final])));
        await copiers.call(own, {
          op: "keep", to: keptFile(dataDir, transfer), without: [],
          facts: { roots: Object.fromEntries(its.map((r) => [r.key, r.final])), other, at: now(), marks: false, left, take: kept, git: g, none: its.filter((r) => clone.by[r.key] === "clone").map((r) => r.key), clone: { folder: clone.folder, main: clone.main }, shared },
        });
      } finally {
        await copiers.drop(own);
      }
    },
  };
}

/** @typedef {ReturnType<typeof createClones>} Clones */

/**
 * Why no chat's work is to be put in a folder now, "" where nobody is at work in it, nor waits there for the person's word. @param {{ work: () => import("../core/running-state.js").RunningState, archive: () => import("../services/memory/archive.js").Archive }} o
 * @returns {(folder: string) => string}
 */
export const atWorkIn = ({ work, archive }) => (folder) => {
  const top = real(folder);
  const inside = pathsThere([{ was: top, now: top }]);
  const a = archive();
  const s = work();
  const at = (/** @type {string} */ chat) => {
    const meta = a.metaOf(chat, ["tree", "cwd"]) ?? {};
    return String(meta.tree?.worktree || meta.cwd || a.getProject(String(a.chainHead(chat)?.project_id ?? ""))?.cwd || "");
  };
  return [...s.holds, ...s.waits].some((h) => h.chat && inside(real(at(h.chat)), null) !== null) ? "a chat is at work in it" : "";
};

/**
 * What waits in a folder, by where it can go in another: `made`, what is new there, and `left`, what stands there already,
 * each a file, or a folder whole. A folder git ignores that stands there is what that machine made for itself: nothing is
 * mixed into it. @param {string} from @param {string} to @returns {Promise<{ made: string[], left: string[] }>}
 */
async function freeIn(from, to) {
  /** @type {string[]} */
  const left = [];
  /** @type {string[]} */
  const made = [];
  /** @param {string} rel */
  const folder = async (rel) => {
    const list = await readdir(longPath(join(from, rel)), { withFileTypes: true }).catch((e) => {
      if (e?.code === "ENOENT") return [];
      throw e;
    });
    /** @type {string[]} */
    const folders = [];
    for (let i = 0; i < list.length; i += AT_ONCE)
      await Promise.all(list.slice(i, i + AT_ONCE).map(async (e) => {
        const path = rel ? `${rel}/${e.name}` : e.name;
        const st = await lstat(longPath(join(to, path))).catch(() => null);
        if (!st) made.push(path);
        else if (e.isDirectory() && st.isDirectory()) folders.push(path);
        else left.push(path);
      }));
    const own = new Set(await ignoredOf(to, folders));
    for (const f of folders) own.has(f) ? left.push(f) : await folder(f);
  };
  await folder("");
  return { made: made.sort(), left: left.sort() };
}
/**
 * The texts among them written as the git here writes them: git's own files came so. Done again, each stays as it is.
 * @param {string} from @param {string} to @param {readonly string[]} paths @param {import("../core/line-ends.js").Machine | null} there  what the other machine's git is told of line ends
 */
async function linesHere(from, to, paths, there) {
  const here = await linesIn(to);
  if (!there || !here || sameEnds(there, here)) return;
  /** @type {string[]} */
  const files = [];
  const own = async (/** @type {string} */ p) => {
    const st = await lstat(longPath(join(from, p))).catch(() => null);
    if (st?.isFile() && st.size <= TEXT_MOST) files.push(p);
    const names = st?.isDirectory() ? await readdir(longPath(join(from, p))) : [];
    if (!names.includes(".git")) for (const n of names) await own(`${p}/${n}`); // a repository in it has its own say
  };
  const ignored = new Set(await ignoredOf(to, [...paths]));
  for (const p of paths) if (!ignored.has(p)) await own(p);
  for (const p of await ignoredOf(to, files)) ignored.add(p);
  const says = await saysWith(to, new Map(files.filter((f) => basename(f) === ATTRIBUTES).map((f) => [f, join(from, f)])));
  const rules = await linesOf(to, files.filter((f) => !ignored.has(f)), there, says).finally(says.done);
  // At the top of what waits, where no folder that goes on takes it along.
  const own_ = longPath(join(from, ".filament-own"));
  for (const [p, rule] of rules) {
    const at = longPath(join(from, p));
    const bytes = inEnds(await readFile(at), rule);
    if (!bytes) continue;
    const st = await lstat(at);
    await removeFile(own_);
    await writeFile(own_, bytes);
    await utimes(own_, st.atimeMs / 1000, st.mtimeMs / 1000);
    await chmod(own_, st.mode);
    moved(own_, at);
  }
}
/** Where one from another drive is laid whole before it has its name. @param {string} to */
const besideOf = (to) => `${to}.filament-tmp`;
/** …put there, never over what stands there by now: what could not be. @param {string} from @param {string} to @param {readonly string[]} paths @returns {Promise<string[]>} */
export async function putIn(from, to, paths) {
  /** @type {string[]} */
  const left = [];
  for (let i = 0; i < paths.length; i += AT_ONCE)
    await Promise.all(paths.slice(i, i + AT_ONCE).map(async (p) => {
      // One that cannot be looked at is not one that is gone.
      const at = (/** @type {string} */ path) => lstat(longPath(path), { bigint: true }).catch((e) => (["ENOENT", "ENOTDIR"].includes(e?.code) ? null : Promise.reject(e)));
      const [has, stands] = await Promise.all([from, to].map((f) => at(join(f, p))));
      if (!has) {
        // Put there before a stop; or, from another drive, whole beside its place and not named yet.
        const beside = besideOf(join(to, p));
        if (!stands && (await at(beside))) await rename(longPath(beside), longPath(join(to, p)));
        return;
      }
      if (stands && has.isFile() && has.ino && stands.ino === has.ino && stands.dev === has.dev) return removeFile(longPath(join(from, p))); // …and this is its other name
      if (stands || !(await renamed(longPath(join(from, p)), longPath(join(to, p))))) left.push(p);
    }));
  return left.sort();
}
/** One put where nothing stands: whether it was. A rename, or one file after another where a folder in the project is a drive of its own: beside its place until all of it is there, which a stop leaves to go on. @param {string} from @param {string} to */
async function renamed(from, to) {
  // The branch it was in may have been left since, and a file be where a folder was.
  const made = await mkdir(dirname(to), { recursive: true }).then(() => true, (e) => (["EEXIST", "ENOTDIR"].includes(e?.code) ? false : Promise.reject(e)));
  if (!made) return false;
  const file = (await lstat(from)).isFile();
  try {
    // By a second name first, where the drive gives one: a rename would take the place of a file that came to be there just now.
    if (file) await link(from, to);
    else await rename(from, to);
    if (file) await removeFile(from);
    return true;
  } catch (/** @type {any} */ e) {
    if (e?.code === "EEXIST" || e?.code === "ENOTEMPTY") return false;
    if (file && e?.code !== "EXDEV") return rename(from, to).then(() => true);
    if (e?.code !== "EXDEV") throw e;
  }
  const beside = besideOf(to);
  const over = async (/** @type {string} */ a, /** @type {string} */ b) => {
    if (!(await lstat(a)).isDirectory()) return moved(a, b);
    await mkdir(b, { recursive: true });
    for (const n of await readdir(a)) await over(join(a, n), join(b, n));
  };
  await over(from, beside);
  await rename(beside, to);
  await removeTree(from);
  return true;
}
