// @ts-check
// Header maps as Filament reads them: lower-cased names, multi-valued headers joined — one shape for every lookup. And
// the headers Filament names itself by: on its server's answers (`FILAMENT_MARK`), on its own calls (`ownUserAgent`).

/**
 * The mark on every answer of Filament's own server but its model endpoints', "1": an app's fetch knows another
 * Filament on this computer by it, at whatever port it listens on, and reads none of it (adapters/tools/source-fetch.js).
 */
export const FILAMENT_MARK = "x-filament";

/**
 * Filament's version, as its package.json says it. Core reads no file, so the composition root says it once at start
 * (`wireOwnVersion`), as it hands core its other start-time facts.
 */
let ownVersion = "";
/** @param {string} version */
export function wireOwnVersion(version) {
  ownVersion = String(version || "");
}
/**
 * The User-Agent every call of Filament's own to a provider or another machine goes out under: `filament/<version>`,
 * the bare name until the version is said.
 */
export const ownUserAgent = () => (ownVersion ? `filament/${ownVersion}` : "filament");

/**
 * @param {Record<string, string | string[] | undefined>} headers  Node's `req.headers`
 * @returns {Record<string, string>}
 */
export function lowerHeaders(headers) {
  /** @type {Record<string, string>} */
  const h = {};
  for (const [k, v] of Object.entries(headers))
    if (v !== undefined) h[k.toLowerCase()] = Array.isArray(v) ? v.join(",") : v;
  return h;
}
