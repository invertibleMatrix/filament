// @ts-check
// A turn's facts under its reply: the model, the window, the tokens and the price, how long, and what came of it.
import { numberEn } from "../../../lib/format.js";
import { prettyModel, codexSpeedReport } from "../families.js";
import { cacheSaid } from "../../../lib/cache-facts.js";
import { costWords, listDiffers } from "../../../lib/cost.js";

/**
 * What Filament says under a finished turn — one thing at most: its own answer to a command, or the note the turn
 * carries. Memory's note is not among them: it sits above the reply, beside whichever of these is drawn below it.
 * @param {any} turn
 * @returns {{ kind: "command" } | { kind: "note", text: string, warn?: boolean } | null}  `warn`: a note the person
 *   must not miss, drawn in the warning's colour
 */
export function shimLineOf(turn) {
  if (turn?.command) return { kind: "command" };
  if (turn?.shimNote) return { kind: "note", text: String(turn.shimNote) };
  // Another model than the chat's answered (`facts.otherModel`): the words, on the turn that said them.
  const said = turn?.facts?.otherModel?.said;
  if (said) return { kind: "note", text: String(said), warn: true };
  return null;
}

/**
 * A knob's source as the menus speak it (D6): the layer its value sits in, as the server says it (guardrail 14).
 * @param {string} path @param {any} settings  the session view's settings ({ sources })
 * @returns {string} a layer name
 */
export function sourceOfKnob(path, settings) {
  return String(settings?.sources?.[path] || "default");
}

/** The upstream a turn of Filament's own loop names (app/agent/turn.js): its rounds name the models. */
const LOOP_UPSTREAM = "agent-loop";

/**
 * A turn's facts as the footer's one quiet line (HarnessV3-Facade D3): up to nine segments, each only when the
 * turn has it — model · the models it ran on · sent (with the cache hit) · cost · time · memory · fold saving ·
 * window fit · stop reason —
 * then the warnings (a cut reply, a failover, an error). Pure: one function turns facts into segments, the footer
 * draws the result, nothing else formats facts. Every segment carries its tooltip with the figure in full.
 * @param {any} facts  the turn's meta.facts (D2), or null
 * @returns {{ id: string, text: string, title: string, tone: string }[]}
 */
export function factsLine(facts) {
  if (!facts || typeof facts !== "object") return [];
  /** @type {{ id: string, text: string, title: string, tone?: string }[]} */
  const out = [];
  const n = (x) => numberEn(Number(x) || 0);
  // The models the turn's tokens were counted on, where its coding agent said them (HarnessV4_Tasks C13): `model` is
  // the one the turn asked for, or the one a switch the person made while it ran moved it to (the owner's of 12-05).
  // More than one is said beside it, and each is named in a row of the details card.
  const counted = Array.isArray(facts.models) ? facts.models.filter((/** @type {any} */ m) => m?.model) : [];
  const ranOn = counted.map((/** @type {any} */ m) => `${m.model} (${n(m.output)} out)`).join(", ");
  // A turn of Filament's loop lists the models its own rounds ran on (core/turn-facts.js): one is the model it names,
  // more where the chat's model was switched while it ran (the owner's of 12-05).
  const loop = facts.upstream === LOOP_UPSTREAM;
  // Named as the box names it ("Claude Opus 5.5"), the id it was asked by in the title (the Designer's review of 10-24:
  // one name per thing).
  const countedOn = loop
    ? counted.length > 1
      ? ` — its rounds ran on ${counted.length} models: ${ranOn}`
      : ""
    : counted.length
      ? ` — its agent counted the turn's tokens on ${counted.length === 1 ? ranOn : `${counted.length} models: ${ranOn}`}`
      : "";
  // Another model than the chat's answered (`facts.otherModel`, the server's word): the one that answered named
  // first, the chosen one beside it, as a warning — on every such turn, whether or not its words were said under it.
  const other = facts.otherModel?.answered && facts.otherModel?.chosen ? facts.otherModel : null;
  if (other)
    out.push({
      id: "model",
      text: `answered by ${prettyModel(other.answered) || other.answered}${counted.length > 1 ? ` +${counted.length - 1}` : ""} · chosen ${prettyModel(other.chosen) || other.chosen}`,
      tone: "warn",
      title: `this reply came from ${other.answered}${facts.upstream ? ` on ${facts.upstream}` : ""}, not ${other.chosen}, the model this chat names${countedOn}`,
    });
  else if (facts.model) {
    // A turn that failed before anything answered it was only asked of its model: a coding agent's names the model that
    // answered (`agentModel`), whatever helper of its own counted tokens; a provider's wrote something.
    const unanswered = !!facts.error && !facts.agentModel && (facts.agentSession != null || !(Number(facts.tokens?.output) > 0));
    out.push({
      id: "model",
      text: `${prettyModel(facts.model) || facts.model}${counted.length > 1 ? ` +${counted.length - 1}` : ""}`,
      title: `${unanswered ? "asked of" : "answered by"} ${facts.model}${facts.upstream ? ` on ${facts.upstream}` : ""}${countedOn}`,
    });
  }
  const speed = codexSpeedReport(facts.codexSpeed);
  if (speed) out.push({ id: "codexSpeed", ...speed });
  if (counted.length > 1)
    out.push({
      id: "models",
      text: counted.map((/** @type {any} */ m) => `${prettyModel(m.model) || m.model} ${n(m.output)} out`).join(" · "),
      title: loop
        ? `the models this turn's rounds ran on, most written first: ${ranOn}. More than one: the chat's model was switched while the turn ran, or a backup took a round over`
        : `the models this turn's tokens were counted on, as its coding agent said them, most written first: ${ranOn}. More than one: the chat's model was switched while the turn ran, or the agent's own doing, an agent of its own on another model or a retry on another model when the session's declined the request`,
    });
  const t = facts.tokens || {};
  if (t.input != null && (Number(t.input) || Number(t.cacheRead) || Number(t.cacheWrite))) {
    // "Sent" is the prompt as the provider counted it (input + cache read + cache write), `held`, set when the turn's
    // own request lands; until then its rounds' input stands in. What it read from the cache and wrote to it is said
    // where the turn's usage said them (lib/cache-facts.js): a turn that gave no cache numbers says what went out.
    const held = Number(facts.held) || Number(t.input) || 0;
    const said = cacheSaid(t);
    const hit = held && said ? Math.round((100 * (Number(t.cacheRead) || 0)) / held) : 0;
    out.push({
      id: "sent",
      text: `sent ${n(held)}${hit ? ` (cache ${hit}%)` : ""}`,
      title: said
        ? `${n(held)} tokens went out, the prompt as the provider counted it; ${n(t.cacheRead)} read from its cache, ${n(t.cacheWrite)} written to it (${n(t.input)} fresh)`
        : `${n(held)} tokens went out; this turn's usage gave no cache numbers`,
    });
  }
  // What the turn paid, and beside it what the same tokens cost at list price when the two part (Providers P4: a
  // plan pays $0; a provider may state its own charge).
  const paid = facts.costUsd == null ? null : Number(facts.costUsd);
  const list = facts.listUsd == null ? null : Number(facts.listUsd);
  if (paid != null || list != null) {
    const short = (/** @type {number} */ v) => `$${v < 0.01 && v > 0 ? v.toFixed(4) : v.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}`;
    const w = costWords(paid, list, { usd: short });
    out.push({ id: "cost", text: w.text, title: listDiffers(paid, list) ? `${costWords(paid, list).title} — the whole turn, summed over the calls that billed` : `$${Number(paid).toFixed(4)} for the whole turn, summed over the calls that billed` });
  }
  if (facts.startedAt && facts.endedAt && facts.endedAt >= facts.startedAt) {
    const s = Math.max(1, Math.round((facts.endedAt - facts.startedAt) / 1000));
    out.push({ id: "time", text: s < 90 ? `${s} s` : `${Math.round((s / 60) * 10) / 10} min`, title: `the turn took ${s} s (first own request's start to the last call's finish)` });
  }
  if (facts.memory && (facts.memory.injected || facts.memory.tokens))
    out.push({ id: "memory", text: `memory ${facts.memory.injected}`, title: `${facts.memory.injected} item${facts.memory.injected === 1 ? "" : "s"} put into this turn (~${n(facts.memory.tokens)} tok${facts.memory.briefing ? `, briefing included` : ""})${facts.memory.recalls ? `; ${facts.memory.recalls} recall${facts.memory.recalls === 1 ? "" : "s"} through the memory tools` : ""}` });
  // What the turn's request held back of earlier turns: the turns a fold left folded, and the tokens a fold or a result
  // policy kept off it. Turns sent whole with their results say nothing.
  if (facts.view && (facts.view.foldedTurns || facts.view.savedTokens)) {
    const folded = Number(facts.view.foldedTurns) || 0;
    const saved = Number(facts.view.savedTokens) || 0;
    out.push({ id: "view", text: `${folded ? `${folded} folded` : "held back"}${saved ? ` −${n(saved)}` : ""}`, title: `${folded ? `${folded} earlier turn${folded === 1 ? "" : "s"} sent folded` : "earlier turns sent whole"}: ${saved ? `${n(saved)} tokens of old material held back from the request` : "nothing held back"}` });
  }
  if (facts.context && facts.context.verdict) {
    const verdict = String(facts.context.verdict);
    // A window nobody knows is a fact about the model, not a warning about the turn.
    if (verdict === "unknown")
      out.push({ id: "fit", text: "window unknown", title: "the request was not measured against a window — this model's window is unknown (a contextTokens entry in the upstream's pricing sets it)" });
    // Said in words (`verdictWords`), never the server's one word: a turn that ended past its line read "edge".
    else out.push({ id: "fit", text: FIT_WORDS[verdict] || verdict, tone: verdict === "fits" ? "" : "warn", title: `the turn's request ${verdict === "fits" || verdict === "tight" ? "" : "was "}${verdictWords(verdict, facts.context.usable).replace(/^was /, "")} — window ${n(facts.context.window)}, ${windowSourceWords(facts.context.source)}` });
  }
  if (facts.stopReason) out.push({ id: "stop", text: String(facts.stopReason), title: `the reply ended with ${facts.stopReason}` });
  // The warnings, after the facts.
  if (/^(max_tokens|length|max_output_tokens|incomplete)$/.test(String(facts.stopReason || "")))
    out.push({ id: "cut", text: "✂ cut at the output limit", tone: "warn", title: "the reply stopped at the model's output cap" });
  if ((Number(facts.failovers) || 0) > 0)
    out.push({ id: "failover", text: `↻ served after ${facts.failovers} failover${facts.failovers === 1 ? "" : "s"}`, tone: "warn", title: `upstream failover${facts.failovers === 1 ? "" : "s"} happened before the reply` });
  // A turn whose newest request answered after one that failed — a Retry, or Continue on another account (AC3's
  // drive D7) — warns as a failover does; one whose newest request failed (`error`) is an error.
  const errors = Number(facts.errors) || 0;
  if (errors > 0)
    out.push(facts.error
      ? { id: "errors", text: "an error occurred in this turn", tone: "err", title: `${errors} of the turn's requests ended in an error` }
      : { id: "errors", text: `↻ answered after ${errors === 1 ? "a failed request" : `${errors} failed requests`}`, tone: "warn", title: `${errors} of the turn's requests ended in an error before one answered` });
  return out.map((s) => ({ id: s.id, text: s.text, title: s.title, tone: s.tone || "" }));
}

/** The details card's name for each of factsLine's segments, by id. */
export const FACT_LABELS = Object.freeze({
  model: "Model", codexSpeed: "Codex speed", models: "Ran on", sent: "Sent", cost: "Cost", time: "Time", memory: "Memory", view: "History",
  fit: "Window", stop: "Ended with", cut: "Reply", failover: "Upstream", errors: "Errors",
});

/**
 * Where the footer draws each segment: `meta` is the short facts beside the hover actions (model, cost, time),
 * `warn` is every toned segment — shown whether or not the pointer is on the turn — and the details card lists all.
 * @param {{ id: string, text: string, title: string, tone: string }[]} segments
 */
export function footerFacts(segments) {
  const META = ["model", "cost", "time"];
  return {
    meta: segments.filter((s) => !s.tone && META.includes(s.id)),
    warn: segments.filter((s) => !!s.tone),
  };
}

/**
 * Where a window's number came from, in words (HarnessV3 Step 4 D6) — the run card, the Context widget and the
 * facts line all say it this way: its upstream's model card, the provider's own model listing, Filament's shipped
 * estimates, the coding agent itself (HarnessV3-ACP AC3-5), or nobody.
 * @param {string | null | undefined} source  `rec.context.source`: operator · endpoint · builtin · session · agent · null
 */
export function windowSourceWords(source) {
  if (source === "agent") return "as the agent named it";
  if (source === "operator") return "from its upstream's model card";
  if (source === "endpoint") return "from the provider's model list";
  if (source === "builtin") return "Filament's built-in estimate";
  if (source === "session") return "the window this session chose";
  return "unknown for this model";
}

/** A window in the Context card's short form: 200K, 1M, 1.5M. @param {number} n */
const shortWindow = (n) => (n >= 1_000_000 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M` : `${Math.round(n / 1000)}K`);

/**
 * A coding agent that runs a model in a window of its own other than the one said for it here (the owner's of 11-10:
 * Fable 5.2 tuned to 1M, the picker said 1M, while Claude Code ran it in 200K — its own count, which the Context card
 * drew — and nothing said why): the words for it, the Context card's and the models list's alike; null where they
 * agree, or the agent named none. `add`: the name that runs it in the window said, as the server gives it (routing's
 * `oneMToAdd`: the list's `agent_window_add`, a session's window answer's `add`).
 * @param {{ who: string, model: string, runs: number | null | undefined, set: number | null | undefined, add?: string | null }} o
 * @returns {string | null}
 */
export function agentWindowWords({ who, model, runs, set, add = null }) {
  const r = Number(runs) || 0;
  const s = Number(set) || 0;
  if (r < 1000 || s < 1000 || r === s) return null;
  return `${who} runs ${model} in ${shortWindow(r)}, its own count: the ${shortWindow(s)} said for it here doesn't reach ${who}.${add ? ` Add ${add} by name on its card to run it in ${shortWindow(s)}.` : ""}`;
}

/** The verdict as the turn's footer says it, in the few words a warning under a reply has room for. */
const FIT_WORDS = Object.freeze(/** @type {Record<string, string>} */ ({ fits: "fits", tight: "near the compaction line", edge: "past the compaction line", over: "over the window" }));

/**
 * A request's window verdict in words (`fitVerdict`'s one word, the server's): fits · near the compaction line ·
 * past the compaction line · over the window, with the line (or the native lane's reserve) when it is known.
 * @param {string} verdict @param {number | null} [usable]
 */
export function verdictWords(verdict, usable = null) {
  const edge = Number(usable) > 0 ? ` (compacts at ${numberEn(Number(usable))})` : "";
  if (verdict === "fits") return `fits${edge}`;
  if (verdict === "tight") return `fits, near the compaction line${edge}`;
  if (verdict === "edge") return `past the compaction line${edge}`;
  if (verdict === "over") return "was over the window itself";
  return "was not measured against a window";
}

/**
 * A wait on the developer, in the loop's own words: their paused launch, their answer. Its start alone: a sub-agent's
 * name that holds the word, in the words of a wait on it, is no such wait.
 */
export const DEVELOPERS_WAIT = /^the developer's\b/;

/**
 * What a live agent turn is doing, from the loop's newest `turn-state` event (Step 4 D6): planning is thinking,
 * acting is running its tool calls (or a hook), observing is reading the results, waiting is holding for sub-agents
 * (the developer's paused launch, or its own background ones before the turn may end) — or, carrying `retry`, for a
 * provider busy for a moment, said in the loop's own words: "kimi-cn is overloaded — trying again in 8 s (try 3 of
 * 10)" (HarnessV3-AtHome AH-F4); carrying `queue`, for a slot at its provider, in the dispatch's: "waiting for a slot:
 * k3 runs 1 call at a time at kimi-cn (…), held by a sub-agent's compaction fork (…)" (AH-F5). "" for anything else.
 * A coding agent's prompt that went out says so in its run's words ("sent — Claude is working"), and its thinking
 * before any words what it has thought so far ("thinking · about 2,400 tokens", HarnessV3-FailurePoints §5.1 item 2).
 * @param {{ to?: string, why?: string, retry?: any, queue?: any, tokens?: number } | null | undefined} e
 */
export function turnStateWords(e) {
  const why = String(e?.why || "");
  if (e?.to === "sent") return why;
  if (e?.to === "planning") return e.tokens ? `thinking · about ${numberEn(Number(e.tokens))} tokens` : "thinking";
  if (e?.to === "observing") return "reading results";
  if (e?.to === "waiting" && (e.retry || e.queue)) return why;
  if (e?.to === "waiting") return DEVELOPERS_WAIT.test(why) ? "waiting for your agent" : "waiting for its agents";
  if (e?.to === "acting") {
    const m = /^(\d+) tool call/.exec(why);
    if (m) return `running ${m[1]} tool call${m[1] === "1" ? "" : "s"}`;
    return /hook/.test(why) ? "running a hook" : "running tools";
  }
  return "";
}
