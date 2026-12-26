// @ts-check
// What two Filaments say to each other as a chat and its project go on at another machine (the owner's of 12-23), pure:
// one frame — a head in JSON, then raw bytes — is every request and every answer (http/admin/move.js), so a pack of
// small files or a block of a large one goes as it is, with no base64 and no request per file. Here are its sizes, the
// paths a frame may name, and the names a system cannot hold.

/** The wire both sides speak; another number is refused before anything is sent. 2: a chat's memories go by lasting names (services/memory/claim-sync.js). */
export const MOVE_WIRE = 2;
/** What a ticket starts with: the secret that opens one transfer's door, and nothing else (services/move/tickets.js). */
export const TICKET_PREFIX = "fmt_";
/** A transfer's id, made by the side that asks for it. @param {unknown} v @returns {v is string} */
export const isTransfer = (v) => typeof v === "string" && /^[0-9a-f]{32}$/.test(v);

/**
 * The most a pack of small files holds, and a large file's block, in bytes: at this size a slow link still answers each
 * request in time, and a cut costs one of them.
 */
export const UNIT_BYTES = 1024 * 1024;
/** The most files in one pack, and the most characters of names it carries. */
export const PACK_FILES = 512;
export const PACK_NAMES = 128 * 1024;
/** The most rows in one page of a folder's list, and the most characters. */
export const ROWS_PAGE = 2000;
export const ROWS_CHARS = 1024 * 1024;
/** The largest frame taken, its head and bytes together. */
export const FRAME_MOST = 6 * 1024 * 1024;
/** How long one request may take, start to end. A step that takes longer says it is at work, and is asked again. */
export const REQUEST_MS = 60_000;

/** The most files a failure names over the wire, or to the person; the rest are counted. */
export const NAMED_MOST = 50;
/**
 * Why a copy could not go on, in words, with a code of its own and the files it is about. It crosses the wire as it is.
 * @param {string} message @param {string} code @param {{ path: string, why?: string, code?: string }[]} [files]
 * @param {number} [more]  how many files besides
 * @returns {Error & { code: string, files: { path: string, why?: string, code?: string }[], more: number }}
 */
export const copyFailure = (message, code, files = [], more = 0) =>
  Object.assign(new Error(message), { code, files: files.slice(0, NAMED_MOST), more: more + Math.max(0, files.length - NAMED_MOST) });
/** Whether a write failed for want of room on its drive: a file's, or a database's (SQLITE_FULL). @param {any} e */
export const noRoom = (e) => e?.code === "ENOSPC" || e?.code === "EDQUOT" || (e?.code === "ERR_SQLITE_ERROR" && e.errcode === 13);
/** A failure as an answer's head carries it. @param {any} e */
export const failureHead = (e) => ({ error: String(e?.message || e), code: noRoom(e) ? "ENOSPC" : String(e?.code || "FAILED"), ...(e?.files?.length ? { files: e.files, more: e.more || 0 } : {}) });

/**
 * One frame: the lengths of its head and bytes, then both. @param {any} head @param {Uint8Array | null} [body]
 * @returns {Buffer}
 */
export function frameOf(head, body = null) {
  const h = Buffer.from(JSON.stringify(head));
  const b = body ?? new Uint8Array(0);
  const out = Buffer.allocUnsafe(8 + h.length + b.length);
  out.writeUInt32LE(h.length, 0);
  out.writeUInt32LE(b.length, 4);
  h.copy(out, 8);
  out.set(b, 8 + h.length);
  return out;
}

/**
 * A frame read whole; null for bytes that are none. Its body is a view of `buf`. @param {Buffer} buf
 * @returns {{ head: any, body: Buffer } | null}
 */
export function readFrame(buf) {
  if (buf.length < 8) return null;
  const h = buf.readUInt32LE(0);
  const b = buf.readUInt32LE(4);
  if (buf.length !== 8 + h + b) return null;
  try {
    const head = JSON.parse(buf.toString("utf8", 8, 8 + h));
    return head && typeof head === "object" && !Array.isArray(head) ? { head, body: buf.subarray(8 + h) } : null;
  } catch {
    return null;
  }
}

/**
 * Frames taken out of a stream of bytes as they come, each handed on whole. A frame past `most` ends in an error.
 * @param {(head: any, body: Buffer) => void} each @param {number} [most]
 * @returns {(chunk: Buffer) => void}
 */
export function frameReader(each, most = FRAME_MOST) {
  const lens = Buffer.allocUnsafe(8);
  /** @type {Buffer | null} */
  let rest = null;
  let headBytes = 0;
  let at = 0;
  return (chunk) => {
    for (let i = 0; i < chunk.length; ) {
      const into = rest ?? lens;
      const n = Math.min(into.length - at, chunk.length - i);
      chunk.copy(into, at, i, i + n);
      at += n;
      i += n;
      if (at < into.length) continue;
      at = 0;
      if (!rest) {
        headBytes = lens.readUInt32LE(0);
        const all = headBytes + lens.readUInt32LE(4);
        if (all > most || !headBytes) throw new Error(`a frame of ${all} bytes is no frame of a move`);
        // Memory of its own, whole: its bytes go on to a worker's thread without a copy.
        rest = Buffer.allocUnsafeSlow(all);
        continue;
      }
      const whole = rest;
      rest = null;
      each(JSON.parse(whole.toString("utf8", 0, headBytes)), whole.subarray(headBytes));
    }
  };
}

/**
 * Whether a path from the other machine names one place under its root on any system: its root's key, then names apart
 * by `/`, none of them empty, `.`, `..` or holding a NUL. What this system cannot hold is `nameTrouble`'s.
 * @param {unknown} p @returns {p is string}
 */
export function isWirePath(p) {
  if (typeof p !== "string" || !p || p.length > 8192 || p.includes("\0") || !(/** @type {any} */ (p).isWellFormed?.() ?? true)) return false;
  const names = p.split("/");
  return names.length > 1 && /^[a-z0-9-]{1,40}$/.test(names[0]) && names.every((n) => n !== "" && n !== "." && n !== "..");
}

const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3]|conin\$|conout\$)(?:\..*)?$/i;
/**
 * Why a system cannot hold a file or folder of this name, in words; "" where it can.
 * @param {string} name @param {string} platform  as Node names it
 */
export function nameTrouble(name, platform) {
  if (platform === "win32") {
    const mark = /[<>:"|?*\\\u0000-\u001f]/.exec(name)?.[0];
    if (mark) return mark < " " ? "its name holds a control character, which Windows takes in none" : `its name holds ${mark}, which Windows takes in none`;
    if (/[. ]$/.test(name)) return "its name ends in a dot or a space, which Windows drops";
    if (WINDOWS_RESERVED.test(name)) return "Windows keeps its name for a device";
    return name.length > 255 ? "its name is longer than 255 characters" : "";
  }
  if (platform === "darwin") return name.length > 255 ? "its name is longer than 255 characters" : "";
  return Buffer.byteLength(name) > 255 ? "its name is longer than 255 bytes" : "";
}

/** The most characters, rows and levels of what another machine says for a person to read: a path is no longer, a sheet no deeper. */
const [HEARD_CHARS, HEARD_ROWS, HEARD_DEEP] = [4096, 2000, 8];
/**
 * What another machine says for this one's page and its agents, as far as they take it: plain values, each string of one
 * line, none without end. Paired is no word on what a program there sends. @param {any} v @param {number} [deep] @returns {any}
 */
export function asHeard(v, deep = 0) {
  if (typeof v === "string") return v.slice(0, HEARD_CHARS).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ");
  if (typeof v === "number" || typeof v === "boolean" || v === null) return v;
  if (typeof v !== "object" || deep >= HEARD_DEEP) return null;
  if (Array.isArray(v)) return v.slice(0, HEARD_ROWS).map((x) => asHeard(x, deep + 1));
  return Object.fromEntries(Object.entries(v).slice(0, HEARD_ROWS).filter(([k]) => k !== "__proto__").map(([k, x]) => [asHeard(k), asHeard(x, deep + 1)]));
}

/** Whether a system takes two names apart by case alone, or by how an accent is written, for one. @param {string} platform */
export const foldsNames = (platform) => platform === "win32" || platform === "darwin";
/** A path as such a system tells it from another. @param {string} path */
export const foldedPath = (path) => path.normalize("NFC").toLowerCase();

/**
 * Whether a link's target stays inside its root: a path relative to the link's own folder, that climbs no higher than
 * the root. @param {string} path  the link's, from its root's key @param {unknown} target @returns {target is string}
 */
export function linkStays(path, target) {
  if (typeof target !== "string" || !target || target.length > 4096 || target.includes("\0") || target.includes("\\") || target.startsWith("/") || /^[A-Za-z]:/.test(target)) return false;
  let depth = path.split("/").length - 2;
  for (const n of target.split("/")) {
    if (n === "..") depth--;
    else if (n && n !== ".") depth++;
    if (depth < 0) return false;
  }
  return true;
}

/** Of some paths as the wire names them, those in a folder of it, from that folder. @param {string} folder @param {readonly string[]} paths */
export const underOf = (folder, paths) => paths.filter((p) => p.startsWith(`${folder}/`)).map((p) => p.slice(folder.length + 1));

/** A branch or a tag as git names it. @param {any} v */
export const isRef = (v) => typeof v === "string" && /^refs\/[^\s~^:?*[\\\x00-\x1f\x7f]+$/.test(v) && !/\.\.|@\{|\/\/|\/$|\.lock(?:\/|$)/.test(v);
/** A commit or a tree. @param {any} v */
export const isSha = (v) => /^[0-9a-f]{40,64}$/.test(v);
/**
 * What one of two repositories has in common with the other: the chat's branches, each at the commit both had it on last
 * (`refs`), and by the name the other has it by where that is another (`names`).
 * @typedef {{ refs: Record<string, string>, names: Record<string, string> }} Common
 */
/** …as the other has it, from its word. @param {any} c @returns {Common | null} */
export function commonThere(c) {
  if (!c?.refs) return null;
  const names = Object.fromEntries(Object.entries(c.names ?? {}).filter(([here, there]) => isRef(here) && isRef(there)));
  return {
    refs: Object.fromEntries(Object.entries(c.refs).filter(([ref, sha]) => isRef(ref) && isSha(sha)).map(([ref, sha]) => [names[ref] ?? ref, String(sha)])),
    names: Object.fromEntries(Object.entries(names).map(([here, there]) => [there, here])),
  };
}
