// @ts-check
// The tickets of the copies another machine drives here: a paired device with full access (devices.js `fullAccess`) opens
// one for one transfer (http/admin/move.js), and the calls of that copy alone are let in with it, for as long as the
// device is paired so. Kept by hash in `<dataDir>/moves/tickets.json`, so a copy goes on after a restart here; one not
// used for a month goes. Its copy over, it is taken for the step that ended it alone: that answer may have been lost, and
// the machine that asks for it again may have been off for days.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { TICKET_PREFIX, copyFailure, isTransfer } from "../../core/move-wire.js";
import { fullAccess } from "../devices.js";
import { replaceFileSync } from "../../files/replace-file.js";
import { MOVES_DIR } from "./copiers.js";

/** How long a ticket is kept with nothing asked under it. */
export const TICKET_DAYS = 30;
/** How many of a transfer's secrets are taken: the newest ones. */
const SECRETS = 4;
const DAY_MS = 86_400_000;
/** How often a ticket's use is written down. */
const USED_MS = 3600_000;

/**
 * @typedef {"landing" | "source" | "line"} Role
 * @typedef {{ transfer: string, role: Role, device: string, from: { id: string, name: string }, hashes: string[], at: number, usedAt: number, over?: string }} Ticket
 *   `role`: this machine's side of the copy, or `line` where the other one asks for a chat of this machine's and holds the
 *   line its copy is driven over (lines.js); `from`: that machine, as it named itself; `device`: "" where the person here
 *   asked for the copy, and its calls come over the line this machine holds; `over`: the step its copy ended with, the one it is still taken for (index.js `answer`)
 */

/**
 * @param {{ dataDir: string, devices: Pick<import("../devices.js").DeviceStore, "get" | "onRevoke" | "onGrant">, now?: () => number, log?: (level: string, line: string) => void }} o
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
  const ended = (/** @type {Ticket} */ t) => now() - t.usedAt > TICKET_DAYS * DAY_MS || !alive(t.device);
  const sweep = () => {
    let gone = false;
    for (const t of tickets.values()) if (ended(t)) gone = tickets.delete(t.transfer);
    if (gone) save();
  };
  /** Whether the device a ticket was opened by is still paired, with full access. @param {string} id */
  const alive = (id) => id === "" || fullAccess(devices, id);
  /** The person's device a device is: a machine's agents' is the full one's that made it. @param {string} id */
  const ownerOf = (id) => devices.get(id)?.of ?? id;
  const unhear = [devices.onRevoke(() => sweep()), devices.onGrant(() => sweep())];
  sweep();

  return {
    /**
     * A ticket for a transfer, its secret said once. Asked again by the same device, the ones before are taken still:
     * what is under way with one is not cut off by a page that opens another. Another device's is refused. @param {{ transfer: string, role: Role, device: string, from: { id: string, name: string } }} o
     */
    mint({ transfer, role, device, from }) {
      if (!isTransfer(transfer)) throw copyFailure("a transfer's id is 32 hexadecimal digits", "BAD");
      if (!["landing", "source", "line"].includes(role)) throw copyFailure("role is landing, source or line", "BAD");
      sweep();
      const had = tickets.get(transfer);
      if (had && (ownerOf(had.device) !== ownerOf(device) || had.role !== role)) throw copyFailure("this transfer is another's", "TAKEN");
      const secret = `${TICKET_PREFIX}${randomBytes(32).toString("base64url")}`;
      tickets.set(transfer, { transfer, role, device, from, hashes: [...(had?.hashes ?? []), hashOf(secret)].slice(-SECRETS), at: had?.at ?? now(), usedAt: now() });
      save();
      return secret;
    },
    /** The ticket a secret opens for this transfer; null for any other. @param {string} secret @param {string} transfer @returns {Ticket | null} */
    open(secret, transfer) {
      const t = tickets.get(transfer);
      if (!t || !secret.startsWith(TICKET_PREFIX) || !t.hashes.some((h) => timingSafeEqual(Buffer.from(hashOf(secret)), Buffer.from(h)))) return null;
      if (ended(t)) return sweep(), null;
      if (now() - t.usedAt > USED_MS) {
        t.usedAt = now();
        save();
      }
      return t;
    },
    /** A transfer's copy is over: `step`, what ended it. @param {string} transfer @param {string} step */
    end(transfer, step) {
      const t = tickets.get(transfer);
      if (!t || t.over) return;
      t.over = step;
      save();
    },
    /** @param {string} transfer */
    get: (transfer) => tickets.get(transfer) ?? null,
    stop: () => unhear.forEach((off) => off()),
  };
}

/** @typedef {ReturnType<typeof createTickets>} Tickets */
