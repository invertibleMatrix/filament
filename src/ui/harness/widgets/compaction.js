// @ts-check
// Compaction's parts on the page (the owner's rules of 10-31: three kinds — the same model writes one summary, a side
// model writes it, or an instant fold calls none): when the history makes room, how, and what is protected. The
// context ring's popover holds the line and Compact now… (widgets/context.js), which opens the card that asks
// (conversation/interaction.js, proposal_ux §4.12 step 3); the sheet How earlier turns are kept the rest
// (panes/context-how.js). They draw with what is here:
//   the words and the rules (lib/room-ways.js);
//   `compactionParts(ctx)` — the session's compaction knobs as it resolves them, and the lists: each method weighed
//     (thumbnail · name and one line · what the next request would weigh · cost and calls), the choice written as
//     `context.compaction.method`; the method's own control (keep whole); an agent's ways (HarnessV3-ACP AC5-8); who
//     writes a summary — the same model (from its warm cache when it can) or a side model — with the two writers'
//     costs side by side, how each reads the turns, the cache's time left, each model's window (128K assumed, and
//     said); the instant line; the compactions so far, the newest with Undo.
// A client's session (another client's chat opened here, HarnessV3-Compaction §7.3): its client decides when to compact and its
// own model writes that summary, so there is no line of Filament's and no way to choose (the owner's rule of 10-31: an
// outside client gets a plain proxy plus memory).
// Every figure is the server's: the host's one preview per conversation state, whose `compaction` is the compactor's
// plan. Nothing here fetches; every write goes through ctx.write.
import { h } from "../../lib/dom.js";
import { methodName, roomWords } from "../../lib/context-words.js";
import { ICONS } from "../lib/icons.js";
import { compactionFacts } from "../lib/labels.js";
import { costWords, foldKeeps, historyLabel, isClientView, METHODS, methodOf, methodThumb, NO_SMALLER, noSmaller, NOT_OFFERED, afterWords, onPlan, percentUnder, readsWords, sessionKind, sessionMethod, shortModel, wayNow, wayReason, WAYS } from "../lib/room-ways.js";
import { group, row, section, segmented, tok, usd, clock, ago, kids } from "./kit.js";
import { lineWindowOf, heldFigure } from "../lib/context-figures.js";
import { createModelSelect } from "../composer/model.js";

/**
 * Compaction's parts (HarnessV4_Tasks U3-3): the session's compaction knobs as it resolves them, and the lists the
 * page draws — every method weighed, an agent's ways, who writes a summary, the compactions so far. The context
 * ring's popover and the Context tab's section draw from this one set, so the two say and write the same; every write
 * goes through ctx.write.
 * @param {import("./registry.js").WidgetContext} ctx
 * @param {{ modelSelect?: typeof createModelSelect }} [io]  `modelSelect` is the Aqua model picker (a test hands in its
 *   own: the picker draws with the page's DOM)
 */
export function compactionParts(ctx, io = {}) {
  const modelSelect = io.modelSelect || createModelSelect;
  const flat = () => ctx.view()?.settings?.flat || {};
  const eff = () => ctx.view()?.settings?.effective?.context || {};
  /** A compaction knob as the session resolves it. @param {string} name @param {any} fallback */
  const knob = (name, fallback) => flat()[`context.compaction.${name}`] ?? eff().compaction?.[name] ?? fallback;
  const percent = () => {
    const v = Number(knob("thresholdPercent", 85));
    return Math.round(percentUnder(v > 0 && v <= 100 ? v : 85, knob("most", 0), window()));
  };
  /** What a message does at the line (`context.compaction.mode`): it asks first, unless the session chose otherwise. */
  const mode = () => (String(knob("mode", "ask")) === "auto" ? "auto" : "ask");
  /** Whether a message asks first once the cache has gone cold (`context.compaction.resumeQuestion`). */
  const asksCold = () => knob("resumeQuestion", true) !== false;
  /** Whether a message asks first where what the chat sends ahead of its history changed (`context.compaction.changeQuestion`). */
  const asksChanged = () => knob("changeQuestion", true) !== false;
  /** Whether this session's history is its own client's (isClientView): the pages speak for the client's side. */
  const isClient = () => isClientView(ctx.view());
  /** Whether the session runs on a coding agent (HarnessV3-ACP AC5-8): the pages speak for the agent's context. */
  const isAgent = () => !isClient() && !!ctx.live()?.agent;
  /** The agent's name as its accounts give it ("Claude Code"), else "The agent". */
  const agentName = () => String(ctx.accounts?.session?.()?.agentName || "The agent");
  /** The session's way (`context.compaction.agent`). */
  const chosenWay = () => {
    const v = String(knob("agent", "suggested"));
    return WAYS.some((x) => x.id === v) ? v : "suggested";
  };
  /** A way's name, the agent's in it. @param {string} id */
  const wayName = (id) => (WAYS.find((x) => x.id === id) || WAYS[0]).name(agentName());
  /** A way's name inside a sentence. @param {string} id */
  const wayWords = (id) => (id === "suggested" ? "the suggested way" : wayName(id).replace(/^The /, "the "));
  /** A way's thumb: its glyph, or — Ours — the method in force. @param {typeof h} m @param {string} id */
  const wayThumb = (m, id) => {
    const glyph = (WAYS.find((x) => x.id === id) || WAYS[0]).glyph;
    return glyph ? m("span", { class: "inst-thumb is-glyph", html: ICONS[glyph] }) : m("span", { class: "inst-thumb", html: methodThumb(method() ?? "summary") });
  };
  /** A client's session's client, in its own name ("Codex"). */
  const clientName = () => String((ctx.view()?.windows || []).find((/** @type {any} */ w) => w?.window !== "harness")?.clientLabel || "Your client");
  /** The way in force (sessionMethod); null in a client's session. */
  const method = () => sessionMethod(ctx.view());
  const writerChoice = () => {
    const v = knob("writer", null);
    return v === "session" || v === "model" ? v : null;
  };
  /** The instant line (`context.compaction.instantTokens`): how much of the newest turns an instant fold keeps; 0, off. */
  const instantTokens = () => {
    const v = Math.round(Number(knob("instantTokens", 20_000)));
    return Number.isFinite(v) && v >= 0 ? v : 20_000;
  };
  /** A way in the card's plain words (proposal_ux §4.12: "Instant fold"); the method's own name where the card has
   *  none. @param {string | null | undefined} id */
  const plainOf = (id) => roomWords(String(id ?? ""))?.name || methodName(id);
  const namedModel = () => String(knob("model", "") || "");
  /** The kind in force, as the card names it: the one the session chose (`sessionKind`), else the rule's — a model
   *  named writes, a side model, else the same model. */
  const kind = () => sessionKind(ctx.view()) ?? (namedModel() ? "side" : "same");
  /** The window your line acts in next: the next reader's while a move waits (`lineWindowOf`). */
  const window = () => lineWindowOf(ctx.view(), ctx.live()).window;
  /** What the window holds, and whether a count stands behind it: an agent's draft is no count (HarnessV3-ACP AC3-5). */
  const heldFig = () => {
    const l = ctx.live() || {};
    return heldFigure({ rec: l.rec, usage: l.usage, facts: l.facts || ctx.view()?.facts || null, liveOut: 0, estimate: l.estimate || 0, liveHeld: l.liveHeld || 0, agent: !!l.agent });
  };
  const held = () => heldFig().tokens;
  /** The plan from a preview answer: the compactor's; a client's session has none. @param {any} pv */
  const planOf = (pv) => (pv?.compaction?.native ? pv.compaction : null);

  /**
   * Every method weighed, one radio row each (the How page's list; the Context tab's Makes room by): thumbnail · name
   * and one line, or why it can't run now · what the next request would weigh. An instant fold says what it keeps, and
   * where it is switched off, that the card does not offer it. The choice is
   * written as `context.compaction.method`.
   * @param {typeof h} m @param {any} plan @param {any} pv
   */
  const methodList = (m, plan, pv) => {
    const cur = method();
    const scale = Number(plan?.window) || Math.max(Number(plan?.now) || 0, 1);
    /** One radio row: thumbnail · name and one line (or why it can't) · what the next request would weigh. @param {string} id */
    const methodRow = (id) => {
      const on = cur === id;
      const est = plan?.methods?.[id] || null;
      const off = !!plan && !est?.possible;
      const plain = roomWords(id);
      const line = plain?.line || methodOf(id).line;
      const name = plain?.name || methodName(id);
      const earlier = id === "fold" && est?.earlier != null
        ? ` · keeps ${foldKeeps(est)}, ${tok(Number(est.earlier))} in all${est.instant === false && !(Number(plan?.instantTokens) > 0) ? "; the instant fold is off: the card does not offer it" : ""}`
        : "";
      return m("button", {
        class: `inst-row inst-view-row inst-method-row is-button${on ? " is-on" : ""}${off ? " is-off" : ""}`,
        type: "button",
        role: "radio",
        "aria-checked": on ? "true" : "false",
        ...(off ? { "aria-disabled": "true" } : {}),
        title: off ? String(est?.why || "") : on ? `${name} is how this session compacts` : `Compact this way from now on`,
        onclick: () => { if (!off && !on) ctx.write({ patch: { context: { compaction: { method: id } } } }); },
      },
        m("span", { class: "inst-thumb", html: methodThumb(id) }),
        m("span", { class: "inst-row-text" },
          m("span", { class: "inst-row-label" }, name, on ? m("span", { class: "inst-inline-check", html: ICONS.check }) : null),
          m("span", { class: "inst-row-sub" }, off ? String(est?.why || "") : line),
          !pv ? m("span", { class: "inst-skel", style: "width:90px" }) : !off && est ? m("span", { class: "inst-method-cost" }, `${costWords(id, est)}${earlier}${noSmaller(est, plan?.now, isAgent() ? plan?.agent : null) ? ` · ${NO_SMALLER}` : ""}`) : null),
        m("span", { class: "inst-view-fig" },
          !pv ? m("span", { class: "inst-skel", style: "width:34px" }) : est && !off ? m("b", {}, `${est.exact ? "" : "≈"}${tok(est.after)}`) : m("b", {}, "—"),
          est && !off ? m("span", { class: "inst-view-bar inst-method-bar" }, m("span", { style: `width:${Math.max(3, Math.min(100, (est.after / scale) * 100))}%` })) : null));
    };
    return m("div", { class: "inst-group", role: "radiogroup", "aria-label": "How compaction makes room" }, ...METHODS.map((x) => methodRow(x.id)));
  };

  /** The instant line's choices, in tokens: off, then the steps a person reaches for; the session's own where it is none of them. */
  const INSTANT_STEPS = [0, 10_000, 20_000, 40_000];
  /**
   * The instant line (`context.compaction.instantTokens`, the owner's of 12-27): how much of the newest turns' words an
   * instant fold keeps, each older turn a line. Off, the card offers no fold, and a side model never folds in place of
   * a summary of turns too big for it whole.
   * @param {typeof h} m @param {any} plan
   */
  const instantRow = (m, plan) => {
    const v = instantTokens();
    const steps = INSTANT_STEPS.includes(v) ? INSTANT_STEPS : [...INSTANT_STEPS, v].sort((x, y) => x - y);
    const fold = plan?.methods?.fold;
    const now = fold?.possible && fold.earlier != null ? `A fold now keeps ${tok(Number(fold.earlier))}` : "";
    return row(m, {
      label: "Instant fold up to",
      sub: [v ? "How much of the newest turns' words a fold keeps; older turns become a line each" : "Off: the card never offers an instant fold", now].filter(Boolean).join(" · "),
      trailing: segmented(m, {
        options: steps.map((n) => ({ id: String(n), label: n ? tok(n) : "Off" })),
        value: () => String(instantTokens()),
        ariaLabel: "How much of the newest turns an instant fold keeps",
        onChange: (id) => { if (Number(id) !== instantTokens()) ctx.write({ patch: { context: { compaction: { instantTokens: Number(id) } } } }); },
      }).el,
    });
  };

  /**
   * The ways an agent's session makes room (HarnessV3-ACP AC5-8): the session's checked, the one Compact now takes
   * marked Now; a way the agent lacks now stays choosable — the suggestion stands in until it has it.
   * @param {typeof h} m @param {any} a  the plan's `agent`, null before the figures
   */
  const waysGroup = (m, a) => {
    const chosen = chosenWay();
    const running = a ? wayNow(a, Date.now()) : null;
    return m("div", { class: "inst-group", role: "radiogroup", "aria-label": "How this session makes room" }, ...WAYS.map((x) => {
      const on = chosen === x.id;
      const lacks = !!a && ((x.id === "own" && !a.own) || (x.id === "self" && !a.self));
      return m("button", {
        class: `inst-row inst-view-row inst-way-row is-button${on ? " is-on" : ""}`,
        type: "button",
        role: "radio",
        "aria-checked": on ? "true" : "false",
        title: on ? `${wayName(x.id)}: how this session makes room` : "Make room this way from now on",
        onclick: () => { if (!on) ctx.write({ patch: { context: { compaction: { agent: x.id } } } }); },
      },
        wayThumb(m, x.id),
        m("span", { class: "inst-row-text" },
          m("span", { class: "inst-row-label" }, wayName(x.id), on ? m("span", { class: "inst-inline-check", html: ICONS.check }) : null),
          m("span", { class: "inst-row-sub" }, lacks ? `${NOT_OFFERED[x.id === "own" ? "own" : "self"]}; the suggestion stands in` : x.line)),
        m("span", { class: "inst-view-fig" }, running === x.id ? m("b", {}, "Now") : null));
    }));
  };

  /**
   * Who writes a summary: the same model — the session's own, from its warm cache when the cache can take a summary —
   * or a side model, the one named, else memory's model where one is set; the two side by side, with what each would cost, how it
   * reads the turns (`readsWords`), its window, and how long the cache stays warm. Chosen by neither, the rule stands:
   * a model named writes, else the same model. `bare` leaves out its title, for a row that names it already (the
   * Context tab's Summaries written by). `waiting`: the chat's preview is on its way, so its writers are drawn as
   * placeholders; with no chat to weigh (your defaults) there are none to draw.
   * @param {typeof h} m @param {any} plan @param {{ bare?: boolean, waiting?: boolean }} [o]
   */
  const writerSection = (m, plan, o = {}) => {
    // An agent's session (HarnessV3-ACP AC5-2): Filament's summary is written by the side model — a model Filament
    // calls, or a coding agent's in a session of its own; the chat's agent writing it in its own session is a way of
    // its own, so there is no writer to choose.
    const agent = isAgent();
    const choice = writerChoice();
    const shownChoice = choice ?? (namedModel() ? "model" : "session");
    const seg = agent ? null : segmented(m, {
      options: [
        { id: "session", label: "Same model", title: "The chat's own model — from its warm cache when it can" },
        { id: "model", label: "Side model", title: "The side model you pick below — else memory's model" },
      ],
      value: () => shownChoice,
      ariaLabel: "Who writes a compaction's summary",
      // The one shown is the rule's answer where none is chosen: pressing it again chooses nothing.
      onChange: (id) => { if (id !== shownChoice) ctx.write({ patch: { context: { compaction: { writer: id } } } }); },
    });
    const w = plan?.writers || {};
    const cache = w.cache || null;
    const costs = [w.session?.cost, w.side?.cost].filter((c) => c != null);
    const most = Math.max(...costs, 0) || 1;
    const chosenModel = w.chosen?.model || null;
    /**
     * What a writer would pay: "≈ $0.29", or on a subscription plan "On your plan · ≈ $0.29 at list price" — or, where its
     * reading is the instant fold, nothing: "Free · no model call".
     * @param {any} wr
     */
    const writerPrice = (wr) =>
      wr.reads === "instant" ? costWords("summary", wr)
        : wr.cost == null ? "unpriced" : onPlan(wr) ? `On your plan${wr.listCost ? ` · ≈ ${usd(wr.listCost)} at list price` : ""}` : `≈ ${usd(wr.cost)}`;
    /** One writer: its model, what it would read from, its cost as a bar against the dearer. @param {any} wr @param {string} sub */
    const writerRow = (wr, sub) => m("div", { class: `inst-row inst-writer-row${chosenModel && wr.model === chosenModel ? " is-on" : ""}` },
      m("span", { class: "inst-row-text" },
        m("span", { class: "inst-row-label" }, shortModel(wr.model), chosenModel && wr.model === chosenModel ? m("span", { class: "inst-inline-check", html: ICONS.check }) : null),
        m("span", { class: "inst-row-sub" }, sub)),
      m("span", { class: "inst-view-fig" },
        m("b", {}, writerPrice(wr)),
        wr.cost != null && wr.reads !== "instant" ? m("span", { class: "inst-view-bar" }, m("span", { style: `width:${Math.max(3, Math.round((wr.cost / most) * 100))}%` })) : null));
    const windowWords = (/** @type {any} */ wr) => (wr?.windowSource === "assumed" ? `${tok(wr.window)} assumed` : wr?.window ? `${tok(wr.window)} window` : "");
    /** How a writer reads the turns, where it does not read the cache. @param {any} wr */
    const reading = (wr) => (wr?.reads && wr.reads !== "fork" ? readsWords(wr) : "");
    // What the same model would read from: its warm cache (and for how long), or — cold, uncached, too full to hold a
    // summary — everything as new input (the row's price says so).
    const cacheWords = !cache || cache.state === "none"
        ? "Same model · nothing cached yet"
        : cache.state === "uncached"
          ? "Same model · its replies wrote no cache"
          : cache.state === "cold"
            ? "Same model · cache gone cold"
            : cache.short
              ? `Same model · its cache begins with a fold that left words out`
              : cache.forkRoom == null
                ? `Same model · cache too full for a summary`
                : `Same model · warm cache, ${clock(cache.leftMs)} left`;
    const picker = agent || shownChoice === "model"
      ? (() => {
          const sel = modelSelect({ onChange: (name) => { if (name && name !== namedModel()) ctx.write({ patch: { context: { compaction: { model: name } } } }); } });
          sel.setModels(ctx.models?.() || []);
          if (namedModel()) sel.set(namedModel());
          // No model named: memory's model writes — say which, rather than ask.
          const now = !namedModel() && w.side?.model ? `Now memory's model, ${shortModel(w.side.model)}` : "";
          return row(m, { label: "Side model", sub: namedModel() ? "" : now || "Pick the model that writes summaries", trailing: sel.el });
        })()
      : null;
    const writers = plan
      ? group(m, ...kids([
          w.session ? writerRow(w.session, [cacheWords, reading(w.session)].filter(Boolean).join(" · ")) : null,
          w.side && w.side.model !== w.session?.model
            ? writerRow(w.side, ["Side model", w.side.agentWriter ? "a coding agent, in a session of its own" : "", windowWords(w.side), reading(w.side)].filter(Boolean).join(" · "))
            : null,
          picker,
        ]))
      : o.waiting
        ? group(m, ...kids([m("div", { class: "inst-row" }, m("span", { class: "inst-skel", style: "width:180px" })), picker]))
        : picker ? group(m, picker) : null;
    return o.bare ? m("div", { class: "inst-section" }, ...kids([seg?.el, writers])) : section(m, "Written by", seg?.el, writers);
  };

  /**
   * The compactions so far, the four newest first; the newest with Undo while nothing has been sent since (Undo, then
   * `close`).
   * @param {typeof h} m @param {any[]} list  the preview's `compactions`, oldest first @param {() => void} close
   */
  const historyRows = (m, list, close) => group(m, ...list.slice(-4).reverse().map((/** @type {any} */ c) => row(m, {
    icon: "foldVertical",
    label: historyLabel(c),
    sub: `${ago(Number(c.at))}${compactionFacts(c)}`,
    trailing: c.undoable
      ? m("button", { class: "inst-link inst-undo", type: "button", "data-writes": "", title: "Take this compaction back: the next request sees those turns as it did before", onclick: () => { ctx.undoCompaction(Number(c.id)); close(); } }, "Undo")
      : null,
  })));

  /**
   * In a coding agent's session, why Compact now takes the way it takes, and what that leaves, in a line: "Suggested:
   * its cache is warm, 2:30 left · in a fork, read-only" — a way of the agent's own after its session opening first,
   * where it does, as the card's choice says (`agentWays`). Its own compaction leaves what it decides; the summary it
   * writes for Filament is the summary method's; Filament's copy is the method in force's, in the card's words. "" before the
   * plan's word on the session. A summary the agent writes needs no model of Filament's, so that lack alone (the
   * estimate's `status`: the writer is all that is missing) is no reason against it. `named`: the row above already
   * says "Suggested · <the way> now", so the line drops "Suggested:", and a reason that only names the way again ("its
   * own compaction") goes (HarnessV4_Tasks U3, V4-D217).
   * @param {any} plan @param {number} now @param {{ named?: boolean }} [o]
   */
  const wayLine = (plan, now, { named = false } = {}) => {
    const a = plan?.agent;
    if (!a) return "";
    const id = wayNow(a, now);
    const shown = id === "self" ? "summary" : id === "ours" ? method() : null;
    const est = shown ? plan?.methods?.[shown] : null;
    const after = est ? afterWords(est, a, plan?.now) : "";
    const cannot = est?.possible === false && !(id === "self" && est.status === 400);
    const first = a.opens ? "opens its session first" : "";
    const detail = id === "own"
      ? !a.own ? "" : [first, a.own === "fork" ? "forked first, so Undo brings its session back" : a.opens ? "in its session" : "in its live session"].filter(Boolean).join(" · ")
      : !est ? ""
      : cannot ? String(est.why || "")
      : id === "self" ? [first, after, `${a.self === "fork" ? "in a fork" : "in its session"}, read-only`].filter(Boolean).join(" · ")
      : [plainOf(shown), after, costWords(/** @type {string} */ (shown), est, { model: true })].filter(Boolean).join(" · ");
    const reason = wayReason(a, id, now);
    const why = !named ? reason : id === "own" && a.suggested ? "" : reason.replace(/^Suggested: /, "");
    return [why, detail].filter(Boolean).join(" · ").replace(/^./, (c) => c.toUpperCase());
  };

  return {
    knob, percent, mode, asksCold, asksChanged, isClient, isAgent, agentName, chosenWay, wayName, wayWords, wayThumb, clientName,
    method, writerChoice, instantTokens, plainOf, namedModel, kind, window, heldFig, held, planOf,
    methodList, instantRow, waysGroup, writerSection, historyRows, wayLine,
  };
}
