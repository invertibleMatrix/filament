// @ts-check
// A file a setting names inside Filament's data folder (observability.logFile, observability.ops.logFile): a file
// there, or in a folder of its own there — never a full path, which `join` put under the data folder (data\C:\…\
// filament.log, where every write failed with ENOENT: t-logfile-abs), nor a name that climbs out of it, which would
// have Filament append to and rotate a file anywhere. A save is refused in these words (config/store.js
// `validateConfig`); a config.json edited by hand writes no such file, and says so once (services/records.js, oplog.js).
import { join, posix, win32 } from "node:path";

/**
 * Why `name` names no file inside the data folder, in words, or "" where it does, or is empty (no file). Read alike on
 * every system, a backslash as a separator, so a config carried from one to another names the same file or none.
 * @param {string} name
 */
export function dataFileProblem(name) {
  if (!name) return "";
  if (win32.isAbsolute(name) || posix.isAbsolute(name) || /^[A-Za-z]:/.test(name)) return "is a full path";
  const n = posix.normalize(name.replace(/\\/g, "/"));
  if (n === ".." || n.startsWith("../")) return "climbs out of the data folder";
  if (n === "." || n.endsWith("/")) return "names a folder";
  return "";
}

/**
 * The words refusing `name` as `setting`'s file, or "" where it names one inside the data folder: `dir`, the folder's
 * path, where it is known.
 * @param {string} setting @param {string} name @param {string} [dir]
 */
export function dataFileRefusal(setting, name, dir = "") {
  const why = dataFileProblem(name);
  return why ? `${setting} "${name}" ${why}: it takes a file's name inside the data folder${dir ? ` (${dir})` : ", where config.json is"}, or a folder of its own there and the file in it — or empty, for none` : "";
}

/**
 * The path of the file `name` names inside the data folder `dir`, or null where it names none there.
 * @param {string} dir @param {string} name
 */
export const dataFilePath = (dir, name) => (!name || dataFileProblem(name) ? null : join(dir, posix.normalize(name.replace(/\\/g, "/"))));
