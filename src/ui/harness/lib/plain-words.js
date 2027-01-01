// @ts-check
// A reply's words on their own, where nothing draws its markdown: a phone's list and its notifications. Pure.

/** A reply's words with the marks of its markdown gone, on one run of lines: for a row that shows the first of them. @param {string} markdown */
export const plainWords = (markdown) =>
  markdown
    .replace(/^\s*(```|~~~).*$/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|>)\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    // A table's rule, or a line across.
    .replace(/^[\s|:*_-]+$/gm, "")
    .replace(/\*\*|~~|`/g, "")
    .replace(/(^|[^\w*])([*_])([^\s*_](?:[^\n]*?[^\s*_])?)\2(?![\w*])/g, "$1$3")
    .replace(/\s+/g, " ")
    .trim();
