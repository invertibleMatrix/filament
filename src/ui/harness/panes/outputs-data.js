// @ts-check
// The Outputs pane's words, pure (outputs.js draws them, and the phone's Files): what a file's row says, its mark, and
// what stands where there is none to list. No DOM, no fetch.
import { placeName, sizeWords } from "../lib/labels.js";
import { ageOf } from "./pane-data.js";

/**
 * @typedef {{ path: string, name: string, folder: string, size: number, mtimeMs: number, agent: string, turn: number | null, ignoredIn: string | null }} OutputFile
 *   a file as `/api/memory/sessions/:id/outputs` answers it: `agent` "" is yours, `ignoredIn` the repository whose git
 *   ignores it (null outside any)
 */

/** The pane's words where it has no file to list (FOC-45, FOC-49). */
export const NOTHING_YET = "Nothing yet. Files your agents write outside git show here.";
export const NO_CHAT = "Files this chat's agents write outside git show here once it has a turn.";
export const SNAPSHOTS_OFF = "Filament keeps what its agents write with working-tree snapshots on; they are off in this chat.";
/** What the list never holds (FO-D21's downside, FOC-48). */
export const COMMANDS_NOTE = "Files a command made are not listed: Filament sees the files its agents' write and edit calls make.";

/**
 * The words of the files no longer where they were written (FO-D23): "1 is no longer where it was written".
 * @param {number} n
 */
export const goneWords = (n) => (n === 1 ? "1 is no longer where it was written" : `${n} are no longer where they were written`);

/**
 * A folder in a row, short: its last two folders, the whole one in the row's title. @param {string} folder
 */
export function folderWords(folder) {
  const whole = String(folder || "").replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
  const parts = whole.split("/").filter(Boolean);
  return parts.length > 3 ? `…/${parts.slice(-2).join("/")}` : whole;
}

/** The mark a file's name earns. @param {string} name */
export function markOf(name) {
  const ext = String(name).split(".").pop()?.toLowerCase() || "";
  if (/^(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/.test(ext)) return "image";
  if (/^(md|txt|log|csv|rst)$/.test(ext)) return "fileText";
  if (/^(js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|cs|cpp|c|h|json|ya?ml|toml|html|css|sh|ps1|sql|xml)$/.test(ext)) return "fileCode2";
  return "file";
}

/**
 * A row's second line: its folder, its size, when it last changed, who wrote it, and the repository that ignores it.
 * @param {OutputFile} f @param {string} who @param {number} [now]
 */
export function rowFacts(f, who, now = Date.now()) {
  return [folderWords(f.folder), sizeWords(f.size), ageOf(f.mtimeMs, now), who, f.ignoredIn ? `ignored by git, in ${placeName(f.ignoredIn)}` : ""]
    .filter(Boolean)
    .join(" · ");
}
