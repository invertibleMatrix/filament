// @ts-check
// Filament's community links (the owner's of 12-11: a card at the left bar's foot asks people to join Filament's
// Discord, whose invite can change without a release). src/community.json, which every build ships, holds them; the
// same file on the public repository's main branch (`COMMUNITY_REMOTE`) is read over https at most every
// `COMMUNITY_FRESH_MS` while something asks for them, so an invite changed there reaches every Filament within hours,
// and one emptied there takes the card away. Where it cannot be read, the last one read stands, else the shipped one.
// Only a Discord invite is taken (`discordInvite`): whatever else either file holds is ignored, so the card opens no
// other site. Plain Node.
import { readFileSync } from "node:fs";
import { getHttps } from "../core/https-only.js";

/** The links every build ships. */
export const COMMUNITY_FILE = new URL("../community.json", import.meta.url);
/** The same file where the owner changes it: the public repository's main branch. */
export const COMMUNITY_REMOTE = "https://raw.githubusercontent.com/invertibleMatrix/filament/main/src/community.json";
/** How long a read of the remote file stands before it is read again. */
export const COMMUNITY_FRESH_MS = 6 * 3600_000;
/** After a read that failed, how long before it is tried again. */
export const COMMUNITY_RETRY_MS = 30 * 60_000;
/** How long a read may take before the links known stand for it. */
export const COMMUNITY_WAIT_MS = 5000;
/** The most a remote file may hold: a few links, never a page. */
const COMMUNITY_MAX_BYTES = 16 * 1024;

/** @typedef {{ discord: string }} CommunityLinks  each "" where none is known */

/**
 * A Discord invite as the card may open it — https://discord.gg/<code> or https://discord.com/invite/<code>, nothing
 * else in it —, else "". @param {unknown} v
 */
export function discordInvite(v) {
  if (typeof v !== "string") return "";
  /** @type {URL} */
  let u;
  try {
    u = new URL(v.trim());
  } catch {
    return "";
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.search || u.hash) return "";
  const host = u.hostname.toLowerCase();
  const path = u.pathname.replace(/\/$/, "");
  const ok = host === "discord.gg" ? /^\/[A-Za-z0-9-]+$/.test(path) : (host === "discord.com" || host === "www.discord.com") && /^\/invite\/[A-Za-z0-9-]+$/.test(path);
  return ok ? `https://${host}${path}` : "";
}

/** The links a file's JSON holds, each checked. @param {any} j @returns {CommunityLinks} */
export const linksOf = (j) => ({ discord: discordInvite(j?.discord) });

/** The shipped file's links; none where it does not read. @param {URL | string} [file] @returns {CommunityLinks} */
export function shippedLinks(file = COMMUNITY_FILE) {
  try {
    return linksOf(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return { discord: "" };
  }
}

/**
 * The links as they stand: the remote file's, read again once `COMMUNITY_FRESH_MS` has passed (a failed read tries
 * again after `COMMUNITY_RETRY_MS`), one read at a time however many ask; the shipped ones until one reads.
 * @param {{ fetch?: (url: string, init: RequestInit) => Promise<Response>, now?: () => number, shipped?: () => CommunityLinks, remote?: string }} [o]
 *   `fetch`: the remote file's (a test's stand-in)
 * @returns {{ links: () => Promise<CommunityLinks> }}
 */
export function createCommunity({ fetch: get = globalThis.fetch, now = Date.now, shipped = shippedLinks, remote = COMMUNITY_REMOTE } = {}) {
  /** The remote file's links as last read; null before one reads. @type {CommunityLinks | null} */
  let known = null;
  /** When the remote file is read again. */
  let next = 0;
  /** @type {Promise<void> | null} */
  let reading = null;
  const read = async () => {
    try {
      const { res } = await getHttps(get, remote, { signal: AbortSignal.timeout(COMMUNITY_WAIT_MS), headers: { accept: "application/json" } }, { what: "Filament's community links" });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const text = await res.text();
      if (text.length > COMMUNITY_MAX_BYTES) throw new Error("the file is larger than a few links");
      known = linksOf(JSON.parse(text));
      next = now() + COMMUNITY_FRESH_MS;
    } catch {
      next = now() + COMMUNITY_RETRY_MS;
    }
  };
  return {
    async links() {
      if (now() >= next) {
        reading ??= read().finally(() => {
          reading = null;
        });
        await reading;
      }
      return known || shipped();
    },
  };
}
