// What stands between a chat's turns and among a turn's work besides its calls, in the desktop's own words
// (conversation/timeline.js `boundaryRow`, `cardsEl`; the words are lib/turn-notes.js and lib/labels.js).
import {
  agentNoticeWords, copiedWords, envelopeNoteWords, envelopeOpenedWords, envelopeWords, lookWords, machineRowWords, messageTimeLabel, movedWords,
  rewriteWords, roundCompactionWords, settingsRowWords, switchedWords, toldWords,
} from "../../../src/ui/harness/lib/labels.js";
import { heldAnsweredWords, heldLaunchSub, heldTitle } from "../../../src/ui/harness/lib/held-words.js";
import { statusTone } from "../../../src/ui/harness/lib/agent-words.js";
import { letterHead, letterNote, startedHead, startedRowWords } from "../../../src/ui/harness/lib/thread-letters.js";
import {
  arrivalSaid, arrivalWhere, checkSaid, compactionRowWords, detachWords, dispatchSaid, hookWords, reportSaid, settingsLine, teamMarkWords, workerSaid,
  type Divider,
} from "../../../src/ui/harness/lib/turn-notes.js";
import type { Goes, Letter, Note, Started } from "./rows";

const TONES: Record<string, Note["tone"]> = { ok: "ok", done: "ok", warn: "warn", stopped: "warn", err: "err", error: "err", failed: "err", bad: "err" };
const toneOf = (said: unknown) => TONES[String(said)];
/** The signs the desktop writes as letters: a phone's fonts have not all of them. */
const SIGNS: Record<string, Note["icon"]> = { "⌁": "foldVertical", "↳": "cornerDownRight", "↺": "rotateCcw", "⚓": "anchor", "✎": "pencil", "✂": "scissors", "↗": "cornerUpRight", "✓": "check", "✕": "x", "✗": "x", "→": "arrowRight", "!": "warning" };
const signed = (words: string): Note => {
  const icon = SIGNS[words[0] ?? ""];
  return icon ? { icon, words: words.slice(1).trimStart() } : { words };
};

/** One of the person's own agents sent off, or back. */
export function markNote(m: any, between: boolean): Note {
  if (m.event === "worker") {
    const { who, where } = workerSaid(m);
    return { icon: "bot", head: who, words: where ? `started on ${where}` : "" };
  }
  if (m.event === "check") {
    const said = checkSaid(m);
    return { icon: said.tone === "ok" ? "check" : said.tone === "bad" ? "x" : "warning", tone: toneOf(said.tone), head: said.head, words: said.words, ...(m.words ? { under: String(m.words), called: "output" } : {}) };
  }
  if (m.event === "dispatch") {
    const { words, facts } = dispatchSaid(m);
    return { icon: "cornerUpRight", words, facts: facts.join(" · ") };
  }
  const { words, facts } = arrivalSaid(m);
  const status = m.status || "done";
  return { icon: status === "done" ? "check" : "warning", tone: toneOf(statusTone(status)), words: `${words}${m.delivery === "held" ? " — its report was kept for you" : arrivalWhere(m, between)}`, facts: facts.join(" · "), ...(m.error ? { under: String(m.error), called: "why" } : {}) };
}

/** A row between turns; null for one that says nothing here. `divider`: who answers now is said beside it. */
export function boundaryNote(b: any, divider: boolean): Note | null {
  try {
    return known(b, divider) ?? null;
  } catch {
    return { words: `Something this app could not read happened here (${String(b.type)})` };
  }
}
function known(b: any, divider: boolean): Note | null | undefined {
  // Of an agent, which says it itself (panes/agents/source.ts).
  if (b.type === "said") return b.note;
  if (b.type === "subagent") return markNote(b, true);
  if (b.type === "team") return { icon: "users", words: teamMarkWords(b) };
  // Who answers from here is said by the divider.
  if (b.type === "engine") return null;
  if (b.type === "side") return { icon: "layers", words: "Its agent offered to run tasks side by side" };
  if (b.type === "held")
    return { icon: "bot", head: heldTitle(b), words: b.state === "waiting" ? "It waits for your answer" : heldAnsweredWords(b), under: b.launches.map((l: any) => `${l.description}\n${heldLaunchSub(l)}`).join("\n\n"), called: b.launches.length === 1 ? "what it asked" : "each of them" };
  if (b.type === "compaction") return { ...signed(compactionRowWords(b)), ...(b.text ? { under: String(b.text), called: b.method === "fold" ? "fold" : "summary" } : {}), ...(b.undoable && b.id != null ? { undo: Number(b.id) } : {}) };
  if (b.type === "moved") return { icon: "gitFork", words: movedWords(b) };
  if (b.type === "machine") {
    const { text, title, notes } = machineRowWords(b);
    const under = [...notes, ...(title ? [title] : [])].join("\n");
    return { icon: "laptop", words: text, ...(under ? { under, called: "what stayed" } : {}) };
  }
  if (b.type === "copied") {
    const { text, notes } = copiedWords(b);
    return { icon: "copy", ...(b.state === "cut" || b.result?.cut ? { tone: "warn" } : {}), words: text, ...(notes.length ? { under: notes.join("\n"), called: `${notes.length} note${notes.length === 1 ? "" : "s"}` } : {}) };
  }
  if (b.type === "settings") {
    const words = settingsRowWords(b, divider);
    return words && { icon: "slidersHorizontal", words: settingsLine(words), ...(words.length > 3 ? { under: words.join("\n"), called: "all of them" } : {}) };
  }
  return { words: `Something this app does not know yet happened here (${String(b.type)})` };
}
export const dividerNote = (d: Divider, at: number | undefined): Note => ({
  icon: d.to === "agent" ? "bot" : "users", tone: "accent", head: d.words, words: d.after ? `after ${d.after} ${d.after === 1 ? "turn" : "turns"}` : "", ...(at ? { facts: messageTimeLabel(at) } : {}),
});

export function letterOf(b: any): Letter {
  const { way, name, subject, machine } = letterHead(b);
  return { way, name, subject, machine: machine?.name ?? "", text: String(b.text || ""), note: letterNote(b), at: Number(b.at) || 0, chat: machine ? "" : String(b.with?.id ?? "") };
}
export function startedOf(b: any): Started {
  const { lead, mode } = startedHead(b);
  return { head: lead, mode, threads: b.threads.map((t: any) => ({ id: String(t.id), title: startedRowWords(t, "").title, sub: startedRowWords(t, "").sub, on: t.on })) };
}

/** Another agent's result that waited sealed. */
function envelopeNote(e: any): Note {
  // Whether a later turn opened it is that turn's to say: this one knows its own run.
  const { head, subject, state, opened } = envelopeWords(e, { alone: true });
  const goes: Goes | undefined = e.via === "chat" && e.agentId ? { chat: String(e.agentId) } : undefined;
  return { icon: opened ? "mailOpen" : "mail", head, words: subject, facts: state, ...(goes ? { goes } : {}) };
}

/**
 * What a round of a turn's work says besides its calls, in the desktop's order: each with a name of its own in the round.
 * `agent`: one the run started, as the run left it.
 */
export function roundNotes(cell: any, lead: boolean, agent: (id: string) => any): [string, Note][] {
  const each = (kind: string, list: any[] | undefined, make: (one: any) => Note): [string, Note][] => (list ?? []).map((one, i) => [`${kind}:${i}`, make(one)]);
  return [
    ...each("hook", cell.hooks, (k) => ({ icon: "anchor", ...(k.verdict === "block" ? { tone: "warn" } : {}), words: hookWords(k), ...(String(k.note ?? "").length > 200 ? { under: String(k.note), called: "its note" } : {}) })),
    ...each("mark", cell.marks, (m) => markNote(m, false)),
    ...each("detach", cell.detaches, (d) => ({ icon: "cornerDownRight", words: detachWords(d) })),
    ...each("look", cell.looks, (k) => {
      const { head, workers, size } = lookWords(k, { lead });
      return { icon: "eye", words: head, facts: size, under: workers.map((w) => w.text).join("\n"), called: "what it saw" };
    }),
    ...each("report", cell.reports, (r) => {
      const { mark, tone, words } = reportSaid(r, lead, agent(String(r.agentId)));
      return { icon: SIGNS[mark] ?? "cornerDownRight", tone: toneOf(tone), words };
    }),
    ...each("envelope", cell.envelopes, envelopeNote),
    ...each("opened", cell.opens, (o) => ({ icon: "mailOpen", words: envelopeOpenedWords(o) })),
    ...each("listed", cell.envelopeNotes, (k) => ({ icon: "mail", words: envelopeNoteWords(k) })),
    ...each("told", cell.told, (t) => ({ icon: "fileText", words: toldWords(t), under: String(t.text ?? ""), called: "what it was told" })),
    ...each("switch", cell.switches, (s) => ({ icon: "arrowRightLeft", words: switchedWords(s) })),
    ...each("compaction", cell.compactions, (k) => ({ ...signed(roundCompactionWords(k)), ...(k.own && k.summary ? { under: String(k.summary), called: "summary" } : {}) })),
    ...each("rewrite", cell.rewrites, (e) => ({ ...signed(rewriteWords(e)), ...(e.event === "unexplained" ? { tone: "warn" } : {}) })),
    ...(cell.vetoed ? [["vetoed", { icon: "pencil", tone: "warn", words: `You vetoed ${cell.vetoed} call${cell.vetoed === 1 ? "" : "s"} this round before any ran` }] as [string, Note]] : []),
  ];
}
/** A coding agent's own compaction among its work. `row`: what the chat keeps of it, once it does. */
export const compactedNote = (k: any, row: any): Note => {
  const kept = String(row?.text || k?.summary || "");
  return { ...signed(row ? compactionRowWords(row, { here: true }) : roundCompactionWords(k)), ...(kept ? { under: kept, called: "summary" } : {}) };
};
export const noticeNote = (n: any): Note => {
  const { tone, words } = agentNoticeWords(n);
  return { icon: n.over ? "check" : toneOf(tone) ? "warning" : "info", tone: toneOf(tone), words };
};
