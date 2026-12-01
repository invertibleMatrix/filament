// @ts-check
// A list where its type says one, read as that type says: `Array.isArray` narrows a readonly list (`readonly T[]`) to
// `any[]`, which types its items any, so typecheck let through what they were taken for (a ChatServer pushed to as a
// list, t-isarray-any). The page's copy is src/ui/lib/lists.js — the layers keep the page and the server apart, so
// each has its own — and test/lists.test.js holds the two equal.

/**
 * Whether `x` is a list, as `Array.isArray` says, its items typed as `x`'s type says.
 * @template T, U
 * @param {readonly T[] | U} x
 * @returns {x is readonly T[]}
 */
export const isList = (x) => Array.isArray(x);

/**
 * `x` where it is a list, else none: a place a list may be missing from, or hold something else (a file, a request).
 * @template T
 * @param {readonly T[] | null | undefined} x
 * @returns {readonly T[]}
 */
export const listOf = (x) => (isList(x) ? x : []);
