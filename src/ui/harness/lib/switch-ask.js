// @ts-check
// What a change of a chat's model, account or effort asks and says, in plain values, for the page
// (conversation/interaction.js) and for the phone's app: between turns, the forms and summaries a new session can start
// from (`switchChoices`, `switchAsked`, `switchSends`), and a lost session's (`carryChoices`); while a turn runs, what changed, the two
// answers and what the card shows (`switchedWhat`, `whenChoices`, `switchNow`), and the pickers' line (`switchRunsLine`).
import { fmt } from "../../lib/format.js";
import { spanWords, tok } from "../../lib/figures.js";
import { carryPick, switchPick, switchWay, transferFits, transferTokens } from "../../lib/card-picks.js";
import { CARRY_WORDS } from "../../lib/context-words.js";
import { codexSpeedName, LEVELS, prettyModel } from "./families.js";

/** @typedef {import("./room-ask.js").Ask} Ask */

/**
 * A switch as the server asks about it (app/sessions/switch-question.js): each side's name and the model it was sent;
 * `account` where both are logins of the same agent, `sameModel` and the model stayed; `resumes` where the new side
 * still has its session of the chat and goes on in it, handed the turns it missed; `compacted` where the copy starts
 * from a compaction's summary; `suggested` the form a message sent past the card carries, `session` the session's own
 * (`context.carry`); `window`/`usable` the new side's window and line; `own` what that agent's own prompt and tools
 * take, where a turn measured it. `handoff`: what the model that answered last can write first — Filament's summary by
 * the loop's model (`summary`), or written by a coding agent in its session (`self`) —, by whom, and its cache's clock;
 * `side`: what the side model can write first, Filament's summary of its copy (`side`, the owner's of 11-27); `fold`:
 * into the loop, the instant fold Filament can make of its copy first, what it leaves and how many turns it folds.
 * `loop`: the new side is a model Filament calls, which reads the copy as composed (`held` its weight), so the card
 * offers Send as it is and the handoff, `suggested` naming one ("send", "handoff"); `fromAgent` where a coding agent
 * answered last. `pointer`: the copy starts where an agent compacted its own context and handed no summary over;
 * `sealed`, in words, what that left out, which stays in that agent's session unless the handoff that `holds` it writes
 * it first. `small`: the turns since the copy's head weigh within the instant line as they stand, so the chat goes so.
 * @typedef {{ way: "summary" | "self" | "side", by: string, cache: { state: "warm" | "cold" | "none", idleMs: number, ttlMs: number, leftMs: number } | null, holds?: true }} Handoff
 * @typedef {{ from: { upstream: string, name: string, model: string | null }, to: { upstream: string, name: string, model: string | null },
 *   account: boolean, sameModel: boolean, resumes?: boolean, compacted: boolean, pointer?: boolean, range?: string, sealed?: string, suggested: string, session: string,
 *   window: number | null, usable: number | null, maxInput?: number, own: number | null, handoff?: Handoff | null, side?: Handoff | null,
 *   fold?: { after: number, turns: number, instant?: boolean } | null, loop?: boolean,
 *   fromAgent?: boolean, answeredBefore?: boolean, held?: number | null, small?: boolean }} SwitchAsk
 */

/** The forms a switch's card lists, fullest first. */
const SWITCH_FORMS = ["plain", "fold+2", "fold", "words"];

/**
 * A form a switch's card offers: its name, what it weighs and what it is, the one chosen first, and — past the new
 * side's line — why room is made first.
 * @typedef {{ id: string, label: string, sub: string, recommended: boolean, disabled: boolean, title: string }} SwitchChoice
 */

/** What a switch's card lists: the forms, and the answer shown first. @typedef {{ ways: SwitchChoice[], suggest?: "send" | "compact" }} SwitchOptions */

/**
 * A form a lost session's card offers its new session: as a switch's, with what the request weighs in it (`tokens`,
 * null where the preview did not weigh it) and whether that fits under the line.
 * @typedef {SwitchChoice & { tokens: number | null, fits: boolean }} CarryChoice
 */

/**
 * What a lost session's card lists (the owner's of 11-06: a moved chat's card weighed its copy as Words, 4.5K, and
 * called it "all of Filament's copy"): each form the new session can carry the turns in, fullest first, with what the
 * request weighs in it — the preview's sweep, the history and what rides beside it (`forms[form].whole`) — and, past the
 * line, that room is made first; the fullest that fits marked as the default, else the form the server carries
 * (`ask.carry`, else Whole) — the one Filament takes where no card asks (lib/card-picks.js `carryPick`).
 * @param {any} pv  the session's compose preview @param {Ask} ask
 * @returns {{ ways: CarryChoice[] }}
 */
export function carryChoices(pv, ask) {
  const sweep = ask.forms ?? pv?.forms ?? {};
  const first = carryPick(sweep, ask);
  // Older servers sent only the total for the selected form. Estimate the difference on those alone.
  const base = !ask.forms && ask.carry ? transferTokens(sweep[ask.carry]) : null;
  const shift = base && Number(ask.tokens) > base ? Number(ask.tokens) - base : 0;
  return {
    ways: SWITCH_FORMS.map((id) => {
      const w = transferTokens(sweep[id]);
      const tokens = w == null ? null : w + shift;
      const fits = transferFits(tokens, ask);
      const named = CARRY_WORDS.find((x) => x.id === id);
      const line = named?.line ? named.line.replace(/^./, (c) => c.toUpperCase()) : "";
      return {
        id,
        label: named?.name || id,
        sub: tokens == null ? "" : fits ? `≈${tok(tokens)}` : `≈${tok(tokens)}, ${ask.usable && tokens >= ask.usable ? "past your line" : "too little room for a reply"}`,
        recommended: id === first,
        disabled: false,
        title: [line, fits ? "" : !ask.usable || Number(tokens) < ask.usable ? "Leave room for a reply" : `past the line at ${fmt.n(Number(ask.usable))}: room is made before your message goes`].filter(Boolean).join(" · "),
        tokens,
        fits,
      };
    }),
  };
}

/**
 * What a switch's card lists (HarnessV4_Tasks A7): each form the new session can carry the turns in, fullest first,
 * with what it weighs there — the preview's sweep (`forms[form].tokens`) and the agent's own prompt and tools
 * (`own`) — and, past the new side's line, that room is made before it goes. A form the preview did not weigh is
 * listed without a figure, and so is every form where the new side goes on in its own session (`resumes`): it is handed
 * the turns it missed, which the preview's figures, of the whole copy, do not weigh. Where the model that answered last
 * can write a summary first (`handoff`; the owner's of 11-08), it is listed after the forms, and the side model's
 * (`side`; the owner's of 11-27) after it. Into a model Filament calls (`loop`) there is no form to choose: Send as it
 * is, the copy as composed with what it weighs, the handoffs and the instant fold (`fold`, the owner's of 12-07), with
 * no model call. Chosen first: the way Filament takes where no card asks (lib/card-picks.js `switchPick`), the cheapest
 * first — as it is where the turns weigh within the instant line whole; else a summary from the warm cache of the side
 * that answered last, the instant fold within its line, the side model's summary, the chat's own form
 * (`context.carry`) stepping down to the fullest that fits.
 * @param {any} pv  the session's compose preview @param {SwitchAsk} q
 * @returns {SwitchOptions}
 */
export function switchChoices(pv, q) {
  /** @param {number | null} tokens */
  const transferSize = (tokens) => {
    if (!tokens) return "";
    const size = "≈" + fmt.n(tokens) + " tokens";
    if (transferFits(tokens, q)) return size;
    return q.usable && tokens >= q.usable ? size + ", past the line at " + fmt.n(q.usable) + ": room is made first" : size + ", too little room for a reply";
  };
  if (q.loop) {
    const held = Number(q.held) || 0;
    const fits = transferFits(held, q);
    const size = transferSize(held);
    const first = switchPick(q);
    return {
      ways: [
        {
          id: "send",
          label: "Send as it is",
          sub: [size, q.sealed ? `only the turns since; ${q.sealed}` : q.pointer ? "every turn since the agent compacted its own context, as it stands" : q.compacted ? "the summary, then every turn since, as it stands" : "every turn as it stands"].filter(Boolean).join(" · "),
          recommended: first === "send",
          disabled: false,
          title: fits ? "" : "The copy does not fit under the line, so room is made before the message goes",
        },
        ...(q.handoff ? [handoffChoice(q, first === "handoff")] : []),
        ...(q.side ? [sideChoice(q, first === "side")] : []),
        ...(q.fold ? [foldChoice(q, first === "fold")] : []),
      ],
      suggest: "send",
    };
  }
  const sweep = q.resumes ? {} : pv?.forms || {};
  const rows = SWITCH_FORMS.map((id) => {
    const weighs = transferTokens(sweep[id], q.own);
    return { id, weighs, fits: transferFits(weighs, q) };
  });
  const first = switchPick(q, { forms: sweep });
  return {
    ways: [...rows.map((r) => {
      const named = CARRY_WORDS.find((x) => x.id === r.id);
      const size = transferSize(r.weighs);
      return {
        id: r.id,
        label: named?.name || r.id,
        sub: [size, named?.line || ""].filter(Boolean).join(" · "),
        recommended: r.id === first,
        disabled: false,
        title: r.fits ? "" : "The new session cannot take this form under its line, so the session makes room before the message goes",
      };
    }), ...(q.handoff ? [handoffChoice(q, first === "handoff")] : []), ...(q.side ? [sideChoice(q, first === "side")] : [])],
    suggest: "compact",
  };
}

/**
 * The side a switch's question moves to, as its cards name it: a coding agent by its login's title, as the question
 * names it; a model Filament calls (`loop`) as the pickers name it, where the question names its id.
 * @param {SwitchAsk} q
 */
export const toNamed = (q) => (q.loop ? prettyModel(q.to.name) : q.to.name);

/**
 * Who writes a summary before a switch, as its cards name it: a coding agent in its own session (`self`) by its login's
 * title, a model as the pickers name it, where the question names its id.
 * @param {Handoff} hand
 */
const writerNamed = (hand) => (hand.way === "self" ? hand.by : prettyModel(hand.by));

/**
 * The side model's summary as a switch's card lists it (the owner's of 11-27): `context.compaction.model`, else memory's
 * model, writes Filament's summary of its copy first, and the side switched to starts from it.
 * @param {SwitchAsk} q @param {boolean} first
 * @returns {SwitchChoice}
 */
function sideChoice(q, first) {
  const s = /** @type {Handoff} */ (q.side);
  return {
    id: "side",
    label: `Summary by ${writerNamed(s)} first`,
    sub: `the side model reads Filament's copy · ${toNamed(q)} starts from the summary`,
    recommended: first,
    disabled: false,
    title: `${writerNamed(s)}, the side model, writes Filament's summary of its copy; then the message goes`,
  };
}

/**
 * The instant fold as a switch into Filament's loop lists it (the owner's of 12-07: on the switch's card "the instant
 * fold should be available same as" on the compaction card): Filament folds its copy first, every tool call to one
 * line, with no model call, and the model switched to starts from it.
 * @param {SwitchAsk} q @param {boolean} first
 * @returns {SwitchChoice}
 */
function foldChoice(q, first) {
  const f = /** @type {{ after: number, turns: number }} */ (q.fold);
  return {
    id: "fold",
    label: "Instant fold first",
    sub: `≈${fmt.n(f.after)} tokens after · your words and the answers stay, each tool call one line · no model call`,
    recommended: first,
    disabled: false,
    title: `Filament folds its copy, ${f.turns === 1 ? "1 turn" : `${f.turns} turns`} to your words, one line per tool call and the reply; then the message goes`,
  };
}

/**
 * The handoff as a switch's card lists it (the owner's of 11-08): the model that answered last writes a summary of the
 * chat first — from its cache while it is warm —, and the side switched to starts from it. One whose session holds what
 * the copy's pointer left out (`holds`) writes those turns into it too.
 * @param {SwitchAsk} q @param {boolean} first
 * @returns {SwitchChoice}
 */
function handoffChoice(q, first) {
  const h = /** @type {Handoff} */ (q.handoff);
  const c = h.cache;
  const cache = h.holds ? "the turns only its session holds among them" : c?.state === "warm" ? `from its warm cache, ${spanWords(c.leftMs)} left` : c?.state === "cold" ? "its cache is cold: it reads the chat again" : "";
  return {
    id: "handoff",
    label: `Summary by ${writerNamed(h)} first`,
    sub: [cache, `${toNamed(q)} starts from the summary`].filter(Boolean).join(" · "),
    recommended: first,
    disabled: false,
    title: h.way === "self" ? `${h.by} writes Filament's summary in its own session; then the message goes` : `${writerNamed(h)} writes Filament's summary; then the message goes`,
  };
}

/**
 * A switch's ways with the side model picked on its card for this once (the owner's of 12-07: the card's side model
 * picker, as the compaction card has it): the side summary's row names that model.
 * @param {SwitchChoice[]} ways @param {SwitchAsk} q @param {string | null | undefined} pick
 * @returns {SwitchChoice[]}
 */
export function withSidePick(ways, q, pick) {
  if (!pick) return ways;
  const by = prettyModel(pick);
  return ways.map((o) => (o.id === "side"
    ? { ...o, label: `Summary by ${by} first`, sub: `the side model picked here reads Filament's copy · ${toNamed(q)} starts from the summary`, title: `${by}, the side model picked here, writes Filament's summary of its copy; then the message goes` }
    : o));
}

/**
 * What a switch's card keeps of the person's between its draws: the form chosen and whether the person picked it, the
 * side model picked, the forms' weighing, and Switch and send on its way.
 * @typedef {{ chosen?: string | null, picked?: boolean, model?: string | null, weighing?: Promise<SwitchOptions | null>, going?: Promise<unknown> | true }} SwitchKept
 */

/**
 * The card a switch asks with before its first message (HarnessV4_Tasks A7), apart from its drawing: it holds the
 * question, the forms weighed (`took`) and what the person chose (`pick`, `pickWriter`; `kept`, where it outlives the
 * drawing), and says what the card shows (`face`) and what Switch and send carries (`answers`). Until the forms are
 * weighed, the one chosen is the one the server suggests.
 * @param {Ask} ask @param {SwitchKept} [kept]
 */
export function switchAsked(ask, kept = {}) {
  const q = /** @type {SwitchAsk} */ (ask.switch);
  /** @type {string | null} */
  let chosen = (kept.picked && kept.chosen) || q?.suggested || null;
  /** @type {SwitchChoice[]} */
  let ways = [];
  return {
    lead: q?.loop ? `How ${toNamed(q)} starts` : q?.resumes ? "The turns it missed go as" : "The new session carries the turns as",
    /** Switch and send's words, once the forms are weighed (`weighed`) or none will be, and while they are: the server
     *  suggests Whole on an account switch without weighing it, and only the weighing says whether it fits the new window
     *  (the hunt of 11-09); held, its face says why (the owner's of 11-09: the weighing can take a minute on a long chat,
     *  and a button disabled with no word reads as broken). @param {boolean} weighed */
    act: (weighed) => (weighed
      ? { label: "Switch and send", title: q?.loop ? "Send the message the way chosen" : "Start the new session with the turns in the form chosen, and send the message" }
      : { label: "Weighing…", title: "Waits while each form is weighed for the new session" }),
    /** Who writes a side model's summary: the model picked here, else the chat's side model (the review of 12-07: the
     *  picker read "Choose a model" while a side model stood). */
    writer: () => kept.model || q?.side?.by || "",
    /** The forms weighed: the person's pick stays where it is among them. @param {SwitchOptions} r */
    took(r) {
      ways = r.ways;
      chosen = (kept.picked && ways.some((o) => o.id === kept.chosen) ? kept.chosen : null) || (ways.find((o) => o.recommended) || ways[0])?.id || chosen;
    },
    /** @param {string} id */
    pick(id) {
      chosen = kept.chosen = id;
      kept.picked = true;
    },
    /** A side model picked, for this switch only; whether it moved. @param {string} name */
    pickWriter(name) {
      if (!name || name === kept.model) return false;
      kept.model = name;
      return true;
    },
    /** What Switch and send carries: the form chosen, and the side model picked where it writes the summary; null with
     *  none chosen. */
    answers: () => (chosen ? { form: chosen, sideModel: chosen === "side" ? kept.model ?? null : null } : null),
    /** What the card shows now: the ways, and `writes`, the way the side model picked here writes for. */
    face() {
      const shown = q ? withSidePick(ways, q, kept.model) : ways;
      return { ways: shown.map((o) => ({ ...o, on: o.id === chosen })), writes: shown.find((o) => o.id === "side")?.label ?? null };
    },
  };
}

/**
 * What the way chosen on a switch's card has the message sent with: `room`, the compaction asked for before it goes,
 * past the card then; else past the card at once (`sendAsIs`), or with the form a coding agent's fresh session carries
 * (`carry`). What each way is, is the server's own word where no card asks (lib/card-picks.js `switchWay`). Room is
 * made by the handoff (the owner's of 11-08) — the model that answered the chat's last turn writes its summary first,
 * Filament's by the loop's model from its cache while it is warm, a coding agent's in its own session (`by: "last"`) —;
 * by the side model's summary of Filament's copy (the owner's of 11-27), by the one picked on the card for this once
 * where one was (`sideModel`, the owner's of 12-07); or into Filament's loop by the instant fold, with no model call.
 * @param {string} form @param {SwitchAsk | null | undefined} q @param {string | null} [sideModel]
 * @returns {{ room?: { method?: "summary" | "fold", way?: "self", once?: { writer: "model" | "session", model?: string }, by?: "last" }, sendAsIs?: true, carry?: string }}
 */
export function switchSends(form, q, sideModel = null) {
  const way = switchWay(form, q);
  if ("send" in way) return { sendAsIs: true };
  if ("carry" in way) return { carry: way.carry };
  if (way.room === "fold") return { room: { method: "fold" } };
  if (way.room === "side") return { room: { method: "summary", once: { writer: "model", ...(sideModel ? { model: sideModel } : {}) } } };
  return { room: { ...(q?.handoff?.way === "self" ? { way: "self" } : { method: "summary", once: { writer: "session" } }), by: "last" } };
}

/**
 * One side of a running turn's switch as the server says it (core/switch-kind.js `RunsOn`): the upstream its route
 * lands on, whether that is a coding agent's, the model, and the level, speed, tier and window it runs at; `title`, a
 * coding agent's login by its name ("Claude Code · Work").
 * @typedef {{ upstream: string | null, agent: boolean, agentKey?: string | null, base: string, effort: string | null,
 *   fast: boolean, flex: boolean, codexSpeed?: string, window?: number | null, title?: string }} RunsOnView
 */

/**
 * A change of the chat's model or effort made while its turn runs (the owner's of 12-05: "i should be able to switch
 * models and efforts in a running turn"), as the server says it (GET /sessions/:id/switch, the events feed's `switch`;
 * sessions/service.js `switchView`): `kind` what it is to the turn — `effort`, the same model at another level, speed or
 * tier; `model`, another model on the same engine; `engine`, another engine, provider or account, where the turn ends at
 * its next step and the next starts there —, `changed` its parts, `cache` what it does to the cache, `name` the name the
 * turn sends on it, `to` what it runs on, `problem` why no turn could run on it now, `follows` the person's answer (true:
 * at the turn's next step; false: at its next turn; null: none yet, which is the next turn), `carry` what a move
 * carries, `cannot` why the turn said it could not follow it, `stays` why the turn's engine follows no such change
 * inside a turn, as it said at the turn's start (its next turn runs on it); `goesOn`, an `engine` change the same agent goes on
 * on, in its same `session` or a `fresh` one, so nobody picks what is carried; `asks`, whether a card asks the person
 * (Settings › Experimental › Ask before a handoff, the owner's of 12-07): where none does, Filament answered it as the
 * card recommends, and a line says what the turn does; `waited`, a step it was answered that a write without --now made
 * wait for the next turn (the lead's X2), said, with the step offered again.
 * @typedef {{ id: number, kind: "effort" | "model" | "engine", changed: string[], cache: "keeps" | "rewrites" | "cold",
 *   account: boolean, name: string, to: RunsOnView, problem: string | null, follows: boolean | null, carry: string | null, sideModel?: string | null,
 *   cannot: string | null, stays?: string | null, goesOn?: "session" | "fresh", asks?: boolean, waited?: boolean }} PendingSwitchView
 */

/**
 * A chat's switch as the page keeps it: the server's view — what the running turn runs on (`on`, with the name it
 * sends), the parts of a change of its own model or effort its engine follows inside the turn (`takes`, null where it
 * follows every change) and the change it may follow (`pending`) — and a move to another engine the turn ends for
 * (`move`): `moving` from the step its engine said so, `owed` once the turn ended, `free` once it gave the chat back,
 * `taken` while the turn Filament starts there runs, and `ending` while the page reads how that turn ended; `ended` once
 * the turn's end said it owes the move. What the person sends meanwhile waits for that turn (app.js `movingBetween`).
 * @typedef {{ on: (RunsOnView & { name: string }) | null, takes?: string[] | null, pending: PendingSwitchView | null,
 *   switchFrom?: number | null, move: { name: string, title?: string, carry: string | null, sideModel?: string | null, loop?: boolean, phase: "moving" | "owed" | "free" | "taken" | "ending", ended?: boolean } | null }} SwitchState
 */

/**
 * What a change made while the turn runs weighs (GET /sessions/:id/switch/weights; switch-question.js `SwitchWeights`):
 * `held` what the turn holds on the side it runs on now; `window` and `usable` the side switched to's window and line;
 * `fits`, on the same engine, `held` under that line; `writer` who writes the summary at that line first on Filament's
 * loop; for a move to another engine, `question` what its next turn's start asks (`SwitchAsk`) and `forms` each form a
 * fresh agent session carries, the running turn in it. `running` false: the turn has handed nothing over yet.
 * @typedef {{ id: string, kind: string, cache: string, running: boolean, held: number | null, window: number | null,
 *   usable: number | null, fits: boolean | null, writer: Handoff | null, question: SwitchAsk | null,
 *   forms: Record<string, { tokens: number, fixed: number, whole: number }> | null }} SwitchWeightsView
 */

/**
 * What the running turn does now, for when its next step comes (turn-words.js `liveLineOf`): it waits for the person's
 * answer, a call of its runs, or it thinks.
 * @typedef {"asks" | "acting" | "thinking"} SwitchWaits
 */

/** A level as the card says it: the model's own where the name asks for none. @param {string | null | undefined} e */
const levelSaid = (e) => (e ? /** @type {Record<string, { words: string }>} */ (LEVELS)[e]?.words || e : "the model's default");

/** Where a move goes, by name: a coding agent by its login, since the model may stay the same; else the model. @param {{ name: string, title?: string } | null | undefined} m */
export const movesTo = (m) => m?.title || prettyModel(m?.name);

/**
 * What the person changed while the turn runs, in the card's words (core/switch-kind.js `switchWords`, each side named
 * as a person reads it): "the effort from High to Low", "the model from Claude Opus 5.5 to GLM-5.3", "the account from
 * a to b", "fast mode on", two or more joined.
 * @param {SwitchState["on"]} on @param {PendingSwitchView} p
 */
export function switchedWhat(on, p) {
  const ch = p.changed || [];
  /** @param {unknown} w */
  const windowSaid = (w) => (Number(w) > 0 ? `${fmt.n(Number(w))} tokens` : "the model's standard");
  /** @type {string[]} */
  const parts = [];
  // Each login's models go by its own prefix: another account's name for the same model is no change of the model.
  const sameModel = !!p.account && !!on?.base && prettyModel(on.base) === prettyModel(p.to?.base);
  if ((ch.includes("model") && !sameModel) || ch.includes("agent")) parts.push(`the model from ${prettyModel(on?.name)} to ${prettyModel(p.name)}`);
  else if (ch.includes("upstream")) parts.push(`${p.account ? "the account" : "the provider"} from ${on?.title || on?.upstream || "none"} to ${p.to?.title || p.to?.upstream || "none"}`);
  if (ch.includes("window")) parts.push(`the context window from ${windowSaid(on?.window)} to ${windowSaid(p.to?.window)}`);
  if (ch.includes("effort")) parts.push(`the effort from ${levelSaid(on?.effort)} to ${levelSaid(p.to?.effort)}`);
  if (ch.includes("codexSpeed")) parts.push(`Codex speed from ${codexSpeedName(on?.codexSpeed)} to ${codexSpeedName(p.to?.codexSpeed)}`);
  if (ch.includes("fast")) parts.push(`fast mode ${p.to?.fast ? "on" : "off"}`);
  if (ch.includes("flex")) parts.push(`the flex tier ${p.to?.flex ? "on" : "off"}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] || "the chat's model";
}

/**
 * Each side of the switch as the card names it: a coding agent by its login's title, as a move's question names it where
 * it came; a model as the pickers name it, the model card's way, another account's with its login.
 * @param {SwitchState} sw @param {SwitchWeightsView | null} w
 */
export function switchSides(sw, w) {
  const q = w?.question;
  const p = sw.pending;
  return {
    from: sw.on?.agent && q?.from?.name ? q.from.name : prettyModel(sw.on?.name),
    to: q?.to?.name && !q.loop ? q.to.name : !p ? movesTo(sw.move) : (p.kind === "engine" && !p.goesOn && p.to?.title) || (p.account && p.to?.upstream ? `${prettyModel(p.name)} on ${p.to.title || p.to.upstream}` : prettyModel(p.name)),
  };
}

/**
 * What the model and effort pickers say of a change picked while a turn runs in the chat (the owner's of 12-05: "i
 * should be able to switch models and efforts in a running turn"): the chip names the chat's setting, which a pick moves
 * at once; this line, when the change reaches the turn — at the next step once the person chose it, else from the next
 * turn (the turn goes on as it runs, and the card still offers the step where it could take it). Null with no change
 * made (the owner's of 12-19: "no need to show this line": the card over the box asks once one is), no turn running,
 * or nothing said yet of what it runs on.
 * @param {{ runs: string | null, sw: SwitchState | null }} o  `runs` the model the turn runs on, as Filament names it
 *   (app.js `runningModelOf`); `sw` the chat's switch as the page keeps it
 * @returns {string | null}
 */
export function switchRunsLine({ runs, sw }) {
  const p = sw?.pending;
  if (!p || !(runs || sw?.on?.name)) return null;
  const what = switchedWhat(sw?.on || null, p);
  const blocked = !!(p.stays || p.cannot || p.problem);
  if (p.follows === true && !blocked) return `You changed ${what}: it applies at this turn's next step.`;
  const later = `You changed ${what}: it applies from the next turn.`;
  return p.follows == null && !blocked ? `${later} The card over the box can move it sooner.` : later;
}

/**
 * The two answers to a change made while the turn runs: at its next step, recommended where a turn could run on the
 * change now and refused where none could; or from its next turn. Each says what it does; the step what it costs where
 * the weighing came: an effort's cache kept or written once more, another model reading the turn with nothing of it
 * cached and, past that model's line, who makes room first; another engine, the turn ending there for the next to start.
 * @param {SwitchState} sw @param {SwitchWeightsView | null} w
 * @returns {{ id: "step" | "next", label: string, line: string, recommended: boolean, disabled: boolean }[]}
 */
export function whenChoices(sw, w) {
  const p = /** @type {PendingSwitchView} */ (sw.pending);
  const { from, to } = switchSides(sw, w);
  const held = w?.running && Number(w.held) > 0 ? `≈${tok(Number(w.held))}` : "";
  const past = w?.fits === false && Number(w.usable) > 0 ? `It is past ${to}'s line at ${tok(Number(w.usable))}: ${w.writer ? `${writerNamed(w.writer)} writes a summary first.` : "room is made first."}` : "";
  const step = p.problem
    ? `No turn could run on ${to} now: ${p.problem}.`
    : p.kind === "effort"
      ? `The turn goes on with it from its next step, ${p.cache === "keeps" ? "its cache kept" : `its cache written once more${held ? ` (${held})` : ""}`}.`
      : p.kind === "model"
        ? [`${to} takes the turn from its next step${sw.on?.agent ? ", in the same session" : ""}, reading it${held ? ` (${held})` : ""}: nothing of it is cached there yet.`, past].filter(Boolean).join(" ")
        : p.goesOn ? `The turn ends at its next step, and the next turn goes on from there on the change, in ${p.goesOn === "fresh" ? "a fresh session that reads the chat from Filament's copy" : "the same session"}.`
        : `The turn ends at its next step, and ${to} starts the next turn from there, carrying the chat as chosen below.`;
  const next = p.kind === "engine" && !p.goesOn ? `This turn finishes on ${from}, and your next message asks how ${to} starts.` : "This turn finishes as it runs now, and your next message runs on the change.";
  return [
    { id: "step", label: "At its next step", line: step, recommended: !p.problem, disabled: !!p.problem },
    { id: "next", label: "From its next turn", line: next, recommended: false, disabled: false },
  ];
}

/**
 * What a move to another engine can carry, as the switch's card between turns lists it (A7, `switchChoices`), weighed
 * with the running turn in it: into a coding agent each form its fresh session carries the chat in and a summary written
 * first, into Filament's loop the copy as it stands or a summary first. Null until the weighing came, or where it says
 * no question.
 * @param {SwitchWeightsView | null} w
 * @returns {SwitchOptions | null}
 */
export function moveChoices(w) {
  return w?.question ? switchChoices({ forms: w.forms || {} }, w.question) : null;
}

/**
 * When the turn's next step comes, from what it does now: once the person answered what it asks, once the call running
 * now ended, or once its next call ends; and what a turn that ends before it leaves the change to.
 * @param {SwitchWaits | null} now @param {PendingSwitchView["kind"]} kind @param {string} to
 */
export function switchWaitsWords(now, kind, to) {
  const when = now === "asks" ? "once you answer what it asks" : now === "acting" ? "once the call running now ends" : "once its next call ends";
  return `Its next step comes ${when}. If the turn finishes first, a message held for the switch starts the next turn. Without one, ${kind === "engine" ? `your next message asks how ${to} starts` : "your next message runs on the change"}.`;
}

/**
 * A carry as the card names it once chosen: a form by its name, a summary by who writes it (the side model picked on
 * the card, `sideModel`, where one was), the copy as it stands, or into Filament's loop (`loop`) the copy folded first.
 * @param {string | null} carry @param {SwitchWeightsView | null} w @param {{ sideModel?: string | null, loop?: boolean }} [o]
 */
const carrySaid = (carry, w, { sideModel = null, loop = false } = {}) => {
  if (!carry) return "";
  if (carry === "send") return "the chat as it stands";
  if (carry === "fold" && loop) return "the chat folded first, with no model call";
  if (carry === "handoff") return w?.question?.handoff ? `a summary by ${writerNamed(w.question.handoff)}` : "a summary by the model that answered last";
  if (carry === "side") return sideModel ? `a summary by ${prettyModel(sideModel)}` : w?.question?.side ? `a summary by ${writerNamed(w.question.side)}` : "a summary by the side model";
  return CARRY_WORDS.find((x) => x.id === carry)?.name || carry;
};

/**
 * What the card keeps between its draws for the change it asks about: the answer picked, the carry and the side model
 * picked for a summary by the side model, whether the person picked them, an answer on its way, and whether a turn's
 * answered card was opened to change the answer.
 * @typedef {{ when?: "step" | "next", carry?: string | null, model?: string | null, picked?: boolean, carryPicked?: boolean, going?: Promise<unknown>, open?: boolean }} SwitchNowKept
 */

/** What a switch while the turn runs is, to a reader of the screen. */
const WHILE = "Switch while the turn runs";

/** A button of the card's answered faces. @typedef {"change" | "again" | "instead" | "stepAgain"} SwitchNowWay */

/** A reason as it stands inside a sentence. @param {string} s */
const unstopped = (s) => s.replace(/\.$/, "");

/**
 * A change of the model or effort made while the turn runs that no card asks about (`asks` false, the owner's of 12-07:
 * "it should be automatic and seamless"), in one line: what the turn does with it, as Filament answered it — at its next
 * step, a move there carrying what is picked as its next turn starts; or at its next turn, with why.
 * @param {SwitchState} sw @param {PendingSwitchView} p
 */
function switchNowWords(sw, p) {
  const { to } = switchSides(sw, null);
  const what = switchedWhat(sw.on, p);
  if (p.follows === true) return p.kind === "engine" && !p.goesOn ? `Moving to ${to} at its next step` : `Switching ${what} at its next step`;
  const why = p.problem ? `this turn cannot run on ${to} (${unstopped(p.problem)})` : p.cannot ? `this turn could not switch (${unstopped(p.cannot)})` : p.stays ? unstopped(p.stays)
    : p.waited ? `the ${p.kind === "engine" && !p.goesOn ? "move" : "switch"} at its next step answered before waits for that turn too` : "";
  return `${what.replace(/^./, (c) => c.toUpperCase())} at the next turn${why ? `: ${why}` : ""}`;
}

/**
 * A chat's switch while its turn runs (the owner's of 12-05: "i should be able to switch models and efforts in a running
 * turn"), apart from its drawing. Null while nothing waits; `line` alone where nothing is asked: a message going on
 * after the switch, or a change no card asks about. Else what the card shows (`face`) and what its answers send. Asked: what changed, and the two answers — At its next step (recommended) or From its next turn —
 * with what each does and, on the step, what it costs (`whenChoices`); for a move to another engine the forms the next
 * turn carries the chat in, weighed with the running turn in them (`moveChoices`), its act held until they are; when the
 * next step comes (`switchWaitsWords`); and the one act. An unanswered change waits for the next turn, as From its next
 * turn does. Answered, it says what will happen, with the way to change the answer; a turn that could not follow it says
 * why, with Try again; one whose engine follows no such change inside a turn (`stays`) says so, asking nothing; a move
 * under way says where the chat goes, and that what is sent meanwhile waits for its turn.
 * @param {SwitchState} sw @param {SwitchNowKept} [kept] @param {{ told?: boolean }} [o]  `told`: the turn that goes on is on
 *   the screen, and its own first row says who took over (turn-words.js), so nothing more stands under its work
 */
export function switchNow(sw, kept = {}, { told = false } = {}) {
  const p = sw.pending;
  const move = sw.move && sw.move.phase !== "taken" && sw.move.phase !== "ending" ? sw.move : null;
  if (!move && !p) {
    if (told || !sw.switchFrom || !(sw.on || sw.move?.phase === "taken")) return null;
    return { line: `${movesTo(sw.on || sw.move)} is taking over your message from turn ${sw.switchFrom}.`, label: "", card: null };
  }
  if (!move && p && p.asks === false) return { line: switchNowWords(sw, p), label: WHILE, card: null };
  const engine = p?.kind === "engine" && !p.goesOn;
  /** Whether the card asks now: an unanswered change, or an answered one opened to change. */
  const asking = () => !!p && !move && (p.follows == null || !!kept.open) && !p.cannot && !p.stays;
  /** The answer chosen on the asked face: the person's pick, else the step where a turn could run on it. */
  const when = () => (kept.picked && kept.when ? kept.when : p?.problem ? "next" : "step");
  /** The carry chosen: the person's pick, else the recommended one, once the weighing came. @param {SwitchWeightsView | null} w */
  const carry = (w) => {
    const ways = moveChoices(w)?.ways || [];
    if (kept.carryPicked && ways.some((o) => o.id === kept.carry)) return kept.carry ?? null;
    return (ways.find((o) => o.recommended) || ways[0])?.id || null;
  };
  /** Whether an answer of the step carries the chat to another engine. */
  const moves = () => engine && when() === "step";
  const card = {
    /** Whether the weighing says something here: what the step costs, and on a move each form the next turn carries. A
     *  change the turn cannot follow costs nothing now. */
    weighs: !!p && !move && !p.stays,
    /** Whether an answer waits for the weighing (`weighed`, it came or none will). @param {boolean} weighed */
    held: (weighed) => !weighed && moves(),
    /** @param {"step" | "next"} id */
    pick(id) {
      kept.when = id;
      kept.picked = true;
    },
    /** @param {string} id */
    pickCarry(id) {
      kept.carry = id;
      kept.carryPicked = true;
    },
    /** A side model picked, for this once; whether it moved. @param {string} name */
    pickWriter(name) {
      if (!name || name === kept.model) return false;
      kept.model = name;
      return true;
    },
    /** Answer again: the face that asks opens on the answer that stands, its carry and the side model it named (the
     *  review of 12-07: answered from a shell or another page, Change and Try again sent the chat's side model in place
     *  of the one named). */
    reopen() {
      if (!kept.carryPicked && p?.carry) Object.assign(kept, { carry: p.carry, carryPicked: true });
      if (!kept.model && p?.sideModel) kept.model = p.sideModel;
      kept.open = true;
    },
    /** What the act answers: when, the form a move carries, and who writes a side summary (the model picked here).
     *  @param {SwitchWeightsView | null} w */
    answers(w) {
      const form = moves() ? carry(w) : null;
      return { when: when(), carry: form, sideModel: form === "side" ? kept.model ?? null : null };
    },
    /** What the step answered before answers once more (Try again, and one that a write without --now made wait, the
     *  lead's X2): its own carry and side model. @returns {{ when: "step", carry: string | null, sideModel: string | null }} */
    before: () => ({ when: "step", carry: p?.carry ?? null, sideModel: p?.carry === "side" ? p.sideModel ?? null : null }),
    /** The buttons of the answered faces, by what each does; `face` says which stand. */
    ways: {
      change: { label: "Change", title: "Answer again" },
      again: { label: "Try at its next step again", title: "The turn weighs it again at its next step: what kept it may be gone" },
      instead: { label: "Wait for its next turn", title: "This turn finishes as it runs now; its next turn runs on the change" },
      stepAgain: { label: engine ? "Move at its next step" : "Switch at its next step", title: "As answered before: the turn follows the change at its next step" },
    },
    /** When the next step comes, where the card says it: read again as the turn goes. @param {SwitchWeightsView | null} w
     *  @param {SwitchWaits | null} now */
    waits: (w, now) => (p && !move && !p.problem && !p.cannot && !p.stays && (asking() ? when() === "step" : p.follows === true) ? switchWaitsWords(now, p.goesOn ? "model" : p.kind, switchSides(sw, w).to) : null),
    /** What the card shows now. @param {SwitchWeightsView | null} w */
    face(w) {
      const { from, to } = switchSides(sw, w);
      const what = p ? switchedWhat(sw.on, p) : "";
      // Into Filament's loop, where a fold is the copy folded first, not a form a coding agent's session carries.
      const loop = move ? !!move.loop : w?.question ? !!w.question.loop : !!p && !p.to?.agent;
      /** @param {string | null} form @param {string | null} [sideModel] */
      const carrying = (form, sideModel) => (form ? `, carrying ${carrySaid(form, w, { sideModel, loop })}` : "");
      const facts = w?.running && Number(w.held) > 0 ? [`This turn holds ≈${tok(Number(w.held))}`] : [];
      if (!move && w && Number(w.usable) > 0 && Number(w.window) > 0 && !engine) facts.push(`${to}: its line at ${tok(Number(w.usable))} of ${tok(Number(w.window))}`);
      /** The card with these words, its asked parts absent and none of its buttons standing. @param {string} title
       *  @param {string} words @param {SwitchNowWay[]} [acts] */
      const says = (title, words, acts = []) => ({
        title,
        words,
        facts,
        acts,
        /** The two answers, the one chosen `on`. */
        ways: /** @type {(ReturnType<typeof whenChoices>[number] & { on: boolean })[] | null} */ (null),
        /** What a move carries: null where the step moves to no other engine, `ways` null until they are weighed. */
        carry: /** @type {{ lead: string, ways: (SwitchChoice & { on: boolean })[] | null, writes: string | null, writer: string } | null} */ (null),
        act: /** @type {{ label: string, title: string } | null} */ (null),
      });
      if (move) {
        return says(`Moving to ${to}`, sw.switchFrom && move.phase !== "moving"
          ? `Filament is preparing your message from turn ${sw.switchFrom} and its attachments for ${to}. New messages wait for that reply.`
          : move.phase === "moving"
            ? `This turn ends at this step, and Filament starts the next turn on ${to}${carrying(move.carry, move.sideModel)}.`
            : `This turn ended where you moved the chat. Filament starts the next turn on ${to}${move.carry === "handoff" || move.carry === "side" ? " once its summary is written" : move.carry === "fold" && loop ? " once its copy is folded" : ""}: what you send now waits for that turn.`);
      }
      if (!p) return says("", "");
      if (p.stays) return says("It switches at the next turn", `You changed ${what}. ${unstopped(p.stays)}: your next message runs on it.`);
      if (p.cannot) return says("It switches at the next turn", `This turn could not switch to ${to}: ${unstopped(p.cannot)}. Your next message runs on it.`, ["again"]);
      if (asking()) {
        const step = when() === "step";
        const opts = moves() ? moveChoices(w) : null;
        const pick = carry(w);
        const listed = opts && w?.question ? withSidePick(opts.ways, w.question, kept.model) : opts?.ways || null;
        return {
          ...says("Switch now, or from the next turn?", `You changed ${what} while this turn runs on ${from}.`),
          ways: whenChoices(sw, w).map((o) => ({ ...o, on: o.id === when() })),
          carry: moves()
            ? {
                lead: w?.question?.loop ? `How ${to} starts` : w?.question?.resumes ? "The turns it missed go as" : `${to}'s new session carries the chat as`,
                ways: listed && listed.map((o) => ({ ...o, on: o.id === pick })),
                writes: listed?.find((o) => o.id === "side")?.label ?? null,
                // The picker names who writes: the model picked, else the chat's side model, once the weighing names it.
                writer: kept.model || w?.question?.side?.by || "",
              }
            : null,
          act: !step
            ? { label: "From its next turn", title: "This turn finishes as it runs now; its next turn runs on the change" }
            : engine
              ? { label: "Move at its next step", title: "The turn ends at its next step, and the next starts there carrying the form chosen" }
              : { label: "Switch at its next step", title: "The turn takes the change at its next step" },
        };
      }
      if (p.follows === true) {
        return says(engine ? `Moving to ${to} at its next step` : "Switching at its next step", engine
          ? `This turn ends at its next step, and Filament starts the next turn on ${to}${carrying(p.carry, p.sideModel)}.`
          : `You changed ${what}: the turn follows from its next step.`, ["instead", "change"]);
      }
      return says("From its next turn", p.waited
        ? `You changed ${what} for the next turn, so the ${engine ? "move" : "switch"} at its next step answered before waits for that turn too. This turn finishes as it runs now.`
        : `You changed ${what}. This turn finishes as it runs now, and your next message runs on the change.`, p.waited ? ["stepAgain", "change"] : ["change"]);
    },
  };
  return { line: null, label: WHILE, card };
}
