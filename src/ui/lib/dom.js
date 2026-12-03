// @ts-check
// DOM construction for every browser surface (the admin dashboard, later the harness page). Trusted
// markup (SVG icons, already-escaped markdown) is assigned here and nowhere else.

/**
 * @param {string} sel
 * @param {ParentNode} [el]
 * @returns {any}
 */
export const $ = (sel, el = document) => el.querySelector(sel);

/**
 * @param {string} tag
 * @param {Record<string, any>} [attrs]
 * @param {...any} children
 * @returns {any}
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.className = v;
    else if (k === "html") setHtml(el, v);
    else if (k.startsWith("on")) {
      if (v) on(el, k.slice(2), v);
    } else if (v !== null && v !== undefined) el.setAttribute(k, v);
  }
  let more = false;
  for (const c of children.flat()) {
    if (c === null || c === undefined) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
    more = true;
  }
  // Markup with more after it is no longer the element's whole: `morph` draws its children one by one.
  if (more) markupOf.delete(el);
  return el;
}

/**
 * An element whose animations run on a clock: those named, on it and under it, run from `since` (ms since the epoch)
 * wherever it stands — drawn anew, kept by `morph`, moved — as if it were never drawn again. The clock alone times
 * them: a delay the draw gave would change at each draw of an element kept, and a CSS animation starts over as its
 * element comes in or moves. Spread into `h`'s attributes; the end of a draw that met it sets them on it (`keepTime`).
 * @param {number} since @param {...string} names  the CSS animations' names
 */
export const clocked = (since, ...names) => ({ "data-clock": [Math.round(since), ...names].join(" ") });

/**
 * How far an animation on a clock may stand from it before it is set again, ms: the wall's clock and the page's are
 * read a moment apart and drift, and a start set again is handed to the compositor anew. A quarter of a frame.
 */
const CLOCK_SLACK = 4;

/**
 * Each animation under `root` (it too) that a draw put on a clock (`clocked`) set running from its time: its start on
 * the page's timeline, the wall's clock read beside the page's (`performance.now`, the timeline's own time). One that
 * stands on it already is left alone. Nothing where the page has no animations to read (a test's document).
 * @param {any} root
 */
export function keepTime(root) {
  const now = globalThis.performance?.now?.();
  if (typeof now !== "number" || root?.nodeType !== 1) return;
  const wall = Date.now();
  // Read all animations and timings before mutating any `startTime` so each write doesn't force style recalc on the next read.
  /** @type {[any, number][]} */
  const updates = [];
  for (const el of [...(root.hasAttribute("data-clock") ? [root] : []), ...Array.from(/** @type {any[]} */ (root.querySelectorAll("[data-clock]")))]) {
    const [since, ...names] = String(el.getAttribute("data-clock")).split(" ");
    for (const a of el.getAnimations?.({ subtree: true }) || []) {
      if (!names.includes(a.animationName)) continue;
      const start = now - (wall - Number(since)) - (Number(a.effect?.getTiming?.().delay) || 0);
      if (a.startTime === null || Math.abs(Number(a.startTime) - start) > CLOCK_SLACK) updates.push([a, start]);
    }
  }
  for (const [a, start] of updates) a.startTime = start;
}

/** Whether the draw under way met an element on a clock (`clocked`): drawn into, come in, or moved. */
let timed = false;
/** A node that is on a clock, or holds one. @param {any} n */
const onClock = (n) => n.nodeType === 1 && (n.hasAttribute("data-clock") || !!n.querySelector?.("[data-clock]"));

/**
 * A draw asked from outside (`morph`, `morphChildren`, `placeChildren`): where it met an element on a clock, what is
 * under `root` is set on its clocks once it ends (`keepTime`). @template T @param {() => any} root @param {() => T} draw
 * @returns {T}
 */
function drawing(root, draw) {
  const outer = timed;
  timed = false;
  try {
    return draw();
  } finally {
    const met = timed;
    timed = outer;
    if (met) keepTime(root());
  }
}

/**
 * The handlers `h` and `on` gave an element, by event type. Each type is heard through one listener of the element's
 * own, which calls the handler its entry holds now: `morph` keeps an element and hands it the handlers of the draw it
 * stands for, so a press acts on what the newest draw showed.
 * @type {WeakMap<object, Map<string, { fn: any, relay: (e: any) => any }>>}
 */
const handlersOf = new WeakMap();

/**
 * Listen on an element as `h`'s `on…` attributes do — one handler for each event, the last given — so that `morph`
 * carries it to the element it keeps. A listener added with `addEventListener` stays with the element it was added to.
 * @param {any} el @param {string} type @param {any} fn  a function, called on the element, or an object with `handleEvent`
 */
export function on(el, type, fn) {
  let own = handlersOf.get(el);
  if (!own) handlersOf.set(el, (own = new Map()));
  const had = own.get(type);
  if (had) {
    had.fn = fn;
    return;
  }
  const entry = { fn, relay: (/** @type {any} */ e) => (typeof entry.fn === "function" ? entry.fn.call(el, e) : entry.fn?.handleEvent?.(e)) };
  own.set(type, entry);
  el.addEventListener(type, entry.relay);
}

/**
 * A drawing that never comes back taken apart: each element under `el` out of its parent, and every handler `h` and `on`
 * gave it taken back. What a frame still owes one of them — a scroll it was told of, an animation turning on it — holds
 * that element alone till the frame comes, never the drawing it was in nor what its handlers close over: a window that
 * got no frames (hidden, covered, the screen locked) kept every drawing a page threw away meanwhile, whole (the owner's
 * of 11-17). @param {any} el
 */
export function takeApart(el) {
  for (const k of Array.from(/** @type {any[]} */ (el?.children || []))) {
    takeApart(k);
    k.remove();
  }
  const own = handlersOf.get(el);
  if (!own) return;
  for (const [type, entry] of own) el.removeEventListener(type, entry.relay);
  handlersOf.delete(el);
}

/** `live` hears what `next` was given to hear, and nothing else it heard through `on`. @param {any} live @param {any} next */
function carryHandlers(live, next) {
  const mine = handlersOf.get(live);
  const theirs = handlersOf.get(next);
  if (mine) {
    for (const [type, entry] of mine) {
      if (theirs?.has(type)) continue;
      live.removeEventListener(type, entry.relay);
      mine.delete(type);
    }
  }
  if (theirs) for (const [type, entry] of theirs) on(live, type, entry.fn);
}

/** The markup `h`'s `html` or `setHtml` gave an element, as given: `morph` sets it again only where it differs. @type {WeakMap<object, string>} */
const markupOf = new WeakMap();

/** The element of the page each stub a draw made stands for (`same`). @type {WeakMap<object, any>} */
const sameAs = new WeakMap();
/** The stubs a draw met already, each counted once. @type {WeakSet<object>} */
const metStubs = new WeakSet();
/**
 * How many stubs were made and no draw has met yet: while none is out, a part made anew holds none, and the draws of
 * every other view look for none in what they put in the page (`real`).
 */
let stubsOut = 0;
/** The element a stub stands for, the stub counted met; undefined for anything else. @param {any} n */
const metAs = (n) => {
  const el = sameAs.get(n);
  if (el && !metStubs.has(n)) {
    metStubs.add(n);
    stubsOut--;
  }
  return el;
};

/**
 * A draw's word that `el`, an HTML element of the page, stands as it is: a stub of its tag and key, put in a draw where
 * `el` would be, which every draw meets as `el` itself — its attributes, words, handlers and children untouched, moved
 * only where it stood elsewhere. A part whose draw would be the same need not be made again to be drawn over itself (the
 * left bar's rows, the performance pass of 11-30: every whole draw made each row anew). `el` carries its `data-key`.
 * @param {any} el @returns {any}
 */
export function same(el) {
  const stub = document.createElement(String(el.tagName).toLowerCase());
  stub.setAttribute("data-key", String(el.getAttribute("data-key")));
  stub.setAttribute("data-same", "");
  sameAs.set(stub, el);
  stubsOut++;
  return stub;
}

/** What a draw puts in the page for `n`: the element a stub stands for, else `n`, the stubs under it made the elements. @param {any} n */
function real(n) {
  const kept = metAs(n);
  if (kept) return kept;
  if (stubsOut > 0 && n.nodeType === 1 && n.querySelector?.("[data-same]")) {
    for (const s of Array.from(/** @type {any[]} */ (n.querySelectorAll("[data-same]")))) s.replaceWith(metAs(s) ?? s);
  }
  return n;
}

/** An element's key among its siblings (`data-key`): a row kept by it as the list moves. @param {any} n @returns {string | null} */
const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute("data-key") : null);

/**
 * Whether `next` may be drawn into `live`: the same kind of node — an element of the same tag — and the same key. An
 * element that paints its own parts (`data-self`: a card whose buttons and words its own paint keeps, from what it
 * holds) is never drawn into, nor drawn into another: its handlers act on the parts it made, so it stands as itself —
 * passed again as itself — or another takes its place.
 * @param {any} live @param {any} next
 */
const sameKind = (live, next) =>
  live.nodeType === next.nodeType &&
  (live.nodeType !== 1 ||
    (live.tagName === next.tagName && live.namespaceURI === next.namespaceURI && keyOf(live) === keyOf(next) && !live.hasAttribute("data-self") && !next.hasAttribute("data-self")));

/** `live`'s attributes made `next`'s: those it lacks go, those that differ are set. @param {any} live @param {any} next */
function patchAttributes(live, next) {
  for (const x of Array.from(/** @type {any[]} */ (live.attributes || []))) {
    const keep = x.namespaceURI ? next.hasAttributeNS(x.namespaceURI, x.localName) : next.hasAttribute(x.name);
    if (keep) continue;
    if (x.namespaceURI) live.removeAttributeNS(x.namespaceURI, x.localName);
    else live.removeAttribute(x.name);
  }
  for (const x of Array.from(/** @type {any[]} */ (next.attributes || []))) {
    if (x.namespaceURI) {
      if (live.getAttributeNS(x.namespaceURI, x.localName) !== x.value) live.setAttributeNS(x.namespaceURI, x.name, x.value);
    } else if (live.getAttribute(x.name) !== x.value) live.setAttribute(x.name, x.value);
  }
}

/** A field's value and tick as the draw has them — save the field being typed in, which keeps what is typed. @param {any} live @param {any} next */
function patchField(live, next) {
  if (!/^(INPUT|TEXTAREA|SELECT)$/.test(live.tagName) || live === globalThis.document?.activeElement || live.type === "file") return;
  if (live.value !== next.value) live.value = next.value;
  if (live.checked !== next.checked) live.checked = next.checked;
}

/**
 * The element that stands for one a draw made and `morph` drew into it, by the one made: what a draw asks for after it
 * is drawn — a picture, a diff, a count — lands in the element on the page (`standing`).
 * @type {WeakMap<object, any>}
 */
const standsFor = new WeakMap();

/**
 * The element on the page that stands for `el`, one a draw made: the element `morph` kept in its place, or `el` itself
 * where it came in as itself, or stands already. A read that lands after its draw fills this one — the element it was
 * made with may have been spent by the draw.
 * @template T
 * @param {T} el
 * @returns {T}
 */
export function standing(el) {
  return standsFor.get(/** @type {any} */ (el)) ?? el;
}

/**
 * Whether `node` stands aside: in a container marked `data-aside` — in the document, hidden, kept to be shown again (the
 * transcript's shelf: the chat drawn just before the one on screen). What follows a node while it stands on the page
 * holds it on; what paints or offers for the page on screen leaves it be until it is back.
 * @param {Node | null | undefined} node
 */
export function isAside(node) {
  const el = /** @type {any} */ (node?.nodeType === 1 ? node : node?.parentElement);
  return !!el?.closest?.("[data-aside]");
}

/**
 * `live` made to look and act as `next`, of the same kind (`sameKind`), every element of it that stands kept. An
 * element whose draw says `data-placed` keeps its children: its owner places them, or a read that lands after the draw
 * fills them (`standing`).
 * @param {any} live @param {any} next
 */
function patch(live, next) {
  standsFor.set(next, live);
  if (live.nodeType !== 1) {
    if (live.data !== next.data) live.data = next.data;
    return;
  }
  if (next.hasAttribute("data-clock")) timed = true;
  patchAttributes(live, next);
  carryHandlers(live, next);
  if (!next.hasAttribute("data-placed")) {
    // Markup given whole is set again where it differs; the same, what it made stands as the page has it since — a
    // part the pointer lit keeps its light.
    const markup = markupOf.get(next);
    if (markup === undefined) {
      markupOf.delete(live);
      drawChildren(live, Array.from(next.childNodes));
    } else if (markupOf.get(live) !== markup) setHtml(live, markup);
  }
  patchField(live, next);
}

/**
 * Draw `next` — a node made for this draw — over `live` in place: where it is the same kind of node (an element of the
 * same tag and `data-key`), `live` stays and takes `next`'s attributes, words, handlers and children, each child kept
 * the same way; else `next` takes `live`'s place. A part drawn anew whole would put a new element under a resting
 * pointer — its hover starts over, and a press that began on the old one ends on another, so it never clicks (the
 * owner's of 11-01: buttons blinking under the pointer, clicks lost). `next` is spent: its nodes may be moved into
 * `live`. → the node that stands.
 * @param {any} live @param {any} next
 * @returns {any}
 */
export function morph(live, next) {
  const el = metAs(next) ?? next;
  if (live === el) return live;
  /** @type {any} */
  let out = live;
  return drawing(() => out, () => {
    if (el === next && sameKind(live, next)) patch(live, next);
    else {
      const put = real(el);
      live.replaceWith(put);
      if (onClock(put)) timed = true;
      out = put;
    }
    return out;
  });
}

/**
 * Make `parent`'s children `wanted`, in order, as `morph` draws one: each node made for this draw is drawn over the
 * child that stands for the same thing — the one of its `data-key`, or, with no key, the next of its tag in order —, and
 * comes in as itself where none does; a child nothing stands for leaves. A node passed that is `parent`'s child already
 * stays itself, and so does one already in the document elsewhere, moved here: an element a caller keeps is passed as
 * itself, never inside a node made for the draw. Only what is out of place moves (`placeChildren`). Words are taken as
 * `h` takes a child's.
 * @param {any} parent
 * @param {any[]} wanted
 */
export function morphChildren(parent, wanted) {
  drawing(() => parent, () => drawChildren(parent, wanted));
}

/** `morphChildren` within a draw. @param {any} parent @param {any[]} wanted */
function drawChildren(parent, wanted) {
  // A stub (`same`) is the element it stands for: itself where it stands, moved here where it stood elsewhere.
  const nodes = wanted
    .flat()
    .filter((n) => n !== null && n !== undefined && n !== false)
    .map((n) => (n.nodeType ? metAs(n) ?? n : document.createTextNode(String(n))));
  const itself = new Set(nodes.filter((n) => n.parentNode === parent || n.isConnected));
  /** @type {Map<string, any>} */
  const keyed = new Map();
  /** @type {any[]} */
  const loose = [];
  for (const k of Array.from(/** @type {any[]} */ (parent.childNodes))) {
    if (itself.has(k)) continue;
    const key = keyOf(k);
    if (key === null) loose.push(k);
    else if (!keyed.has(key)) keyed.set(key, k);
  }
  let from = 0;
  const out = nodes.map((n) => {
    if (itself.has(n)) return n;
    const key = keyOf(n);
    let match = null;
    if (key !== null) {
      const k = keyed.get(key);
      if (k && sameKind(k, n)) {
        match = k;
        keyed.delete(key);
      }
    } else {
      for (let j = from; j < loose.length; j++) {
        if (!sameKind(loose[j], n)) continue;
        match = loose[j];
        from = j + 1;
        break;
      }
    }
    if (!match) return real(n);
    patch(match, n);
    return match;
  });
  place(parent, out);
}

/**
 * `n` put before `ref` in `parent` (at its end where `ref` is null). A node that stands in the document moves within it
 * as itself (`moveBefore`): a frame keeps its document, a focus stays, an animation runs on — taken out and put back, a
 * turn's visual loaded again as its chat went to the transcript's shelf and came back. One that comes in from outside
 * the document, or where the page cannot move a node as itself, is inserted.
 * @param {any} parent @param {any} n @param {any} [ref]
 */
export function moveIn(parent, n, ref = null) {
  if (typeof parent.moveBefore === "function" && n.isConnected && parent.isConnected) parent.moveBefore(n, ref);
  else parent.insertBefore(n, ref);
}

/**
 * Make `parent`'s children exactly `wanted`, in order, moving only the nodes that are out of place: the longest run of
 * them already in order stays, the rest move (`moveIn`). A node that is detached and inserted again restarts its CSS
 * animations, so a child already where it belongs is never touched — `replaceChildren` detaches every child, even the
 * ones it puts back —, and one on a clock that comes in or moves is set on it again (`clocked`).
 * @param {Node} parent
 * @param {Node[]} wanted
 */
export function placeChildren(parent, wanted) {
  drawing(() => parent, () => place(parent, wanted.map((n) => metAs(n) ?? n)));
}

/** `placeChildren` within a draw. @param {any} parent @param {any[]} wanted */
function place(parent, wanted) {
  const keep = new Set(wanted);
  for (const n of Array.from(/** @type {any[]} */ (parent.childNodes))) if (!keep.has(n)) parent.removeChild(n);
  const now = Array.from(/** @type {any[]} */ (parent.childNodes));
  if (now.length === wanted.length && wanted.every((n, i) => now[i] === n)) return;
  const at = new Map(now.map((n, i) => [n, i]));
  const stay = rising(wanted.map((n) => at.get(n) ?? -1));
  // From the end, each node that moves or comes in goes before the one after it, which stands where it belongs.
  for (let i = wanted.length - 1; i >= 0; i--) {
    if (stay.has(i)) continue;
    const n = wanted[i];
    const ref = wanted[i + 1] ?? null;
    if (n.parentNode === parent && n.nextSibling === ref) continue;
    moveIn(parent, n, ref);
    if (!timed && onClock(n)) timed = true;
  }
}

/**
 * The longest run of `pos` that rises, as the indices of its items — none at -1 (a node not there yet) in it.
 * @param {number[]} pos @returns {Set<number>}
 */
function rising(pos) {
  /** @type {number[]} */
  const tails = [];
  const prev = new Array(pos.length).fill(-1);
  for (let i = 0; i < pos.length; i++) {
    const p = pos[i];
    if (p < 0) continue;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pos[tails[mid]] < p) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const out = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) out.add(i);
  return out;
}

/**
 * The field that has the focus gives it up, as a press elsewhere takes it: an input, a text area or a select whose value
 * was changed fires its `change` on the way, which is where a form keeps the edit. A key that acts on the edits (the
 * console's Ctrl+S) moves no focus, so it calls this first. Any other element keeps the focus.
 * @param {{ activeElement: any }} [doc]
 */
export function commitFocused(doc = document) {
  const el = doc.activeElement;
  if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(String(el.tagName)) && typeof el.blur === "function") el.blur();
}

/**
 * Assign already-escaped markup. Callers must have gone through `esc` / `md` / `mdDoc` first. Kept as given, for `morph`
 * to weigh against a draw's.
 * @param {HTMLElement} el
 * @param {string} html
 */
export function setHtml(el, html) {
  el.innerHTML = html;
  markupOf.set(el, String(html));
}
