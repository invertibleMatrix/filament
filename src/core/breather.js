// @ts-check
// A pause the server answers other requests in. Work that runs long on the server's own thread — an import writing
// turn after turn, a long chat's composition, a search through a whole chat — holds every other request, every chat's
// stream and the page's every read until it ends, unless it lets them in now and then.

/**
 * `breathe()` lets the waiting requests run when the last pause is more than `every` ms old, and returns at once
 * otherwise: called between the steps of long work, it costs nothing where the work is short.
 * @param {number} [every]
 * @returns {() => Promise<void>}
 */
export function breather(every = 20) {
  let last = Date.now();
  return async () => {
    if (Date.now() - last < every) return;
    await new Promise((r) => setImmediate(r));
    last = Date.now();
  };
}
