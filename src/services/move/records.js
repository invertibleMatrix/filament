// @ts-check
// How a move of a chat stands on this machine, kept in the transfer's own folder beside its copy's journal
// (`<dataDir>/moves/<transfer>/handover.json`): written, and on the disk, before what it says is acted on, so a start
// after any stop goes on from it. Whose the chats are is never its to say: that is chat-owner.js's record.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isTransfer } from "../../core/move-wire.js";
import { replaceFileSync, whileHeldSync } from "../../files/replace-file.js";
import { MOVES_DIR } from "./copiers.js";

const KEPT = "handover.json";

/**
 * @template {{ role: "here" | "there" | "back" }} R
 * @param {{ dataDir: string, role: R["role"], log?: (level: string, line: string) => void }} o  `role`: `here` where the
 *   chat goes from, `there` where it comes, `back` for changes brought back (app/bring-back.js): each reads its own alone
 */
export function createMoveRecords({ dataDir, role, log = () => {} }) {
  const root = join(dataDir, MOVES_DIR);
  const fileOf = (/** @type {string} */ transfer) => join(root, transfer, KEPT);
  /** @param {string} transfer @returns {R | null} */
  const read = (transfer) => {
    if (!isTransfer(transfer) || !existsSync(fileOf(transfer))) return null;
    try {
      const r = JSON.parse(whileHeldSync(() => readFileSync(fileOf(transfer), "utf8")));
      return r?.role === role ? r : null;
    } catch (/** @type {any} */ e) {
      log("error", `[move] ${fileOf(transfer)}, which says how a chat's move stands, cannot be read (${e?.message || e})`);
      return null;
    }
  };
  return {
    read,
    /** Whether a word on it is kept here, whichever side's, readable or not. @param {string} transfer */
    has: (transfer) => isTransfer(transfer) && existsSync(fileOf(transfer)),
    /** @param {string} transfer @param {R} record @returns {R} */
    write(transfer, record) {
      if (!isTransfer(transfer)) throw new Error("no such transfer");
      const file = fileOf(transfer);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(record), { mode: 0o600, flush: true });
      replaceFileSync(`${file}.tmp`, file);
      return record;
    },
    /** Every transfer with a folder here, whatever is in it. @returns {string[]} */
    transfers: () => (existsSync(root) ? readdirSync(root).filter(isTransfer) : []),
  };
}
