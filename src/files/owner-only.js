// @ts-check
// Folders and files only the person's own account may open, on the systems where a file says so by its mode. On Windows
// the profile folder Filament keeps its data in is theirs alone already.
import { chmodSync, existsSync, mkdirSync } from "node:fs";

/** A folder made with no access for another account, its missing parents too; one that stands keeps its own. @param {string} dir */
export const makeOwnerOnly = (dir) => void mkdirSync(dir, { recursive: true, mode: 0o700 });

/**
 * What stands at each path, closed to every other account: a folder to 0700, a file to 0600. One that is not there is
 * passed over, and so is one whose drive keeps no modes: nothing of Filament's waits on it.
 * @param {{ folders?: readonly string[], files?: readonly string[] }} what
 */
export function closeToOthers({ folders = [], files = [] }) {
  if (process.platform === "win32") return;
  for (const [paths, mode] of /** @type {const} */ ([[folders, 0o700], [files, 0o600]]))
    for (const p of paths)
      try {
        if (existsSync(p)) chmodSync(p, mode);
      } catch {}
}
