// @ts-check
// Chats and their threads in the lists: how long ago, whose thread, how many are done, and which fold under which.
import { possessive } from "../labels.js";

/**
 * A chat row's last moment, in ms: the sessions list's `lastAt`, else a `when` that names a time (a row this page
 * drew before the archive had it). A day alone (`YYYY-MM-DD`) is no moment: 0, never UTC midnight.
 * @param {{ lastAt?: unknown, when?: unknown } | null | undefined} s
 */
export function rowMoment(s) {
  const at = Number(s?.lastAt);
  if (at > 0) return at;
  const when = String(s?.when ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(when.trim()) ? 0 : Date.parse(when) || 0;
}

/**
 * An age in one word, as of `at` (now, unless the caller's clock says otherwise). Date-only stamps (`YYYY-MM-DD` from the
 * sessions list) are calendar days, not UTC midnight. @param {string | null | undefined} when @param {number} [at]
 */
export function sessionAge(when, at = Date.now()) {
  if (!when) return "";
  const s = String(when).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, mo, d] = s.split("-").map(Number);
    const then = new Date(y, mo - 1, d);
    const now = new Date(at);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((today.getTime() - then.getTime()) / 86400000);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 30) return `${days}d`;
    return `${Math.round(days / 30)}mo`;
  }
  const iso = s.includes("T") ? s : s.replace(" ", "T") + (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? "" : "Z");
  const ms = at - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "";
  const m = Math.round(ms / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const hr = Math.round(m / 60);
  if (hr < 24) return `${hr}h`;
  const d = Math.round(hr / 24);
  if (d < 30) return `${d}d`;
  return `${Math.round(d / 30)}mo`;
}

/**
 * Who holds a session's turn, in the sidebar spinner's words and the waiting queue's (Facade D11/D13): the holder's
 * own name working — "Codex is working"; a coding agent's turn of its own (HarnessV3-ACP AC3-9) says so. The page
 * maps no ids; an unnamed holder reads "another window".
 * @param {{ label?: string | null, client?: string | null, own?: { agent: string } | null } | null | undefined} holder
 */
export function workingWords(holder) {
  return `${(holder && (holder.label || holder.client)) || "another window"} is working${holder?.own ? " on its own" : ""}`;
}

/**
 * A chat another machine's agents started here (the remote-agents plan's s-ui), as its sidebar row and its header say
 * it, from the sessions list's `fromAgents`: whose agents — "From MacBook's agents", "From another machine's agents"
 * once this machine keeps no name of them —; started as the thread of a chat there (`lead`), whose: "Thread of Build
 * the login flow on MacBook". Nothing for any other chat, nor for a thread one of theirs started beside itself, which is
 * that chat's (`threadOfWords`).
 * @param {{ threadOf?: string | null, fromAgents?: { name: string | null, lead?: { chat: string, title: string } } | null } | null | undefined} s
 */
export function fromAgentsWords(s) {
  const f = s?.fromAgents;
  if (!f || (s.threadOf && !f.lead)) return "";
  if (f.lead) return `Thread of ${f.lead.title || "a chat"} on ${f.name || "another machine"}`;
  return `From ${f.name ? possessive(f.name) : "another machine's"} agents`;
}

/**
 * A thread's byline where it stands apart from the chat that started it (`threadsNested`): "Thread of Build the login
 * flow", that chat named as the list names it — one archived, as the sessions list's `threadOfName` names it —; "" for a
 * chat that is no thread.
 * @param {{ threadOf?: string | null, threadOfName?: string | null } | null | undefined} s
 * @param {{ id: string, title?: string | null, preview?: string | null }[] | Map<string, { id: string, title?: string | null, preview?: string | null }>} sessions
 */
export function threadOfWords(s, sessions) {
  if (!s?.threadOf) return "";
  const id = String(s.threadOf);
  const from = sessions instanceof Map ? sessions.get(id) : (sessions || []).find((x) => String(x.id) === id);
  return `Thread of ${from?.title || from?.preview || s.threadOfName || "another chat"}`;
}

/** A lead's finished line's words (`threadsFinished`; Now's group too): "12 finished", "1 finished". @param {number} n */
export function finishedWords(n) {
  return `${n} finished`;
}

/**
 * The marks a folded lead's row shows of its threads (screen 8: "A badge on the marks shows when a folded thread is
 * waiting for you or has failed"): `max` at most, those that wait for you first, then those that failed, then those at
 * work, then the rest, each in the list's order; and its words — how many threads, and how many of them wait, failed or
 * work.
 * @template {{ badge: "needs" | "err" | null, run: boolean }} M
 * @param {M[]} marks  each thread's, in the order the lead draws them open
 * @param {number} max
 * @returns {{ shown: M[], said: string }}
 */
export function threadsFolded(marks, max) {
  const rank = (/** @type {M} */ m) => (m.badge === "needs" ? 0 : m.badge === "err" ? 1 : m.run ? 2 : 3);
  const shown = marks.map((m, i) => ({ m, i })).sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).slice(0, max).map((x) => x.m);
  const waits = marks.filter((m) => m.badge === "needs").length;
  const failed = marks.filter((m) => m.badge === "err").length;
  const works = marks.filter((m) => !m.badge && m.run).length;
  const said = [
    `${marks.length} thread${marks.length === 1 ? "" : "s"}`,
    waits ? `${waits} ${waits === 1 ? "waits" : "wait"} for you` : "",
    failed ? `${failed} failed` : "",
    works ? `${works} working` : "",
  ].filter(Boolean).join(" · ");
  return { shown, said };
}

/** A folded project's marks in words (rules/marks.js `stackOf`). @param {{ waits: number, works: number }} n */
export const projectFoldedWords = ({ waits, works }) =>
  [waits ? `${waits === 1 ? "A chat" : `${waits} chats`} in it ${waits === 1 ? "waits" : "wait"} for you` : "", works ? `${works} working in it` : ""].filter(Boolean).join(" · ");

/**
 * The chats linked to the one shown by a thread (core/threads.js), as its header's chip names them: the one whose agent
 * started it, and those its own agent started. Read from its transcript (`read`: every one, whatever the list holds) and
 * from the sessions list's `threadOf` (a thread started since the read); each named as the list names it now, else as
 * the read did. A thread of a chat on another machine (`machine` in the read, `fromAgents.lead` in the list) names it
 * as that machine's agents did, with that machine (`ThereMachine`): never a chat of this machine's; and as its letters
 * here name it (`key`), where the read says it.
 * @param {string | null | undefined} chain  the chat shown's
 * @param {{ from?: { id: string, title?: string, machine?: string, machineId?: string, key?: string } | null, started?: { id: string, title?: string }[] } | null | undefined} read
 * @param {any[]} sessions  the sessions list's rows
 * @returns {{ from: { id: string, title: string, machine?: import("../labels.js").ThereMachine, key?: string } | null, started: { id: string, title: string }[] }}
 */
export function threadsLinked(chain, read, sessions) {
  const id = chain ? String(chain) : "";
  if (!id) return { from: null, started: [] };
  const rows = new Map((sessions || []).map((s) => [String(s.id), s]));
  /** @type {Map<string, string>} */
  const titled = new Map([...(read?.from ? [read.from] : []), ...(read?.started || [])].map((t) => [String(t.id), String(t.title || "")]));
  /** @param {string} at */
  const named = (at) => ({ id: at, title: String(rows.get(at)?.title || rows.get(at)?.preview || titled.get(at) || "another chat") });
  const listed = (sessions || []).filter((s) => String(s.threadOf || "") === id).map((s) => String(s.id));
  const started = [...new Set([...listed, ...(read?.started || []).map((t) => String(t.id))])].map(named);
  // A lead on another machine: as the read names it, else as the list's row does.
  const agents = rows.get(id)?.fromAgents;
  const far = typeof read?.from?.machine === "string" ? read.from : null;
  if (far || agents?.lead) {
    const title = String((far ? far.title : agents.lead.title) || "") || "a chat";
    const machine = { id: String((far ? far.machineId : agents.machineId) || "").toLowerCase(), name: String((far ? far.machine : "") || agents?.name || "") || "another machine" };
    return { from: { id: String(far ? far.id : agents.lead.chat), title, machine, ...(far?.key ? { key: String(far.key) } : {}) }, started };
  }
  const from = read?.from?.id || rows.get(id)?.threadOf || null;
  return { from: from ? named(String(from)) : null, started };
}
