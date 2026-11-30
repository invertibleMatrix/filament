// @ts-check
// What memory.log calls each page the app holds (lib/metrics.js), named where the page is made — a machine's page, the
// machines' popover, a Browser pane's tab, veil and parking, the tray's card —, so a page that grows is known by what
// it is. A page named nowhere is said by its kind and the site it shows. Plain Node: a page is any object.

/** @type {WeakMap<object, () => string>} */
const names = new WeakMap();

/**
 * Names a page (its `webContents`); a name given as a function is read each time a line is written, so a page that
 * moves says where it is now.
 * @param {any} contents @param {string | (() => string)} name
 */
export function nameRenderer(contents, name) {
  if (contents && typeof contents === "object") names.set(contents, typeof name === "function" ? name : () => name);
}

/**
 * A page as memory.log names it: as it was named, else its kind and the site it shows — its host alone, as the rest
 * of an address may carry what the person typed.
 * @param {any} contents
 */
export function rendererName(contents) {
  const named = names.get(contents);
  if (named)
    try {
      return named();
    } catch {}
  let site = "";
  try {
    const u = new URL(String(contents?.getURL?.() || ""));
    site = u.protocol === "file:" ? "a file of the app's" : u.host || u.protocol;
  } catch {}
  const type = String(contents?.getType?.() || "");
  return `${type ? `a ${type} page` : "a page"}${site ? ` at ${site}` : ""}`;
}

/** The site a page shows, its host alone, for a name read as it moves. @param {any} contents */
export function siteOf(contents) {
  try {
    return new URL(String(contents?.getURL?.() || "")).host;
  } catch {
    return "";
  }
}
