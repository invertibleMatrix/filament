// @ts-check
// A piece of git's work that stands half done in a working folder — a merge, a rebase, a cherry-pick — in words.
import { existsSync } from "node:fs";
import { access } from "node:fs/promises";
import { join } from "node:path";

/** What git keeps in a working folder's own git folder while a piece of work is half done, and how that is said. */
const UNDER_WAY = Object.freeze({
  MERGE_HEAD: "a merge",
  "rebase-merge": "a rebase",
  "rebase-apply": "a rebase, or patches being applied",
  "sequencer/todo": "a cherry-pick or a revert of several commits",
  CHERRY_PICK_HEAD: "a cherry-pick",
  REVERT_HEAD: "a revert",
  BISECT_LOG: "a bisect",
});
/** What is half done in a working folder, by its own git folder, in words; "" where nothing is. @param {string} gitDir */
export const halfDone = (gitDir) => Object.entries(UNDER_WAY).find(([file]) => existsSync(join(gitDir, file)))?.[1] ?? "";
/** `halfDone`, off the server's thread. @param {string} gitDir @returns {Promise<string>} */
export async function halfDoneSoon(gitDir) {
  const there = await Promise.all(Object.keys(UNDER_WAY).map((file) => access(join(gitDir, file)).then(() => true, () => false)));
  return Object.values(UNDER_WAY).find((_, i) => there[i]) ?? "";
}
