// @ts-check
// A result handed on to a main chat's agent by something that worked beside it — a flow's end message (HarnessV4_Flow_Plan
// F2): into the turn running there — its inbox, as a sub-agent's report goes, where it reads Filament's
// (HarnessV4_Envelopes_Plan EN4), else a note — or a turn of Filament's own; held until the chat is free where neither
// can take it now, then sent one turn each as the chat's turns let go of it. A result handed into a turn that ends
// before it reads it comes back here, and waits for the chat to be free. Whoever handed it hears where it went once it
// settles (`sent`).
import { archivedSaid } from "./sessions/service.js";

/** How long a chat whose turn just ended waits before a result is sent: that turn lets go of it first. */
export const RESULT_SETTLE_MS = 300;

/** @param {number} status @param {string} message */
const refused = (status, message) => Object.assign(new Error(message), { status });

/**
 * How a result reaches the main chat (app/space-sync.js's `SyncReach`): whether a turn holds it, a turn of Filament's
 * own with the result, and the result into its running turn.
 * @typedef {{ busy: (chain: string) => boolean, post: (chain: string, text: string) => Promise<{ status: number, body: any }>,
 *   steer: (chain: string, text: string) => { ok: boolean, error?: string } }} ResultReach
 * @typedef {"steered" | "sent" | "waits" | "envelope"} Delivered  where a result went: into the running turn as a note,
 *   or whole where it reads Filament's inbox and its session takes results whole (`steered`); as a turn of Filament's own
 *   (`sent`); held for the turn's end (`waits`); into the running turn's inbox, sealed while its agent works (`envelope`)
 * @typedef {{ description: string, sender: string, subject: string, via?: "team" | "flow" }} EnvelopeWords  how a result's
 *   envelope names it, and whose it is, which the page's card opens (EN5)
 * @typedef {{ id: string, text: string, envelope?: EnvelopeWords, auto?: boolean, sent: (how: "sent" | null, why?: string) => void,
 *   back?: () => void }} Result  one result for a main chat: `sent`, where it went once it settles after waiting — a turn
 *   of its own, or refused with why; `back`, it was handed into a turn that ended before it read it, and waits now;
 *   `auto`, no press of the person's sends it: no turn of its own in an archived chat (`send`)
 */

/**
 * @param {{ sessions: any, registry: () => any, reach: ResultReach, log?: (level: string, msg: string) => void, settleMs?: number }} o
 *   `sessions`: the sessions service (its `notByItself`); `registry`: the sub-agents' registry (its `hand`, a result
 *   into a running turn's inbox)
 */
export function createResultDelivery({ sessions, registry, reach, log = () => {}, settleMs = RESULT_SETTLE_MS }) {
  /** The results waiting for their main chat's turn to end, by main chat, oldest first. @type {Map<string, Result[]>} */
  const waiting = new Map();
  /** The main chats a waiting result is being sent to now. @type {Set<string>} */
  const sending = new Set();
  /**
   * The main chats asked to send while one was being sent — a let-go among them: that send may meet the turn that let
   * go, so the results that wait are tried once more after it. @type {Set<string>}
   */
  const askedMeanwhile = new Set();
  /** The results that go now as turns of their own, each with its main chat, until the chat's route answers. @type {Map<Result, string>} */
  const posting = new Map();
  /** Filament stopped: no waiting result goes. */
  let closed = false;

  /**
   * One result to its main chat: into its running turn, else a turn of its own, else held for the chat to be free.
   * @param {string} main @param {Result} d @returns {Promise<Delivered>}
   */
  async function deliver(main, d) {
    if (reach.busy(main)) {
      const back = () => {
        park(main, d);
        d.back?.();
        log("info", `results: ${main}'s turn ended before it read ${d.id}; it goes as a turn of its own once the chat is free`);
      };
      const handed = d.envelope ? registry()?.hand?.(main, { ...d.envelope, id: d.id, text: d.text, back }) : null;
      if (handed?.ok) return handed.sealed ? "envelope" : "steered";
      if (reach.steer(main, d.text).ok) return "steered";
      park(main, d);
      return "waits";
    }
    if ((await send(main, d)) === "wait") {
      park(main, d);
      return "waits";
    }
    return "sent";
  }

  /**
   * One result as a turn of its own. → "done" once it went; "wait" while a turn or a question holds the chat; a
   * refusal for good is thrown, in the route's words. One no press sends (`auto`) starts no turn in a chat the person
   * archived, or one of a project they archived (s-itself, 11-12: sessions/service.js `notByItself`).
   * @param {string} main @param {Result} d @returns {Promise<"done" | "wait">}
   */
  async function send(main, d) {
    const alone = d.auto ? sessions.notByItself?.(main) : null;
    if (alone) throw refused(409, `the result could not reach the main agent: ${archivedSaid(alone)}, and Filament starts no turn in it by itself`);
    posting.set(d, main);
    const r = await Promise.resolve(reach.post(main, d.text)).finally(() => posting.delete(d));
    if (r.status >= 200 && r.status < 300) return "done";
    if (r.status === 409 && (r.body?.beside === "asking" || r.body?.holder)) return "wait";
    throw refused(r.status >= 400 && r.status < 500 ? r.status : 502, `the result could not reach the main agent: ${String(r.body?.error || `HTTP ${r.status}`)}`);
  }

  /** @param {string} main @param {Result} d */
  function park(main, d) {
    const list = (waiting.get(main) || []).filter((w) => w.id !== d.id);
    waiting.set(main, [...list, d]);
    if (!reach.busy(main)) void flush(main, 0);
  }

  /**
   * The results waiting for a main chat go, one turn each, once its turn has let go of it; one still held waits for the
   * next end. The next one waits for the turn this one started to end.
   * @param {string} main @param {number} settle
   */
  async function flush(main, settle) {
    if (closed || !waiting.get(main)?.length) return;
    if (sending.has(main)) {
      askedMeanwhile.add(main);
      return;
    }
    sending.add(main);
    try {
      if (settle) await new Promise((r) => setTimeout(r, settle).unref?.());
      const d = waiting.get(main)?.[0];
      if (closed || !d || reach.busy(main)) return;
      try {
        if ((await send(main, d)) === "wait") return;
        d.sent("sent");
      } catch (/** @type {any} */ e) {
        d.sent(null, String(e?.message || e));
        log("warn", `results: ${d.id} for ${main} was refused (${e?.message || e}); where it came from offers to send it again`);
      }
      waiting.set(main, (waiting.get(main) || []).filter((w) => w !== d));
    } catch (/** @type {any} */ e) {
      // A flush runs on its own, after a turn or a park, with no one to answer: what fails is logged, and the result
      // stays for the chat's next end.
      log("warn", `results: those waiting for ${main} could not go (${e?.message || e})`);
    } finally {
      sending.delete(main);
      if (askedMeanwhile.delete(main)) void flush(main, settleMs);
    }
  }

  return {
    deliver: (/** @type {string} */ main, /** @type {Result} */ d) => deliver(String(main || ""), d),
    /** How many results wait for a main chat's turn to end: each reaches its agent by itself (sessions/stretch.js). @param {string} mainId */
    owing: (mainId) => (waiting.get(String(mainId || "")) || []).length,
    /** The main chats a result goes to now, or in a moment. */
    going: () => [...new Set([...sending, ...posting.values()])],
    /** Whether a result waits for a main chat. @param {string} mainId @param {string} id */
    holds: (mainId, id) => (waiting.get(String(mainId || "")) || []).some((w) => w.id === id),
    /** A chat's turn ended (the turn lock let go of it): the results waiting for it go. @param {string} chainId */
    released(chainId) {
      if (waiting.get(chainId)?.length) void flush(chainId, settleMs);
    },
    /** A main chat goes: what waits for it goes with it. @param {string} mainId */
    drop(mainId) {
      waiting.delete(String(mainId || ""));
    },
    /** Filament stops: no waiting result goes. */
    close() {
      closed = true;
      waiting.clear();
    },
  };
}

/** @typedef {ReturnType<typeof createResultDelivery>} ResultDelivery */
