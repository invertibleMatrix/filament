// @ts-check
// The ways a chat makes room (the owner's rules of 10-31: three kinds — the same model writes one summary, a side model
// writes it, or an instant fold calls none), in plain values, for the page and for the phone's app: the methods and the
// ways by their names (lib/context-words.js, UX-4), the line's bounds, where a figure stands against the line
// (`standing`), the method a session compacts by (`sessionMethod`), the way an agent's session takes now and why
// (`wayNow`, `wayReason`), a method's cost in a few words (`costWords`), its pace (`paceWords`) and how its writer reads
// the turns (`readsWords`), the choices of the card that asks before a message is sent (`askChoices`, in the card's plain
// words: `roomWords`), weighed for its question (`roomOptions`), and the compaction each asks of the server
// (`choiceCompaction`).
import { METHODS as METHOD_WORDS, methodOf as methodWordsOf, roomWords, WAYS as WAY_WORDS } from "../../lib/context-words.js";
import { coldPick, modelPick, roomPick, wayNow } from "../../lib/card-picks.js";
import { clock, spanWords, tok, usd } from "../../lib/figures.js";
import { compactionWords } from "./labels.js";

/** The band the line may take, as the server's (app/sessions/compaction.js): under the lowest a compaction has next to
 *  no room to land beneath the line; past the highest the reply has no room. How low is worth it hangs on the window,
 *  which is the person's to judge (HarnessV4_Tasks C33: 400K of a 1M window is 40%). */
export const LINE_MIN = 15;
export const LINE_MAX = 95;

/** The methods (`context.compaction.method`): one summary, an instant fold; each `{ id, name, verb, line }`. */
export const METHODS = METHOD_WORDS;
/** A method's words by id; any other value reads as one summary's. */
export const methodOf = methodWordsOf;

/** Each way's glyph; Ours draws the method in force. */
const WAY_GLYPHS = Object.freeze({ suggested: "sparkles", own: "bot", self: "pencil", ours: "" });
/**
 * The ways a coding agent's session makes room (HarnessV3-ACP AC5-3 to AC5-5), as `context.compaction.agent` names
 * them: each with its glyph and its name, which takes the agent's.
 */
export const WAYS = Object.freeze(WAY_WORDS.map((w) => Object.freeze({
  id: w.id,
  glyph: WAY_GLYPHS[/** @type {keyof typeof WAY_GLYPHS} */ (w.id)] ?? "",
  name: (/** @type {string} */ who) => w.name.replace("{agent}", who),
  line: w.line,
})));

/** The way Compact now takes in an agent's session (lib/card-picks.js `wayNow`, the rule the server answers by). */
export { wayNow };

/**
 * Whether a coding agent's cache has gone cold (the plan's `agent`; HarnessV4_Tasks U3-6, UX-9): Filament weighs what it
 * holds, and its last turn ended longer ago than its cache keeps — whichever of its own ways runs now reads all it
 * holds again. @param {any} a @param {number} now
 */
export const isCold = (a, now) => !!a?.weighed && Number(a.warmUntil) > 0 && Number(a.warmUntil) <= now;

/**
 * Why `way` runs now, in a few words (the plan's `agent`): nothing the agent holds counted yet; or the suggestion's
 * reason — its cache warm (for how long) or gone cold, or no summary of its own — after the chosen way it lacks now.
 * Empty for the way the session chose. The suggestion takes its own compaction where it has one (U3-6).
 * @param {any} a @param {string} way @param {number} now
 */
export function wayReason(a, way, now) {
  if (!a.weighed) return a.chosen === "ours" ? "" : "Nothing it holds is counted yet";
  if (!a.suggested) return "";
  const why = way === "own" ? "its own compaction" : way === "self" ? `its cache is warm, ${clock(Number(a.warmUntil) - now)} left` : a.self ? "its cache has gone cold" : "it writes no summary";
  const lacks = a.chosen === "own" ? "Its own compaction isn't open now" : a.chosen === "self" ? "It can't write the summary now" : "";
  return lacks ? `${lacks}; suggested: ${why}` : `Suggested: ${why}`;
}

/**
 * Whether a session's history is its own client's — another client's chat opened here (HarnessV3-Compaction §7.3): the client
 * decides when it compacts, and its own model writes the summary. The harness takes no turn in one; it goes on in a
 * fork. @param {any} view
 */
export const isClientView = (view) => view?.settings?.native === false;

/**
 * The method a session compacts by (`context.compaction.method`; anything else is one summary); null in a client's
 * session, whose client compacts by itself.
 * @param {any} view
 * @returns {string | null}
 */
export function sessionMethod(view) {
  if (isClientView(view)) return null;
  const s = view?.settings;
  const v = String(s?.flat?.["context.compaction.method"] ?? s?.effective?.context?.compaction?.method ?? "summary");
  return METHODS.some((x) => x.id === v) ? v : "summary";
}

/**
 * The kind a session chose, as the card names it: the instant fold (`context.compaction.method` fold), or one summary
 * by the same model or by a side model (`context.compaction.writer`); null where it chose neither, and the cache
 * decides (`askChoices`).
 * @param {any} view
 * @returns {"same" | "side" | "fold" | null}
 */
export function sessionKind(view) {
  if (sessionMethod(view) === "fold") return "fold";
  const s = view?.settings;
  const w = s?.flat?.["context.compaction.writer"] ?? s?.effective?.context?.compaction?.writer ?? null;
  return w === "session" ? "same" : w === "model" ? "side" : null;
}

/** A history row's verb by how the compaction made room. @type {Record<string, string>} */
const HISTORY_VERB = { fold: "folded", summary: "summarized", own: "compacted by the agent" };

/**
 * A history row's label: its turns and how the compaction made room. One a coding agent made of its own context in the
 * middle of a turn (`detail.during`) says that turn and whose it was; a summary Filament wrote for its copy of the chat
 * alone (`detail.copy`, HarnessV4_Tasks C29) says so; an older fold that kept a turn's newest rounds (`detail.rounds`) says
 * which turns it folded whole and whose earlier rounds, as the transcript's row does (`compactionWords`).
 * @param {{ fromTurn: number, toTurn: number, method: string, detail?: { during?: number, by?: string, copy?: string, rounds?: number[], foldedTo?: number } | null }} c
 */
export const historyLabel = (c) =>
  Number(c.detail?.during) > 0 ? `During turn ${c.detail?.during}: compacted by ${c.detail?.by || "the agent"}`
    : c.detail?.copy ? `Turns ${c.fromTurn}–${c.toTurn} summarized for Filament's copy`
      : c.method === "fold" && Array.isArray(c.detail?.rounds) && c.detail.rounds.length ? compactionWords(c).replace(/^./, (x) => x.toUpperCase())
        : `Turns ${c.fromTurn}–${c.toTurn} ${HISTORY_VERB[c.method] || "compacted"}`;

/**
 * The history as a method leaves it, five turns oldest on top: a whole turn a long bar, a fold a short one, a summary
 * one pale block. Numbers and the accent only.
 * @param {string} id
 */
export function methodThumb(id) {
  const bar = (/** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ op) => `<rect x="4" y="${y}" width="${w}" height="3" rx="1.5" style="fill:var(--accent);opacity:${op}"/>`;
  // A summary is a page of its own words: a pale block with its lines in it.
  const line = (/** @type {number} */ y, /** @type {number} */ w) => `<rect x="7" y="${y}" width="${w}" height="1.6" rx="0.8" style="fill:var(--accent);opacity:0.85"/>`;
  const block = (/** @type {number} */ y, /** @type {number} */ ht) => `<rect x="4" y="${y}" width="26" height="${ht}" rx="2.5" style="fill:var(--accent);opacity:0.22"/>`;
  /** @type {Record<string, string[]>} */
  const shapes = {
    fold: [bar(4, 14, 0.62), bar(9, 14, 0.62), bar(14, 14, 0.62), bar(19, 14, 0.62), bar(24, 26, 1)],
    summary: [block(4, 23), line(8, 20), line(12.5, 16), line(17, 19), line(21.5, 11)],
  };
  return `<svg viewBox="0 0 34 30" width="34" height="30" aria-hidden="true">${(shapes[id] || shapes.summary).join("")}</svg>`;
}

/**
 * Where the window stands against a line: the line in tokens, and "" · warn (within 15% of it, as the Context face
 * warns) · error (at or past it). No window, no standing.
 * @param {number} held @param {number | null | undefined} window @param {number} percent
 * @returns {{ lineTokens: number, tone: "" | "warn" | "error" }}
 */
export function standing(held, window, percent) {
  if (!window) return { lineTokens: 0, tone: "" };
  const lineTokens = Math.floor((window * percent) / 100);
  return { lineTokens, tone: held >= lineTokens ? "error" : held >= lineTokens * 0.85 ? "warn" : "" };
}

/**
 * The percent of the window a chat's line comes to: the one set, or less where the most tokens set with it
 * (`context.compaction.most`) come first. @param {number} percent @param {unknown} most @param {number | null | undefined} window
 */
export const percentUnder = (percent, most, window) => (Number(most) > 0 && Number(window) > 0 ? Math.min(percent, (Number(most) / Number(window)) * 100) : percent);

/** A model's name as the chip shows it. @param {string | null | undefined} m */
export const shortModel = (m) => String(m || "").replace(/^agent\//, "");

/**
 * A writer's or a method's $0 that a subscription plan pays, not a free one: paid nothing, though its tokens have a
 * list price (or none states one). A fold is $0 at list too — free.
 * @param {any} est
 */
export const onPlan = (est) => est?.cost === 0 && (est.listCost === null || Number(est.listCost) > 0);

/**
 * What a method would cost and call, in a few words: "Free · no model call", "≈ $0.29 · 1 call · from the cache", "On your plan · 1 call", and where a coding agent's model writes it, "On your
 * plan · 1 call · in a session of its own" (`est.agentWriter`, HarnessV4_Tasks C33). `est` is one of the plan's
 * methods; `model` names the writer too (the How row on the main page — the How page's writer section names it there).
 * @param {string} id @param {any} est @param {{ model?: boolean }} [o]
 */
export function costWords(id, est, { model = false } = {}) {
  if (!est) return "";
  const price = est.cost == null ? "unpriced" : onPlan(est) ? "On your plan" : est.cost === 0 ? "Free" : `≈ ${usd(est.cost)}`;
  if (id === "fold" || est.reads === "instant") return "Free · no model call";
  const calls = Number(est.slices) > 1 ? `${est.slices} calls` : "1 call";
  // A coding agent as the writer reads in a session of its own, its own prompt on top of each call.
  const who = `${model && est.model ? ` · ${shortModel(est.model)}` : ""}${est.agentWriter ? " · in a session of its own" : ""}`;
  return `${price} · ${calls}${who}${est.fork ? " · from the cache" : ""}`;
}

/**
 * How a method's calls go, after its cost: "one after another" where its summary is written in more than one call, and
 * about how long they take by the writer's measured speed ("about 4 min"). The time is the request log's — the
 * writer's first byte and its tokens a second in its newest calls; where the log has no finished call of that model
 * the plan says none (`aboutMs` null), and nothing is said of time here.
 * @param {any} est
 */
export function paceWords(est) {
  return [Number(est?.slices) > 1 ? "one after another" : "", Number(est?.aboutMs) > 0 ? `about ${spanWords(Number(est.aboutMs))}` : ""].filter(Boolean).join(" · ");
}

/** What a way's line adds where it would leave the chat no smaller than it is now (HarnessV4_Tasks U3, V4-D309). */
export const NO_SMALLER = "no smaller than now";

/**
 * Whether a way would leave the session no smaller than it is now (HarnessV4_Tasks U3, V4-D309: on a 7.3K chat the
 * pull-down offered "One summary now ≈8K after"): what it leaves, with a coding agent's own share where a turn measured
 * one, at or above what the session holds now (the plan's `now`). The way stays on offer: a person may want a summary
 * all the same. Before the plan's figure for now, nothing is said.
 * @param {any} est @param {number | null | undefined} now @param {any} [agent]  the plan's `agent`
 */
export const noSmaller = (est, now, agent = null) =>
  Number(now) > 0 && Number(est?.after) > 0 && Number(est.after) + (Number(agent?.share) > 0 ? Number(agent.share) : 0) >= Number(now);

/**
 * What a way leaves in the next request, by Filament's count, where it was measured: a summary not yet written is a
 * guess, and says no figure (the owner's word of 10-24: "you can drop the token counter on compaction if you think
 * that is just an estimate"); nor is a coding agent's own share said ("no need to show the claude code's own system
 * prompt and tools"). `now`, what the session holds now (the plan's): a way that would leave it no smaller says so.
 * "" where there is nothing to say.
 * @param {any} est @param {any} [agent]  the plan's `agent` @param {number | null} [now]
 */
export const afterWords = (est, agent = null, now = null) =>
  [est.exact ? `${tok(est.after)} after` : "", noSmaller(est, now, agent) ? NO_SMALLER : ""].filter(Boolean).join(" · ");

/**
 * Where a coding agent's line sits at or under its own share (its prompt and tools): no way gets under it, so every
 * message asks. In words, for the Context tab beside the line; null where the line clears it, or nothing measured it.
 * @param {{ who: string, share: number | null | undefined, line: number | null | undefined }} o
 */
export function shareLine({ who, share, line }) {
  if (!(Number(share) > 0) || !(Number(line) > 0) || Number(line) > Number(share)) return null;
  return `The line (${tok(Number(line))}) is under what ${who} holds before any of the chat (≈${tok(Number(share))}, its own prompt and tools): no way gets under it, so every message asks`;
}

/** Why one of an agent's own ways is not offered, on its row (HarnessV4_Tasks C33): its session open or not makes no
 *  difference — Filament opens it first — so what is left is the agent having no such way, or no session to go on in. */
export const NOT_OFFERED = Object.freeze({
  own: "Not offered: no compaction of its own here, or no session of this chat to go on in",
  self: "Not offered: no session of this chat to go on in, or it writes no summary",
});

/** Why no side model can write: the card's and the How page's words. */
export const SIDE_NONE = "No side model: pick one under Written by, or set memory's model";

/**
 * How a writer reads the turns, as the plan weighed it (the owner's rules of 10-31): from its warm cache; the turns
 * whole; with their tool calls folded first, where they are too big whole for one call; in calls one after another,
 * where even folded they are — and a side model's reading of turns that fold to the instant line or under is the
 * instant fold itself, no call. "" before the plan says.
 * @param {any} est  a writer's estimate (the plan's `writers.session`, `writers.side`) or the summary's
 */
export function readsWords(est) {
  const r = est?.reads;
  if (r === "fork") return "From its warm cache";
  if (r === "whole") return "Reads the turns whole";
  if (r === "folded") return "Reads the turns with their tool calls folded: too big whole for one call";
  if (r === "slices") return `Reads the ${est.folded === false ? "" : "folded "}turns in ${Number(est.slices) > 1 ? `${est.slices} calls` : "slices"}: too big for one`;
  if (r === "instant") return "Too big whole for one call: an instant fold in its place, no model call";
  return "";
}

/**
 * The instant fold's offer in a line, from the plan (the owner's rules of 10-31: "the tokens left are shown in advance;
 * an offer with its count is visible any time"): how much of the chat's words it keeps, and whether each turn's are
 * among them; "" where a fold frees nothing.
 * @param {any} fold  the plan's `methods.fold` @param {number | null | undefined} line  the plan's `instantTokens`
 */
export function foldOfferWords(fold, line) {
  if (!fold?.possible || fold.earlier == null) return "";
  const left = tok(Number(fold.earlier));
  if (!fold.instant && !(Number(line) > 0)) return `Instant fold is off; a fold would leave ${left} of the earlier turns`;
  return `Instant fold: keeps ${foldKeeps(fold)}, ${left} in all, no model call`;
}
/** Which turns' words a fold keeps, and which it holds a line of. @param {any} fold  the plan's `methods.fold` */
export const foldKeeps = (fold) => {
  if (!fold.lines) return fold.whole === false ? "the newest turns' words, a part of a long one left out" : "each turn's words";
  const { from, to } = fold.lines, out = fold.unlisted;
  return `the newest turns' words and a line for ${from === to ? `turn ${from}` : `each of turns ${from}–${to}`}${out ? `, not ${out.from === out.to ? `turn ${out.from}` : `turns ${out.from}–${out.to}`}` : ""}`;
};

/**
 * The compaction a card's choice asks of the server (`POST /sessions/:id/compact`): a coding agent's own way
 * (`way:own`, `way:self`); one summary by the same model or by the side model — `model`, one picked on the card, for
 * this once — or the instant fold; anything else, the session's own way.
 * @param {string | null | undefined} choice @param {string | null} [model]
 * @returns {{ method: "summary" | "fold" | null, way: "own" | "self" | null, once: { writer: "session" | "model", model?: string } | null }}
 */
export function choiceCompaction(choice, model = null) {
  if (choice === "way:own" || choice === "way:self") return { method: null, way: choice === "way:own" ? "own" : "self", once: null };
  if (choice === "same") return { method: "summary", way: null, once: { writer: "session" } };
  if (choice === "side") return { method: "summary", way: null, once: { writer: "model", ...(model ? { model } : {}) } };
  if (choice === "fold") return { method: "fold", way: null, once: null };
  return { method: null, way: null, once: null };
}

/**
 * A coding agent's own ways to make room now, where the plan says it has them (`plan.agent`, HarnessV4_Tasks U3-6): on
 * a cold cache (`isCold`) each says what it reads again — all the agent holds. A way it lacks is `off`, with why.
 * @param {any} plan @param {any} a  the plan's `agent` @param {string} agentName @param {number} now
 * @returns {{ id: string, way: "own" | "self", label: string, sub: string, off: boolean, why: string }[]}
 */
function agentWays(plan, a, agentName, now) {
  /** A way's words. @param {string} id */
  const way = (id) => WAYS.find((x) => x.id === id) || WAYS[0];
  const summary = plan?.methods?.summary;
  const reads = isCold(a, now) && Number(a.held) > 0 ? `Reads ${a.estimated ? "≈" : ""}${tok(a.held)} again` : "";
  /** What one of its own ways does, after its session opening first (no process holds it — a restart, an idle agent
   *  let go — or the agent lost it) and what it reads again on a cold cache. @param {string} detail */
  const said = (detail) => [a.opens ? "Opens its session first" : "", reads, detail].filter(Boolean).map((x, i) => x.replace(/^./, (c) => (i ? c.toLowerCase() : c.toUpperCase()))).join(" · ");
  return [
    {
      id: "way:own", way: "own", label: way("own").name(agentName),
      sub: !a.own ? NOT_OFFERED.own : said(a.own === "fork" ? "Forked first, so Undo brings its session back" : a.opens ? "In its session" : "In its live session"),
      off: !a.own, why: a.own ? "" : "It has no compaction of its own on demand, or keeps no session of this chat that your next message goes on in",
    },
    {
      id: "way:self", way: "self", label: way("self").name(agentName),
      sub: !a.self ? NOT_OFFERED.self : said([summary ? afterWords(summary, a, plan?.now) : "", `${a.self === "fork" ? "in a fork" : "in its session"}, read-only`].filter(Boolean).join(" · ")),
      off: !a.self, why: a.self ? "" : "It keeps no session of this chat that your next message goes on in, or writes no summary",
    },
  ];
}

/**
 * A way to make room as the card offers it: its plain name and line (`roomWords`, proposal_ux §4.12) — or, where it
 * cannot run now, why; what it leaves (`after`), what it costs and calls (`cost`), how long it takes (`pace`: "about 40
 * s", "instant" where no model is called), and what it does first or how it reads the turns (`note`); `sub`, all of it
 * in one line; whether it is the one recommended and chosen first, and whether it can run now; `tag`, the word beside
 * its name ("Recommended", "Costly"); `writes`, whether the side model picked on the card writes it; `folds`, whether
 * it is the instant fold — the side model's too, where its reading is the fold; `main`, one of the card's first ways —
 * the rest wait under More ways.
 * @typedef {{ id: string, label: string, sub: string, recommended: boolean, disabled: boolean, title: string, writes: boolean,
 *   main: boolean, after: string, cost: string, pace: string, note: string, tag: string, folds: boolean, over?: boolean }} WayChoice
 */

/**
 * The choices of the card that asks before a message is sent (HarnessV4_Tasks C26, U3-6; the owner's rules of 10-31): a
 * coding agent's own ways first, where it has them, then the three kinds — one summary by the same model (in an
 * agent's session, the agent writing it is its own way), by the side model, and the fold, offered wherever it frees room:
 * where it holds only a line of some turns (`plan.methods.fold.instant` false) it says which, and is never the one
 * recommended (the owner's of 11-05: "if i want i can just go and select that strategy myself") — each with what it leaves, costs and takes, from the plan's own writers (`plan.writers`).
 * Recommended and chosen first: an agent's own way where it takes one now (`wayNow`), else the kind the session chose
 * (`chosen`: `same`, `side`, or a `fold` that holds each turn's words), else by the cache (`plan.recommended`): the same model while
 * its cache is warm, else the side model, else such a fold. Ordered so: warm, the same
 * model, the side model, the instant fold; else the side model, the instant fold, then the same model, costly on a cold
 * cache — the recommended kind first. Empty without a plan of Filament's (a client's session). Where what the chat sends
 * ahead of its history changed (`changed`, the owner's of 11-06): the instant fold, else the side model's summary, is
 * recommended — the kind the session chose where it is one of them — and an agent's own compaction is not offered: its
 * session goes on, what it already loaded keeping its old form, where Filament's ways start a fresh one. Before the
 * model changes on a coding agent's session (`model`, the owner's of 12-19), the way a switch's order gives
 * (`modelPick`): none where it is Send it as it is. After a break where a coding agent's cold session starts fresh
 * (`fresh`, Start fresh after a cold cache on; the owner's of 12-19), room made on Filament's copy (`coldPick`): none
 * where what the agent holds is within the instant line or no more than a fresh session would write (`small`).
 * @param {{ plan: any, agent: boolean, agentName: string, now: number, chosen?: string | null, changed?: boolean, model?: boolean, fresh?: boolean, small?: boolean, allowed?: string[] | null }} o
 * @returns {WayChoice[]}
 */
export function askChoices({ plan, agent, agentName, now, chosen = null, changed = false, model = false, fresh = false, small = false, allowed = null }) {
  if (!plan?.native || !plan.methods) return [];
  const a = agent ? plan.agent : null;
  const who = agentName || "The agent";
  const w = plan.writers || {};
  const fold = plan.methods.fold;
  const cold = w.cache?.state === "cold";
  /** @type {WayChoice[]} */
  const own = a ? agentWays(plan, a, who, now).filter((r) => !(changed && r.id === "way:own")).map((r) => {
    const words = roomWords(r.id, { agent: who });
    return {
      id: r.id, label: words?.name || r.label, sub: r.sub, recommended: false, disabled: r.off,
      title: r.off ? r.why : words?.line || String(WAYS.find((x) => x.id === r.way)?.line || ""),
      writes: false, main: !!words?.main, after: "", cost: "", pace: "", note: r.off ? "" : r.sub, tag: "", folds: false,
    };
  }) : [];
  /** A kind as the card offers it: its estimate, or why it cannot run now. @param {"same" | "side" | "fold"} id @returns {WayChoice} */
  const kind = (id) => {
    const est = id === "same" ? w.session : id === "side" ? w.side : fold;
    // The instant fold switched off (`instantTokens` 0) stays off.
    const why = !est
      ? id === "same" ? "The chat's model is not known yet" : SIDE_NONE
      : !est.possible ? String(est.why || "Nothing to do this way")
        : id === "fold" && fold.instant !== true && !(Number(plan.instantTokens) > 0) ? "The instant fold is off" : "";
    const off = !!why;
    // It holds only a line of some turns: offered, never chosen for you.
    const over = id === "fold" && !off && fold.instant !== true;
    const words = roomWords(id, { agent: who });
    const folds = id === "fold" || est?.reads === "instant";
    const figures = off ? { after: "", cost: "", pace: "" } : { after: afterWords(est, a, plan.now), cost: costWords(id, est, { model: true }), pace: paceWords(est) || (folds ? "instant" : "") };
    const note = off ? "" : id === "fold" ? `Keeps ${foldKeeps(fold)}, ${tok(Number(fold.earlier) || 0)} in all` : readsWords(est);
    return {
      id, label: words?.name || id, sub: off ? why : [figures.after, figures.cost, paceWords(est)].filter(Boolean).join(" · "),
      recommended: false, disabled: off, title: off ? why.replace(/^./, (c) => c.toUpperCase()) : words?.line || "",
      writes: id === "side", main: !!words?.main, ...figures, note,
      tag: !off && id === "same" && cold && !est.fork ? "Costly" : "", folds, ...(over ? { over: true } : {}),
    };
  };
  const warm = plan.recommended === "session";
  /** @type {("same" | "side" | "fold")[]} */
  const order = a ? ["side", "fold"] : warm ? ["same", "side", "fold"] : ["side", "fold", "same"];
  const kinds = order.map(kind);
  // The one rule the server answers by where no card asks (lib/card-picks.js): a fold that holds only a line of some turns is offered,
  // never recommended, and an agent's own way comes before the kind chosen, which is its copy's (Ours).
  const pick = model ? modelPick({ plan, now, allowed }) : fresh ? coldPick({ plan, fresh, small, allowed }) : roomPick({ plan, agent, now, chosen, changed, allowed });
  // A kind the session chose stays first on a cold cache, and still says what it costs.
  for (const r of [...own, ...kinds]) if (r.id === pick) Object.assign(r, { recommended: true, tag: r.tag || "Recommended" });
  return [...own, ...kinds.filter((k) => k.id === pick), ...kinds.filter((k) => k.id !== pick)].filter((r) => !allowed || (allowed.includes(r.id) && !r.disabled));
}

/**
 * What the card that asks before a message lists, from the session's preview weighed with the compactor's plan
 * (`GET /sessions/:id/compose?dry=1&compaction=1`): each way to make room for its question (`askChoices`), who writes and
 * what the chat holds. Null where Filament plans none for the session.
 * @param {any} pv @param {import("./room-ask.js").Ask} ask
 * @param {{ agentName?: string | null, chosen?: string | null, now: number }} o  `agentName`: the coding agent the message goes to; `chosen`: the kind the session chose (`sessionKind`)
 * @returns {import("./room-ask.js").AskOptions | null}
 */
export function roomOptions(pv, ask, { agentName: named, chosen = null, now }) {
  const plan = pv?.compaction;
  if (!plan?.native || !plan.methods) return null;
  const agentName = named || "The agent";
  return {
    // What the chat sends ahead changed, on its own card or a cold one: a compaction of Filament's is recommended.
    ways: askChoices({ plan, agent: !!plan.agent, agentName, now, chosen, changed: ask.kind === "changed" || !!ask.changes?.length, model: ask.kind === "model", fresh: ask.kind === "cold" && !!ask.fresh, small: !!ask.small, allowed: ask.ways ?? (ask.kind === "cold" ? plan.resumeWays : null) }),
    ...(!plan.agent ? { tokens: pv.current?.whole, usable: pv.current?.usable } : {}),
    // The card's sentence names the agent that makes room, or starts fresh from Filament's summary (U11).
    ...(plan.agent ? { agentName } : {}),
    writable: true,
    same: String(plan.writers?.session?.model || ""),
    writer: String(plan.writers?.side?.model || ""),
    // Where the copy starts at a coding agent's own compaction (the lead's X12 D4).
    ...(plan.range ? { range: String(plan.range) } : {}),
  };
}
