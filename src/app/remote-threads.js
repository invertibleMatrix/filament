// @ts-check
// Threads on another machine (the remote threads plan, rt2): a chat's agent here starts its thread on a machine this
// Filament's agents may work on, as a chat of that machine's agents there (http/admin/sessions.js `lead`), and keeps a
// stand-in here, linked to the lead as a local thread is, which never runs a turn here (`remoteThread` on its meta):
// the links, the starts each message of the person's allows, how deep threads go, letters' rules and the lead's cards
// read it as any thread. The thread runs on the model named, else the lead's, where it answers there, never another
// picked quietly; in the lead's mode as that machine's grants let it; in a copy of the lead's folder sent there (the
// person asked before a project's first copy to that machine) or in a folder named there; kept to the lead's rules
// that refuse or ask (session-settings.js `threadKeepsOf`), what would widen it staying here, and the answer says so.
import { THREAD_LIMITS, briefBlock } from "../core/threads.js";
import { threadKeepsOf } from "../services/session-settings.js";
import { PERMISSION_MODES } from "./agent/prompt.js";

/** @param {number} status @param {string} message */
const refused = (status, message) => Object.assign(new Error(message), { status });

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
 * and whether its brief was taken there (`briefed`).
 * @typedef {{ machine: { id: string, name: string }, chat: string, cwd: string, model: string, mode: string | null, copy: string | null, cursor: number, briefed: boolean }} RemoteThread
 */

/**
 * @param {{
 *   remote: ReturnType<typeof import("./agent/remote-agents.js").createRemoteAgents>,
 *   sent: ReturnType<typeof import("./agent/remote-agents.js").sendsKept>,
 *   sessions: { create: (args: any) => { id: string } },
 *   archive: () => any,
 *   letters: { send: (from: string, input: any) => { ok: boolean, text: string } },
 *   remove: (chainId: string) => Promise<unknown>,
 *   log?: (level: string, msg: string) => void,
 *   wait?: (ms: number) => Promise<void>,
 * }} deps
 *   `sent`: the projects each machine was sent a copy of with the person's yes, the sub-agents' own (subagents.js), so a
 *   project's first copy to a machine is asked once whoever sends it
 */
export function createRemoteThreads(deps) {
  const log = deps.log || (() => {});
  const wait = deps.wait || ((ms) => new Promise((r) => setTimeout(r, ms)));

  /**
   * A thread's chat there archived, which stops a turn of it there: a start taken back. Logged where it stays.
   * @param {{ id: string, name: string }} machine @param {string} chat @param {string} why
   */
  const archiveThere = async (machine, chat, why) => {
    const r = await deps.remote.threadArchive(machine.id, chat, true);
    if (!r.ok) log("warn", `threads: the thread's chat ${chat} on ${machine.name} stays there (${r.why}): ${why}`);
  };
  /**
   * A start that did not happen after all: its stand-in removed, its chat there archived.
   * @param {string} id @param {{ id: string, name: string }} machine @param {string} chat @param {string} why
   */
  const takeBack = async (id, machine, chat, why) => {
    await deps.remove(id).catch((/** @type {any} */ e) => log("warn", `threads: ${id}, a thread on ${machine.name} that did not start, stays here (${e?.message || e})`));
    await archiveThere(machine, chat, why);
  };
  /**
   * The stand-in's record of its thread, changed. Bookkeeping, logged where it fails.
   * @param {string} id @param {RemoteThread} rt
   */
  const keep = (id, rt) => {
    try {
      deps.archive().mergeMeta(id, { remoteThread: rt });
    } catch (/** @type {any} */ e) {
      log("warn", `threads: ${id}'s thread on ${rt.machine.name} could not be kept (${e?.message || e})`);
    }
  };

  return {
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
      // Its stand-in here, linked to the lead as a local thread is: in the lead's folder, on the model it runs there.
      /** @type {RemoteThread} */
      let rt = { machine: at.machine, chat, cwd, model, mode: runs ?? mode, copy, cursor: 0, briefed: false };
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
      const content = [briefBlock({ from: o.starter.id, title: o.starter.title, brief: o.brief })];
      const posting = deps.remote.threadBrief(at.machine.id, chat, content);
      const early = await Promise.race([posting, wait(REMOTE_STARTS_MS).then(() => undefined)]);
      if (early) {
        await takeBack(standIn, at.machine, chat, "its brief was refused");
        throw refused(early.status >= 400 && early.status < 500 ? early.status : 502, `the thread could not start on ${name}: ${early.why}`);
      }
      if (early === null) keep(standIn, (rt = { ...rt, briefed: true }));
      else
        // Not answered yet: it counts as started, and what that machine says later settles it.
        void posting.then(async (r) => {
          if (!r) return keep(standIn, (rt = { ...rt, briefed: true }));
          if (!r.status) return log("warn", `threads: ${standIn}'s brief got no answer from ${name} (${r.why}); its chat there is followed for what it does`);
          const text = `The thread "${o.title}" (${standIn}) did not start on ${name} after all: its first turn was refused there (${r.why}). Filament took it back. Start it again, on another model or machine if that was why.`;
          const sent = deps.letters.send(standIn, { to: o.starter.id, subject: `${o.title}: it did not start`, text });
          if (!sent.ok) log("warn", `threads: ${standIn}'s lead was not told it did not start (${sent.text})`);
          await takeBack(standIn, at.machine, chat, "its brief was refused");
        });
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
