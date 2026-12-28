// @ts-check
// The tool renderers: one row per hand through the shared layout, and groups formed from
// consecutive completed stubs of one family (Explore, Changes, Terminal). A card shows only what the events
// carried — chars and ms as facts, the command the call was given, never output or a diff that was not computed.
// What a row says is described apart from the page (lib/tool-row.js, by lib/tool-calls.js and lib/tool-groups.js), so the
// phone's rows say the same; here it is drawn, with what only a page does — presses, a diff read as its card is shown,
// a running command's clock, rows kept from one drawing to the next.
// The Appearance switches reach in here: the three group toggles and "Show todos".
import { h, morph, morphChildren, on, placeChildren, setHtml, standing } from "../../../lib/dom.js";
import { prefs } from "../../prefs.js";
import { ICONS } from "../../lib/icons.js";
import { toolRow, rowWords, fileChip, chipActions } from "./layout.js";
import { endFromList, waitsFor } from "../../lib/agent-words.js";
import { readChange, changeKnown, readWhenShown } from "../../lib/diff-render.js";
import { fmt } from "../../../lib/format.js";
import { mdChat } from "../../lib/md-stream.js";
import { callNamedIn, callRev } from "../../lib/labels.js";
import { archivedStubs, displayState, foreground, kindOfStub, line, proposedOf, runningFor, spaceCall } from "../../lib/tool-calls.js";
import { groupRuns, shownCalls, steadyRuns } from "../../lib/tool-groups.js";
import { agentCall, describeAgent, describeCall, describeGroup, describeThread, heldWords, planFacts } from "../../lib/tool-row.js";
import { inlineMarks } from "../../widgets/kit.js";
import { pictureUrl, pictureThumb, pictureLost } from "../../lib/picture-view.js";
import { drewPart, madePart } from "../agent-card.js";
import { followStore } from "../subagent-marks.js";
import { ticking } from "../turn.js";
import { chatLinkEl } from "../../lib/chat-open.js";
import { VISIT_HEADERS } from "../../lib/visit.js";
import { nextFrame } from "../../lib/weak-frame.js";
import { routineCard } from "../routine-card.js";
export { archivedStubs, askAnswerWords, claudeArtifactLink, familyOf, kindOfStub, movedResult, readFacts, searchHits, stoppedResult, threadWhere, turnPictures } from "../../lib/tool-calls.js";
export { groupRuns, steadyRuns, workSentence } from "../../lib/tool-groups.js";

/** @typedef {{ chain: string, n: number, agent?: string, there?: import("./layout.js").There | null }} TurnAt  a turn's
 *  chat and number (an agent's thread: its exchange's, and `agent`, the agent): where its edit cards ask their call's
 *  own change (HarnessV4_Four_Plan E22). `there`: an agent's on another machine, whose calls ran there — its changes,
 *  files and pictures are that machine's, and its cards ask nothing of this one's */

/** The grouping switches, as groupRuns reads them. */
function groupToggles() {
  return {
    explore: prefs.get("groupExplore") !== false,
    terminal: prefs.get("groupTerminal") !== false,
    changes: prefs.get("groupChanges") !== false,
  };
}

/** The class each card's look wears. */
const LOOKS = { term: "term-card", pictures: "term-card picture-card", image: "term-card image-card", sub: "sub-card", ask: "ask-card", edit: "edit-card", stack: "" };
/** The blocks that are words alone: their element and its class. */
const WORD_BLOCKS = {
  given: ["pre", "term-cmd"], asked: ["pre", "term-cmd mem-asked"], rest: ["p", "pane-note mem-given"], note: ["p", "pane-note"],
  none: ["div", "term-none"], label: ["div", "sub-label"], words: ["div", "sub-prompt"], answer: ["div", "ask-a"],
};

/**
 * A block of a row's body (lib/tool-row.js `RowBlock`), drawn.
 * @param {import("../../lib/tool-row.js").RowBlock} b @param {any} t  the row's call @returns {HTMLElement}
 */
function blockEl(b, t) {
  switch (b.is) {
    case "box": return h("div", LOOKS[b.look] ? { class: LOOKS[b.look] } : {}, ...b.parts.map((p) => blockEl(p, t)));
    // `data-result`: the card draws its result here, so an archived one reads it whole as it opens (`wholeResult`).
    case "result": return h("pre", { class: `term-out${b.fail ? " fail" : ""}`, "data-result": "" }, b.text);
    case "output": return termOut(`term-out${b.fail ? " fail" : ""}${b.held ? " held" : ""}`, b.text, true);
    case "live": return termOut("term-out live", t.live);
    case "command": return h("pre", { class: "term-cmd" }, "$ ", b.text);
    case "question": return h("div", { class: "ask-q" }, ...(b.marks ? inlineMarks(h, b.text) : [b.text]));
    case "more": return h("details", { class: "shot-words" }, h("summary", {}, b.title), ...b.parts.map((p) => blockEl(p, t)));
    case "pictures": return picturesEl(b);
    case "image": return imageShot(b, t);
    case "plan": return h("div", { class: "plan-card-body" }, ...b.items.map((it) => h("div", { class: `plan-item ${it.state}` }, planIcon(it.state, b.live), h("span", {}, it.text))));
    case "tasks": return h("div", { class: "plan-card-body" }, ...b.list.map((x) => h("div", { class: "plan-item" }, h("span", { class: "tg-row-id" }, x.id), h("span", {}, x.text))));
    case "errors":
      return h("ul", { class: "lsp-errors" },
        b.list.map((e) => h("li", {}, e.at ? [h("span", { class: "lsp-at" }, e.at), e.text] : e.text)),
        b.more ? h("li", { class: "lsp-more" }, b.more) : null);
    case "change": return h("div", { class: "inline-diff-slot", "data-path": b.path, "data-placed": "" });
    case "markdown": {
      const el = h("div", { class: "sub-prompt sub-report a-md" });
      setHtml(el, mdChat(b.text, null).out);
      return el;
    }
    default: {
      const [tag, cls] = WORD_BLOCKS[b.is];
      return h(tag, { class: cls }, b.text);
    }
  }
}

/**
 * A part of a row's words (lib/tool-row.js `RowWords`), drawn.
 * @param {import("../../lib/tool-row.js").RowWords} p @param {import("./layout.js").There | null} there @returns {(string | HTMLElement)[]}
 */
function wordsEl(p, there) {
  if (typeof p === "string") return [p];
  switch (p.is) {
    case "file": return [fileChip(p.path, there)];
    // The change as +green/−red — in LINES, from the round's working-tree snapshot, the same numbers as the turn's files
    // card (they were estimated tokens, and never filled). Read after the card is drawn: they land in the part that stands
    // for this one (`standing`), which a drawing of the card again leaves as it is (`data-placed`).
    case "counts": return [h("span", { class: "edit-counts", "data-placed": "", title: "lines added and removed: from the round's working-tree snapshot, else from the call itself" })];
    case "errors": return [h("span", { class: "edit-errors", title: "errors the language server found in the file as this call left it" }, p.text)];
    case "subject": return [h("span", { class: "tool-subject", title: p.text }, p.text)];
    case "exit": return [h("span", { class: "tool-exit" }, p.text)];
    case "said": return [h("span", {}, p.text)];
    case "marks": return inlineMarks(h, p.text);
    case "link": return [h("a", { class: "tool-link", href: p.url, target: "_blank", rel: "noopener noreferrer", title: "Open it on claude.ai, in your browser", onclick: (/** @type {Event} */ e) => e.stopPropagation() }, p.url.replace(/^https:\/\//, ""))];
    case "chat": {
      // Its press opens the thread (app.js `chatLinks`), and leaves the row folded as it was.
      const open = chatLinkEl(p.title, p.id);
      open.addEventListener("click", (e) => e.stopPropagation());
      return [open];
    }
  }
}

/**
 * A described row as `toolRow` takes it: its icon, its words and its body, drawn.
 * @template {Pick<import("../../lib/tool-row.js").CallRow, "icon" | "primary" | "secondary" | "body">} D
 * @param {D} d @param {any} t  its call @param {import("./layout.js").There | null} [there]
 */
const drawn = (d, t, there = null) => ({
  ...d,
  icon: /** @type {Record<string, string>} */ (ICONS)[d.icon],
  primary: d.primary.flatMap((p) => wordsEl(p, there)),
  secondary: typeof d.secondary === "string" ? d.secondary : d.secondary.flatMap((p) => wordsEl(p, there)),
  body: d.body ? blockEl(d.body, t) : undefined,
});

/** Open state remembered per tool id for the session — a rebuild mints fresh records, so the id is the key. */
const openState = new Map();
/** The calls whose card the person opened among a group's rows, by id: they stay in it (`heldOpen`). @type {Set<string>} */
const openedInGroup = new Set();

/**
 * The rows a caller drew last, kept where it keeps them (`o.drawn`: the timeline's, one per turn). A running turn's
 * cards are drawn again on every run event, and a call whose record did not change keeps the row it has: drawn anew,
 * its picture shrank to its placeholder and grew back, and its diff and its output's end came a moment later, so the
 * turn's work flickered at every call (the owner's words of 10-18). A sub-agent's card reads the session's list as
 * well: it is kept while that row says the same, and while nothing its run's events said of it moved (its `rev`,
 * labels.js) — drawn again at every frame, a long turn's cards were its frames' heaviest work (the performance
 * Hunter's find of 10-25).
 * @typedef {Map<string, { sig: string, row: HTMLElement, quick?: string | null }>} DrawnRows
 */
/** What a call's row is drawn from: its record as the run's events left it, and the options that reach its card.
 *  @param {any} t @param {{ runId?: string, round?: number | null, turnAt?: TurnAt | null, onPrompt?: any, live?: boolean, outcomes?: boolean }} o */
const rowSig = (t, o) => JSON.stringify([t, o.runId ?? null, o.round ?? null, o.turnAt ?? null, !!o.onPrompt, !!o.live, !!o.outcomes]);
/** What reaches a call's card besides its record; whether its turn runs (`live`), which holds a long command's card open; whether its host draws how it ended (`outcomes`). @param {{ runId?: string, round?: number | null, turnAt?: TurnAt | null, onPrompt?: any, live?: boolean, outcomes?: boolean }} o */
const optsSig = (o) => JSON.stringify([o.runId ?? null, o.round ?? null, o.turnAt ?? null, !!o.onPrompt, !!o.live, !!o.outcomes]);
/**
 * A call's row kept while it holds: first by how its alignment counts its moves (`quick`, labels.js `callRev`) — the
 * one read at every frame —, else by what it is drawn from read whole (`full`), asked only where another alignment
 * made the record (the turn's own log read again at its end), so a row whose call did not change is kept then too.
 * `full` null: drawn again whenever `quick` differs — into the row that stands (`drawInto`).
 * @param {DrawnRows | null | undefined} drawn @param {string} key @param {string | null} quick @param {(() => string) | null} full @param {() => HTMLElement} make
 */
function keptCall(drawn, key, quick, full, make) {
  const was = drawn?.get(key);
  if (was && quick && was.quick === quick) return was.row;
  const sig = full ? full() : null;
  if (was && sig != null && was.sig === sig) {
    was.quick = quick;
    return was.row;
  }
  const row = drawInto(was?.row, make);
  drawn?.set(key, { sig: sig ?? "", row, quick });
  return row;
}
/** A number for each drawing of a row — one made, or drawn again into the one that stands — so a group knows its rows
 *  as the same drawings: its line is drawn from their calls. */
const drawings = /** @type {WeakMap<HTMLElement, number>} */ (new WeakMap());
let drawCount = 0;
/** @param {HTMLElement} row */
const drawingOf = (row) => drawings.get(row) ?? (drawings.set(row, ++drawCount), drawCount);
/**
 * A row drawn again: what `make` drew, drawn into the row that stands for the same thing (dom.js `morph`), else the
 * one made. Made anew, a running command's row was a new element at each line of its output, and its Run in background
 * or the row itself under a resting pointer blinked and lost the press (the owner's of 11-01: "buttons … start
 * blinking … sometimes the clicks even don't pass through"). A maker that draws into the row that stands itself hands
 * that one back (`subagentRow`). Each drawing counts anew (`drawingOf`).
 * @param {HTMLElement | undefined} was @param {() => HTMLElement} make
 */
function drawInto(was, make) {
  const made = make();
  const row = was && was !== made ? morph(was, made) : made;
  drawings.set(row, ++drawCount);
  return row;
}

/**
 * The row `drawn` keeps under `key` while what it is drawn from (`sig`) holds, else one drawn again into it
 * (`drawInto`), kept. Exported for the timeline's own rows (a message the loop read, drawn among the cards).
 * @param {DrawnRows | null | undefined} drawn @param {string} key @param {string} sig @param {() => HTMLElement} make
 */
export function keptRow(drawn, key, sig, make) {
  const was = drawn?.get(key);
  if (was && was.sig === sig) return was.row;
  const row = drawInto(was?.row, make);
  drawn?.set(key, { sig, row });
  return row;
}
/** Each image card's picture, read once per call, the latest few kept: the read, and what it read once it has — a card
 *  drawn again draws that at once. */
const shots = /** @type {Map<string, { read: Promise<{ src: string, note: string }>, got?: { src: string, note: string } }>} */ (new Map());
const SHOTS_KEPT = 24;

/**
 * An image the agent made, as its card shows it, opened whole in the side pane from its chip or the picture. One the
 * files route cannot show (outside the session's folder, too large, gone) is named by its chip and says why it is not
 * shown. One made on another machine (`away`) is that machine's file: none of this computer's is read for it; a page
 * that reads no files opens no such row (`stubOf`).
 * @param {Extract<import("../../lib/tool-row.js").RowBlock, { is: "image" }>} b @param {any} t
 */
function imageShot(b, t) {
  const file = b.path;
  /** @param {{ src: string, note: string }} r */
  const shown = (r) => (r.src
    ? h("img", { class: "code-img", src: r.src, alt: b.alt, title: "Open it in the side pane", onclick: () => chipActions.open?.(file) })
    : h("p", { class: "pane-note" }, r.note));
  let held = null;
  if (b.away) held = { read: Promise.resolve({ src: "", note: b.away }), got: { src: "", note: b.away } };
  else if (chipActions.readFile) {
    held = shots.get(t.id);
    if (!held) {
      const read = Promise.resolve(chipActions.readFile?.(file)).then(
        (r) => (r?.kind === "image" && r.dataUrl ? { src: String(r.dataUrl), note: "" } : { src: "", note: r?.note ? `Not shown: ${r.note}.` : "Not shown: the file is not an image the viewer reads." }),
        () => ({ src: "", note: "Not shown: the file is outside this session's folder, or gone." }));
      const entry = /** @type {{ read: typeof read, got?: { src: string, note: string } }} */ ({ read });
      read.then((r) => { entry.got = r; });
      held = entry;
      shots.set(t.id, entry);
      if (shots.size > SHOTS_KEPT) shots.delete(shots.keys().next().value ?? "");
    }
  }
  if (!held) return h("div", { class: "image-shot" });
  // Read already, the picture is drawn with its card; else it lands in the box that stands for this one once read.
  const got = held.got;
  const shot = h("div", { class: "image-shot", ...(got ? {} : { "data-placed": "" }) }, got ? shown(got) : null);
  if (!got) held.read.then((r) => standing(shot).replaceChildren(shown(r)));
  return shot;
}

/**
 * One kept picture's thumbnail (HarnessV4_Tasks U9), served by Filament (picture-view.js `pictureThumb`), the `i`th of
 * `list` (`shown`), which the viewer steps through.
 * @param {string} ref @param {string} alt @param {(img: HTMLElement) => void} onGone
 * @param {{ src: string, alt: string }[]} [list] @param {number} [i]
 */
const thumb = (ref, alt, onGone, list = [], i = 0) => pictureThumb(pictureUrl(ref), alt, onGone, list.length > 1 ? { list, at: i } : null);

/** The pictures as the viewer steps through them, made once for all their thumbnails. @param {{ ref: string, alt: string }[]} pics */
const shown = (pics) => pics.map((p) => ({ src: pictureUrl(p.ref), alt: p.alt }));

/**
 * The pictures a call handed its model (HarnessV4_Tasks U9): thumbnails Filament serves, a click opening one whole over
 * the page. One no longer kept says so in its place, and any the run log could not keep are counted, with why.
 * @param {import("../../lib/tool-row.js").PicturesBlock} b
 */
function picturesEl(b) {
  if (b.away) return h("div", { class: "tool-shots-wrap" }, h("p", { class: "pane-note" }, b.away));
  const swept = b.list.some((im) => pictureLost(pictureUrl(im.ref)));
  const gone = b.list.length ? h("p", { class: `pane-note${swept ? "" : " hidden"}` }, b.gone) : null;
  const list = shown(b.list);
  return h("div", { class: "tool-shots-wrap" },
    b.list.length
      ? h("div", { class: b.list.length > 1 ? "tool-shots many" : "tool-shots" },
          ...b.list.map((im, i) => thumb(im.ref, im.alt, (img) => {
            img.classList.add("gone");
            if (gone) standing(gone).classList.remove("hidden");
          }, list, i)))
      : null,
    gone,
    b.lost ? h("p", { class: "pane-note" }, b.lost) : null);
}

/**
 * A turn's pictures under its folded work (HarnessV4_Tasks U9): its work folds, what the agent saw stays in view —
 * every one, in one row that scrolls sideways, the newest in view (timeline.js `paintShots`), each opening whole in a
 * viewer that steps through them all. Its newest five stood alone, the rest behind a button that opened the turn's
 * first fold: one turn showed 5 of its 90 (the owner's of 11-05). Hidden once every fold of the turn is open
 * (harness.css, timeline.js `showCopies`): the cards show them there.
 * @param {{ ref: string, alt: string }[]} pics
 */
export function pictureStrip(pics) {
  const list = shown(pics);
  /** @type {HTMLElement} */
  const strip = h("div", { class: "work-shots", role: "group", "aria-label": `${pics.length} picture${pics.length === 1 ? "" : "s"} this turn's tools handed the agent` },
    ...pics.map((p, i) => thumb(p.ref, p.alt, (img) => {
      // A picture swept leaves the strip; the card in the fold says it is no longer kept.
      img.remove();
      if (!strip.querySelector("img")) strip.classList.add("hidden");
    }, list, i)));
  return strip;
}

/**
 * A plan item's status icon: done a check, pending a ring, the one in progress a spinner (the owner's of 11-10, where it
 * was an arrow) — turning while its turn runs (`live`), still once it is over or where motion is reduced.
 * @param {string} word @param {boolean} live
 */
const planIcon = (word, live) => h("span", { class: `plan-ic ${word}${word === "doing" && live ? " is-live" : ""}`, html: word === "done" ? ICONS.circleCheck : word === "doing" ? ICONS.loader : ICONS.circle });

/**
 * Whether a call's card stands apart from the work once its turn settles: Filament's own agent that drew or
 * published — no picture or page is behind "Worked for…" (HarnessV4_Visuals_Plan VS-D50, HarnessV4_Artifacts_Plan
 * AFC-100: you do not go looking) —, or a routine or a watcher it proposed, whose card switches it on (the owner's of
 * 11-12: proposed right in the chat).
 * @param {any} t  the call's stub
 */
export const apartCall = (t) => {
  if (spaceCall(t) && proposedOf(t)) return true;
  if (!t?.sub?.agentId) return false;
  const id = String(t.sub.agentId);
  const exchange = Number(t.sub.exchange) || 0;
  return !!chipActions.drewOf?.(id, exchange)?.drew.length || !!chipActions.madeOf?.(id, exchange)?.length;
};

/**
 * A sub-agent's row (lib/tool-row.js `describeAgent`). A press opens its thread on the right; an archived call without
 * its agent's events opens nothing.
 * @param {any} t @param {{ prompt?: () => void }} base @param {{ onPrompt?: (t: any) => void, runId?: string, round?: number | null, turnAt?: TurnAt | null, drawn?: DrawnRows | null, live?: boolean, outcomes?: boolean }} o
 */
function subagentRow(t, base, o) {
  const { thread, naming, ...d } = describeAgent(t, { outcomes: o.outcomes, end: subagentEnd(t), waits: callWaits(t), run: o.runId });
  // The card that stands for this call (`rememberedStub`'s): drawn into, where there is one.
  const stands = o.drawn?.get(`call:${t.id}`)?.row || null;
  const row = toolRow({
    ...base,
    ...drawn(d, t),
    ...(thread && chipActions.openSubagent ? { onOpen: opensThread(thread), title: "Open its thread on the right: what it was told, its work and its answer" } : {}),
  });
  // A call not named yet: its line marks the call it waits for, and names it when the wait is out.
  if (naming) row.querySelector(".tool-secondary")?.setAttribute("data-call", naming.id);
  /** The row on the page. @param {HTMLElement} card */
  const placed = (card) => {
    if (naming) nameWhenLong(card, naming);
    return card;
  };
  // What Filament's own agent drew (HarnessV4_Visuals_Plan VS-D50) and published (HarnessV4_Artifacts_Plan AFC-100): a
  // line each under its row, each picture opened under it, each artifact in its own tab; the lines
  // follow the page's list, where the drawing is said before the turn hears of anything. Made once with the card: its
  // row is drawn into the one that stands, and the lines and the pictures opened under it stay as they are.
  if (!t.sub?.agentId) return placed(stands && stands !== row ? morph(stands, row) : row);
  const id = String(t.sub.agentId);
  const exchange = Number(t.sub.exchange) || 0;
  const agent = `${id}:${exchange}`;
  if (stands?.classList.contains("sub-drew") && stands.getAttribute("data-agent") === agent) {
    morph(stands.children[0], row);
    return placed(stands);
  }
  const drew = drewPart(id, exchange);
  const made = madePart(id, exchange);
  const paint = paintsBoth(drew, made);
  paint();
  followStore(drew.line, paint);
  // `data-helper`: the exchange its lines speak of, which a turn's Made chip brings into view (timeline.js `toMade`).
  return placed(h("div", { class: "sub-drew", "data-agent": agent, "data-helper": agent, "data-self": "" }, row, drew.line, drew.box, made.line));
}

/**
 * What a sub-agent's row keeps after its drawing — the press that opens its thread, the paint its lines follow — made
 * here, holding what it names alone: one made in `subagentRow` held that drawing's whole scope, and through its list of
 * calls the row it drew to patch the one on the page, so every row kept a dead twin of itself for as long as it stood
 * (the lab's of 11-17: 19,370 of a hidden window's 19,604 nodes let go of).
 * @param {string} id
 */
const opensThread = (id) => () => chipActions.openSubagent?.(id);
/** A call's prompt shown, holding the call alone: one made in `stubOf` held its drawing's scope (layout.js
 *  `pressesPrompt`). @param {(t: any) => void} show @param {any} t */
const showsPrompt = (show, t) => () => show(t);
/** A group's toggle, kept as its open state by its own key: made here, as the press above, so it holds the key alone —
 *  one made in `roundRows` held the box its drawing made and dropped. @param {string} key */
const keepsOpen = (key) => (/** @type {Event} */ e) => openState.set(key, /** @type {HTMLDetailsElement} */ (e.currentTarget).open);
/** @param {{ paint: () => void }} drew @param {{ paint: () => void }} made */
const paintsBoth = (drew, made) => () => {
  drew.paint();
  made.paint();
};

/**
 * A sub-agent's running call named on its card's line once it has run a while, though no event of its own comes to
 * draw the card again — where the line on the page still waits for that call: a card drawn since, for its next call or
 * its end, says what it says then. @param {Element} card @param {{ id: string, words: string, ms: number }} w
 */
function nameWhenLong(card, w) {
  globalThis.setTimeout?.(() => {
    const el = Array.from(card.querySelectorAll(".tool-secondary[data-call]")).find((x) => x.getAttribute("data-call") === w.id);
    if (!el) return;
    el.removeAttribute("data-call");
    el.textContent = w.words;
  }, w.ms);
}

/**
 * A command's output, scrolled to its end once it is in the page: the newest lines are where a running command is,
 * and where a finished one says how it ended. `result`: the call's result, not its live output (`previewParts`).
 * @param {string} cls @param {string} text @param {boolean} [result]
 */
function termOut(cls, text, result = false) {
  // `data-end`: the timeline puts it at its end as it places the cards, in the frame it is drawn (`keepOutputs`).
  const el = h("pre", { class: cls, "data-end": "", ...(result ? { "data-result": "" } : {}) }, text);
  // Held weakly till the frame (lib/weak-frame.js): a callback over each output drawn kept every drawing a window made
  // while it got no frames (the owner's of 11-17).
  nextFrame(el, outputToEnd);
  return el;
}

/**
 * The nearest row closed around an element, or null where every row around it stands open: what a closed row holds is
 * not laid out, and each read of its size laid that row out on its own. @param {Element} el
 */
export function shutRowOf(el) {
  let row = el.closest("details");
  while (row && /** @type {HTMLDetailsElement} */ (row).open) row = /** @type {any} */ (row.parentNode)?.closest?.("details") ?? null;
  return /** @type {HTMLDetailsElement | null} */ (row);
}

/**
 * A command's output not yet at its end (`data-end`) put there: now, where it can be seen, else as the row closed
 * around it opens. @param {HTMLElement} el
 */
export function outputToEnd(el) {
  if (!el.hasAttribute("data-end")) return;
  el.removeAttribute("data-end");
  atEnd(el);
}
/**
 * The outputs each closed row puts at their end as it opens, held weakly: the row hears its opening once, however many
 * drawings of its outputs came while it was closed — a listener for each held every drawing of a running command's
 * output (the review of 11-17: 253,131 listeners where a clean drawing has 148,277).
 * @type {WeakMap<Element, Set<WeakRef<HTMLElement>>>}
 */
const endsOnOpen = new WeakMap();
/** @param {HTMLElement} el */
const atEnd = (el) => {
  const shut = shutRowOf(el);
  if (!shut) return void (el.scrollTop = el.scrollHeight);
  const waiting = endsOnOpen.get(shut);
  if (waiting) {
    for (const r of waiting) if (!r.deref()?.isConnected) waiting.delete(r);
    waiting.add(new WeakRef(el));
    return;
  }
  endsOnOpen.set(shut, new Set([new WeakRef(el)]));
  shut.addEventListener("toggle", openedToEnd);
};
/** A closed row opened: its outputs still drawn go to their end, or wait for a row still closed around them. @param {Event} e */
function openedToEnd(e) {
  const row = /** @type {HTMLDetailsElement} */ (e.currentTarget);
  if (!row.open) return;
  const waiting = endsOnOpen.get(row);
  endsOnOpen.delete(row);
  row.removeEventListener("toggle", openedToEnd);
  for (const r of waiting || []) {
    const el = r.deref();
    if (el?.isConnected) atEnd(el);
  }
}

/** The change each edit card's diff shows, by the part that holds it (`stubOf`'s edit rows). @type {WeakMap<Element, string>} */
const diffShown = new WeakMap();
/** What each edit card's diff draws as its card opens, by the part that holds it: its change, read. @type {WeakMap<Element, { change: string, draw: () => Promise<HTMLElement | null> }>} */
const diffOf = new WeakMap();

/**
 * An edit card's read of its change and its counts, made apart from the drawing: the closures one call makes share its
 * scope, and this one waits — its fold closed, its card far below the screen — so made in `stubOf` it held that
 * drawing, and the card it built to draw into the one that stands (Fable 5.2's review of 11-17). It finds its parts in
 * the row it is given; the parts a read lands in are the ones that stand for them (`standing`). The counts are the
 * row's own, said as the card is shown; the diff is drawn only while the card stands open, and let go as it closes
 * (`diffToggled`): a diff is an element a line and a span a token, and every closed card of a long turn drawing its own
 * held the owner's window at 300,000 elements (12-11).
 * @param {string | null} runId @param {string} target @param {number | null} round @param {any} call
 */
const readsChange = (runId, target, round, call) => (/** @type {Element} */ row) => {
  const counts = row.querySelector(".edit-counts");
  const slot = row.querySelector(".inline-diff-slot");
  if (!counts || !slot) return;
  const change = JSON.stringify([runId, target, round, call]);
  readChange(runId, target, {
    round,
    call,
    onCounts: (plus, minus) => morphChildren(standing(counts), [" ", plus ? h("span", { class: "diff-add" }, `+${fmt.n(plus)}`) : null, minus ? h("span", { class: "diff-del" }, `−${fmt.n(minus)}`) : null]),
  }).then((c) => {
    const at = standing(slot);
    if (!c.draw || !at.isConnected) return;
    diffOf.set(at, { change, draw: c.draw });
    if (cardOf(at)?.open) drawDiff(at);
  });
};

/** The card a diff's part stands in. @param {Element} slot */
const cardOf = (slot) => /** @type {HTMLDetailsElement | null} */ (slot.closest("details.tool-row"));

/**
 * A diff drawn into its part, where its change is read and the part shows another or none: what stands is left as it
 * is — where the reader scrolled it, what they selected in it. A drawing let go of before it landed is not placed.
 * @param {Element} slot
 */
function drawDiff(slot) {
  const d = diffOf.get(slot);
  if (!d || diffShown.get(slot) === d.change) return;
  diffShown.set(slot, d.change);
  d.draw().then((el) => {
    if (diffShown.get(slot) !== d.change) return;
    if (!el || !slot.isConnected) return void diffShown.delete(slot);
    slot.replaceChildren(el);
  });
}

/** An edit card opened or closed: its diff drawn, or let go — its next opening draws it anew. @param {HTMLDetailsElement} fold */
function diffToggled(fold) {
  const slot = fold.querySelector(".inline-diff-slot");
  if (!slot || cardOf(slot) !== fold) return;
  if (fold.open) return drawDiff(slot);
  diffShown.delete(slot);
  slot.replaceChildren();
}

/**
 * The Background button on a running command's card (HarnessV4_Four_Plan E21): pressed, the command goes on as a
 * background shell and the agent has its answer; the card ends as that answer lands. A press that cannot move it says
 * why in a toast (`chipActions.toBackground`), and the button is pressable again. Sent, it says so on every drawing of
 * its row until the card ends (`sending`): the row is drawn again at each line of the command's output.
 * @param {string} runId @param {string} callId
 */
function backgroundButton(runId, callId) {
  const key = `${runId}\n${callId}`;
  const busy = sending.has(key);
  const made = /** @type {HTMLButtonElement} */ (h("button", {
    class: "tool-bg", type: "button", "data-writes": "",
    title: "Send it to the background: it keeps running, the agent has its answer now and goes on, and it is told when the command ends",
    ...(busy ? { disabled: "" } : {}),
    onclick: (/** @type {Event} */ e) => {
      // On the folded row: the press moves the command and never opens its card.
      e.preventDefault();
      e.stopPropagation();
      const btn = /** @type {HTMLButtonElement} */ (e.currentTarget);
      btn.disabled = true;
      btn.textContent = "Sending…";
      // Another drawing of its button (a group's folded line, the card in it) may have sent it already: sent once.
      const pressed = sending.get(key);
      if (pressed) return void pressed.add(btn);
      const mine = new Set([btn]);
      sending.set(key, mine);
      void chipActions.toBackground?.(runId, callId).then((why) => {
        if (!why) return;
        sending.delete(key);
        // Each as it stands on the page: a draw may have kept another element in its place (`standing`).
        for (const b of mine) {
          const at = standing(b);
          at.disabled = false;
          at.textContent = "Run in background";
        }
      });
    },
  }, busy ? "Sending…" : "Run in background"));
  // Drawn while it is sent, it reads so, and a refusal gives it back with the one pressed.
  if (busy) sending.get(key)?.add(made);
  return made;
}
/** The commands sent to the background whose card has not ended, by run and call, with the buttons pressed or drawn for
 *  each while it is sent (`backgroundButton`). @type {Map<string, Set<HTMLButtonElement>>} */
const sending = new Map();

/**
 * How long a running command runs before its folded row offers Run in background (the Designer's of 10-28, on the
 * owner's "when you run a command it's card shows up as opened. not needed"): a quick command's row never shows it, so
 * no link flashes on every `ls` where a press meant to open the row lands.
 */
export const OFFER_AFTER_MS = 5000;
/** How long a call has run, by its start's clock; 0 where its start is not known. @param {any} t */
const ranFor = (t) => (Number(t.at) > 0 ? Math.max(0, Date.now() - Number(t.at)) : 0);
/**
 * A command whose card the person opened, while its turn runs: running or ended, it stays open where it stands, so its
 * output and then its result land in the box they were reading and nothing below it moves — out of any group where it
 * stood alone (a running call joins one, `groupRuns`), in its group where they opened it there (`openedInGroup`). Its
 * turn's view keeps it where it stood once the turn settles (`boxRuns`); the chat opened again draws it with the rest
 * of the work. The page opens no command's card by itself.
 * @param {any} t @param {boolean} live
 */
export const heldOpen = (t, live) => live && (t.state === "running" || t.state === "done" || t.state === "failed") && foreground(t) && openState.get(t.id) === true;
/**
 * A running command's Run in background shows once it has run OFFER_AFTER_MS — unless it ended first — though no event
 * of its own comes to draw it again then. @param {HTMLElement} btn @param {any} t
 */
function offerWhenLong(btn, t) {
  const wait = OFFER_AFTER_MS - ranFor(t);
  if (wait <= 0) return btn;
  btn.classList.add("hidden");
  const w = typeof window !== "undefined" ? window : null;
  w?.setTimeout?.(() => {
    if (t.state === "running") btn.classList.remove("hidden");
  }, wait);
  return btn;
}

/**
 * An edit's row: the finished call carries its file's inline diff (§5.4, B2), fetched once from the run's changes and
 * rendered by the rich renderer — where they hold nothing of the file (outside every git place, or a turn with no
 * run), the call's own change (HarnessV4_Four_Plan E22): a call that ran alone, so a change never made never
 * looks made (FO-D8). While running the row stays closed and light. The counts and the diff are read after the card is
 * drawn: each lands in the part that stands for its own (`standing`).
 * @param {any} t @param {{ prompt?: () => void }} base @param {{ runId?: string, round?: number | null, turnAt?: TurnAt | null, live?: boolean, outcomes?: boolean }} o
 */
function changeRow(t, base, o) {
  // One on another machine (`there`) changed that machine's file: nothing of this one's record is asked for it.
  const there = o.turnAt?.there || null;
  const call = !there && t.state === "done" && o.turnAt && t.id != null && !t.idless ? { chain: o.turnAt.chain, n: o.turnAt.n, ...(o.turnAt.agent ? { agent: o.turnAt.agent } : {}), id: String(t.id) } : null;
  const d = describeCall(t, { outcomes: o.outcomes, there, change: !!(o.runId || call) });
  const row = toolRow({ ...base, ...drawn(d, t, there) });
  const target = changeIn(d.body)?.path;
  /** @type {((row: Element) => void) | null} */
  let read = null;
  let known = false;
  if (target) {
    const runId = o.runId ? String(o.runId) : null;
    const round = Number.isInteger(t.round) ? t.round : o.round ?? null;
    // The change it shows: a card drawn again reads it again, and the diff that stands is left as it is — where the
    // reader scrolled it, what they selected in it.
    read = readsChange(runId, target, round, call);
    known = changeKnown(runId, target, round, call);
  }
  // A change read already draws at once; else the card reads once it is shown (V4-D304): a closed fold's wait.
  if (read && known) read(row);
  else if (read) readWhenShown(row, read);
  return row;
}
/** An edit's own change among what its row opens to. @param {import("../../lib/tool-row.js").RowBlock | undefined} b @returns {{ path: string } | undefined} */
const changeIn = (b) => (b?.is === "change" ? b : b?.is === "box" ? /** @type {any} */ (b.parts.find((p) => p.is === "change")) : undefined);

/**
 * A command's row (HarnessV4_Four_Plan E21): while it runs, its seconds after its words, never cut with a long
 * command's, and past OFFER_AFTER_MS its Run in background where it may move (the Designer's of 10-28), through the run
 * that runs it — a helper's own (FO-D20), else the turn's. Its card stands folded however long it runs; one the person
 * opened stays open at its end while its turn runs (`heldOpen`), its box's height kept: the result lands where the live
 * output stood.
 * @param {any} t @param {{ prompt?: () => void }} base @param {{ runId?: string, live?: boolean, outcomes?: boolean }} o
 */
function commandRow(t, base, o) {
  const running = t.state === "running";
  const moveRun = o.runId || null;
  const movable = running && !!t.movable && !!moveRun && !!chipActions.toBackground;
  // Its card ended: a press that sent it says so no more.
  if (!running && moveRun) sending.delete(`${moveRun}\n${t.id}`);
  const d = describeCall(t, { outcomes: o.outcomes, movable, held: heldOpen(t, !!o.live) });
  const after = running ? [ticking(h("span", { class: "tool-clock" }), Number(t.at) || Date.now(), runningFor), movable ? offerWhenLong(backgroundButton(String(moveRun), String(t.id)), t) : null] : undefined;
  return toolRow({ ...base, ...drawn(d, t), after });
}

/**
 * One stub, as lib/tool-row.js describes it. `outcomes`: its host draws how each call ended (an agent's thread): a
 * command's ✓ or ✗ (`ranOutcome`), and a refused call's status red, as a failure's.
 * @param {any} t
 * @param {{ onPrompt?: (t: any) => void, runId?: string, round?: number | null, turnAt?: TurnAt | null, drawn?: DrawnRows | null, live?: boolean, outcomes?: boolean }} [o]
 */
function stubOf(t, o = {}) {
  const state = displayState(t);
  if (state !== t.state) t = { ...t, state };
  const base = { prompt: t.requestId && o.onPrompt ? showsPrompt(o.onPrompt, t) : undefined };
  const k = kindOfStub(t);
  if (agentCall(t)) return subagentRow(t, base, o);
  if (k === "write" || k === "edit") return changeRow(t, base, o);
  if (foreground(t)) return commandRow(t, base, o);
  const there = o.turnAt?.there || null;
  const d = describeCall(t, { outcomes: o.outcomes, live: o.live, there });
  const made = spaceCall(t) ? proposedOf(t) : null;
  if (made) return proposalRow(t, { ...base, ...d }, made, o.drawn?.get(`call:${t.id}`)?.row || null);
  // An image the agent made is shown where the page reads files.
  if (k === "image" && d.body && !there && !chipActions.readFile) return toolRow({ ...base, ...drawn({ ...d, body: undefined, open: false }, t) });
  return toolRow({ ...base, ...drawn(d, t, there) });
}

/**
 * A thread the agent started, as its row (lib/tool-row.js `describeThread`).
 * @param {any} t @param {any} base @param {any} a @param {string} facts
 */
export const threadRow = (t, base, a, facts) => toolRow({ ...base, ...drawn(describeThread(t, a, facts), t) });

/**
 * A routine or a watcher the agent proposed or changed with Filament's space tool — its loop's call, or a coding
 * agent's over Filament's MCP server —, proposed right in the chat (the owner's of 11-12): its row says what the call
 * did and names it, opened Filament's answer; under it, folded or not, the card that switches it on (routine-card.js).
 * Drawn again, its row is drawn into the one that stands and the card stays where it is, never out of the page: a
 * field of its sheet keeps its focus.
 * @param {any} t @param {import("../../lib/tool-row.js").CallRow} d @param {import("../routine-card.js").Proposed} made
 * @param {Element | null} [stands]  the call's row as it stands
 */
function proposalRow(t, d, made, stands = null) {
  const row = toolRow(drawn(d, t));
  const card = routineCard(made, String(t.id));
  const key = `rp:${t.id}`;
  if (stands?.classList.contains("rp-call") && stands.getAttribute("data-key") === key) {
    morph(stands.children[0], row);
    if (stands.children[1] !== card) stands.children[1]?.replaceWith(card);
    return stands;
  }
  return h("div", { class: "rp-call", "data-key": key, "data-self": "" }, row, card);
}

/**
 * A stub whose open state survives the next rebuild; where the caller keeps its rows (`drawn`), the row itself while
 * the call's record holds — a sub-agent's card is drawn again each time (`DrawnRows`).
 * @param {any} t @param {{ onPrompt?: (t: any) => void, runId?: string, round?: number | null, turnAt?: TurnAt | null, drawn?: DrawnRows | null, live?: boolean, outcomes?: boolean }} [o]
 */
function rememberedStub(t, o = {}) {
  if (o.drawn && t.id != null && !t.sub && kindOfStub(t) !== "subagent") {
    const rev = callRev(t);
    return keptCall(o.drawn, `call:${t.id}`, rev && `${rev}|${optsSig(o)}`, () => rowSig(t, o), () => openStub(t, o));
  }
  if (o.drawn && t.id != null) {
    const rev = callRev(t);
    return keptCall(o.drawn, `call:${t.id}`, rev && `${rev}|${callRev(t.sub)}|${optsSig(o)}|${JSON.stringify(subagentEnd(t))}|${callWaits(t)}`, null, () => openStub(t, o));
  }
  return openStub(t, o);
}
/** A sub-agent's end as the session's list says it, where its run's events no longer can (`endFromList`). @param {any} t */
function subagentEnd(t) {
  const told = t.sub || null;
  return endFromList(told, told?.agentId && chipActions.subagentRow ? chipActions.subagentRow(String(told.agentId)) : null, !!chipActions.subagentsKnown?.(), chipActions.subagentLogged);
}
/** What a call's running sub-agent waits for before it begins, as the session's list says it; "" for none. @param {any} t */
const callWaits = (t) => (t.sub?.agentId ? waitsFor(t.sub, chipActions.subagentRow?.(String(t.sub.agentId)) || null) : "");
/** @param {any} t @param {{ onPrompt?: (t: any) => void, runId?: string, round?: number | null, turnAt?: TurnAt | null, drawn?: DrawnRows | null, live?: boolean, outcomes?: boolean }} o */
function openStub(t, o) {
  const row = stubOf(t, o);
  // An agent's row stands with the line of what it drew under it (`subagentRow`), a proposal's with its card
  // (`proposalRow`).
  const fold = row.classList.contains("sub-drew") || row.classList.contains("rp-call") ? row.children[0] : row;
  if (fold?.tagName === "DETAILS") {
    const det = /** @type {HTMLDetailsElement} */ (fold);
    // An archived call its transcript cut: its whole result read as it opens, let go of as it closes (`wholeResult`).
    const cut = fold === row ? cutResultAt(t, o) : null;
    // An explicit choice (open or collapsed) beats what stubOf set; without one, keep it.
    if (openState.get(t.id) != null) det.open = openState.get(t.id) === true;
    // Only a press on the row is the person's choice: a toggle the page made (a card drawn open), remembered as theirs,
    // would open the card again by itself after it ended. Heard through `on`: a row drawn again into the one that
    // stands hands it these, and a card that stands as itself (a sub-agent's) hears one of each, not one per drawing.
    let pressed = false;
    const summary = det.querySelector("summary");
    if (summary) {
      on(summary, "click", () => { pressed = true; });
      // Enter or Space on the row opens it in its own handler (layout.js toolRow), with no click.
      on(summary, "keydown", (/** @type {KeyboardEvent} */ e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) pressed = true; });
    }
    // The row it toggles is the one that hears it (`e.currentTarget`): the row this drawing made, closed over here, was
    // kept by the row that stands — a twin of every row drawn again (the review of 11-17).
    on(det, "toggle", (/** @type {Event} */ e) => {
      const opened = /** @type {HTMLDetailsElement} */ (e.currentTarget);
      if (pressed) {
        openState.set(t.id, opened.open);
        // Opened among a group's rows, it stays in that group while its turn runs (`heldOpen`).
        if (opened.open && opened.closest?.("[data-group]")) openedInGroup.add(t.id);
        else openedInGroup.delete(t.id);
      }
      pressed = false;
      if (cut) wholeResult(opened, t, o, cut);
      diffToggled(opened);
    });
  }
  return row;
}

/**
 * Where an archived call's whole result is read, when its card was sent the head of it alone (`archivedStubs`: the
 * whole length past the preview): its turn and its id. Null for any other — a run's call, whose events carry what they
 * carry, an agent thread's, whose record is its conversation, or one no id names.
 * @param {any} t @param {{ turnAt?: TurnAt | null }} o @returns {{ chain: string, n: number, id: string } | null}
 */
function cutResultAt(t, o) {
  if (t.source !== "archive" || t.id == null || t.idless || !o.turnAt || o.turnAt.agent) return null;
  const preview = String(t.preview || "");
  return preview && Number(t.chars) > preview.length ? { chain: o.turnAt.chain, n: o.turnAt.n, id: String(t.id) } : null;
}

/** What a card whose result was cut holds while it is open, by its row: the body that shows the preview, to go back to
 *  as it closes; the body that shows the whole, while it does; the line under the preview that says the whole is on its
 *  way or why it is not shown; and the read that is the card's own (`asked`: a read a close outran lands nowhere).
 *  @type {WeakMap<Element, { preview: Element, whole: Element | null, line: Element | null, reading: boolean, asked: number }>} */
const wholes = new WeakMap();

/** What a card says where its whole result is not shown, by the server's `why`. */
const NO_WHOLE_RESULT = Object.freeze({
  later: "The rest is not in the turn's record yet: it shows once the turn has written it.",
  absent: "The rest is not in the turn's record: only its head was kept.",
});

/**
 * An archived card whose transcript carried the head of its result alone (the owner's of 11-15: "fold the tool calls
 * such that long text is not held in memory, and clicking that tool call may simply ask for wait until that part is
 * loaded from disk"). Opened, it shows its preview at once with a line that says the whole is being read, then the
 * whole in the preview's place, drawn as the card draws its preview; closed, it goes back to the preview and lets the
 * whole go, so the page holds no whole result it does not show. A read that fails, or a turn whose record does not hold
 * the result yet, leaves the preview and says so; the next open asks again. A card whose body draws no result (a done
 * edit's is its change) asks nothing.
 * @param {HTMLDetailsElement} det @param {any} t @param {{ turnAt?: TurnAt | null }} o @param {{ chain: string, n: number, id: string }} at
 */
function wholeResult(det, t, o, at) {
  let s = wholes.get(det);
  if (!det.open) {
    if (!s) return;
    s.asked++;
    s.reading = false;
    s.line?.remove();
    s.line = null;
    if (s.whole) s.whole.replaceWith(s.preview);
    s.whole = null;
    return;
  }
  if (!s) {
    // The body `toolRow` put after the row's summary.
    const body = det.children[1];
    if (!body?.querySelector("[data-result]")) return;
    wholes.set(det, (s = { preview: body, whole: null, line: null, reading: false, asked: 0 }));
  }
  if (s.whole || s.reading) return;
  const state = s;
  const asked = ++state.asked;
  state.reading = true;
  state.line?.remove();
  const reading = h("div", { class: "tk-wait", role: "status" }, h("span", { class: "tk-spin", "aria-hidden": "true", html: ICONS.loader }), h("span", {}, "Reading the whole result…"));
  state.preview.append(reading);
  state.line = reading;
  void readResult(at).then((r) => {
    if (state.asked !== asked || !det.open) return;
    state.reading = false;
    state.line?.remove();
    state.line = null;
    const drawn = r.ok ? stubOf({ ...t, preview: r.result, chars: r.cut ? r.chars : r.result.length }, o) : null;
    const whole = drawn?.tagName === "DETAILS" ? drawn.children[1] : null;
    if (whole) {
      state.preview.replaceWith(whole);
      state.whole = whole;
      return;
    }
    const why = /** @type {keyof typeof NO_WHOLE_RESULT} */ (r.ok ? "" : r.why);
    const note = h("p", { class: "pane-note" }, (!r.ok && r.status === 404 && NO_WHOLE_RESULT[why]) || `The whole result could not be read${!r.ok && r.error ? `: ${r.error}` : ""}.`);
    state.preview.append(note);
    state.line = note;
  });
}

/**
 * A call's whole result from its turn's record (`GET /sessions/:id/turns/:n/calls/:call/result`), or why not: the
 * answer's status, its `why` and its words, or the read's failure.
 * @param {{ chain: string, n: number, id: string }} at
 * @returns {Promise<{ ok: true, result: string, chars: number, cut: boolean } | { ok: false, status: number, why: string, error: string }>}
 */
async function readResult(at) {
  try {
    const r = await fetch(`/api/sessions/${encodeURIComponent(at.chain)}/turns/${at.n}/calls/${encodeURIComponent(at.id)}/result`, { headers: { "x-filament-ui": "1", ...VISIT_HEADERS } });
    const j = await r.json().catch(() => null);
    if (r.ok && typeof j?.result === "string") return { ok: true, result: j.result, chars: Number(j.chars) || j.result.length, cut: j.cut === true };
    return { ok: false, status: r.status, why: String(j?.why || ""), error: String(j?.error || "") };
  } catch (e) {
    return { ok: false, status: 0, why: "", error: String(/** @type {any} */ (e)?.message || e) };
  }
}

/**
 * One box's rows: consecutive completed stubs of one family collapse into a group, and calls of mixed kinds between
 * the groups into one work row; a live stub streams alone. `asksApart`: the calls whose cards stand apart are left
 * out — a helper that drew, a proposal (`apartCall`) — a settled turn draws them outside its fold (`apartRows`).
 * `drawn`: the rows the caller drew last, kept while their calls' records hold (`DrawnRows`). `outcomes`: each row says
 * how its call ended (`stubOf`).
 * @param {any} cell
 * @param {{ onPrompt?: (t: any) => void, runId?: string, round?: number | null, turnAt?: TurnAt | null, asksApart?: boolean, drawn?: DrawnRows | null, live?: boolean, outcomes?: boolean }} [o]
 * @returns {HTMLElement[]}
 */
export function roundRows(cell, o = {}) {
  // The round rides to each stub, so an edit's diff and counts are its own round's.
  o = { ...o, round: Number.isInteger(cell.round) ? cell.round : null };
  const tools = shownCalls(cell).filter((t) => !(o.asksApart && apartCall(t)));
  const toggles = groupToggles();
  /** @type {HTMLElement[]} */
  const rows = [];
  // The round's groups, found once (they were found again from each call on: a sub-agent's hundreds of calls made
  // every frame of its card quadratic, the performance Hunter's find of 10-25). The groups of what follows a group
  // are the ones the whole finds there; where the turn's view keeps its rows, the rows the box had grow (`boxRuns`).
  const groups = new Map(boxRuns(tools, toggles, o.live ? (t) => heldOpen(t, true) && !openedInGroup.has(t.id) : undefined, o).map((g) => [g.start, g]));
  let i = 0;
  while (i < tools.length) {
    const t = tools[i];
    const found = groups.get(i);
    const run = found ? tools.slice(i, i + found.length) : [t];
    if (run.length >= 2) {
      const { family } = /** @type {{ family: string }} */ (found);
      const kids = run.map((x) => rememberedStub(x, o));
      // The group's open state lives under its OWN key: sharing the first child's made opening the child stamp the
      // group (and a rebuild then reopened the group, which stamped the child — cards opening by themselves).
      const gk = `group:${run[0].id}`;
      // The part of a row parted where a call must stand alone now, or a call left: open where the person had that
      // row open, so the calls they were reading stay in view (`steadyRuns`).
      const from = /** @type {{ from?: string }} */ (found).from;
      if (from && openState.get(gk) === undefined && openState.get(`group:${from}`) === true) openState.set(gk, true);
      // A call of the group that runs, the newest where several do: the row names it while it runs (`runningGroupRow`).
      const now = run.findLast((x) => x.state === "running") || null;
      /** The box of its rows this drawing made — empty: they are rows of their own, placed in the box that stands once
       *  the group is drawn (a drawing's box would take them off the page). @type {HTMLElement | null} */
      let box = null;
      // Kept while its rows are the same drawings (`DrawnRows`, `drawingOf`): its line is drawn from their calls. While
      // one runs, while each call stands as it did: a line of a command's output draws that command's row in the box,
      // not the group's line again, which says nothing of it.
      const sig = now ? `${family}|${run.map((x) => `${x.id}:${x.state}`).join(",")}|${optsSig(o)}` : `${family}|${kids.map(drawingOf).join(",")}`;
      const group = keptRow(o.drawn, gk, sig, () => {
        /** @type {import("./layout.js").RowParts} */
        const parts = {
          ...drawn(describeGroup(run, family), null),
          body: (box = h("div", { class: "tool-children", "data-placed": "", "data-group": "" })),
          open: openState.get(gk) || false,
        };
        const made = now ? runningGroupRow(now, run.length - 1, parts, o) : toolRow(parts);
        on(made, "toggle", keepsOpen(gk));
        return made;
      });
      const drawnBox = /** @type {HTMLElement | null} */ (box);
      if (drawnBox) placeChildren(standing(drawnBox), kids);
      rows.push(group);
      i += run.length;
    } else {
      rows.push(rememberedStub(t, o));
      i++;
    }
  }
  return rows;
}

/**
 * A group whose call runs (`groupRuns`): its sentence, the call counted as it will stand once it ends, until that call
 * has run a moment (labels.js CALL_NAMED_AFTER_MS: a quick call never swaps the line's words in and out, the owner's of
 * 11-04); then, folded, that call's own line, as its row reads standing alone — its words, its seconds, its Run in
 * background —, how many more calls the row holds, and how many of them failed. Opened, its sentence over each of its
 * calls, the running one among them. Once none of its calls runs, it is drawn again as the group's own row.
 * @param {any} now  the call that runs @param {number} more @param {import("./layout.js").RowParts} parts  the group's own
 * @param {any} o  `roundRows`' options
 */
function runningGroupRow(now, more, parts, o) {
  // Drawn with no kept rows: a card that draws into the row that stands would hand that one back (`subagentRow`).
  const own = stubOf(now, { ...o, drawn: null });
  const words = [...(own.querySelector("summary")?.childNodes || [])].filter((n) => !(/** @type {any} */ (n).classList?.contains("tool-chev")));
  // Its seconds and its Run in background are this call's: the next call's line draws its own, its clock and its wait
  // for the button with it (`offerWhenLong`).
  for (const n of words) if (/** @type {any} */ (n).classList?.contains("tool-after")) /** @type {any} */ (n).setAttribute("data-key", `after:${now.id}`);
  const held = heldWords(more);
  const failed = parts.status ? [h("span", { class: "tool-status", title: parts.status.title || "" }, parts.status.word)] : [];
  const row = toolRow({
    line: [
      h("span", { class: "tool-line is-sentence" }, ...rowWords({ ...parts, running: true })),
      h("span", { class: "tool-line is-call", "data-call": String(now.id), "data-tone": own.getAttribute("data-tone") || "" },
        ...words,
        h("span", { class: "tool-status soft", title: held.title }, held.word),
        ...failed),
    ],
    running: true,
    tone: parts.tone,
    body: parts.body,
    open: parts.open,
  });
  const wait = callNamedIn(now);
  if (!wait) row.classList.add("is-naming");
  // No event of its own may come to draw it again (a quiet command): named where the line on the page still waits for
  // this call.
  else globalThis.setTimeout?.(() => {
    const at = standing(row);
    if (at.querySelector(".tool-line.is-call")?.getAttribute("data-call") === String(now.id)) at.classList.add("is-naming");
  }, wait);
  return row;
}

/**
 * Where a turn's calls stood when its view drew them last, by its kept rows (`DrawnRows`): each call's row by its id,
 * whichever box holds it now, and the grouping switches they were laid under. What a box's rows grow from
 * (`steadyRuns`), so a call leaving its box (a plan call its card took, a box parted by a note) moves no row.
 * @typedef {import("../../lib/tool-groups.js").LaidRow} LaidRow
 * @type {WeakMap<DrawnRows, { toggles: string, rows: Map<string, LaidRow> }>}
 */
const laidRows = new WeakMap();

/**
 * A box's groups. Where its turn's view keeps its rows, grown from the rows its calls stood in (`steadyRuns`), the turn
 * running or ended: the rows the person watched stay the rows of its view, and only a view drawn anew (the chat opened
 * again) or a grouping switch moved lays them out as `groupRuns` finds them.
 * @param {any[]} tools @param {any} toggles @param {((t: any) => boolean) | undefined} alone @param {{ drawn?: DrawnRows | null }} o
 */
function boxRuns(tools, toggles, alone, o) {
  if (!o.drawn || !tools.length) return groupRuns(tools, toggles, alone);
  const switches = JSON.stringify(toggles || {});
  let laid = laidRows.get(o.drawn);
  if (!laid || laid.toggles !== switches) laidRows.set(o.drawn, (laid = { toggles: switches, rows: new Map() }));
  const stood = laid.rows;
  const was = [...new Set(tools.map((t) => stood.get(String(t.id))).filter((r) => !!r))];
  const steady = steadyRuns(tools, toggles, alone, /** @type {LaidRow[]} */ (was));
  for (const r of steady.rows) for (const id of r.ids) stood.set(id, r);
  return steady.runs;
}

/**
 * The cards of a turn's calls that stand apart (`apartCall`), in their order: the helpers it launched that drew
 * (HarnessV4_Visuals_Plan VS-D50) and what it proposed. A settled turn draws them apart from its rounds' rows, so each
 * stays in view when the turn's work folds.
 * @param {readonly any[]} cells  the turn's rounds, in order
 * @param {{ onPrompt?: (t: any) => void, runId?: string, turnAt?: TurnAt | null }} [o]
 * @returns {HTMLElement[]}
 */
export function apartRows(cells, o = {}) {
  return cells.flatMap((cell) =>
    cell.order
      .map((/** @type {string} */ id) => cell.tools.get(id))
      .filter(apartCall)
      .map((/** @type {any} */ t) => rememberedStub(t, { ...o, round: Number.isInteger(cell.round) ? cell.round : null })));
}

/**
 * A transcript turn's tool calls as rows (D8): the cards the server read from the archived work in whatever wire
 * format and vocabulary the turn spoke, grouped like a run's rounds. A turn with a run of its own never comes
 * here — its run's events are richer (diffs, hooks). A call without a recorded result (an interrupted leg) draws
 * done, not running: nothing is still happening in a finished turn.
 * @param {any[]} tools  the transcript turn's `tools`
 * @param {{ onPrompt?: (t: any) => void, key?: string | number, turnAt?: TurnAt | null }} [o]  `key` separates this turn's
 *   id-less calls from another's
 * @returns {HTMLElement[]}
 */
export function archivedRows(tools, o = {}) {
  const stubs = archivedStubs(tools, o);
  const cell = { order: stubs.map((x) => x.id), tools: new Map(stubs.map((x) => [x.id, x])), plan: null };
  return roundRows(/** @type {any} */ (cell), o);
}

/** The plan card (Todo): the current step, N/M, and the list with its status icons. Hidden whole when the
 *  Appearance "Show todos" switch is off, as the page's root says it (`watchTodos`). `live`: its turn runs, and the step
 *  in progress spins (`planIcon`).
 * @param {any[]} items @param {() => void} onPlan @param {boolean} [live] */
export function planCard(items, onPlan, live = false) {
  const { now, done } = planFacts(items);
  const body = h("div", { class: "plan-card-body" },
    ...items.map((p) => h("div", { class: `plan-item ${p.status || "pending"}` },
      planIcon(p.status || "pending", live),
      h("span", {}, p.text))));
  const card = toolRow({
    icon: ICONS.listTodo, kind: "Todo",
    primary: [now],
    secondary: done,
    body, open: true,
  });
  card.classList.add("todo-card");
  watchTodos();
  return card;
}

/**
 * The Appearance "Show todos" switch, said once on the page's root (`data-hide-todos`), where the stylesheet hides
 * every plan card: no card is kept to repaint. A module that held drawn cards would hold every redrawn turn's whole
 * detached DOM with them, for the page's life.
 */
let todosWatched = false;
const todosOnRoot = () => document.documentElement.toggleAttribute("data-hide-todos", prefs.get("showTodos") === false);
function watchTodos() {
  if (todosWatched) return;
  todosWatched = true;
  todosOnRoot();
  prefs.onChange((key) => {
    if (key === "showTodos") todosOnRoot();
  });
}
