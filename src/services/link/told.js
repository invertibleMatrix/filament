// @ts-check
// What one of the person's machines tells the others of where it is let in from anywhere (services/link/index.js), as
// each reads and keeps it (services/group/index.js).
import { printOf } from "../../core/x509.js";
import { isKey } from "../group/keys.js";
import { isSecret } from "./knock.js";
import { kindOfAddress } from "./router.js";

/** The port the door listens at on this machine, where none is set. */
export const LINK_PORT = 20348;

/** A name that may lead to a home: a host's, never an address. @param {unknown} v @returns {v is string} */
export const isHomeName = (v) => typeof v === "string" && v.length < 254 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(v);

/**
 * Its home's address and port from outside, a name that leads there as the address changes ("" for none), the key its door answers with and the secret it answers to (knock.js), none
 * ("", 0) where it has that off; and its own certificate's fingerprint.
 * @typedef {{ address: string, name: string, port: number, door: string, secret: string, print: string }} Told
 */

/** What another machine said of that, read; null for none. @param {any} v @returns {Told | null} */
export function readTold(v) {
  const print = printOf(String(v?.print ?? ""));
  if (print.length !== 95) return null;
  const [address, name] = [kindOfAddress(v.address) === "outside" ? String(v.address) : "", isHomeName(v.name) ? v.name : ""];
  const at = !!(address || name) && Number.isInteger(v.port) && v.port > 0 && v.port < 65536 && isKey(v.door) && isSecret(v.secret);
  return { address: at ? address : "", name: at ? name : "", port: at ? v.port : 0, door: at ? v.door : "", secret: at ? v.secret : "", print };
}
