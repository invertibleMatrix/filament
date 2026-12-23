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
import { MOVE_WIRE, copyFailure, underOf } from "../core/move-wire.js";
import { pathsThere } from "../core/chat-rows.js";
import { keptFile } from "../services/move/kept-list.js";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** How long a step is waited for before it is said to be still at it: every call answers in a request's time, and is asked again. */
const ANSWER_MS = 1000;
/** The waits before chats given to this machine that could not be opened are tried again by itself, the last one over again. */
const AGAIN_MS = [30_000, 2 * 60_000, 10 * 60_000];
/** The package's folder on the wire, and where it lands in the transfer's own. */
export const CHAT_ROOT = "chat";
/** Where the package is taken in, to be proven, in the transfer's folder. */
const STAGED = "staged";

/**
 * @typedef {{ role: "there", state: "landing" | "ready" | "opening", at: number, from: { id: string, name: string }, digest?: string, epoch?: number,
 *   ids?: string[], projects?: { folder: string, name: string | null }[], homes?: import("../core/chat-rows.js").Home[], went?: any }} Coming
 */

/**
 * @param {{ dataDir: string, copiers: import("../services/move/copiers.js").Copiers, tickets: import("../services/move/tickets.js").Tickets,
 *   records: ReturnType<typeof import("../services/move/records.js").createMoveRecords<Coming>>, arrivals: import("./project-arrival.js").Arrivals,
 *   packages: import("./sessions/chat-package.js").ChatPackages, owners: import("../services/chat-owner.js").ChatOwners,
 *   archive: () => import("../services/memory/archive.js").Archive, git: Pick<typeof import("../adapters/git/move-repo.js"), "gitThere" | "putRight" | "stateOf">,
 *   machine: () => { id: string, name: string }, version: string, system: () => string, resolves: (model: string) => boolean,
 *   opened?: (chats: string[]) => void, now?: () => number, againMs?: readonly number[], log?: (level: string, line: string) => void }} o
 *   `resolves`: whether a chat could answer here on a model of that name; `opened`: told of the chats that are this machine's now
 */
export function createHandoverThere({ dataDir, copiers, tickets, records, arrivals, packages, owners, archive, git, machine, version, system, resolves, opened = () => {}, now = Date.now, againMs = AGAIN_MS, log = () => {} }) {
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
  /** What the project was as it came kept, for what changes here to be told by. @param {string} transfer */
  const listed = async (transfer) => {
    const to = keptFile(dataDir, transfer);
    const roots = (arrivals.of(transfer)?.roots ?? []).filter((r) => r.kind !== "chat");
    if (existsSync(to) || !roots.length) return;
    try {
      const { other } = /** @type {import("../services/chat-owner.js").Owned} */ (owners.get(transfer));
      await copiers.call(transfer, { op: "keep", to, facts: { roots: Object.fromEntries(roots.map((r) => [r.key, r.final])), other, at: now(), marks: false } });
    } catch (/** @type {any} */ e) {
      log("error", `[move] what the project was as it came could not be kept: what changes here cannot be brought back by it (${e?.message || e})`);
    }
  };
  /** What was kept of a transfer that is over goes: where a program holds it, as Filament starts again. @param {string} transfer */
  const settled = (transfer) => listed(transfer).then(() => arrivals.settled(transfer)).catch((/** @type {any} */ e) => log("info", `[move] what was kept of a chat's move goes at the next start (${e?.message || e})`));
  /** @param {string} transfer */
  const notOpen = (transfer) => {
    if (isOpen(transfer)) throw copyFailure("the chat is on this machine already", "OPEN");
  };
  /** Whether a chat left this machine for another: what stands here of it is a copy to read. @param {string} id */
  const wentFrom = (id) => owners.awayOf(id)?.standing === "given";
  /** The chats of a move that are here already, each in words. @param {readonly string[]} ids */
  const hereAlready = (ids) => ids.filter((id) => archive().hasChain(id) && !wentFrom(id)).map((id) => ({ code: "THERE", words: `${machine().name} has this chat already (${archive().chainHead(id)?.title || id})` }));

  /** @param {any} head */
  const asking = ({ folder, roots, files, bytes }) => ({ folder: String(folder || ""), roots: [...(Array.isArray(roots) ? roots : []), { key: CHAT_ROOT, name: CHAT_ROOT, kind: /** @type {const} */ ("chat") }], files: Number(files) || 0, bytes: Number(bytes) || 0 });

  /** @type {Record<string, import("../services/move/index.js").Step>} */
  const steps = {
    /** Whether a project and its chats may come to stand here, and where: nothing is written. */
    look: (ticket, head) =>
      step(ticket.transfer, "look", head, async () => {
        await arrivals.back(ticket.transfer);
        const c = arrivals.check({ ...asking(head), transfer: ticket.transfer });
        const had = arrivals.of(ticket.transfer);
        const m = machine();
        return {
          wire: MOVE_WIRE, version, platform: process.platform, system: system(), machine: { id: m.id, name: m.name },
          folder: c.folder, instead: c.instead ?? null, free: c.free, need: c.need, places: c.places, lends: c.lends, notes: c.notes,
          // What came of it already takes some of that room itself.
          blockers: [...c.blockers.filter((b) => b.code !== "ROOM" || had?.folder !== c.folder), ...(head.needs ? await git.gitThere(head.needs) : []), ...hereAlready(head.chats || [])],
          models: Object.fromEntries((head.models || []).map((/** @type {string} */ n) => [n, resolves(String(n))])),
        };
      }),
    /** The folders made ready to take the copy, beside where they will stand. */
    land: (ticket, head) =>
      step(ticket.transfer, "land", head, async () => {
        const t = ticket.transfer;
        await arrivals.back(t);
        const { folder } = await arrivals.land(t, asking(head));
        records.write(t, { role: "there", state: "landing", at: now(), from: ticket.from });
        return { folder };
      }),
    /**
     * All that came proven, and in its place. `digest`: the package's as that machine packed it; `roots`: every way each
     * folder's path was written there; `stays`: what was left behind; `went`: what the chats' agents are told of the move.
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
        const repositories = /** @type {any} */ ((await copiers.call(t, { op: "repositories" })).head);
        try {
          const placed = await arrivals.place(t);
          const at = new Map(placed.roots.map((r) => [r.key, r.folder]));
          /** @type {{ key: string, was: string[], now: string }[]} */
          const roots = (Array.isArray(head.roots) ? head.roots : []).map((/** @type {any} */ r) => ({ key: String(r.key), was: r.was.map(String), now: String(at.get(String(r.key))) }));
          const { trees, notes } = await git.putRight({ roots, repositories, machine: head.machine, signal });
          /** @type {Record<string, any>} */
          const states = {};
          for (const tree of trees) {
            const [key, ...rest] = tree.split("/");
            states[tree] = await git.stateOf(join(String(at.get(key)), ...rest), { without: underOf(tree, head.stays || []), signal });
          }
          const homes = roots.flatMap((r) => r.was.map((was) => ({ was, now: r.now })));
          const there = pathsThere(homes);
          await arrivals.back(t);
          signal.throwIfAborted();
          records.write(t, {
            role: "there", state: "ready", at: now(), from: ticket.from, digest: packed.digest, epoch, ids, homes, went: head.went,
            projects: packed.projects.map((p) => ({ folder: String(there(p.cwd || "", placed.folder)), name: p.name })),
          });
          return { digest: packed.digest, states, notes, folder: placed.folder };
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
          return { open: true };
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
        await arrivals.drop(ticket.transfer);
        return { gone: true };
      }),
  };

  /** What is `opening` done to its end, from wherever it was. @param {string} transfer @param {Coming} r */
  async function open(transfer, r) {
    const a = archive();
    const ids = /** @type {string[]} */ (r.ids);
    try {
      await arrivals.place(transfer);
    } catch (/** @type {any} */ e) {
      // A folder that came is not here any more: that machine sends it again. Nothing of the chats was taken in before all stood.
      if (e?.code === "GONE") records.write(transfer, { role: "there", state: "landing", at: now(), from: r.from });
      throw e;
    }
    const projects = (r.projects || []).map((p) => String(a.ensureProject(p.folder, { name: p.name }).id));
    const { apart } = await packages.settle({ at: join(copiers.folderOf(transfer), STAGED), ids, transfer, projects, homes: r.homes || [], went: r.went, back: ids.some(wentFrom) });
    if (apart.length) log("info", `[move] ${apart.length} artifacts of a chat that came are on this machine in another version: each was left as it is here (${apart.slice(0, 5).join(", ")})`);
    owners.take({ transfer, epoch: Number(r.epoch), chats: ids, from: r.from });
    await settled(transfer);
    log("info", `[move] ${ids.length === 1 ? "a chat" : `a chat and ${ids.length - 1} of its threads`} came from ${r.from.name}, with ${r.projects?.length === 1 ? "its project" : "their projects"}`);
    opened(ids);
    return { open: true };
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
          if (owners.get(t)?.standing === "here") return settled(t);
          if (r?.state === "opening") return opening(t, r);
          if (r?.state !== "ready" && !tickets.get(t)) return arrivals.drop(t);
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

/** @typedef {ReturnType<typeof createHandoverThere>} HandoverThere */
