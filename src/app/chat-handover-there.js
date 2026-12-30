// @ts-check
// A chat that goes on on another machine, where it comes: what the machine it comes from asks of this one beside the
// calls of the copy itself (services/move), each under the transfer's ticket. `look`: may it stand here, and where.
// `land`: the folders made ready. `ready`: what came is read whole, the chats' package proven to be the one sent, git's own
// paths in the project put right in its place, and the project set aside again — so nothing stands here under its name, and
// nothing here can write in the chat, which this machine does not show. `open`: that machine gave the chats up, for good
// and on its disk (chat-handover.js), so they are this one's now: the project in its place, the chats in the archive, then
// written here. `cancel`: all that came goes again; never once `open` was asked.
//
// Each may be asked twice, or again after a stop: it goes on from where it was, and is done once. They are asked in turn,
// each with a number above the last one's: one step at a time, and one that comes late, after a newer, changes nothing.
//
// A chat that left this machine comes back to the project it left, where that stands still (project-return.js): `stands`
// says so first, `brought` and `clash` what this machine did to it since, `tips` what its repositories have.
//
// One whose repository is here already may come into that one by git (project-clone.js): `look` says which it is and
// where it can go, `has` what of its commits are here.
import { MOVE_WIRE, copyFailure, isRef, isSha, isTransfer, underOf } from "../core/move-wire.js";
import { pathsThere } from "../core/chat-rows.js";
import { wentHeard } from "../core/move-note.js";
import { clip } from "../core/text.js";
import { real } from "../adapters/git/move-repo.js";
import { badName } from "../adapters/git/places.js";
import { KEPT_DIR, keptFile, openKept } from "../services/move/kept-list.js";
import { tryRemoveFileSync } from "../files/remove-tree.js";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { GIT_ROOT } from "./project-return.js";

/** How long a step is waited for before it is said to be still at it: every call answers in a request's time, and is asked again. */
const ANSWER_MS = 1000;
/** The waits before chats given to this machine that could not be opened are tried again by itself, the last one over again. */
const AGAIN_MS = [30_000, 2 * 60_000, 10 * 60_000];
/** The package's folder on the wire, and where it lands in the transfer's own. */
export const CHAT_ROOT = "chat";
/** Where the package is taken in, to be proven, in the transfer's folder. */
const STAGED = "staged";
/** How many commits, and files of git LFS, are asked about in one step. */
const HAS_MOST = 100_000;
/** How many files git lists otherwise here than there are kept with the chat. */
const OTHERWISE_MOST = 500;

/**
 * @typedef {{ role: "there", state: "landing" | "ready" | "opening", at: number, from: { id: string, name: string }, digest?: string, epoch?: number,
 *   ids?: string[], projects?: { folder: string, name: string | null, cwd?: string }[], homes?: import("../core/chat-rows.js").Home[], went?: ReturnType<typeof wentHeard> & Pick<import("../core/move-note.js").WentTo, "otherwise">, bare?: string[], windows?: boolean, wire?: { key: string, was: string[] }[], trees?: import("./project-clone.js").Ours["trees"], asked?: { key: string, name: string } | null, inClone?: { branches: Record<string, string>, left: string[], kept: string[], not: string }, branch?: { folder: string, name: string, from: string | null, not?: string }, returned?: import("./project-return.js").Returned, shared?: import("../core/move-wire.js").Common }} Coming
 *   `bare`: the folders that are git's own alone; `wire`, `trees`, `asked` and `inClone`: of a project that comes into a clone
 *   here, how its folders' paths were written there, how each stood, the new branch and whose it is, and what became of them; `branch`: the new one the chat's own folder is put on, and the one it came on; `windows`: whether the machine it comes from is one; `returned`: what was
 *   done to a project the chat came back to, and `shared`, what its repository has in common with the one there since
 */

/**
 * @param {{ dataDir: string, copiers: import("../services/move/copiers.js").Copiers, tickets: import("../services/move/tickets.js").Tickets,
 *   records: ReturnType<typeof import("../services/move/records.js").createMoveRecords<Coming>>, arrivals: import("./project-arrival.js").Arrivals, returns: import("./project-return.js").Returns, clones: import("./project-clone.js").Clones,
 *   packages: import("./sessions/chat-package.js").ChatPackages, owners: import("../services/chat-owner.js").ChatOwners,
 *   archive: () => import("../services/memory/archive.js").Archive, git: Pick<typeof import("../adapters/git/move-repo.js"), "gitThere" | "putRight" | "stateOf" | "branchOff"> & Pick<typeof import("../adapters/git/by-git.js"), "hasOf"> & Pick<typeof import("../adapters/git/repo-back.js"), "gitOf">,
 *   machine: () => { id: string, name: string }, version: string, system: () => string, resolves: (model: string) => boolean,
 *   opened?: (chats: string[]) => void, now?: () => number, againMs?: readonly number[], log?: (level: string, line: string) => void }} o
 *   `resolves`: whether a chat could answer here on a model of that name; `opened`: told of the chats that are this machine's now
 */
export function createHandoverThere({ dataDir, copiers, tickets, records, arrivals, returns, clones, packages, owners, archive, git, machine, version, system, resolves, opened = () => {}, now = Date.now, againMs = AGAIN_MS, log = () => {} }) {
  /** @typedef {{ name: string, n: number, stop: AbortController, over: boolean, out: any, error: any, ended: Promise<void> }} Job */
  /** What is under way for each transfer: one step at a time. @type {Map<string, Job>} */
  const jobs = new Map();
  /** The number of the newest step asked of each. @type {Map<string, number>} */
  const newest = new Map();
  let stopped = false;

  /** @param {string} transfer @param {string} name @param {number} n @param {(signal: AbortSignal) => Promise<any>} work @returns {Job} */
  const begin = (transfer, name, n, work) => {
    const stop = new AbortController();
    /** @type {Job} */
    const job = { name, n, stop, over: false, out: null, error: null, ended: Promise.resolve() };
    job.ended = work(stop.signal).then((out) => void (job.out = out), (e) => void (job.error = e)).then(() => void (job.over = true));
    jobs.set(transfer, job);
    return job;
  };
  /**
   * One of a transfer's steps, joined where it is under way; `more` while it is. A newer one asked for ends it — but not
   * the opening, which nothing ends: the chats are this machine's by then.
   * @param {string} transfer @param {string} name @param {any} head @param {(signal: AbortSignal) => Promise<any>} work
   */
  const step = async (transfer, name, head, work) => {
    const n = Number(head.n);
    if (!Number.isSafeInteger(n) || n < 1) throw copyFailure("a step of a move says its number", "BAD");
    /** @type {NodeJS.Timeout | undefined} */
    let late;
    const answer = new Promise((/** @type {(v?: any) => void} */ r) => (late = setTimeout(r, ANSWER_MS)));
    const may = () => {
      if (stopped) throw copyFailure("Filament is stopping", "ENDED");
      if (name !== "open") notOpen(transfer);
      if (!tickets.get(transfer)) throw copyFailure("this move ended here", "TICKET");
      if (n < (newest.get(transfer) ?? 0)) throw copyFailure("a newer step of this move was asked for since", "LATE");
    };
    try {
      may();
      newest.set(transfer, n);
      let job = jobs.get(transfer);
      while (job && !(job.name === name && (job.n === n || (name === "open" && !job.over)))) {
        job.stop.abort(copyFailure("the move was stopped", "STOPPED"));
        await Promise.race([job.ended, answer]);
        if (!job.over) return { more: true };
        if (jobs.get(transfer) === job) jobs.delete(transfer);
        may();
        job = jobs.get(transfer);
      }
      job ??= begin(transfer, name, n, work);
      await Promise.race([job.ended, answer]);
      if (!job.over) return { more: true };
      // Failed, it is tried again as it is asked again; opened, no step is asked of it any more.
      if ((job.error || name === "open") && jobs.get(transfer) === job) jobs.delete(transfer);
      if (job.error) throw job.error;
      if (name === "open") newest.delete(transfer);
      return job.out;
    } finally {
      clearTimeout(late);
    }
  };

  /** Whether the transfer's chats are this machine's, or are becoming so. @param {string} transfer */
  const isOpen = (transfer) => owners.get(transfer)?.standing === "here" || records.read(transfer)?.state === "opening";
  /** …of one that came into a clone here. @param {string} transfer @param {Coming} r */
  const kept = async (transfer, r) => {
    try {
      await clones.listed(transfer, { other: r.from, left: r.inClone?.left ?? [], kept: r.inClone?.kept ?? [], shared: sharedNow(r) });
    } catch (/** @type {any} */ e) {
      log("error", `[move] what the project was as it came could not be kept: what changes here cannot be brought back by it (${e?.message || e})`);
    }
  };
  /** The branches a project that came into a clone here has in common with the one it came from. The new one the person asked for is the chat's own. @param {Coming | null} r @returns {import("../core/move-wire.js").Common} */
  const sharedNow = (r) => {
    const both = (r?.trees ?? []).flatMap((t) => {
      const on = r?.inClone?.branches[t.key];
      return on && t.branch && (t.key !== r?.asked?.key || r?.inClone?.not) ? [{ on, was: t.branch, commit: t.commit }] : [];
    });
    return { refs: Object.fromEntries(both.map((b) => [b.on, b.commit])), names: Object.fromEntries(both.filter((b) => b.on !== b.was).map((b) => [b.on, b.was])) };
  };
  /** Where a project that came into a clone here stands, in it or beside it; null for another. @param {string} transfer @param {any} facts  its list's, null where none is kept */
  const standsIn = (transfer, facts) => {
    const a = arrivals.of(transfer);
    const at = facts?.clone ? { folder: facts.roots[String(Object.keys(facts.roots).find((k) => !facts.none?.includes(k)))], clone: facts.clone.folder } : a?.clone ? { folder: a.folder, clone: a.clone.folder } : null;
    return at && { folder: String(at.folder), way: at.folder === at.clone ? "in" : "beside" };
  };
  /** What is said of an opening: whether, what could not be put in the project, where that stands, and what the two repositories have in common. The list says it once it is kept: what it was made of goes. @param {string} transfer */
  const openedAs = (transfer) => {
    const r = records.read(transfer);
    const list = keptFile(dataDir, transfer);
    const facts = existsSync(list) ? priorOf(list) : null;
    const shared = facts ? facts.shared : r?.inClone ? sharedNow(r) : r?.shared;
    const stands = standsIn(transfer, facts);
    return { open: true, left: facts ? facts.left ?? null : [], ...(shared ? { shared } : {}), ...(stands ? { stands } : {}) };
  };
  /** What the project was as it came kept, for what changes here to be told by. @param {string} transfer */
  const listed = async (transfer) => {
    const to = keptFile(dataDir, transfer);
    const a = arrivals.of(transfer);
    const r = records.read(transfer);
    if (a?.clone && !existsSync(to)) return kept(transfer, /** @type {Coming} */ (r));
    const bare = r?.bare ?? [];
    const roots = (a?.roots ?? []).filter((x) => x.kind !== "chat" && !bare.includes(x.key));
    if (existsSync(to) || !roots.length) return;
    try {
      const { other } = /** @type {import("../services/chat-owner.js").Owned} */ (owners.get(transfer));
      // Where the two have the chat's branches in common alone, how each stands now is what a change is told by.
      const { none, clone, take = [] } = a?.back ? priorOf(a.back.kept) : {};
      const shared = r?.shared;
      const at = Object.fromEntries(roots.map((r) => [r.key, r.final]));
      const own = Object.fromEntries(Object.entries(at).filter(([k]) => !none?.includes(k)));
      const more = { ...(none?.length ? { none } : {}), ...(clone ? { clone, take } : {}), ...(shared ? { shared, git: await git.gitOf(own) } : {}) };
      await copiers.call(transfer, { op: "keep", to, facts: { roots: at, other, at: now(), marks: false, ...more }, ...(a?.back ? { over: a.back.kept } : {}) });
    } catch (/** @type {any} */ e) {
      log("error", `[move] what the project was as it came could not be kept: what changes here cannot be brought back by it (${e?.message || e})`);
    }
  };
  /** What was kept of a transfer that is over goes: where a program holds it, as Filament starts again. @param {string} transfer */
  const settled = async (transfer) => {
    try {
      await listed(transfer);
      const back = arrivals.of(transfer)?.back;
      await arrivals.settled(transfer);
      // The list it came back by is of a move that is over, where every chat of it came back.
      if (back && !owners.stands(back.of)) tryRemoveFileSync(back.kept);
      tickets.end(transfer, "open");
    } catch (/** @type {any} */ e) {
      log("info", `[move] what was kept of a chat's move goes at the next start (${e?.message || e})`);
    }
  };
  /** @param {string} transfer */
  const notOpen = (transfer) => {
    if (isOpen(transfer)) throw copyFailure("the chat is on this machine already", "OPEN");
  };
  /** Whether a chat left this machine for another: what stands here of it is a copy to read. @param {string} id */
  const wentFrom = (id) => owners.awayOf(id)?.standing === "given";
  /** The chats of a move that are here already, each in words. @param {readonly string[]} ids */
  const hereAlready = (ids) => ids.filter((id) => archive().hasChain(id) && !wentFrom(id)).map((id) => ({ code: "THERE", words: `${machine().name} has this chat already (${archive().chainHead(id)?.title || id})` }));

  /** What stands here of the project a chat comes back to, where its machine said it does (`back`: the chat). @param {import("../services/move/tickets.js").Ticket} ticket @param {any} head @returns {import("./project-arrival.js").Back | null} */
  const backTo = (ticket, head) => {
    const s = head.back ? returns.standing(String(head.back), ticket.from.id) : null;
    return s && { of: s.of, roots: s.roots, kept: keptFile(dataDir, s.of), was: join(dataDir, KEPT_DIR, ticket.transfer), marks: s.marks };
  };
  /** The folders of a project that goes by git, as its machine says them. @param {any} head @returns {import("./project-clone.js").Ours["trees"]} */
  const treesOf = (head) => (Array.isArray(head.git?.trees) ? head.git.trees : []).map((/** @type {any} */ t) => ({ key: String(t.key), work: t.work === true, branch: branchOf(t.branch), commit: isSha(t.commit) ? t.commit : "" }));
  /** Whether the person chose a clone here for a project, and not a copy. @param {any} head */
  const byGit = (head) => !head.back && !!head.git?.clone && ["in", "beside"].includes(head.git.way);
  /** That clone as the project goes into it: the one found here, never as the other machine says it. @param {any} head @param {import("./project-clone.js").CloneHere | null} c @returns {import("./project-arrival.js").Into | null} */
  const intoOf = (head, c) =>
    c && byGit(head) ? { folder: c.folder, main: c.main, by: Object.fromEntries(treesOf(head).map((t) => [t.key, !t.work ? "clone" : t.key === "project" ? head.git.way : "beside"])), names: c.names } : null;
  /** The clone here a project would go into, looked at now: the one that was named, else the best of them. @param {import("../services/move/tickets.js").Ticket} ticket @param {any} head */
  const cloneOf = (ticket, head) => clones.look({ repo: String(head.git.repo), name: String((Array.isArray(head.roots) ? head.roots : []).find((/** @type {any} */ r) => r.kind === "project")?.name ?? ""), trees: treesOf(head) }, { folder: String(head.git.clone?.folder || head.folder || ""), from: ticket.from.name, branch: String(head.git.branch || "") });
  /** @param {import("../services/move/tickets.js").Ticket} ticket @param {any} head @param {import("./project-clone.js").CloneHere | null} c  the clone found here */
  const asking = (ticket, head, c) => {
    const back = backTo(ticket, head);
    const clone = intoOf(head, c);
    const own = [CHAT_ROOT, ...(back || clone ? [GIT_ROOT] : [])].map((key) => ({ key, name: key, kind: /** @type {const} */ ("chat") }));
    return { folder: String(head.folder || ""), roots: [...(Array.isArray(head.roots) ? head.roots : []), ...own], files: Number(head.files) || 0, bytes: Number(head.bytes) || 0, repo: String(head.repo || ""), back, clone };
  };
  /** Everything of a transfer that did not become this machine's gone. @param {string} transfer */
  const dropped = async (transfer) => {
    await returns.drop(transfer);
    await arrivals.drop(transfer);
  };
  /**
   * The moves a new one goes in place of, as their machine says (`replaces`): each set aside, or — `gone` — away for good.
   * Not one of another machine's, nor one whose chats are this machine's; one a program holds a file of stays, and what it
   * takes is taken. @param {import("../services/move/tickets.js").Ticket} ticket @param {any} head @param {boolean} gone @returns {Promise<string[]>}
   */
  const inPlaceOf = async (ticket, head, gone) => {
    const out = [];
    for (const id of Array.isArray(head.replaces) ? head.replaces.map(String) : []) {
      if (!isTransfer(id) || id === ticket.transfer || isOpen(id)) continue;
      const its = records.read(id) ?? tickets.get(id);
      if (its ? its.from.id !== ticket.from.id : records.has(id) || arrivals.of(id)) continue;
      const job = jobs.get(id);
      job?.stop.abort(copyFailure("another move goes in its place", "STOPPED"));
      await job?.ended;
      try {
        await (gone ? dropped(id) : arrivals.back(id));
        if (gone) tickets.end(id, "cancel");
        out.push(id);
      } catch (/** @type {any} */ e) {
        log("info", `[move] what came of a move before could not be ${gone ? "taken away" : "set aside"} yet (${e?.message || e})`);
      }
    }
    return out;
  };

  /** @type {Record<string, import("../services/move/index.js").Step>} */
  const steps = {
    /** The project a chat left here, where it comes back: `chat`, the one that leads those that come. */
    stands: (ticket, head) => step(ticket.transfer, "stands", head, async () => ({ back: await returns.standsNow(String(head.chat), ticket.from.id) })),
    brought: (ticket, head) => step(ticket.transfer, "brought", head, async () => returns.brought(String(head.chat), ticket.from.id, String(head.after || ""))),
    clash: (ticket, head) => step(ticket.transfer, "clash", head, () => returns.clash(String(head.chat), ticket.from.id, Array.isArray(head.rows) ? head.rows : [])),
    /** Which of a project's commits, and of its files git LFS keeps, a clone here has. */
    has: (ticket, head) =>
      step(ticket.transfer, "has", head, async (signal) => {
        const words = (/** @type {any} */ l, /** @type {RegExp} */ of) => (Array.isArray(l) ? l.slice(0, HAS_MOST).map(String).filter((x) => of.test(x)) : []);
        const top = arrivals.of(ticket.transfer)?.clone?.folder;
        if (!top) throw copyFailure("this project comes into no clone here", "BAD");
        return git.hasOf(top, { shas: words(head.shas, /^[0-9a-f]{40,64}$/), oids: words(head.oids, /^[0-9a-f]{64}$/) }, signal);
      }),
    tips: (ticket, head) => step(ticket.transfer, "tips", head, (signal) => returns.tips(ticket.transfer, Array.isArray(head.trees) ? head.trees.map(String) : [], signal)),
    /** Whether a project and its chats may come to stand here, and where: nothing is written. */
    look: (ticket, head) =>
      step(ticket.transfer, "look", head, async () => {
        await arrivals.back(ticket.transfer);
        // Said by a Filament that may send a project by git: the clone it would go into, looked at anew.
        const clone = head.git && !head.back ? await cloneOf(ticket, head) : null;
        const c = await arrivals.check({ ...asking(ticket, head, clone), transfer: ticket.transfer, replaces: await inPlaceOf(ticket, head, false) });
        const had = arrivals.of(ticket.transfer);
        const m = machine();
        return {
          wire: MOVE_WIRE, version, branches: true, platform: process.platform, system: system(), machine: { id: m.id, name: m.name },
          folder: c.folder, instead: c.instead ?? null, free: c.free, need: c.need, places: c.places, notes: c.notes, ...(head.git ? { clone } : {}),
          // What came of it already takes some of that room itself.
          blockers: [...c.blockers.filter((b) => b.code !== "ROOM" || had?.folder !== c.folder), ...(head.needs ? await git.gitThere(head.needs) : []), ...hereAlready(head.chats || []), ...(head.back ? await returns.blockers(String(head.back), ticket.from.id) : [])],
          models: Object.fromEntries((head.models || []).map((/** @type {string} */ n) => [n, resolves(String(n))])),
        };
      }),
    /** The folders made ready to take the copy, beside where they will stand. */
    land: (ticket, head) =>
      step(ticket.transfer, "land", head, async () => {
        const t = ticket.transfer;
        await arrivals.back(t);
        const [no] = head.back ? await returns.blockers(String(head.back), ticket.from.id) : [];
        if (no) throw copyFailure(no.words, "CHANGED");
        await returns.drop(t);
        // The clone the person said yes to, as it is here: what that machine says of it is a look of a while ago.
        const said = byGit(head) ? String(head.git.clone.folder) : "";
        const clone = said ? await cloneOf(ticket, head) : null;
        if (said && (!clone || clone.why || real(clone.folder) !== real(said))) throw copyFailure(`the project in ${said} on ${machine().name} takes the chat no more${clone?.why ? `, as ${clone.why}` : ""}: look at it again`, "CHANGED");
        const replaced = await inPlaceOf(ticket, head, true);
        const { folder } = await arrivals.land(t, asking(ticket, head, clone));
        records.write(t, { role: "there", state: "landing", at: now(), from: ticket.from });
        return { folder, replaced };
      }),
    /**
     * All that came proven, and in its place. `digest`: the package's as that machine packed it; `roots`: every way each
     * folder's path was written there; `stays`: what was left behind; `went`: what the chats' agents are told of the move;
     * `branch`: a new one for a working folder of those, made as the chats open; `known`: the working folders git read
     * otherwise here than there when this was asked before, each with the files git there finds changed. `knows`: this machine
     * takes that in.
     */
    ready: (ticket, head) =>
      step(ticket.transfer, "ready", head, async (signal) => {
        const t = ticket.transfer;
        const dir = copiers.folderOf(t);
        if (!arrivals.of(t)) throw copyFailure("nothing came for this transfer", "GONE");
        // What an earlier proof found is taken apart from here on.
        records.write(t, { role: "there", state: "landing", at: now(), from: ticket.from });
        const packed = await packages.stage({ from: join(dir, CHAT_ROOT), seal: Buffer.from(String(head.seal), "base64"), at: join(dir, STAGED), signal });
        if (packed.digest !== head.digest) throw copyFailure("the chat that came is not the one that was sent", "DIFFERS");
        const ids = packed.chats.map((c) => c.id);
        const had = hereAlready(ids);
        if (had.length) throw copyFailure(had[0].words, had[0].code);
        const epoch = Number(head.epoch);
        if (!Number.isSafeInteger(epoch) || ids.some((id) => owners.epochOf(id) >= epoch)) throw copyFailure("a chat that came has gone further here since", "EPOCH");
        const came = /** @type {import("./project-arrival.js").Arrival} */ (arrivals.of(t));
        /** All of it is proven: what an opening needs of it is kept. @param {import("../core/chat-rows.js").Home[]} homes @param {string} folder @param {string[]} [bare] @param {Coming["branch"]} [branch] @param {Partial<Coming>} [more] @param {import("../core/move-note.js").WentTo["otherwise"]} [otherwise] */
        const proven = (homes, folder, bare = [], branch, more = {}, otherwise) => {
          const there = pathsThere(homes);
          signal.throwIfAborted();
          records.write(t, {
            role: "there", state: "ready", at: now(), from: ticket.from, digest: packed.digest, epoch, ids, homes, went: { ...wentHeard(head.went), ...(otherwise ? { otherwise } : {}) }, bare, windows: head.machine?.platform === "win32", ...(branch ? { branch } : {}),
            projects: packed.projects.map((p) => ({ folder: String(there(p.cwd || "", folder)), name: p.name })), ...more,
          });
        };
        /** Every way a folder's path was written there, and where it stands here. @param {ReadonlyMap<string, string>} at */
        const rootsAt = (at) => (Array.isArray(head.roots) ? head.roots : []).map((/** @type {any} */ r) => ({ key: String(r.key), was: /** @type {string[]} */ (r.was.map(String)), now: String(at.get(String(r.key))) }));
        const homesOf = (/** @type {ReturnType<typeof rootsAt>} */ roots) => roots.flatMap((r) => r.was.map((was) => ({ was, now: r.now })));
        if (came.clone) {
          const { clone, roots, folder } = await clones.prove(t, { from: ticket.from.name, signal });
          const wire = rootsAt(new Map(roots.map((r) => [r.key, r.final])));
          const tree = treesOf(head).find((w) => w.key === head.branch?.tree);
          const bad = head.branch && badName(String(head.branch.name));
          if (head.branch && (!tree || bad)) throw copyFailure(tree ? `the new branch has a name git takes for none: ${bad}` : "the new branch is of no repository that came", "BAD");
          proven(homesOf(wire), folder, [], undefined, {
            wire: wire.map(({ key, was }) => ({ key, was })), trees: treesOf(head), projects: packed.projects.map((p) => ({ folder, name: p.name, cwd: p.cwd || "" })), asked: head.branch && !head.branch.not ? { key: tree?.key ?? "", name: String(head.branch.name) } : null,
            ...(head.branch ? { branch: { folder: "", name: String(head.branch.name), from: String(tree?.branch ?? "").replace(/^refs\/heads\//, "") || null, ...(head.branch.not ? { not: clip(head.branch.not, 300) } : {}) } } : {}),
          });
          return { digest: packed.digest, states: {}, notes: [], folder, clone: { by: clone.by, why: clone.why ?? "" } };
        }
        if (came.back) {
          await returns.prove(t, signal);
          proven(homesOf(rootsAt(new Map(came.roots.map((r) => [r.key, r.final])))), came.folder);
          return { digest: packed.digest, states: {}, notes: [], folder: came.folder };
        }
        const repositories = /** @type {any} */ ((await copiers.call(t, { op: "repositories" })).head);
        try {
          const placed = await arrivals.place(t);
          const at = new Map(placed.roots.map((r) => [r.key, r.folder]));
          const roots = rootsAt(at);
          const known = Object.fromEntries(Object.entries(head.known ?? {}).flatMap(([w, l]) => (Array.isArray(l) ? [[w, l.map(String)]] : [])));
          const { trees, notes, otherwise } = await git.putRight({ roots, repositories, machine: head.machine, known, signal });
          /** @type {Record<string, any>} */
          const states = {};
          const folderAt = (/** @type {string} */ tree) => {
            const [key, ...rest] = tree.split("/");
            return join(String(at.get(key)), ...rest);
          };
          for (const tree of trees) states[tree] = await git.stateOf(folderAt(tree), { without: underOf(tree, head.stays || []), signal });
          const on = states[head.branch?.tree];
          if (head.branch && !on) throw copyFailure("the new branch is of no repository that came", "BAD");
          const bad = head.branch && badName(String(head.branch.name));
          if (bad) throw copyFailure(`the new branch has a name git takes for none: ${bad}`, "BAD");
          const branch = head.branch && { folder: folderAt(head.branch.tree), name: String(head.branch.name), from: on.branch.replace(/^refs\/heads\//, "") || null, ...(head.branch.not ? { not: clip(head.branch.not, 300) } : {}) };
          await arrivals.back(t);
          /** Those of one side, but for what stayed there. @param {"here" | "there"} side */
          const others = (side) => Object.entries(otherwise).flatMap(([w, l]) => l[side].filter((p) => !underOf(w, head.stays || []).some((s) => p === s || p.startsWith(`${s}/`))).map((p) => join(folderAt(w), p))).slice(0, OTHERWISE_MOST);
          const lists = { here: others("here"), there: others("there") };
          proven(homesOf(roots), placed.folder, repositories.dirs.filter((/** @type {string} */ d) => !d.includes("/")), branch, {}, lists.here.length || lists.there.length ? lists : undefined);
          return { digest: packed.digest, states, notes, folder: placed.folder, knows: true };
        } finally {
          // Whatever became of the proof, nothing stands under the project's name for the person to begin to work in.
          await arrivals.back(t);
        }
      }),
    /** The chats are this machine's. */
    open: (ticket, head) => {
      const t = ticket.transfer;
      return step(t, "open", head, async () => {
        if (owners.get(t)?.standing === "here") {
          await settled(t);
          return openedAs(t);
        }
        const r = records.read(t);
        if (!r || r.state === "landing") throw copyFailure("what came of this chat is not on this machine any more", "GONE");
        if (r.digest !== head.digest) throw copyFailure("the chat that came is not the one that was given", "DIFFERS");
        return opening(t, r.state === "opening" ? r : records.write(t, { ...r, state: "opening" }));
      });
    },
    /** Nothing of it stays here. */
    cancel: (ticket, head) =>
      step(ticket.transfer, "cancel", head, async () => {
        await dropped(ticket.transfer);
        tickets.end(ticket.transfer, "cancel");
        return { gone: true };
      }),
  };

  /** The new branch the person asked for: the chats are this machine's by now, and what git says against it is told, never waited on. @param {NonNullable<Coming["branch"]>} b @returns {Promise<import("../core/move-note.js").WentTo["branch"]>} */
  const branched = async ({ folder, name, from, not }) => {
    if (not) return { name, from, not };
    try {
      await git.branchOff(folder, name);
      return { name, from };
    } catch (/** @type {any} */ e) {
      log("warn", `[move] the new branch ${name} could not be made in ${folder}: the chat goes on on ${from ?? "the commit it was on"} (${e?.message || e})`);
      return { name, from, not: String(e?.message || e) };
    }
  };
  /**
   * The projects of chats whose work stands in a clone or beside it (`at`), and the folder each works in where that is
   * not its project's. @param {string} clone @param {string} at @param {readonly { folder: string, name: string | null }[]} own  each as its work stands
   */
  const ofClone = (clone, at, own) => {
    const main = pathsThere([{ was: at, now: clone }]);
    const all = own.map((p) => ({ ...p, clone: String(main(p.folder)) }));
    return {
      projects: all.map((p) => ({ folder: existsSync(p.clone) ? p.clone : clone, name: p.name })),
      works: all.map((p) => (p.clone === p.folder ? null : p.folder)),
    };
  };
  /**
   * Where the chats of a project that came into a clone here stand: the clone is their project, and one whose work
   * stands beside it works in that. @param {string} transfer @param {Coming} r
   */
  const cloned = (transfer, r) => {
    const a = /** @type {import("./project-arrival.js").Arrival & { clone: import("./project-arrival.js").Into }} */ (arrivals.of(transfer));
    const at = new Map(a.roots.map((x) => [x.key, x.final]));
    const homes = (r.wire ?? []).flatMap((w) => w.was.map((was) => ({ was, now: String(at.get(w.key)) })));
    const there = pathsThere(homes);
    const { projects, works } = ofClone(a.clone.folder, a.folder, (r.projects ?? []).map((p) => ({ folder: String(there(p.cwd ?? "", a.folder)), name: p.name })));
    const [key] = Object.entries(a.clone.by).find(([, way]) => way !== "clone") ?? ["project"];
    return { homes, projects, works, by: { way: a.clone.by[key], clone: a.clone.folder, branch: (r.inClone?.branches[key] ?? "").replace(/^refs\/heads\//, ""), why: a.clone.why ?? "", left: (r.inClone?.left ?? []).map((p) => p.slice(p.indexOf("/") + 1)) } };
  };
  /** What is `opening` done to its end, from wherever it was. @param {string} transfer @param {Coming} r */
  async function open(transfer, r) {
    const a = archive();
    const ids = /** @type {string[]} */ (r.ids);
    const back = arrivals.of(transfer)?.back;
    const into = !!arrivals.of(transfer)?.clone;
    try {
      if (into) r = r.inClone ? r : records.write(transfer, { ...r, inClone: await clones.put(transfer, { from: r.from.name, branch: r.asked ?? null }) });
      else if (!back) await arrivals.place(transfer);
      else if (!r.returned) {
        const { shared, ...returned } = await returns.put(transfer, { of: back.of, from: r.from.name, windows: r.windows === true });
        r = records.write(transfer, { ...r, returned, ...(shared ? { shared } : {}) });
      }
    } catch (/** @type {any} */ e) {
      // A folder that came is not here any more: that machine sends it again. Nothing of the chats was taken in before all stood.
      if (e?.code === "GONE") records.write(transfer, { role: "there", state: "landing", at: now(), from: r.from });
      throw e;
    }
    const its = back && priorOf(back.kept).clone;
    const at = into ? cloned(transfer, r) : { homes: r.homes || [], ...(its ? ofClone(its.folder, back.roots.project, r.projects ?? []) : { projects: r.projects || [], works: [] }), by: undefined };
    const projects = at.projects.map((p) => String(a.ensureProject(p.folder, { name: p.name }).id));
    const { apart } = await packages.settle({ at: join(copiers.folderOf(transfer), STAGED), ids, transfer, projects, works: at.works, homes: at.homes, went: { .../** @type {ReturnType<typeof wentHeard>} */ (r.went), ...(at.by ? { by: at.by } : {}), ...(r.branch ? { branch: into ? { name: r.branch.name, from: r.branch.from, ...(r.branch.not || r.inClone?.not ? { not: r.branch.not || r.inClone?.not } : {}) } : await branched(r.branch) } : {}), ...(r.returned ? { back: r.returned } : {}) }, back: ids.some(wentFrom) });
    if (apart.length) log("info", `[move] ${apart.length} artifacts of a chat that came are on this machine in another version: each was left as it is here (${apart.slice(0, 5).join(", ")})`);
    // What it was as it came is told by how it stands before anyone can go on in it.
    if (into) await listed(transfer);
    owners.take({ transfer, epoch: Number(r.epoch), chats: ids, from: r.from });
    if (back) await returns.over(back.of);
    await listed(transfer);
    const said = openedAs(transfer);
    await settled(transfer);
    log("info", `[move] ${ids.length === 1 ? "a chat" : `a chat and ${ids.length - 1} of its threads`} came ${back ? "back " : ""}from ${r.from.name}, with ${back ? `what changed in ${back.roots.project}` : r.projects?.length === 1 ? "its project" : "their projects"}`);
    opened(ids);
    return said;
  }

  /** The openings that wait to be tried again. @type {Map<string, { timer: NodeJS.Timeout, tries: number }>} */
  const waits = new Map();
  /** The chats given to this machine opened, tried until they are: nobody else may write in them. @param {string} transfer @param {Coming} r */
  const opening = async (transfer, r) => {
    const tries = waits.get(transfer)?.tries ?? 0;
    clearTimeout(waits.get(transfer)?.timer);
    try {
      const out = await open(transfer, r);
      waits.delete(transfer);
      return out;
    } catch (e) {
      waits.delete(transfer);
      const still = records.read(transfer);
      if (still?.state === "opening" && !stopped) {
        const timer = setTimeout(() => void (stopped || jobs.has(transfer) || again(transfer)), againMs[Math.min(tries, againMs.length - 1)]);
        timer.unref();
        waits.set(transfer, { timer, tries: tries + 1 });
      }
      throw e;
    }
  };
  /** @param {string} transfer */
  const again = async (transfer) => {
    const r = records.read(transfer);
    if (r?.state !== "opening" || owners.get(transfer)?.standing === "here") return;
    const job = begin(transfer, "open", 0, () => opening(transfer, r));
    await job.ended;
    if (job.error) log("warn", `[move] a chat that was given to this machine could not be opened yet (${job.error.message || job.error}): it is tried again`);
    if (jobs.get(transfer) === job) jobs.delete(transfer);
  };

  return {
    steps,
    /**
     * As Filament starts, its archive open: a chat that was being opened is, whether or not the machine it came from is
     * there — it gave the chat up —; what a stop left standing is set aside again; and what came of a move that nobody may
     * ask on with goes — never once it was proven, which the other machine may have given since.
     */
    async start() {
      for (const t of records.transfers()) {
        if (jobs.has(t)) continue; // asked on with already
        const job = begin(t, records.read(t)?.state === "opening" ? "open" : "start", 0, async () => {
          const r = records.read(t);
          if (!arrivals.of(t)) return records.has(t) ? null : copiers.drop(t); // what a cleanup left
          if (owners.get(t)?.standing === "here") {
            await settled(t);
            return { open: true };
          }
          if (r?.state === "opening") return opening(t, r);
          if (r?.state !== "ready" && !tickets.get(t)) return dropped(t);
          await arrivals.back(t);
        });
        await job.ended;
        if (job.error) log("warn", `[move] what came of a chat's move (${t}) could not be ${job.name === "open" ? "opened: it is tried again as the other machine asks, or as Filament starts" : "put in order"} (${job.error.message || job.error})`);
        if (jobs.get(t) === job) jobs.delete(t);
      }
    },
    /** Ends what is under way; an opening goes on at the next start. */
    async stop() {
      stopped = true;
      for (const w of waits.values()) clearTimeout(w.timer);
      for (const job of jobs.values()) if (job.name !== "open") job.stop.abort(copyFailure("Filament is stopping", "ENDED"));
      await Promise.all([...jobs.values()].map((j) => j.ended));
    },
  };
}

/** What a list says of the project it is of. @param {string} file @returns {Partial<import("../services/move/kept-list.js").KeptFacts>} */
const priorOf = (file) => {
  if (!existsSync(file)) return {};
  const list = openKept(file);
  try {
    return list.facts();
  } finally {
    list.close();
  }
};
/** A branch as another machine names it; "" for none, and for what is none. @param {any} ref */
const branchOf = (ref) => (isRef(ref) && ref.startsWith("refs/heads/") ? String(ref) : "");

/** @typedef {ReturnType<typeof createHandoverThere>} HandoverThere */
