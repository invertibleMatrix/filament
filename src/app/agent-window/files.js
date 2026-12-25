// @ts-check
// A coding agent's session file, read for its window: from its newest whole request on at first — found from the
// file's end, as a long chat's file is hundreds of megabytes —, then only what was written since. The stretches before
// it are read once, when they are asked for. Every read gives way between blocks.
import { open, stat } from "node:fs/promises";
import { claudeCut, claudeGives, claudeNeeds, claudeReader, claudeStart, claudeWords } from "./claude.js";
import { codexReader, codexStart, codexWords } from "./codex.js";
/** @typedef {import("./pieces.js").Piece} Piece */

const BLOCK = 1 << 20;
/** The longest line read: past it, a line is passed over (a picture's request, no text). */
const LINE_MAX = 64 << 20;
const NEWLINE = 10;

/** @param {import("node:fs/promises").FileHandle} fd @param {number} off @param {number} len */
async function bytesAt(fd, off, len) {
  const buf = Buffer.allocUnsafe(len);
  const { bytesRead } = await fd.read(buf, 0, len, off);
  return buf.subarray(0, bytesRead);
}

/**
 * The whole lines of a stretch of the file, in order. @param {import("node:fs/promises").FileHandle} fd @param {number} from @param {number} to
 * @param {(line: string, off: number, len: number) => void} each @returns {Promise<number>}  where the next line begins
 */
async function eachLine(fd, from, to, each) {
  let pos = from;
  let start = from;
  /** @type {Buffer[]} */
  let carry = [];
  let held = 0;
  while (pos < to) {
    const buf = await bytesAt(fd, pos, Math.min(BLOCK, to - pos));
    if (!buf.length) break;
    let at = 0;
    for (;;) {
      const nl = buf.indexOf(NEWLINE, at);
      if (nl < 0) break;
      const piece = buf.subarray(at, nl);
      const len = held + piece.length;
      if (len <= LINE_MAX) each(carry.length ? Buffer.concat([...carry, piece]).toString("utf8") : piece.toString("utf8"), start, len);
      start = pos + nl + 1;
      at = nl + 1;
      carry = [];
      held = 0;
    }
    if (at < buf.length) {
      held += buf.length - at;
      if (held <= LINE_MAX) carry.push(Buffer.from(buf.subarray(at)));
      else carry = [];
    }
    pos += buf.length;
  }
  return start;
}

/**
 * The newest line of a kind, looked for from the file's end. @param {import("node:fs/promises").FileHandle} fd @param {number} size
 * @param {(line: string) => boolean} is @returns {Promise<{ off: number, line: string } | null>}
 */
async function lastLine(fd, size, is) {
  let end = size;
  for (let step = 4 * BLOCK; end > 0; step = Math.min(step * 2, 32 * BLOCK)) {
    const from = Math.max(0, end - step);
    // A block begins inside a line, which the block before it ends: read from the first whole one.
    let first = from;
    if (from > 0) {
      const head = await bytesAt(fd, from, Math.min(BLOCK, size - from));
      const nl = head.indexOf(NEWLINE);
      if (nl < 0) continue; // one line longer than a block: a longer step takes it in
      first = from + nl + 1;
    }
    /** @type {{ off: number, line: string } | null} */
    let found = null;
    if (first < end) await eachLine(fd, first, end, (line, off) => void (is(line) && (found = { off, line })));
    if (found) return found;
    if (from === 0) return null;
    end = first < end ? first : end;
  }
  return null;
}

const KINDS = Object.freeze({
  "claude-code": { reader: claudeReader, words: claudeWords, starts: claudeStart },
  codex: { reader: codexReader, words: codexWords, starts: codexStart },
});
/** The agents whose session file is read. @param {string | null | undefined} agent @returns {agent is keyof typeof KINDS} */
export const readsWindow = (agent) => !!agent && Object.hasOwn(KINDS, agent);

/** Where to read from for the window as it is: its newest whole request, and what it names of the lines before it. @param {import("node:fs/promises").FileHandle} fd @param {number} size @param {keyof typeof KINDS} agent */
async function startOf(fd, size, agent) {
  const found = await lastLine(fd, size, KINDS[agent].starts);
  if (!found) return 0;
  if (agent === "codex") return found.off;
  // What it names stands in the lines before it, back to the compaction it follows at the most: a message the
  // transcript holds has no line of its own to be found by.
  const needs = new Set(claudeNeeds(found.line));
  let end = found.off;
  let from = end;
  for (let step = 8 * BLOCK, cut = false; end > 0 && needs.size && !cut; step *= 2) {
    const at = Math.max(0, end - step);
    let first = at;
    if (at > 0) {
      const nl = (await bytesAt(fd, at, Math.min(BLOCK, size - at))).indexOf(NEWLINE);
      if (nl < 0) continue;
      first = at + nl + 1;
    }
    let least = end;
    await eachLine(fd, first, end, (line, off) => {
      const h = claudeGives(line);
      if (h) {
        if (needs.delete(h) && !cut) least = Math.min(least, off);
      } else if (claudeCut(line)) {
        cut = true;
        least = off;
      }
    });
    from = Math.min(from, least);
    end = first;
    if (at === 0 && !cut) return 0;
  }
  return from;
}

/**
 * A session file read for its window, kept up as it grows. @param {string} file
 * @param {{ agent: keyof typeof KINDS, whose?: string, mine?: import("./pieces.js").Mine }} o
 */
export function sessionFile(file, { agent, whose, mine }) {
  const kind = KINDS[agent];
  let reader = kind.reader({ whose, mine });
  let pos = -1;
  let begun = 0;
  let stamp = "";
  /** @type {Promise<unknown>} */
  let reading = Promise.resolve();
  /** The stretches before the one read from, once asked for. @type {import("./claude.js").Stretch[] | null} */
  let earlier = null;
  /** @template T @param {() => Promise<T>} job @returns {Promise<T>} */
  const inTurn = (job) => {
    const next = reading.then(job, job);
    reading = next.catch(() => {});
    return next;
  };
  const refresh = () => inTurn(async () => {
    const s = await stat(file);
    const id = `${s.dev}:${s.ino}`;
    if (pos >= 0 && (id !== stamp || s.size < pos)) {
      reader = kind.reader({ whose, mine });
      pos = -1;
      earlier = null;
    }
    if (pos === s.size) return;
    const fd = await open(file, "r");
    try {
      if (pos < 0) {
        begun = await startOf(fd, s.size, agent);
        stamp = id;
        pos = begun;
      }
      pos = await eachLine(fd, pos, s.size, (line, off, len) => reader.push(line, off, len));
    } finally {
      await fd.close();
    }
  });
  return {
    refresh,
    window: () => reader.window(),
    /** The stretches since the one the window began in; `all`, those before it too, read once. @param {{ all?: boolean }} [o] */
    async stretches({ all = false } = {}) {
      if (all && begun > 0 && !earlier) {
        await inTurn(async () => {
          if (earlier) return;
          const back = kind.reader({ whose, mine, lean: true });
          const fd = await open(file, "r");
          try {
            await eachLine(fd, 0, begun, (line, off, len) => back.push(line, off, len));
            for (const o of back.owed()) if (o.len <= LINE_MAX) o.tell((await bytesAt(fd, o.off, o.len)).toString("utf8"));
          } finally {
            await fd.close();
          }
          earlier = back.stretches();
        });
      }
      return [...(earlier || []), ...reader.stretches()];
    },
    /** Whether stretches stand before those read. */
    more: () => begun > 0 && !earlier,
    /** A piece's words, by its place. @param {string} ref */
    async words(ref) {
      const m = /^(\d+)-(\d+)(?:\.(.*))?$/.exec(ref);
      if (!m) return null;
      const [off, len] = [Number(m[1]), Number(m[2])];
      const s = await stat(file);
      if (len > LINE_MAX || off + len > s.size) return null;
      const fd = await open(file, "r");
      try {
        return kind.words((await bytesAt(fd, off, len)).toString("utf8"), (m[3] || "").split("."));
      } catch {
        return null;
      } finally {
        await fd.close();
      }
    },
  };
}
