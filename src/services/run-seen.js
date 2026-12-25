// @ts-check
// The pictures a run's calls handed their model, read off the run's own log: a call's end names each picture kept
// (services/run-images.js), and nothing else says which run saw one. A log only grows, so each is read once and then
// from where the last read ended; the read is off the event loop, and only the lines that name a picture are parsed.
// Nothing is kept on the disk: a list read again after a restart comes from the same lines.
import { open, stat } from "node:fs/promises";

/** @typedef {{ ref: string, name: string, at: number }} Seen  a picture, what its call names it by, and when the call ended */

/** How much of a log one read takes. */
const CHUNK = 1024 * 1024;
/** How far before a call's end its start is looked for: a start further up leaves the picture its tool's name. */
const START_BACK = 8 * CHUNK;
/** How many runs' lists are remembered, the least lately asked let go of first. */
const RUNS_KEPT = 1000;
const NAME_CHARS = 200;
/** What the end of a call that handed its model pictures says of them, as its line has it (services/runs.js). */
const PICTURES = Buffer.from('"images":[{"ref":');

/** @param {string} type */
const isEnd = (type) => type === "tool-end" || type === "subagent-tool-end";
/** @param {string} type */
const isStart = (type) => type === "tool-start" || type === "subagent-tool-start";

/** What a call is known by: its card's subject (a read's file, a fetch's address), else its title, else its tool's name. @param {any} e */
const nameOf = (e) => String(e?.card?.subject || e?.card?.title || e?.name || "Picture").split("\n")[0].slice(0, NAME_CHARS);

/**
 * @param {{ fileOf: (runId: string) => string, written: (runId: string) => Promise<unknown> | null }} o  a run's log, and
 *   the promise that what was asked of it so far is on the disk (null where nothing waits)
 */
export function createRunSeen({ fileOf, written }) {
  /** @type {Map<string, { bytes: number, seen: Seen[] }>} each run's pictures, and how far its log was read */
  const known = new Map();
  /** @type {Map<string, { now: Promise<Seen[]>, next: Promise<Seen[]> | null }>} the reads under way, and the one each has after it */
  const reading = new Map();

  /** The line around a place in `buf`, without its newline. @param {Buffer} buf @param {number} at */
  const lineAt = (buf, at) => {
    const end = buf.indexOf(10, at);
    return buf.subarray(buf.lastIndexOf(10, at) + 1, end < 0 ? buf.length : end);
  };
  /** @param {Buffer} line @returns {any} */
  const parsed = (line) => {
    try {
      return JSON.parse(line.toString("utf8"));
    } catch {
      return null;
    }
  };
  /**
   * The start of a call whose end begins at `before`, looked for up the log a stretch at a time: the loop's own end
   * carries no card, its start does.
   * @param {import("node:fs/promises").FileHandle} fh @param {string} id @param {number} before
   */
  const startOf = async (fh, id, before) => {
    const needle = Buffer.from(`"id":${JSON.stringify(id)}`);
    const stop = Math.max(0, before - START_BACK);
    // What the last stretch began with: the end of a line that begins in the next one up.
    let rest = Buffer.alloc(0);
    for (let to = before; to > stop; ) {
      const from = Math.max(stop, to - CHUNK);
      const chunk = Buffer.allocUnsafe(to - from);
      const { bytesRead } = await fh.read(chunk, 0, chunk.length, from);
      const buf = Buffer.concat([chunk.subarray(0, bytesRead), rest]);
      const whole = from === 0 ? 0 : buf.indexOf(10) + 1;
      for (let at = buf.lastIndexOf(needle); at >= whole; at = at > 0 ? buf.lastIndexOf(needle, at - 1) : -1) {
        const e = parsed(lineAt(buf, at));
        if (e && e.id === id && isStart(e.type)) return e;
      }
      rest = Buffer.from(buf.subarray(0, whole));
      to = from;
    }
    return null;
  };

  /** A run's pictures as its log says them now; as they were read last where it cannot be read, and none once it is gone. @param {string} runId @returns {Promise<Seen[]>} */
  const read = async (runId) => {
    try {
      return await readOn(runId);
    } catch (/** @type {any} */ e) {
      if (e?.code === "ENOENT") known.delete(runId);
      return known.get(runId)?.seen ?? [];
    }
  };
  /** @param {string} runId @returns {Promise<Seen[]>} */
  const readOn = async (runId) => {
    await written(runId);
    const file = fileOf(runId);
    const st = await stat(file);
    const had = known.get(runId);
    // A log shorter than what was read of it is another one under the same name.
    const at = had && had.bytes <= st.size ? had : { bytes: 0, seen: [] };
    known.delete(runId);
    known.set(runId, at);
    for (const old of known.keys()) {
      if (known.size <= RUNS_KEPT) break;
      known.delete(old);
    }
    if (at.bytes === st.size) return at.seen;
    const fh = await open(file, "r");
    try {
      let carry = Buffer.alloc(0);
      while (at.bytes + carry.length < st.size) {
        const chunk = Buffer.allocUnsafe(Math.min(CHUNK, st.size - at.bytes - carry.length));
        const { bytesRead } = await fh.read(chunk, 0, chunk.length, at.bytes + carry.length);
        if (!bytesRead) break;
        const buf = Buffer.concat([carry, chunk.subarray(0, bytesRead)]);
        // A last line with no newline yet is the next read's.
        const whole = buf.lastIndexOf(10) + 1;
        /** @type {Seen[]} */
        const more = [];
        for (let i = buf.indexOf(PICTURES); i >= 0 && i < whole; i = buf.indexOf(PICTURES, i)) {
          const line = lineAt(buf, i);
          const e = parsed(line);
          const start = line.byteOffset - buf.byteOffset;
          if (e && isEnd(e.type) && Array.isArray(e.images)) {
            const name = nameOf(e.card || !e.id ? e : ((await startOf(fh, String(e.id), at.bytes + start)) ?? e));
            for (const im of e.images) if (im?.ref) more.push({ ref: String(im.ref), name, at: Number(e.ts) || 0 });
          }
          i = start + line.length;
        }
        // Noted together, so a read that fails half way is taken up again where the last whole stretch ended.
        at.seen.push(...more);
        at.bytes += whole;
        carry = Buffer.from(buf.subarray(whole));
      }
    } finally {
      await fh.close().catch(() => {});
    }
    return at.seen;
  };

  /**
   * The pictures a run's calls handed their model, in the order the calls ended — its own calls' and its sub-agents' —,
   * current with its log as this is asked; none where the run keeps no log any more. One read of a log at a time: those
   * asked while one is on its way share the next, as the one before it may have passed what they ask for.
   * @param {string} runId @returns {Promise<Seen[]>}
   */
  return function seenIn(runId) {
    const under = reading.get(runId);
    if (under) return (under.next ??= under.now.then(() => seenIn(runId), () => seenIn(runId)));
    const now = read(runId).finally(() => reading.delete(runId));
    reading.set(runId, { now, next: null });
    return now;
  };
}
