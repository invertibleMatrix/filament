// @ts-check
// The other machines this computer's desktop app keeps, from its machines file: the app's to write, read alone here.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { deskMachinesOf } from "../../core/desk-hidden.js";

/** @param {string} dataDir */
export const appMachinesFile = (dataDir) => join(dataDir, "desktop", "machines.json");

/** None where the app keeps no file: it never ran here, or drives no other machine. One that does not read throws. @param {string} dataDir */
export function appMachinesOf(dataDir) {
  const file = appMachinesFile(dataDir);
  return existsSync(file) ? deskMachinesOf(JSON.parse(readFileSync(file, "utf8"))) : [];
}
