// One file moved to another drive (services/move/one-file.js): whole there before it goes here, and never one that was
// written to meanwhile.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs, { chmodSync, existsSync, readFileSync, readdirSync, renameSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { moved } from "../src/services/move/one-file.js";
import { scratchDir } from "./helpers/scratch.js";

/** A rename between two drives, which no system makes. @param {string} from @param {string} to */
const apart = (from, to) => {
  throw Object.assign(new Error(`EXDEV: ${from} -> ${to}`), { code: "EXDEV" });
};
const files = () => {
  const dir = scratchDir("one-file");
  const [from, to] = [join(dir, "from"), join(dir, "to")];
  writeFileSync(from, "mine");
  utimesSync(from, 1_700_000_000.5, 1_700_000_000.5);
  return { dir, from, to };
};

test("to another drive it keeps its bytes, its time and its marks, in place of what stood there", () => {
  const { dir, from, to } = files();
  writeFileSync(to, "older");
  chmodSync(from, 0o444);
  moved(from, to, apart);
  const st = statSync(to);
  assert.deepEqual([readFileSync(to, "utf8"), st.mtimeMs, (st.mode & 0o222) === 0, readdirSync(dir)], ["mine", 1_700_000_000_500, true, ["to"]]);
  chmodSync(to, 0o600);
});

test("written to as it is copied, it stays where it is, and what stood there too", (t) => {
  const { dir, from, to } = files();
  writeFileSync(to, "older");
  const copy = fs.copyFileSync;
  t.after(() => ((fs.copyFileSync = copy), syncBuiltinESMExports()));
  fs.copyFileSync = (a, b) => (copy(a, b), writeFileSync(from, "mine, saved again"));
  syncBuiltinESMExports();
  assert.throws(() => moved(from, to, apart), { code: "EBUSY" });
  assert.deepEqual([readFileSync(from, "utf8"), readFileSync(to, "utf8"), readdirSync(dir)], ["mine, saved again", "older", ["from", "to"]]);
});

test("on one drive it takes the place of a file that is only to be read", () => {
  const { from, to } = files();
  writeFileSync(to, "older");
  chmodSync(to, 0o444);
  moved(from, to, renameSync);
  assert.deepEqual([existsSync(from), readFileSync(to, "utf8")], [false, "mine"]);
});
