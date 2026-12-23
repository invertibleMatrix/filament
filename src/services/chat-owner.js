// @ts-check
// Which machine a chat may be written on (Continue on another machine): exactly one, whatever breaks. A chat that goes to
// another machine is held here, then given: held, it is read alone here until the move ends or is cancelled; given, it is
// that machine's, and stays so here until a move brings it back. No clock ever ends either.
//
// The word is one small file per transfer, beside the archive and never in it, so neither a power cut nor an archive put
// back from a backup makes a chat that was given away writable here again; and a second one like it, for a file that
// cannot be read any more. One names every chat that goes — a lead and all its threads —, so all of them are given or
// none is. It is flushed before anything acts on it. A chat's newest
// transfer says how it stands: each handover counts one higher (`epoch`), on both machines.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { removeFileSync } from "../files/remove-tree.js";
import { replaceFileSync, whileHeldSync } from "../files/replace-file.js";

/** How a transfer stands on this machine: on its way out, gone, or come in. @typedef {"held" | "given" | "here"} Standing */
/**
 * @typedef {{ transfer: string, standing: Standing, epoch: number, chats: string[], other: { id: string, name: string }, at: number }} Owned
 *   `chats`: the lead first; `other`: the machine they go to, or came from; `at`: when it came to stand so
 */
/** Why a chat is not written here. @typedef {{ standing: "held" | "given", transfer: string, to: { id: string, name: string }, at: number }} Away */

const TRANSFER = /^[0-9a-f]{32}$/;
const FILE = /^([0-9a-f]{32})(\.like)?\.json$/;

/** What a write to a chat that is not this machine's is told, and how a client reads it: `held` ends, `given` does not. @param {Away} away */
export const awayRefusal = ({ standing, to, transfer }) => ({
  status: standing === "held" ? 409 : 410,
  error: standing === "held"
    ? `this chat is on its way to ${to.name}: nothing is written in it here until the move ends or is cancelled`
    : `this chat continues on ${to.name} now: here it is kept to read`,
  away: { standing, transfer, to },
});

/**
 * The same in words alone, or null where the chat is written here. `held`: only while it is on its way, for what may be
 * done with the copy a chat that is gone leaves to read.
 * @param {Pick<ChatOwners, "awayOf"> | null | undefined} owners @param {string} chat @param {{ held?: boolean }} [o]
 */
export const awayWhy = (owners, chat, { held = false } = {}) => {
  const away = owners?.awayOf(chat);
  return away && (!held || away.standing === "held") ? awayRefusal(away).error : null;
};

/** @param {any} o @param {string} transfer @returns {Owned} */
function read(o, transfer) {
  const whole = o?.transfer === transfer && ["held", "given", "here"].includes(o.standing) && Number.isSafeInteger(o.epoch) && o.epoch > 0 &&
    Array.isArray(o.chats) && o.chats.length > 0 && o.chats.every((/** @type {unknown} */ c) => typeof c === "string" && c);
  if (!whole) throw new Error("it does not say whose chats it names");
  return { transfer, standing: o.standing, epoch: o.epoch, chats: o.chats, other: { id: String(o.other?.id ?? ""), name: String(o.other?.name || "another machine") }, at: Number(o.at) || 0 };
}

/**
 * @param {{ dir: string, now?: () => number, log?: (level: string, msg: string) => void, onChange?: (chats: string[]) => void }} o
 *   `dir`: the records' folder, made as the first is written; `onChange`: told of the chats whose standing changed
 */
export function createChatOwners({ dir, now = Date.now, log = () => {}, onChange = () => {} }) {
  /** @type {Map<string, Owned>} */
  const transfers = new Map();
  /** Each chat's newest transfer. @type {Map<string, Owned>} */
  const newest = new Map();
  const index = () => {
    newest.clear();
    for (const o of transfers.values()) for (const c of o.chats) if (!(Number(newest.get(c)?.epoch) >= o.epoch)) newest.set(c, o);
  };

  let names = /** @type {string[]} */ ([]);
  try {
    names = readdirSync(dir);
  } catch (/** @type {any} */ e) {
    if (e?.code !== "ENOENT") throw e;
  }
  /** A transfer's word, and the one like it. @param {string} transfer */
  const filesOf = (transfer) => [join(dir, `${transfer}.json`), join(dir, `${transfer}.like.json`)];
  for (const transfer of new Set(names.flatMap((name) => FILE.exec(name)?.[1] ?? [])))
    for (const file of filesOf(transfer).filter((f) => existsSync(f))) {
      try {
        transfers.set(transfer, read(JSON.parse(whileHeldSync(() => readFileSync(file, "utf8"))), transfer));
        break;
      } catch (/** @type {any} */ e) {
        log("error", `chat-owner: ${file}, which says where chats that moved are written, cannot be read (${e?.message || e})`);
      }
    }
  index();

  /** @param {Owned} o */
  const keep = (o) => {
    mkdirSync(dir, { recursive: true });
    for (const at of filesOf(o.transfer)) {
      writeFileSync(`${at}.new`, `${JSON.stringify(o)}\n`, { flush: true });
      replaceFileSync(`${at}.new`, at);
    }
    transfers.set(o.transfer, o);
    index();
    onChange(o.chats);
    return o;
  };
  /** @param {string} chat @returns {Away | null} */
  const awayOf = (chat) => {
    const o = newest.get(String(chat));
    return !o || o.standing === "here" ? null : { standing: o.standing, transfer: o.transfer, to: o.other, at: o.at };
  };

  return {
    /** Why a chat is not written here, or null where it is. @param {string} chat */
    awayOf,
    /** The transfer as it stands here. @param {string} transfer @returns {Owned | null} */
    get: (transfer) => transfers.get(transfer) ?? null,
    /** Every transfer that stands here, the newest of a chat or not. @returns {Owned[]} */
    all: () => [...transfers.values()],
    /** Whether a transfer says how any of its chats stands: none newer took all of them on. @param {string} transfer */
    stands: (transfer) => transfers.get(transfer)?.chats.some((c) => newest.get(c)?.transfer === transfer) === true,
    /** The chat's handovers so far. @param {string} chat */
    epochOf: (chat) => newest.get(String(chat))?.epoch ?? 0,

    /**
     * The chats held for a transfer: read alone here from now on. Asked again by the same transfer, it stands as it
     * does. Throws where one of them is another transfer's.
     * @param {{ transfer: string, chats: readonly string[], to: { id: string, name: string } }} o @returns {Owned}
     */
    hold({ transfer, chats, to }) {
      if (!TRANSFER.test(transfer) || !chats.length) throw new Error("chat-owner: a transfer names itself and its chats");
      const known = transfers.get(transfer);
      if (known) return known;
      for (const c of chats) {
        const away = awayOf(c);
        if (away) throw Object.assign(new Error(awayRefusal(away).error), awayRefusal(away));
      }
      const epoch = 1 + Math.max(...chats.map((c) => newest.get(c)?.epoch ?? 0));
      return keep({ transfer, standing: "held", epoch, chats: [...chats], other: { ...to }, at: now() });
    },
    /**
     * A transfer that was held let go of: its chats are written here again. One given stays given.
     * @param {string} transfer @returns {boolean}  whether none of it is held here now
     */
    free(transfer) {
      const o = transfers.get(transfer);
      if (!o) return true;
      if (o.standing !== "held") return false;
      for (const file of filesOf(transfer)) if (existsSync(file)) removeFileSync(file);
      transfers.delete(transfer);
      index();
      onChange(o.chats);
      return true;
    },
    /** The decision: the transfer's chats are the other machine's, for good. On the disk as this answers. @param {string} transfer @returns {Owned} */
    give(transfer) {
      const o = transfers.get(transfer);
      if (!o || o.standing === "here") throw new Error("chat-owner: no chats are held here for this transfer");
      return o.standing === "given" ? o : keep({ ...o, standing: "given", at: now() });
    },
    /**
     * The chats a transfer brought here are written here from now on, whatever an earlier one said of them.
     * @param {{ transfer: string, epoch: number, chats: readonly string[], from: { id: string, name: string } }} o @returns {Owned}
     */
    take({ transfer, epoch, chats, from }) {
      const known = transfers.get(transfer);
      if (known) return known;
      for (const c of chats) if ((newest.get(c)?.epoch ?? 0) >= epoch) throw new Error("chat-owner: a chat it brings has gone further since");
      return keep({ transfer, standing: "here", epoch, chats: [...chats], other: { ...from }, at: now() });
    },
  };
}

/** @typedef {ReturnType<typeof createChatOwners>} ChatOwners */
