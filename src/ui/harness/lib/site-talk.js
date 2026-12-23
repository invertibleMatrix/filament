// @ts-check
// The chat page's talk with the website that frames it (docs/GUIDE.md, "Your website shows the chat"): messages
// `{ filament: 1, type, … }` by `postMessage`, to that website's origin alone and taken from its window alone. The
// origin is the one the visit's ticket named, as /api/state says it.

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
