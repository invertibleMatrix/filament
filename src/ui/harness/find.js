// @ts-check
// Find in task (AgentPlanUX §5.11; Ctrl+F). A small bar under the header's right end — never over the header's own
// buttons, and the status capsule steps down while it is open; matches are marked from the bottom up, as a chat is
// read (the owner's of 12-11): the newest is the first, Enter and the up chevron step to the older one, Shift+Enter
// and the down chevron back down; Esc closes and clears. The scope toggle searches the messages or the file changes (the
// Edit/Write cards and the Changes group) — the same DOM, a narrower root.
import { h } from "../lib/dom.js";
import { ICONS } from "./lib/icons.js";
import { pills } from "./lib/ui.js";

const MAX_MARKS = 200;

/**
 * Where `needle` stands in the text, newest first: the last node's last match first, up to the first node's first —
 * as many as `max` keeps, the newest where it cuts, and `capped` where more stood above them. Within a node the
 * offsets come back to front, the order its marks are made in (a mark splits its node; the offsets before it hold).
 * @param {readonly string[]} texts  the text nodes' words, in document order
 * @param {string} needle  lower case
 * @param {number} [max]
 * @returns {{ hits: { node: number, at: number }[], capped: boolean }}
 */
export function hitsNewestFirst(texts, needle, max = MAX_MARKS) {
  /** @type {{ node: number, at: number }[]} */
  const hits = [];
  if (!needle) return { hits, capped: false };
  for (let node = texts.length - 1; node >= 0; node--) {
    const hay = texts[node].toLowerCase();
    const positions = [];
    for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) positions.push(i);
    for (let k = positions.length - 1; k >= 0; k--) {
      if (hits.length === max) return { hits, capped: true };
      hits.push({ node, at: positions[k] });
    }
  }
  return { hits, capped: false };
}

/**
 * @param {HTMLElement} frame
 * @param {{ root: () => HTMLElement | null, prepare?: () => Promise<number>, reveal?: (needle: string) => void, letGo?: () => void }} cb
 *   `prepare` brings onto the page what it had not drawn of the transcript (the work of turns far from the screen) and
 *   says how much it brought; `reveal` draws, before each search, what is drawn only as it opens and holds the words
 *   (lower case) — a closed sub-agent card's body and calls —, and `letGo` lets that go again as the bar closes
 * @returns {{ open: () => void, close: () => void }}
 */
export function createFind(frame, cb) {
  const input = h("input", { class: "find-input", type: "text", placeholder: "Find in messages", "aria-label": "Find in messages" });
  const count = h("span", { class: "find-count", "aria-live": "polite" }, "");
  let marks = /** @type {HTMLElement[]} */ ([]);
  let at = 0;
  /** Whether the search stopped at MAX_MARKS with more matches still in the transcript. */
  let capped = false;
  let scope = "messages";
  const scopePills = pills([
    { id: "messages", label: "Messages" },
    { id: "changes", label: "File changes" },
  ], { active: scope, onChange: (id) => { scope = id; const words = id === "changes" ? "Find in file changes" : "Find in messages"; input.placeholder = words; input.setAttribute("aria-label", words); search(); } });

  const bar = h("div", { class: "find-bar hidden", role: "search" },
    h("div", { class: "find-row" },
      h("label", { class: "find-field" },
        h("span", { class: "find-ic", "aria-hidden": "true", html: ICONS.search }),
        input,
        count),
      h("span", { class: "find-steps" },
        h("button", { class: "ghost icon", type: "button", title: "Older (Enter)", "aria-label": "Older match", html: ICONS.chevronUp, onclick: () => step(1) }),
        h("button", { class: "ghost icon", type: "button", title: "Newer (Shift+Enter)", "aria-label": "Newer match", html: ICONS.chevronDown, onclick: () => step(-1) })),
      h("button", { class: "ghost icon find-x", type: "button", title: "Close (Esc)", "aria-label": "Close", html: ICONS.x, onclick: () => close() })),
    scopePills.el);
  frame.append(bar);

  // Unmarking leaves the text in pieces; the parent is re-joined, or the next search could not match across the seam
  // ("pars" found, then "parser" missing where the first search had cut it).
  const clear = () => {
    const parents = new Set();
    for (const m of marks) { if (m.parentNode) parents.add(m.parentNode); m.replaceWith(document.createTextNode(m.textContent || "")); }
    for (const p of parents) p.normalize();
    marks = [];
    count.textContent = "";
  };

  /** The nodes the scope covers: every text node of the transcript, or only those inside the change cards. */
  const roots = () => {
    const root = cb.root();
    if (!root) return [];
    if (scope === "messages") return [root];
    // Edit/Write stubs and the Changes group (their kind word), plus the round's file-change card — the card the
    // timeline renders is `.file-card` (its rows `.file-row`), not the older names this once matched.
    const rows = Array.from(root.querySelectorAll(".tool-row")).filter((r) => /^(Edited|Wrote|Editing|Writing|Changes|Vetoed|Declined)$/.test(r.querySelector(":scope > summary .tool-kind")?.textContent?.trim() || ""));
    // In the page's order, as the matches are counted from its end (`hitsNewestFirst`): the rows and the cards come
    // listed kind by kind.
    return [...rows, ...Array.from(root.querySelectorAll(".file-card"))].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  };

  const search = () => {
    clear();
    const q = input.value.trim();
    if (!q || q.length < 2) return;
    const needle = q.toLowerCase();
    cb.reveal?.(needle);
    // The text nodes are listed before any is marked: a mark splits its node and puts the match in a node of its own,
    // which a walker still running would reach next and mark again, inside the first — every search stacked 200
    // marks on its first match. A set, because the changes scope's roots can nest.
    /** @type {Set<Text>} */
    const listed = new Set();
    for (const root of roots()) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) listed.add(/** @type {Text} */ (n));
    }
    const nodes = [...listed];
    // Newest first, and past the cap the count says so ("200+") rather than passing the cap off as the total: the
    // marks kept are the newest, nearest where the chat is read.
    const found = hitsNewestFirst(nodes.map((n) => n.textContent || ""), needle);
    capped = found.capped;
    for (const { node: i, at: offset } of found.hits) {
      const node = nodes[i];
      if (!node.parentElement) continue;
      const mark = document.createElement("mark");
      mark.className = "find-hit";
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + q.length);
      try { range.surroundContents(mark); marks.push(mark); } catch { /* a range the DOM refuses to wrap */ }
    }
    at = 0;
    show();
  };

  const show = () => {
    marks.forEach((m, i) => m.classList.toggle("active", i === at));
    count.textContent = marks.length ? `${at + 1} of ${marks.length}${capped ? "+" : ""}` : "No matches";
    // A match inside a closed fold opens it, as the browser's own find does: scrolling to a hidden mark shows nothing.
    // A fold just opened has no box yet and then animates open (300ms), so the scroll is taken again on the next
    // frame and once it has grown; until one lands, the transcript's follow-the-tail keeps it at the bottom.
    const fold = (/** @type {Element | undefined} */ el) => /** @type {HTMLDetailsElement | null} */ (el?.closest("details:not([open])") || null);
    let opened = false;
    for (let d = fold(marks[at]); d; d = fold(d)) { d.open = true; opened = true; }
    const target = marks[at];
    const go = () => { if (target?.isConnected && target === marks[at]) target.scrollIntoView({ block: "center" }); };
    go();
    if (opened) { requestAnimationFrame(go); setTimeout(go, 360); }
  };

  /** @param {number} dir */
  const step = (dir) => { if (!marks.length) return; at = (at + dir + marks.length) % marks.length; show(); };

  input.addEventListener("input", search);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
  });

  const close = () => { clear(); cb.letGo?.(); bar.classList.add("hidden"); };

  return {
    // The segmented control measured nothing while the bar was hidden: its indicator is placed once it shows.
    open() {
      bar.classList.remove("hidden");
      scopePills.repaint();
      input.focus();
      input.select();
      // The search covers what is drawn: what the page had not read of the drawn turns is read now, and a search
      // typed meanwhile runs again over it.
      cb.prepare?.().then((brought) => { if (brought && !bar.classList.contains("hidden")) search(); }, () => {});
    },
    close,
  };
}
