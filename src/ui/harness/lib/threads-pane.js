// @ts-check
// A lead chat's Threads pane in words (the owner's design of 11-30, "Left bar, limits and threads", screen 6; the owner's
// answers of 12-02): every thread its agent started, and theirs under each — an archived one left out, as the sessions
// list leaves it, its own in its place —, those that need you first, then those at work, then those done, newest first
// within each; a card each, with its maker's mark and name, the model it runs on and who runs it, its branch — merged,
// where it is —, its state, the request it waits on you for or else its last letter, how many agents it runs, Open, and
// Archive for a done one with nothing left to merge. The header's Threads button shows while the chat has threads, a dot
// on it while one needs you, the Agents tab points to them in a line (`threadsLine`), and the header's chip counts what
// the pane lists (`threadsChip`); a thread archived or brought back anywhere leaves the pane or comes back to it as the
// feed says so (`holdArchived`). DOM-free: panes/threads-pane.js draws the cards, the page wires the button and the
// line (app.js `paintThreadsButton`).
import { makerOf } from "./makers.js";
import { branchWords } from "./labels.js";
import { letterNote, startedRowWords } from "./thread-letters.js";

/**
 * What a thread does now, as its card's pill says it: waits for you (a request of its own or of its agents'), works,
 * its last run failed, or rests done.
 * @typedef {"needs" | "works" | "failed" | "done"} ThreadState
 */
/**
 * A chat as the page knows it now (sidebar.js `chatNow`): whether the sessions list names it, and archived; its name; what
 * its turn runs or ran on; what it does (`ThreadState`) and what it waits on you for, in Now's words; its folder and that
 * folder's place as read apart from its base (`/git/where?apart=1`, null while unread); what each of its agents at work
 * runs on; the threads that stand under it in the list (labels.js `threadParent`); its newest activity; and the chat
 * whose agent started it, with the byline that names that chat (labels.js `threadOfWords`), "" for none. A thread on
 * another machine's stand-in says that thread as its row does (`there`): its state is its state there.
 * @typedef {{ listed: boolean, archived: boolean, title: string, on: import("./makers.js").RanOn | null, state: ThreadState,
 *   fact: string, cwd: string, place: any | null, agents: (import("./makers.js").RanOn | null)[], threads: string[], at: number,
 *   threadOf?: string, ofWords?: string, there?: StandIn | null }} ChatNow
 */
/**
 * A thread on another machine, as its stand-in's row and the feed say it (app/remote-threads.js `StandIn`): its machine,
 * its chat there, its branch here, its state there, why where it is away or out of reach, whether any of its work came
 * onto its branch, and why its work last did not come.
 * @typedef {{ machine: { id: string, name: string }, chat: string, branch: string | null, state: "asks" | "works" | "rests" | "away" | "ended" | "archived",
 *   why: string | null, came: boolean, back: string | null }} StandIn
 */
/**
 * What a card says of a thread on another machine: its machine and its chat there, its state there, its line ("On
 * Studio · …"), and whether Bring back stands on it — a branch here, its turns there ended.
 * @typedef {{ machine: { id: string, name: string }, chat: string, state: StandIn["state"], line: string, bring: boolean }} CardThere
 */
/**
 * A thread's place in the pane: its chat, how many steps under the lead (1, or 2 for a thread's own), the chat whose
 * agent started it, whose letters and start card say its last letter and its effort, and the chat it is drawn under —
 * that one, or, that one archived, the nearest chat above it that is not.
 * @typedef {{ id: string, step: number, parent: string, under?: string }} ThreadAt
 */
/**
 * The request a thread's card shows, as its ask reads (desk-inbox.js `readAsks`): its id, its head's words, the command
 * it would run, whether Allow once and Deny answer it here, and else why it is answered in its chat.
 * @typedef {{ id: string, head: string, command: string, answerable: boolean, apart: string }} CardAsk
 */
/**
 * A thread's card: its chat and step, its maker and name, whose thread it is where it stands apart from that chat
 * ("Thread of …"), model · runner, its branch and whether that is merged, its state and its words, the request it shows
 * or its last letter (or that its words could not be read), how many agents it runs and their makers, whether
 * Archive stands on it, and for a thread on another machine what its card says of that (`there`).
 * @typedef {{ id: string, step: number, maker: import("./makers.js").Maker, title: string, of: string, sub: string, branch: string,
 *   merged: boolean, state: ThreadState, stateWords: string, ask: CardAsk | null, letter: string, letterNote: string,
 *   agents: import("./makers.js").Maker[], agentsWords: string, archivable: boolean, there: CardThere | null }} ThreadCard
 */
/**
 * The header's linked chats' chip (header.js `setThreads`): the chat that started the one shown; the threads the
 * Threads pane lists, each by its name, with whose thread it is where that is not the chat shown's (`of`); and the chat
 * shown's own threads that are archived. A starter on another machine says it (`machine`): it opens there, never here.
 * @typedef {{ from: { id: string, title: string, machine?: import("./labels.js").ThereMachine } | null, started: { id: string, title: string, of: string }[],
 *   archived: { id: string, title: string }[] }} ChipThreads
 */

/** The pane's foot (the design's screen 6). */
export const THREADS_FOOT = "Threads run with this chat's permissions and write here as letters. Archiving this chat asks whether to archive them too.";
/** The pane's words where the chat has no thread. */
export const NO_THREADS = "No threads yet. The threads this chat's agent starts show here, each with its state and its last letter.";
/** Each state in its pill's words. */
export const STATE_WORDS = Object.freeze({ needs: "Needs you", works: "Working", failed: "Failed", done: "Done" });
/** Why Open on <machine> is off in a browser: only the desktop app shows another machine's chat in place. */
export const OPEN_ON_NEEDS = "needs the desktop app, which shows another machine's chats in place";
/** A thread on another machine's state there in its pill's words. */
export const THERE_WORDS = Object.freeze({ asks: "Needs you", works: "Working", rests: "Done", away: "Away", ended: "Out of reach", archived: "Archived" });

/**
 * A thread on another machine's state there as the pane ranks and marks it (`ThreadState`): a question of it waits for
 * the person there, a turn of it runs or its work stretch goes on, or it rests — away, out of reach or archived too,
 * which no read says moves now.
 * @param {StandIn["state"]} s @returns {ThreadState}
 */
export const thereState = (s) => (s === "asks" ? "needs" : s === "works" ? "works" : "done");

/**
 * A thread on another machine's line under its name in the left bar: its machine, and whether that does not answer now
 * or never will for it. @param {StandIn} t
 */
export const thereRowWords = (t) => `On ${t.machine.name}${t.state === "away" ? " · does not answer now" : t.state === "ended" ? " · out of reach" : ""}`;

/**
 * A thread on another machine's line on its card: its machine, and what keeps it from being followed —
 * its machine away, out of reach for good —, a question of it waiting there, or why its work last did not come back.
 * @param {StandIn} t
 */
export function thereLine(t) {
  const name = t.machine.name;
  const state =
    t.state === "away"
      ? ` · does not answer now${t.why ? ` (${t.why})` : ""}`
      : t.state === "ended"
        ? ` · out of reach${t.why ? `: ${t.why}` : ""}`
        : t.state === "asks"
          ? " · it asks you there"
          : "";
  return `On ${name}${state}${t.back && t.state !== "ended" ? ` · its work did not come back: ${t.back}` : ""}`;
}
/** A permission's two presses on a card. */
export const ALLOW_ONCE = "Allow once";
export const DENY = "Deny";

/** Where a state stands among the pane's: Needs you, then Working, then Done — a failed one among the done. */
const RANK = Object.freeze({ needs: 0, works: 1, failed: 2, done: 2 });

/** A count with its noun. @param {number} n @param {string} one */
const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * A lead's threads in the pane's order: those its agent started — its transcript names every one (`read`), the sessions
 * list those started since (`ChatNow.threads`) —, and each one's own under it, a step further in. One archived is left
 * out, by the transcript's word or the list's, and its own threads that are not stand where it stood, under the nearest
 * chat above it that is not archived: a thread archived alone leaves its threads as they are (labels.js `threadParent`,
 * which the list's `threads` follow too). Siblings stand by the highest state of a thread and its own — Needs you, then
 * Working, then Done — and newest first within it, so a done thread whose own thread waits for you stands with those that
 * need you; each chat once, a link that loops cut.
 * @param {string} lead
 * @param {{ started?: readonly { id: string, archived?: boolean }[] } | null | undefined} read  the lead's transcript's `threads`
 * @param {(chain: string) => ChatNow | null} now
 * @returns {ThreadAt[]}
 */
export function threadsUnder(lead, read, now) {
  const seen = new Set([String(lead)]);
  const marked = new Set((read?.started || []).filter((t) => t.archived).map((t) => String(t.id)));
  /** @typedef {{ id: string, parent: string, under: string, kids: Node[], rank: number, at: number, i: number }} Node */
  let found = 0;
  /**
   * A chat's threads, drawn under `under`: the chat itself, or the nearest above it not archived. One archived is passed
   * through, its own taking its place.
   * @param {string} chain @param {string} under @returns {Node[]}
   */
  const kidsOf = (chain, under) => {
    const named = chain === lead ? (read?.started || []).map((t) => String(t.id)) : [];
    const ids = [...new Set([...named, ...(now(chain)?.threads || []).map(String)])].filter((id) => !seen.has(id));
    for (const id of ids) seen.add(id);
    /** @type {Node[]} */
    const nodes = [];
    for (const id of ids) {
      const f = now(id);
      if (marked.has(id) || f?.archived) {
        nodes.push(...kidsOf(id, under));
        continue;
      }
      const kids = kidsOf(id, id);
      nodes.push({
        id, parent: f?.threadOf || chain, under, kids, i: found++,
        rank: Math.min(RANK[f?.state || "done"], ...kids.map((k) => k.rank)),
        at: Math.max(Number(f?.at) || 0, ...kids.map((k) => k.at)),
      });
    }
    return nodes.sort((a, b) => a.rank - b.rank || b.at - a.at || a.i - b.i);
  };
  /** @param {Node[]} nodes @param {number} step @returns {ThreadAt[]} */
  const flat = (nodes, step) => nodes.flatMap((n) => [{ id: n.id, step, parent: n.parent, under: n.under }, ...flat(n.kids, step + 1)]);
  return flat(kidsOf(String(lead), String(lead)), 1);
}

/**
 * The header's linked chats' chip, counting what the Threads pane counts (the owner's of 12-02): the chat that started
 * the one shown (`linked`, labels.js `threadsLinked`); the threads the pane lists (`threadsUnder`), in its order, each
 * named as the left bar names it, one whose starter is not the chat shown saying whose thread it is; and the chat
 * shown's own threads that are archived, which its menu keeps reachable apart.
 * @param {string} chain  the chat shown's
 * @param {{ started?: readonly { id: string, archived?: boolean }[] } | null | undefined} read  its transcript's `threads`
 * @param {(chain: string) => ChatNow | null} now
 * @param {ReturnType<typeof import("./labels.js").threadsLinked>} linked
 * @returns {ChipThreads}
 */
export function threadsChip(chain, read, now, linked) {
  const at = chain ? threadsUnder(String(chain), read, now) : [];
  const named = new Map(linked.started.map((t) => [String(t.id), t.title]));
  /** @param {string} id */
  const titleOf = (id) => now(id)?.title || named.get(id) || "another chat";
  const live = new Set(at.map((t) => t.id));
  const marked = new Set((read?.started || []).filter((t) => t.archived).map((t) => String(t.id)));
  return {
    from: linked.from,
    started: at.map((t) => ({ id: t.id, title: titleOf(t.id), of: t.parent === String(chain) ? "" : now(t.id)?.ofWords || `Thread of ${titleOf(t.parent)}` })),
    archived: linked.started.filter((t) => !live.has(String(t.id)) && (marked.has(String(t.id)) || !!now(String(t.id))?.archived)).map((t) => ({ id: String(t.id), title: t.title })),
  };
}

/**
 * A chat archived or brought back, as the page heard it (the feed's `settings` word: `archived`, `unarchived`): each of
 * the page's chats that names it among the threads its transcript read (`threads.started`) holds it so, as the server's
 * next read says it (sessions/service.js `threadsNamed`: `archived: true`, or none) — `threadsUnder` leaves it out, or
 * lists it again. → whether any chat named it.
 * @param {Iterable<{ threads?: { started?: { id: string, archived?: boolean }[] } | null } | null | undefined>} chats
 * @param {string} chain @param {boolean} archived
 */
export function holdArchived(chats, chain, archived) {
  let named = false;
  for (const c of chats) {
    for (const t of c?.threads?.started || []) {
      if (String(t?.id) !== String(chain)) continue;
      named = true;
      if (archived) t.archived = true;
      else delete t.archived;
    }
  }
  return named;
}

/**
 * Whether a thread's branch is merged: its place is apart from its base on a branch that has commits of its own
 * (`fresh` false: its reflog says it moved since it was made), every one of them in its base (nothing ahead), and
 * nothing uncommitted — as the Changes pane says "merged into main" (panes/changes-data.js). Not where git has not said.
 * @param {any} p  a place as `/git/where?apart=1` reads one, or null
 */
export function mergedOf(p) {
  return !!p?.ok && !!p.base && !p.onBase && !!p.branch && p.ahead === 0 && p.fresh === false && !(Number(p.uncommitted?.files) > 0);
}

/** Two folders as one, whatever their slashes, case and trailing slash. @param {string} a @param {string} b */
const sameFolder = (a, b) => {
  const k = (/** @type {string} */ f) => String(f || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return !!a && !!b && k(a) === k(b);
};

/**
 * Whether a thread has nothing to merge (the owner's of 12-02): it works in its lead's folder — the same folder, or the
 * same place git names —, or its branch has no commits off its base — the base itself, or a branch made and never moved
 * —, with nothing uncommitted in a place of its own. Not where git has not said.
 * @param {ChatNow} t @param {ChatNow | null} lead
 */
export function nothingToMerge(t, lead) {
  if (lead && sameFolder(t.cwd, lead.cwd)) return true;
  const p = t.place;
  if (!p?.ok) return false;
  if (lead?.place?.ok && p.place && p.place === lead.place.place) return true;
  if (Number(p.uncommitted?.files) > 0) return false;
  return !!p.base && (!!p.onBase || (p.ahead === 0 && p.fresh === true));
}

/**
 * The request a card shows of a thread's asks (desk-inbox.js `readAsks`, its own turn's first): the first one Allow once
 * and Deny answer here — a permission whose command it shows whole —, else the first; null for none. A permission names
 * the command it would run ("Asks to run"); one with none to show, or a question, says its own words.
 * @param {readonly import("../desk-inbox.js").DeskAsk[]} asks
 * @returns {CardAsk | null}
 */
export function askShown(asks) {
  /** @param {import("../desk-inbox.js").DeskAsk} a */
  const here = (a) => a.kind === "permission" && !a.apart && a.options.some((o) => o.id === "allow") && a.options.some((o) => o.id === "deny");
  const a = asks.find(here) || asks[0];
  if (!a) return null;
  const answerable = here(a);
  return {
    id: a.id,
    head: a.kind === "permission" && a.command ? "Asks to run" : a.question || (a.kind === "permission" ? "Asks your leave" : "Asks you"),
    command: a.command,
    answerable,
    apart: answerable ? "" : a.apart || "Answer it in its chat",
  };
}

/**
 * The newest letter a thread wrote to the chat whose agent started it, among that chat's letters (thread-letters.js
 * `LetterRow`); null for none.
 * @param {readonly import("./thread-letters.js").LetterRow[]} letters @param {string} thread
 */
export function lastLetterFrom(letters, thread) {
  let best = /** @type {import("./thread-letters.js").LetterRow | null} */ (null);
  for (const l of letters || []) if (l?.way === "in" && String(l.with?.id) === String(thread) && (!best || Number(l.at) >= Number(best.at))) best = l;
  return best;
}

/** How many agents a thread runs, in words ("2 agents"); "" for none. @param {number} n */
export const agentsWords = (n) => (n > 0 ? count(n, "agent") : "");

/**
 * A thread's card (`ThreadCard`). Its name and maker are its chat's; drawn under another chat than its starter — that
 * one archived —, it says whose thread it is as the left bar says it (labels.js `threadOfWords`); model · runner are what
 * its turn runs or ran on, its effort as it was started, and who runs it ("GPT-5.5 · high · Codex"); its branch as git
 * names it, merged or not (`mergedOf`); its request where it waits on you and one was read (`askShown`), else its last
 * letter to its lead — one whose words could not be read says so (thread-letters.js `letterNote`); its agents at work
 * by their makers; Archive where it is done with nothing left to merge (`mergedOf`, `nothingToMerge`). A thread on
 * another machine (`ChatNow.there`): its state there in its pill (`THERE_WORDS`), where it runs and what keeps it
 * (`thereLine`), the branch its work comes back onto here, no request — its questions are answered there —, Bring back
 * where it rests with a branch, and Archive where it rests with nothing come onto that branch: archiving it archives its
 * chat there too, and leaves its branch.
 * @param {{ at: ThreadAt, now: ChatNow, lead: ChatNow | null, started: { on: import("./makers.js").RanOn | null, effort: string | null, title?: string } | null,
 *   letter: import("./thread-letters.js").LetterRow | null, asks: readonly import("../desk-inbox.js").DeskAsk[], runner: string }} x
 *   `started`: its row on its starter's card of the threads it started; `runner`: thread-letters.js `runnerWords`
 * @returns {ThreadCard}
 */
export function threadCardFacts(x) {
  const t = x.now;
  const on = t.on || x.started?.on || null;
  const title = t.title || x.started?.title || "";
  const w = startedRowWords({ id: x.at.id, title, on, effort: x.started?.effort ?? null, mode: null }, x.runner);
  const there = t.there || null;
  const merged = there ? false : mergedOf(t.place);
  const ask = t.state === "needs" && !there ? askShown(x.asks) : null;
  const l = ask ? null : x.letter;
  return {
    id: x.at.id,
    step: x.at.step,
    maker: w.maker,
    title: w.title,
    of: x.at.under && x.at.under !== x.at.parent ? t.ofWords || `Thread of ${x.lead?.title || "another chat"}` : "",
    sub: w.sub,
    branch: there ? there.branch || "" : t.place?.ok ? branchWords(t.place) : "",
    merged,
    state: t.state,
    stateWords: there ? THERE_WORDS[there.state] : STATE_WORDS[t.state],
    ask,
    letter: l?.words ? String(l.text || "").trim() : "",
    letterNote: l ? (l.words ? "" : letterNote(l)) : "",
    agents: t.agents.map((on) => makerOf(on)),
    agentsWords: agentsWords(t.agents.length),
    // A thread on another machine whose machine is away may be at work there still: an archive would stop it once that
    // machine answers (rt5's second read).
    archivable: t.state === "done" && (there ? !there.came && there.state !== "away" : merged || nothingToMerge(t, x.lead)),
    there: there ? { machine: there.machine, chat: there.chat, state: there.state, line: thereLine(there), bring: !!there.branch && there.state === "rests" } : null,
  };
}

/**
 * What the person's Bring back came to (POST /sessions/:id/bring-back), in its card's line: nothing new since its work
 * last came; its work onto its branch, with how many files git's conflict markers hold and how many stay off it; or,
 * refused, why and whether Filament can retry.
 * @param {any} r  the route's answer, or its refusal's body
 * @returns {{ words: string, ok: boolean }}
 */
export function broughtWords(r) {
  if (!r?.ok) {
    const why = String(r?.error || r?.why || "it was refused").replace(/\.$/, "");
    return { words: `Not brought back: ${why}.${r?.again ? " Filament retries pending work when the thread is idle." : ""}`, ok: false };
  }
  const branch = r.branch || "its branch";
  const omitted = (r.left?.length || 0) + (r.leftMore || 0);
  const grouped = Array.isArray(r.tips) && r.tips.length;
  const scope = grouped ? branch + " in " + r.tips.length + (r.tips.length === 1 ? " repository" : " repositories") : branch;
  if (!grouped && !r.moved && !omitted && !r.marked?.length) return { words: `Nothing new came: ${branch} holds what it changed there.`, ok: true };
  if (!grouped && r.moved) {
    const marked = r.marked?.length ? "; git's conflict markers in " + count(r.marked.length, "file") : "";
    const left = omitted ? "; " + count(omitted, "file") + (omitted === 1 ? " stays" : " stay") + " off it" : "";
    return { words: `Its work came onto ${branch}${marked}${left}. Look at it before you merge it.`, ok: true };
  }
  const result = r.moved ? "Review " + scope + " before merging." : "No new commits on " + scope + ".";
  const marked = r.marked?.length ? " Check conflict markers in " + count(r.marked.length, "file") + "." : "";
  const left = omitted ? " Filament left out " + count(omitted, "file") + "." : "";
  return { words: result + marked + left, ok: true };
}

/**
 * What the header's Threads button's dot says: the thread that needs you by its name, or how many do; null while none
 * does.
 * @param {readonly { title: string, state: ThreadState }[]} cards
 */
export function threadsMark(cards) {
  const waiting = cards.filter((c) => c.state === "needs");
  if (!waiting.length) return null;
  return waiting.length === 1 ? `${waiting[0].title || "A thread"} needs you` : `${waiting.length} threads need you`;
}

/** What the Agents tab's line on a chat's threads opens, in its tooltip. */
export const THREADS_LINE_OPENS = "The Threads pane beside the chat: a card for each thread, with its state and its last letter";

/**
 * The Agents tab's line on a chat's threads (the owner's of 12-02: threads stay chats of their own, and the tab that
 * lists everyone working for the chat points to them): as many as the Threads button counts — those it started and
 * theirs, so it says the chat "has" them —, and how many of them need you; its tooltip says what it opens and names the
 * one that waits, as the button's dot does (`threadsMark`). Null while the chat has none.
 * @param {readonly { title: string, state: ThreadState }[]} cards
 * @returns {{ words: string, title: string } | null}
 */
export function threadsLine(cards) {
  if (!cards.length) return null;
  const waiting = cards.filter((c) => c.state === "needs").length;
  const mark = threadsMark(cards);
  return {
    words: `This chat also has ${count(cards.length, "thread")}${waiting ? ` · ${waiting} ${waiting === 1 ? "needs" : "need"} you` : ""}`,
    title: mark ? `${THREADS_LINE_OPENS}. ${mark}` : THREADS_LINE_OPENS,
  };
}
