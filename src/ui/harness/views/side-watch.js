// @ts-check
// Watch all (proposal_ux §4.7, Phase 5): the Sub Agents tab's second way to look — every agent at work for the chat at
// once, a tile each, two across, three where the tab is wide; laid out as the owner's of 12-04 (design artifact
// agents-tab-redrawn-bryh) draws it. A tile's head is its role's glyph with its state in the corner, what it works on
// and how long it has run, under it its model at its effort and who started it where your agent did not, as its row in
// the list; then what it asks you, with Open the ask, the call it is in, its newest words and the files it changed; its
// foot its round, a bar of what its window holds, Open beside and Stop. One that asks you wears an orange edge. A coding
// agent's own is read here and never stopped: its agent shares its calls and answers, not its thinking (AG-155). Nothing
// here starts anything (the owner's word of 10-18): a tile, and its title, open its thread. Each tile is kept by its
// agent's id and built again only when what it says changes; its clock moves on every paint.
import { clocked, h, morphChildren, standing } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { isGuest, rowIcon, stateBadge, tileWords, watchAll } from "../lib/side.js";
import { guestOn, makerMark, makerNamed, makerOf, onKey, subagentOn } from "../lib/makers.js";
import { state } from "../state.js";
import { teamsOn } from "../../lib/teams-on.js";

/** What the grid says while no agent works. */
export const WATCH_EMPTY = "No agent is at work in this chat now. Each one shows here while it works: yours, the main agent's, a team's and its coding agent's own.";
/** The same while Settings › Experimental's Teams switch is off (src/ui/lib/teams-on.js). */
export const WATCH_EMPTY_ALONE = "No agent is at work in this chat now. Each one shows here while it works: yours, the main agent's and its coding agent's own.";
/** Under a coding agent's own: what its agent shares of it. */
const OWN_NOTE = "Its coding agent shares its calls and answers, not its thinking.";

/**
 * @param {{ open: (id: string) => void, beside?: (id: string) => void, stop?: (id: string) => void }} io
 *   `open`: its thread, in the tab; `beside`: its thread in a pane beside the chat; `stop`: one of Filament's stopped
 * @param {{ h?: typeof h, place?: (parent: any, wanted: any[]) => void, drawIn?: (parent: any, nodes: any[]) => void }} [o]
 *   the tests' fake DOM and its way into a host (`drawIn`; `place`, which the grid no longer reads, is the Agents tab's)
 * @returns {{ el: any, paint: (rows: import("../lib/subagents.js").SubagentRow[], own: import("../lib/subagents.js").GuestRow[], now: number) => number }}
 */
export function createWatchAll(io, o = {}) {
  const mk = o.h || h;
  const drawIn = o.drawIn || morphChildren;
  const grid = mk("div", { class: "sw-grid" });
  const empty = mk("p", { class: "sw-empty" }, WATCH_EMPTY);
  const el = mk("div", { class: "sw", role: "region", "aria-label": "Every agent at work" }, grid, empty);
  /** Each tile drawn, by its agent's id: what it says, and its clock. @type {Map<string, { el: any, key: string, took: any }>} */
  const tiles = new Map();

  /**
   * @param {import("../lib/subagents.js").SubagentRow | import("../lib/subagents.js").GuestRow} r
   * @param {ReturnType<typeof tileWords>} w
   */
  const make = (r, w) => {
    const id = r.id;
    const asks = !!w.ask;
    const maker = makerOf(isGuest(r) ? guestOn(r) : subagentOn(r));
    /**
     * A press on one of its buttons is that button's alone: the tile's own press, which opens its thread, never follows.
     * @param {() => void} fn
     */
    const alone = (fn) => (/** @type {any} */ e) => {
      e?.stopPropagation?.();
      fn();
    };
    const took = mk("span", { class: "sw-took" }, w.took);
    const stop = !isGuest(r) && io.stop
      ? mk("button", { class: "sw-stop", type: "button", "data-writes": "", "aria-label": "Stop", title: "Stop it now; what it finished is kept as its report", onclick: alone(() => io.stop?.(id)), html: ICONS.square })
      : null;
    const head = mk("div", { class: "sw-head" },
      mk("span", { class: "sw-av", role: "img", "aria-label": `${w.name}, ${asks ? "waits for you" : "at work"}`, html: /** @type {any} */ (ICONS)[rowIcon(r)] || ICONS.bot }, stateBadge(mk, asks ? "ask" : "run")),
      mk("div", { class: "sw-at" },
        mk("div", { class: "sw-l1" }, mk("button", { class: "sw-name", type: "button", title: "Open its thread", onclick: alone(() => io.open(id)) }, w.title), took),
        mk("div", { class: "sw-l2" },
          makerNamed(maker) ? makerMark(mk, maker, { small: true }) : null,
          w.model ? mk("span", { class: "sw-model", ...(w.modelTip ? { title: w.modelTip } : {}) }, w.model) : null,
          w.tag ? mk("span", { class: `sw-tag${w.tagTone ? ` is-${w.tagTone}` : ""}` }, w.tag) : null)));
    const ask = w.ask
      ? mk("div", { class: "sw-ask", role: "group", "aria-label": `${w.name} asks you` },
        mk("p", { class: "sw-ask-q" }, mk("span", { class: "sw-ask-ic", "aria-hidden": "true", html: ICONS.hand }), w.ask.question ? w.ask.verb : `It ${w.ask.verb}`),
        w.ask.what ? mk("code", { class: "sw-ask-what", title: w.ask.whole }, w.ask.what) : null,
        mk("div", { class: "sw-ask-acts" },
          mk("button", { class: "inst-btn sw-ask-open", type: "button", onclick: alone(() => io.open(id)) }, "Open the ask"),
          mk("span", { class: "sw-ask-note" }, w.ask.question ? "You answer it in its thread." : "You answer in its thread; nothing runs until you allow it.")))
      : null;
    // The call it is in, turning on the page's clock: a tile drawn again never starts it over.
    const now = w.now
      ? mk("div", { class: "sw-now" }, mk("span", { class: "sw-spin", "aria-hidden": "true", ...clocked(0, "spin") }), mk("span", { class: "sw-now-label" }, w.now.label), mk("code", { class: "sw-now-text", title: w.now.text }, w.now.text))
      : null;
    const body = mk("div", { class: "sw-body" },
      ask,
      now,
      w.words ? mk("p", { class: "sw-words", title: w.words }, w.words) : null,
      w.changes ? mk("div", { class: "sw-changes" }, mk("span", { class: "sw-changes-ic", "aria-hidden": "true", html: ICONS.gitBranch }), mk("span", { class: "sw-changes-text" }, w.changes)) : null,
      w.own ? mk("p", { class: "sw-note" }, OWN_NOTE) : null);
    const ctx = w.context;
    const foot = mk("div", { class: "sw-foot", ...(w.tip ? { title: w.tip } : {}) },
      w.round ? mk("span", { class: "sw-round" }, `Round ${w.round}`) : null,
      ctx?.fill != null ? mk("span", { class: `sw-cm${ctx.tone ? ` is-${ctx.tone}` : ""}`, "aria-hidden": "true" }, mk("i", { style: `width:${Math.max(2, Math.round(ctx.fill * 100))}%` })) : null,
      ctx || w.figures ? mk("span", { class: "sw-figs" }, ctx ? ctx.held : w.figures) : null,
      mk("span", { class: "sw-sp" }),
      io.beside ? mk("button", { class: "sw-icon sw-beside", type: "button", "aria-label": "Open beside", title: "Its thread in a pane beside the chat", onclick: alone(() => io.beside?.(id)), html: ICONS.panelRight }) : null,
      stop);
    // A press anywhere on it reads it whole: its thread, where its work streams.
    const tile = mk("section", { class: `sw-tile${asks ? " is-asks" : ""}${w.own ? " is-own" : ""}`, "data-id": id, "data-key": id, "aria-label": w.title, onclick: () => io.open(id) }, head, body, foot);
    return { el: tile, took };
  };

  return {
    el,
    /**
     * Drawn again at each pulse: a tile whose words moved is drawn again over the one that stands — in place, its Stop
     * and its links under a resting pointer the elements they were (the owner's of 11-01: buttons blinking, clicks
     * lost) —, the others keep their place, their clocks moved; says how many work.
     */
    paint(rows, own, now) {
      empty.replaceChildren(teamsOn(state.config) ? WATCH_EMPTY : WATCH_EMPTY_ALONE);
      const live = watchAll(rows, own);
      const ids = new Set(live.map((r) => r.id));
      for (const id of [...tiles.keys()]) if (!ids.has(id)) tiles.delete(id);
      drawIn(grid, live.map((r) => {
        const w = tileWords(r, now);
        const key = JSON.stringify([w.name, w.title, w.model, w.modelTip, w.tag, w.tagTone, w.ask, w.now, w.words, w.changes, w.round, w.context, w.figures, w.tip, rowIcon(r), onKey(isGuest(r) ? guestOn(r) : subagentOn(r))]);
        let tile = tiles.get(r.id);
        if (!tile || tile.key !== key) {
          tile = { ...make(r, w), key };
          tiles.set(r.id, tile);
        } else tile.took.replaceChildren(w.took);
        return tile.el;
      }));
      // A tile drawn over the one that stood is that one from now on: its clock is the one on the page.
      for (const [id, t] of tiles) tiles.set(id, { ...t, el: standing(t.el), took: standing(t.took) });
      empty.classList.toggle("hidden", live.length > 0);
      return live.length;
    },
  };
}
