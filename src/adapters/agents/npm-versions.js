// @ts-check
// The newest release of an agent's npm package that Filament may update its program to (app/agent-updates.js): npm's
// `latest`, never a pre-release nor one its makers deprecated. Where the catalogue holds the agent below a version
// (`updateHold`: a change of it Filament doesn't handle yet) and `latest` is at or past it, or `latest` is deprecated,
// the newest release under them, read from npm's short document of the package — Codex's runs to megabytes, so it is
// read only then.
import { newerVersion } from "../../core/util.js";
import { fetchText } from "./registry.js";

/** npm's registry. */
export const NPM_REGISTRY = "https://registry.npmjs.org";
/** One version's manifest at most: a few kilobytes. */
const LATEST_MAX_BYTES = 256 * 1024;
/** The short document at most: every version's, Codex's near 6 MB. */
const DOC_MAX_BYTES = 32 * 1024 * 1024;
/** A release: three numbers, nothing after them. */
const RELEASE = /^\d{1,6}\.\d{1,6}\.\d{1,9}$/;

/**
 * A document of npm's, read and parsed; where it can't be, why, in words that name npm.
 * @param {typeof fetch} get @param {string} url @param {number} max @param {Record<string, string>} [headers]
 */
async function npmRead(get, url, max, headers = {}) {
  try {
    return JSON.parse(await fetchText(get, url, max, headers));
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
