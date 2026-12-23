// @ts-check
// Whether this process may still write its data folder. A folder that moves between machines is one machine's at a time
// (services/lease.js): each store asks before it writes, so a machine that woke after another took the folder over
// writes nothing on it. No other Filament has a fence, and none of its writes asks anything more.
import { closeSync, fsyncSync, openSync } from "node:fs";
import { dirname } from "node:path";

/** Throws, in words, where this process may write no more. @type {(() => void) | null} */
let fence = null;

/** Every write asks `ask` from here, until what this answers is called. @param {() => void} ask @returns {() => void} */
export function fenceWrites(ask) {
  fence = ask;
  return () => {
    if (fence === ask) fence = null;
  };
}

/** Throws where another machine has the data folder now. */
export const mayWrite = () => fence?.();

/**
 * The folder that holds `path` flushed too, where the data folder moves between machines: a rename is in the folder,
 * and a machine that dies may lose one the system had not written yet. The file has its name by now, whatever the drive
 * makes of this: Windows flushes no folder, nor do some network drives.
 * @param {string} path
 */
export function keepName(path) {
  if (!fence) return;
  try {
    const fd = openSync(dirname(path), "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {}
}
