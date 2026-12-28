// @ts-check
// The Context instrument (HarnessV3 Step 6 design; the live control, HarnessV4_Tasks U3-2): how full the window is,
// and with what. The face, in the composer's typing row, is a small ring filling toward the compaction line's notch,
// and the percent. The popover is a stacked bar of the window's contents — system and tools, memory, messages, tool
// work, thinking, sub-agents — on the window's own scale, the compaction line its thumb (dragged within the band it may
// take) and a coding agent's own point marked where it is not the line; the legend under it in Filament's sessions; one
// sentence for the room before the line, who makes room and where (U3.3); the instant fold's offer with its count
// (the owner's rules of 10-31); Compact now…, which opens the card that asks with every way (proposal_ux §4.12, D6),
// and Stop and compact whenever a turn runs — in its place past a line an agent can't act on mid-turn (U2); the sheet How earlier turns are kept; Dry run and the Context map in Filament's sessions. Your line is
// labelled under the bar, a chip whose menu holds its stops and a number of your own (§4.12 step 2), and its thumb
// still drags. Every window figure is the server's: the window of the model in force comes with the session's settings
// (`settings.window`), the last request's verdict with its record or the turn's facts, the agent's point with its turn
// (A3); the line is the session's `context.compaction.thresholdPercent` of the window. A coding agent's session reads as the agent counts it
// (HarnessV3-ACP AC3-5): its own figure as it works and at its turn's end, the window it names, ≈ where Filament's
// estimate stands in — its line the same share of that window (AC5-3); its parts are not named, and Compact now takes
// its way (AC5-8). A client's session has no line of Filament's: its client compacts by itself. Tokens processed live
// in Spend. As a browser shows it (HarnessV4_Tasks U3, V4-D211 to V4-D214): the band shows only while the line is
// handled, "≈" is said once, how a figure is counted is its title, and the model is named as the composer's chip names
// it.
import { h, morphChildren } from "../../lib/dom.js";
import { fmt } from "../../lib/format.js";
import { nameIn, roomWords, CARRY_WORDS } from "../../lib/context-words.js";
import { windowSourceWords, verdictWords, agentWindowWords } from "../lib/labels.js";
import { prettyModel } from "../lib/families.js";
import { menu } from "../lib/ui.js";
import { head, ringSvg, legend, link, note, slider, icon, tok, pct, ago, kids, stackBar, barStrip } from "./kit.js";
import { drawnParts } from "../lib/agent-window.js";
import { agentPointOf, factsHeld, heldFromUsage, lineFromWords, lineSentence, lineWindowOf, LINE_STOPS, moveSentence, NO_LIVE, onBand, roomChoices, stopOffered, windowAsk, windowFace, windowFacts, windowParts, windowTokensOf } from "../lib/context-figures.js";
import { foldColumns } from "../lib/overview.js";
import { LINE_MIN, LINE_MAX, foldOfferWords, isClientView } from "../lib/room-ways.js";
import { compactionParts } from "./compaction.js";

/** How long apart the popover, while open, asks what an agent's window holds, as its count moves. */
const INSIDE_MS = 5000;
/** The sheet the popover's link opens (how-sheet.js's title). */
const HOW_LINK = "How earlier turns are kept";

/**
 * Your line as a chip (proposal_ux §4.12 steps 2 and 4), the ring's popover's and the sheet's: its tokens and its share
 * of the window, and a menu of the line's stops — each with its tokens where the window is known — and Type a number…,
 * which puts a field in the chip's place: a percent or tokens (`lineFromWords`), set on Enter, left as it was on blur.
 * `percent`: where the line stands, the menu's check; `onSet`: a line picked or typed, on the band.
 * @param {typeof h} m
 * @param {{ percent: () => number, window: () => number, onSet: (v: number) => void, toast: (msg: string, kind?: string) => void,
 *   drawIn?: (parent: any, nodes: any[]) => void }} o  `drawIn`: how the chip's words go into it — in place by default
 * @returns {{ chip: any, field: any, paint: (at: { tokens: number, percent: number } | null) => void }}
 */
export function lineControl(m, o) {
  const drawIn = o.drawIn || morphChildren;
  const chip = m("button", { class: "inst-line-chip", type: "button", "aria-haspopup": "menu", title: "Where the chat counts as full: pick a stop, or type a number" });
  const field = m("input", { class: "inst-field is-line inst-line-field hidden", type: "text", inputmode: "numeric", placeholder: "40% or 400k", "aria-label": "Your line: a percent of the window, or tokens" });
  const leave = () => {
    field.classList.add("hidden");
    chip.classList.remove("hidden");
  };
  field.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const w = o.window();
    const v = lineFromWords(field.value, w);
    if (v == null) return o.toast(w ? `A line is a percent of the window (${LINE_MIN}–${LINE_MAX}%) or tokens: 40%, 400k` : `A line is a percent of the window: ${LINE_MIN}–${LINE_MAX}%`, "err");
    leave();
    o.onSet(v);
  });
  field.addEventListener("blur", leave);
  chip.addEventListener("click", () => {
    const w = o.window();
    const at = o.percent();
    menu([
      ...LINE_STOPS.map((p) => ({ type: "radio", label: `${p}%`, desc: undefined, note: w ? tok(Math.floor((w * p) / 100)) : undefined, checked: p === at, onClick: () => o.onSet(p) })),
      { type: "separator" },
      {
        label: "Type a number…",
        icon: "pencil",
        onClick: () => {
          field.value = `${o.percent()}%`;
          chip.classList.add("hidden");
          field.classList.remove("hidden");
          field.focus();
          field.select?.();
        },
      },
    ], { anchor: chip, side: "bottom", align: "start", width: 200 });
  });
  return {
    chip,
    field,
    // Drawn again at every frame of a reply: in place, the words a press lands on the ones that stood (the owner's of
    // 11-01: buttons blinking under a resting pointer, clicks lost).
    paint: (at) => drawIn(chip, kids([at ? (at.tokens ? `${tok(at.tokens)} · ${at.percent}%` : `${at.percent}%`) : "—", icon(m, "chevronDown", "inst-line-chev")])),
  };
}

/**
 * @param {import("./registry.js").WidgetContext} ctx
 * @param {import("./frame.js").WidgetIO} [io]
 * @returns {import("./frame.js").WidgetSpec}
 */
export function contextWidget(ctx, io = {}) {
  const mk = io.h || h;
  // The open popover is drawn again at every frame of a reply: its parts in place (`painter`).
  const drawIn = io.drawIn || morphChildren;
  const live = () => ctx.live() || NO_LIVE;
  const facts = () => windowFacts(ctx.view(), live());
  const face = () => windowFace(ctx.view(), live());
  const figure = () => { const f = face(); return { tokens: f.tokens, known: f.known, estimated: f.estimated }; };
  /** The session's model is a coding agent's: it counts and compacts its own context (HarnessV3-ACP AC3-5). */
  const agent = () => !!live().agent;
  const line = () => face().line;
  const fill = () => face().fill;
  const tone = () => face().tone;
  const toneColor = () => face().color;
  const pctText = () => face().text;

  /** The move the chat's next message makes to another reader, between turns; null while a turn runs, whose reader the
   *  gauge is (X12 D1). */
  const waiting = () => (live().streaming ? null : live().move || null);
  /** The move the chat's next message makes to another reader, in words (`moveSentence`), between turns; "" where none
   *  waits. The side switched to as the page names it: the question's name, else the model the settings name. */
  const moveWords = () => {
    const mv = waiting();
    if (!mv || mv.pending) return "";
    const to = mv.to ? (mv.loop ? modelName(mv.to) : mv.to) : modelName(inForce());
    return moveSentence(mv, { to, from: movedFrom(mv) });
  };
  /** The model the settings name, which the next message runs on. */
  const inForce = () => String(ctx.view()?.settings?.effective?.model?.name || "");
  /** The side that answered last, as the page names it: a coding agent by its login's title, a model as the pickers
   *  name it; null before the move says it. @param {import("./registry.js").MeterMove} mv */
  const movedFrom = (mv) => (!mv.from ? null : mv.fromAgent ? mv.from : modelName(mv.from));
  /** The room before the line, in the words a person would use: the pill's title, and the popover's sentence where it
   *  draws no line (no window known, no line, nothing counted yet) — or, where the next message moves the chat to another
   *  reader, that move (X12 D2). */
  const loopEstimate = "Filament estimates new material and uses the provider’s count for unchanged history when available.";
  const roomSentence = () => {
    const moving = moveWords();
    if (moving) return moving;
    // A move weighed again: the figure is the side that answered last's, and no line of its judges it.
    if (face().next) return "";
    const f = figure();
    const wf = facts();
    const l = line();
    // An agent that has counted nothing yet has no room to speak of.
    if (agent() && !f.known) return "";
    // No window: a draft needs no sentence (the legend says what the count is); a session's model without one does.
    if (!wf.window) return !f.known ? "" : agent() ? `${tok(f.tokens)} tokens held — the agent hasn't named its window.` : `${tok(f.tokens)} tokens held — this model's window isn't known, so there's no line to measure against.`;
    if (!l) return `${tok(Math.max(0, wf.window - f.tokens))} left in the window.`;
    const room = l.tokens - f.tokens;
    if (room <= 0) return ask()
      ? `Past the compaction line (${l.percent}%) — your next message asks how to make room first.`
      : `Past the compaction line (${l.percent}%) — your next message makes room first.`;
    return `${tok(room)} of room before compaction at ${l.percent}%.`;
  };

  /**
   * What the figure is in an agent's session (HarnessV3-ACP AC3-5; after a compaction, AC5-8): `note`, where it changes
   * what a person would do — nothing counted, a compaction that named nothing, Filament's copy after a switch — in the
   * popover's body; `how`, how an ordinary count is counted, the figure's title (HarnessV4_Tasks U3, V4-D212: a paragraph
   * on every open said what the number already showed).
   * @param {any} l  the live figures @param {{ known: boolean, estimated?: boolean }} f
   * @returns {{ note: string, how: string }}
   */
  const agentNote = (l, f) => {
    if (!l.rec && l.facts?.unsaid) return { note: "The agent compacted its context and didn't say what it holds now — it counts again at its next turn.", how: "" };
    if (!f.known) return { note: "The agent counts its context after its first model call.", how: "" };
    // After a turn that filled the agent's context (the owner's of 12-03): the figure is Filament's copy, which the
    // agent's fresh session starts from.
    if (!l.rec && l.facts?.freshStart) {
      const who = String(ctx.accounts?.session?.()?.agentName || "the agent");
      const carry = nameIn(CARRY_WORDS, String(ctx.view()?.settings?.effective?.context?.carry || "plain"));
      return { note: `An estimate: ${who}'s context filled up, so that session can go on no further. Its next turn starts a fresh session from Filament's copy, earlier turns carried as ${carry}; it adds its own prompt and tools.`, how: "" };
    }
    if (!l.rec && l.facts?.afterCompaction)
      return {
        note: l.facts.context?.source === "agent"
          ? l.facts.context.estimated
            ? "About what the agent holds after its compaction: its own figure and what its prompt and tools took last time. Its next request counts it."
            : "What the agent holds after its compaction."
          : "An estimate after the compaction: the agent's next turn starts afresh from it, as Filament composes it — the agent adds its own prompt and tools.",
        how: "",
      };
    if (f.estimated) return { note: "", how: "An estimate — this agent doesn't report its context, so Filament counts it from what it saw go in." };
    if (l.streaming && Number(l.liveHeld) > 0) return { note: "", how: "The agent's own count as of its newest model call, and what it has written since. Its count at the turn's end replaces it." };
    if (l.streaming) return { note: "", how: "Where the agent's last turn ended, and what it has written since — its count for this turn arrives as it works." };
    return { note: "", how: "The agent's own count, as its last turn ended." };
  };

  const flat = () => ctx.view()?.settings?.flat || {};
  const eff = () => ctx.view()?.settings?.effective?.context || {};
  /** A compaction knob as the session resolves it. @param {string} name @param {any} fallback */
  const knob = (name, fallback) => flat()[`context.compaction.${name}`] ?? eff().compaction?.[name] ?? fallback;
  /** The line's percent the session keeps, null where it keeps none (the last request's edge stands in, compactionLine). */
  const storedPercent = () => {
    const v = Number(knob("thresholdPercent", null));
    return v > 0 && v <= 100 ? v : null;
  };
  /** A message sent past the line asks first, unless the session chose to make room by itself (`context.compaction.mode`). */
  const ask = () => String(knob("mode", "ask")) !== "auto";
  /** The agent's name as its accounts give it ("Claude Code"), else "The agent". */
  const who = () => String(ctx.accounts?.session?.()?.agentName || "The agent");
  /** A client's session: its client in its own name ("Codex"). */
  const clientName = () => String((ctx.view()?.windows || []).find((/** @type {any} */ w) => w?.window !== "harness")?.clientLabel || "Your client");
  /** The session's model as the composer's chip names it: the page's list's label, else its pretty name; the route
   *  ("claude-code-northwind/opus") stays in the title (V4-D214). @param {string} id */
  const modelName = (id) => String((ctx.models?.() || []).find((/** @type {any} */ x) => x?.id === id)?.label || prettyModel(id));
  /** A link at the foot, with what it opens in its title. @param {typeof h} m @param {string} label @param {string} title @param {() => void} run */
  const footLink = (m, label, title, run) => {
    const b = link(m, label, run);
    b.setAttribute("title", title);
    return b;
  };

  /** @type {null | (() => void)} */
  let painter = null;

  /** @param {typeof h} m @param {() => void} close */
  const panel = (m, close) => {
    const client = isClientView(ctx.view());
    const session = ctx.hasSession();
    const num = m("div", { class: "inst-ring-num" });
    const cap = m("div", { class: "inst-ring-cap" });
    // The figure, how it is counted in its title (V4-D212).
    const headEl = m("div", { class: "inst-meter-head" }, num, cap);
    // The bar (UX-7): what the window holds on the window's own scale, the band the line may take, the line as its
    // thumb, and the agent's own point where it is not the line. A client's session has no line of Filament's. The band
    // shows while the line is handled — hovered, focused, dragged — and not at rest, where it read as part of the count
    // (V4-D211).
    const band = `left:${LINE_MIN}%;width:${LINE_MAX - LINE_MIN}%`;
    const fillEl = m("span", { class: "inst-cap-fill" });
    const pointEl = m("span", { class: "inst-cap-point hidden" });
    /** Where the thumb stands; whether it is being dragged; the percent let go at that the settings don't say yet — the
     *  thumb stays there until they do. */
    let thumb = onBand(line()?.percent ?? storedPercent() ?? 85);
    let dragging = false;
    /** @type {number | null} */
    let written = null;
    /** The line let go at, written as the session's. @param {number} v */
    const writeLine = (v) => {
      if (v === storedPercent()) return;
      written = v;
      ctx.write({ patch: { context: { compaction: { thresholdPercent: v } } } });
    };
    const lineSlider = client || !session ? null : slider(m, {
      min: LINE_MIN,
      max: LINE_MAX,
      value: thumb,
      cls: "inst-cap-slider",
      ariaLabel: "Compaction line, percent of the window",
      onInput: (v) => { dragging = true; thumb = v; painter?.(); },
      onChange: (v) => { dragging = false; thumb = v; writeLine(v); painter?.(); },
    });
    // While the next message moves the chat to another reader, the bar is the side that answered last's, on its window's
    // scale, and your line acts in the next reader's window: neither its band nor its thumb is drawn on it then.
    const zoneEl = client ? null : m("span", { class: "inst-cap-zone", style: band });
    const railEl = lineSlider ? m("span", { class: "inst-cap-rail", style: band }, lineSlider) : null;
    const bar = m("div", { class: "inst-cap-bar", title: client ? "What the window holds" : `The line can sit from ${LINE_MIN}% to ${LINE_MAX}% of the window` },
      zoneEl,
      fillEl,
      pointEl,
      railEl);
    // Your line, labelled (proposal_ux §4.12 step 2): its figure as a chip whose menu has the line's stops and a number of
    // your own; dragging the thumb stays. The agent's own point is the sentence's and its mark's title. Its tokens are
    // the window's it acts in next (`lineWindowOf`).
    const lineCtl = lineControl(m, {
      drawIn,
      percent: () => thumb,
      window: () => lineWindowOf(ctx.view(), live()).window || 0,
      toast: (msg, kind) => ctx.toast(msg, kind),
      onSet: (v) => {
        thumb = v;
        if (lineSlider) lineSlider.value = String(v);
        writeLine(v);
        painter?.();
      },
    });
    const lineLabel = m("span", { class: "inst-line-label" });
    const lineRow = m("div", { class: "inst-line-row" }, lineLabel, lineCtl.chip, lineCtl.field);
    // The two choices beside your line (the design pass of 10-24: what a person changes here stays in reach, not behind
    // the sheet): how room is made — Filament's methods, or a coding agent's ways — and whether a message past the line
    // asks first (`context.compaction.mode`). The sheet keeps the rest. A client compacts by itself, its own way: neither
    // row there. Each keeps what was picked until the settings say it (`wayWant`, `askWant`), as the thumb does.
    const cp = compactionParts(ctx);
    /** @type {string | null} */
    let wayWant = null;
    /** @type {boolean | null} */
    let askWant = null;
    let wayShown = "";
    const wayNowId = () => (agent() ? cp.chosenWay() : cp.kind());
    const wayChip = m("button", { class: "inst-line-chip", type: "button", "aria-haspopup": "menu", title: "How room is made at the line: pick a way" });
    wayChip.addEventListener("click", () => {
      const at = wayWant ?? wayNowId();
      menu(roomChoices(cp, agent()).map((w) => ({
        type: "radio",
        label: w.label,
        desc: w.desc,
        checked: w.id === at,
        onClick: () => {
          if (w.id === at) return;
          wayWant = w.id;
          ctx.write({ patch: { context: { compaction: w.patch } } });
          painter?.();
        },
      })), { anchor: wayChip, side: "bottom", align: "end", width: 320 });
    });
    const wayRow = m("div", { class: "inst-set-row" }, m("span", { class: "inst-line-label" }, "Makes room by"), wayChip);
    const askInput = m("input", {
      class: "ios-switch",
      type: "checkbox",
      role: "switch",
      "aria-label": "Ask before making room",
      onchange: (/** @type {Event} */ e) => {
        const on = !!(/** @type {HTMLInputElement} */ (e.target)).checked;
        if (on === (askWant ?? ask())) return;
        askWant = on;
        ctx.write({ patch: { context: { compaction: { mode: on ? "ask" : "auto" } } } });
      },
    });
    const askRow = m("label", {
      class: "inst-set-row",
      title: "On: a message you send past the line waits, and a card asks how to make room. Off: room is made by itself, then the message goes. A turn already running makes room by itself either way.",
    }, m("span", { class: "inst-line-label" }, "Ask before making room"), askInput);
    const legendBox = m("div", {});
    // What fills a coding agent's window (src/app/agent-window), read as the popover opens and again as the count moves.
    const inside = agent() && session ? ctx.agentWindow?.() || null : null;
    let insideHeld = figure().tokens;
    const readInside = () => {
      if (!inside) return;
      insideHeld = figure().tokens;
      void inside.read().then(() => { if (legendBox.isConnected) painter?.(); });
    };
    const lastCut = m("div", { class: "inst-section" });
    const sentence = m("div", { class: "inst-lede" });
    const extra = m("div", { class: "inst-section" });
    const sub = m("div", { class: "inst-sub" });
    // The model's window, where nobody knows it or the person said it (HarnessV4_Tasks C33): the words, and a field.
    // Made once, and in the popover only while it is asked for (`windowSlot`): a repaint while a turn streams never
    // takes the field from under the caret, and a session whose window is known holds no control for it.
    // A client's session has no line of Filament's to give a window to: no field there.
    const windowWords = m("div", { class: "inst-note" });
    const windowSave = m("button", { class: "inst-btn is-primary", type: "button" }, "Save");
    const windowBack = m("button", { class: "inst-btn", type: "button", title: "Take your figure back: nobody knows the window again, and the session has no line" }, "Take back");
    const windowField = session && !client ? m("input", { class: "inst-field is-line", type: "text", inputmode: "numeric", placeholder: "200k", "aria-label": "The model's context window, in tokens" }) : null;
    const windowBox = windowField ? m("div", { class: "inst-window" }, windowWords, m("div", { class: "inst-window-row" }, windowField, windowSave, windowBack)) : null;
    const windowSlot = windowBox ? m("div", {}) : null;
    let windowShown = false;
    // The model's window is every chat's on that model, not this chat's (`setWindow` writes it on the model's row):
    // said apart, at the foot (the design pass of 10-24), with Change… for the field where the person may say it — a
    // window the agent names, or one this chat chose of the model's, is no model's.
    let windowOpen = false;
    const scopeText = m("span", { class: "inst-scope-text" });
    const scopeChange = m("button", {
      class: "inst-link",
      type: "button",
      title: "Say this model's window: every chat on it takes yours",
      onclick: () => {
        windowOpen = true;
        painter?.();
        windowField?.focus?.();
      },
    }, "Change…");
    const scope = windowBox ? m("div", { class: "inst-scope" }, scopeText, scopeChange) : null;
    const saveWindow = () => {
      const n = windowTokensOf(windowField?.value || "");
      if (n == null) return ctx.toast("A window is a number of tokens: 200k, 1m, 128000", "err");
      if (windowField) windowField.value = "";
      ctx.setWindow(n);
    };
    windowSave.addEventListener("click", saveWindow);
    windowBack.addEventListener("click", () => ctx.setWindow(null));
    windowField?.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => { if (e.key === "Enter") { e.preventDefault(); saveWindow(); } });
    /** @type {string} */
    let windowState = "";
    // Compact now… (proposal_ux §4.12 step 2, D6): the card that asks, with every way, what each leaves and how long it
    // takes — a press here never compacts. While a coding agent's turn runs it waits for the turn's end; past a line the
    // agent can't act on mid-turn, Stop and compact stands in its place (U2), and while any other turn runs it stands
    // beside it — the composer's ⌄ menu had it, which is about the message typed (the owner's of 11-09). Made once: a
    // repaint while a turn streams never swaps a button under the pointer.
    const compactBtn = m("button", {
      class: "inst-btn is-wide",
      type: "button",
      onclick: () => {
        if (compactBtn.disabled) return;
        close();
        ctx.summon?.();
      },
    }, icon(m, "foldVertical"), m("span", { class: "inst-btn-text" }, "Compact now…"));
    // Reset (the owner's of 12-19): in a coding agent's chat, its next turn starts a fresh session from Filament's copy, by
    // a handoff's order — a session its re-read skills and files have bloated. Between turns.
    const resetBtn = m("button", {
      class: "inst-btn",
      type: "button",
      onclick: () => { if (resetBtn.disabled) return; close(); ctx.reset?.(); },
    }, icon(m, "rotateCcw"), "Reset");
    const stopBtn = m("button", {
      class: "inst-btn",
      type: "button",
      title: "Stop the turn, then compact this session once it has ended",
      onclick: () => { close(); ctx.stopAndCompact(); },
    }, icon(m, "square"), "Stop and compact");
    // The instant fold, offered with its count (the owner's rules of 10-31: "an offer with its count is visible any
    // time"): where its plan leaves the earlier turns at the instant line or under, Fold now; over it, the count alone.
    // From the host's one preview, asked as the popover opens; a client's session has none. In a coding agent's chat the
    // fold is of Filament's copy, and the agent starts a fresh session from it.
    const foldText = m("span", { class: "inst-fold-text" });
    const foldBtn = m("button", {
      class: "inst-btn",
      type: "button",
      title: agent()
        ? `Fold Filament's copy of the chat now: the newest turns keep their words, each older one becomes a line, no model call; ${who()}'s next turn starts a fresh session from it — Undo is on its row until you send`
        : "Fold the earlier turns now: the newest keep their words, each older one becomes a line, no model call — Undo is on its row until you send",
      onclick: () => { if (foldBtn.disabled) return; close(); ctx.foldNow?.(); },
    }, icon(m, "foldVertical"), "Fold now");
    const foldBox = m("div", { class: "inst-fold-offer hidden" }, foldText);
    if (session && !client && ctx.preview) {
      void Promise.resolve(ctx.preview()).then((pv) => {
        const plan = pv?.compaction?.native ? pv.compaction : null;
        const offer = foldOfferWords(plan?.methods?.fold, plan?.instantTokens);
        const words = offer && agent() ? `${offer} — ${who()} starts a fresh session from it` : offer;
        foldText.replaceChildren(words);
        // Past the instant line too (the owner's of 11-05): it folds all the same, its words saying how much it leaves.
        const fold = plan?.methods?.fold;
        foldBox.replaceChildren(...kids([foldText, fold?.possible && (fold.instant || Number(plan?.instantTokens) > 0) && ctx.foldNow ? foldBtn : null]));
        foldBox.classList.toggle("hidden", !words);
      }, () => {});
    }
    // The sheet with the rest (§4.12 step 4): your line, how room is made, what every request carries.
    const howLink = footLink(m, HOW_LINK, "Your line, how room is made and what every request carries — for this chat, its project or every new chat", () => { close(); ctx.openHow?.(); });
    const actionRow = m("div", { class: "inst-actions" });
    /** How the row offers Stop and compact — in Compact now…'s place, beside it while a turn runs, or not — and whether
     *  Reset with it, a coding agent's chat's; "" before its first paint. */
    let offering = "";
    painter = () => {
      const l = live();
      const f = figure();
      const wf = facts();
      // The settings caught up with the line let go; otherwise the thumb follows the session's line.
      const stored = storedPercent();
      if (written != null && stored === written) written = null;
      if (lineSlider && !dragging && written == null) {
        const v = onBand(line()?.percent ?? stored ?? 85);
        if (v !== thumb) {
          thumb = v;
          lineSlider.value = String(v);
        }
      }
      const window = wf.window || 0;
      // The window your line acts in next: the figure's, or, while the next message moves the chat to another reader,
      // that reader's (`next`).
      const ahead = face().next;
      const lineWin = (ahead ? ahead.window : window) || 0;
      // The line drawn: the thumb's while it moves and until its write lands, else the session's.
      const moving = dragging || written != null;
      const cl = !lineWin || client ? null : moving ? { f: thumb / 100, tokens: Math.floor((lineWin * thumb) / 100), percent: thumb } : ahead ? ahead.line : line();
      const rec = l.rec;
      // Reconciled against the provider's count WITHOUT the streaming estimate: the live output is not yet part of
      // any request the provider counted.
      const wp = windowParts(rec, rec ? heldFromUsage(l.usage) || null : null);
      const held = f.tokens;
      const sum = wp.parts.reduce((n, p) => n + p.tokens, 0);
      const scale = window ? Math.min(1, held / window) / (sum || 1) : 0;
      // A share of the window to draw: a window known and, in an agent's session, a count to measure against it.
      const share = fill() != null;
      /** @type {"" | "warn" | "error"} */
      const t = client ? "" : moving && cl && share && !ahead ? (held >= cl.tokens ? "error" : held >= cl.tokens * 0.85 ? "warn" : "") : tone();
      // An agent that has counted nothing says so in the number's place, not with a dash (V4-D212).
      const uncounted = !share && !f.known && agent();
      num.classList.toggle("is-words", uncounted);
      drawIn(num, kids([share ? pctText().replace("%", "") : uncounted ? "Not counted yet" : tok(held), share ? m("small", {}, "%") : null]));
      // ≈ while the turn runs: the figure is the loop's own measure (or the agent's count as it works) until the final
      // count lands at its end, so a small step then is expected, not a jump (the UI/UX review, 2026-09-30); an estimate
      // stays ≈. Said once, on the big number (pctText); the tokens under it do not say it again (V4-D212).
      drawIn(cap, kids([share ? `${tok(held)} of ${tok(window)}` : f.known ? "tokens held" : uncounted ? null : "in your draft"]));
      // How the figure is counted, as its title; what changes what to do stays a note below (V4-D212).
      const said = agent() ? agentNote(l, f) : null;
      headEl.setAttribute("title", said ? said.how : l.streaming || f.estimated
        ? loopEstimate
        : f.known ? "The provider’s latest input count includes cache reads and writes." : "");
      // The fill: each part its share of the WINDOW, in its legend's color, so the empty track is the room left; with
      // nothing itemised, one fill in the tone's color is the held figure.
      bar.classList.toggle("hidden", !window);
      bar.classList.toggle("is-moving", dragging);
      lineRow.classList.toggle("hidden", !lineWin || client || !session);
      zoneEl?.classList.toggle("hidden", !!ahead);
      railEl?.classList.toggle("hidden", !!ahead);
      const nextName = ahead && inForce() ? modelName(inForce()) : "";
      drawIn(lineLabel, [nextName ? `Your line on ${nextName}` : "Your line"]);
      lineLabel.setAttribute("title", nextName ? `Your line for the next message, on ${nextName}: a share of its window` : "");
      const within = inside ? drawnParts(inside.last) : [];
      const withinSum = within.reduce((n, p) => n + p.tokens, 0);
      const parts = !share ? [] : within.length ? within.map((p) => ({ label: p.label(who()), tokens: p.tokens, color: p.color || "var(--inst-label-3)" })) : sum ? wp.parts : [];
      const partsSum = within.length ? withinSum : sum;
      fillEl.classList.toggle("hidden", !share);
      fillEl.classList.toggle("is-parts", parts.length > 0);
      fillEl.classList.toggle("is-near", !parts.length && t === "warn");
      fillEl.classList.toggle("is-over", !parts.length && t === "error");
      fillEl.setAttribute("style", `width:${share ? Math.round(Math.min(100, (held / window) * 100) * 100) / 100 : 0}%`);
      drawIn(fillEl, parts.map((p) => m("span", { class: "inst-cap-part", style: `flex-basis:${Math.round((p.tokens / partsSum) * 10000) / 100}%;background:${p.color}`, title: `${p.label} · ${tok(p.tokens)}` })));
      // The agent's own point, where your line is not where it acts (67,000 under the line it took, 967,000 over it, or
      // the window it keeps from a line moved since: X14d) — none where Filament has it compact at a line under that
      // point, at its next step (`step`).
      const point = agentPointOf(ctx.view(), l);
      const mark = !ahead && agent() && cl && point?.at != null && point.at !== cl.tokens && point.at < window && !(point.step && cl.tokens < point.at) ? point.at : null;
      pointEl.classList.toggle("hidden", mark == null);
      pointEl.setAttribute("style", mark == null ? "" : `left:${Math.round((mark / window) * 10000) / 100}%`);
      pointEl.setAttribute("title", mark == null ? "" : `${who()} compacts by itself here, at ${tok(mark)}`);
      // Your line's chip: its tokens and its share of the window, following the thumb while it moves.
      lineCtl.paint(cl ? { tokens: cl.tokens, percent: cl.percent } : null);
      lineSlider?.setAttribute("aria-valuetext", cl ? `${cl.percent}% of the window, ${tok(cl.tokens)} tokens` : `${thumb}% of the window`);
      // The legend in Filament's sessions (UX-7): every percent a share of the window, as the fill is (LD-D6); with no
      // window known, of what is itemised. A coding agent's are what Filament read of its window, on the count it gave
      // with them.
      /** @type {{ color: string, label: string, value: string, share?: string, hollow?: boolean }[]} */
      const rows = agent() ? within.map((p) => ({ color: p.color, label: p.label(who()), value: tok(p.tokens), share: pct(p.tokens, window || withinSum), hollow: !p.color })) : wp.parts.map((p) => ({ color: p.color, label: p.label, value: tok(p.tokens), share: window ? pct(p.tokens * scale, 1) : pct(p.tokens, sum) }));
      if ((!agent() || rows.length) && cl && !ahead) rows.push({ color: "", label: "Room to your line", value: tok(Math.max(0, cl.tokens - held)), share: window ? pct(Math.max(0, cl.tokens - held), window) : "", hollow: true });
      drawIn(legendBox, kids([
        rows.length ? legend(m, rows) : null,
        !agent() && !rows.length ? note(m, f.known ? "The last request isn't itemised — the figure is the turn's own." : "Counts your draft for now — the exact numbers arrive with the first reply.") : null,
      ]));
      // The agent's last compaction: what it held before and after, and what came back — where the count jumped down and
      // up again, said here rather than guessed at.
      const cut = inside?.last?.last;
      drawIn(lastCut, kids([
        cut ? m("div", { class: "inst-cut-head" }, m("span", { class: "inst-section-title" }, "Last compaction"), m("span", { class: "inst-cut-when" }, [cut.turn ? `turn ${cut.turn}` : "", ago(cut.at)].filter(Boolean).join(" · "))) : null,
        cut ? m("div", { class: "inst-cut" },
          m("b", {}, `${tok(cut.before)} → ${tok(cut.after)}`),
          m("span", {}, [cut.summary ? `its summary ${tok(cut.summary)}` : "", cut.back ? `Filament put back ${tok(cut.back)}` : "Filament put nothing back"].filter(Boolean).join(" · "))) : null,
        cut ? footLink(m, "See what came back", "Each compaction, with what the agent kept and what Filament put in after it, in order and word for word", () => { close(); ctx.openPane?.("next-request:cuts"); }) : null,
      ]));
      lastCut.classList.toggle("hidden", !cut);
      if (inside && figure().tokens !== insideHeld && Date.now() - inside.at > INSIDE_MS) readInside();
      // The one sentence (U3.3); where no line is drawn, the room words.
      const words = client
        ? `${clientName()} compacts by itself; its own model writes the summary.`
        : !cl || (agent() && !f.known) || moveWords() || ahead
          ? roomSentence()
          : lineSentence({ held, line: cl, ask: ask(), agent: agent(), who: who(), point, running: !!l.streaming });
      drawIn(sentence, [words]);
      sentence.classList.toggle("hidden", !words);
      sentence.classList.toggle("is-warn", t === "warn");
      sentence.classList.toggle("is-error", t === "error");
      // Stop and compact in place of Compact now while it is offered, beside it while any other turn runs; the row
      // changes only when that does. A client's session has neither: its client compacts it.
      const offer = stopOffered({ held, line: cl, agent: agent(), running: !!l.streaming, point });
      const how = offer ? "instead" : l.streaming ? "beside" : "none";
      const resets = agent() && !!ctx.reset ? [resetBtn] : [];
      if (`${how} ${resets.length}` !== offering) {
        offering = `${how} ${resets.length}`;
        stopBtn.classList.toggle("is-primary", offer);
        actionRow.replaceChildren(...(client ? [] : how === "instead" ? [stopBtn] : how === "beside" ? [compactBtn, stopBtn] : [compactBtn, ...resets]), ...(inside ? [] : [howLink]));
      }
      resetBtn.disabled = !!l.streaming;
      resetBtn.setAttribute("title", `Start a fresh ${who()} session from Filament's copy of the chat: whole where it is small, else from a summary or the instant fold, the cheapest first — for a session the skills and files it read again have filled`);
      // A coding agent's turn compacts its own context as it works: the card comes once the turn ends.
      const waits = agent() && !!l.streaming && !offer;
      compactBtn.disabled = waits;
      // A running turn makes room at its next step its own way: no fold until it ends.
      /** @type {HTMLButtonElement} */ (foldBtn).disabled = !!l.streaming;
      compactBtn.setAttribute("title", waits
        ? `${who()} compacts its own context as it works — Compact now… opens once its turn ends`
        : l.streaming ? "Choose how this turn makes room at its next step" : "Choose how to make room: every way, what each leaves and how long it takes");
      const sw = ctx.view()?.settings?.window;
      const model = sw?.model;
      const asksWindow = windowBox ? windowAsk(sw, { agent: agent(), named: wf.source === "agent", modelName: model ? modelName(model) : "this model" }) : null;
      // The model's own word, said elsewhere (its card, the provider's list, Filament's table): the scope line, and the
      // field once Change… is pressed.
      const modelWide = !!sw?.settable && !!sw?.tokens && !asksWindow && wf.source !== "agent" && wf.source !== "session";
      const told = asksWindow || (modelWide && windowOpen
        ? { state: "known", words: `${model ? modelName(model) : "This model"}'s window is ${Number(sw.tokens).toLocaleString()} tokens (${windowSourceWords(wf.source)}). Say another and every chat on this model takes yours.` }
        : null);
      if (windowSlot && windowBox && !!told !== windowShown) {
        windowShown = !!told;
        windowSlot.replaceChildren(...(told ? [windowBox] : []));
      }
      if (windowBox && told && `${told.state}\n${told.words}` !== windowState) {
        windowState = `${told.state}\n${told.words}`;
        windowWords.replaceChildren(told.words);
        windowBox.classList.toggle("is-unknown", told.state === "unknown");
        windowBack.classList.toggle("hidden", told.state !== "yours");
        windowSave.replaceChildren(told.state === "unknown" ? "Save" : "Change");
      }
      if (scope) {
        scope.classList.toggle("hidden", !modelWide);
        scopeText.replaceChildren(model ? `Every chat on ${modelName(model)} shares this window` : "Every chat on this model shares this window");
        scopeChange.classList.toggle("hidden", windowOpen);
      }
      // The way and the question as the settings say them, or as picked until they do.
      if (wayWant != null && wayWant === wayNowId()) wayWant = null;
      if (askWant != null && askWant === ask()) askWant = null;
      const wayId = wayWant ?? wayNowId();
      const wayText = agent() ? cp.wayName(wayId) : roomWords(wayId)?.name || cp.plainOf(wayId);
      if (wayText !== wayShown) {
        wayShown = wayText;
        wayChip.replaceChildren(wayText, icon(m, "chevronDown", "inst-line-chev"));
      }
      /** @type {HTMLInputElement} */ (askInput).checked = askWant ?? ask();
      // A coding agent that counts a window of its own other than the one said for its model here: why the card's window
      // is not the picker's, and the name that runs it in 1M where the window answer gives one (the owner's of 11-10,
      // Fable 5.2; the rule is the server's, routing's `oneMToAdd`).
      // Only while the count is the picked model's: a turn that ran on another, before a switch, counted that one's.
      const sent = sw?.sent || model || "";
      const ranOn = String(l.rec?.upstreamModel || l.facts?.model || ctx.view()?.facts?.model || "");
      const ownWindow = agent() && wf.source === "agent" && sent && ranOn.toLowerCase() === sent.toLowerCase()
        ? agentWindowWords({ who: who(), model: sent, runs: wf.window, set: sw?.tokens, add: sw?.add })
        : null;
      // The model the window is of: while a turn runs, the one it runs on (the session's model, read so); while a move
      // waits, the one the side that answered last ran, whose window it holds (X12 D3) — not the model picked next.
      const mv = waiting();
      const of = (l.streaming && ctx.subagents?.sessionModel?.()) || (mv ? ranOn : model);
      const ofName = of ? modelName(of) : mv ? movedFrom(mv) || "" : "";
      drawIn(sub, [window ? `${ofName ? `${ofName} · ` : ""}${tok(window)} window` : !ctx.hasSession() ? "A new chat" : agent() ? "The agent hasn't named its window" : "Window unknown for this model"]);
      sub.setAttribute("title", `${of ? `${of} — ` : ""}${windowSourceWords(wf.source)}`);
      const notes = kids([
        wp.heldBack > 0 ? note(m, [m("b", {}, tok(wp.heldBack)), " of older history kept off the wire by a fold or the tool-result policy."]) : null,
        !rec && l.facts?.afterCompaction && !agent() ? note(m, "Measured after the compaction: the next request as Filament composes it now. Its parts are itemised once it is sent.") : null,
        said?.note ? note(m, said.note) : null,
        wf.verdict && wf.verdict !== "fits" && !l.streaming ? note(m, `Last request: ${verdictWords(wf.verdict, wf.usable)}.`, wf.verdict === "over" ? "error" : "warn") : null,
        ownWindow ? note(m, ownWindow, "warn") : null,
      ]);
      drawIn(extra, notes);
      extra.classList.toggle("hidden", !notes.length);
    };
    painter();
    readInside();
    return m("div", { class: "inst inst-context" },
      head(m, { icon: "gauge", title: "Context", sub }),
      m("div", { class: "inst-meter" }, headEl, bar, m("div", { class: "inst-sets" }, lineRow, ...(!client && session ? [wayRow, askRow] : []))),
      legendBox,
      lastCut,
      sentence,
      windowSlot,
      extra,
      foldBox,
      session ? actionRow : null,
      // The dry run and the map weigh Filament's composition, which a coding agent never reads (HarnessV3-ACP AC5-8).
      session && !agent()
        ? m("div", { class: "inst-foot" },
            m("span", { class: "inst-foot-links" },
              footLink(m, "Dry run", "The request the composer would send for your draft, message by message — nothing is sent", () => { close(); ctx.dryRun(); }),
              footLink(m, "Next request", "Every turn of the session and the form it reaches the model in", () => { close(); ctx.openPane?.("next-request"); })))
        : inside
          ? m("div", { class: "inst-foot" },
              m("span", { class: "inst-foot-links" },
                footLink(m, "What's in the window", "Every piece of it with its words: the agent's own instructions, what Filament put in, the messages and the tool work", () => { close(); ctx.openPane?.("next-request:now"); }),
                howLink))
          : null,
      scope);
  };

  /**
   * The tile on Overview (proposal_ux §4.6, size L): how full the chat is, on the window's own scale with your line on
   * it, what fills it, the sentence the popover says, the window held turn by turn, and the two ways on — Compact now…
   * opens the card, How earlier turns are kept the sheet; neither acts on its own press. M holds the figure, the bar and
   * the sentence: the popover a press away has the rest.
   * @param {typeof h} m @param {import("./frame.js").TileSize} size
   */
  const tile = (m, size) => {
    const f = face();
    const wf = facts();
    const l = line();
    const rec = live().rec;
    const parts = rec && !agent() ? windowParts(rec, f.known ? f.tokens : null).parts : [];
    const bar = parts.length ? parts.map((p) => ({ value: p.tokens, color: p.color, label: `${p.label} ${tok(p.tokens)}` })) : f.tokens > 0 ? [{ value: f.tokens, color: toneColor(), label: `Held ${tok(f.tokens)}` }] : [];
    const turns = ctx.turns().filter((t) => t?.facts && !t.command);
    const strip = foldColumns(turns.map((t) => ({ n: Number(t.n) || 0, value: factsHeld(t.facts) })), undefined, { level: true });
    // While a move waits the figure is judged by no line on its own scale: your line acts in the next reader's window.
    const judged = f.next ? null : l;
    const sentence = judged && f.known && !moveWords() ? lineSentence({ held: f.tokens, line: judged, ask: ask(), agent: agent(), who: who(), point: agentPointOf(ctx.view(), live()), running: !!live().streaming }) : roomSentence();
    return kids([
      m("div", { class: "ov-ctx-fig" },
        m("span", { class: `ov-ctx-pct${tone() ? ` is-${tone()}` : ""}` }, pctText() || "—"),
        m("span", { class: "ov-quiet" }, wf.window ? `${tok(f.tokens)} of ${tok(wf.window)} tokens` : f.tokens ? `${tok(f.tokens)} tokens` : "nothing counted yet")),
      wf.window ? stackBar(m, bar, { total: wf.window, tall: true, notch: judged?.f ?? null }) : null,
      size === "L" && wf.window && judged ? m("div", { class: "ov-ctx-scale" }, m("span", {}, "0"), m("span", {}, `Your line · ${tok(judged.tokens)}`), m("span", {}, tok(wf.window))) : null,
      size === "L" && parts.length ? m("div", { class: "ov-legend-line" }, ...parts.map((p) => m("span", { class: "ov-legend-item" }, m("span", { class: "inst-dot", style: `background:${p.color}` }), `${p.label} ${tok(p.tokens)}`))) : null,
      sentence ? m("p", { class: `ov-line${size === "L" ? "" : " is-one"}`, title: sentence }, sentence) : null,
      size === "L" && strip.length ? barStrip(m, strip.map((c, i, all) => ({ value: c.value, label: `${c.label}: ${tok(c.value)} held`, mark: i === all.length - 1 })), { height: 30, ariaLabel: "What the chat held, turn by turn", slots: 24 }) : null,
      size === "L" && ctx.hasSession()
        ? m("div", { class: "ov-acts is-split" },
            ctx.summon && !isClientView(ctx.view()) ? m("button", { class: "ov-btn", type: "button", onclick: () => ctx.summon?.() }, icon(m, "foldVertical"), "Compact now…") : null,
            ctx.openHow ? link(m, "How earlier turns are kept", () => ctx.openHow?.()) : null)
        : null,
    ]);
  };

  return {
    id: "context",
    tileIcon: "gauge",
    label: "Context",
    more: () => (fill() != null && figure().known ? tok(figure().tokens) : ""),
    // As wide as the Compaction popover was: Compact now names its way ("Claude Code writes a summary") in one row.
    width: 392,
    liveNow: true,
    tile,
    tileSub: () => {
      const wf = facts();
      // The window is the side that answered last's where a move waits (X12 D3): so is the name beside it.
      const mv = waiting();
      const model = ctx.subagents?.sessionModel?.() || "";
      const reader = mv ? movedFrom(mv) : null;
      return [reader || (model ? modelName(model) : ""), wf.window ? `${tok(wf.window)} window` : "", agent() ? `${who()}'s own count` : ""].filter(Boolean).join(" · ");
    },
    tileTrail: (m) => (live().streaming ? m("span", { class: "ov-quiet" }, "live") : null),
    face: (m) => m("span", { class: "inst-face" },
      // No notch while a move waits: your line acts in the next reader's window, not on this ring's scale.
      m("span", { class: "inst-face-ring", html: ringSvg({ size: 16, width: 2.6, parts: fill() != null ? [{ f: Math.max(0.001, /** @type {number} */ (fill())), color: toneColor() }] : [], notch: face().next ? null : line()?.f ?? null }) }),
      pctText() ? m("span", { class: "inst-face-text" }, pctText()) : null),
    // Hollow: no share of the window to show — no window known, or an agent that has counted nothing yet.
    marks: () => ({ hollow: fill() == null }),
    state: () => pctText(),
    tone,
    title: () => {
      const f = figure();
      const wf = facts();
      if (agent() && !f.known)
        return !live().rec && live().facts?.unsaid
          ? "Context: not counted since the agent's compaction — it counts again at its next turn"
          : "Context: nothing counted yet — the agent counts its context after its first model call";
      const est = f.known && !f.estimated ? "" : " (estimate)";
      const hedge = !live().streaming ? ""
        : !agent() ? " — " + loopEstimate
        : Number(live().liveHeld) > 0 ? " — the agent's count as it works; its count at the turn's end replaces it"
        : " — where its last turn ended; its count for this turn arrives as it works";
      const room = roomSentence();
      return wf.window
        ? `Context: ${fmt.n(f.tokens)} of ${fmt.n(wf.window)} tokens${est}${room ? ` — ${room}` : ""}${hedge}`
        : `Context: ${fmt.n(f.tokens)} tokens held${est} — ${agent() ? "the agent hasn't named its window" : windowSourceWords(null)}${hedge}`;
    },
    panel,
    repaint: () => painter?.(),
  };
}
