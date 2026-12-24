// @ts-check
// One file or link moved, taken away or made sure of on this machine's disk, as what changed on another machine is put
// in a project here (put-in-place.js). Whatever cuts a step short, one whole version of a file stands.
import * as fs from "node:fs";
import { basename, dirname, join } from "node:path";
import { foldedPath } from "../../core/move-wire.js";
import { removeEmptyDirSync } from "../../files/remove-tree.js";

/** What says that a file may not be written or taken away as it is. @param {any} e */
const refused = (e) => e?.code === "EPERM" || e?.code === "EACCES";

/** A folder taken away where nothing is in it: whether it was. @param {string} at */
export function emptied(at) {
  try {
    removeEmptyDirSync(at);
    return true;
  } catch (/** @type {any} */ e) {
    if (e?.code === "ENOTEMPTY" || e?.code === "EEXIST") return false;
    throw e;
  }
}

/** A name as the folder has it, whatever its case was asked in. @param {string} at */
export function nameHere(at) {
  const asked = basename(at);
  try {
    const names = fs.readdirSync(dirname(at));
    return names.includes(asked) ? asked : (names.find((n) => foldedPath(n) === foldedPath(asked)) ?? asked);
  } catch {
    return asked;
  }
}

/** A file or link taken away, read-only or not. @param {string} at */
export function removeOne(at) {
  try {
    fs.unlinkSync(at);
  } catch (/** @type {any} */ e) {
    if (!refused(e)) throw e;
    fs.chmodSync(at, 0o600);
    fs.unlinkSync(at);
  }
}

/** What was written of a file is on the drive, whatever becomes of the machine. @param {string} at */
export function flushed(at) {
  const fd = fs.openSync(at, "r+");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * One moved, whole or not at all, in place of a file that stands there. To another drive it is copied: what comes there
 * is on that drive before the one here goes, and one written to meanwhile is not taken for moved.
 * @param {string} from @param {string} to @param {(from: string, to: string) => void} [rename]
 */
export function moved(from, to, rename = fs.renameSync) {
  try {
    return rename(from, to);
  } catch (/** @type {any} */ e) {
    if (refused(e) && isReadOnly(to)) {
      fs.chmodSync(to, 0o600);
      return rename(from, to);
    }
    if (e?.code !== "EXDEV") throw e;
  }
  const st = fs.lstatSync(from);
  if (st.isSymbolicLink()) {
    fs.symlinkSync(fs.readlinkSync(from), to);
    return removeOne(from);
  }
  const part = `${to}.filament-part`;
  if (fs.lstatSync(part, { throwIfNoEntry: false })) removeOne(part);
  try {
    fs.copyFileSync(from, part);
    fs.chmodSync(part, 0o600);
    fs.utimesSync(part, st.atimeMs / 1000, st.mtimeMs / 1000);
    flushed(part);
    fs.chmodSync(part, st.mode & 0o777);
    const now = fs.lstatSync(from);
    if (now.size !== st.size || now.mtimeMs !== st.mtimeMs || now.ctimeMs !== st.ctimeMs) throw Object.assign(new Error("it was written to as it was moved"), { code: "EBUSY" });
    fs.renameSync(part, to);
  } catch (e) {
    if (fs.lstatSync(part, { throwIfNoEntry: false })) removeOne(part);
    throw e;
  }
  named(dirname(to));
  removeOne(from);
}

/**
 * What was renamed in a folder until now is on its drive, whatever becomes of the machine: a file made after it is
 * written through, and the drive's own journal keeps their order. It is made beside the folder, not in it, and in one of
 * its own: Windows lets its people make folders at a drive's top, and no file.
 * @param {string} folder
 */
export function renamesKept(folder) {
  const own = join(dirname(folder), `.${basename(folder)}.filament-kept`);
  const at = join(own, "kept");
  fs.mkdirSync(own, { recursive: true });
  try {
    fs.writeFileSync(at, "");
    flushed(at);
    named(own);
    named(dirname(own));
  } finally {
    if (fs.existsSync(at)) removeOne(at);
    emptied(own);
  }
}

/** Whether a file stands there that is only to be read. @param {string} at */
function isReadOnly(at) {
  const st = fs.lstatSync(at, { throwIfNoEntry: false });
  return st?.isFile() === true && !(st.mode & 0o200);
}

/** A folder's names are on the drive: Windows keeps them in its own journal, and opens no folder for this. @param {string} folder */
function named(folder) {
  if (process.platform === "win32") return;
  const fd = fs.openSync(folder, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
