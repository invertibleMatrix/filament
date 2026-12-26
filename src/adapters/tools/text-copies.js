// @ts-check
// Copies of what files held as agents saw them (hands.js `Sightings`), which a change is told against: each once,
// however many agents saw it, packed on the thread pool, the least recently used past one bound for all of them. An
// agent whose copy is gone is asked for one more read, as for a file too big to copy. Held per agent and as text, a
// day's sub-agents kept about a gigabyte of the same few files (12-26).
import { deflateRaw, inflateRawSync } from "node:zlib";

/** The most bytes the copies take, packed. */
export const COPIES_BYTES = 48 * 1024 * 1024;
/** Shorter than this, a copy is kept as it is. */
const PACK_FROM = 1024;

/** @param {{ most?: number }} [o] */
export function createTextCopies({ most = COPIES_BYTES } = {}) {
  /** @type {Map<string, { bytes: Buffer, packed: boolean }>} */
  const all = new Map();
  let held = 0;
  /** @param {string} key */
  const drop = (key) => {
    const c = all.get(key);
    if (!c) return;
    held -= c.bytes.length;
    all.delete(key);
  };
  /** @param {string} key @param {{ bytes: Buffer, packed: boolean }} c */
  const put = (key, c) => {
    all.set(key, c);
    held += c.bytes.length;
    while (held > most) drop(/** @type {string} */ (all.keys().next().value));
  };
  return {
    /**
     * A file's bytes kept as text, by what tells them from any other's (their sum and length): its key.
     * @param {string} sum @param {Buffer} bytes @returns {string}
     */
    keep(sum, bytes) {
      const key = `${sum}:${bytes.length}`, had = all.get(key);
      if (had) {
        all.delete(key);
        all.set(key, had);
        return key;
      }
      const c = { bytes, packed: false };
      put(key, c);
      if (bytes.length >= PACK_FROM)
        deflateRaw(bytes, { level: 4 }, (e, out) => {
          // Dropped or used meanwhile: what is there now says where it goes.
          if (e || out.length >= bytes.length || all.get(key) !== c) return;
          held -= c.bytes.length - out.length;
          // One of its own length: zlib's is a view of a chunk that may be far larger.
          const own = Buffer.allocUnsafeSlow(out.length);
          out.copy(own);
          [c.bytes, c.packed] = [own, true];
        });
      return key;
    },
    /** What it held, null where the copy is gone. @param {string | null | undefined} key @returns {string | null} */
    text(key) {
      const c = key ? all.get(key) : undefined;
      if (!c || !key) return null;
      all.delete(key);
      all.set(key, c);
      return (c.packed ? inflateRawSync(c.bytes) : c.bytes).toString("utf8");
    },
    /** For the server's census of its memory. */
    memory: () => ({ copies: all.size, bytes: held }),
  };
}

/** The server's one store of them. */
export const textCopies = createTextCopies();
