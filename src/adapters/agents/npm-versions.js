// @ts-check
// The newest release of an agent's npm package that Filament may update its program to (app/agent-updates.js): npm's
// `latest`, never a pre-release nor one its makers deprecated. Where the catalogue holds the agent below a version
// (`updateHold`: a change of it Filament doesn't handle yet) and `latest` is at or past it, or `latest` is deprecated,
// the newest release under them, read from npm's short document of the package — Codex's runs to megabytes, so it is
// read only then.
import { getHttps } from "../../core/https-only.js";
import { newerVersion } from "../../core/util.js";

/** npm's registry. */
export const NPM_REGISTRY = "https://registry.npmjs.org";
/** One version's manifest at most: a few kilobytes. */
const LATEST_MAX_BYTES = 256 * 1024;
/** The short document at most: every version's, Codex's near 6 MB. */
const DOC_MAX_BYTES = 32 * 1024 * 1024;
/** A release: three numbers, nothing after them. */
const RELEASE = /^\d{1,6}\.\d{1,6}\.\d{1,9}$/;
/** Cached ETag responses per `fetch` function, bounded so tests and long runs stay isolated and small. */
const ETAG_CACHE_MAX = 32;
/** @type {WeakMap<typeof fetch, Map<string, { etag: string, data: any }>>} */
const etagCache = new WeakMap();

/**
 * A document of npm's, read and parsed with conditional `If-None-Match` / `304 Not Modified` reuse so unchanged
 * multi-megabyte packuments are not re-downloaded every sweep; where it can't be read, why, in words that name npm.
 * @param {typeof fetch} get @param {string} url @param {number} max @param {Record<string, string>} [headers]
 */
async function npmRead(get, url, max, headers = {}) {
  try {
    let bucket = etagCache.get(get);
    const cached = bucket?.get(url);
    const reqHeaders = cached ? { ...headers, "if-none-match": cached.etag } : headers;
    const { res } = await getHttps(get, url, { signal: AbortSignal.timeout(20_000), headers: reqHeaders });
    if (res.status === 304 && cached) {
      await res.body?.cancel?.().catch(() => {});
      return cached.data;
    }
    if (!res.ok) throw new Error(`it answered ${res.status}`);
    if (Number(res.headers?.get?.("content-length") || 0) > max) throw new Error(`it is larger than ${max} bytes`);
    const reader = res.body?.getReader();
    if (!reader) throw new Error("it sent nothing");
    /** @type {Buffer[]} */
    const parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => {});
        throw new Error(`it is larger than ${max} bytes`);
      }
      parts.push(Buffer.from(value));
    }
    const data = JSON.parse(Buffer.concat(parts).toString("utf8"));
    const etag = res.headers?.get?.("etag");
    if (etag) {
      if (!bucket) {
        bucket = new Map();
        etagCache.set(get, bucket);
      }
      bucket.delete(url);
      bucket.set(url, { etag, data });
      if (bucket.size > ETAG_CACHE_MAX) bucket.delete(/** @type {string} */ (bucket.keys().next().value));
    }
    return data;
  } catch (/** @type {any} */ err) {
    throw new Error(`npm's registry couldn't be read (${String(err?.message || err)})`);
  }
}

/**
 * The newest release of `pkg`, below `below` where it is given; null where there is none. Throws, in words, where npm
 * can't be read or names no release as its latest.
 * @param {typeof fetch} get @param {string} pkg @param {string | null} [below]
 * @returns {Promise<string | null>}
 */
export async function newestRelease(get, pkg, below = null) {
  const at = `${NPM_REGISTRY}/${pkg.replace("/", "%2F")}`;
  /** @type {any} */
  const manifest = await npmRead(get, `${at}/latest`, LATEST_MAX_BYTES);
  const latest = manifest?.version;
  if (typeof latest !== "string" || !RELEASE.test(latest)) throw new Error(`npm names no release of ${pkg} as its latest`);
  if ((!below || newerVersion(below, latest)) && !manifest.deprecated) return latest;
  /** @type {any} */
  const doc = await npmRead(get, at, DOC_MAX_BYTES, { accept: "application/vnd.npm.install-v1+json" });
  /** @type {string | null} */
  let best = null;
  for (const [v, m] of Object.entries(doc?.versions || {}))
    if (RELEASE.test(v) && !(/** @type {any} */ (m)?.deprecated) && (!below || newerVersion(below, v)) && !newerVersion(v, latest) && (!best || newerVersion(v, best))) best = v;
  return best;
}

/**
 * A release's own document at npm (`<registry>/<pkg>/<version>`): its package.json as published, with its `dist`.
 * Throws, in words, where npm can't be read or names no such release.
 * @param {typeof fetch} get @param {string} pkg @param {string} version
 * @returns {Promise<any>}
 */
export async function releaseManifest(get, pkg, version) {
  if (!RELEASE.test(version)) throw new Error(`${version} isn't a release`);
  /** @type {any} */
  const m = await npmRead(get, `${NPM_REGISTRY}/${pkg.replace("/", "%2F")}/${version}`, LATEST_MAX_BYTES);
  if (m?.name !== pkg || m?.version !== version) throw new Error(`npm names no release ${version} of ${pkg}`);
  return m;
}
