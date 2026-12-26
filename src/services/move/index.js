// @ts-check
// A project copied to another paired machine, or from it: this Filament's part in it, whichever side asked. The machine
// that asks drives the copy (`run`); the other opens a ticket for it and answers its calls (`answer`): the ones of the
// copy itself in the copy's own process (copiers.js), any other by what the rest of Filament gives (`steps`).
import { MOVE_WIRE, copyFailure, failureHead } from "../../core/move-wire.js";
import { createCopiers } from "./copiers.js";
import { createLines } from "./lines.js";
import { createTickets } from "./tickets.js";

/** The calls the copy's own process answers, by the side it holds (sides.js). */
const COPY_CALLS = Object.freeze({
  source: new Set(["scan", "summary", "amiss", "rows", "unit", "whole", "digest", "known"]),
  // A machine that holds a line has no part in the copy's process: what it asks is of the move, and its answers.
  line: new Set(),
  landing: new Set(["state", "rows", "clear", "borrow", "lacks", "held", "put", "whole", "finish", "digest"]),
});

/**
 * @typedef {(ticket: import("./tickets.js").Ticket, head: any, body: Uint8Array) => Promise<any>} Step  its answer's head; its bytes as `body`
 * @param {{ dataDir: string, devices: Pick<import("../devices.js").DeviceStore, "get" | "oneMachines" | "onRevoke" | "onGrant">, git?: (() => Promise<import("./scan.js").Git | null>) | null,
 *   steps?: { landing?: Record<string, Step>, source?: Record<string, Step>, line?: Record<string, Step> }, busy?: () => boolean, idleMs?: number, log?: (level: string, line: string) => void }} o
 *   `steps`: the calls of the rest of Filament, by this machine's side of the copy; `busy`: whether a chat works on this machine now
 */
export function createMoves({ dataDir, devices, git = null, steps = {}, busy = () => false, idleMs, log = () => {} }) {
  const lines = createLines();
  const copiers = createCopiers({ dataDir, git, busy, log, lines, ...(idleMs ? { idleMs } : {}) });
  const tickets = createTickets({ dataDir, devices, log });
  return {
    wire: MOVE_WIRE,
    copiers,
    tickets,
    lines,
    /**
     * One call of a copy another machine drives here, answered with a head and bytes; a failure is a head with its words.
     * One this Filament cannot take now — its process ended, Filament is stopping — is thrown, to be asked again.
     * @param {import("./tickets.js").Ticket} ticket @param {any} head @param {Uint8Array} body
     * @returns {Promise<{ head: any, body?: Uint8Array | null }>}
     */
    async answer(ticket, head, body) {
      try {
        const op = String(head.op);
        // Its copy over, nothing is begun under it any more: what ended it is said again, and what there may be left of it taken away.
        // One that opened says so, to a machine that lost its word of having given the chat as well.
        if (ticket.over && op !== ticket.over && op !== "cancel") throw ticket.over === "open" ? copyFailure("the chat is on this machine already", "OPEN") : copyFailure("this move ended here", "TICKET");
        if (COPY_CALLS[ticket.role].has(op)) {
          const out = await copiers.call(ticket.transfer, head, body);
          // Told in passing: the machine that drives the copy stands back for a chat at work here too.
          return busy() ? { ...out, head: { ...out.head, busy: true } } : out;
        }
        const own = steps[ticket.role] ?? {};
        if (Object.hasOwn(own, op)) {
          const { body: out = null, ...said } = (await own[op](ticket, head, body)) ?? {};
          return { head: said, body: out };
        }
        throw copyFailure("this Filament knows no such step of a copy: update it there", "BAD");
      } catch (/** @type {any} */ e) {
        if (e?.code === "ENDED") throw e;
        return { head: failureHead(e) };
      }
    },
    async stop() {
      tickets.stop();
      await copiers.stop();
    },
  };
}

/** @typedef {ReturnType<typeof createMoves>} Moves */
