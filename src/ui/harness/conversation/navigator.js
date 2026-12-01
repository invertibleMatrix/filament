// @ts-check
// The query-map rail: one dot per user message, hidden until
// the pointer nears the frame's left edge, a hover preview card (query + answer), and a click that scrolls that
// turn to the top with a highlight. The rail appears once a conversation has at least two turns. It stands beside the
// transcript alone, from its top to where it ends (`place`), never down beside the composer (the owner's of 10-31).
// Its dots keep their size and room: twenty show at most, and a longer chat's scroll, the current turn's kept in
// sight, a fade at an end with more past it (the owner's of 12-01: the ticks of a long chat squeezed into a block).
import { h } from "../../lib/dom.js";

/** How far the fade at an end of the column reaches (harness.css, `.nav-ticks.up` and `.down`). */
const FADE = 24;

/** The hover swell: the dot pointed at (or the current turn's) 1.75, its neighbours 1.35, the next 1.15. @param {number} distance */
function scaleFor(distance) {
  if (distance === 0) return 1.75;
  if (distance === 1) return 1.35;
  if (distance === 2) return 1.15;
  return 1;
}

/**
 * @param {{ onJump: (index: number) => void, previewOf: (index: number) => { query: string, answer: string } }} cb
 * @returns {{ el: HTMLElement, setCount: (n: number) => void, setActive: (i: number) => void, arm: (on: boolean) => void, place: (head: number, tail: number) => void }}
 */
export function createNavigator(cb) {
  const ticks = h("div", { class: "nav-ticks" });
  const preview = h("div", { class: "nav-preview hidden" },
    h("p", { class: "nav-q" }),
    h("p", { class: "nav-a" }));
  const el = h("nav", { class: "turn-nav hidden", "aria-label": "turn navigator" }, ticks, preview);
  /** @type {HTMLElement[]} */
  let dots = [];
  /** Each dot's tick, the button that holds it. @type {HTMLElement[]} */
  let marks = [];
  let hover = -1;
  let active = -1;

  const paint = () => {
    const focus = hover >= 0 ? hover : active;
    dots.forEach((dot, i) => {
      const d = focus < 0 ? 99 : Math.abs(i - focus);
      dot.style.transform = `scale(${scaleFor(d)})`;
      dot.classList.toggle("focus", hover >= 0 && i === hover);
      dot.classList.toggle("current", i === active);
    });
  };

  /** A fade at each end of the column with more ticks past it. */
  const edges = () => {
    ticks.classList.toggle("up", ticks.scrollTop > 0);
    ticks.classList.toggle("down", ticks.scrollTop + ticks.clientHeight < ticks.scrollHeight - 1);
  };
  ticks.addEventListener("scroll", edges);

  /** The current turn's tick in sight: a rail shorter than its ticks scrolls them, and the tick of the turn the
   *  transcript stands on is never left off its end, nor under the fade there. */
  const showActive = () => {
    const mark = marks[active];
    if (mark) {
      const top = mark.offsetTop - FADE;
      const bottom = mark.offsetTop + mark.offsetHeight + FADE;
      const most = Math.max(0, ticks.scrollHeight - ticks.clientHeight);
      if (top < ticks.scrollTop) ticks.scrollTop = Math.max(0, top);
      else if (bottom > ticks.scrollTop + ticks.clientHeight) ticks.scrollTop = Math.min(most, bottom - ticks.clientHeight);
    }
    edges();
  };

  /** @param {number} n */
  function setCount(n) {
    el.classList.toggle("hidden", n < 2);
    if (dots.length === n) return;
    dots = [];
    marks = [];
    ticks.replaceChildren();
    for (let i = 0; i < n; i++) {
      const dot = h("span", { class: "nav-dot" });
      const btn = h("button", {
        class: "nav-tick",
        type: "button",
        "aria-label": `jump to turn ${i + 1}`,
        "aria-posinset": String(i + 1),
        "aria-setsize": String(n),
      }, dot);
      btn.addEventListener("pointerenter", () => {
        hover = i;
        const p = cb.previewOf(i);
        preview.querySelector(".nav-q").textContent = p.query || "(no text)";
        preview.querySelector(".nav-a").textContent = p.answer || "…";
        preview.classList.remove("hidden");
        // By its dot, wherever the column stands in the rail: the card's top on the dot's, within the rail.
        const top = btn.getBoundingClientRect().top - el.getBoundingClientRect().top;
        preview.style.top = `${Math.max(0, Math.min(top, el.clientHeight - 96))}px`;
        paint();
      });
      btn.addEventListener("pointerleave", () => { hover = -1; preview.classList.add("hidden"); paint(); });
      btn.addEventListener("click", () => cb.onJump(i));
      ticks.append(btn);
      dots.push(dot);
      marks.push(btn);
    }
    paint();
    showActive();
  }

  /** At each scroll of the transcript: only a move to another turn paints the rail again. @param {number} i */
  function setActive(i) {
    if (i === active) return;
    active = i;
    paint();
    showActive();
  }

  /** The rail shows only while the pointer is near the frame's left edge. @param {boolean} on */
  function arm(on) {
    el.classList.toggle("armed", on);
  }

  /**
   * Beside the transcript alone: `head` and `tail`, how far its box stands from the frame's top and foot — the bands
   * over it and the dock under it, which grows with a long draft, the steer line, a card that asks.
   * @param {number} head @param {number} tail
   */
  function place(head, tail) {
    el.style.setProperty("--head-gap", `${head}px`);
    el.style.setProperty("--tail-gap", `${tail}px`);
    showActive();
  }

  return { el, setCount, setActive, arm, place };
}
