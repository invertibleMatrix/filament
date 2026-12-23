// @ts-check
// What each MCP server last listed of itself, kept past Filament's run by the pool's key for it (adapters/tools/
// mcp-client.js `kept`). A server that does not answer as a chat begins — an IDE that is closed (the JetBrains plugin's
// IDE tools), one slow to start — is offered as it last listed itself, its calls refused until it answers: whether a
// chat's prompt names it, and how, never turns on whether it answered when the chat began, so no server coming up
// later moves what the provider caches. A cache of the servers' own words: one lost or unreadable is listed again.
import { mkdir, writeFile } from "node:fs/promises";
import { replaceFile } from "../files/replace-file.js";
import { dirname } from "node:path";
import { STORE_FILES, readStoreFile } from "./store-files.js";

/** The most listings kept: the one listed longest ago goes first. */
export const LISTINGS_MAX = 200;
/** How long a listing its server has not given again is kept: a month. */
export const LISTING_KEEP_MS = 30 * 86_400_000;
/** How long a save waits for more listings to come with it, ms. */
const SAVE_MS = 2_000;
const VERSION = STORE_FILES.mcpListings.version;

/**
 * A server as it last listed itself: what `down` (mcp-client.js) offers for it while it does not answer.
 * @typedef {{ name: string, tools: any[], more?: boolean, transport: string, serverInfo: any, server?: any, resources?: boolean, prompts?: boolean }} McpListing
 */

/**
 * The listings kept in `file` (the data folder's mcp-listings.json), read once and saved a moment after each change.
 * @param {string | null} file  none: kept for this run alone (a test's)
 * @param {{ now?: () => number, log?: (level: string, msg: string) => void }} [o]
 */
export function createMcpListings(file, { now = Date.now, log = () => {} } = {}) {
  /** @type {Map<string, { at: number, listing: McpListing }>} */
  const byKey = new Map();
  if (file) {
    try {
      const j = readStoreFile(file, STORE_FILES.mcpListings, log);
      if (j?.version !== VERSION || !j.listings || typeof j.listings !== "object") throw new Error(`it is not a version ${VERSION} listings file`);
      for (const [k, v] of Object.entries(j.listings)) if (v && Number.isFinite(v.at) && Array.isArray(v.listing?.tools)) byKey.set(k, v);
    } catch (/** @type {any} */ e) {
      if (e?.code !== "ENOENT") log("warn", `mcp-listings.json could not be read (${e?.message || e}): the servers are listed anew`);
    }
  }
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  /** The listings kept within LISTING_KEEP_MS and LISTINGS_MAX, newest last. */
  const trimmed = () => {
    const cutoff = now() - LISTING_KEEP_MS;
    for (const [k, v] of byKey) if (v.at < cutoff) byKey.delete(k);
    const over = byKey.size - LISTINGS_MAX;
    if (over > 0) for (const [k] of [...byKey].sort(([, a], [, b]) => a.at - b.at).slice(0, over)) byKey.delete(k);
  };
  const save = async () => {
    timer = null;
    if (!file) return;
    trimmed();
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(tmp, JSON.stringify({ version: VERSION, listings: Object.fromEntries(byKey) }), { flush: true });
      await replaceFile(tmp, file);
    } catch (/** @type {any} */ e) {
      log("warn", `mcp-listings.json could not be saved (${e?.message || e})`);
    }
  };
  return {
    /** A server's last listing by its pool key, or null. @param {string} key @returns {McpListing | null} */
    get(key) {
      const v = byKey.get(key);
      return v && v.at >= now() - LISTING_KEEP_MS ? v.listing : null;
    },
    /**
     * A server's listing as it answered now, kept; saved a moment later with any others that come meanwhile — one that
     * lists itself as it did is saved only once a day, for its age.
     * @param {string} key @param {McpListing} listing
     */
    set(key, listing) {
      const was = byKey.get(key);
      const same = was && JSON.stringify(was.listing) === JSON.stringify(listing);
      if (same && was.at > now() - 86_400_000) return;
      byKey.delete(key);
      byKey.set(key, { at: now(), listing });
      if (!timer) {
        timer = setTimeout(() => void save(), SAVE_MS);
        timer.unref?.();
      }
    },
  };
}
