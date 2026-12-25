// @ts-check
// A chat asked for by the machine it is to go on on (Continue here): by the copy it left behind there, or as the person
// takes one that never was there. The machine that has it drives the move as it does any (chat-handover.js), and this
// one holds the line its calls come over (services/move/lines.js), by the access it has there: a way from there to here
// is never needed. The calls are
// answered by the steps a ticket opens for a machine that is let in (chat-handover-there.js) — before the person's yes
// here, those alone that read, and after it in the folder they said yes to.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { asHeard, copyFailure, isTransfer } from "../core/move-wire.js";
import { replaceFileSync, whileHeldSync } from "../files/replace-file.js";
import { open as unseal, seal } from "../services/config/secrets.js";
import { MOVES_DIR } from "../services/move/copiers.js";
import { farEnd } from "../services/move/far-side.js";

/** How long the other machine may take to answer what the person pressed. */
const ANSWER_MS = 20_000;
/** The most requests held there at once: the most units a copy has under way (pump.js), its other calls beside them. */
const HELD_MOST = 10;
/** How long after a line that broke for good another is opened, each time longer. */
const AGAIN_MS = [2000, 5000, 15_000, 60_000];
/** How long until a call that found this Filament's copy process gone is answered again. */
const REST_MS = 500;
/** What the other machine may ask before the person said yes: what is here is read, and nothing written. */
const READS = new Set(["stands", "brought", "clash", "look", "cancel"]);
/** The states a move ends in. */
const ENDED = new Set(["done", "cancelled", "failed"]);

/**
 * @typedef {import("../services/move/far-side.js").Way} Way
 * @typedef {{ transfer: string, chat: string, of: { id: string, name: string }, ways: Way[], ticket: string, at: number, folder: string | null, branch?: string, repo?: string, anew?: boolean }} Called
 *   `of`: the machine that has the chat; `ticket`: the line's there, sealed; `folder`: the one the person said yes to, null until they did, and where this machine itself has it since; `branch`: the new one they asked for;
 *   `repo`: the project's, by its first commit, as the person was shown it; `anew`: what came was gone here before the chat was opened, so all of it is sent once more
 * @typedef {{ t: Called, news: any, seen: string, link: { up: false, why: string } | null, stop: AbortController | null, more: boolean, ended: Promise<void> }} Held
 *   `seen`: the newest word heard over the line, by its number there; `more`: asked to be held on since it last began
 */

/** @param {Called} t @returns {Held} */
const kept = (t) => ({ t, news: null, seen: "", link: null, stop: null, more: false, ended: Promise.resolve() });
/** @param {number} status @param {string} error @param {Record<string, any>} [extra] */
const refusal = (status, error, extra = {}) => Object.assign(new Error(error), { status, extra });

/**
 * What the machine that has the chat answers under a line's ticket.
 * @param {{ handover: () => import("./chat-handover.js").ChatHandover, lines: import("../services/move/lines.js").Lines, may?: (ticket: import("../services/move/tickets.js").Ticket, chat: string) => boolean }} o
 *   `may`: whether that ticket's device may ask for the chat
 * @returns {Record<string, import("../services/move/index.js").Step>}
 */
export function callSteps({ handover, lines, may = () => true }) {
  /** What the person there pressed, its refusal said as it is here. @param {() => any} what */
  const pressed = async (what) => {
    try {
      return { move: await what() };
    } catch (/** @type {any} */ e) {
      if (e?.status === 503) throw copyFailure(e.message, "ENDED"); // Filament is starting here: asked again
      if (!Number.isInteger(e?.status)) throw e;
      // Which other move is in its way is this machine's to know.
      const { transfer: _, ...extra } = e.extra ?? {};
      return { refused: { status: e.status, error: e.message, extra } };
    }
  };
  /**
   * The move a ticket is for, where that ticket's machine asked for it, by a device that may: a ticket is had for any
   * transfer, and one the person drives from here is no other machine's to read or to stop.
   * @param {import("../services/move/tickets.js").Ticket} ticket
   */
  const its = (ticket) => {
    const move = handover().get(ticket.transfer);
    if (!move.line || move.to.id.toLowerCase() !== ticket.from.id.toLowerCase() || !may(ticket, move.chat)) throw refusal(404, "no such move");
    return move;
  };
  /** @param {import("../services/move/tickets.js").Ticket} ticket */
  const now = (ticket) => {
    const { sheet: _, ...said } = its(ticket);
    return said;
  };
  /** Whether the move asks nothing of that machine any more. @param {import("../services/move/tickets.js").Ticket} ticket */
  const over = (ticket) => ENDED.has(now(ticket).state) && handover().resting(ticket.transfer);
  return {
    begin: (ticket, { chat, folder, take, leave, branch, way }) =>
      pressed(() => {
        const { transfer, from } = ticket;
        if (!may(ticket, String(chat))) throw refusal(403, `${from.name} reaches this machine as its agents' device, which asks for chats that left ${from.name} alone: ask for this one in the app there, paired with this machine`, { code: "ACCESS" });
        return handover().look({ chat: String(chat), transfer, to: from, line: true, folder: String(folder || ""), take: Array.isArray(take) ? take.map(String) : [], leave: Array.isArray(leave) ? leave.map(String) : [], branch: String(branch || ""), way: String(way || "") });
      }),
    get: (ticket) => pressed(() => its(ticket)),
    go: (ticket, { print, summary }) => pressed(() => handover().go(its(ticket).transfer, { print: String(print || ""), summary: summary !== false })),
    again: (ticket) => pressed(() => handover().again(its(ticket).transfer)),
    cancel: (ticket) => pressed(() => handover().cancel(its(ticket).transfer)),
    line: async (ticket, head, body) => {
      const { transfer } = ticket;
      if (!Number.isSafeInteger(head.n) || head.n < 1) throw copyFailure("a line's request has a number", "BAD");
      const said = await pressed(() => {
        const move = now(ticket);
        if (!lines.held(transfer)) lines.open(transfer, move);
        return null;
      });
      // Nothing is kept of it any more: it was cancelled.
      if ("refused" in said) return { over: true };
      const out = await lines.take(transfer, { n: head.n, polls: list(head.polls), busy: list(head.busy), seen: String(head.seen || ""), answer: head.answer, head: head.head }, body);
      if (out.call) return out;
      const end = await pressed(() => (over(ticket) ? now(ticket) : null));
      if ("move" in end && !end.move) return out;
      return { over: true, ...(end.move ? { news: { v: out.news?.v ?? "", what: end.move } } : {}) };
    },
  };
}
/** A machine as a request names it; null where it names none. @param {any} v @returns {{ id: string, name: string } | null} */
const named = (v) => (typeof v?.id === "string" && v.id ? { id: v.id, name: String(v.name || "").slice(0, 80) || "another machine" } : null);
/** @param {any} v @returns {any[]} */
const list = (v) => (Array.isArray(v) ? v : []);

/**
 * @param {{ dataDir: string, moves: Pick<import("../services/move/index.js").Moves, "answer" | "tickets">, machine: () => { id: string, name: string },
 *   away: (chat: string) => { to: { id: string, name: string } } | null, isHere: (chat: string) => boolean, ticketAt: import("./move-places.js").MovePlaces["ticketAt"], key: () => Buffer,
 *   told: (move: any) => void, log?: (level: string, line: string) => void, answerMs?: number, againMs?: readonly number[] }} o  `away`: where a chat's newest move left it; `isHere`: whether it is written on this machine; `told`: how one stands, for the page
 */
export function createChatCalling({ dataDir, moves, machine, away, isHere, ticketAt, key, told, log = () => {}, answerMs = ANSWER_MS, againMs = AGAIN_MS }) {
  const file = join(dataDir, MOVES_DIR, "lines.json");
  /** @type {Map<string, Held>} */
  const held = new Map();
  /** The number of the last request sent, above any of a start before. */
  let count = Date.now() * 1000;
  let stopping = false;

  /** @param {Held | null} [but]  one that is kept no more */
  const save = (but = null) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, lines: [...held.values()].filter((h) => h !== but).map((h) => h.t) }), { mode: 0o600, flush: true });
    replaceFileSync(`${file}.tmp`, file);
  };
  /** @param {Held} h */
  const drop = (h) => {
    h.stop?.abort(copyFailure("the move is over", "ENDED"));
    try {
      save(h);
      held.delete(h.t.transfer);
    } catch (/** @type {any} */ e) {
      log("warn", `[move] a move that is over is kept here until Filament starts again (${e?.message || e})`);
    }
  };
  /** A move as the page here shows it: that machine's word on it, and whether it is heard. @param {Held} h @param {any} [move] */
  const view = (h, move = h.news) => ({ transfer: h.t.transfer, state: "look", ...move, chat: h.t.chat, to: machine(), of: h.t.of, here: true, ...(h.link ? { link: h.link } : {}) });
  /** @param {string} transfer */
  const heldOf = (transfer) => {
    const h = held.get(String(transfer));
    if (!h) throw refusal(404, "no such move");
    return h;
  };
  /** The machine that has the chat. @param {Held} h @param {AbortSignal} signal @param {(up: boolean, why: string) => void} [onLink] */
  const there = (h, signal, onLink) => farEnd({ ways: h.t.ways, machine: h.t.of.id, transfer: h.t.transfer, ticket: unseal(h.t.ticket, key()), signal, onLink });
  /** What the person pressed, asked there; its refusal as it was given. @param {Held} h @param {any} what */
  const press = async (h, what) => {
    let r;
    try {
      r = (await there(h, AbortSignal.timeout(answerMs))(what)).head;
    } catch (/** @type {any} */ e) {
      throw refusal(409, e?.name === "TimeoutError" ? `${h.t.of.name} does not answer` : String(e?.message || e), { code: e?.name === "TimeoutError" ? "AWAY" : String(e?.code || "FAILED") });
    }
    if (r.refused) throw refusal(Number(r.refused.status) || 409, asHeard(String(r.refused.error)), asHeard(r.refused.extra ?? {}));
    const move = asHeard(r.move);
    const { sheet: _, ...said } = move;
    h.news = said;
    return view(h, move);
  };
  /** The line's ticket and ways given by the person's window, else opened there by this Filament's own access, and the machine by its name there. @param {Held["t"]} t @param {{ ways?: Way[], ticket?: string }} o */
  const wayTo = async (t, o) => {
    const { ways, ticket, to = t.of } = o.ticket ? { ways: o.ways ?? [], ticket: o.ticket } : await ticketAt({ machine: t.of.id, transfer: t.transfer, role: "line" });
    return { of: { id: to.id, name: to.name }, ways: ways.map((w) => ({ url: w.url, fingerprint: w.fingerprint ?? null })), ticket: seal(ticket, key()) };
  };

  /** What comes by a move is taken here. @param {Pick<Held["t"], "transfer" | "of">} t */
  const opens = ({ transfer, of }) => void moves.tickets.mint({ transfer, role: "landing", device: "", from: of });

  // The line ---------------------------------------------------------------------------------------------------------

  /** Why a call is not answered here; null where it is. @param {Held} h @param {any} head */
  const refused = ({ t }, head) => {
    const of = head.op === "look" || head.op === "land" ? head.back : head.op === "stands" || head.op === "brought" || head.op === "clash" ? head.chat : null;
    if (of && of !== t.chat) return "another chat was asked for here";
    // Which clone here it may go into, or beside, is one of the project the person was shown.
    if (t.folder !== null && head.git && String(head.git.repo) !== t.repo) return "another project was asked for here";
    if (READS.has(head.op)) return null;
    if (t.folder === null) return "the person has not said yes here";
    if (head.op === "ready" && head.branch && head.branch.name !== t.branch) return "no such branch was asked for here";
    return head.op === "land" && head.folder !== t.folder ? "the person said yes to another folder" : null;
  };
  /** The ticket its calls go by made anew, where that machine was off for so long that it lapsed: the person's yes stands. @param {Held} h */
  const renewed = ({ t }) => {
    if (t.folder === null) return null;
    opens(t);
    return moves.tickets.get(t.transfer);
  };
  /**
   * Where the project comes to stand by this machine's own word, once the person said yes: beside a clone that was worked
   * in meanwhile, and where what came is gone and its clone with it, where a new one goes. @param {Held} h @param {any} head @param {any} out  the answer's
   */
  const placed = (h, head, out) => {
    const { t } = h;
    if (t.folder === null) {
      const repo = head.op === "look" && head.git ? String(head.git.repo) : t.repo;
      if (repo !== t.repo) (h.t = { ...t, repo }), save();
      return;
    }
    const gone = head.op === "open" && out.code === "GONE";
    // A folder of its own, that nothing stands in: one that is the person's own project they say yes to themselves.
    const own = head.op === "look" && t.anew && !head.folder && head.git?.way !== "in" && !out.blockers?.some((/** @type {any} */ b) => b.code !== "THERE");
    const folder = !out.error && (head.op === "ready" || own) ? out.folder : null;
    if (!gone && (typeof folder !== "string" || folder === t.folder)) return;
    h.t = { ...t, ...(gone ? { anew: true } : { folder }) };
    save();
  };
  /** One call answered as if that machine had come in with it. @param {Held} h @param {any} head @param {Uint8Array} body @param {AbortSignal} signal */
  const answer = async (h, head, body, signal) => {
    const no = refused(h, head);
    if (no) return { head: { error: no, code: "REFUSED" } };
    for (;;) {
      const ticket = moves.tickets.get(h.t.transfer) ?? renewed(h);
      if (!ticket) return { head: { error: "nothing is kept here of this move any more", code: "TICKET" } };
      try {
        const out = await moves.answer(ticket, head, body);
        placed(h, head, out.head);
        return out;
      } catch (/** @type {any} */ e) {
        signal.throwIfAborted();
        log("info", `[move] a call of a move is answered again (${e?.message || e})`);
        await rest(REST_MS, signal);
      }
    }
  };
  /** The line held until the move is over there. @param {Held} h @param {AbortSignal} outer */
  const line = async (h, outer) => {
    const own = new AbortController();
    const signal = AbortSignal.any([outer, own.signal]);
    const far = there(h, signal, (up, why) => {
      h.link = up ? null : { up, why };
      told(view(h));
    });
    /** The requests that wait there, and the calls being answered. */
    const polls = new Set();
    const busy = new Set();
    /** @type {Set<Promise<void>>} */
    const all = new Set();
    let over = false;
    /** One request after another, each with the answer to the call the last one brought. */
    const hold = async () => {
      /** @type {{ id: string, head: any, body?: Uint8Array | null } | null} */
      let out = null;
      while (!over) {
        const n = ++count;
        polls.add(n);
        const r = await far({ op: "line", n, polls: [...polls], busy: [...busy], seen: h.seen, ...(out ? { answer: out.id, head: out.head } : {}) }, out?.body ?? null).finally(() => polls.delete(n));
        if (out) busy.delete(out.id);
        out = null;
        const { call, news } = r.head;
        if (news) {
          h.seen = String(news.v) || h.seen;
          const what = asHeard(news.what);
          const same = JSON.stringify(what) === JSON.stringify(h.news);
          h.news = what;
          if (!same) told(view(h));
        }
        if (r.head.over) {
          over = true;
          // With no word of it, nothing is kept of it there: one that failed was let go of.
          if (!ENDED.has(h.news?.state) || (!news && h.news.state === "failed")) {
            h.news = { ...h.news, state: "cancelled" };
            told(view(h));
          }
        }
        else if (call) {
          busy.add(call.id);
          if (!polls.size && all.size < HELD_MOST) begin();
          out = { id: call.id, ...(await answer(h, call.head, r.body ?? new Uint8Array(), signal)) };
        } else if (polls.size) return;
      }
    };
    const begin = () => {
      const p = hold();
      all.add(p);
      p.then(() => all.delete(p), (e) => own.abort(e));
    };
    begin();
    while (all.size) {
      await Promise.race(all).catch(() => {});
      signal.throwIfAborted();
    }
  };
  /** @param {Held} h */
  const holding = (h) => {
    h.more = true;
    if (h.stop || stopping) return;
    const stop = new AbortController();
    h.stop = stop;
    const run = async () => {
      for (let n = 0; ; n++) {
        // It came here by another move since: one that failed before asks for nothing.
        if (h.news?.state === "failed" && isHere(h.t.chat)) {
          h.news = { ...h.news, state: "cancelled" };
          told(view(h));
          return drop(h);
        }
        try {
          h.more = false;
          await line(h, stop.signal);
          h.link = null;
          if (h.more) continue;
          if (h.news?.state !== "failed") return drop(h);
          // One that failed can be tried again by the person, here or there: it is listened for.
          n = -1;
          await rest(againMs[0], stop.signal);
          if (stop.signal.aborted) return;
          continue;
        } catch (/** @type {any} */ e) {
          if (stop.signal.aborted) return;
          const why = String(e?.message || e);
          if (h.link?.why !== why) {
            h.link = { up: false, why };
            log("warn", `[move] the line to ${h.t.of.name} for a chat that comes here broke: ${why}`);
            told(view(h));
          }
        }
        await rest(againMs[Math.min(n, againMs.length - 1)], stop.signal);
        if (stop.signal.aborted) return;
        const way = await wayTo(h.t, {}).catch(() => null);
        if (way) h.t = { ...h.t, ...way };
      }
    };
    h.ended = run().finally(() => {
      if (h.stop === stop) h.stop = null;
    });
  };

  return {
    /** Every chat asked for from here. */
    all: () => [...held.values()].map((h) => view(h)),
    /** Whether a transfer is one of these. @param {string} transfer */
    has: (transfer) => held.has(String(transfer)),
    /** @param {string} transfer */
    get: (transfer) => press(heldOf(transfer), { op: "get" }),
    /**
     * The sheet of a chat's coming here, read by the machine that has it, or read anew. `at`: that machine; left out,
     * the one the chat went to from here.
     * @param {{ chat: string, transfer: string, at?: { id: string, name?: string }, ways?: Way[], ticket?: string, folder?: string, take?: string[], leave?: string[], branch?: string, way?: string }} o
     */
    async look({ chat, transfer, at, folder = "", take = [], leave = [], branch = "", way = "", ...by }) {
      if (!isTransfer(transfer)) throw refusal(400, "a move has an id of 32 hexadecimal digits");
      const had = held.get(transfer);
      if (isHere(String(chat))) throw refusal(409, "this chat is on this machine");
      const of = named(at) ?? away(String(chat))?.to;
      if (!of) throw refusal(400, "which machine has the chat?");
      if (had && (had.t.chat !== chat || had.t.of.id !== of.id)) throw refusal(409, "this transfer is another chat's, or another machine's");
      // A yes said before stands till that machine takes this: one that is under way it refuses to read anew.
      const t = { transfer, chat: String(chat), of: { id: of.id, name: of.name }, ways: [], ticket: "", at: Date.now(), folder: had?.t.folder ?? null, branch: String(branch || "").trim(), repo: had?.t.repo };
      const next = { ...t, ...(had && !by.ticket ? { ways: had.t.ways, ticket: had.t.ticket } : await wayTo(t, by)) };
      try {
        opens(next);
      } catch (/** @type {any} */ e) {
        throw refusal(409, String(e?.message || e));
      }
      const h = had ?? kept(next);
      h.t = next;
      held.set(transfer, h);
      save();
      try {
        const said = await press(h, { op: "begin", chat: h.t.chat, folder, take, leave, branch, way });
        h.t = { ...h.t, folder: null };
        save();
        holding(h);
        return said;
      } catch (e) {
        if (!had) drop(h);
        throw e;
      }
    },
    /** The person's yes to the sheet that has that print. @param {string} transfer @param {{ print: string, folder: string, summary?: boolean }} o  `folder`: where it says the project comes to stand */
    async go(transfer, { print, folder, summary = true }) {
      const h = heldOf(transfer);
      if (typeof folder !== "string" || !folder) throw refusal(400, "which folder?");
      const was = h.t.folder;
      h.t = { ...h.t, folder };
      save();
      holding(h);
      try {
        return await press(h, { op: "go", print, summary });
      } catch (/** @type {any} */ e) {
        // Refused, that yes was to nothing. Not answered, it may have been heard.
        if (e.extra?.code !== "AWAY") {
          h.t = { ...h.t, folder: was };
          save();
        }
        throw e;
      }
    },
    /** Tried again from where it stands. @param {string} transfer @param {{ ways?: Way[], ticket?: string }} [by] */
    async again(transfer, by = {}) {
      const h = heldOf(transfer);
      opens(h.t); // a newer move that was then refused may have ended its ticket here
      // A line that holds is left as it is, and what goes over it.
      const way = h.stop && !h.link ? null : await wayTo(h.t, by).catch(() => null);
      if (way) {
        h.stop?.abort(copyFailure("another line is held", "ENDED"));
        await h.ended;
        h.t = { ...h.t, ...way };
        save();
      }
      return press(h, { op: "again" }).finally(() => holding(h));
    },
    /** Taken back: the chat stays where it is. @param {string} transfer @param {{ ways?: Way[], ticket?: string }} [by] */
    async cancel(transfer, by = {}) {
      const h = heldOf(transfer);
      if (by.ticket) h.t = { ...h.t, ...(await wayTo(h.t, by)) };
      return press(h, { op: "cancel" }).finally(() => holding(h));
    },
    /** As Filament starts: every line held on; a sheet nobody answered is let go of there. */
    start() {
      try {
        for (const t of JSON.parse(whileHeldSync(() => readFileSync(file, "utf8"))).lines) held.set(t.transfer, kept(t));
      } catch (/** @type {any} */ e) {
        if (e?.code !== "ENOENT") log("error", `[move] ${file}, which names the chats asked for from other machines, cannot be read (${e?.message || e})`);
      }
      for (const h of held.values()) {
        holding(h);
        if (h.t.folder === null) press(h, { op: "cancel" }).catch((e) => log("info", `[move] a sheet nobody answered is still open on ${h.t.of.name} (${e?.message || e})`));
      }
    },
    async stop() {
      stopping = true;
      for (const h of held.values()) h.stop?.abort(copyFailure("Filament is stopping", "ENDED"));
      await Promise.all([...held.values()].map((h) => h.ended));
    },
  };
}

/** @param {number} ms @param {AbortSignal} signal */
const rest = (ms, signal) =>
  new Promise((/** @type {(v?: unknown) => void} */ done) => {
    if (signal.aborted) return done();
    const end = () => {
      clearTimeout(t);
      signal.removeEventListener("abort", end);
      done();
    };
    const t = setTimeout(end, ms);
    signal.addEventListener("abort", end, { once: true });
  });

/** @typedef {ReturnType<typeof createChatCalling>} ChatCalling */
