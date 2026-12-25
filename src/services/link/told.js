// @ts-check
// What one of the person's machines tells the others of where it is let in from anywhere (services/link/index.js), as
// each reads and keeps it (services/group/index.js).
import { printOf } from "../../core/x509.js";
import { isKey } from "../group/keys.js";
import { isSecret } from "./knock.js";
import { kindOfAddress } from "./router.js";

/** The port the door listens at on this machine, where none is set. */
export const LINK_PORT = 20348;

/**
 * Its home's address and port from outside, the key its door answers with and the secret it answers to (knock.js), none
 * ("", 0) where it has that off; and its own certificate's fingerprint.
 * @typedef {{ address: string, port: number, door: string, secret: string, print: string }} Told
 */

/** What another machine said of that, read; null for none. @param {any} v @returns {Told | null} */
export function readTold(v) {
  const print = printOf(String(v?.print ?? ""));
  if (print.length !== 95) return null;
  const at = kindOfAddress(v.address) === "outside" && Number.isInteger(v.port) && v.port > 0 && v.port < 65536 && isKey(v.door) && isSecret(v.secret);
  return { address: at ? String(v.address) : "", port: at ? v.port : 0, door: at ? v.door : "", secret: at ? v.secret : "", print };
}
