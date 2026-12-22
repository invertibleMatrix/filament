// @ts-check
// Run on, the desk's side (the remote desk's s2b): a folder of the person's sent to another machine for a chat of
// theirs to run there, and what that chat changed brought back into the folder. Each such send is a record kept here
// (`remote-work.json`), apart from the sub-agents' registry: the machine, the copy placed there for the person
// (services/copies.js `owned`, POST /transfers/place `for: "person"`), the commit it went at, the chat this Filament's
// app started in it there, and what was brought back of it. The send and the bring back ride this Filament's agents'
// device there (remote-agents.js `placeForPerson`, `takeBack`); the chat is started by the app's own device there, the
// copy's machine key, and named to the record after — one never named goes with its ref once the copy there waits for a
// chat no more (`PLACED_MS`). What comes back is applied as a sub-agent's work is
// (adapters/git/worktree.js `applyTaskWork`): a file the person left as it was takes its version, one both changed is
// merged three ways, and one that cannot come through stops the whole apply with choices — nothing written.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git, repoOf } from "../adapters/git/snapshot.js";
import { applyTaskWork, notApplied, previewApply, writtenIn } from "../adapters/git/worktree.js";
import { BIND_MS } from "../services/transfers.js";
import { replaceFileSync } from "../files/replace-file.js";

/** Where a record's commits are held in the folder's repository, against git's pruning: `<id>/copy`, `/back`, `/applied`. */
export const WORK_REF_PREFIX = "refs/filament/work/";
/** How many records are kept: past it, the oldest brought back or gone go first. */
export const WORKS_MAX = 200;
/**
 * How long a record waits for its chat to be named (`placed`): as long as its copy there is held for a chat to start
 * (services/transfers.js `BIND_MS`). Past it, a send whose chat never started there, or was never named here — its
 * start refused, its page gone —, goes with its ref.
 */
export const PLACED_MS = BIND_MS;

/**
 * One send: `machine`, where it went; `folder`, the folder it went from (a chat's, in its repository `repo`); `project`,
 * the repository's folder name; `base`, the commit it went at, uncommitted work in it; `copy`, the copy placed there,
 * and `cwd`, this folder in it, where the chat starts; `chat`, the chat started there ("" until named); `back`, the last
 * capture brought here; `applied`, the last one applied to the folder, which the next is measured from; `left`, what
 * stayed here of the send, or there of the last bring back, with why; `state`: `placed` (no chat named yet), `running`
 * (a chat named), `brought` (its change applied), `gone` (its copy there went); `waiting`, what its chat changed there
 * that the folder has not taken yet, as the last look found it (`check`: the capture, how many files, how many of them
 * would stop an apply), null where it found none; `checkedAt`, that look's moment here; `seen`, the chat's newest
 * moment there, by that machine's clock, as the desk saw it at that look.
 * @typedef {{ id: string, machine: { id: string, name: string }, folder: string, repo: string, project: string, base: string,
 *   copy: { id: string, folder: string }, cwd: string, chat: string, back: string, applied: string, left: { path: string, why: string }[], leftMore?: number,
 *   files: number, bytes: number, madeAt: number, broughtAt: number, state: "placed" | "running" | "brought" | "gone",
 *   source?: import("../core/transfer-set.js").SentSet, result?: import("./worktree-sets.js").WorkerSet,
 *   waiting: WorkWaiting | null, checkedAt: number, seen: number }} RemoteWork
 */
/** What waits to come back, as a look found it. @typedef {{ at: string, files: number, conflicts: number }} WorkWaiting */
/** A file that would come back, as a look or a bring back says it. @typedef {{ path: string, status: string, added: number, removed: number }} WorkFile */
/**
 * What the person is asked before a send (remote-agents.js `SendAsk`, its `untracked` the first `SAID_MAX`), and more:
 * `untrackedCount`, all of them; `fresh` (the first `SAID_MAX`) and `freshCount`, the files in no commit that no yes of
 * theirs for this repository and machine named yet; `lfs`, how many files Git LFS keeps, whose content stays here (a
 * build that needs it fails there); `id`, this ask's, which their yes names (`WorkAllow`).
 * @typedef {import("./agent/remote-agents.js").SendAsk & { untrackedCount: number, fresh: string[], freshCount: number, lfs: number, id: string }} WorkAsk
 */
/** The person's yes to a send: the `id` of the ask they answered. @typedef {{ ask: string }} WorkAllow */
/** What the person said yes to, by machine and repository: the files in no commit that went on it, and Git LFS's. @typedef {{ untracked: string[], lfs: boolean }} WorkYes */

/** The most files an ask names, or a look at what waits: the rest are counted. */
export const SAID_MAX = 200;
/** The longest a look at what a copy changed runs. */
const LOOK_MOST_MS = 30 * 60_000;

/** An error with the status a route answers it by. @param {number} status @param {string} words @param {Record<string, unknown>} [more] */
const refused = (status, words, more = {}) => Object.assign(new Error(words), { status, ...more });

/**
 * @param {{ dataDir: string | null, remote: Pick<ReturnType<typeof import("./agent/remote-agents.js").createRemoteAgents>, "placeForPerson" | "takeBack" | "placesFor"> & Partial<Pick<import("./agent/remote-agents.js").RemoteAgents, "takeSet">>,
 *   sets?: () => ReturnType<typeof import("./worktree-sets.js").createWorktreeSets> | null,
 *   may?: (repo: string) => string, inRepo?: (<T>(repo: string, fn: () => Promise<T>) => Promise<T>) | null,
 *   clock?: () => number, wrote?: (w: { repo: string, paths: string[], since: number }) => Promise<void> | void,
 *   now?: () => number, log?: (level: string, line: string) => void }} o
 *   `may`: why a repository may not be sent nor written by a bring back here, "" where it may (a chat's folder, as its
 *   start judges one: the whole repository goes and comes back); `inRepo`: a write into a repository in its turn, beside
 *   no other — a sub-agent's Apply's (subagents.js `inRepoAhead`) —, else one at a time here; `wrote`: what a bring
 *   back wrote in a repository, and the moment before it began by the rounds' `clock`
 */
export function createRemoteWork({ dataDir, remote, sets, may = () => "", inRepo = null, now = Date.now, clock = now, wrote = () => {}, log = () => {} }) {
  const file = dataDir ? join(dataDir, "remote-work.json") : null;
  // The yeses apart, written only when one changes: a yes names every file in no commit that went on it, thousands in
  // a game's repository, and the records are written at every send and bring back.
  const yesFile = dataDir ? join(dataDir, "remote-work-yes.json") : null;
  /** @param {string | null} f */
  const read = (f) => {
    try {
      return f ? JSON.parse(readFileSync(f, "utf8")) : null;
    } catch (/** @type {any} */ e) {
      if (e?.code !== "ENOENT") log("warn", `[remote-work] ${f} could not be read (${e?.message || e}): it starts empty`);
      return null;
    }
  };
  const j = read(file);
  /** @type {RemoteWork[]} */
  let works = Array.isArray(j?.works) ? j.works.filter((/** @type {any} */ w) => w && typeof w.id === "string" && typeof w.repo === "string") : [];
  const y = read(yesFile);
  /** What the person said yes to, by machine and repository. @type {Record<string, Record<string, WorkYes>>} */
  const allowed = y?.allowed && typeof y.allowed === "object" ? y.allowed : {};
  /** @param {string | null} f @param {unknown} what */
  const keep = (f, what) => {
    if (!f) return;
    try {
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(`${f}.tmp`, JSON.stringify(what), { mode: 0o600, flush: true });
      replaceFileSync(`${f}.tmp`, f);
    } catch (/** @type {any} */ e) {
      log("warn", `[remote-work] could not keep ${f}: ${e?.message || e}`);
    }
  };
  const save = () => keep(file, { version: 1, works });
  const saveYes = () => keep(yesFile, { version: 1, allowed });
  /** A repository as Windows compares one. @param {string} repo */
  const repoKey = (repo) => (process.platform === "win32" ? repo.toLowerCase() : repo);
  /** One record's bring backs and its forgetting, one at a time; and, `inRepo` none, one repository's writes. @type {Map<string, Promise<unknown>>} */
  const turns = new Map();
  /** @template T @param {string} id @param {() => Promise<T>} fn @returns {Promise<T>} */
  const inTurn = (id, fn) => {
    const run = (turns.get(id) ?? Promise.resolve()).catch(() => {}).then(fn);
    turns.set(id, run);
    return run.finally(() => turns.get(id) === run && turns.delete(id));
  };
  /**
   * The looks under way (`check`), by record: a large copy over a slow link takes longer than an asker waits, so the look
   * runs on to its end and the next ask joins it. @type {Map<string, Promise<any>>}
   */
  const looks = new Map();
  /** A look as one asker waits on it: hung up, the wait alone ends. @template T @param {Promise<T>} p @param {AbortSignal | null} signal @returns {Promise<T>} */
  const whileAsked = (p, signal) =>
    new Promise((resolve, reject) => {
      const off = () => reject(refused(408, "the look goes on, but this ask for it hung up"));
      if (signal?.aborted) off();
      signal?.addEventListener("abort", off, { once: true });
      p.then(resolve, reject).finally(() => signal?.removeEventListener("abort", off));
    });
  /** @template T @param {string} repo @param {() => Promise<T>} fn @returns {Promise<T>} */
  const writeIn = (repo, fn) => (inRepo ? inRepo(repo, fn) : inTurn(`repo:${repoKey(repo)}`, fn));
  /** An ask's id: what it asked of which repository and machine. @param {unknown[]} what */
  const askId = (what) => createHash("sha256").update(JSON.stringify(what)).digest("hex");
  /** Hold a commit under the record's ref, or let it go. @param {string} repo @param {string} id @param {string} name @param {string} commit */
  const hold = async (repo, id, name, commit) => {
    const r = await git(commit ? ["update-ref", `${WORK_REF_PREFIX}${id}/${name}`, commit] : ["update-ref", "-d", `${WORK_REF_PREFIX}${id}/${name}`], { cwd: repo });
    if (r.code !== 0) log("warn", `[remote-work] ${repo}: ${WORK_REF_PREFIX}${id}/${name} could not be ${commit ? "written" : "removed"}: ${String(r.err || r.out).trim().slice(0, 200)}`);
  };
  /** @param {RemoteWork} w @param {string} name @param {string} value */
  async function holdWork(w, name, value) {
    if (!w.source) return hold(w.repo, w.id, name, value);
    const source = w.source;
    if (!value) {
      const current = await sets?.()?.remoteSource(source.root, source.id).catch(() => null);
      if (!current || current.rootId !== source.rootId || current.members.length !== source.members.length ||
          current.members.some((m, i) => m.id !== source.members[i].id || m.repo !== source.members[i].repo)) return;
    }
    for (const [i, m] of source.members.entries()) {
      const result = w.result?.members[i];
      const sha = name === "copy" ? m.base : result?.head;
      if (value && !sha) throw refused(409, "The workspace is missing " + m.prefix);
      await hold(m.repo, w.id, name, value ? String(sha) : "");
    }
  }
  function workspace() {
    const service = sets?.();
    if (!service) throw refused(409, "The workspace is unavailable.");
    return service;
  }
  /** @param {RemoteWork} w @param {string} from @param {string} to */
  function preview(w, from, to) {
    if (!w.source) return previewApply(w.repo, { base: from, head: to });
    if (!w.result) throw refused(409, "No workspace result is available.");
    return workspace().previewWorker(w.result, w.id, w.source.id, w.repo);
  }

  /** How many files of the repository Git LFS keeps: their content never goes (adapters/git/send.js). @param {string} repo */
  const lfsCount = async (repo) => {
    const r = await git(["ls-files", "-z", ":(attr:filter=lfs)"], { cwd: repo });
    return r.code === 0 ? String(r.out).split("\0").filter(Boolean).length : 0;
  };
  /** A record as said: a copy. @param {RemoteWork} w @returns {RemoteWork} */
  const said = ({ source, result, ...w }) => ({ ...w, machine: { ...w.machine }, copy: { ...w.copy }, left: w.left.map((l) => ({ ...l })), waiting: w.waiting ? { ...w.waiting } : null, checkedAt: w.checkedAt || 0, seen: w.seen || 0 });
  /** @param {{ path: string, status: string, added: number, removed: number }} f @returns {WorkFile} */
  const fileOf = (f) => ({ path: f.path, status: f.status, added: f.added, removed: f.removed });
  /**
   * The record's copy captured there and taken in here (remote-agents.js `takeBack`), from what this repository holds of
   * it, and held under its `back` ref; its copy gone said (410), one whose chat's turn still runs there (409 `runs`).
   * @param {RemoteWork} w @param {AbortSignal | null} signal
   */
  const capture = async (w, signal) => {
    if (!w.chat) throw refused(409, `no chat of yours was named for its copy on ${w.machine.name} yet: start one there first`);
    if (!existsSync(w.repo)) throw refused(410, `${w.repo}, the folder it went from, is gone from this machine: nothing can come back into it`);
    const no = may(w.repo);
    if (no) throw refused(403, no);
    /** @type {Awaited<ReturnType<typeof remote.takeBack>>} */
    let got;
    try {
      if (w.source) {
        if (!remote.takeSet || !sets?.()) throw refused(409, "This workspace is unavailable.");
        for (const m of w.source.members) {
          const why = may(m.repo);
          if (why) throw refused(403, why);
        }
        const result = await remote.takeSet(w.machine.id, { copy: w.copy.id, chat: w.chat, set: w.source, owner: w.id, previous: w.result, signal });
        w.result = result.set;
        got = result;
      } else got = await remote.takeBack(w.machine.id, { copy: w.copy.id, chat: w.chat, repo: w.repo, base: w.base, haves: [w.back, w.applied].filter(Boolean), signal });
    } catch (/** @type {any} */ e) {
      if (e?.status) throw e;
      if (e?.kind === "gone") {
        w.state = "gone";
        w.waiting = null;
        save();
      }
      if (e?.runs) throw refused(409, `${w.machine.name} is still working in your chat there: bring its changes back once its turn ends`, { kind: "runs" });
      throw refused(e?.kind === "gone" ? 410 : e?.kind === "refused" ? 422 : 503, String(e?.message || e), { kind: e?.kind || "cut" });
    }
    if (got.commit !== w.back) {
      w.back = got.commit;
      await holdWork(w, "back", got.commit);
      save();
    }
    return got;
  };
  /**
   * The records whose chat was never named within `PLACED_MS` of their send forgotten, their refs with them: their copy
   * there is held for a chat no more, and no chat of theirs is named. Read before any record is.
   */
  const lapse = () => {
    const old = works.filter((w) => w.state === "placed" && !w.chat && now() - w.madeAt >= PLACED_MS);
    if (!old.length) return;
    works = works.filter((w) => !old.includes(w));
    save();
    for (const w of old) void holdWork(w, "copy", "").catch((e) => log("warn", `[remote-work] could not release ${w.id}: ${e.message}`));
  };
  /** @param {string} id */
  const find = (id) => {
    lapse();
    const w = works.find((x) => x.id === String(id));
    if (!w) throw refused(404, `no Run on ${String(id).slice(0, 60)} here`);
    return w;
  };
  /** Past `WORKS_MAX`, the oldest brought back or gone go, their refs with them; one still in use never does, kept past it. */
  const trim = async () => {
    while (works.length > WORKS_MAX) {
      const old = [...works].sort((a, b) => a.madeAt - b.madeAt).find((w) => w.state === "brought" || w.state === "gone");
      if (!old) return;
      works = works.filter((w) => w !== old);
      for (const n of ["copy", "back", "applied"]) await holdWork(old, n, "");
    }
  };

  return {
    // The server opens the archive and recovers the worktrees before it can release their refs.
    lapse,
    /** Every record, newest first. @returns {RemoteWork[]} */
    list: () => {
      lapse();
      return [...works].sort((a, b) => b.madeAt - a.madeAt).map(said);
    },
    /** @param {string} id @returns {RemoteWork | null} */
    get: (id) => {
      lapse();
      const w = works.find((x) => x.id === String(id));
      return w ? said(w) : null;
    },
    /**
     * Where a chat in the folder may run (Run on's chip and its Auto): the folder in git and each machine as
     * `remote.placesFor` reads them, and the machine its repository last went to from here (`last`), Auto's tie-break.
     * @param {string} folder
     */
    async places(folder) {
      lapse();
      const [p, found] = await Promise.all([remote.placesFor({ folder }), repoOf(folder).catch(() => null)]);
      const key = repoKey(found?.repo || folder);
      const newest = key ? works.filter((w) => repoKey(w.repo) === key).sort((a, b) => b.madeAt - a.madeAt)[0] : null;
      return { ...p, last: newest?.machine.id ?? null };
    },
    /**
     * Run on: the folder `folder` is in sent to the machine `machine` names and placed there for the person's chat. A
     * send asks first (`WorkAsk`, thrown with status 409 and `ask`, before its bundle is built) where this repository
     * never went to that machine with the person's yes, where files in no commit that no yes named go now, and where Git
     * LFS keeps files whose content stays here; `allow`, the person's yes to that very ask, sends it. → the record;
     * refused in words, with a status.
     * @param {{ machine: string, folder: string, allow?: WorkAllow | null, signal?: AbortSignal | null }} o
     * @returns {Promise<RemoteWork>}
     */
    async send({ machine, folder, allow = null, signal = null }) {
      const source = await sets?.()?.remoteSource(folder);
      const found = source ? { repo: source.root } : await repoOf(folder);
      if (!found.repo) throw refused(400, `${folder} is in no git repository: Run on sends a repository's copy`);
      const top = found.repo;
      const no = may(top);
      if (no) throw refused(403, no);
      for (const m of source?.members ?? []) {
        const why = may(m.repo);
        if (why) throw refused(403, why);
      }
      // The machine's id, as the send names it before it asks (`sent.has`): a yes is one machine's, whatever its name.
      let machineId = "";
      /** @param {import("./agent/remote-agents.js").SendAsk} o */
      const ask = async (o) => {
        const key = source ? source.id + "/" + source.rootId : repoKey(top);
        const by = allowed[machineId]?.[key] ?? null;
        if (!!source !== !!o.selection) throw refused(409, "The workspace changed before sending.");
        const lfs = source ? (await Promise.all(source.members.map((m) => lfsCount(m.repo)))).reduce((v, n) => v + n, 0) : await lfsCount(top);
        const had = new Set(by?.untracked ?? []);
        const fresh = o.untracked.filter((u) => !had.has(u));
        // Asked the first time, again where files in no commit that no yes named go now, and where LFS keeps files.
        if (by && !(source && o.left.length) && !fresh.length && !(lfs > 0 && !by.lfs)) return true;
        const id = askId([machineId, key, [...o.untracked].sort(), lfs, !!by, ...(o.selection ? [o.selection] : [])]);
        if (allow?.ask !== id) {
          /** @type {WorkAsk} */
          const said = { ...o, untracked: o.untracked.slice(0, SAID_MAX), untrackedCount: o.untracked.length, fresh: fresh.slice(0, SAID_MAX), freshCount: fresh.length, lfs, id };
          throw refused(409, `${o.project} goes to ${o.machine} on your yes`, { ask: said });
        }
        // What went on it, kept: the files in no commit now, and LFS's yes.
        allowed[machineId] = { ...allowed[machineId], [key]: { untracked: [...o.untracked], lfs: lfs > 0 || !!by?.lfs } };
        saveYes();
        return true;
      };
      /** @type {Awaited<ReturnType<typeof remote.placeForPerson>>} */
      let out;
      try {
        const sent = { has: (/** @type {string} */ id) => ((machineId = String(id)), false), add: () => {} };
        out = await remote.placeForPerson(machine, { folder, ask, sent, signal });
      } catch (/** @type {any} */ e) {
        if (e?.ask) throw e;
        throw refused(/no machine "/.test(String(e?.message)) ? 404 : 422, String(e?.message || e));
      }
      const id = randomUUID();
      /** @type {RemoteWork} */
      const w = { id, machine: out.machine, folder, repo: out.repo, project: out.project, base: out.commit, ...(out.set ? { source: out.set } : {}), copy: out.copy, cwd: out.cwd, chat: "", back: "", applied: "", left: out.left, files: out.files, bytes: out.bytes, madeAt: now(), broughtAt: 0, state: "placed", waiting: null, checkedAt: 0, seen: 0 };
      await holdWork(w, "copy", out.commit);
      lapse();
      works.push(w);
      await trim();
      save();
      log("info", `[remote-work] ${out.project} went to ${out.machine.name} for a chat of yours (${out.files} files)`);
      return said(w);
    },
    /**
     * The chat this Filament's app started in the record's copy there, named to it: what it changed is brought back from
     * there. Another started there in its place names itself the same way. @param {string} id @param {string} chat
     * @returns {RemoteWork}
     */
    chat(id, chat) {
      const w = find(id);
      const c = String(chat ?? "").trim();
      if (!c || c.length > 200) throw refused(400, "chat is the id of the chat started in its copy there");
      w.chat = c;
      if (w.state === "placed") w.state = "running";
      save();
      return said(w);
    },
    /**
     * What the record's chat changed there, brought back (remote-agents.js `takeBack`) and applied to the folder from
     * where the last apply left it (`applied`, else the commit sent): as uncommitted edits, nothing committed, the index
     * and HEAD untouched. A file both changed that cannot come through stops it, nothing written (`conflicts`), until the
     * person's `choices` (by path: `yours`, `its`, `both`) or an `overlap` way name one for each, for the capture they
     * saw (`at`, as `conflicts` or a look came with it: one taken since says `moved`, `at` alone too — what the person
     * was shown is what comes), and for their files as they saw them (`yours`, as `conflicts` came with it: one changed
     * here since stops again, its choice to make anew). The folder is judged as it stands when each file is written: a
     * file the person changes as it comes in stops it, said, what was written put back. A write the folder would not
     * take is said in words (`error`), nothing written, with no choice to make; one it could not all put back says
     * `partial` and the files to check by hand (`stuck`). → what came in and what stayed there; refused in words, with a
     * status (410 where its copy there went).
     * @param {string} id
     * @param {{ choices?: Readonly<Record<string, import("../adapters/git/worktree.js").ApplyChoice>>, overlap?: import("../adapters/git/worktree.js").OverlapWay | null, at?: string, yours?: Readonly<import("../adapters/git/worktree.js").SeenYours> | null, signal?: AbortSignal | null }} [o]
     * @returns {Promise<{ ok: true, work: RemoteWork, unchanged: boolean, files: { path: string, status: string, added: number, removed: number }[], came: { path: string, how: string }[], left: { path: string, why: string }[], leftMore?: number }
     *   | { ok: false, work: RemoteWork, conflicts: import("../adapters/git/worktree.js").ApplyConflict[], yours?: import("../adapters/git/worktree.js").SeenYours, stuck?: string[], partial?: true, moved?: true, error?: string, at: string, left: { path: string, why: string }[], leftMore?: number }>}
     */
    back(id, { choices = {}, overlap = null, at = "", yours = null, signal = null } = {}) {
      return inTurn(String(id), async () => {
        const w = find(id);
        const got = await capture(w, signal);
        const from = w.applied || w.base;
        // The copy as the folder had it last: nothing to bring. One put back there as it went, after an apply, brings
        // that back (its `unchanged` capture is the commit sent).
        if (got.commit === from) {
          w.waiting = null;
          save();
          return { ok: /** @type {const} */ (true), work: said(w), unchanged: true, files: [], came: [], left: got.left, ...(got.leftMore ? { leftMore: got.leftMore } : {}) };
        }
        // The capture the person saw (`at`, which choices name always): one taken since is shown again with what stops it
        // now, nothing written — what they were shown is what comes, or nothing does.
        if ((at || Object.keys(choices).length || overlap) && at !== got.commit) {
          const now = await preview(w, from, got.commit).catch(() => null);
          return { ok: /** @type {const} */ (false), work: said(w), conflicts: now?.conflicts ?? [], yours: now?.yours ?? {}, moved: true, at: got.commit, left: got.left, ...(got.leftMore ? { leftMore: got.leftMore } : {}), error: `it changed again on ${w.machine.name} since those choices: choose again for what stops it now` };
        }
        const applied = await writeIn(w.repo, async () => {
          const since = clock();
          const out = w.result && w.source
            ? await workspace().applyWorker(w.result, w.id, w.source.id, w.repo, { choices, overlap, yours, signal: signal ?? undefined })
            : await applyTaskWork(w.repo, { base: from, head: got.commit }, { choices, overlap, yours });
          if (out.ok) for (const b of writtenIn(w.repo, out.files, out.came, w.source && w.result?.members)) await wrote({ ...b, since });
          return out;
        });
        if (!applied.ok) {
          // A file whose change overlaps the person's edits asks a choice for it, as it stands now. A write the folder
          // would not take (a file an editor holds, a version git cannot read, one changed as it came in) is said as
          // that, with none to make — Keep yours there would mark as come a change that never came —; one it could not
          // all put back names the files to check by hand.
          const failed = !!applied.stuck || applied.conflicts.some((c) => !c.kind);
          return { ...(failed ? notApplied(applied) : { ok: /** @type {const} */ (false), conflicts: applied.conflicts, yours: applied.yours ?? {} }), work: said(w), at: got.commit, left: got.left, ...(got.leftMore ? { leftMore: got.leftMore } : {}) };
        }
        w.applied = got.commit;
        w.broughtAt = now();
        w.state = "brought";
        w.left = got.left;
        w.leftMore = got.leftMore;
        w.waiting = null;
        if (w.result) for (const m of w.result.members) m.base = m.head;
        await holdWork(w, "applied", got.commit);
        save();
        log("info", `[remote-work] ${applied.files.length} files of ${w.project} came back from ${w.machine.name}`);
        return { ok: /** @type {const} */ (true), work: said(w), unchanged: false, files: applied.files.map(fileOf), came: applied.came, left: got.left, ...(got.leftMore ? { leftMore: got.leftMore } : {}) };
      });
    },
    /**
     * A look at what the record's chat changed there that the folder has not taken yet: captured and taken in here as a
     * bring back's is, and what its apply would do read (`previewApply`) — nothing written to the folder. Kept on the
     * record (`waiting`, null where nothing waits), with the chat's newest moment there the desk saw (`seen`), so the
     * desk looks again only once it moves. → the files (the first `SAID_MAX`, all counted), how each would come in
     * (`came`), those that would stop an apply and the person's files they were read with (`yours`, which choices name
     * back), the capture (`at`) and what stayed there; refused as a bring back is (409 `runs` while a turn of it runs).
     * @param {string} id @param {{ seen?: number, signal?: AbortSignal | null }} [o]
     * @returns {Promise<{ work: RemoteWork, unchanged: boolean, files: WorkFile[], count: number, came: { path: string, how: string }[], conflicts: import("../adapters/git/worktree.js").ApplyConflict[], yours: import("../adapters/git/worktree.js").SeenYours, at: string, left: { path: string, why: string }[], leftMore?: number }>}
     */
    check(id, { seen = 0, signal = null } = {}) {
      const key = String(id);
      const look = looks.get(key) ?? inTurn(key, async () => {
        const w = find(id);
        const got = await capture(w, AbortSignal.timeout(LOOK_MOST_MS));
        const from = w.applied || w.base;
        const p = got.commit === from ? null : await preview(w, from, got.commit);
        w.checkedAt = now();
        if (seen > 0) w.seen = seen;
        // What waits is what would change the folder: a file it already holds as the chat left it comes in "same", and
        // is none of them (the review of s2d).
        const differ = p ? p.came.filter((c) => c.how !== "same").length + p.conflicts.length : 0;
        w.waiting = differ ? { at: got.commit, files: differ, conflicts: p?.conflicts.length ?? 0 } : null;
        save();
        return { work: said(w), unchanged: !w.waiting, files: (p?.files ?? []).slice(0, SAID_MAX).map(fileOf), count: p?.files.length ?? 0, came: (p?.came ?? []).slice(0, SAID_MAX), conflicts: p?.conflicts ?? [], yours: p?.yours ?? {}, at: got.commit, left: got.left, ...(got.leftMore ? { leftMore: got.leftMore } : {}) };
      });
      if (!looks.has(key)) {
        looks.set(key, look);
        void look.catch(() => {}).then(() => looks.delete(key));
      }
      return whileAsked(look, signal);
    },
    /**
     * A record forgotten here, its commits' refs with it, once a bring back under way has ended; its copy there is that
     * machine's to clear. @param {string} id
     */
    forget(id) {
      return inTurn(String(id), async () => {
        const w = find(id);
        works = works.filter((x) => x !== w);
        save();
        for (const n of ["copy", "back", "applied"]) await holdWork(w, n, "");
        return true;
      });
    },
  };
}

/** @typedef {ReturnType<typeof createRemoteWork>} RemoteWorkStore */
