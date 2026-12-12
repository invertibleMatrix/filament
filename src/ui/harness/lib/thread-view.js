// @ts-check
/** @typedef {{n: number, user: string, answer: string, truncated?: boolean}} ThreadTurn */
/** @typedef {{state: "watching", turns: ThreadTurn[], busy: boolean, asking: boolean, goesOn: boolean,
 * older: number | null, history: boolean, newer: boolean, expiresAt: number} | {state: "opening" | "pending" | "lost" | "expired" |
 * "offline" | "unsupported" | "full" | "disconnected"}} ThreadPage */

/** Keep only the current page. The stack remembers turn numbers so going back also reads a fresh snapshot.
 * @param {{api: ReturnType<typeof import("../../lib/api.js").createApi>, id: string, show: (page: ThreadPage) => void}} options */
export function threadView({ api, id, show }) {
  const path = "/sessions/" + encodeURIComponent(id) + "/thread-view";
  /** @type {number[]} */
  const cursors = [];
  let boundary = 0;
  /** @type {AbortController | undefined} */
  let reading;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let poll, expiry, timeout;
  let closed = false;
  let expiresAt = 0;
  let delay = 1000;
  /** @type {number | null} */
  let older = null;

  function stopRead() {
    clearTimeout(poll);
    clearTimeout(timeout);
    reading?.abort();
    reading = undefined;
  }
  /** @param {"lost" | "expired" | "unsupported" | "full" | "disconnected"} state */
  function end(state) {
    stopRead();
    clearTimeout(expiry);
    expiresAt = 0;
    older = null;
    boundary = 0;
    cursors.length = 0;
    if (!closed) show({ state });
  }
  function retry() {
    stopRead();
    show({ state: "offline" });
    poll = setTimeout(() => read(), delay);
    delay = Math.min(delay * 2, 15000);
  }

  async function read(request = false) {
    if (closed) return;
    if (expiresAt && expiresAt <= Date.now()) return end("expired");
    stopRead();
    const controller = (reading = new AbortController());
    const before = cursors.at(-1);
    const start = Date.now();
    timeout = setTimeout(retry, 12000);
    let page;
    try {
      page = await api(path + (before ? "?before=" + before : ""), {
        signal: controller.signal, take: false, ...(request ? { method: "POST", body: {} } : {}),
      });
    } catch (/** @type {any} */ e) {
      if (controller.signal.aborted) return;
      if (e.status === 401 || (e.status === 403 && e.body?.pair)) return end("disconnected");
      if (e.status === 404 || e.status === 409) return end("unsupported");
      if (e.status === 429) return end("full");
      if (e.status >= 400 && e.status < 500) return end("lost");
      return retry();
    }
    if (controller.signal.aborted) return;
    clearTimeout(timeout);
    reading = undefined;
    delay = 1000;
    if (page?.state === "pending" && !expiresAt) {
      poll = setTimeout(() => read(), 2500);
      return show({ state: "pending" });
    }
    if (page?.state !== "watching" || !Array.isArray(page.turns) || !Number.isFinite(page.leftMs)) return end("unsupported");
    let last = 0;
    for (const t of page.turns) {
      if (!Number.isSafeInteger(t?.n) || t.n <= last || (before && t.n >= before) ||
          typeof t.user !== "string" || typeof t.answer !== "string") return end("lost");
      last = t.n;
    }
    // A suspended tab or a stalled read must not extend the host's approval.
    expiresAt = Math.min(expiresAt || Infinity, start + page.leftMs);
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) return end("expired");
    clearTimeout(expiry);
    expiry = setTimeout(() => end("expired"), remaining);
    boundary = before || (Number.isSafeInteger(page.before) && page.before > last ? page.before : last + 1);
    older = Number.isSafeInteger(page.older) && page.older > 0 && (!before || page.older < before) ? page.older : null;
    poll = setTimeout(() => read(), page.busy && !before ? 1000 : 4000);
    show({ state: "watching", turns: page.turns, busy: !!page.busy, asking: !!page.asking,
      goesOn: !!page.goesOn, history: !!before, newer: cursors.length > 1, older, expiresAt });
  }

  return {
    refresh: () => read(),
    request() {
      if (closed || reading || expiresAt) return;
      show({ state: "opening" });
      return read(true);
    },
    older() {
      if (!older) return;
      if (!cursors.length) cursors.push(boundary);
      cursors.push(older);
      older = null;
      return read();
    },
    newer() {
      if (cursors.length < 2) return;
      cursors.pop();
      older = null;
      return read();
    },
    latest() {
      cursors.length = 0;
      older = null;
      return read();
    },
    close() {
      closed = true;
      stopRead();
      clearTimeout(expiry);
    },
  };
}
