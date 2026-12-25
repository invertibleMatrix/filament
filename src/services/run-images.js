// @ts-check
// The pictures a call handed its model (HarnessV4_Tasks U9): a read of an image, an MCP server's screenshot, an image a
// coding agent looked at. Kept beside the run files (`runs/images/`), as the model saw them and once per content, so the
// call's card shows the picture live, after the turn and after a reload. Only the four types every provider takes,
// known by their first bytes (core/media.js), never an SVG (it can carry a script); at most 10 MB each and 8 a call.
// They live as long as run files do (`retentionDays`, by their last use: a picture kept again is used now), and past
// `imagesMaxMB` the oldest go first. They are conversation, as the run files are.
// A picture is written off the server's thread, as the run files are (services/runs.js): a call's screenshots, up to 8
// of 10 MB each, written on it on a busy disk held every chat while they lasted. A call names its pictures as it ends, so
// each is served from memory until its bytes are on disk (`bytesOf`), and a line of the run log that names one is
// written once it is there (`landed`): a process that dies between them leaves a picture no line names, never a line
// that names no picture. One that could not be written is no longer kept, as one past the cap, and the log says why.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { mkdir, readdir, stat, utimes, writeFile } from "node:fs/promises";
import { removeFile } from "../files/remove-tree.js";
import { replaceFile } from "../files/replace-file.js";
import { basename, join } from "node:path";
import { IMAGE_LABELS, imageTypeOf } from "../core/media.js";

/** The largest picture kept: a screenshot of a wide screen fits, a stray video frame dump does not. */
export const IMAGE_KEEP_MAX_BYTES = 10 * 1048576;
/** The most pictures one call keeps. */
export const IMAGES_PER_CALL = 8;
const EXT = /** @type {const} */ ({ "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" });
/** A picture's name on disk and on the wire: the first half of its bytes' SHA-256, then its type's extension. */
const REF = /^[0-9a-f]{32}\.(png|jpg|gif|webp)$/;
/** @type {Record<string, string>} */
const TYPE_OF = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** @typedef {{ ref: string, type: string, label: string, bytes: number }} KeptImage  one picture a call's tool-end names: `label` its type in words (core/media.js IMAGE_LABELS), as its card says it */
/** @typedef {{ count: number, why: string }} NotKept  how many of a call's pictures were not kept, and why */

/** How many pictures a read of the folder looks at together. */
const SWEEP_BATCH = 64;

/** The reasons, in the order a call's line says them. */
const REASONS = ["not a PNG, JPEG, GIF or WebP", "over 10 MB", `past ${IMAGES_PER_CALL} a call`, "whose file could not be read"];

/**
 * @param {{ dir: string, knobs: () => { persist: boolean, retentionDays: number, imagesMaxMB: number },
 *   log?: (level: string, msg: string) => void, now?: () => number }} o
 */
export function createRunImages({ dir, knobs, log = () => {}, now = Date.now }) {
  /**
   * The pictures on disk, by file, with their size and last use: read from the folder on first need, then kept as this
   * store — the folder's one writer — keeps, uses again and removes pictures, so a picture kept at the cap costs no read
   * of the whole folder (a readdir and a stat of every picture: some 40 ms for 2,000 of them). The sweep
   * reads the folder afresh. Null until first needed. In the folder's order, as a read of it lists them.
   * @type {Map<string, { size: number, at: number }> | null}
   */
  let index = null;
  /** Bytes on disk: the index's sizes, summed. */
  let total = 0;
  /** While the sweep reads the folder: the pictures kept, used again or removed meanwhile, which it reads again after. @type {Set<string> | null} */
  let moved = null;
  /**
   * The pictures kept whose bytes are on their way to the folder, by ref: what is served of each until they land, and
   * when they have. Neither the sweep nor the cap removes one.
   * @type {Map<string, { bytes: Buffer, landed: Promise<boolean> }>}
   */
  const due = new Map();
  /** The folder's writes, one after another in the order asked: the last of them, and how many are asked and not done. */
  let tail = Promise.resolve();
  let writing = 0;
  const capBytes = () => Math.max(0, Number(knobs().imagesMaxMB) || 0) * 1048576;
  /** The pictures on disk with their size and last use, read off the thread a batch at a time. */
  const folderRead = async () => {
    /** @type {Map<string, { size: number, at: number }>} */
    const read = new Map();
    /** @type {string[]} */
    let names = [];
    try {
      names = (await readdir(dir)).filter((n) => REF.test(n));
    } catch {}
    for (let i = 0; i < names.length; i += SWEEP_BATCH) {
      const batch = names.slice(i, i + SWEEP_BATCH);
      const got = await Promise.all(batch.map((n) => stat(join(dir, n)).catch(() => null)));
      batch.forEach((n, j) => {
        const st = got[j];
        if (st) read.set(join(dir, n), { size: st.size, at: st.mtimeMs });
      });
    }
    return read;
  };
  /** The index made `pictures`, and the bytes they hold. @param {Map<string, { size: number, at: number }>} pictures */
  const indexed = (pictures) => {
    index = pictures;
    total = 0;
    for (const f of pictures.values()) total += f.size;
    return pictures;
  };
  /** The pictures, oldest first (a stable sort: two of one moment in the folder's order). */
  const oldestFirst = () => [...(index || [])].sort((a, b) => a[1].at - b[1].at);
  /** Whether a picture's bytes are on their way to its file. @param {string} file */
  const isDue = (file) => due.has(basename(file));
  /** A picture kept, used again or removed: its entry as the disk has it now, read off the thread. @param {string} file */
  const changed = async (file) => {
    moved?.add(file);
    const st = await stat(file).catch(() => null);
    if (!index) return;
    const had = index.get(file);
    if (had) total -= had.size;
    if (st) {
      index.set(file, { size: st.size, at: st.mtimeMs });
      total += st.size;
    } else index.delete(file);
  };
  /** Down to the cap, oldest first; `spare` (the picture just kept) and those on their way never go. @param {string | null} spare */
  const trim = async (spare) => {
    const cap = capBytes();
    let removed = 0;
    for (const [file] of oldestFirst()) {
      if (total <= cap) break;
      if (file === spare || isDue(file)) continue;
      try {
        await removeFile(file);
        await changed(file);
        removed++;
      } catch {}
    }
    return removed;
  };
  /**
   * A picture's bytes onto the folder, after the writes asked before it: written where the folder does not hold them
   * already, else used now — the sweep counts its age from today —, then the folder held to its cap. One whose write
   * failed leaves no part of itself to serve. → whether it is on disk.
   * @param {string} file @param {Buffer} bytes
   */
  const land = async (file, bytes) => {
    const tmp = `${file}.tmp`;
    let wrote = false;
    try {
      await mkdir(dir, { recursive: true });
      // The folder is read on first need, this picture's write after it; from then the index takes each as it lands.
      if (!index) {
        const read = await folderRead();
        if (!index) indexed(read);
      }
      let had = false;
      try {
        had = (await stat(file)).size === bytes.length;
      } catch {}
      if (had) {
        const t = now() / 1000;
        await utimes(file, t, t);
      } else {
        // Whole once it has its name (x92): a picture a crash cut short is never taken for one kept, whose size alone is
        // looked at above.
        wrote = true;
        await writeFile(tmp, bytes, { flush: true });
        await replaceFile(tmp, file);
      }
      await changed(file);
      if (total > capBytes()) await trim(file);
      return true;
    } catch (/** @type {any} */ e) {
      log("warn", `run log: a picture could not be kept (${e.message}); what names it finds it no longer kept`);
      if (wrote) for (const f of [tmp, file]) await removeFile(f).catch(() => {});
      await changed(file);
      return false;
    }
  };

  /**
   * Keep a call's pictures (core/media.js `picturesIn`): each one's ref, type and size, and how many were not kept and
   * why. Never throws: a picture that cannot be kept is counted, the call goes on.
   * @param {({ data: string } | { path: string })[]} pictures
   * @returns {{ images: KeptImage[], notKept: NotKept | null }}
   */
  const keep = (pictures) => {
    if (!pictures?.length) return { images: [], notKept: null };
    const k = knobs();
    if (k.persist === false) return { images: [], notKept: { count: pictures.length, why: "pictures are not kept: observability.runEvents.persist is off" } };
    if (!(Number(k.imagesMaxMB) > 0)) return { images: [], notKept: { count: pictures.length, why: "pictures are not kept: observability.runEvents.imagesMaxMB is 0" } };
    /** @type {KeptImage[]} */
    const images = [];
    /** @type {Record<string, number>} */
    const missed = {};
    const miss = (/** @type {string} */ why) => (missed[why] = (missed[why] || 0) + 1);
    for (const p of pictures) {
      if (images.length >= IMAGES_PER_CALL) {
        miss(REASONS[2]);
        continue;
      }
      /** @type {Buffer} */
      let bytes;
      try {
        if ("path" in p) {
          if (statSync(p.path).size > IMAGE_KEEP_MAX_BYTES) {
            miss(REASONS[1]);
            continue;
          }
          bytes = readFileSync(p.path);
        } else bytes = Buffer.from(p.data, "base64");
      } catch {
        miss(REASONS[3]);
        continue;
      }
      if (bytes.length > IMAGE_KEEP_MAX_BYTES) {
        miss(REASONS[1]);
        continue;
      }
      const type = imageTypeOf(bytes);
      if (!type) {
        miss(REASONS[0]);
        continue;
      }
      const ref = `${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}.${EXT[type]}`;
      // On its way already: that write uses it now.
      if (!due.has(ref)) {
        const file = join(dir, ref);
        writing++;
        const landed = tail.then(() => land(file, bytes));
        tail = landed.then(() => void writing--);
        const left = { bytes, landed };
        due.set(ref, left);
        void landed.then(() => {
          if (due.get(ref) === left) due.delete(ref);
        });
      }
      images.push({ ref, type, label: IMAGE_LABELS[type], bytes: bytes.length });
    }
    const count = Object.values(missed).reduce((n, c) => n + c, 0);
    return { images, notKept: count ? { count, why: REASONS.filter((r) => missed[r]).map((r) => `${missed[r]} ${r}`).join("; ") } : null };
  };

  /** The file of a kept picture, or null: a ref as its own name says it, still on disk. @param {string} ref */
  const fileOf = (ref) => {
    if (!REF.test(String(ref || ""))) return null;
    const file = join(dir, ref);
    try {
      return statSync(file).isFile() ? file : null;
    } catch {
      return null;
    }
  };
  /**
   * A kept picture's bytes, or null: from memory while they are on their way to its file — which may hold part of them
   * then —, else read from it.
   * @param {string} ref
   */
  const bytesOf = (ref) => {
    const left = due.get(String(ref || ""));
    if (left) return left.bytes;
    const file = fileOf(ref);
    try {
      return file ? readFileSync(file) : null;
    } catch {
      return null;
    }
  };
  /** Which of the pictures named are kept still: on the disk, or on their way to it. @param {readonly string[]} refs */
  const kept = async (refs) => {
    if (!index) {
      const read = await folderRead();
      if (!index) indexed(read);
    }
    return new Set(refs.filter((r) => due.has(r) || index?.has(join(dir, r))));
  };
  /** → once the pictures named are on disk, or failed; null where none of them is on its way. @param {string[]} refs */
  const landed = (refs) => {
    const ways = refs.flatMap((r) => due.get(r)?.landed || []);
    return ways.length ? Promise.all(ways) : null;
  };
  /** → once every picture asked so far, and every one asked meanwhile, is on disk or failed; null while none is on its way. */
  const settled = () =>
    writing
      ? (async () => {
          while (writing) await tail;
        })()
      : null;

  let sweeping = false;
  /**
   * The sweep beside the run files': past the retention by last use, then down to the cap. The folder is read afresh,
   * and what is removed goes, off the event loop; each picture is looked at again as it goes, so one used again
   * meanwhile stays, as it would have, and one on its way to the folder is not looked at. → how many went (0 for a
   * sweep asked while one runs).
   * @returns {Promise<number>}
   */
  const sweep = async () => {
    if (sweeping) return 0;
    sweeping = true;
    try {
      moved = new Set();
      /** @type {Map<string, { size: number, at: number }>} */
      let read;
      try {
        read = await folderRead();
        // What this store kept, used again or removed while the folder was read is as the disk has it now.
        for (const file of moved)
          try {
            const st = statSync(file);
            read.set(file, { size: st.size, at: st.mtimeMs });
          } catch {
            read.delete(file);
          }
      } finally {
        moved = null;
      }
      indexed(read);
      const days = Number(knobs().retentionDays);
      let removed = 0;
      if (days > 0) {
        const cutoff = now() - days * 86400_000;
        const past = oldestFirst().filter(([, f]) => f.at < cutoff).map(([file]) => file);
        for (const file of past) {
          // Used again since it was read, or being used now: it stays.
          if (!((index?.get(file)?.at ?? Infinity) < cutoff) || isDue(file)) continue;
          try {
            await removeFile(file);
            await changed(file);
            removed++;
          } catch {}
        }
      }
      return removed + (await trim(null));
    } finally {
      sweeping = false;
    }
  };

  return { keep, kept, fileOf, bytesOf, landed, settled, sweep, typeOf: (/** @type {string} */ ref) => TYPE_OF[String(ref).split(".").pop() || ""] || null };
}
