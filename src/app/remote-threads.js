// @ts-check
// Threads on another machine (the remote threads plan, rt2): a chat's agent here starts its thread on a machine this
// Filament's agents may work on, as a chat of that machine's agents there (http/admin/sessions.js `lead`), and keeps a
// stand-in here, linked to the lead as a local thread is, which never runs a turn here (`remoteThread` on its meta):
// the links, the starts each message of the person's allows, how deep threads go, letters' rules and the lead's cards
// read it as any thread. The thread runs on the model named, else the lead's, where it answers there, never another
// picked quietly; in the lead's mode as that machine's grants let it; in a copy of the lead's folder sent there (the
// person asked before a project's first copy to that machine) or in a folder named there; kept to the lead's rules
// that refuse or ask (session-settings.js `threadKeepsOf`), what would widen it staying here, and the answer says so.
// Each thread that stands is followed from here (`follow`, the plan's D7): its letters read from its outbox there and
// handed to its lead as the stand-in's (letters.js `fromThread`), its state there read with them for what its lead
// waits on (`atWork`), its cursor kept so a restart reads on where it stopped (`resume`). What it changes in its copy
// there comes back as each of its turns there ends, onto its branch here (`bringBack`, adapters/git/thread-branch.js).
// Its stand-in archived, deleted or detached here archives its chat there (the plan's D8; that machine keeps its
// record), brought back here brings it back there; a machine that does not answer is owed it until it does (`owe`).
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { asSentOf, carryThreadGroup, makeThreadGroup, carryOntoBranch, dropThreadBranch, dropThreadHolds, heldThreadCommit, holdThreadCommit, makeThreadBranch, threadBranchAt } from "../adapters/git/thread-branch.js";
import { inNotice, pathWords } from "../core/notices.js";
import { THREAD_BACK_MS, THREAD_LIMITS, briefBlock, threadBranch } from "../core/threads.js";
import { threadKeepsOf } from "../services/session-settings.js";
import { PERMISSION_MODES } from "./agent/prompt.js";
import { FOLLOW_MAX_MS, wordsThere } from "./agent/remote-agents.js";
import { LETTER_CHARS, OUTBOX_WAIT_MOST } from "./letters.js";
import { replaceFileSync } from "../files/replace-file.js";

/** @param {number} status @param {string} message */
const refused = (status, message) => Object.assign(new Error(message), { status });

/** How long a read of a thread's letters waits there for one, or for its state to move, in seconds: as long as that machine waits. */
const MAIL_WAIT_S = OUTBOX_WAIT_MOST;
/** The first wait before a machine that did not answer a read is asked again, in ms: twice as long after each one more, FOLLOW_MAX_MS at most. */
const AWAY_FIRST_MS = 1000;
/** How long after something moved its threads' machines hear what a lead's agents run on, in ms: once for all that moved with it. */
const AGENTS_MOVED_MS = 300;
/** How long why a read failed may be where this Filament keeps it, in characters. */
const WHY_CHARS = 300;
/** A letter's id, as Filament gives it here and on another machine (letters.js). */
const LETTER_ID = /^lt_[0-9a-f]{8,32}$/;
/** How long what a thread changed in its copy there may take to come back: a large change, slowly. */
const BACK_MS = THREAD_BACK_MS;
/** How long a bring back cut short waits before a read of its thread asks for it again: twice as long after each one more, BACK_AGAIN_MOST_MS at most. */
const BACK_AGAIN_MS = 60_000;
/** The longest wait before a bring back cut short is asked for again. */
const BACK_AGAIN_MOST_MS = 30 * 60_000;
/** How many of the files that stay off a thread's branch its lead's letter names: the rest are counted. */
const LEFT_SAID = 8;

/**
 * A thread's state on its machine, as its follower last read it (sessions/service.js `threadState` there): a turn of it
 * runs (`busy`), a question of it waits for the person there (`asking`), its work stretch goes on between its turns
 * (`goesOn`), it is archived there, its newest turn failed and why (`failed`: none from a machine on an older Filament),
 * a turn of it ran or runs (`began`), when it last moved (`last`), and the first five in a word (`key`), which the next
 * read waits on; and the threads under it there (`under`: how many stand, and how many levels deep they go), null for none.
 * @typedef {{ busy: boolean, asking: boolean, goesOn: boolean, archived: boolean, failed?: { turn: number, why: string } | null, began: boolean, last: number | null, key: string, under?: ThreadsUnder | null }} ThreadThere
 * @typedef {{ threads: number, levels: number }} ThreadsUnder
 */
/**
 * A letter as the thread's machine sent it, read: its number, and its words where it is a letter; one that is not is
 * `bad`, and read past.
 * @typedef {{ n: number, bad: true } | { n: number, bad?: undefined, id: string, subject: string, text: string, reply: boolean, answers: string | null, first: boolean }} LetterThere
 */
/** @param {any} x @returns {LetterThere | null} */
const letterThere = (x) => {
  const n = x?.n;
  if (!Number.isInteger(n) || n < 1) return null;
  const text = typeof x.text === "string" ? x.text.trim() : "";
  const ok = LETTER_ID.test(String(x.id)) && typeof x.subject === "string" && text && text.length <= LETTER_CHARS && (x.answers == null || LETTER_ID.test(String(x.answers)));
  return ok ? { n, id: String(x.id), subject: x.subject, text, reply: x.reply === true, answers: x.answers == null ? null : String(x.answers), first: x.first === true } : { n, bad: true };
};
/** @param {any} x @returns {ThreadsUnder | null} */
const underThere = (x) => (Number.isInteger(x?.threads) && x.threads >= 0 && Number.isInteger(x.levels) && x.levels > 0 ? { threads: x.threads, levels: x.levels } : null);
/** @param {any} x @returns {ThreadThere | null} */
const stateThere = (x) =>
  x && typeof x === "object" && typeof x.key === "string" && /^[a-z-]{1,8}$/.test(x.key)
    ? { busy: x.busy === true, asking: x.asking === true, goesOn: x.goesOn === true, archived: x.archived === true, ...(Number.isInteger(x.failed?.turn) ? { failed: { turn: x.failed.turn, why: wordsThere(String(x.failed.why || ""), WHY_CHARS) } } : {}), began: x.began === true, last: Number.isFinite(x.last) && x.last > 0 ? x.last : null, key: x.key, under: underThere(x.under) }
    : null;
/** A pause that `signal` ends early, holding nothing open. @param {number} ms @param {AbortSignal} [signal] @returns {Promise<void>} */
const pauseFor = (ms, signal) =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref?.();
    signal?.addEventListener("abort", done, { once: true });
  });

/**
 * How long a thread's brief is given to be refused before the thread counts as started: its machine's head comes over
 * the network, so longer than a local brief's wait.
 */
export const REMOTE_STARTS_MS = 10_000;
/** How many of a machine's models a refusal of a model that does not answer there names; the rest are counted. */
const MODELS_SAID = 8;

/**
 * A start on another machine, as app/threads.js hands it once its own checks passed and its slot is taken: the lead
 * (`starter`), the brief and title, the machine as named, the model named (`model`, null for the lead's own, `models`:
 * its names here, tried in turn), who serves it there where the start names one (`provider`), the effort's level (null for
 * the model's own; `effortAsked` false where the lead hands its own on), the folder named there ("" for a copy
 * of the lead's folder, `cwd`), whether its first reply comes back, how many levels of threads deep it stands (`depth`), why it may not go on after all (`ended`), the lead's mode now and its effective settings, and
 * what the lead's turn gives a start (`ctx`).
 * @typedef {{ starter: { id: string, title: string }, brief: string, title: string, machine: string, model: string | null, models: string[], effort: string | null,
 *   depth?: number, ended?: () => string | null, provider?: string | null, effortAsked?: boolean, efforts?: Record<string, string> | null, fallbackEffort?: string | null, meta?: { tag: string, name: string, may?: string, shipped?: boolean, custom?: boolean } | null,
 *   folder: string, cwd: string, worktreeSet?: string, notify: boolean, mode: string | null, effective: any, ctx: import("./threads.js").ThreadCtx }} RemoteStart
 */
/**
 * What a stand-in keeps of its thread (meta `remoteThread`): the machine, the chat there, the folder it works in there,
 * its model and the mode it runs in there, the copy made there for it, how far its outbox there was read (`cursor`),
 * whether its brief was taken there (`briefed`), whether its start was answered as started (`answered`: past
 * REMOTE_STARTS_MS with no word from there), its brief until it is taken (`brief`), and why it is followed no more,
 * where that machine will never answer for it again (`ended`). Where it works in a copy that comes back: its branch
 * in the lead's repository here (`repo`), the commit sent (`base`), and its bring backs (`back`). `start`: its start's
 * key, by which a restart knows that start was answered (`resume`). `agents`: the mark of what its lead's agents run on
 * and how deep it stands, as they were last sent there (`sendAgents`). `under`: the threads it started there, as last read.
 * @typedef {{ machine: { id: string, name: string }, chat: string, cwd: string, model: string, mode: string | null, copy: string | null, cursor: number, briefed: boolean,
 *   meta?: { tag: string, name: string }, answered?: boolean, brief?: unknown[] | null, ended?: { why: string, at: number }, branch?: string, repo?: string, base?: string,
 *   workspace?: import("../core/transfer-set.js").SentSet, back?: ThreadBack, reviewNotice?: string | null, start?: string, agents?: string, under?: ThreadsUnder | null }} RemoteThread
 */
/**
 * A thread's bring backs (`bringBack`): its newest capture brought here (`capture`, null before the first), its branch's
 * tip as this Filament last left it (at first the lead's folder as the copy went), the moment there of the turn's end it
 * last read (`last`: that machine's clock, compared alone), why that read did not come (`why`, null where it did), what
 * refusal its lead was last told of (`told`: a `BackRefusal`, null since its work came), and what came back but stays
 * off its branch.
 * @typedef {{ capture: string | null, tip: string, tips?: {prefix: string, tip: string}[], last: number | null, why: string | null, told?: BackRefusal | null,
 *   review?: import("../adapters/git/thread-branch.js").ThreadReview[], left: { path: string, why: string }[], leftMore?: number, excluded?: number }} ThreadBack
 */
/**
 * Why a thread's work did not come back for good, until its next turn there ends: past what may come back, or not what
 * that machine said it sent (`refused`), its copy gone there (`gone`), longer than BACK_MS (`slow`), its branch here gone
 * (`branch-gone`) or checked out in a worktree (`branch-out`).
 * @typedef {"refused" | "gone" | "slow" | "branch-gone" | "branch-out"} BackRefusal
 */
/**
 * What the follower of a thread here knows of it (`stateOf`): its state there as last read (null before its first
 * read), since when its machine has not answered and what its last read said (`away`, null while it answers), and why
 * it is followed no more (`ended`, kept on its stand-in).
 * @typedef {{ there: ThreadThere | null, away: { since: number, why: string } | null, ended: { why: string, at: number } | null }} Followed
 */
/**
 * A thread on another machine as its lead's pages and `filament threads` show it, by its stand-in (`standInOf`): its
 * machine, its chat there, its branch here (null where what it changes stays there), its state — a question of it
 * waits for the person there (`asks`), a turn of it runs, its work stretch goes on or its first turn has not begun
 * there yet, its brief on its way (`works`), it rests, its machine does not answer (`away`), it is followed no more
 * (`ended`), or it is archived here or there —, why where it is away or ended, whether any of its work came onto its
 * branch yet (`came`: what may be left to merge), and why its work last did not come onto it (`back`, null where it
 * came or none was asked). One no turn of which runs says which turn of it failed there last, why and when (`failed`), where
 * its newest did: a server its agent left running there hides none.
 * @typedef {{ machine: { id: string, name: string }, chat: string, branch: string | null, state: StandInState, why: string | null, failed?: { turn: number, why: string, at: number | null }, came: boolean, back: string | null }} StandIn
 */
/** @typedef {"asks" | "works" | "rests" | "away" | "ended" | "archived"} StandInState */
/**
 * A stand-in's thread as its pages show it (`StandIn`), from its record, what its follower knows of it, and whether the
 * stand-in is archived here; null for a record that names no machine or chat there. Archived here or ended goes before
 * what was last read there, which no read since says again; then its machine away, then its state there.
 * @param {any} rt @param {Followed | null} f @param {boolean} archived
 * @returns {StandIn | null}
 */
export function standInOf(rt, f, archived) {
  if (!rt || typeof rt !== "object" || typeof rt.chat !== "string" || typeof rt.machine?.id !== "string") return null;
  const machine = { id: rt.machine.id, name: String(rt.machine.name || rt.machine.id) };
  const there = f?.there ?? null;
  const ended = rt.ended && typeof rt.ended === "object" ? rt.ended : null;
  /** @type {[StandInState, string | null]} */
  const [state, why] = archived
    ? ["archived", null]
    : ended
      ? ["ended", String(ended.why || "it is followed no more")]
      : f?.away
        ? ["away", String(f.away.why || "")]
        : there?.archived
          ? ["archived", `archived on ${machine.name}`]
          : there?.asking
            ? ["asks", null]
            : there?.busy || there?.goesOn || there?.began === false
              ? ["works", null]
              : ["rests", null];
  return {
    machine,
    chat: rt.chat,
    branch: typeof rt.branch === "string" && rt.branch ? rt.branch : null,
    state,
    why,
    ...((state === "rests" || state === "works") && there?.failed && !there.busy ? { failed: { ...there.failed, at: there.last } } : {}),
    came: !!rt.back?.capture || rt.back?.came === true,
    back: typeof rt.back?.why === "string" && rt.back.why ? rt.back.why : null,
  };
}
/** A bring back cut short: the turn's end it read, when, and how many in a row (`backDue`). @typedef {{ last: number, at: number, tries: number }} BackFailed */
/**
 * A call a thread's machine is owed (`owe`): its chat there archived (`archived` true) or brought back, why, and since
 * when — or, for a start whose answer was never heard here (`start`: its key; `chat` null), what that start made there
 * archived (`keepStart`).
 * @typedef {{ machine: { id: string, name: string }, chat: string | null, start?: string, archived: boolean, why: string, at: number }} OwedThere
 */
/** @param {any} x @returns {x is OwedThere} */
const owedShape = (x) =>
  !!x && typeof x === "object" && typeof x.machine?.id === "string" && typeof x.machine.name === "string" && (typeof x.chat === "string" || (x.chat === null && typeof x.start === "string")) && typeof x.archived === "boolean";
/** What `owed` keeps a call by: its machine, and its chat there or the start that made it. @param {OwedThere} o */
const owedKey = (o) => `${o.machine.id} ${typeof o.start === "string" ? `start ${o.start}` : o.chat}`;
/** The calls owed as a stop left them in `file`; none where it is not there or is no list of them. @param {string | null} file @returns {OwedThere[]} */
const owedIn = (file) => {
  try {
    const all = file ? JSON.parse(readFileSync(file, "utf8")) : [];
    return Array.isArray(all) ? all.filter(owedShape) : [];
  } catch {
    return [];
  }
};
/**
 * The copy of the lead's folder sent for a thread, as its branch is made from it (`branchFor`): its commit there, the
 * repository, whether that machine sends changes back, the commit the folder was on as it went (null with no commit
 * yet), and what stayed here.
 * @typedef {{ commit: string, repo: string, back: boolean, set?: import("../core/transfer-set.js").SentSet, head: string | null, left: { path: string, why: string }[] }} SentCopy
 */

/**
 * @param {{
 *   remote: ReturnType<typeof import("./agent/remote-agents.js").createRemoteAgents>,
 *   sent: ReturnType<typeof import("./agent/remote-agents.js").sendsKept>,
 *   sessions: { create: (args: any) => { id: string }, agentsFor?: (starter: string) => import("./lead-agents.js").SentAgents },
 *   archive: () => any,
 *   letters: { notice: (from: string, l: { to: string, subject: string, text: string }) => { ok: boolean, text: string }, fromThread: (standIn: string, l: any) => { at: string | null } | null,
 *     threadOut: (standIn: string) => { out: import("./letters.js").OutThere[], heard: number }, threadSent: (standIn: string, o: { id?: string | null, heard?: number }) => void },
 *   remove: (chainId: string) => Promise<unknown>,
 *   moved?: (standIn: string) => void,
 *   shown?: (standIn: string) => void,
 *   depthOf?: (chainId: string) => number,
 *   self?: () => string,
 *   owedFile?: string | null,
 *   failTold?: (standIn: string, turn: number) => void,
 *   log?: (level: string, msg: string) => void,
 *   wait?: (ms: number) => Promise<void>,
 *   pause?: (ms: number, signal: AbortSignal) => Promise<void>,
 *   now?: () => number,
 *   startKey?: () => string,
 * }} deps
 *   `sent`: the projects each machine was sent a copy of with the person's yes, the sub-agents' own (subagents.js), so a
 *   project's first copy to a machine is asked once whoever sends it; `moved`: what a thread's lead waits on moved — its
 *   state there, its machine away or back, its follower ended — (server.js, which says it again); `failTold`: its first
 *   reply came, which says so where that turn failed (still-open.js `threadTold`); `shown`: what a page
 *   shows of a thread moved — those, and its work come onto its branch or refused (`standIn`; server.js says it on the
 *   `turns` topic); `self`: this Filament's id (services/machine.js), which a thread's lead is named on there by, so the
 *   thread's pages there open it in an app that keeps this machine; `owedFile`: where what the threads' machines are
 *   owed is kept, so a restart owes it still (none: kept while Filament runs); `wait`: a
 *   brief's wait for its machine's word (REMOTE_STARTS_MS); `pause`: a follower's wait before it asks a machine that did
 *   not answer again, ended early by its stop (tests shorten both); `startKey`: a start's key (a random UUID)
 */
export function createRemoteThreads(deps) {
  const log = deps.log || (() => {});
  const wait = deps.wait || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const pause = deps.pause || pauseFor;
  const now = deps.now || Date.now;
  const startKey = deps.startKey || randomUUID;
  const owedFile = deps.owedFile ?? null;
  /** Filament stopping: no follower reads, and nothing owed is asked, after. */
  const stopping = new AbortController();

  /**
   * What the threads' machines are owed, by `owedKey`: the newest word for a chat stands (`owe`).
   * @type {Map<string, OwedThere>}
   */
  const owed = new Map(owedIn(owedFile).map((o) => [owedKey(o), o]));
  /** `owed` kept in `owedFile`, flushed before it takes its name. */
  const keepOwed = () => {
    if (!owedFile) return;
    try {
      mkdirSync(dirname(owedFile), { recursive: true });
      writeFileSync(`${owedFile}.tmp`, JSON.stringify([...owed.values()], null, 1), { mode: 0o600, flush: true });
      replaceFileSync(`${owedFile}.tmp`, owedFile);
    } catch (/** @type {any} */ e) {
      log("warn", `threads: what the threads' machines are owed could not be kept (${e?.message || e}): a restart forgets it`);
    }
  };
  /**
   * Each owed call being asked, by its key: the answer of its ask under way or next (`tried`), and the wake of its wait
   * between two (`nudge`). @type {Map<string, { tried: Promise<void>, nudge: AbortController | null }>}
   */
  const settling = new Map();
  /**
   * An owed call asked of its machine until it answers (`owe`): again AWAY_FIRST_MS on while it does not, twice as long
   * after each one more, FOLLOW_MAX_MS at most, the newest word for its chat each time. Settled once it answers, or once
   * it will never answer for the thread again (logged). → once its ask under way, or its next, has answered.
   * @param {string} key @returns {Promise<void>}
   */
  const settleOwed = (key) => {
    const going = settling.get(key);
    if (going) {
      // Waiting between two asks: the newest word is asked now.
      going.nudge?.abort();
      return going.tried;
    }
    /** @type {() => void} */
    let answered = () => {};
    const s = { tried: new Promise((r) => (answered = () => r(undefined))), nudge: /** @type {AbortController | null} */ (null) };
    settling.set(key, s);
    void (async () => {
      let gap = AWAY_FIRST_MS;
      // Said as it starts not answering, and as why moves: not at every ask (rt5's second read).
      let said = "";
      try {
        while (!stopping.signal.aborted) {
          const o = owed.get(key);
          if (!o) return;
          const r = o.chat === null ? await deps.remote.threadStartArchive(o.machine.id, String(o.start)) : await deps.remote.threadArchive(o.machine.id, o.chat, o.archived);
          // The chat a start made, by its key: named by that machine's answer, none where the start made none.
          const chat = o.chat ?? (r.ok && typeof r.body?.chat === "string" ? r.body.chat : null);
          const which = o.chat === null ? "what the thread's start made" : `the thread's chat ${o.chat}`;
          const what = o.archived ? "archived" : "brought back";
          // A newer word for its chat came meanwhile: that is asked next, at once.
          const newer = owed.get(key) !== o;
          if (!newer && (r.ok || r.gone)) {
            owed.delete(key);
            keepOwed();
            if (r.ok && !chat) log("info", `threads: the thread's start made nothing on ${o.machine.name} to archive (${o.why})`);
            else if (r.ok) log("info", `threads: the thread's chat ${chat} on ${o.machine.name} ${what} there (${o.why})`);
            else log("warn", `threads: ${which} on ${o.machine.name} is not ${what} there, and never will be by this Filament (${r.why}): ${o.why}`);
            if (r.ok && chat && !o.archived && r.body?.copy === "gone") copyGone(o.machine, chat);
            return;
          }
          if (!newer && !r.ok && r.why !== said) {
            said = r.why;
            log("info", `threads: ${o.machine.name} is owed ${which} ${what} (${r.why}); asked again until it answers`);
          }
          answered();
          s.tried = new Promise((res) => (answered = () => res(undefined)));
          if (newer) continue;
          s.nudge = new AbortController();
          await pause(gap, AbortSignal.any([stopping.signal, s.nudge.signal]));
          s.nudge = null;
          gap = Math.min(FOLLOW_MAX_MS, gap * 2);
        }
      } catch (/** @type {any} */ e) {
        log("warn", `threads: what ${owed.get(key)?.machine.name ?? "a thread's machine"} is owed is asked no more until Filament starts again (${e?.message || e})`);
      } finally {
        if (settling.get(key) === s) settling.delete(key);
        answered();
      }
    })();
    return s.tried;
  };
  /**
   * A thread's chat there archived (`archived`), which stops a turn of it there and lets go of its copy there, or brought
   * back: asked now, and owed while that machine does not answer, a restart too (`settleOwed`, `owedFile`). → once the first
   * ask has answered.
   * @param {{ id: string, name: string }} machine @param {string} chat @param {boolean} archived @param {string} why
   */
  const owe = (machine, chat, archived, why) => {
    /** @type {OwedThere} */
    const o = { machine: { id: machine.id, name: machine.name }, chat, archived, why, at: now() };
    owed.set(owedKey(o), o);
    keepOwed();
    return settleOwed(owedKey(o));
  };
  /**
   * A thread brought back whose machine answers that its copy there went to a newer launch of its project while it was
   * archived (http/admin/sessions.js `agentArchive`, `copy: "gone"`): that machine refuses every turn of it, so it is out
   * of reach for good, its lead told (`end`). @param {{ id: string, name: string }} machine @param {string} chat
   */
  const copyGone = (machine, chat) => {
    for (const id of followers.keys()) {
      const rt = threadOf(id);
      if (rt?.machine.id !== machine.id || rt.chat !== chat) continue;
      end(id, rt, "its copy there went to a newer launch of its project while it was archived, so every turn of it there is refused");
      // Its follower stops, and as it goes, what its lead waits on drops it and its pages say why.
      followers.get(id)?.stop.abort();
      return;
    }
    log("warn", `threads: the thread's chat ${chat} on ${machine.name} came back with its copy there gone, and no thread here follows it`);
  };
  /** A thread's chat there archived: a start taken back. @param {{ id: string, name: string }} machine @param {string} chat @param {string} why */
  const archiveThere = (machine, chat, why) => owe(machine, chat, true, why);
  /**
   * A start's key kept before the start is asked, as what that start would make there archived, owed: asked of its
   * machine only where the start fails (`startFailed`), or a stop cut it (`resume`); let go once its stand-in, which
   * keeps the key too, stands here (`dropStart`). → its key in `owed`.
   * @param {{ id: string, name: string }} machine @param {string} start
   */
  const keepStart = (machine, start) => {
    /** @type {OwedThere} */
    const o = { machine: { id: machine.id, name: machine.name }, chat: null, start, archived: true, why: "its start was cut short", at: now() };
    owed.set(owedKey(o), o);
    keepOwed();
    return owedKey(o);
  };
  /**
   * A start's key let go: its stand-in stands here, so what it made is the thread's, or it was asked without its key,
   * which its machine keeps none of to archive by. @param {string} key
   */
  const dropStart = (key) => {
    if (owed.delete(key)) keepOwed();
  };
  /**
   * A start that failed: what it made there archived, asked until its machine answers, where it was asked with its key
   * (`keyed`). @param {string} key @param {boolean} keyed @param {string} why
   */
  const startFailed = (key, keyed, why) => {
    const o = owed.get(key);
    if (!o) return;
    if (!keyed) return dropStart(key);
    owed.set(key, { ...o, why, at: now() });
    keepOwed();
    void settleOwed(key);
  };
  /**
   * The threads followed now, by their stand-in: what each knows of its thread, whether it has read it once (`read`),
   * whether it settles a brief a stop left unsettled (`again`), whether it sends what waits on its stand-in now
   * (`sending`) and something more was written meanwhile (`sendAgain`), whether its machine takes no word of what its
   * lead's agents run on (`agentsOff`) and the one last said (`agentsSaid`), the turn's end whose bring back was last cut
   * short, when, and how many times in a row (`backFailed`), and its stop.
   * @type {Map<string, { there: ThreadThere | null, away: { since: number, why: string } | null, read: boolean, again: boolean, sending: boolean, sendAgain: boolean, agentsOff: boolean, agentsSaid: Promise<void>, backFailed: BackFailed | null, stop: AbortController }>}
   */
  const followers = new Map();
  /** A thread followed no more here: its follower stopped, whatever it was waiting on. @param {string} id */
  const unfollow = (id) => {
    const f = followers.get(id);
    if (!f) return;
    followers.delete(id);
    f.stop.abort();
  };
  /** What a thread's lead waits on moved, and what its pages show of it (`moved`, `shown`). @param {string} id */
  const movedThere = (id) => {
    deps.moved?.(id);
    deps.shown?.(id);
  };
  /** The stand-ins a start taken back removes now: their delete is theirs to settle, not `gone`'s. @type {Set<string>} */
  const taking = new Set();
  /**
   * A start that did not happen after all: its follower stopped, its stand-in removed, its chat there archived.
   * @param {string} id @param {{ id: string, name: string }} machine @param {string} chat @param {string} why
   */
  const takeBack = async (id, machine, chat, why) => {
    unfollow(id);
    const rt = threadOf(id);
    taking.add(id);
    try {
      await deps.remove(id);
    } catch (/** @type {any} */ e) {
      log("warn", `threads: ${id}, a thread on ${machine.name} that did not start, stays here (${e?.message || e})`);
    } finally {
      taking.delete(id);
    }
    await archiveThere(machine, chat, why);
    // Its branch here goes with it where nothing came onto it, as a local thread's worktree goes with its branch.
    if (rt?.branch && rt.workspace && rt.back && rt.back.capture == null) {
      for (const m of rt.workspace.members) {
        const at = rt.back.tips?.find((p) => p.prefix === m.prefix)?.tip;
        if (!at) continue;
        const stays = await dropThreadBranch(m.repo, id, { branch: rt.branch, at });
        if (stays) log("warn", "threads: " + id + " " + stays);
      }
    } else if (rt?.branch && rt.repo && rt.back && rt.back.capture == null) {
      const stays = await dropThreadBranch(rt.repo, id, { branch: rt.branch, at: rt.back.tip });
      if (stays) log("warn", `threads: ${id}, a thread on ${machine.name} that did not start: ${stays}`);
    }
  };
  /**
   * The stand-in's record of its thread, as kept now; null where the stand-in is gone or keeps none.
   * @param {string} id @returns {RemoteThread | null}
   */
  const threadOf = (id) => {
    try {
      const rt = deps.archive().metaOf(id, ["remoteThread"])?.remoteThread;
      return rt && typeof rt === "object" && typeof rt.chat === "string" && typeof rt.machine?.id === "string" ? rt : null;
    } catch {
      return null;
    }
  };
  /**
   * The stand-in's record of its thread changed in the fields `patch` names, read and written in one step: a follower's
   * cursor and a brief's settling never write over each other. Bookkeeping, logged where it fails.
   * @param {string} id @param {Partial<RemoteThread>} patch
   */
  const change = (id, patch) => {
    try {
      const saved = deps.archive().updateMeta(
        id,
        (/** @type {any} */ meta) => {
          if (meta.remoteThread && typeof meta.remoteThread === "object") meta.remoteThread = { ...meta.remoteThread, ...patch };
        },
        ["remoteThread"],
      );
      return !!saved?.remoteThread;
    } catch (/** @type {any} */ e) {
      log("warn", `threads: ${id}'s thread on another machine could not be kept (${e?.message || e})`);
      return false;
    }
  };
  /**
   * The chat whose agent started the thread, as its stand-in's link names it, and the stand-in's title, anyone's (an
   * agent's thread tool, a shell's `filament threads start`) as Filament's own letters to its lead say it: on one line, no
   * bracket of it opening a notice of Filament's. @param {string} id
   */
  const linkOf = (id) => {
    try {
      const a = deps.archive();
      return { lead: /** @type {string | null} */ (a.threadsOf(id)?.from ?? null), title: inNotice((a.chainHead ? a.chainHead(id) : a.getChain(id))?.title || "") };
    } catch {
      return { lead: null, title: "" };
    }
  };
  /**
   * A thread whose brief its machine refused after its start was answered: its lead told by letter, as a local thread's
   * lost brief is told, and the start taken back.
   * @param {string} id @param {string | null} lead @param {string} title @param {{ id: string, name: string }} machine @param {string} chat @param {string} why
   */
  const refusedLate = async (id, lead, title, machine, chat, why) => {
    if (lead) {
      const text = `The thread "${title}" (${id}) did not start on ${machine.name} after all: its first turn was refused there (${why}). Filament took it back. Start it again, on another model or machine if that was why.`;
      const sent = deps.letters.notice(id, { to: lead, subject: `${title}: it did not start`, text });
      if (!sent.ok) log("warn", `threads: ${id}'s lead was not told it did not start (${sent.text})`);
    }
    await takeBack(id, machine, chat, "its brief was refused");
  };
  /**
   * A thread its machine will never answer for again — this device revoked or its pairing run out there, that machine
   * kept here no more, its chat there gone: followed no more, why kept on its stand-in (`ended`) and told its lead by
   * letter, whose waits drop it. Its chat there stays that machine's.
   * @param {string} id @param {RemoteThread} rt @param {string} why
   */
  const end = (id, rt, why) => {
    if (threadOf(id)?.ended) return;
    change(id, { ended: { why, at: now() } });
    log("warn", `threads: thread ${id} on ${rt.machine.name} (its chat there ${rt.chat}) is followed no more: ${why}`);
    const { lead, title } = linkOf(id);
    if (lead) {
      const text = `The thread "${title}" (${id}) on ${rt.machine.name} is out of this Filament's reach for good: ${why}. Its chat there stays on ${rt.machine.name}, and nothing more of it comes here: no letter, and no word of whether it works. Tell the person here if its work still matters.`;
      const sent = deps.letters.notice(id, { to: lead, subject: `${title}: out of reach`, text });
      if (!sent.ok) log("warn", `threads: ${id}'s lead was not told it is out of reach (${sent.text})`);
    }
  };
  /**
   * A letter of the lead's that the thread's machine refused for itself: it goes no more, and its lead is told.
   * @param {string} id @param {RemoteThread} rt @param {{ id: string, subject: string, answers?: string }} l @param {string} why
   */
  const notTaken = (id, rt, l, why) => {
    log("warn", `threads: letter ${l.id} to thread ${id} on ${rt.machine.name} was refused there: ${why}`);
    const { lead, title } = linkOf(id);
    if (!lead) return;
    const what = l.answers ? `Your reply ${l.id}` : `Your letter ${l.id} ("${l.subject}")`;
    const sent = deps.letters.notice(id, { to: lead, subject: `${title}: a letter not taken`, text: `${what} did not reach the thread "${title}" (${id}) on ${rt.machine.name}: ${why}. It goes no more.` });
    if (!sent.ok) log("warn", `threads: ${id}'s lead was not told its letter was refused (${sent.text})`);
  };
  /** The send of what moved of the leads' agents, waiting its moment (`agentsMoved`). @type {ReturnType<typeof setTimeout> | null} */
  let agentsSoon = null;
  /** What a lead's agents run on, for a thread of its on another machine (app/lead-agents.js), how deep that thread stands, and the mark what was sent is known again by. @param {string} lead */
  const agentsOf = (lead) => {
    const agents = deps.sessions.agentsFor?.(lead);
    const above = deps.depthOf?.(lead) ?? NaN;
    const depth = Number.isFinite(above) ? above + 1 : null;
    return agents ? { agents, depth, mark: createHash("sha256").update(JSON.stringify([agents, depth])).digest("hex").slice(0, 16) } : null;
  };
  /**
   * What a thread's agents run on at its lead, and how deep it stands, said to its machine where either moved since it was sent: before a letter
   * goes, and at each read of its follower. A machine whose Filament takes none is asked again once it answered anew
   * (`agentsOff`); one that did not take it now, at the next read. One at a time a thread, each reading what stands as
   * it goes, so the last said is the newest.
   * @param {string} id @returns {Promise<void>}
   */
  const sendAgents = (id) => {
    const f = followers.get(id);
    return f ? (f.agentsSaid = f.agentsSaid.then(() => sayAgents(id))) : Promise.resolve();
  };
  /** @param {string} id */
  const sayAgents = async (id) => {
    const f = followers.get(id);
    const rt = threadOf(id);
    const { lead } = linkOf(id);
    if (!f || f.agentsOff || !rt || rt.ended || !lead) return;
    try {
      const now = agentsOf(lead);
      if (!now || now.mark === rt.agents) return;
      if (await deps.remote.threadAgents(rt.machine.id, rt.chat, now)) change(id, { agents: now.mark });
      else f.agentsOff = true;
    } catch (/** @type {any} */ e) {
            log("info", `threads: what thread ${id}'s agents run on at its lead did not reach ${rt.machine.name} (${wordsThere(e?.message || e, WHY_CHARS)}); said again at its next read`);
    }
  };
  /**
   * What waits on a stand-in for its thread's machine sent there (letters.js `threadOut`): the person's word in the
   * lead first, then each letter in order, each leaving the stand-in once that machine took it — it takes a letter of an
   * id once, so one sent again after a stop goes once. One that machine refuses for itself goes no more, its lead told
   * (`notTaken`); a machine that does not answer keeps the rest waiting, sent after its next answer; one that will never
   * answer for the thread again ends its follower. One send at a time a thread: what is written meanwhile goes after.
   * @param {string} id
   */
  const flush = async (id) => {
    const f = followers.get(id);
    if (!f) return;
    if (f.sending) {
      f.sendAgain = true;
      return;
    }
    f.sending = true;
    try {
      do {
        f.sendAgain = false;
        const rt = threadOf(id);
        if (!rt || rt.ended || f.stop.signal.aborted) return;
        const { out, heard } = deps.letters.threadOut(id);
        if (out.length) await sendAgents(id);
        try {
          if (heard) {
            await deps.remote.threadLetter(rt.machine.id, rt.chat, { heard: true });
            deps.letters.threadSent(id, { heard });
          }
          for (const l of out) {
            if (f.stop.signal.aborted) return;
            try {
              await deps.remote.threadLetter(rt.machine.id, rt.chat, { id: l.id, subject: l.subject, text: l.text, reply: l.reply, ...(l.answers ? { answers: l.answers } : {}) });
            } catch (/** @type {any} */ e) {
              if (!e?.letter) throw e;
              notTaken(id, rt, l, wordsThere(e.message, WHY_CHARS));
            }
            deps.letters.threadSent(id, { id: l.id });
          }
        } catch (/** @type {any} */ e) {
          if (f.stop.signal.aborted) return;
          const why = wordsThere(e?.message || e, WHY_CHARS);
          if (!e?.gone) return log("info", `threads: what waits for thread ${id} on ${rt.machine.name} stays until it answers (${why})`);
          end(id, rt, why);
          f.stop.abort();
          return;
        }
      } while (f.sendAgain);
    } finally {
      f.sending = false;
    }
  };
  /** Whether anything waits on a stand-in for its thread's machine. @param {string} id */
  const waiting = (id) => {
    const { out, heard } = deps.letters.threadOut(id);
    return out.length > 0 || heard > 0;
  };
  /**
   * A thread's branch in its lead's repository (thread/<its title>, the first free name from it), made at the lead's
   * folder as its copy went (thread-branch.js `asSentOf`): the commit it was on, with what it held not committed on it
   * as one commit. The copy sent is held for its bring backs. None where that machine sends nothing back, the project
   * has no commit yet, or git made none: logged, and its work stays there.
   * @param {string} id @param {string} title @param {SentCopy} sent @param {string} name
   * @returns {Promise<string | null>}
   */
  const branchFor = async (id, title, sent, name) => {
    /** @param {string} why */
    const none = (why) => {
      log("warn", `threads: thread ${id} on ${name} has no branch here, and what it changes there stays there: ${why}`);
      return null;
    };
    if (sent.set) {
      const group = await makeThreadGroup(id, threadBranch(title, now()), sent.set.members, sent.left, "Filament: workspace sent for " + title);
      const tips = group.starts.map(({ prefix, tip }) => ({ prefix, tip }));
      change(id, { branch: group.branch, workspace: sent.set, base: sent.commit, repo: sent.repo,
        back: { capture: null, tip: tips[0].tip, tips, last: null, why: null, left: [] } });
      if (threadOf(id)?.branch !== group.branch) {
        for (const m of group.starts) await dropThreadBranch(m.repo, id, { branch: group.branch, at: m.tip });
        throw new Error("The workspace branches could not be recorded.");
      }
      return group.branch;
    }
    if (!sent.back) {
      log("info", `threads: ${name} sends no change back yet, so what thread ${id} changes there stays there`);
      return null;
    }
    if (!sent.head) return none(`${sent.repo} has no commit yet`);
    try {
      const at = await asSentOf(sent.repo, { head: sent.head, sent: sent.commit, left: sent.left, message: `Filament: your folder as it went to ${name} for the thread "${title.replace(/\s+/g, " ")}"` });
      if (!at.ok) return none(at.error);
      const made = await makeThreadBranch(sent.repo, threadBranch(title, now()), at.commit);
      if (!made.ok) return none(made.error);
      if (!(await holdThreadCommit(sent.repo, id, "sent", sent.commit))) log("warn", `threads: the copy sent for thread ${id} is not held in ${sent.repo}: a later copy of its project to ${name} may let git prune it`);
      change(id, { branch: made.branch, repo: sent.repo, base: sent.commit, back: { capture: null, tip: at.commit, last: null, why: null, told: null, left: [] } });
      // Its stand-in keeps no word of it: the branch goes, as nothing would ever come onto it.
      if (threadOf(id)?.branch !== made.branch) {
        const stays = await dropThreadBranch(sent.repo, id, { branch: made.branch, at: at.commit });
        return none(`its stand-in did not keep it${stays ? `, and ${stays}` : ""}`);
      }
      return made.branch;
    } catch (/** @type {any} */ e) {
      return none(String(e?.message || e));
    }
  };
  /**
   * What a bring back came to: onto its branch (`moved` false where nothing new came), its tip, the files left with git's
   * conflict markers, and those that came back but stay off it; or why not, and whether a later read asks again.
   * @typedef {{ ok: true, moved: boolean, tip: string, tips?: {prefix: string, tip: string}[], marked: string[], left: { path: string, why: string }[], leftMore?: number } | { ok: false, why: string, again: boolean }} BackSaid
   */
  /** Each thread's bring back under way, the next waiting on it (`bringBack`). @type {Map<string, Promise<BackSaid>>} */
  const backing = new Map();
  /**
   * What a thread changed in its copy there since its work last came back, brought onto its branch here: the branch
   * read first (thread-branch.js `threadBranchAt`), then the change captured there and taken in here, its sha-256 checked
   * (remote-agents.js `takeBack`, from the newest capture held here), then redone on the branch's tip
   * (`carryOntoBranch`), never into its lead's folder. One at a time a thread. `last`: the moment there of the turn's end
   * it reads, kept once its work came, or once it was refused until its next turn there ends (a `BackRefusal`), which
   * its lead is told by letter, once a reason; one cut short (that machine away, a turn of it running there again, the
   * branch moved meanwhile, its follower stopped) is asked for again by a later read of its follower. Its lead hears too
   * of files left with git's conflict markers on the branch, or kept off it.
   * @param {string} id @param {number | null} last @param {AbortSignal} [signal]  its follower's stop
   * @returns {Promise<BackSaid>}
   */
  const bringBack = (id, last, signal) => {
    const next = (backing.get(id) ?? Promise.resolve()).then(() => bringOnce(id, last, signal)).catch((/** @type {any} */ e) => {
      const why = wordsThere(e?.message || e, WHY_CHARS);
      log("warn", `threads: thread ${id}'s bring back stopped (${why})`);
      return /** @type {BackSaid} */ ({ ok: false, why, again: true });
    });
    backing.set(id, next);
    void next.finally(() => backing.get(id) === next && backing.delete(id));
    return next;
  };
  /** @param {{ kind?: "gone" | "out" }} r @returns {BackRefusal | null} */
  const branchRefusal = (r) => (r.kind === "gone" ? "branch-gone" : r.kind === "out" ? "branch-out" : null);
  /** The return is complete even if a shutdown keeps its lead from taking the warning.
   * @param {string} id @param {string} text */
  const deliverReview = (id, text) => {
    const { lead, title } = linkOf(id);
    if (!lead) return;
    try {
      const sent = deps.letters.notice(id, { to: lead, subject: title + ": Review the returned files", text });
      if (sent.ok) change(id, { reviewNotice: null });
      else log("warn", `threads: review of ${id} waits for its lead (${sent.text})`);
    } catch (/** @type {any} */ e) {
      log("warn", `threads: review of ${id} waits for its lead (${e?.message || e})`);
    }
  };
  /** @param {string} id @param {number | null} last @param {AbortSignal} [signal] @returns {Promise<BackSaid>} */
  const bringOnce = async (id, last, signal) => {
    const rt = threadOf(id);
    if (!rt?.branch || !rt.repo || !rt.base || !rt.copy || !rt.back) return { ok: false, why: "it keeps no branch here: what it changes stays on its machine", again: false };
    const { branch, repo, base, back: b, machine } = rt;
    /** @param {string[]} marked @param {ThreadBack} back @param {boolean} moved */
    const record = (marked, back, moved) => {
      const check = [...marked.map((p) => pathWords(p) + " (conflict markers)"), ...back.left.map((l) => pathWords(l.path) + " (" + pathWords(l.why) + ")")];
      const total = check.length + (back.leftMore || 0);
      const notify = total && (moved || b.capture !== back.capture || b.leftMore !== back.leftMore || JSON.stringify(b.left) !== JSON.stringify(back.left));
      const more = total > LEFT_SAID ? " and " + (total - LEFT_SAID) + " more" : "";
      const notice = notify ? "Check these files before merging " + branch + ". " + check.slice(0, LEFT_SAID).join(", ") + more : null;
      if (!change(id, { back, ...(notice || !total ? { reviewNotice: notice } : {}) })) return false;
      if (notice) deliverReview(id, notice);
      return true;
    };
    let review = b.review;
    const { lead, title } = linkOf(id);
    /** @param {string} subject @param {string} text */
    const tell = (subject, text) => {
      if (!lead) return;
      const sent = deps.letters.notice(id, { to: lead, subject: `${title}: ${subject}`, text });
      if (!sent.ok) log("warn", `threads: ${id}'s lead was not told of its work (${sent.text})`);
    };
    /**
     * Not come: why kept; refused until its next turn there ends (`refusal`), its lead told once a reason, else asked for
     * again by a later read.
     * @param {string} why @param {BackRefusal | null} refusal @returns {BackSaid}
     */
    const notCome = (why, refusal) => {
      // A manual return can partly advance the branches even for a turn already read.
      change(id, { back: { ...b, why, ...(refusal ? { last, told: refusal } : rt.workspace ? { last: null } : {}), ...(review ? { review } : {}) } });
      deps.shown?.(id);
      log(refusal ? "warn" : "info", `threads: what thread ${id} changed on ${machine.name} did not come onto its branch ${branch} here (${why})${refusal ? "" : "; asked for again"}`);
      if (refusal && refusal !== b.told) {
        const after =
          refusal === "gone"
            ? `Its copy there is gone, so nothing more of its work comes back; its branch keeps what came before.`
            : `It stays in its copy there, and is asked for again as its next turn there ends.`;
        tell("its work did not come back", `What the thread "${title}" (${id}) changed on ${machine.name} did not come onto its branch ${branch} here: ${why}. ${after}`);
      }
      return { ok: false, why, again: !refusal };
    };
    try {
      if (rt.workspace) {
        const slow = AbortSignal.timeout(BACK_MS);
        try {
          const got = await deps.remote.takeSet(machine.id, { copy: rt.copy, chat: rt.chat, set: rt.workspace, signal: signal ? AbortSignal.any([signal, slow]) : slow });
          const { review: finished, ...carried } = await carryThreadGroup(id, branch, got.set.members, "Filament: " + title + " on " + machine.name, {
            previous: review,
            stage(next) {
              // A restart after any ref transaction must still see this return as due.
              if (!change(id, { back: { ...b, last: null, review: next } }))
                throw Object.assign(new Error("Could not save the pending return. No branches moved."), { kind: "cut" });
              review = next;
            },
          });
          const tip = carried.tips[0].tip;
          const left = [...got.left, ...carried.left];
          const back = { capture: got.commit, last, tip, tips: carried.tips, why: null, told: null, left, leftMore: got.leftMore, review: finished };
          if (!record(carried.marked, back, carried.moved))
            return notCome("Could not save the completed return. Filament will recheck the branches.", null);
          deps.shown?.(id);
          return { ok: true, tip, ...carried, left, ...(got.leftMore ? { leftMore: got.leftMore } : {}) };
        } catch (/** @type {any} */ e) {
          return notCome(wordsThere(e?.message || e, WHY_CHARS), slow.aborted ? "slow" : e.kind === "gone" ? "gone" : e.kind === "cut" ? null : "refused");
        }
      }
      const stands = await threadBranchAt(repo, branch);
      if (!stands.ok) return notCome(stands.error, branchRefusal(stands));
      const from = b.capture ?? base;
      // Beside the newest capture brought, the newest taken in: one whose redo on the branch was cut short.
      const held = await heldThreadCommit(repo, id, "back");
      const haves = [...new Set([b.capture, held].filter((x) => typeof x === "string"))];
      const slow = AbortSignal.timeout(BACK_MS);
      /** @type {Awaited<ReturnType<typeof deps.remote.takeBack>>} */
      let got;
      try {
        got = await deps.remote.takeBack(machine.id, { copy: /** @type {string} */ (rt.copy), chat: rt.chat, repo, base, haves, signal: signal ? AbortSignal.any([signal, slow]) : slow });
      } catch (/** @type {any} */ e) {
        const why = wordsThere(e?.message || e, WHY_CHARS);
        if (slow.aborted) return notCome(why, "slow");
        if (e?.kind === "gone") return notCome(why, "gone");
        return notCome(why, e?.kind === "cut" || e?.runs === true ? null : "refused");
      }
      // Omitted paths can change without a commit. Keep only the branch conflicts from the previous capture.
      const same = got.commit === from;
      let carried;
      if (same) {
        carried = { moved: false, tip: b.tip, marked: [], left: b.left.slice(b.excluded || 0) };
      } else {
        if (!(await holdThreadCommit(repo, id, "back", got.commit))) log("warn", `threads: thread ${id}'s newest capture is not held in ${repo}: its next bring back may come whole`);
        carried = await carryOntoBranch(repo, { branch, from, to: got.commit, message: `Filament: the thread "${title.replace(/\s+/g, " ")}" on ${machine.name}, its copy there as it stood` });
        if (!carried.ok) return notCome(carried.error, branchRefusal(carried));
      }
      const excluded = got.left || [];
      const left = [...excluded, ...carried.left];
      const more = got.leftMore ? { leftMore: got.leftMore } : {};
      const back = { capture: same ? b.capture : got.commit, tip: carried.tip, last, why: null, told: null, left, ...more, ...(excluded.length ? { excluded: excluded.length } : {}) };
      if (!record(carried.marked, back, carried.moved))
        return notCome("Could not save the completed return. Filament will recheck the branch.", null);
      if (!same || b.why || excluded.length || b.excluded) deps.shown?.(id);
      if (!same) log("info", `threads: what thread ${id} changed on ${machine.name} came onto its branch ${branch} here (${carried.tip.slice(0, 10)})`);
      return { ok: true, moved: carried.moved, tip: carried.tip, marked: carried.marked, left, ...more };
    } catch (/** @type {any} */ e) {
      return notCome(wordsThere(e?.message || e, WHY_CHARS), null);
    }
  };
  /**
   * Whether a thread's read finds a turn of it ended there since its work last came back, nothing of it at work there
   * now (no turn, no question waiting, no work stretch going on), its branch here kept fresh. A bring back of that
   * turn's end cut short waits BACK_AGAIN_MS before a read asks again, twice as long after each one more.
   * @param {string} id @param {ThreadThere} s @param {{ backFailed: BackFailed | null }} f
   */
  const backDue = (id, s, f) => {
    const back = threadOf(id)?.back;
    if (!back || s.busy || s.asking || s.goesOn || !s.began || s.last == null || s.last === back.last || backing.has(id)) return false;
    const failed = f.backFailed;
    return !(failed?.last === s.last && now() - failed.at < Math.min(BACK_AGAIN_MOST_MS, BACK_AGAIN_MS * 2 ** (failed.tries - 1)));
  };
  /**
   * A thread whose brief a stop left unsettled, followed again as Filament starts (`again`), its start answered as
   * started: settled from what its machine says. A turn of it ran or runs there: it took its brief. None: its brief, kept
   * on its stand-in until then, is posted again, once a start; refused there, the start is taken back and its lead told.
   * @param {string} id @param {RemoteThread} rt @param {{ there: ThreadThere | null, again: boolean }} f
   */
  const settle = async (id, rt, f) => {
    if (!f.there) return;
    if (f.there.began) return change(id, { briefed: true, brief: null });
    f.again = false;
    if (!Array.isArray(rt.brief) || !rt.brief.length) return log("warn", `threads: thread ${id} on ${rt.machine.name} has no brief kept to post again; its chat there waits for a word`);
    const r = await deps.remote.threadBrief(rt.machine.id, rt.chat, rt.brief);
    if (!r) return change(id, { briefed: true, brief: null });
    // No answer: what that machine says at the next read settles it.
    if (!r.status) {
      f.again = true;
      return;
    }
    const { lead, title } = linkOf(id);
    await refusedLate(id, lead, title, rt.machine, rt.chat, r.why);
  };
  /**
   * Follow a thread from its stand-in until its machine will never answer for it again, its stand-in goes, or
   * `unfollow`: its letters read from its outbox there past its cursor, each delivered to its lead (letters.js
   * `fromThread`) before the cursor goes past it — kept on its stand-in, so a restart reads on from there and a letter
   * read again goes once —; its state there read with them, the next read waiting until it moves, and `moved` told as
   * it does. A machine that does not answer is asked again AWAY_FIRST_MS after, twice as long after each one more,
   * FOLLOW_MAX_MS at most, said away meanwhile (`away`): nothing there is lost, its letters waiting in its outbox.
   * @param {string} id @param {boolean} [again]  followed as Filament starts: a brief a stop left unsettled is settled
   */
  const follow = (id, again = false) => {
    if (followers.has(id) || stopping.signal.aborted) return;
    const f = { there: /** @type {ThreadThere | null} */ (null), away: /** @type {{ since: number, why: string } | null} */ (null), read: false, again, sending: false, sendAgain: false, agentsOff: false, agentsSaid: Promise.resolve(), backFailed: /** @type {BackFailed | null} */ (null), stop: new AbortController() };
    followers.set(id, f);
    const { signal } = f.stop;
    let gap = AWAY_FIRST_MS;
    /** One read of it there and what comes of it: false once it is followed no more. @returns {Promise<boolean>} */
    const step = async () => {
      const rt = threadOf(id);
      if (!rt || rt.ended) return false;
      if (rt.reviewNotice) deliverReview(id, rt.reviewNotice);
      /** @type {any} */
      let got;
      try {
        // A quick turn can start and finish between two idle reads.
        const seenLast = f.there?.key === "-" ? (f.there.began ? f.there.last : 0) : null;
        got = await deps.remote.threadMail(rt.machine.id, rt.chat, { after: Number(rt.cursor) || 0, wait: f.read ? MAIL_WAIT_S : 0, seen: f.there?.key ?? null, seenLast, signal });
      } catch (/** @type {any} */ e) {
        if (signal.aborted) return false;
        const why = wordsThere(e?.message || e, WHY_CHARS);
        if (e?.gone) {
          end(id, rt, why);
          return false;
        }
        if (!f.away) {
          f.away = { since: now(), why };
          log("info", `threads: thread ${id}'s machine ${rt.machine.name} does not answer (${why}); asked again until it does`);
          movedThere(id);
        } else f.away.why = why;
        await pause(gap, signal);
        gap = Math.min(FOLLOW_MAX_MS, gap * 2);
        return true;
      }
      gap = AWAY_FIRST_MS;
      const back = !!f.away;
      if (back) log("info", `threads: thread ${id}'s machine ${rt.machine.name} answers again`);
      if (back) f.agentsOff = false;
      f.away = null;
      f.read = true;
      // It answers: what waited on the stand-in for it goes now.
      if (waiting(id)) void flush(id);
      else void sendAgents(id);
      // Its letters in order, each delivered before the cursor goes past it; one that is no letter is read past.
      let cursor = Number(rt.cursor) || 0;
      let held = false;
      const letters = /** @type {LetterThere[]} */ ((Array.isArray(got?.letters) ? got.letters : []).map(letterThere).filter((l) => l && l.n > cursor)).sort((a, b) => a.n - b.n);
      for (const l of letters) {
        if (l.bad) log("warn", `threads: letter ${l.n} of thread ${id} on ${rt.machine.name} is no letter, and is read past`);
        else if (!deps.letters.fromThread(id, { id: l.id, subject: l.subject, text: l.text, reply: l.reply, answers: l.answers, machine: rt.machine.name })) {
          held = true;
          break;
        }
        cursor = l.n;
      }
      if (cursor !== (Number(rt.cursor) || 0)) change(id, { cursor });
      const state = stateThere(got?.state);
      // Its first reply came, or why there is none: a first turn that failed is told by it.
      if (letters.some((l) => !l.bad && l.first && l.n <= cursor)) deps.failTold?.(id, state?.failed?.turn ?? 1);
      const under = state?.under ?? null;
      if (state && JSON.stringify(under) !== JSON.stringify(rt.under ?? null)) change(id, { under });
      const moved = back || (state?.key ?? null) !== (f.there?.key ?? null);
      f.there = state;
      if (moved) movedThere(id);
      // A turn of it ended there since its work last came back: what it changed comes onto its branch here.
      if (state && backDue(id, state, f)) {
        const at = /** @type {number} */ (state.last);
        void bringBack(id, at, signal).then((r) => {
          const was = f.backFailed;
          f.backFailed = !r.ok && r.again ? { last: at, at: now(), tries: was?.last === at ? was.tries + 1 : 1 } : null;
        });
      }
      if (f.again && !rt.briefed) await settle(id, rt, f);
      // Its lead takes no letter now (Filament stopping): read again, a moment on.
      if (held) await pause(AWAY_FIRST_MS, signal);
      return true;
    };
    // A read that failed here — its stand-in's record unread, a letter's delivery thrown — stops nothing: said, and read
    // again a while on, as a machine that does not answer is; its cursor went past no letter that was not delivered
    // (rt5's second read: one throw stopped the follower until Filament started again).
    const run = async () => {
      while (!signal.aborted) {
        try {
          if (!(await step())) return;
        } catch (/** @type {any} */ e) {
          if (signal.aborted) return;
          log("warn", `threads: thread ${id}'s follower met an error here (${e?.message || e}); it reads again in a while`);
          await pause(gap, signal);
          gap = Math.min(FOLLOW_MAX_MS, gap * 2);
        }
      }
    };
    void run()
      .catch((/** @type {any} */ e) => log("warn", `threads: thread ${id}'s follower stopped (${e?.message || e})`))
      .finally(() => {
        if (followers.get(id) !== f) return;
        followers.delete(id);
        // What its lead waits on drops it, and its pages say why.
        movedThere(id);
      });
  };

  return {
    /**
     * Whether a thread on another machine is at work there for its lead, by its stand-in (sessions/service.js
     * `threadsWaited`): a turn of it runs, a question of it waits for the person there, or its work stretch goes on, as
     * its follower last read it — while its machine does not answer, as it last answered. False for one followed no
     * more, or archived there.
     * @param {string} id
     */
    atWork(id) {
      const t = followers.get(String(id))?.there;
      return !!t && !t.archived && (t.busy || t.asking || t.goesOn);
    },
    /** What the follower of a thread knows of it, by its stand-in. @param {string} id @returns {Followed} */
    stateOf(id) {
      const f = followers.get(String(id));
      return { there: f?.there ?? null, away: f?.away ?? null, ended: threadOf(String(id))?.ended ?? null };
    },
    /**
     * A thread on another machine as its pages show it, by its stand-in (`standInOf`): from its record and whether it is
     * archived, as a list read them in one go (`rt`, `archived`), else read now; null for a chat that is no stand-in.
     * @param {string} id @param {{ rt?: any, archived?: boolean }} [read]
     * @returns {StandIn | null}
     */
    standIn(id, read = {}) {
      const key = String(id);
      const rt = read.rt ?? threadOf(key);
      if (!rt) return null;
      let archived = read.archived;
      if (archived == null)
        try {
          archived = !!deps.archive().metaOf(key, ["archived"])?.archived;
        } catch {
          archived = false;
        }
      const f = followers.get(key);
      return standInOf(rt, f ? { there: f.there, away: f.away, ended: null } : null, archived);
    },
    /**
     * What a lead's agents run on may have moved — a chat's settings, this machine's own —, or how deep its threads stand: each thread followed is said
     * it where it did (`sendAgents`), a moment on, however many moved at once.
     */
    agentsMoved() {
      if (agentsSoon || stopping.signal.aborted) return;
      agentsSoon = setTimeout(() => {
        agentsSoon = null;
        for (const id of followers.keys()) void sendAgents(id);
      }, AGENTS_MOVED_MS);
      agentsSoon.unref?.();
    },
    /** Something waits on a thread's stand-in for its machine (letters.js): sent now, where that machine answers. @param {string} id */
    queued(id) {
      void flush(String(id));
    },
    /** Whether a thread's machine does not answer its follower now. @param {string} id */
    away: (id) => !!followers.get(String(id))?.away,
    /**
     * Why a letter to a thread waits on its stand-in rather than going now (letters.js): its stand-in archived here
     * (`archived`), its machine not answering its follower (`away`), or no follower of it now (`unfollowed`: Filament
     * starting); null where it goes now. @param {string} id @returns {"archived" | "away" | "unfollowed" | null}
     */
    held(id) {
      const key = String(id);
      const f = followers.get(key);
      if (f) return f.away ? "away" : null;
      try {
        if (deps.archive().metaOf(key, ["archived"])?.archived) return "archived";
      } catch {}
      return "unfollowed";
    },
    /**
     * A thread's stand-in archived here, however it was (server.js): followed no more — no letter read or sent, no bring
     * back — until it is brought back, and its chat there archived, which stops a turn of it there.
     * @param {string} id
     */
    archived(id) {
      const key = String(id);
      const rt = threadOf(key);
      if (!rt || rt.ended) return;
      unfollow(key);
      log("info", `threads: thread ${key} on ${rt.machine.name}, archived here, is followed no more until it is brought back`);
      deps.shown?.(key);
      void owe(rt.machine, rt.chat, true, "its stand-in here was archived");
    },
    /**
     * A thread's stand-in brought back here, however it was (server.js): its chat there brought back, and followed again
     * from its cursor — what waited on it goes, and what a turn of it changed there since its work last came back comes.
     * @param {string} id
     */
    unarchived(id) {
      const key = String(id);
      const rt = threadOf(key);
      if (!rt || rt.ended) return;
      void owe(rt.machine, rt.chat, false, "its stand-in here was brought back");
      follow(key, !rt.briefed);
      deps.shown?.(key);
    },
    /**
     * A thread detached from its lead here (app/thread-archive.js `detach`), or whose lead here was deleted (server.js
     * `onSessionsDeleted`): letters between them end both ways — it is followed no more, why kept on its stand-in
     * (`ended`) — and its chat there is archived, which stops a turn of it there; it stays that machine's, the person's
     * to bring back there.
     * @param {string} id @param {string} [why]
     */
    detached(id, why = "it was detached from its lead here") {
      const key = String(id);
      const rt = threadOf(key);
      if (!rt || rt.ended) return;
      change(key, { ended: { why, at: now() } });
      unfollow(key);
      log("info", `threads: thread ${key} on ${rt.machine.name} (its chat there ${rt.chat}) ${why}: followed no more, its chat there archived`);
      deps.shown?.(key);
      void owe(rt.machine, rt.chat, true, why);
    },
    /**
     * Stand-ins deleted here (memory's delete, their records read before they went): followed no more, each one's chat
     * there archived — that machine keeps its record — and its holds on what came back let go, its branch staying the
     * person's. A start taken back settles its own (`takeBack`).
     * @param {{ id: string, thread: RemoteThread }[]} threads
     */
    gone(threads) {
      for (const { id, thread } of threads) {
        if (taking.has(id)) continue;
        unfollow(id);
        if (!thread.ended && typeof thread.chat === "string" && typeof thread.machine?.id === "string") void owe(thread.machine, thread.chat, true, "its stand-in here was deleted");
        // After a bring back under way, whose capture it holds as it lands (rt5's second read: let go first, that hold
        // stayed for good).
        const repos = thread.workspace?.members.map((m) => m.repo) ?? (thread.repo ? [thread.repo] : []);
        for (const repo of repos)
          void (backing.get(id) ?? Promise.resolve())
            .then(() => dropThreadHolds(repo, id))
            .then((stays) => stays && log("warn", `threads: thread ${id}, deleted here: ${stays}`))
            .catch((/** @type {any} */ e) => log("warn", `threads: thread ${id}, deleted here: its holds in ${repo} stay (${e?.message || e})`));
      }
    },
    /**
     * The person's Bring back: what a thread changed there since its work last came back, brought onto its branch here
     * now, as a turn's end there brings it (`bringBack`). @param {string} id @returns {Promise<BackSaid>}
     */
    bringBack(id) {
      const key = String(id);
      const f = followers.get(key);
      return bringBack(key, f?.there?.last ?? threadOf(key)?.back?.last ?? null, f?.stop.signal);
    },
    /**
     * As Filament starts: each thread on another machine that stands followed again from its cursor — archived here, or
     * ended, none —, its brief settled where a stop left it unsettled (`settle`). One whose start a stop cut before it
     * was answered is taken back, as a local thread's brief never posted is: nobody heard of it. What a stop left owed to
     * the threads' machines is asked again (`owe`), what a start it cut made there among it (`keepStart`) — but where
     * that start's stand-in stands: what it made is that thread's. Where the stand-ins cannot be read, the rest owed is
     * asked again all the same, and what starts made is held until they can be.
     * @returns {{ followed: number, back: number }}
     */
    resume() {
      let threads;
      try {
        threads = deps.archive().remoteThreads();
      } catch (e) {
        for (const [key, o] of owed) if (o.chat !== null) void settleOwed(key);
        throw e;
      }
      const standing = new Set(threads.map((t) => t.thread?.start).filter((s) => typeof s === "string"));
      for (const [key, o] of owed) if (o.chat === null && standing.has(o.start)) dropStart(key);
      for (const key of owed.keys()) void settleOwed(key);
      let followed = 0;
      let back = 0;
      for (const { id, thread, archived } of threads) {
        if (archived || thread.ended || typeof thread.chat !== "string" || typeof thread.machine?.id !== "string") continue;
        if (!thread.briefed && !thread.answered) {
          back++;
          void takeBack(id, thread.machine, thread.chat, "Filament stopped before its start was answered");
          continue;
        }
        follow(id, !thread.briefed);
        followed++;
      }
      return { followed, back };
    },
    /** Every follower stopped, as Filament stops, and what is owed asked no more: none reads or writes after. */
    stop() {
      stopping.abort();
      for (const id of [...followers.keys()]) unfollow(id);
    },
    /**
     * The machines a thread may run on, each with whether it can run what is wanted (agent/remote-agents.js
     * `machinesText`); a machine not kept is refused in words.
     * @param {Parameters<typeof deps.remote.machinesText>[0]} o @returns {Promise<string>}
     */
    async machines(o) {
      try {
        return await deps.remote.machinesText(o);
      } catch (/** @type {any} */ e) {
        throw refused(400, String(e?.message || e));
      }
    },
    /**
     * A thread started on another machine, or refused in words: the machine read first (`threadAt`: that it answers,
     * takes threads, its models and the modes it runs), the model, what the lead keeps it to, its folder there (a copy
     * of the lead's, sent on the person's yes for a project's first copy there), then its chat there, its stand-in here,
     * and its brief, posted there as its first turn. A brief refused within REMOTE_STARTS_MS takes the start back; one
     * refused later takes it back and tells the lead by letter, as a local thread's brief lost is told; one that got no
     * answer, then or later, is settled by its follower from what that machine says (`settle`).
     * @param {RemoteStart} o @returns {Promise<import("./threads.js").ThreadStarted>}
     */
    async start(o) {
      /** @type {Awaited<ReturnType<typeof deps.remote.threadAt>>} */
      let at;
      try {
        at = await deps.remote.threadAt(o.machine);
      } catch (/** @type {any} */ e) {
        throw refused(502, String(e?.message || e));
      }
      const name = at.machine.name;
      // The card it runs as, that machine's own of its tag: an orchestrator, or a worker card it runs as a Custom agent
      // (`custom`, a Filament there that takes one). One this machine has a card of is weighed as its kind; a tag of
      // that machine's alone, as either.
      if (o.meta) {
        const { tag } = o.meta;
        const asOrchestrator = o.meta.custom !== true && at.meta === true && Array.isArray(at.orchestrators) && at.orchestrators.includes(tag);
        const asCustom = o.meta.custom !== false && at.custom === true && Array.isArray(at.agents) && at.agents.includes(tag);
        if (!asOrchestrator && !asCustom) {
          if (o.meta.custom === true && at.custom !== true)
            throw refused(400, `${name} does not run a thread as a Custom agent yet: update Filament on ${name}, or start a standard thread without as`);
          if (at.meta !== true && (o.meta.custom === false || at.custom !== true))
            throw refused(400, `${name} does not support orchestrator threads yet: update Filament on ${name}, or start a standard thread without as`);
          const lists = [
            Array.isArray(at.orchestrators) && at.orchestrators.length ? `orchestrators ${at.orchestrators.join(", ")}` : "",
            at.custom === true && Array.isArray(at.agents) && at.agents.length ? `agents ${at.agents.join(", ")}` : "",
          ].filter(Boolean);
          throw refused(400, `"${o.meta.name}" (${tag}) is not available on ${name}${lists.length ? ` (available there: ${lists.join("; ")})` : ""}: pick one of ${name}'s, create "${tag}" in Library > Agents on ${name}, or start a standard thread with its instructions in the brief`);
        }
      }
      // The model it runs on there: the one named, else the first of this chat's that answers there. That machine reads
      // its name, provider and effort as it reads a launch's of its own, before anything goes there; one too old to
      // (`choose` null) knows a model by its own name alone.
      const want = o.model ?? o.models.find((x) => at.models.includes(x)) ?? null;
      const cardEffort = !o.model && want && o.efforts && typeof o.efforts[want] === "string" ? o.efforts[want] : null;
      const level = o.effort ?? (cardEffort === "model" ? null : cardEffort || o.fallbackEffort || null);
      /** @type {import("./agent/remote-agents.js").ChoiceThere | null} */
      let choice = null;
      if (want)
        try {
          choice = (await at.choose?.({ model: want, provider: o.provider ?? null, effort: level, asked: o.effortAsked !== false })) ?? null;
        } catch (/** @type {any} */ e) {
          throw refused(502, String(e?.message || e));
        }
      if (choice && !choice.ok)
        throw refused(400, `${want}${o.provider ? ` at ${o.provider}` : ""} cannot run on ${name}: ${choice.why}. To see its models, call with action machines and machine "${name}"`);
      if (!choice && o.provider) throw refused(400, `${name} reads no provider's name yet: update Filament on ${name}, or name the model alone, as that machine lists it`);
      const model = choice?.ok ? choice.model : want && at.models.includes(want) ? want : null;
      if (!model) {
        const said = at.models.slice(0, MODELS_SAID).join(", ");
        const more = at.models.length > MODELS_SAID ? `, and ${at.models.length - MODELS_SAID} more` : "";
        const what = o.model ? o.model : `this chat's model${o.models[0] ? ` (${o.models[0]})` : ""}`;
        throw refused(400, `${what} does not answer on ${name}${said ? `: name a model that does (${said}${more})` : ", and no model answers there now"}`);
      }
      // What its chat is set to, and the level it thinks at, which its model's name may spell.
      const effort = choice?.ok ? choice.effort : level;
      const mode = o.mode && /** @type {readonly string[]} */ (PERMISSION_MODES).includes(o.mode) ? o.mode : null;
      const runs = mode ? (at.modes?.[mode] ?? null) : null;
      const kept = threadKeepsOf(o.effective);
      if (kept.over) throw refused(400, kept.over);
      // Its folder there: the one named, as that machine names it, else a copy of its own of the lead's project.
      let cwd = o.folder;
      /** @type {string | null} */
      let copy = null;
      /** The copy sent: what its branch here is made from. @type {SentCopy | null} */
      let sent = null;
      let workspace = "";
      let asked = false;
      if (!cwd) {
        const send = o.ctx.send;
        /** @param {import("./agent/remote-agents.js").SendAsk} s */
        const ask = async (s) => {
          if (!send) throw Object.assign(new Error(`a project's first copy to ${name} needs the person's yes, and no turn of this chat runs now to ask it`), { said: true });
          asked = true;
          return send(s);
        };
        try {
          const pending = await deps.remote.copyFor(at.machine.id, o.cwd);
          if (o.worktreeSet && pending.pending?.set?.id !== o.worktreeSet) throw new Error("The selected repositories are no longer available.");
          const placed = await deps.remote.copyPlace(pending, { ask, sent: deps.sent, signal: o.ctx.signal ?? null });
          cwd = placed.cwd;
          copy = placed.copy?.id ?? null;
          const c = placed.copy;
          if (c?.set) workspace = deps.remote.workspaceWords(placed, c.set);
          if (c) sent = { ...(c.set ? { set: c.set } : {}), commit: c.commit, repo: c.repo, back: c.back, head: c.head, left: c.left };
        } catch (/** @type {any} */ e) {
          throw refused(e?.said ? 403 : 502, String(e?.message || e));
        }
      }
      const modelSettings = { ...(effort ? { effort } : {}), ...(o.meta ? { meta: o.meta.tag } : {}) };
      const settings = { ...(Object.keys(modelSettings).length ? { model: modelSettings } : {}), ...(mode ? { loop: { permissions: mode } } : {}) };
      const self = String(deps.self?.() || "");
      // What its agents run on, as this chat's would: its machine takes each where it runs there (app/lead-agents.js).
      const agents = at.leadAgents ? agentsOf(o.starter.id) : null;
      const lead = { chat: o.starter.id, title: o.starter.title.replace(/\s+/g, " ").trim().slice(0, THREAD_LIMITS.title), notify: o.notify, ...(at.depth && o.depth ? { depth: o.depth } : {}), ...(kept.keeps ? { keeps: kept.keeps } : {}), ...(self ? { machine: self } : {}), ...(agents ? { agents: agents.agents } : {}) };
      // The start's key, where that machine takes one, kept before it is asked: an answer lost on its way back, or a stop
      // as it is asked, leaves no chat there that nobody here knows of, as what the key made is archived there once its
      // machine answers.
      const key = at.starts ? startKey() : "";
      const owedStart = key ? keepStart(at.machine, key) : "";
      /** @type {string} */
      let chat;
      try {
        chat = await deps.remote.threadChat(at.machine.id, { cwd, title: o.title, model, settings, lead, ...(key ? { start: key } : {}) });
      } catch (/** @type {any} */ e) {
        const why = String(e?.message || e);
        if (owedStart) startFailed(owedStart, e?.keyed === true, `its start failed: ${why}`);
        throw refused(502, why);
      }
      // Its stand-in here, linked to the lead as a local thread is: in the lead's folder, on the model it runs there. Its
      // brief is kept on it until that machine takes it, so a stop meanwhile can post it again (`settle`).
      const content = [briefBlock({ from: o.starter.id, title: o.starter.title, brief: workspace ? workspace + "\n\n" + o.brief : o.brief })];
      /** @type {RemoteThread} */
      const rt = { machine: at.machine, chat, cwd, model, mode: runs ?? mode, copy, cursor: 0, briefed: false, answered: false, brief: content, ...(o.meta ? { meta: { tag: o.meta.tag, name: o.meta.name } } : {}), ...(key ? { start: key } : {}), ...(agents ? { agents: agents.mark } : {}) };
      /** @type {string | null} */
      let id = null;
      try {
        id = deps.sessions.create({ cwd: o.cwd, model, title: o.title, thread: o.starter.id, ...(o.worktreeSet ? { source: o.starter.id } : {}) }).id;
        deps.archive().mergeMeta(id, { remoteThread: rt });
      } catch (e) {
        if (id) await deps.remove(id).catch(() => {});
        dropStart(owedStart);
        await archiveThere(at.machine, chat, "its stand-in here could not be made");
        throw e;
      }
      dropStart(owedStart);
      const standIn = id;
      // Its branch here, as a local thread's worktree has one: what it changes there comes back onto it.
      let branch;
      try {
        branch = sent ? await branchFor(standIn, o.title, sent, name) : null;
      } catch (/** @type {any} */ e) {
        await takeBack(standIn, at.machine, chat, "its workspace branches could not be reserved");
        throw refused(409, String(e?.message || e));
      }
      const ended = o.ended?.();
      if (ended) {
        await takeBack(standIn, at.machine, chat, "its start ended here meanwhile");
        throw refused(403, ended);
      }
      follow(standIn);
      const posting = deps.remote.threadBrief(at.machine.id, chat, content);
      const early = await Promise.race([posting, wait(REMOTE_STARTS_MS).then(() => undefined)]);
      // Refused within its wait: the start is taken back. One with no answer (status 0: that machine cut off as it was
      // posted) may have been taken there all the same, and is settled as one not answered yet is.
      if (early?.status) {
        await takeBack(standIn, at.machine, chat, "its brief was refused");
        throw refused(early.status >= 400 && early.status < 500 ? early.status : 502, `the thread could not start on ${name}: ${early.why}`);
      }
      if (early === null) change(standIn, { briefed: true, brief: null });
      else {
        // Not answered yet, or with no answer: it counts as started, and what that machine says later settles it — its
        // follower reads whether a turn of it began there, else posts its brief again (`settle`).
        change(standIn, { answered: true });
        /** @param {string} why */
        const unheard = (why) => {
          log("warn", `threads: ${standIn}'s brief got no answer from ${name} (${why}); its follower settles it from what that machine says`);
          const f = followers.get(standIn);
          if (f) f.again = true;
        };
        if (early) unheard(early.why);
        else void posting.then(async (r) => {
          if (!r) return change(standIn, { briefed: true, brief: null });
          if (!r.status) return unheard(r.why);
          await refusedLate(standIn, o.starter.id, o.title, at.machine, chat, r.why);
        }).catch((/** @type {any} */ e) => {
          log("warn", `threads: ${standIn}'s late answer from ${name} was not settled here (${e?.message || e}); its follower settles it from what that machine says`);
          const f = followers.get(standIn);
          if (f) f.again = true;
        });
      }
      log("info", `threads: ${o.starter.id} started thread ${standIn} on ${name} (its chat there ${chat}) on ${model} in ${cwd}${copy ? " (a copy)" : ""}${branch ? `, its work coming back onto ${branch}` : ""}`);
      return {
        id: standIn,
        title: o.title,
        model,
        effort: choice?.ok ? choice.level : effort,
        ...(o.meta ? { meta: { tag: o.meta.tag, name: o.meta.name } } : {}),
        folder: cwd,
        branch,
        shares: null,
        made: false,
        asked,
        notify: o.notify,
        machine: { name, chat, mode: runs, sent: mode, copy: !!copy, stays: kept.stays },
      };
    },
  };
}
