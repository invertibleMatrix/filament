// @ts-check
// The fetch a call to a provider goes through (HarnessV3-FailurePoints §4 A): Node's own, without its dispatcher's two
// hidden clocks, 300 s for a reply's head and 300 s between two chunks of its body. They failed a provider's call that
// was still working, and named it unreachable ("upstream zai unreachable: UND_ERR_HEADERS_TIMEOUT", `muxab4ol`). A call
// ends when the provider answers, when the provider or the network fails it, or when its caller's signal ends it.
// The request goes to Node's own global dispatcher, asked for no head and no body limit: no transport of Filament's own.
// The dispatcher's key is undici's, not a documented Node API. Should a Node version drop it, `fetchLimitsLifted` says
// so, the composition root says it once at start, and calls keep Node's limits.
// An MCP server's requests go the same way (`withoutLimits`), their redirects followed as Node follows them.
// A provider's redirect is never followed: a call carries its provider's key, and Node's fetch hands a header of the provider's own
// (`x-api-key`) on to the address a redirect names, where it drops `Authorization`. The 3xx answer is its caller's to say.

const GLOBAL = Symbol.for("undici.globalDispatcher.1");

// Node loads its fetch, and the dispatcher with it, at fetch's first call: until a request had gone, the first calls of
// a process kept the limits and the start said they were not lifted. A `data:` URL, answered in-process with nothing
// sent, loads it as this module loads. A fetch put in Node's place that fails at it leaves the limits as they are.
if (typeof globalThis.fetch === "function" && /** @type {any} */ (globalThis)[GLOBAL] === undefined) {
  try {
    void Promise.resolve(globalThis.fetch("data:,"))
      .then((r) => r?.body?.cancel())
      .catch(() => {});
  } catch {}
}

/** Whether Node's global dispatcher is where Filament reaches for it. */
export function fetchLimitsLifted() {
  return typeof (/** @type {any} */ (globalThis)[GLOBAL]?.dispatch) === "function";
}

/** Each request handed to Node's own dispatcher, with no limit on its head or between the chunks of its body. */
const unbounded = {
  /** @param {any} opts @param {any} handler */
  dispatch: (opts, handler) => /** @type {any} */ (globalThis)[GLOBAL].dispatch({ ...opts, headersTimeout: 0, bodyTimeout: 0 }, handler),
};

/**
 * A request's init with no limit on its head or between the chunks of its body, where Node's dispatcher is reached:
 * an MCP server's call, or its stream, waits as long as the server takes too (s6 g-client).
 * @param {RequestInit} init @returns {RequestInit}
 */
export const withoutLimits = (init) => (fetchLimitsLifted() ? /** @type {RequestInit} */ ({ ...init, dispatcher: unbounded }) : init);

/**
 * `fetch`, waiting as long as the provider takes, its redirects never followed.
 * @param {string | URL} url @param {RequestInit} [init]
 * @returns {Promise<Response>}
 */
export function providerFetch(url, init = {}) {
  return fetch(url, withoutLimits({ ...init, redirect: "manual" }));
}

/** Whether an answer sends its call on elsewhere (HTTP 3xx), which a call to a provider never follows. @param {Response} r */
export const redirected = (r) => r.status >= 300 && r.status < 400;

/**
 * A provider's redirect, refused in words: where it sent the call, and that its key goes nowhere else. Not worth
 * another try — the address kept is one the provider no longer answers at. `redirect` marks it.
 * @param {string} who  the provider, as its failure names it @param {Response} r @returns {Error}
 */
export function redirectRefusal(who, r) {
  void r.body?.cancel().catch(() => {});
  const to = String(r.headers.get("location") || "").slice(0, 200);
  return Object.assign(new Error(`${who} answered with a redirect (HTTP ${r.status}${to ? ` to ${to}` : ""}): a call with its key goes to the address kept and never on elsewhere, so set its address to where it answers`), { redirect: true });
}
