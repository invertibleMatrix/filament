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
  let fresh = false;
  /** @param {NonNullable<ReturnType<typeof seals>>} seal */
  const make = (seal) => {
    const key = makeKey().private;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, seal.encryptString(key), { mode: 0o600, flush: true });
    renameSync(`${file}.tmp`, file);
    fresh = true;
    return key;
  };
  /** What the app hands Filament (person-port.js): `fresh`, that the key was made since the app started. @typedef {{ personKey: string, fresh: boolean }} Handed */
  /** @param {(seal: NonNullable<ReturnType<typeof seals>>) => string} get @returns {Handed} */
  const handed = (get) => {
    try {
      const seal = seals();
      if (!seal) throw new Error("this system seals nothing for an app");
      kept = get(seal);
    } catch (/** @type {any} */ e) {
      log(`person's key: none kept (${e?.message || e})`);
      kept = "";
    }
    return { personKey: kept, fresh: !!kept && fresh };
  };
  return {
    /** The key, made the first time; "" where none can be kept. */
    key: () =>
      handed((seal) => {
        if (kept) return kept;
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
        log("person's key: the one kept does not open here; another is made, and your other machines know it once one of them is added here again");
        return make(seal);
      }),
    /** Another in its place: the one kept speaks for this machine no more. */
    another: () => handed(make),
  };
}
