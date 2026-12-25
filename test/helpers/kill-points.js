// @ts-check
// Where a Filament of a test's own may be killed (machine-child.js starts it with this loaded first, in every thread of
// it): it ends there as by a kill from outside, nothing after that write done. Every write that says how a chat's move
// stands is a point, each just before and just after it: the two sides' journals, whose the chats are, where a folder
// stands, the index of a clone that takes a chat's work, what a repository that comes back is joined to, and each commit of the chats' own rows as they come in. Named in `points.txt` as they pass, so a test knows
// them all; the one named in `die.txt` is its end. From the one named in `full.txt` on, the disk has no room: each such
// write fails, till the test empties that file.
import fs from "node:fs";
import { basename, dirname, join } from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { DatabaseSync } from "node:sqlite";

const { dataDir } = JSON.parse(String(process.env.FILAMENT_TEST_MACHINE));
const [points, die, opening, full] = ["points.txt", "die.txt", "opening.txt", "full.txt"].map((f) => join(dataDir, f));
const { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } = fs;
const text = (/** @type {string} */ f) => (existsSync(f) ? readFileSync(f, "utf8") : "");

/** @param {string} what */
const point = (what) => {
  const n = 1 + text(points).split("\n").filter((l) => l.startsWith(`${what} `)).length;
  appendFileSync(points, `${what} ${n}\n`);
  if (text(die) === `${what} ${n}`) process.kill(process.pid, "SIGKILL");
  if (text(full) === `${what} ${n}`) writeFileSync(full, "now");
  if (text(full) === "now" && what.startsWith("before")) throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
};
/** What a file put in its place says, or "". @param {string} from @param {string} to */
const said = (from, to) => {
  if (basename(dirname(to)) === "chat-owners") return `owner ${JSON.parse(readFileSync(from, "utf8")).standing}`;
  if (basename(to) === "handover.json") return `move ${JSON.parse(readFileSync(from, "utf8")).state}`;
  if (basename(to) === "arrival.json") return "arrival";
  if (basename(to) === "joined.json") return "joined";
  return [from, to].some((p) => basename(p).includes(".filament-arriving-")) ? "folder" : "";
};
fs.renameSync = (from, to) => {
  const what = said(String(from), String(to));
  if (what) point(`before ${what}`);
  renameSync(from, to);
  if (what === "move opening") writeFileSync(opening, "yes");
  if (what === "owner here") writeFileSync(opening, "");
  if (what) point(`after ${what}`);
};
const { rename } = fs.promises;
fs.promises.rename = async (from, to) => {
  const index = basename(String(to)) === "index" && basename(String(from)).startsWith("index.filament-");
  if (index) point("before index");
  await rename(from, to);
  if (index) point("after index");
};
syncBuiltinESMExports();
const { exec } = DatabaseSync.prototype;
DatabaseSync.prototype.exec = function (sql) {
  const commits = /^\s*COMMIT\b/i.test(sql) && text(opening) === "yes";
  if (commits) point("before commit");
  exec.call(this, sql);
  if (commits) point("after commit");
};
