// @ts-check
// A file Filament keeps reaches the disk before it takes its name, or before anything says it is whole (x92): the
// system may keep a rename and lose bytes it had not written yet, as one crash did to devices.json. A write flushes
// itself with Node's own `flush` option (test/whole-files.test.js holds every store to it); a file made another way —
// copied, cloned — is flushed here.
import { closeSync, fsyncSync, openSync } from "node:fs";

/** The file at `path` flushed to the disk. Throws where it cannot be opened for writing. @param {string} path */
export function toDisk(path) {
  const fd = openSync(path, "r+");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
