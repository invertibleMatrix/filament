// @ts-check
// A compaction in words: what it was, what it made room for and cost, under way, undone, and the ways offered.
import { fmt } from "../../../lib/format.js";
import { listDiffers } from "../../../lib/cost.js";
import { formatWorkedFor } from "../labels.js";

/**
 * `/compaction` typed in the chat's own box (the owner's words of 10-18: "make a command to summon the compaction card
 * if i need to so that i don't have to wait for it to show up itself"): the message that follows the word, for the
 * card to send once room is made — "" where none does — or null where the text is no `/compaction`. `/compact` is the
 * agent's own, and compacts at once.
 * @param {string} text
 */
export function compactionCardOf(text) {
  const m = /^\/compaction(?:\s+([\s\S]*))?$/i.exec(String(text || "").trim());
  return m ? String(m[1] || "").trim() : null;
}

/**
 * `/steer-fork <message>` (the owner's of 11-05): the message, weighed aside by a fork of the running turn before it
 * reaches the agent, as the ⌄ menu's Weigh aside first sends it — "" for the word alone, null where the text is no
 * `/steer-fork`.
 * @param {string} text
 */
export function steerForkOf(text) {
  const m = /^\/steer-fork(?:\s+([\s\S]*))?$/i.exec(String(text || "").trim());
  return m ? String(m[1] || "").trim() : null;
}
/** `/steer-fork` with nothing after it: what to type. */
export const STEER_FORK_USAGE = "/steer-fork needs your message after it: /steer-fork <message>. A fork of your agent's running turn weighs it first, while the agent works on";
/**
 * Why a message to weigh aside is refused: no turn of Filament's own agent runs to fork, nor a coding agent's whose run
 * says a fork of its session weighs one (k16). @param {"idle" | "paused" | "agent"} why
 */
export const steerForkRefusal = (why) =>
  why === "agent" ? "This coding agent's turn weighs no message aside: send it as it is, and it reaches the agent as its run takes words"
  : why === "paused" ? "Your agent's turn waits for your answer: answer it first"
  : "No turn of your agent runs for a fork to weigh this beside: send it as a message, or ask on the side with /btw";

/**
 * A compaction in words, by how it made room — the timeline's boundary row and Compact now's toast: a summary (and
 * /autofit's, a brief's) wrote one summary, a trim did too and kept the newest turns whole, a fold folded the turns,
 * and a coding agent compacted its own session (own, HarnessV3-ACP AC5-5).
 * Each says the method as its name does (U3, UX-4). An agent's own says whose it was and what Filament's copy of the
 * chat does with it (HarnessV4_Tasks C28): it starts from the agent's summary where the agent handed one over — one
 * made in the middle of a turn (`detail.during`) names that turn, and what it kept whole outside it (`detail.kept`) its
 * newest turn's end, or from an earlier turn's end on — and where it handed none, starts at it all the same
 * (`detail.pointer`), the turn whole where its cut is not known; one whose session held less than the chat keeps the
 * turns until Filament summarizes them. A summary Filament wrote for its copy alone (`detail.copy`, C29) says why, and that the
 * agent's own session went on. `here`: said on the turn it fell in, where it happened (the owner's words of 10-18:
 * "it should sit where it happened") — "here", not "during turn N".
 * @param {{ fromTurn?: number | null, toTurn?: number | null, method?: string | null, chars?: number | null, detail?: { trigger?: string, by?: string, model?: string | null, refusal?: { message: string } | null, during?: number, kept?: { turn?: number }, copy?: string, leftFrom?: number, rounds?: number[], foldedTo?: number, pointer?: boolean, cutAfter?: string | null } | null }} b
 * @param {{ here?: boolean }} [o]
 */
export function compactionWords(b, { here = false } = {}) {
  if (b.detail?.refusal) {
    const writer = b.method === "summary" && b.detail.model ? ` by ${b.detail.model}` : "";
    return `${compactionWords({ ...b, detail: { ...b.detail, refusal: null } }, { here })}${writer}. ${b.detail.refusal.message}`;
  }
  const trigger = b.detail?.trigger;
  if (trigger === "switch" || trigger === "idle") {
    const words = compactionWords({ ...b, detail: { ...b.detail, trigger: undefined } }, { here });
    return trigger === "switch" ? `${words} for a model switch` : `before the idle chat's cache ended, ${words}`;
  }
  const one = !!b.fromTurn && b.fromTurn === b.toTurn;
  const span = b.fromTurn && b.toTurn ? (one ? `turn ${b.toTurn}` : `turns ${b.fromTurn}–${b.toTurn}`) : "the earlier turns";
  if (b.method === "own") {
    const who = b.detail?.by || "the agent";
    // What it kept whole: the end of its newest turn, or from an earlier turn's end on (the turns after it whole).
    const from = Number(b.detail?.kept?.turn) || 0;
    const during = Number(b.detail?.during) || 0;
    const kept = from <= 0 || (during > 0 && from >= during) ? "" : during <= 0 && from === Number(b.toTurn) ? `, then what it kept whole of turn ${from}` : `, then what it kept whole from turn ${from} on`;
    // One that handed no summary over (`detail.pointer`, the lead's X12 A of 12-16): the copy starts at it all the same.
    if (b.detail?.pointer && during > 0) return `${who} compacted its own context ${here ? "here" : `during turn ${during}`} and handed no summary over: Filament's copy starts ${b.detail.cutAfter == null ? `with turn ${during} whole` : "from that point"}, the turns before it in the archive`;
    if (b.detail?.pointer) return `${span} compacted by ${who}, in its own session, with no summary handed over: Filament's copy starts after ${one ? "it" : "them"}, the turns in the archive`;
    if (during > 0) return `${who} compacted its own context ${here ? "here" : `during turn ${during}`}: Filament's copy starts from its summary${kept}`;
    return `${span} compacted by ${who}, in its own session: ${Number(b.chars) > 0 ? `Filament's copy starts from its summary${kept}` : "it handed no summary over, so Filament's copy keeps the turns until Filament summarizes them"}`;
  }
  if (b.detail?.copy) {
    const who = b.detail.by || "the agent";
    const why = b.detail.copy === "line" ? "the copy passed the session's line" : `${who} compacted its own context and handed no summary over`;
    return `${span} compacted into one summary for Filament's copy alone (${why}): ${who}'s own session goes on as it is`;
  }
  if (b.method === "fold") {
    // The turns an older fold kept whose earlier rounds it folded (`detail.rounds`), and the newest it folded whole
    // (`detail.foldedTo`; none where it folded only rounds). A fold now folds every turn whole.
    const kept = (Array.isArray(b.detail?.rounds) ? b.detail.rounds : []).map(Number).filter((n) => n > 0);
    if (!kept.length) return `${span} folded`;
    const rounds = `the earlier rounds of turn${kept.length === 1 ? "" : "s"} ${kept.length === 1 ? kept[0] : `${kept.slice(0, -1).join(", ")} and ${kept[kept.length - 1]}`}`;
    const upTo = Number(b.detail?.foldedTo) || 0;
    const from = Number(b.fromTurn) || 0;
    return from > 0 && upTo >= from ? `${from === upTo ? `turn ${from}` : `turns ${from}–${upTo}`} folded, and ${rounds}` : `${rounds} folded`;
  }
  return `${span} compacted into one summary`;
}

/**
 * What Undo does to a compaction, as its button says it (HarnessV4_Tasks U3.6): a coding agent's own compaction that
 * was forked first brings its session from before back; one made in its live session starts a fresh session from
 * Filament's copy; any other gives the turns back as they were.
 * @param {{ method?: string, detail?: { forked?: boolean } | null }} b
 */
export function undoWords(b) {
  if (b.method !== "own") return "Take this compaction back: the next request sees those turns as it did before";
  return b.detail?.forked
    ? "Take this compaction back: the agent's session from before it comes back (it was forked first)"
    : "Take this compaction back: the agent starts a fresh session from Filament's copy of the chat (its own session was not forked first)";
}

/**
 * The earlier turns gave way in the middle of a running turn (HarnessV4_Tasks C33), in words: which turns, how — the
 * session's own method — and the figures; or that they could not, and why. A sub-agent's (`exchanges`) are its
 * earlier exchanges, which gave way to the summary its own model wrote, the exchange it is on kept whole — or, on a
 * coding agent with no compaction of its own (`fresh`), before its message went, a fresh session of it going on from
 * that summary: what its context held, and the summary's size (`summary`, in tokens).
 * @param {{ refusal?: { message: string }, earlierBy?: string, by?: string, fromTurn?: number, toTurn?: number, method?: string, tokensBefore?: number, tokensAfter?: number, result?: string, error?: string, exchanges?: boolean, fresh?: boolean, summary?: number, together?: boolean }} e
 */
export function earlierCompactionWords(e) {
  const why = e.error ? ` (${e.error})` : "";
  const from = Number(e.fromTurn) || 0;
  const to = Number(e.toTurn) || 0;
  const figures = Number(e.tokensBefore) > 0 && Number(e.tokensAfter) > 0 ? ` · ${fmt.k(Number(e.tokensBefore))} → ${fmt.k(Number(e.tokensAfter))}` : "";
  if (e.refusal && !e.result && e.method === "summary") {
    const who = e.earlierBy || e.by;
    const what = e.exchanges ? "the earlier exchanges" : from && to ? `turns ${from}–${to}` : "the earlier turns";
    return `${who || "The side model"} summarized ${what}${e.together ? " alongside the older rounds" : ""}${figures}. ${e.refusal.message}`;
  }
  if (e.exchanges) {
    if (e.result && e.fresh) return `Its earlier exchanges could not give way${why}: it goes on in its session as it stands`;
    if (e.result) return `Its earlier exchanges could not give way${why}`;
    const span = from && to ? (from === to ? "its earlier exchange" : `its ${to - from + 1} earlier exchanges`) : "its earlier exchanges";
    if (e.fresh) {
      const size = Number(e.summary) > 0 ? ` · ${Number(e.tokensBefore) > 0 ? `${fmt.k(Number(e.tokensBefore))} → ` : ""}a ${fmt.k(Number(e.summary))}-token summary` : "";
      return `Room made in its conversation: ${span} summarized by itself, a fresh session going on from the summary${size}`;
    }
    if (e.together) return `It summarized ${span} and the work so far${figures}`;
    return `Room made in its conversation: ${span} summarized by itself, this exchange's own steps kept whole${figures}`;
  }
  if (e.result) return `The earlier turns could not give way${why}`;
  const span = from && to ? (from === to ? `turn ${to}` : `turns ${from}–${to}`) : "the earlier turns";
  const how = e.method === "fold" ? "folded" : "summarized";
  if (e.refusal) return `Filament folded ${span} because ${e.refusal.message}${e.together ? ". It summarized the older rounds of this turn" : ""}${figures}`;
  if (e.together) return `Filament ${how} ${span} and summarized the older rounds of this turn${figures}`;
  return `Room made in the whole chat: ${span} ${how}, this turn's own steps kept whole${figures}`;
}

/**
 * A compaction inside a running turn, in words (the transcript's row for a run's `compaction` event): the rounds
 * summarized into one, on whose word, and the figures; a Compact that found too little to summarize, a summarizer
 * that came back empty, the line standing down, a size refusal answered by clearing older results — each said as
 * what it was.
 * A coding agent's own compaction (`own`) says who, its figures and its time as the agent gave them, or why it failed.
 * @param {{ fromRound?: number, toRound?: number, tokensBefore?: number, tokensAfter?: number, manual?: boolean, result?: string, stoodDown?: boolean, why?: string, cleared?: number, folded?: any, attached?: { shown?: number, named?: number, plan?: boolean, graph?: boolean } | null, own?: boolean, by?: string, ms?: number, error?: string }} e
 * @returns {string}
 */
export function roundCompactionWords(/** @type {any} */ e) {
  if (e.roundsRefusal) {
    const { roundsRefusal, ...history } = e;
    return `${roundCompactionWords(history)}. ${e.roundsBy} summarized the older rounds. ${roundsRefusal.message}`;
  }
  if (!e.earlier && e.refusal && e.by && !e.result) {
    const { refusal, ...written } = e;
    return `${roundCompactionWords(written)}. Written by ${e.by}. ${refusal.message}`;
  }
  if (e.otherFailure) {
    const { otherFailure, ...primary } = e;
    const part = otherFailure.exchanges ? "Earlier exchanges" : otherFailure.earlier ? "Earlier turns" : "Older rounds";
    return `${roundCompactionWords(primary)}. ${part} could not be compacted (${otherFailure.error})`;
  }
  if (e.own) {
    const who = e.by || "The agent";
    if (e.result === "failed") return `⌁ ${who} could not compact its context${e.error ? `: ${e.error}` : ""}`;
    // Room owed at the line at this step and not made (adapters/agents/acp/room-step.js `ROOM_UNMADE`, the lead's X14c).
    if (e.result === "held") {
      const whoIn = who.replace(/^The /, "the ");
      const because =
        e.why === "words" ? `your words wait for ${whoIn} to read them` :
        e.why === "own-cycle" ? `${whoIn} is working on its own, outside any prompt of this turn` :
        e.why === "agents" ? `one of ${whoIn}'s own agents is at work beside it` :
        e.why === "no-compact" ? `${whoIn}'s session offers no /compact` : "it could not be paused there";
      return `⌁ ${fmt.k(Number(e.held) || 0)} held, past the ${fmt.k(Number(e.line) || 0)} compaction line: no room made at this step, because ${because}. Filament tries again at the next step`;
    }
    const before = Number(e.tokensBefore) || 0;
    const after = Number(e.tokensAfter) || 0;
    const figures = before > 0 && after > 0 ? ` · ${fmt.k(before)} → ${fmt.k(after)}` : before > 0 ? ` · at ${fmt.k(before)}` : "";
    return `⌁ ${who} compacted its own context here${e.manual ? " on your request" : ""}: what came before is a summary in its session now${figures}${Number(e.ms) > 0 ? ` · ${tookWords(Number(e.ms))}` : ""}`;
  }
  if (e.earlier) return `⌁ ${earlierCompactionWords(e)}`;
  if (e.result === "cleared") return `⌁ Cleared ${e.cleared} older tool result${e.cleared === 1 ? "" : "s"}. The newest round stays whole.`;
  // An Instant-fold chat's turn keeps every text whole: it may run past its line, under the window (I2 J6c).
  if (e.result === "held" && e.instant) return "⌁ Still at the compaction line: Instant fold keeps every text and the newest round whole. Checking again next round.";
  if (e.result === "held") return `⌁ Still at the compaction line because ${e.reason || "the newest work"} must stay. Checking again next round.`;
  if ((e.result === "empty" || e.result === "refused") && e.error) return `⌁ No summary was written. ${e.error}`;
  if (e.stoodDown) return "⌁ Folding this turn's steps left the chat past its line: the earlier turns hold the rest. Compacting stands down for the rest of this turn — your next message makes room in the whole chat";
  // The loop's own compaction writes one summary of the older rounds: said as a summary, never a fold (U3, UX-4).
  if (e.why === "overflow-refusal") return `⌁ The provider refused the request's size — ${Number(e.cleared) || 0} older result${Number(e.cleared) === 1 ? "" : "s"} cleared${e.local ? " and older rounds folded without a model" : e.folded && e.instant ? " and older rounds folded with no model call" : e.folded ? " and older rounds summarized into one" : ""} before the retry`;
  if (e.manual && e.result === "little" && e.instant) return "⌁ Compact asked — folding this turn's older rounds would free no room yet; nothing was folded";
  if (e.manual && e.result === "little") return "⌁ Compact asked — this turn has too little finished work to summarize yet; nothing was summarized";
  if (e.manual && e.result === "empty") return "⌁ Compact asked — the summarizer came back empty, so nothing was summarized";
  if (e.result === "empty") return "⌁ Compacting at the line — the summarizer came back empty, so nothing was summarized and the turn went on as it was";
  const from = Number(e.fromRound) || 0;
  const to = Number(e.toRound) || 0;
  const span = from && to ? (from === to ? `round ${to}` : `rounds ${from}–${to}`) : "the older rounds";
  const figures = Number(e.tokensBefore) > 0 && Number(e.tokensAfter) > 0 ? ` · ${fmt.k(Number(e.tokensBefore))} → ${fmt.k(Number(e.tokensAfter))}` : "";
  const back = backWords(e.attached);
  if (e.instant) {
    const how = e.shortened ? "tool results removed, the oldest text shortened to fit the window" : "tool results removed, text kept whole";
    return `⌁ ${span[0].toUpperCase()}${span.slice(1)} folded · no model call${figures} · ${how}${e.manual ? " · on your request" : ""}${e.saved === false ? " · originals not saved" : ""}${back ? ` · ${back}` : ""}`;
  }
  if (e.method === "fold") {
    const saved = e.saved == null ? "" : e.saved ? " · originals saved" : " · originals not saved";
    const cost = Number.isFinite(e.costUsd) ? ` · fold cost $${e.costUsd}` : "";
    return `⌁ ${span} folded without a model: ${e.reason}${figures}${saved}${cost}${back ? ` · ${back}` : ""}`;
  }
  return `⌁ ${e.manual ? "Compacted on your request" : "Compacted at the line"}: ${span} summarized into one, the newest kept whole${figures}${back ? ` · ${back}` : ""}`;
}

/**
 * A fold under way inside a running turn, in words (the transcript's live row for a run's `compacting` event): the
 * loop folding its older rounds, or a coding agent compacting its own context — with how much of its summary it has
 * written so far, in tokens, where it streams it (`chars`, HarnessV4_Tasks U3-5; an estimate, said as one).
 * `earlier`: the session's earlier turns give way instead (HarnessV4_Tasks C33) — a sub-agent's earlier exchanges
 * (`exchanges`), to a summary its own model writes, which a fresh session of it goes on from (`fresh`).
 * @param {{ own?: boolean, by?: string, chars?: number, method?: string, instant?: boolean, earlier?: boolean, exchanges?: boolean, fresh?: boolean, together?: boolean }} e
 */
export function roundCompactingWords(e) {
  if (e.method === "fold" && !e.earlier) return e.instant ? "⌁ Folding this turn's older rounds, no model call…" : "⌁ Folding older rounds without a model…";
  if (e.together) return `⌁ Making room in earlier turns and older rounds of this turn…${Number(e.chars) > 0 ? ` ≈${fmt.n(fmt.tokens(e.chars))} tokens written so far` : ""}`;
  if (e.earlier && e.exchanges && e.fresh) return "⌁ Making room in its conversation: it summarizes its earlier exchanges itself, for a fresh session to go on from…";
  if (e.earlier && e.exchanges) return "⌁ Making room in its conversation: its earlier exchanges give way first, summarized by itself; this exchange's own steps stay whole…";
  if (e.earlier) return "⌁ Making room in the whole chat: the earlier turns give way first, this turn's own steps stay whole…";
  // The loop's own fold says what its writer has written, its thinking with its words: a long turn's summary at a high
  // effort takes minutes (the owner's GLM chat of 11-26).
  if (!e.own) return `⌁ Compacting: the older rounds are being summarized into one…${Number(e.chars) > 0 ? ` ≈${fmt.n(fmt.tokens(e.chars))} tokens written so far` : ""}`;
  return `⌁ ${e.by || "The agent"} is compacting its own context…${Number(e.chars) > 0 ? ` ≈${fmt.n(fmt.tokens(e.chars))} tokens of its summary written` : ""}`;
}

/** How long a compaction took: seconds under a minute ("8.4 s"), minutes and seconds from one ("1m 12s"). @param {number} ms */
function tookWords(ms) {
  return ms >= 60_000 ? formatWorkedFor(ms) : fmt.ms(ms);
}

/**
 * What came back after a summary (HarnessV3-AtHome AH-D9 b), in a few words: the files shown, the plan and the task
 * graph — a file only named was not brought back. "" when nothing was.
 * @param {{ shown?: number, plan?: boolean, graph?: boolean } | null | undefined} a
 */
function backWords(a) {
  const n = Number(a?.shown) || 0;
  const what = [...(n ? [`${n} file${n === 1 ? "" : "s"}`] : []), ...(a?.plan ? ["the plan"] : []), ...(a?.graph ? ["the task graph"] : [])];
  return what.length ? `${what.length > 2 ? `${what.slice(0, -1).join(", ")} and ${what[what.length - 1]}` : what.join(" and ")} brought back` : "";
}

/**
 * What a compaction cost, as its row says it (HarnessV4_Tasks U3-11): its calls' records summed by the server once
 * they finished (`detail.cost`) — "cost $0.0421" paid at list price, "on your plan ($0.2900 at list price)" where a
 * plan paid $0, "cost $0.0500 ($0.2900 at list price)" where the provider charged its own figure, "$0.0500 at list
 * price" where what was paid is unknown (an agent's estimated tokens). "" where no call was priced, and for a
 * compaction that called no model.
 * @param {{ paid?: number | null, list?: number | null } | null | undefined} cost
 */
export function compactionCostWords(cost) {
  const paid = typeof cost?.paid === "number" ? cost.paid : null;
  const list = typeof cost?.list === "number" ? cost.list : null;
  if (paid == null && list == null) return "";
  if (paid == null) return `${fmt.usd(list)} at list price`;
  // A plan: nothing was paid for tokens that have a price, or that nobody prices here.
  if (paid === 0 && (list == null || list > 0)) return `on your plan${list != null ? ` (${fmt.usd(list)} at list price)` : ""}`;
  return `cost ${fmt.usd(paid)}${listDiffers(paid, list) ? ` (${fmt.usd(list)} at list price)` : ""}`;
}

/**
 * What a compaction did, in figures after its words — " · 131k → ≈68k · grok-4.6 · 2 files brought back" — from its
 * row's detail: the request before and after (≈ before it where no provider's count stood behind it, Filament's
 * estimate of the request; ≈ after it when the after is an estimate, a summary weighed before it was written), who
 * wrote the summary — from its cache, in slices, or a coding agent writing its own (HarnessV3-ACP AC5-4) — what it cost, once its calls' records said (`compactionCostWords`, U3-11), and what came back after it.
 * Each says how long it took, where its row kept it (HarnessV4_Tasks U3-5, UX-8); a coding agent's own compaction
 * (AC5-5) also the context it held before where it named no after. Empty for a row whose writer kept no figures (a
 * client's own summary, an imported one).
 * @param {{ detail?: { before?: number, beforeEstimated?: boolean, after?: number, exact?: boolean, model?: string | null, how?: string, calls?: number, slicedBecause?: string, ms?: number,
 *   cost?: { paid?: number | null, list?: number | null } | null, attached?: { shown?: number, named?: number, plan?: boolean, graph?: boolean } | null } | null }} b
 */
export function compactionFacts(b) {
  const d = b?.detail || null;
  if (!d) return "";
  const parts = [];
  if (Number(d.before) > 0 && Number(d.after) > 0) parts.push(`${d.beforeEstimated ? "≈" : ""}${fmt.k(d.before)} → ${d.exact === false ? "≈" : ""}${fmt.k(d.after)}`);
  else if (d.how === "agent-own" && Number(d.before) > 0) parts.push(`at ${fmt.k(d.before)}`);
  if (Number(d.ms) > 0) parts.push(tookWords(Number(d.ms)));
  if (d.model) parts.push(`${String(d.model).replace(/^agent\//, "")}${d.how === "fork" ? ", from its cache" : d.how === "slices" ? `, in ${d.calls || "several"} slices` : d.how === "agent" || d.how === "agent-fork" ? ", the agent itself" : ""}`);
  if (d.slicedBecause === "size") parts.push("the final request was too large for one call");
  if (d.slicedBecause === "short") parts.push("the first reply was too short");
  const cost = compactionCostWords(d.cost);
  if (cost) parts.push(cost);
  // What came back with an agent's own compaction is in Filament's copy of the chat, not in the agent's window: what it
  // got back there is the Context popover's (lib/agent-window.js).
  const back = d.how === "agent-own" ? "" : backWords(d.attached);
  if (back) parts.push(back);
  return parts.map((p) => ` · ${p}`).join("");
}

/** What Compact now says where the person stopped it. */
export const COMPACTION_STOPPED = "Compaction stopped: nothing was written";
/** What a running turn of Filament's loop does once it is asked to make room. @param {boolean} folds  the chat's method is the instant fold */
export const stepCompactWords = (folds) => (folds
  ? "Folding at the loop's next step: this turn's older rounds fold with no model call, the newest stays whole"
  : "Compacting at the loop's next step — this turn's older rounds fold into one summary, the newest stay whole");

/**
 * What Send without it does, by the wait it lets go — the button's tooltip (HarnessV4_Tasks U1): the summary Filament
 * writes is folded instead; memory's recall is gone without; a worktree's copy carries
 * on beside the turn (HarnessV4_Four_Plan FO-D36); the coding agent's move at this Filament's first start comes later,
 * as its card says (app/agent-updates.js `heldFor`). The button said the summary's words over a memory wait too.
 * @param {{ kind?: string, agent?: string, to?: string } | null | undefined | false} phase
 */
export function skipWaitWords(phase) {
  if (phase && phase.kind === "recalling") return "Send your message now, without what memory would recall for it";
  if (phase && phase.kind === "copying") return "Send your message now: the copy into the worktree carries on beside the turn";
  if (phase && phase.kind === "updating") return `Send your message now, to the ${phase.agent || "agent"} that runs: it moves to ${phase.to || "the new version"} later, as its card says`;
  return "Stop writing the summary and send your message now: the older turns are folded instead, which needs no model";
}
