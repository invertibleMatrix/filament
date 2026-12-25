// @ts-check
// The dashboard and its docs, served from disk through an mtime-keyed cache: a file is re-read only when it changed
// on disk. Paths are confined by the same rules the routes give them — no `..`, docs by bare Markdown name only.
//
// A page names its own files — its scripts, its styles, its icon — under a stamp of the UI's files as they stand
// (`/ui/b/<stamp>/…`), and what those import is named relative to them, so under the stamp too: a file asked under the
// stamp of now is kept by the browser for good (`immutable`), and a file that changes changes the stamp, so the next
// page asks for it anew (the slowness of 11-02: each open asked for its 329 module files and styles again, 11 MB, through
// the six connections the page's reads wait on). The page itself is checked each time: it names the stamp.
import { readFileSync, realpathSync, statSync, watch as fsWatch } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants as zlibConstants, gzipSync } from "node:zlib";
import { sendJson } from "../app/pipeline/respond.js";
import { nearOf, pageFramePolicy } from "../core/artifacts.js";

const UI_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "ui");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};
const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".svg", ".md"]);
const COMPRESS_MIN_BYTES = 1024;
const BROTLI_OPTS = { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 } };
const ALIAS_CACHE_MAX = 2048;

/**
 * @typedef {{ mtimeMs: number, size: number, buf: Buffer, etag: string, br: Buffer | null, gz: Buffer | null,
 *   stampedStamp?: string, stampedBuf?: Buffer, stampedEtag?: string, stampedBr?: Buffer | null, stampedGz?: Buffer | null }} CachedFile
 */
/** @type {Map<string, CachedFile>} the file's own path, as the disk names it -> cached bytes + compressed variants */
const fileCache = new Map();
/** Requested file path -> canonical disk path while the UI watcher is active, eliminating per-hit stat/realpath syscalls. @type {Map<string, string>} */
const aliasCache = new Map();
/** Non-persistent watcher on UI_DIR that invalidates `uiStampCached`, `aliasCache`, and `fileCache` on any edit. */
let uiWatcher = null;
let uiWatchActive = false;
let uiWatchTried = false;
let uiWatchGen = 0;
let uiStampCached = "";

function ensureUiWatch() {
  if (uiWatchTried) return;
  uiWatchTried = true;
  try {
    const w = fsWatch(UI_DIR, { recursive: true, persistent: false }, () => {
      uiWatchGen += 1;
      uiStampCached = "";
      aliasCache.clear();
      fileCache.clear();
    });
    w.on("error", () => {
      uiWatchActive = false;
      uiStampCached = "";
      aliasCache.clear();
      try {
        w.close();
      } catch {}
    });
    uiWatcher = w;
    uiWatchActive = true;
  } catch {
    uiWatchActive = false;
  }
}

/** Resident static-file cache metrics for `services/memory-log.js` census. */
export function staticMemory() {
  let bytes = 0;
  for (const e of fileCache.values()) {
    bytes += e.buf.length;
    if (e.br) bytes += e.br.length;
    if (e.gz) bytes += e.gz.length;
    if (e.stampedBuf) bytes += e.stampedBuf.length;
    if (e.stampedBr) bytes += e.stampedBr.length;
    if (e.stampedGz) bytes += e.stampedGz.length;
  }
  return { files: fileCache.size, aliases: aliasCache.size, bytes };
}

/**
 * A file's bytes, read before anything is answered (HarnessV4_Overnight_Plan OV-D31), or the answer instead: a name
 * that is not on disk, or one that is a folder, is not found; a file that is there and cannot be read says why. The
 * cache keeps each file once, under the path the disk gives it: on Windows another case of its name, or its stream
 * spelled out (`::$DATA`), reaches the same file, and each spelling of an address anyone may ask would hold a copy.
 * While the `UI_DIR` watcher is active, repeat hits skip `statSync` and `realpathSync` completely.
 * @param {string} file  on disk @param {string} pathname  as asked, for the words @param {boolean} [underUi]
 * @returns {{ entry: CachedFile, real: string } | { status: number, error: string }}  `real`: the file as the disk names it
 */
function readCached(file, pathname, underUi = false) {
  if (underUi) {
    ensureUiWatch();
    if (uiWatchActive) {
      const real = aliasCache.get(file);
      if (real) {
        const hit = fileCache.get(real);
        if (hit) return { entry: hit, real };
      }
    }
  }
  try {
    const st = statSync(file);
    if (st.isDirectory()) return { status: 404, error: `not found: ${pathname} is a folder, not a page` };
    const key = realpathSync.native(file);
    const hit = fileCache.get(key);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
      if (underUi && uiWatchActive && aliasCache.size < ALIAS_CACHE_MAX) aliasCache.set(file, key);
      return { entry: hit, real: key };
    }
    const buf = readFileSync(file);
    /** @type {CachedFile} */
    const entry = {
      mtimeMs: st.mtimeMs,
      size: st.size,
      buf,
      etag: `"${st.size.toString(16)}-${Math.trunc(st.mtimeMs).toString(16)}"`,
      br: null,
      gz: null,
    };
    fileCache.set(key, entry);
    if (underUi && uiWatchActive && aliasCache.size < ALIAS_CACHE_MAX) aliasCache.set(file, key);
    return { entry, real: key };
  } catch (/** @type {any} */ e) {
    if (e?.code === "ENOENT") return { status: 404, error: "not found" };
    return { status: 500, error: `${pathname} cannot be read: ${e?.code || e?.message || e}` };
  }
}

/** Pick the best supported content-encoding for `req`, or "" when uncompressed. @param {import("node:http").IncomingMessage | null | undefined} req */
function pickEncoding(req) {
  if (!req?.headers) return "";
  const raw = req.headers["accept-encoding"];
  const accept = Array.isArray(raw) ? raw.join(",") : String(raw || "");
  if (!accept) return "";
  const lower = accept.toLowerCase();
  if (/\bbr\b/.test(lower)) return "br";
  if (/\bgzip\b/.test(lower)) return "gzip";
  return "";
}

/**
 * @param {import("node:http").ServerResponse} res @param {string} pathname
 * @param {any} [opts]
 */
export function serveDoc(res, pathname, opts = undefined) {
  const req = opts && typeof opts === "object" ? opts.req ?? null : null;
  const name = pathname.slice("/docs/".length);
  if (!/^[A-Za-z0-9_-]+\.md$/.test(name)) return sendJson(res, 404, { error: "not found" });
  const read = readCached(join(dirname(UI_DIR), "..", "docs", name), pathname, false);
  if (!("entry" in read)) return sendJson(res, read.status, { error: read.error });
  const { entry } = read;
  if (req && req.headers?.["if-none-match"] === entry.etag) {
    res.writeHead(304, { etag: entry.etag, "cache-control": "no-cache", vary: "Accept-Encoding" });
    return void res.end();
  }
  const enc = entry.buf.length >= COMPRESS_MIN_BYTES ? pickEncoding(req) : "";
  const body =
    enc === "br"
      ? (entry.br ??= brotliCompressSync(entry.buf, BROTLI_OPTS))
      : enc === "gzip"
        ? (entry.gz ??= gzipSync(entry.buf, { level: 5 }))
        : entry.buf;
  res.writeHead(200, {
    "content-type": "text/markdown; charset=utf-8",
    "cache-control": "no-cache",
    etag: entry.etag,
    "content-length": String(body.length),
    ...(enc ? { "content-encoding": enc, vary: "Accept-Encoding" } : {}),
  });
  res.end(body);
}

/** An address under a stamp: `/ui/b/<stamp>/…`. */
const STAMPED = /^\/ui\/b\/([0-9a-f]{12})(?=\/)/;
/** A stamped file of now: kept by the browser for good. */
const KEPT = "private, max-age=31536000, immutable";
/** The stamp the last page was served with: a file asked under it is kept. */
let stampNow = "";
/** @type {Map<string, Promise<string>>} a stamp on its way, by folder: the pages asked meanwhile share it */
const stamping = new Map();

/**
 * The UI's files as they stand, as twelve hex digits: each file's path, size and time, hashed. For `UI_DIR`, the stamp
 * is cached in memory and invalidated immediately by a non-persistent `fs.watch`, avoiding 400 stat calls on every HTML
 * page load. Custom directories (tests) always compute fresh from disk.
 * @param {string} [dir]
 * @returns {Promise<string>}
 */
export function uiStamp(dir = UI_DIR) {
  const isDefault = dir === UI_DIR;
  if (isDefault) {
    ensureUiWatch();
    if (uiWatchActive && uiStampCached) return Promise.resolve(uiStampCached);
  }
  const had = stamping.get(dir);
  if (had) return had;
  const gen = uiWatchGen;
  const made = (async () => {
    const names = await readdir(dir, { recursive: true });
    const facts = await Promise.all(
      names.map(async (n) => {
        const st = await stat(join(dir, n)).catch(() => null);
        return st?.isFile() ? `${n.replace(/\\/g, "/")}\0${st.size}\0${st.mtimeMs}` : "";
      }),
    );
    const hash = createHash("sha256");
    for (const f of facts.filter(Boolean).sort()) hash.update(`${f}\n`);
    const digest = hash.digest("hex").slice(0, 12);
    if (isDefault && uiWatchActive && gen === uiWatchGen) uiStampCached = digest;
    return digest;
  })().finally(() => stamping.delete(dir));
  stamping.set(dir, made);
  return made;
}

/** A page with its own files named under `stamp`: each `<link>`'s and `<script>`'s `/ui/` address. @param {Buffer} buf @param {string} stamp */
const stampedPage = (buf, stamp) => buf.toString("utf8").replace(/(<(?:link|script)\b[^>]*?\b(?:href|src)=")\/ui\//g, `$1/ui/b/${stamp}/`);

/**
 * What a browser Filament does not know may have of the UI (the owner's remote Filament of 11-06): the files pages are
 * built of — they hold nothing of the person's — and the pairing page. Judged by the file the disk opened, so no
 * spelling of a page's address (`/ui//harness.html`, another case, a trailing dot or `::$DATA` on Windows) is another
 * file (the review of 35049d31f).
 */
const ANYONES = new Set([".js", ".mjs", ".css", ".svg", ".png", ".ico", ".woff2"]);
/** The pairing page as the disk names it, read once. */
let pairReal = "";
/** @param {string} real */
const isPairPage = (real) => {
  if (!pairReal)
    try {
      pairReal = realpathSync.native(join(UI_DIR, "pair.html"));
    } catch {
      return false;
    }
  return real.toLowerCase() === pairReal.toLowerCase();
};

/**
 * A file of the harness or the dashboard. A page carries the rule for frames (`pageFramePolicy`): every page has it,
 * so no spelling of the harness's address (`/ui//harness.html`, another case on Windows) is served without it. A page
 * names its files under the stamp of now; a file asked under it is kept for good, one under another stamp — a page
 * served before a file changed — is checked each time, as a file at its plain address is. For a `stranger` — a browser
 * Filament does not know — anything but the files pages are built of and the pairing page is a redirect to `stranger`.
 * `framers`: at the door a website's visitors come in by, the websites that may show the page (http/embed-door.js).
 * @param {import("node:http").ServerResponse} res @param {string} pathname
 * @param {number} port  the port Filament listens on
 * @param {{ stranger?: string, req?: import("node:http").IncomingMessage | null, framers?: readonly string[] }} [o]  `stranger`: where such a browser is sent
 * @returns {Promise<void>}
 */
export async function serveStatic(res, pathname, port, { stranger = "", req = null, framers = [] } = {}) {
  const stamped = STAMPED.exec(pathname);
  const plain = stamped ? `/ui${pathname.slice(stamped[0].length)}` : pathname;
  const rel = plain === "/" || plain === "/ui" ? "/index.html" : plain.replace(/^\/ui(?=\/|$)/, "");
  if (rel.includes("..")) return void sendJson(res, 400, { error: "bad path" });
  const file = join(UI_DIR, rel);
  const read = readCached(file, pathname, true);
  if (!("entry" in read)) return void sendJson(res, read.status, { error: read.error });
  const { entry } = read;
  const ext = extname(read.real).toLowerCase();
  if (stranger && !ANYONES.has(ext) && !isPairPage(read.real)) {
    res.writeHead(302, { location: stranger, "cache-control": "no-store" });
    return void res.end();
  }
  const page = ext === ".html";
  let rawBody = entry.buf;
  let etag = entry.etag;
  if (page) {
    try {
      stampNow = await uiStamp();
      if (entry.stampedStamp !== stampNow || !entry.stampedBuf) {
        entry.stampedBuf = Buffer.from(stampedPage(entry.buf, stampNow), "utf8");
        entry.stampedStamp = stampNow;
        entry.stampedEtag = `"${stampNow}-${entry.stampedBuf.length.toString(16)}"`;
        entry.stampedBr = null;
        entry.stampedGz = null;
      }
      rawBody = entry.stampedBuf;
      etag = /** @type {string} */ (entry.stampedEtag);
    } catch {
      // A folder that could not be read for its stamp: the page as it is, its files at their plain addresses.
    }
  }
  if (res.writableEnded || res.destroyed) return;
  const cacheControl = !page && stamped && stamped[1] === stampNow ? KEPT : "no-cache";
  const compressible = COMPRESSIBLE.has(ext);
  if (req && req.headers?.["if-none-match"] === etag) {
    res.writeHead(304, {
      etag,
      "cache-control": cacheControl,
      ...(compressible ? { vary: "Accept-Encoding" } : {}),
      ...(page ? { "content-security-policy": pageFramePolicy(port, framers, nearOf(req)) } : {}),
    });
    return void res.end();
  }
  const enc = compressible && rawBody.length >= COMPRESS_MIN_BYTES ? pickEncoding(req) : "";
  let body = rawBody;
  if (enc === "br") {
    body = page
      ? (entry.stampedBr ??= brotliCompressSync(rawBody, BROTLI_OPTS))
      : (entry.br ??= brotliCompressSync(rawBody, BROTLI_OPTS));
  } else if (enc === "gzip") {
    body = page
      ? (entry.stampedGz ??= gzipSync(rawBody, { level: 5 }))
      : (entry.gz ??= gzipSync(rawBody, { level: 5 }));
  }
  res.writeHead(200, {
    "content-type": MIME[ext] || "application/octet-stream",
    "cache-control": cacheControl,
    etag,
    "content-length": String(body.length),
    ...(enc ? { "content-encoding": enc, vary: "Accept-Encoding" } : {}),
    ...(page ? { "content-security-policy": pageFramePolicy(port, framers, nearOf(req)) } : {}),
  });
  res.end(body);
}
