// @ts-check
// The event reader observes the same pauses as the chat. It never receives a run's
// frames, a question's text, or a flow's boxes.
import { eventAudience, flowEvent, inputEvent, turnEvent } from "../../core/mcp-events.js";
import { webhookPost } from "../../adapters/tools/mcp-webhook.js";
import { createEventJournal } from "../../services/mcp-event-journal.js";
import { createEventWebhooks } from "../../services/mcp-event-webhooks.js";
import { PAUSE_KINDS } from "../agent/turn.js";

/** @typedef {import("../../services/memory/index.js").MemoryService} Memory */
/** @typedef {import("../../services/session-turns.js").SessionTurns} Turns */
/** @typedef {import("../../services/records.js").UsageStore} Usage */
/** @typedef {(reason: "change" | "revoke" | "shutdown") => void} Reader */

/**
 * @param {string} chainId @param {Memory} memory @param {Turns | undefined} sessionTurns
 * @param {Usage | undefined} usage
 */
export function waitingPause(chainId, memory, sessionTurns, usage) {
  const chain = memory.archive?.chainHead(chainId);
  if (!chain?.native) return null;
  const p = memory.archive?.metaOf(chainId, ["paused"])?.paused;
  if (!p?.requestId || !PAUSE_KINDS.includes(p.kind) || (Number(p.expires) > 0 && Number(p.expires) <= Date.now())) return null;
  if (Number(sessionTurns?.holder(chain.key)?.since) > (Number(p.at) || 0)) return null;
  if (p.answeredBy && usage?.byId?.get(String(p.answeredBy))?.status === "pending") return null;
  return p;
}

/**
 * @param {{ file: string, events: import("../../core/ports.js").EventBus, memory: Memory,
 *   sessionTurns: Turns, usage: Usage, quiet: (id: string) => boolean,
 *   watchLapse: (id: string) => unknown, log: (level: string, msg: string) => void }} options
 */
export function createChatEvents({ file, events, memory, sessionTurns, usage, quiet, watchLapse, log }) {
  /** One wake per reader, with all pending occurrences still in the journal.
   * @type {Map<string, Set<Reader>>} */
  const readers = new Map();
  const journal = createEventJournal({
    file, log, empty: stop,
    projectAllowed: (id) => memory.archive?.eventProject(id) === true,
    changed(id, reason) {
      webhooks.change(id, reason);
      for (const wake of readers.get(id) || []) observe(() => wake(reason));
    },
    audience: (id) => memory.archive ? eventAudience(id, memory.archive, quiet) : null,
  });
  const webhooks = createEventWebhooks({ read: journal.read, post: webhookPost() });
  /** Native pauses persist between turns. Only hold the same opaque reference the journal stores.
   * @type {Map<string, { id: string, replying: boolean }>} */
  const pauses = new Map();
  /** @type {(() => void)[]} */
  const stops = [];

  /** @param {() => void} fn */
  function observe(fn) {
    try { fn(); } catch {
      log("warn", "Could not record a chat event. The chat continues.");
    }
  }

  /** @param {string} chatId */
  function pending(chatId) {
    const p = waitingPause(chatId, memory, sessionTurns, usage);
    return p ? inputEvent(chatId, { id: "pause." + p.requestId, open: true }) : null;
  }

  /** @param {string} chatId @param {string} inputId @param {"live" | "replying" | "recover"} mode */
  function resolve(chatId, inputId, mode) {
    journal.capture({ name: "input.resolved", data: { chatId, inputId } }, mode);
  }

  /** @param {string} chatId @param {boolean} [taking] */
  function refresh(chatId, taking = false) {
    const next = pending(chatId);
    const before = pauses.get(chatId);
    if (!before?.replying && before?.id === next?.data.inputId) return !!next;
    if (before && !next && taking) {
      if (!before.replying) resolve(chatId, before.id, "replying");
      before.replying = true;
      return false;
    }
    if (before && before.id !== next?.data.inputId) {
      resolve(chatId, before.id, before.replying ? "recover" : "live");
      pauses.delete(chatId);
    }
    if (next) {
      journal.capture(next, before?.id === next.data.inputId ? "recover" : "live");
      pauses.set(chatId, { id: next.data.inputId, replying: false });
    }
    return !!next;
  }

  function listen() {
    if (stops.length) return;
    stops.push(events.subscribe("turns", (e) => {
      if (!e?.chainId) return;
      if (e.type === "ask") observe(() => journal.capture(inputEvent(e.chainId, e)));
      if (e.type === "flow") observe(() => journal.capture(flowEvent(e.chainId, e)));
      if (e.type === "turn" && (pauses.has(e.chainId) || !e.holder)) observe(() => refresh(e.chainId, !!e.holder));
    }));
    stops.push(events.subscribe("compactions", (e) => {
      if (e?.chainId && (e.type === "question-over" || e.type === "rewind")) observe(() => refresh(e.chainId));
    }));
  }

  function stop() {
    for (const off of stops.splice(0)) off();
    pauses.clear();
  }

  /** @type {ReturnType<typeof journal.interrupted>} */
  let interrupted = [];
  try {
    if (journal.list().length) {
      interrupted = journal.interrupted();
      listen();
    }
  } catch {
    journal.close();
    log("warn", "Could not restore MCP event readers. Event access is disabled until restart.");
  }
  return {
    webhooks,
    list: journal.list,
    prepare: journal.prepare,
    /** @param {string} id */
    activate(id) {
      const grant = journal.activate(id);
      if (grant) listen();
      return grant;
    },
    read: journal.read,
    authenticate: journal.authenticate,
    /** @param {string} id @param {Reader} wake */
    follow(id, wake) {
      const group = readers.get(id) || new Set();
      readers.set(id, group);
      group.add(wake);
      return () => {
        group.delete(wake);
        if (!group.size) readers.delete(id);
      };
    },
    /** @param {Parameters<typeof journal.issue>[0]} selection */
    issue(selection) {
      const result = journal.issue(selection);
      listen();
      return result;
    },
    /** @param {string} id */
    revoke(id) {
      const ok = journal.revoke(id);
      if (!journal.list().length) stop();
      return ok;
    },
    /** @param {string} chatId @param {Parameters<typeof turnEvent>[1]} turn */
    turnEnded(chatId, turn) {
      if (!stops.length) return;
      observe(() => {
        if (!refresh(chatId)) journal.capture(turnEvent(chatId, turn));
      });
    },
    /** Called after the flow runner settles the previous process's running boxes.
     * @param {(chatId: string, id: string) => {state: string} | null} flowOf */
    recover(flowOf) {
      for (const { chatId, source, state } of interrupted.splice(0)) observe(() => {
        if (state === "open" || state === "replying") {
          const next = pending(chatId);
          if (next?.data.inputId !== source) return resolve(chatId, source, "recover");
          if (state === "replying") journal.capture(next, "recover");
          pauses.set(chatId, { id: source, replying: false });
          watchLapse(chatId);
        } else {
          const flow = flowOf(chatId, source);
          if (flow?.state === "cut") journal.capture(flowEvent(chatId, { id: source, state: flow.state }), "recover");
        }
      });
    },
    close() {
      stop();
      webhooks.close();
      for (const group of readers.values()) for (const wake of group) observe(() => wake("shutdown"));
      readers.clear();
      journal.close();
    },
  };
}
