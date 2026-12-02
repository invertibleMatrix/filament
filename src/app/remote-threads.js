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
// waits on (`atWork`), its cursor kept so a restart reads on where it stopped (`resume`).
import { THREAD_LIMITS, briefBlock } from "../core/threads.js";
import { threadKeepsOf } from "../services/session-settings.js";
import { PERMISSION_MODES } from "./agent/prompt.js";
import { FOLLOW_MAX_MS, wordsThere } from "./agent/remote-agents.js";
import { LETTER_CHARS, OUTBOX_WAIT_MOST } from "./letters.js";

/** @param {number} status @param {string} message */
const refused = (status, message) => Object.assign(new Error(message), { status });

/** How long a read of a thread's letters waits there for one, or for its state to move, in seconds: as long as that machine waits. */
const MAIL_WAIT_S = OUTBOX_WAIT_MOST;
/** The first wait before a machine that did not answer a read is asked again, in ms: twice as long after each one more, FOLLOW_MAX_MS at most. */
const AWAY_FIRST_MS = 1000;
/** How long why a read failed may be where this Filament keeps it, in characters. */
const WHY_CHARS = 300;
/** A letter's id, as Filament gives it here and on another machine (letters.js). */
const LETTER_ID = /^lt_[0-9a-f]{8,32}$/;

/**
 * A thread's state on its machine, as its follower last read it (sessions/service.js `threadState` there): a turn of it
 * runs (`busy`), a question of it waits for the person there (`asking`), its work stretch goes on between its turns
 * (`goesOn`), it is archived there, a turn of it ran or runs (`began`), when it last moved (`last`), and the first four
 * in a word (`key`), which the next read waits on.
 * @typedef {{ busy: boolean, asking: boolean, goesOn: boolean, archived: boolean, began: boolean, last: number | null, key: string }} ThreadThere
 */
/**
 * A letter as the thread's machine sent it, read: its number, and its words where it is a letter; one that is not is
 * `bad`, and read past.
 * @typedef {{ n: number, bad: true } | { n: number, bad?: undefined, id: string, subject: string, text: string, reply: boolean, answers: string | null }} LetterThere
 */
/** @param {any} x @returns {LetterThere | null} */
const letterThere = (x) => {
  const n = x?.n;
  if (!Number.isInteger(n) || n < 1) return null;
  const text = typeof x.text === "string" ? x.text.trim() : "";
  const ok = LETTER_ID.test(String(x.id)) && typeof x.subject === "string" && text && text.length <= LETTER_CHARS && (x.answers == null || LETTER_ID.test(String(x.answers)));
  return ok ? { n, id: String(x.id), subject: x.subject, text, reply: x.reply === true, answers: x.answers == null ? null : String(x.answers) } : { n, bad: true };
};
/** @param {any} x @returns {ThreadThere | null} */
const stateThere = (x) =>
  x && typeof x === "object" && typeof x.key === "string" && /^[a-z-]{1,8}$/.test(x.key)
    ? { busy: x.busy === true, asking: x.asking === true, goesOn: x.goesOn === true, archived: x.archived === true, began: x.began === true, last: Number.isFinite(x.last) && x.last > 0 ? x.last : null, key: x.key }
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
 * its names here, tried in turn), the effort's level (null for the model's own), the folder named there ("" for a copy
 * of the lead's folder, `cwd`), whether its first reply comes back, the lead's mode now and its effective settings, and
 * what the lead's turn gives a start (`ctx`).
 * @typedef {{ starter: { id: string, title: string }, brief: string, title: string, machine: string, model: string | null, models: string[], effort: string | null,
 *   folder: string, cwd: string, notify: boolean, mode: string | null, effective: any, ctx: import("./threads.js").ThreadCtx }} RemoteStart
 */
/**
 * What a stand-in keeps of its thread (meta `remoteThread`): the machine, the chat there, the folder it works in there,
 * its model and the mode it runs in there, the copy made there for it, how far its outbox there was read (`cursor`),
 * whether its brief was taken there (`briefed`), whether its start was answered as started (`answered`: past
 * REMOTE_STARTS_MS with no word from there), its brief until it is taken (`brief`), and why it is followed no more,
 * where that machine will never answer for it again (`ended`).
 * @typedef {{ machine: { id: string, name: string }, chat: string, cwd: string, model: string, mode: string | null, copy: string | null, cursor: number, briefed: boolean,
 *   answered?: boolean, brief?: unknown[] | null, ended?: { why: string, at: number } }} RemoteThread
 */
/**
 * What the follower of a thread here knows of it (`stateOf`): its state there as last read (null before its first
 * read), since when its machine has not answered and what its last read said (`away`, null while it answers), and why
 * it is followed no more (`ended`, kept on its stand-in).
 * @typedef {{ there: ThreadThere | null, away: { since: number, why: string } | null, ended: { why: string, at: number } | null }} Followed
 */

/**
 * @param {{
 *   remote: ReturnType<typeof import("./agent/remote-agents.js").createRemoteAgents>,
 *   sent: ReturnType<typeof import("./agent/remote-agents.js").sendsKept>,
 *   sessions: { create: (args: any) => { id: string } },
 *   archive: () => any,
 *   letters: { send: (from: string, input: any) => { ok: boolean, text: string }, fromThread: (standIn: string, l: any) => { at: string | null } | null,
 *     threadOut: (standIn: string) => { out: import("./letters.js").OutThere[], heard: number }, threadSent: (standIn: string, o: { id?: string | null, heard?: number }) => void },
 *   remove: (chainId: string) => Promise<unknown>,
 *   moved?: (standIn: string) => void,
 *   log?: (level: string, msg: string) => void,
 *   wait?: (ms: number) => Promise<void>,
 *   pause?: (ms: number, signal: AbortSignal) => Promise<void>,
 *   now?: () => number,
 * }} deps
 *   `sent`: the projects each machine was sent a copy of with the person's yes, the sub-agents' own (subagents.js), so a
 *   project's first copy to a machine is asked once whoever sends it; `moved`: what a thread's lead waits on moved — its
 *   state there, its machine away or back, its follower ended — (server.js, which says it again); `wait`: a brief's wait
 *   for its machine's word (REMOTE_STARTS_MS); `pause`: a follower's wait before it asks a machine that did not answer
 *   again, ended early by its stop (tests shorten both)
 */
export function createRemoteThreads(deps) {
  const log = deps.log || (() => {});
  const wait = deps.wait || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const pause = deps.pause || pauseFor;
  const now = deps.now || Date.now;

  /**
   * A thread's chat there archived, which stops a turn of it there: a start taken back. Logged where it stays.
   * @param {{ id: string, name: string }} machine @param {string} chat @param {string} why
   */
  const archiveThere = async (machine, chat, why) => {
    const r = await deps.remote.threadArchive(machine.id, chat, true);
    if (!r.ok) log("warn", `threads: the thread's chat ${chat} on ${machine.name} stays there (${r.why}): ${why}`);
  };
  /**
   * The threads followed now, by their stand-in: what each knows of its thread, whether it has read it once (`read`),
   * whether it settles a brief a stop left unsettled (`again`), whether it sends what waits on its stand-in now
   * (`sending`) and something more was written meanwhile (`sendAgain`), and its stop.
   * @type {Map<string, { there: ThreadThere | null, away: { since: number, why: string } | null, read: boolean, again: boolean, sending: boolean, sendAgain: boolean, stop: AbortController }>}
   */
  const followers = new Map();
  /** A thread followed no more here: its follower stopped, whatever it was waiting on. @param {string} id */
  const unfollow = (id) => {
    const f = followers.get(id);
    if (!f) return;
    followers.delete(id);
    f.stop.abort();
  };
  /**
   * A start that did not happen after all: its follower stopped, its stand-in removed, its chat there archived.
   * @param {string} id @param {{ id: string, name: string }} machine @param {string} chat @param {string} why
   */
  const takeBack = async (id, machine, chat, why) => {
    unfollow(id);
    await deps.remove(id).catch((/** @type {any} */ e) => log("warn", `threads: ${id}, a thread on ${machine.name} that did not start, stays here (${e?.message || e})`));
    await archiveThere(machine, chat, why);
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
      deps.archive().updateMeta(
        id,
        (/** @type {any} */ meta) => {
          if (meta.remoteThread && typeof meta.remoteThread === "object") meta.remoteThread = { ...meta.remoteThread, ...patch };
        },
        ["remoteThread"],
      );
    } catch (/** @type {any} */ e) {
      log("warn", `threads: ${id}'s thread on another machine could not be kept (${e?.message || e})`);
    }
  };
  /** The chat whose agent started the thread, as its stand-in's link names it, and the stand-in's title. @param {string} id */
  const linkOf = (id) => {
    try {
      const a = deps.archive();
      return { lead: /** @type {string | null} */ (a.threadsOf(id)?.from ?? null), title: String(a.getChain(id)?.title || "") };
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
      const sent = deps.letters.send(id, { to: lead, subject: `${title}: it did not start`, text });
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
      const sent = deps.letters.send(id, { to: lead, subject: `${title}: out of reach`, text });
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
    const sent = deps.letters.send(id, { to: lead, subject: `${title}: a letter not taken`, text: `${what} did not reach the thread "${title}" (${id}) on ${rt.machine.name}: ${why}. It goes no more.` });
    if (!sent.ok) log("warn", `threads: ${id}'s lead was not told its letter was refused (${sent.text})`);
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
    if (followers.has(id)) return;
    const f = { there: /** @type {ThreadThere | null} */ (null), away: /** @type {{ since: number, why: string } | null} */ (null), read: false, again, sending: false, sendAgain: false, stop: new AbortController() };
    followers.set(id, f);
    const { signal } = f.stop;
    const run = async () => {
      let gap = AWAY_FIRST_MS;
      while (!signal.aborted) {
        const rt = threadOf(id);
        if (!rt || rt.ended) return;
        /** @type {any} */
        let got;
        try {
          got = await deps.remote.threadMail(rt.machine.id, rt.chat, { after: Number(rt.cursor) || 0, wait: f.read ? MAIL_WAIT_S : 0, seen: f.there?.key ?? null, signal });
        } catch (/** @type {any} */ e) {
          if (signal.aborted) return;
          const why = wordsThere(e?.message || e, WHY_CHARS);
          if (e?.gone) return end(id, rt, why);
          if (!f.away) {
            f.away = { since: now(), why };
            log("info", `threads: thread ${id}'s machine ${rt.machine.name} does not answer (${why}); asked again until it does`);
            deps.moved?.(id);
          } else f.away.why = why;
          await pause(gap, signal);
          gap = Math.min(FOLLOW_MAX_MS, gap * 2);
          continue;
        }
        gap = AWAY_FIRST_MS;
        const back = !!f.away;
        if (back) log("info", `threads: thread ${id}'s machine ${rt.machine.name} answers again`);
        f.away = null;
        f.read = true;
        // It answers: what waited on the stand-in for it goes now.
        if (waiting(id)) void flush(id);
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
        const moved = back || (state?.key ?? null) !== (f.there?.key ?? null);
        f.there = state;
        if (moved) deps.moved?.(id);
        if (f.again && !rt.briefed) await settle(id, rt, f);
        // Its lead takes no letter now (Filament stopping): read again, a moment on.
        if (held) await pause(AWAY_FIRST_MS, signal);
      }
    };
    void run()
      .catch((/** @type {any} */ e) => log("warn", `threads: thread ${id}'s follower stopped (${e?.message || e})`))
      .finally(() => {
        if (followers.get(id) !== f) return;
        followers.delete(id);
        // What its lead waits on drops it.
        deps.moved?.(id);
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
    /** Something waits on a thread's stand-in for its machine (letters.js): sent now, where that machine answers. @param {string} id */
    queued(id) {
      void flush(String(id));
    },
    /** Whether a thread's machine does not answer its follower now. @param {string} id */
    away: (id) => !!followers.get(String(id))?.away,
    /**
     * As Filament starts: each thread on another machine that stands followed again from its cursor — archived here, or
     * ended, none —, its brief settled where a stop left it unsettled (`settle`). One whose start a stop cut before it
     * was answered is taken back, as a local thread's brief never posted is: nobody heard of it.
     * @returns {{ followed: number, back: number }}
     */
    resume() {
      let followed = 0;
      let back = 0;
      for (const { id, thread, archived } of deps.archive().remoteThreads()) {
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
    /** Every follower stopped, as Filament stops: none reads or writes after. */
    stop() {
      for (const id of [...followers.keys()]) unfollow(id);
    },
    /**
     * A thread started on another machine, or refused in words: the machine read first (`threadAt`: that it answers,
     * takes threads, its models and the modes it runs), the model, what the lead keeps it to, its folder there (a copy
     * of the lead's, sent on the person's yes for a project's first copy there), then its chat there, its stand-in here,
     * and its brief, posted there as its first turn. A brief refused within REMOTE_STARTS_MS takes the start back; one
     * refused later takes it back and tells the lead by letter, as a local thread's brief lost is told.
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
      const model = o.model ? (at.models.includes(o.model) ? o.model : null) : (o.models.find((x) => at.models.includes(x)) ?? null);
      if (!model) {
        const said = at.models.slice(0, MODELS_SAID).join(", ");
        const more = at.models.length > MODELS_SAID ? `, and ${at.models.length - MODELS_SAID} more` : "";
        const what = o.model ? o.model : `this chat's model${o.models[0] ? ` (${o.models[0]})` : ""}`;
        throw refused(400, `${what} does not answer on ${name}${said ? `: name a model that does (${said}${more})` : ", and no model answers there now"}`);
      }
      const mode = o.mode && /** @type {readonly string[]} */ (PERMISSION_MODES).includes(o.mode) ? o.mode : null;
      const runs = mode ? (at.modes?.[mode] ?? null) : null;
      const kept = threadKeepsOf(o.effective);
      if (kept.over) throw refused(400, kept.over);
      // Its folder there: the one named, as that machine names it, else a copy of its own of the lead's project.
      let cwd = o.folder;
      /** @type {string | null} */
      let copy = null;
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
          const placed = await deps.remote.copyPlace(pending, { ask, sent: deps.sent, signal: o.ctx.signal ?? null });
          cwd = placed.cwd;
          copy = placed.copy?.id ?? null;
        } catch (/** @type {any} */ e) {
          throw refused(e?.said ? 403 : 502, String(e?.message || e));
        }
      }
      const settings = { ...(o.effort ? { model: { effort: o.effort } } : {}), ...(mode ? { loop: { permissions: mode } } : {}) };
      const lead = { chat: o.starter.id, title: o.starter.title.replace(/\s+/g, " ").trim().slice(0, THREAD_LIMITS.title), notify: o.notify, ...(kept.keeps ? { keeps: kept.keeps } : {}) };
      /** @type {string} */
      let chat;
      try {
        chat = await deps.remote.threadChat(at.machine.id, { cwd, title: o.title, model, settings, lead });
      } catch (/** @type {any} */ e) {
        throw refused(502, String(e?.message || e));
      }
      // Its stand-in here, linked to the lead as a local thread is: in the lead's folder, on the model it runs there. Its
      // brief is kept on it until that machine takes it, so a stop meanwhile can post it again (`settle`).
      const content = [briefBlock({ from: o.starter.id, title: o.starter.title, brief: o.brief })];
      /** @type {RemoteThread} */
      const rt = { machine: at.machine, chat, cwd, model, mode: runs ?? mode, copy, cursor: 0, briefed: false, answered: false, brief: content };
      /** @type {string | null} */
      let id = null;
      try {
        id = deps.sessions.create({ cwd: o.cwd, model, title: o.title, thread: o.starter.id }).id;
        deps.archive().mergeMeta(id, { remoteThread: rt });
      } catch (e) {
        if (id) await deps.remove(id).catch(() => {});
        await archiveThere(at.machine, chat, "its stand-in here could not be made");
        throw e;
      }
      const standIn = id;
      follow(standIn);
      const posting = deps.remote.threadBrief(at.machine.id, chat, content);
      const early = await Promise.race([posting, wait(REMOTE_STARTS_MS).then(() => undefined)]);
      if (early) {
        await takeBack(standIn, at.machine, chat, "its brief was refused");
        throw refused(early.status >= 400 && early.status < 500 ? early.status : 502, `the thread could not start on ${name}: ${early.why}`);
      }
      if (early === null) change(standIn, { briefed: true, brief: null });
      else {
        // Not answered yet: it counts as started, and what that machine says later settles it.
        change(standIn, { answered: true });
        void posting.then(async (r) => {
          if (!r) return change(standIn, { briefed: true, brief: null });
          if (!r.status) {
            log("warn", `threads: ${standIn}'s brief got no answer from ${name} (${r.why}); its follower settles it from what that machine says`);
            const f = followers.get(standIn);
            if (f) f.again = true;
            return;
          }
          await refusedLate(standIn, o.starter.id, o.title, at.machine, chat, r.why);
        });
      }
      log("info", `threads: ${o.starter.id} started thread ${standIn} on ${name} (its chat there ${chat}) on ${model} in ${cwd}${copy ? " (a copy)" : ""}`);
      return {
        id: standIn,
        title: o.title,
        model,
        effort: o.effort,
        folder: cwd,
        branch: null,
        shares: null,
        made: false,
        asked,
        notify: o.notify,
        machine: { name, chat, mode: runs, sent: mode, copy: !!copy, stays: kept.stays },
      };
    },
  };
}
