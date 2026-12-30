// @ts-check
// What stands under a finished reply, in plain values: its footer's actions, time, facts and status line, the details
// behind them, and the card of the files the turn changed. The conversation (conversation/turn.js) draws these on the
// desktop, the phone's app natively; neither says a word of its own. Pure.
import { cacheSaid } from "../../lib/cache-facts.js";
import { costWords } from "../../lib/cost.js";
import { fmt } from "../../lib/format.js";
import { forkable, unsent } from "../conversation/history.js";
import { FACT_LABELS, factsLine, footerFacts, messageTimeLabel, outsideGitWords, placeName, sentOnce, stopReasonText } from "./labels.js";

/** A fact of a turn (labels.js `factsLine`). @typedef {{ id: string, text: string, title: string, tone: string }} Fact */

/**
 * A turn's fact segments, factsLine's shape: the server's facts once the turn has them (Facade D3 — the page never
 * recomputes them); before they land, the reply's own usage and the record stand in, as they always have.
 * @param {any} turn
 * @returns {Fact[]}
 */
export function factSegments(turn) {
  if (turn.facts) return factsLine(turn.facts);
  const u = turn.reply?.usage || {};
  const rec = turn.rec;
  const sent = rec?.tokens?.input ?? u.input_tokens ?? null;
  const cacheRead = u.cache_read_input_tokens ?? rec?.tokens?.cacheRead ?? 0;
  const cacheWrite = u.cache_creation_input_tokens ?? rec?.tokens?.cacheWrite ?? 0;
  // Whether the turn's usage said its cache numbers (lib/cache-facts.js): its record's word, else the reply's figures.
  const said = rec?.tokens ? cacheSaid(rec.tokens) : Number(cacheRead) > 0 || Number(cacheWrite) > 0;
  // An agent turn's cost is what its children spent; the shell record's own cost is one round (§9.3.4). Its list
  // figure is its rounds' too (Providers P4); a plan's turn paid $0, and says what it was worth.
  const cost = rec?.agent?.spentUsd ?? rec?.cost;
  const list = rec?.agent?.spentUsd != null ? rec.agent.listUsd : rec?.listCost;
  const w = costWords(cost ?? null, list ?? null);
  return [
    sent != null ? { id: "sent", text: `sent ${fmt.n(sent)}`, title: said ? `${fmt.n(sent)} fresh tokens went out; ${fmt.n(cacheRead)} read from the provider's cache, ${fmt.n(cacheWrite)} written to it` : `${fmt.n(sent)} fresh tokens went out; this turn's usage gave no cache numbers`, tone: "" } : null,
    cost || typeof list === "number" ? { id: "cost", text: w.text, title: w.title === "paid at list price" ? "what this turn cost" : w.title, tone: "" } : null,
  ].filter((s) => s !== null);
}

/** An action under a reply: `writes`, its press acts on the chat, which a view-only device is offered none of. @typedef {{ key: "copy" | "fork" | "retry" | "details" | "fold", title: string, icon: string, writes: boolean, disabled: boolean }} FootAct */
/**
 * A flag of the status line, or (`press`) a button in it: `accounts` reviews the accounts, `cancel` takes the waiting
 * message back, `go-first` stops the turn it waits for. @typedef {{ words: string, title?: string, tone: "" | "warn" | "err" | "ask" | "waiting", press?: "accounts" | "cancel" | "go-first" }} FootFlag
 */

/**
 * What stands under a reply (its action row): Copy, Fork, Retry, Details and Collapse with the time and the short facts.
 * What must never hide stays in the status line above it: a cut or failed reply, a window that did not fit, a stop, the
 * waiting queue's ways out. `asked`: the turn was stopped to ask before its message was sent (interaction.js's card),
 * which is no failure — the flag's words, what the message waits for (`askFlag`).
 * @param {any} turn
 * @param {{ asked?: string | false, guest?: boolean, visit?: boolean, accounts?: boolean, folds?: boolean }} [o]
 *   `guest`, `visit`: a website's visitor reads it, for whom what the turn took and what Filament did are not;
 *   `accounts`: the accounts can be reviewed here; `folds`: the turn's work can be folded from here
 * @returns {{ acts: FootAct[], when: string, meta: Fact[], status: FootFlag[], details: { segments: Fact[], shape: string, changes: string[], more: number } | null }}
 */
export function footSaid(turn, { asked = false, guest = false, visit = false, accounts = false, folds = false } = {}) {
  const segments = factSegments(turn);
  const { meta, warn } = footerFacts(segments);
  const changes = turn.facts?.changes || turn.rec?.changes || [];
  const running = turn.status === "streaming";
  // The shape this turn takes in later requests (HarnessV2 §6.6): the one a compaction left it in, or the fork it came with.
  // A turn an older fold kept (`rounds`) went on with its newest rounds whole and the earlier folded.
  const shape = turn.history && turn.shape && turn.shape !== "raw" ? `${turn.shape === "fold" ? "folded" : turn.shape === "rounds" ? "earlier rounds folded" : turn.shape} by a compaction` : "";
  const details = !guest && (segments.length || changes.length || shape || turn.runId) ? { segments, shape, changes, more: Number(turn.facts?.changesMore) || 0 } : null;
  /** @param {FootAct["key"]} key @param {string} title @param {string} icon @param {Partial<FootAct>} [o] @returns {FootAct} */
  const act = (key, title, icon, o = {}) => ({ key, title, icon, writes: false, disabled: false, ...o });
  // A message that waits for the chat (app.js `armWaiting`) is on no record yet: it sends itself, or is cancelled — never
  // sent again beside its own queue, nor forked from. One withdrawn, or stopped to ask, is on none either (history.js
  // `unsent`): no Fork, and Retry sends it after all. None has a reply to copy. A turn that failed has no answer to fork at (`forkable`); one
  // running is forked once it ends.
  const waiting = turn.status === "waiting";
  /** @type {(FootAct | null)[]} */
  const acts = [
    unsent(turn) ? null : act("copy", "Copy", "copy"),
    unsent(turn) || !(running || forkable(turn)) ? null : act("fork", running ? "Fork after the turn finishes" : "Fork from here", "trending", { writes: true, disabled: running }),
    // A turn its agent began by itself (HarnessV3-ACP AC3-9) has no text of the developer's to send again; nor has a
    // thread's brief, its starter's agent's words: one whose turn failed goes again from the failure's own Retry. Nor
    // has a watcher's wake, which goes again so too, nor the first message of a chat Filament made for it, which
    // never does (r-doors, 11-12: this Retry sent each as the person's message).
    turn.watched || sentOnce(turn) || turn.own || turn.brief || waiting ? null : act("retry", "Retry — sends the same text as a new turn; the earlier reply stays", "rotateCcw", { writes: true }),
    details ? act("details", "Details — the turn's numbers and what Filament did", "info") : null,
    // Collapse reads and changes nothing of the chat's: a view-only device keeps it.
    folds ? act("fold", "Collapse the turn's work", "chevronsDownUp") : null,
  ];
  // A stop is said once, in the fold's header ("Stopped after 9s", live and after a reload, who in its title —
  // HarnessV3-FixRound item 11): the footer adds no "Stopped by you" or "Stopped from the harness".
  const stop = turn.status === "stopped" || turn.stopped ? "" : stopReasonText(turn.reply?.stopReason);
  // A failure is said once: its words in the banner above, and here, once that is dismissed, a flag that says "failed" (its
  // words on hover) — the facts' "an error occurred" would say it again. A turn stopped to ask failed at nothing: its flag says, in the
  // card's teal, what the message waits for (HarnessV4_Tasks U11; a yellow "not sent" read as a failure).
  const failed = turn.status === "error";
  const choice = turn.accountChoice;
  const recovery = turn.accountRecovery;
  const progress = recovery?.tools > 0 ? ` Filament confirmed ${recovery.tools} completed tool call${recovery.tools === 1 ? "" : "s"}.` : "";
  const billing = choice?.billing === "metered" ? "metered" : choice?.billing === "extra" ? "extra usage" : "plan";
  /** @type {(FootFlag | null)[]} */
  const status = [
    choice ? { tone: "", words: [turn.accountRecoveryOf ? "Continuation" : "Fallback order", choice.from ? `${choice.from} → ${choice.upstream}` : choice.upstream, choice.billing ? billing : "", choice.reason].filter(Boolean).join(" · ") } : null,
    recovery ? {
      tone: recovery.state === "continued" || recovery.goes ? "" : "warn",
      words: recovery.state === "continued" ? `Continued on ${recovery.to} in turn ${recovery.turn}.` :
        recovery.goes ? `${recovery.from} reached its plan limit.${progress} Filament goes on by itself as soon as ${recovery.asks ? "this chat’s model has room again. Your Fallback order asks you before it changes the model" : "your Fallback order has room"}.` :
        recovery.manual ? `Paused on ${recovery.from}. Review the work and continue with only what remains.` :
        `Paused on ${recovery.from}.${progress} ${recovery.reason} Check the work and send only what remains in a new message.`,
    } : null,
    choice && recovery?.state === "paused" && !recovery.manual && accounts ? { press: "accounts", tone: "", words: "Review accounts…" } : null,
    ...warn.filter((s) => !(failed && s.id === "errors") && !(visit && s.id === "fit")).map((s) => ({ tone: /** @type {FootFlag["tone"]} */ (s.tone), words: s.text, title: s.title })),
    // The cut words only while facts are absent — factsLine carries the cut as its own warning segment once the
    // facts exist (one warning, one place).
    stop && !turn.facts && /cut|incomplete|stopped/.test(stop) ? { tone: "warn", words: /cut|incomplete/.test(stop) ? `✂ ${stop}` : stop } : null,
    !recovery && failed ? { tone: asked ? "ask" : "err", words: asked || "failed", title: asked ? "Nothing was sent yet: the card above says why" : turn.error || undefined } : null,
    // Its question was left unanswered: the person went on with a coding agent instead — said once, here.
    turn.unanswered ? { tone: "", words: "question left unanswered", title: `You went on with ${turn.unanswered.by || "a coding agent"} instead of answering it` } : null,
    // The harness queue (Step 3 D14): a send that waits for a running turn, its Cancel, and — where the turn is a coding
    // agent's own (app.js `armWaiting`) — Stop it and go first.
    waiting ? { tone: "waiting", words: turn.waitingText || "Waiting — the chat is busy" } : null,
    waiting && turn.cancelWait ? { press: "cancel", tone: "", words: "Cancel" } : null,
    waiting && turn.stopIt ? { press: "go-first", tone: "", words: "Stop it and go first", title: "Stop the agent's own turn; this message sends itself when it ends" } : null,
  ];
  return { acts: acts.filter((a) => a !== null), when: messageTimeLabel(turn.endedAt || turn.startedAt), meta, status: status.filter((s) => s !== null), details };
}

/**
 * The details' rows: factsLine's segments named by their id — a card labels them, it never formats a fact — and the
 * shape later requests see. Each row's title keeps the segment's full sentence.
 * @param {{ segments: Fact[], shape: string }} o @returns {{ label: string, value: string, title: string, tone: string }[]}
 */
export function detailRows({ segments, shape }) {
  const rows = segments.map((s) => {
    const label = /** @type {Record<string, string>} */ (FACT_LABELS)[s.id] || s.id;
    // The row's label already says what the inline segment's first word says ("sent 300" under "Sent").
    const lead = `${label.toLowerCase()} `;
    return { label, value: s.text.toLowerCase().startsWith(lead) ? s.text.slice(lead.length) : s.text, title: s.title, tone: s.tone };
  });
  return shape ? [...rows, { label: "Later requests", value: shape, title: "the shape this turn takes in later requests", tone: "" }] : rows;
}

/** The files a card lists; it counts the rest. */
export const TREE_ROWS = 200;

/** @param {number} n */
export const uncertainWords = (n) => (n === 1 ? "1 file changed while a command ran" : `${fmt.n(n)} files changed while commands ran`);

/**
 * What changed while commands ran, which may be nobody's of the turn's: its words, eight of its files, and how many
 * more. @param {number} count @param {{ place: string, path: string }[]} files @param {string | null | undefined} folder
 */
export function uncertainSaid(count, files, folder) {
  const names = new Set();
  for (const { place, path } of files) {
    names.add(place && place !== folder ? `${place}/${path}` : path);
    if (names.size === 8) break;
  }
  return {
    words: `${fmt.n(count)} ${count === 1 ? "file changed" : "files changed"} while commands ran. These edits may be yours or another chat’s. Undo leaves them in place.`,
    names: /** @type {string[]} */ ([...names]), more: count > names.size ? `… ${fmt.n(count - names.size)} more` : "",
  };
}

/** A file of a turn's card. @typedef {{ status: string, letter: string, label: string, path: string, title: string, place: string, also: string, via: string, binary: boolean, added: string, removed: string }} TreeRow */
/**
 * What a turn changed, for its card: one line — "N files changed +A −R" — over the file rows. `turn.tree` is the changes
 * route's answer (`/api/memory/sessions/:id/changes`): the turn's agents' own files — the ones their write and edit
 * calls named, in every place they wrote in — each net over the turn, read from the session's git snapshots
 * (HarnessV4_Git_Plan step 1). A file in a place other than the chat's folder says which; one someone else changed too
 * is marked. What was written outside any repository is counted (`outside`), Outputs listing it (HarnessV4_Four_Plan
 * FO-D27); a turn that wrote only there says so in the head. What changed while a command ran is apart (`during`), not
 * counted as the turn's — except in a folder only this chat works in: there it is the turn's own, marked "via a command"
 * (GW-D57). Null when nothing was written, or memory or `agentLoop.treeSnapshots` is off. The first TREE_ROWS files
 * come with the counts (`counts`, the route's `?first=`); a host that answers whole is counted here. A website's visitor
 * (`visit`) knows neither git nor Outputs.
 * @param {any} turn @param {{ visit?: boolean }} [o]
 * @returns {{ head: string, count: number, added: string, removed: string, rows: TreeRow[], more: string, outside: number, during: ReturnType<typeof uncertainSaid> | null, note: string } | null}
 */
export function treeSaid(turn, { visit = false } = {}) {
  const t = turn.tree;
  const totals = t?.totals || {};
  const counts = t?.counts || null;
  const outside = counts ? Number(counts.outside) || 0 : new Set((t?.outside || []).map((/** @type {any} */ o) => String(o.path))).size;
  const count = Number(totals.files) || 0;
  const during = counts ? Number(counts.during) || 0 : new Set((t?.during || []).map((/** @type {any} */ d) => `${d.place}\n${d.path}`)).size;
  if (!count && (visit || (!outside && !during))) return null;
  const files = [...(t.files || [])].sort((a, b) => String(a.place || "").localeCompare(String(b.place || "")) || String(a.path).localeCompare(String(b.path)));
  const rows = files.slice(0, TREE_ROWS).map((f) => {
    const place = f.place && t.folder && f.place !== t.folder ? `in ${placeName(f.place)}` : "";
    return {
      status: f.status, letter: f.status ? f.status[0].toUpperCase() : "?", label: `${f.status} ${f.path}`, place,
      path: f.oldPath ? `${f.oldPath} → ${f.path}` : f.path, title: f.oldPath ? `${f.oldPath} → ${f.path}` : place ? `${f.place}/${f.path}` : f.path,
      also: f.also ? "also changed by someone else" : "", via: f.via === "command" ? "via a command" : "",
      binary: !!f.binary, added: `+${fmt.n(f.added || 0)}`, removed: `−${fmt.n(f.removed || 0)}`,
    };
  });
  const ran = (counts ? !!counts.ran : files.some((f) => f.via === "command")) ? ", and what their commands changed where only this chat works" : "";
  return {
    head: count ? `${fmt.n(count)} file${count === 1 ? "" : "s"} changed` : outside ? outsideGitWords(outside, true) : uncertainWords(during),
    count, added: `+${fmt.n(totals.added || 0)}`, removed: `−${fmt.n(totals.removed || 0)}`,
    rows, more: count > rows.length ? `… ${fmt.n(count - rows.length)} more files` : "", outside,
    during: during ? uncertainSaid(during, t.during || [], t.folder) : null,
    note: count ? `the files this turn's agents wrote and edited${ran}, each net over the turn — what someone else changed meanwhile is not the turn's` : "",
  };
}
