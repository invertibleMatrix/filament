// @ts-check
// The person's key (one group of machines, 12-25): what signs that a machine is the person's, and opens a window on one
// of them. The app keeps it, sealed by the system for this app (Electron's safeStorage: the Mac's keychain, Windows' data
// protection), and hands it to the Filament it starts over that process's port (src/services/group/person-port.js), which
// holds it in memory alone: no program that reads Filament's data folder finds it in clear. Where the system seals
// nothing for an app, none is kept here, and Filament keeps its own beside its machine's (services/group `filePerson`).
// Plain Node: what seals is handed in (NA-D13).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { makeKey, publicOf } from "../../src/services/group/keys.js";

/** Its file's name, under `<dataDir>/desktop/`. */
export const PERSON_KEY_FILE = "person-key";

/**
 * @param {{ file: string, seals: () => { encryptString: (text: string) => Buffer, decryptString: (sealed: Buffer) => string } | null, log?: (line: string) => void, now?: () => number }} o
 *   `seals`: the system's seal, or null where it has none for this app
 */
export function createPersonKey({ file, seals, log = () => {}, now = Date.now }) {
  let kept = "";
  /** @param {NonNullable<ReturnType<typeof seals>>} seal */
  const make = (seal) => {
    const key = makeKey().private;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, seal.encryptString(key), { mode: 0o600, flush: true });
    renameSync(`${file}.tmp`, file);
    return key;
  };
  /** @param {() => string} get */
  const orNone = (get) => {
    try {
      return (kept = get());
    } catch (/** @type {any} */ e) {
      log(`person's key: none kept (${e?.message || e})`);
      return (kept = "");
    }
  };
  return {
    /** The key, made the first time; "" where none can be kept. */
    key: () =>
      kept ||
      orNone(() => {
        const seal = seals();
        if (!seal) throw new Error("this system seals nothing for an app");
        /** @type {Buffer} */
        let sealed;
        try {
          sealed = readFileSync(file);
        } catch (/** @type {any} */ e) {
          if (e?.code === "ENOENT") return make(seal);
          throw e;
        }
        try {
          const key = seal.decryptString(sealed);
          if (publicOf(key)) return key;
        } catch {}
        // One this computer opens no more — the folder came from another, the system's seal is a new one —: set aside.
        renameSync(file, `${file}.unread-${now()}`);
        log("person's key: the one kept does not open here; another is made, and your other machines know it once this one is added again");
        return make(seal);
      }),
    /** Another in its place: the one kept speaks for a machine since removed. */
    another: () =>
      orNone(() => {
        const seal = seals();
        if (!seal) throw new Error("this system seals nothing for an app");
        return make(seal);
      }),
  };
}
