// @ts-check
// What Filament fetches to run, install or trust comes over https alone: its first address and each one it is sent on
// to, the redirects followed by hand so none passes unchecked. The fetch is the caller's (`get`): a program's download,
// ACP's registry, Google's feed and npm's versions, Filament's own updates, the memory engine's downloads, a page's
// pinned libraries. A marketplace's list, read by Node's https so each connection is judged, checks each address with
// `isHttps` (app/plugin-sources.js `fetchList`).

/** The redirects a download follows at most. */
export const HOPS_MAX = 10;

/** Whether `url` is an https address. @param {unknown} url */
export function isHttps(url) {
  try {
    return new URL(String(url)).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * `url` fetched with `get` over https alone: each redirect followed by hand, at most `HOPS_MAX`, every address checked
 * before it is asked. `get` hands a redirect back as Node's fetch does under `redirect: "manual"` — its status and
 * Location — never following it itself (desktop/lib/updates.js `updaterFetch` makes Electron's do so). → the answer
 * that is no redirect, and the address it came from. Throws, in words that name `what` is fetched, at the first
 * address that isn't https; the request's own stop stops it.
 * @param {(url: string, init: RequestInit) => Promise<Response>} get
 * @param {string} url
 * @param {RequestInit} [init]  the request's, but how a redirect is taken: its headers go to every hop, so none is a secret
 * @param {{ what?: string }} [o]
 * @returns {Promise<{ res: Response, url: string }>}
 */
export async function getHttps(get, url, init = {}, { what = "it" } = {}) {
  if (!isHttps(url)) throw new Error(`${what} isn't at an https address`);
  let at = new URL(url).href;
  for (let hop = 0; ; hop++) {
    init.signal?.throwIfAborted();
    const res = await get(at, { ...init, redirect: "manual" });
    const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!to) return { res, url: at };
    await res.body?.cancel().catch(() => {});
    /** @type {URL | null} */
    let next = null;
    try {
      next = new URL(to, at);
    } catch {}
    if (next?.protocol !== "https:") throw new Error(`${what} was sent on to an address that isn't https`);
    if (hop >= HOPS_MAX) throw new Error(`${what} was sent on more than ${HOPS_MAX} times`);
    at = next.href;
  }
}
