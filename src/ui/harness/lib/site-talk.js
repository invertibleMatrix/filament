// @ts-check
// The chat page's talk with the website that frames it (docs/GUIDE.md, "Your website shows the chat"): messages
// `{ filament: 1, type, … }` by `postMessage`, to that website's origin alone and taken from its window alone. The
// origin is the one the visit's ticket named, as /api/state says it.

/**
 * Who works in a chat now, its own agent first, each with the tool it uses and what on; none while its model thinks and writes.
 * @param {{ turn: any, tag: string | null, name: string, rows: readonly any[] }} o  `turn`: the chat's running one
 * @returns {{ agent: string | null, name: string, main?: true, tool: string | null, on: string, since: number | null }[]}
 */
export function whoWorks({ turn, tag, name, rows }) {
  const on = (/** @type {unknown} */ v) => (typeof v === "string" ? v : v ? JSON.stringify(v) : "").split("\n")[0].slice(0, 200);
  const own = turn && [...(turn.aligned?.byRound?.values() || [])].at(-1);
  const last = own && own.tools.get(own.order.at(-1));
  return [
    ...(turn ? [{ agent: tag, name, main: /** @type {const} */ (true), tool: last?.name || null, on: on(last?.card?.subject ?? last?.args), since: Number(turn.startedAt) || null }] : []),
    ...rows.filter((r) => r.status === "running").map((r) => ({ agent: r.card?.tag || null, name: r.card?.name || "", ...(r.progress?.call ? { tool: null, on: "" } : { tool: r.progress?.tool?.name || null, on: on(r.progress?.tool?.args) }), since: Number(r.exchanges?.at(-1)?.startedAt || r.startedAt) || null })),
  ];
}

/** The pictures attached to a message, as the website is told of them. @param {readonly any[]} attachments */
export const picturesSent = (attachments) =>
  attachments.filter((a) => a?.kind === "image" && a.data).map((a) => ({ name: String(a.name || ""), type: String(a.type || "image/png"), bytes: /** @type {ArrayBuffer} */ (Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0)).buffer) }));

/**
 * @param {{ site: string, hears: Record<string, (m: any) => void>, w?: any }} o  `hears`: what each of the website's
 *   messages does, by its type
 */
export function createSiteTalk({ site, hears, w = globalThis }) {
  const framed = !!site && w.parent && w.parent !== w;
  /** What was last said of each kind that is said as it moves. @type {Map<string, string>} */
  const last = new Map();
  /** Tells the website something once. @param {string} type @param {Record<string, unknown>} [fields] */
  const tell = (type, fields = {}) => {
    if (framed) w.parent.postMessage({ filament: 1, type, ...fields }, site);
  };
  if (framed)
    w.addEventListener("message", (/** @type {MessageEvent} */ e) => {
      const m = e.data;
      if (e.source !== w.parent || e.origin !== site || m?.filament !== 1 || !Object.hasOwn(hears, String(m.type))) return;
      hears[m.type](m);
    });
  return {
    framed,
    tell,
    /** Tells how something stands, where it moved since it was last told. @param {string} type @param {Record<string, unknown>} fields */
    says(type, fields) {
      const now = JSON.stringify(fields);
      if (last.get(type) === now) return;
      last.set(type, now);
      tell(type, fields);
    },
  };
}
