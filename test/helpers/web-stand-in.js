// @ts-check
// A stand-in for the web, for what Filament downloads: each address answers as `routes` says — a body, or a redirect
// to another address — and a redirect is taken as the request asks, as Node's fetch takes it: followed (`redirect:
// "follow"`, the default; the answer then names the address it came from) or handed back (`"manual"`). Every address
// asked is kept, in order. Nothing reaches the network.

/**
 * What an address answers: a body (its status 200 unless said), or a redirect (`to`, by 302 unless said).
 * @typedef {{ body: string | Uint8Array, status?: number, type?: string } | { to: string, status?: number }} Route
 */

/**
 * @param {Record<string, Route>} routes
 * @returns {{ fetch: typeof globalThis.fetch, asked: string[] }}
 */
export function webStandIn(routes) {
  /** @type {string[]} */
  const asked = [];
  /** @param {any} url @param {RequestInit} [init] */
  const fetch = async (url, init = {}) => {
    let at = String(url);
    for (let hop = 0; hop <= 20; hop++) {
      init.signal?.throwIfAborted();
      asked.push(at);
      const r = routes[at];
      if (!r) return new Response("not here", { status: 404 });
      if ("to" in r) {
        if (init.redirect === "manual") return new Response(null, { status: r.status ?? 302, headers: { location: r.to } });
        at = new URL(r.to, at).href;
        continue;
      }
      const body = typeof r.body === "string" ? r.body : new Uint8Array(r.body);
      const res = new Response(body, { status: r.status ?? 200, headers: r.type ? { "content-type": r.type } : {} });
      Object.defineProperty(res, "url", { value: at });
      return res;
    }
    throw new TypeError("fetch failed: redirect count exceeded");
  };
  return { fetch: /** @type {typeof globalThis.fetch} */ (fetch), asked };
}
