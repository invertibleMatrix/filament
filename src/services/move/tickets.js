// @ts-check
// The tickets of the copies another machine drives here: a paired device with full access opens one for one transfer
// (http/admin/move.js), and the calls of that copy alone are let in with it, for as long as the device is paired. Kept by
// hash in `<dataDir>/moves/tickets.json`, so a copy goes on after a restart here; one not used for a month goes.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { TICKET_PREFIX, copyFailure, isTransfer } from "../../core/move-wire.js";
import { replaceFileSync } from "../../files/replace-file.js";
import { MOVES_DIR } from "./copiers.js";

/** How long a ticket is kept with nothing asked under it. */
export const TICKET_DAYS = 30;
const DAY_MS = 86_400_000;
/** How often a ticket's use is written down. */
const USED_MS = 3600_000;

/**
 * @typedef {{ transfer: string, role: "landing" | "source", device: string, from: { id: string, name: string }, hash: string, at: number, usedAt: number }} Ticket
 *   `role`: this machine's side of the copy; `from`: the machine that drives it, as it named itself
 */

/**
 * @param {{ dataDir: string, devices: Pick<import("../devices.js").DeviceStore, "get" | "onRevoke">, now?: () => number, log?: (level: string, line: string) => void }} o
 */
export function createTickets({ dataDir, devices, now = Date.now, log = () => {} }) {
  const file = join(dataDir, MOVES_DIR, "tickets.json");
  const hashOf = (/** @type {string} */ s) => createHash("sha256").update(s).digest("hex");
  /** @type {Map<string, Ticket>} */
  const tickets = new Map();
  try {
    for (const t of JSON.parse(readFileSync(file, "utf8")).tickets) tickets.set(t.transfer, t);
  } catch (/** @type {any} */ e) {
    if (e?.code !== "ENOENT") log("warn", `[move] the copies' tickets could not be read (${e?.message || e}): a copy under way asks for a new one`);
  }
  const save = () => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, tickets: [...tickets.values()] }), { mode: 0o600, flush: true });
    replaceFileSync(`${file}.tmp`, file);
  };
  const sweep = () => {
    let gone = false;
    for (const t of tickets.values()) if (now() - t.usedAt > TICKET_DAYS * DAY_MS || !alive(t.device)) gone = tickets.delete(t.transfer);
    if (gone) save();
  };
  /** Whether the device a ticket was opened by is still paired, with full access. @param {string} id */
  const alive = (id) => {
    const d = devices.get(id);
    return !!d && d.revokedAt == null && d.scope === "full";
  };
  const unhear = devices.onRevoke(() => sweep());
  sweep();

  return {
    /**
     * A ticket for a transfer, its secret said once. Asked again by the same device, a new one takes its place; another
     * device's is refused. @param {{ transfer: string, role: "landing" | "source", device: string, from: { id: string, name: string } }} o
     */
    mint({ transfer, role, device, from }) {
      if (!isTransfer(transfer)) throw copyFailure("a transfer's id is 32 hexadecimal digits", "BAD");
      if (role !== "landing" && role !== "source") throw copyFailure("role is landing or source", "BAD");
      sweep();
      const had = tickets.get(transfer);
      if (had && (had.device !== device || had.role !== role)) throw copyFailure("this transfer is another's", "TAKEN");
      const secret = `${TICKET_PREFIX}${randomBytes(32).toString("base64url")}`;
      tickets.set(transfer, { transfer, role, device, from, hash: hashOf(secret), at: had?.at ?? now(), usedAt: now() });
      save();
      return secret;
    },
    /** The ticket a secret opens for this transfer; null for any other. @param {string} secret @param {string} transfer @returns {Ticket | null} */
    open(secret, transfer) {
      const t = tickets.get(transfer);
      if (!t || !secret.startsWith(TICKET_PREFIX) || !timingSafeEqual(Buffer.from(hashOf(secret)), Buffer.from(t.hash))) return null;
      if (!alive(t.device)) return sweep(), null;
      if (now() - t.usedAt > USED_MS) {
        t.usedAt = now();
        save();
      }
      return t;
    },
    get: (/** @type {string} */ transfer) => tickets.get(transfer) ?? null,
    drop(/** @type {string} */ transfer) {
      if (tickets.delete(transfer)) save();
    },
    stop: unhear,
  };
}
