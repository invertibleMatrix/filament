// @ts-check
// Items on their way to one address: kept on the drive before any is sent, numbered, sent in order, and sent again until
// the address takes them, across restarts (app/outside-feed.js). Each start of Filament numbers its own from 1 under a
// name of its own (`feed`): a folder put back from an older copy never gives a number twice to two things.
//
// The file is lines of JSON: `{ feed, items, marks }` — items and what the one who puts them has read up to, in one
// line, so neither stands without the other —, and `{ took: [feed, n] }`. A line a crash cut short is none.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import { dirname } from "node:path";
import { replaceFileSync } from "../files/replace-file.js";
import { mayWrite } from "../files/write-fence.js";
import { toDisk } from "./on-disk.js";

/** The most one send carries. */
const SEND_ITEMS = 200;
const SEND_BYTES = 1_000_000;
/** Items waiting past this size: no more are taken in until some are sent, and what they are made of waits where it is. */
export const FULL_BYTES = 32_000_000;
/** The file is written anew once this much of it is of no use any more. */
const TIDY_BYTES = 1_000_000;
/** The wait before a refused send goes again: doubled each time, up to the last. */
const AGAIN_MS = 1000;
const AGAIN_MOST_MS = 60_000;
/** An item refused by itself this often, as one its address will not take, goes on without its words. */
const UNFIT_TRIES = 10;

/** @typedef {{ n: number, at: number } & Record<string, any>} Item */
/** @typedef {{ feed: string, items: Item[] }} Batch */

/**
 * @param {{ file: string, send: (batch: Batch, signal: AbortSignal) => Promise<void>, log?: (level: string, msg: string) => void, now?: () => number,
 *   bare?: (item: Item) => Item, againMs?: number, fullBytes?: number }} o  `send` throws where the address did not take the
 *   batch, with `unfit` where it will not take it however often: the item it is about is found, and goes as `bare` says it
 */
export function createOutbox({ file, send, bare = (item) => item, log = () => {}, now = Date.now, againMs = AGAIN_MS, fullBytes = FULL_BYTES }) {
  const feed = randomBytes(9).toString("base64url");
  let n = 0;
  /** @type {{ feed: string, item: Item, bytes: number }[]} */
  let waiting = [];
  let waitingBytes = 0;
  /** What the one who puts items has read up to, by names of its own. @type {Map<string, any>} */
  const marks = new Map();
  let fileBytes = 0;
  /** A write failed, and may have left part of a line: the file is written anew before the next. */
  let torn = false;
  let closed = false;
  let failures = 0;
  /** The most the next send carries, fewer while the item its address will not take is looked for; and how often that one was refused. */
  let most = SEND_ITEMS;
  let unfit = 0;
  let why = "";
  let putAt = 0;
  const stop = new AbortController();
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let sending = false;
  /** Each write to the file, one after another. @type {Promise<unknown>} */
  let writes = Promise.resolve();

  /** @param {Record<string, any>} moved */
  const mark = (moved) => {
    for (const [k, v] of Object.entries(moved)) v === null ? marks.delete(k) : marks.set(k, v);
  };
  /** @param {string} of @param {Item[]} items */
  const wait = (of, items) => {
    for (const item of items) {
      const bytes = Buffer.byteLength(JSON.stringify(item));
      waiting.push({ feed: of, item, bytes });
      waitingBytes += bytes;
    }
  };
  /** @param {string} of @param {number} upTo */
  const took = (of, upTo) => {
    while (waiting[0]?.feed === of && waiting[0].item.n <= upTo) waitingBytes -= /** @type {{ bytes: number }} */ (waiting.shift()).bytes;
  };

  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch (/** @type {any} */ e) {
    if (e?.code !== "ENOENT") throw e;
  }
  for (const line of text.split("\n")) {
    if (!line) continue;
    /** @type {any} */
    let l;
    try {
      l = JSON.parse(line);
    } catch {
      continue;
    }
    if (l.marks) mark(l.marks);
    if (Array.isArray(l.items)) wait(String(l.feed), l.items);
    if (Array.isArray(l.took)) took(String(l.took[0]), Number(l.took[1]));
  }

  /** The file with what still counts alone. */
  const tidy = () => {
    /** @type {Batch[]} */
    const groups = [];
    for (const w of waiting) {
      if (groups.at(-1)?.feed !== w.feed) groups.push({ feed: w.feed, items: [] });
      /** @type {Batch} */ (groups.at(-1)).items.push(w.item);
    }
    const whole = [{ marks: Object.fromEntries(marks) }, ...groups].map((l) => `${JSON.stringify(l)}\n`).join("");
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, whole, { mode: 0o600, flush: true });
    replaceFileSync(tmp, file);
    toDisk(dirname(file));
    fileBytes = Buffer.byteLength(whole);
  };
  mkdirSync(dirname(file), { recursive: true });
  tidy();
  if (waiting.length) putAt = now();

  /** @param {string} line @param {boolean} flush */
  const append = async (line, flush) => {
    if (torn) tidy();
    mayWrite();
    torn = true;
    await appendFile(file, line, { mode: 0o600, flush });
    torn = false;
    fileBytes += Buffer.byteLength(line);
  };
  /** @template T @param {() => T | Promise<T>} job @returns {Promise<T>} */
  const next = (job) => {
    const p = writes.then(job);
    writes = p.catch(() => {});
    return p;
  };

  /** @param {number} ms */
  const later = (ms) => {
    if (closed || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void go();
    }, ms);
    timer.unref?.();
  };
  /** The first that waits, without its words. */
  const leaveOut = async () => {
    const first = waiting[0];
    const item = bare(first.item);
    const bytes = Buffer.byteLength(JSON.stringify(item));
    log("error", `the feed: its address will not take item ${first.item.n} (${why}), ${first.bytes.toLocaleString("en-US")} bytes: it is told without its words`);
    waitingBytes += bytes - first.bytes;
    Object.assign(first, { item, bytes });
    await next(tidy).catch(() => {});
  };
  const go = async () => {
    if (sending || closed || timer || !waiting.length) return;
    sending = true;
    /** @type {Batch} */
    const batch = { feed: waiting[0].feed, items: [] };
    let bytes = 0;
    for (const w of waiting) {
      if (w.feed !== batch.feed || batch.items.length >= most || (batch.items.length && bytes + w.bytes > SEND_BYTES)) break;
      batch.items.push(w.item);
      bytes += w.bytes;
    }
    try {
      await send(batch, stop.signal);
      if (why) log("info", "the feed: its address takes it again");
      failures = 0;
      unfit = 0;
      most = SEND_ITEMS;
      why = "";
      const upTo = /** @type {Item} */ (batch.items.at(-1)).n;
      took(batch.feed, upTo);
      // Not flushed: lost with the machine, the batch is sent again, and its reader knows its numbers.
      await next(async () => {
        await append(`${JSON.stringify({ took: [batch.feed, upTo] })}\n`, false);
        if (fileBytes - waitingBytes > TIDY_BYTES) tidy();
      });
    } catch (/** @type {any} */ e) {
      if (closed) return;
      const began = !why;
      why = String(e?.message || e).slice(0, 300);
      if (began) log("warn", `the feed: ${batch.items.length} item(s) not taken (${why}); they are sent again until they are`);
      const looking = !!e?.unfit && batch.items.length > 1;
      if (looking) most = Math.ceil(batch.items.length / 2);
      else if (e?.unfit && ++unfit === UNFIT_TRIES) await leaveOut();
      later(looking ? againMs : Math.min(AGAIN_MOST_MS, againMs * 2 ** Math.min(failures++, 16)));
    } finally {
      sending = false;
    }
    void go();
  };

  return {
    /** What was read up to, by name. @type {ReadonlyMap<string, any>} */
    marks,
    /** Too much waits for the address: nothing more is to be put. */
    get full() {
      return waitingBytes > fullBytes;
    },
    /**
     * Items put after those there, with what was read up to as they stand: on the drive once this ends, and only then
     * on their way. A mark of null is let go. @param {Record<string, any>[]} items @param {Record<string, any>} [moved]
     */
    put(items, moved = {}) {
      return next(async () => {
        if (closed) throw new Error("the feed is closed");
        const from = n;
        const at = now();
        const numbered = items.map((x, i) => ({ n: from + i + 1, at, ...x }));
        await append(`${JSON.stringify({ ...(numbered.length ? { feed, items: numbered } : {}), marks: moved })}\n`, true);
        n = from + numbered.length;
        mark(moved);
        if (numbered.length) putAt = at;
        wait(feed, numbered);
        void go();
      });
    },
    /**
     * Lets go of what waits and does not fit, with what was read up to as it stands then.
     * @param {(item: Item) => boolean} fits @param {Record<string, any>} [moved]
     */
    drop(fits, moved = {}) {
      return next(() => {
        waiting = waiting.filter((w) => fits(w.item));
        waitingBytes = waiting.reduce((sum, w) => sum + w.bytes, 0);
        mark(moved);
        tidy();
      });
    },
    /** Sends now what waits for its next try. */
    kick() {
      if (timer) clearTimeout(timer);
      timer = null;
      void go();
    },
    /** @returns {{ waiting: number, since: number | null, why: string }} `since`: when the newest that waits was put, or found again at the start */
    state: () => ({ waiting: waiting.length, since: waiting.length ? putAt || null : null, why }),
    /** Nothing is sent from here on; what was put is on the drive once this ends. */
    async close() {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      stop.abort();
      await writes;
    },
  };
}
