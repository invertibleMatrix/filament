// @ts-check
// A view that draws itself again whole keeps the keyboard's place (HarnessV4_Tasks U4). The Plan view rebuilds its
// nodes on every pulse of a run (views/host.js, every 1.2 s while the run moves), and a rebuilt node is a new one: the
// control that had the focus was gone, and the focus fell back to the page. So a redraw remembers where the focused
// control sat under the view's root — the child indexes down to it — and what it was (its tag, its label), and puts
// the focus on the control that sits there after the redraw when it is the same one. A control that is gone, or
// another one now, is let go: the focus never lands somewhere the person did not put it. A redraw in place (dom.js
// `morph`) keeps the control itself: the focus stays its own, wherever it moved — never the one now at its old place,
// which may look the same (each row's Review). A control that comes back switched off, as while its change saves, has
// the focus once it is on again, unless the person went elsewhere.

/**
 * What a control is, for telling the same one after a redraw: its tag, its kind and its label — never its state.
 * @param {any} el
 */
export function controlSign(el) {
  const attr = (/** @type {string} */ k) => String(el?.getAttribute?.(k) || "");
  const label = attr("aria-label") || attr("title") || String(el?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);
  return `${String(el?.tagName || "").toLowerCase()}|${attr("type")}|${attr("role")}|${label}`;
}

/**
 * Where a node sits under a root: the child indexes from the root down to it. Null when it is not under the root, or
 * is the root itself.
 * @param {any} root @param {any} node @returns {number[] | null}
 */
export function pathUnder(root, node) {
  /** @type {number[]} */
  const path = [];
  for (let at = node; at && at !== root; at = at.parentElement) {
    const up = at.parentElement;
    if (!up) return null;
    path.unshift(Array.prototype.indexOf.call(up.children, at));
  }
  return path.length ? path : null;
}

/** The node at a path under a root, or null where the tree no longer goes that far. @param {any} root @param {number[]} path */
export function nodeAt(root, path) {
  let at = root;
  for (const i of path) {
    at = at?.children?.[i];
    if (!at) return null;
  }
  return at;
}

/** What runs after each redraw: ui.js closes there the menus whose trigger the redraw took away. @type {Set<() => void>} */
const afterRedraw = new Set();
/**
 * Something run after each redraw (found by the Hunter on S5a: a menu open on a row redrawn away floated, anchored to
 * nothing, until the next click). @param {() => void} fn
 */
export const onRedrawn = (fn) => void afterRedraw.add(fn);

let redraws = 0;
/**
 * Whether a redraw is under way: a field it takes away and puts back tells its `change` and `blur`, though nobody left it
 * and what stands in it may be half typed.
 */
export const redrawing = () => redraws > 0;

/** By root, the control that came back switched off with the focus it had. @type {WeakMap<object, { path: number[], sign: string }>} */
const waiting = new WeakMap();

/**
 * Run a redraw of `root`, and put the focus back on the control that had it. With no document (a test's stand-in
 * tree), or the focus elsewhere on the page, it is the redraw alone.
 * @param {any} root @param {() => void} redraw @param {{ activeElement: any } | null} [doc]
 */
export function keepingFocus(root, redraw, doc = typeof document === "undefined" ? null : document) {
  const had = doc?.activeElement || null;
  const own = had && had !== root && root?.contains?.(had) ? pathUnder(root, had) : null;
  const { path, sign } = own ? { path: own, sign: controlSign(had) } : (doc && (!had || had === /** @type {any} */ (doc).body) && waiting.get(root)) || { path: null, sign: "" };
  if (root) waiting.delete(root);
  redraws++;
  try {
    redraw();
  } finally {
    redraws--;
  }
  for (const fn of afterRedraw) fn();
  if (!path || !doc) return;
  // Kept, moved or not: its own focus again where a move let it go.
  if (own && root.contains?.(had)) {
    if (had !== doc.activeElement) had.focus?.({ preventScroll: true });
    return;
  }
  const now = nodeAt(root, path);
  if (!now || now === doc.activeElement || controlSign(now) !== sign) return;
  if (now.disabled) waiting.set(root, { path, sign });
  else now.focus?.({ preventScroll: true });
}

/**
 * `keepingFocus`, for a redraw that builds `root` anew: a part of it scrolled down stays where it was read, too.
 * @param {any} root @param {() => void} redraw
 */
export function keepingPlace(root, redraw) {
  const sign = (/** @type {any} */ el) => `${el.tagName}|${el.classList?.[0] || ""}|${el.getAttribute("aria-label") || ""}`;
  const parts = /** @type {any[]} */ (Array.from(root.querySelectorAll?.("*") || [])).filter((el) => el.scrollTop > 0)
    .map((el) => ({ path: pathUnder(root, el), sign: sign(el), top: el.scrollTop }));
  keepingFocus(root, redraw);
  for (const part of parts) {
    const now = part.path && nodeAt(root, part.path);
    if (now && sign(now) === part.sign) now.scrollTop = part.top;
  }
}
