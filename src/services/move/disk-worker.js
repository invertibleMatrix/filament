// @ts-check
// The copier's hands on the disk (copier.js): a thread that reads units of a folder — a pack of small files, a block of
// a large one — with each one's SHA-256, or that puts units another machine sent where they go, only where their bytes
// are those their hash says and every folder on the way is a folder. Each call is synchronous, so a thread is one hand:
// several run side by side, and the process they are in answers meanwhile.
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { dirname, join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import * as zlib from "node:zlib";
import { inEnds } from "../../core/line-ends.js";
import { removeEmptyDirSync } from "../../files/remove-tree.js";
import { longPath } from "./scan.js";

const hashOf = (/** @type {Uint8Array} */ b) => createHash("sha256").update(b).digest();
const { zstdCompressSync: press, zstdDecompressSync: unpress, constants: Z } = /** @type {any} */ (zlib);
/** A unit's first part, and one from its middle, tried before the whole is pressed. */
const TRY_BYTES = 64 * 1024;

/** A unit pressed where a try on two parts of it saves a tenth; null where it goes as it is. @param {Uint8Array} b */
function pressed(b) {
  if (!press || b.length < 512) return null;
  const o = { params: { [Z.ZSTD_c_compressionLevel]: 1 } };
  const mid = b.length >> 1;
  const saves = (/** @type {Uint8Array} */ part) => press(part, o).length < part.length * 0.9;
  if (!saves(b.subarray(0, TRY_BYTES)) && !saves(b.subarray(mid, mid + TRY_BYTES))) return null;
  const c = press(b, o);
  return c.length < b.length * 0.95 ? c : null;
}

/** Whether a file runs by its first bytes: Windows keeps no such mark, and another system asks for one. @param {Uint8Array} b */
const runs = (b) => {
  if (b[0] === 0x23 && b[1] === 0x21) return true; // #!
  const four = b.length > 4 ? ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0 : 0;
  return four === 0x7f454c46 || four === 0xfeedfacf || four === 0xcffaedfe || four === 0xcafebabe;
};

/** `n` bytes of an open file from `pos`; fewer where it ends before. @param {number} fd @param {number} n @param {number} pos */
function bytesOf(fd, n, pos) {
  const b = Buffer.allocUnsafeSlow(n);
  let at = 0;
  while (at < n) {
    const r = fs.readSync(fd, b, at, n - at, pos + at);
    if (!r) break;
    at += r;
  }
  return b.subarray(0, at);
}

/** An open file's hash as a copy names it: a small one's bytes, a large one's blocks' hashes. @param {number} fd @param {number} size @param {number} unit */
function shaOf(fd, size, unit) {
  const h = createHash("sha256");
  for (let pos = 0; pos < size; pos += unit) {
    const b = bytesOf(fd, Math.min(unit, size - pos), pos);
    h.update(size > unit ? hashOf(b) : b);
  }
  return h.digest();
}

/** Whether an open file is still the one the scan saw. @param {fs.Stats} st @param {{ size: number, mtime: number }} f */
const same = (st, f) => st.size === f.size && st.mtimeMs === f.mtime;

/** @param {any} m */
function read(m) {
  /** @type {{ id: number, files: any[], moved: { path: string, why: string }[], sha?: Uint8Array, body: Uint8Array | null, z?: true, skip?: true }} */
  const out = { id: m.id, files: [], moved: [], body: null };
  /** @param {string} path @param {any} e */
  const failed = (path, e) => out.moved.push({ path, why: e?.code === "ENOENT" ? "gone" : String(e?.code || e?.message || e) });
  if (m.op === "pack") {
    const parts = [];
    for (const f of m.files) {
      let fd;
      try {
        fd = fs.openSync(longPath(f.at), "r");
        const b = bytesOf(fd, f.size, 0);
        if (b.length !== f.size || !same(fs.fstatSync(fd), f)) out.moved.push({ path: f.path, why: "changed" });
        else {
          const sha = hashOf(b).toString("hex");
          const same = f.has === sha; // the other side holds these very bytes: its name and hash go, they do not
          out.files.push({ path: f.path, size: f.size, mtime: f.mtime, mode: process.platform === "win32" && runs(b) ? f.mode | 0o111 : f.mode, sha, ...(same ? { same } : {}) });
          if (!same) parts.push(b);
        }
      } catch (e) {
        failed(f.path, e);
      } finally {
        if (fd != null) fs.closeSync(fd);
      }
    }
    out.body = parts.length ? Buffer.concat(parts) : null;
  } else {
    let fd;
    try {
      fd = fs.openSync(longPath(m.at), "r");
      // A large file that changes meanwhile sends its blocks all the same: the next pass sends the ones that differ.
      const b = bytesOf(fd, m.len, m.from);
      if (b.length !== m.len) out.moved.push({ path: m.path, why: "changed" });
      else {
        out.sha = hashOf(b);
        if (m.has && Buffer.compare(out.sha, m.has) === 0) out.skip = true;
        else out.body = b;
      }
    } catch (e) {
      failed(m.path, e);
    } finally {
      if (fd != null) fs.closeSync(fd);
    }
  }
  const c = out.body && m.press ? pressed(out.body) : null;
  if (c) {
    out.body = c;
    out.z = true;
  }
  return out;
}

/** …of bytes that are read already. @param {Uint8Array} b @param {number} unit */
function shaOfBytes(b, unit) {
  if (b.length <= unit) return hashOf(b);
  const h = createHash("sha256");
  for (let pos = 0; pos < b.length; pos += unit) h.update(hashOf(b.subarray(pos, pos + unit)));
  return h.digest();
}

/** Files hashed where they stand (`at`): one that is no more the one that was looked at is `moved`. @param {any} m */
function hashed(m) {
  /** @type {{ id: number, files: { path: string, sha: Uint8Array }[], moved: string[] }} */
  const out = { id: m.id, files: [], moved: [] };
  for (const f of m.files) {
    let fd;
    try {
      fd = fs.openSync(longPath(f.at), "r");
      const sha = same(fs.fstatSync(fd), f) ? shaOf(fd, f.size, m.unit) : null;
      if (sha && same(fs.fstatSync(fd), f)) out.files.push({ path: f.path, sha });
      else out.moved.push(f.path);
    } catch {
      out.moved.push(f.path);
    } finally {
      if (fd != null) fs.closeSync(fd);
    }
  }
  return out;
}

/** The folders this thread found to be folders, under their root. @type {Set<string>} */
let folders = new Set();
/**
 * A folder made under a root, each one on the way a folder and no link: what is written in it lands there.
 * @param {string} root @param {string} rel
 */
function folderIn(root, rel) {
  const full = rel ? join(root, rel) : root;
  if (folders.has(full)) return full;
  if (rel) folderIn(root, dirname(rel) === "." ? "" : dirname(rel));
  try {
    fs.mkdirSync(longPath(full), rel ? {} : { recursive: true });
  } catch (/** @type {any} */ e) {
    if (e?.code !== "EEXIST") throw e;
  }
  if (!fs.lstatSync(longPath(full)).isDirectory()) throw Object.assign(new Error(`${rel || root} is no folder`), { code: "ENOTDIR" });
  folders.add(full);
  return full;
}

/** A file opened to be written, one that stands read-only put aside first. @param {string} to @param {number} flags */
function opened(to, flags) {
  const O = fs.constants;
  try {
    return fs.openSync(longPath(to), flags | (O.O_NOFOLLOW ?? 0), 0o600);
  } catch (/** @type {any} */ e) {
    if (e?.code !== "EACCES" && e?.code !== "EPERM") throw e;
    fs.chmodSync(longPath(to), 0o600);
    return fs.openSync(longPath(to), flags | (O.O_NOFOLLOW ?? 0), 0o600);
  }
}

/**
 * Which file an open one is, whatever stands under its name since: by its number, and by when it was made where a number
 * is given again. macOS gives none again, and moves that time as the file's own is set. @param {number} fd
 */
function fileOf(fd) {
  const s = fs.fstatSync(fd, { bigint: true });
  return process.platform === "darwin" ? String(s.ino) : `${s.ino}:${s.birthtimeNs}`;
}
/** @param {number} fd @param {Uint8Array} b @param {number} pos */
function put(fd, b, pos) {
  for (let at = 0; at < b.length; ) at += fs.writeSync(fd, b, at, b.length - at, pos + at);
}

/** What ends the work whatever file it was on: a full disk, one that writes nothing. */
const STOPS = new Set(["ENOSPC", "EDQUOT", "EROFS", "EIO"]);

/** @param {any} m */
function write(m) {
  const O = fs.constants;
  /** A path's place here, its folder there or (`make`) made. @param {string} path @param {boolean} [make] */
  const placeOf = (path, make = true) => {
    const cut = path.indexOf("/");
    const base = m.roots[path.slice(0, cut)];
    const rel = path.slice(cut + 1);
    if (make) folderIn(base, dirname(rel) === "." ? "" : dirname(rel));
    return join(base, rel);
  };
  /** Each of a list by itself: one that fails is named with its code, and the rest go on. @type {{ path: string, code: string }[]} */
  const failed = [];
  /** @param {{ path: string }[]} list @param {(f: any) => void} work */
  const each = (list, work) => {
    for (const f of list) {
      try {
        work(f);
      } catch (/** @type {any} */ e) {
        if (STOPS.has(e?.code)) throw e;
        failed.push({ path: f.path, code: String(e?.code || e?.message || e) });
      }
    }
    return { id: m.id, failed };
  };
  if (m.op === "forget") {
    folders = new Set();
    return { id: m.id };
  }
  if (m.op === "folders") return each(m.files, (f) => void folderIn(m.roots[f.path.slice(0, f.path.indexOf("/"))], f.path.slice(f.path.indexOf("/") + 1)));
  if (m.op === "gone") {
    // What another version of the list had, taken away: a file or link by itself, a folder only where it is empty.
    return each(m.files, (f) => {
      const at = longPath(placeOf(f.path, false));
      const st = fs.lstatSync(at, { throwIfNoEntry: false });
      if (!st) return;
      if (st.isDirectory()) return removeEmptyDirSync(at);
      try {
        fs.unlinkSync(at);
      } catch (/** @type {any} */ e) {
        if (e?.code !== "EPERM" && e?.code !== "EACCES") throw e;
        fs.chmodSync(at, 0o600);
        fs.unlinkSync(at);
      }
    });
  }
  if (m.op === "links") {
    return each(m.files, (f) => {
      const at = longPath(placeOf(f.path));
      if (fs.lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(at);
      try {
        fs.symlinkSync(f.target, at, f.dir ? "dir" : "file");
      } catch (/** @type {any} */ e) {
        // Windows lets not every account make a link; a folder's junction it lets all make, by its whole path.
        if (process.platform !== "win32" || e?.code !== "EPERM" || !f.dir) throw e;
        fs.symlinkSync(f.to, at, "junction");
      }
    });
  }
  if (m.op === "check") {
    // Whether what the journal says is here is: by its size, or (`deep`) every byte read again.
    return each(m.files, (f) => {
      const at = longPath(placeOf(f.path, false));
      const st = fs.lstatSync(at);
      if (!st.isFile() || st.size !== f.size) throw new Error("size");
      if (!m.deep) return;
      const fd = fs.openSync(at, "r");
      try {
        if (Buffer.compare(shaOf(fd, f.size, m.unit), f.sha)) throw new Error("bytes");
      } finally {
        fs.closeSync(fd);
      }
    });
  }
  if (m.op === "blocks") {
    // The blocks held of large files not whole yet, read again: each by its own hash.
    return each(m.files, (f) => {
      const fd = fs.openSync(longPath(placeOf(f.path, false)), "r");
      try {
        if (Buffer.compare(hashOf(bytesOf(fd, m.unit, f.i * m.unit)), f.sha)) throw new Error("bytes");
      } finally {
        fs.closeSync(fd);
      }
    });
  }
  if (m.op === "lend") {
    // A folder of this machine's gives its copy of a file: taken in as it is there, and hashed as it is here. One that
    // is not there, or of another size, lends nothing.
    /** @type {{ path: string, shas: Uint8Array[], file: string }[]} */
    const lent = [];
    for (const f of m.files) {
      for (const from of f.from) {
        try {
          const st = fs.lstatSync(longPath(from));
          if (!st.isFile() || st.size !== f.size) continue;
          const to = longPath(placeOf(f.path));
          if (fs.lstatSync(to, { throwIfNoEntry: false })?.isFile()) fs.chmodSync(to, 0o600);
          fs.copyFileSync(longPath(from), to, O.COPYFILE_FICLONE);
          const fd = fs.openSync(to, "r");
          try {
            if (fs.fstatSync(fd).size !== f.size) continue;
            /** @type {Uint8Array[]} */
            const shas = [];
            for (let pos = 0; pos < f.size; pos += m.unit) shas.push(hashOf(bytesOf(fd, Math.min(m.unit, f.size - pos), pos)));
            lent.push({ path: f.path, shas, file: fileOf(fd) });
          } finally {
            fs.closeSync(fd);
          }
          break;
        } catch (/** @type {any} */ e) {
          if (STOPS.has(e?.code)) throw e;
        }
      }
    }
    return { id: m.id, lent };
  }
  if (m.op === "ends") {
    /** @type {{ path: string, size: number, sha: Uint8Array | null }[]} */
    const files = [];
    for (const f of m.files) {
      const b = fs.readFileSync(longPath(f.at));
      if (b.length !== f.size) throw Object.assign(new Error(`${f.path} is not as it came`), { code: "GONE" });
      const own = inEnds(b, f.rule);
      if (own) {
        fs.mkdirSync(dirname(longPath(f.to)), { recursive: true });
        const fd = opened(f.to, O.O_WRONLY | O.O_CREAT | O.O_TRUNC);
        try {
          put(fd, own, 0);
          fs.futimesSync(fd, f.mtime / 1000, f.mtime / 1000);
          fs.fchmodSync(fd, f.mode);
          if (m.flush) fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
      }
      files.push({ path: f.path, size: own?.length ?? f.size, sha: own && shaOfBytes(own, m.unit) });
    }
    return { id: m.id, files };
  }
  if (m.op === "whole") {
    return each(m.files, (f) => {
      const fd = opened(placeOf(f.path), O.O_RDWR); // one taken away meanwhile is not made anew, with nothing in it
      try {
        if (f.in?.some((/** @type {string} */ file) => file !== fileOf(fd))) throw Object.assign(new Error("some of it was written in another file"), { code: "BLOCKS" });
        fs.ftruncateSync(fd, f.size);
        fs.futimesSync(fd, f.mtime / 1000, f.mtime / 1000);
        fs.fchmodSync(fd, f.mode);
        if (m.flush) fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    });
  }
  const b = m.z ? unpress(m.body, { maxOutputLength: m.raw }) : m.body;
  if (b.length !== m.raw) throw new Error("a unit's length is not what it says");
  if (m.op === "pack") {
    // Every hash before the first byte is written: a pack that came wrong leaves nothing.
    const parts = new Map();
    let at = 0;
    for (const f of m.files) {
      const part = b.subarray(at, (at += f.size));
      if (part.length !== f.size || hashOf(part).toString("hex") !== f.sha) throw Object.assign(new Error(`the bytes of ${f.path} are not what their hash says`), { code: "HASH" });
      parts.set(f.path, part);
    }
    return each(m.files, (f) => {
      const fd = opened(placeOf(f.path), O.O_WRONLY | O.O_CREAT | O.O_TRUNC);
      try {
        put(fd, parts.get(f.path), 0);
        fs.futimesSync(fd, f.mtime / 1000, f.mtime / 1000);
        fs.fchmodSync(fd, f.mode);
        if (m.flush) fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    });
  }
  if (hashOf(b).toString("hex") !== m.sha) throw Object.assign(new Error(`the bytes of ${m.path} at ${m.from} are not what their hash says`), { code: "HASH" });
  let file = "";
  const said = each([m], () => {
    const fd = opened(placeOf(m.path), O.O_RDWR | O.O_CREAT);
    try {
      put(fd, b, m.from);
      file = fileOf(fd);
    } finally {
      fs.closeSync(fd);
    }
  });
  return { ...said, file };
}

parentPort?.on("message", (m) => {
  /** @type {any} */
  let out;
  try {
    out = m.op === "hash" ? hashed(m) : workerData.role === "read" ? read(m) : write(m);
  } catch (/** @type {any} */ e) {
    out = { id: m.id, error: String(e?.message || e), code: e?.code || null };
  }
  // A body that fills its memory goes without a copy.
  const b = /** @type {Uint8Array | null | undefined} */ (out.body);
  if (b?.length && (b.byteOffset !== 0 || b.buffer.byteLength !== b.length)) out.body = new Uint8Array(b);
  parentPort?.postMessage(out, out.body?.length ? [out.body.buffer] : []);
});
