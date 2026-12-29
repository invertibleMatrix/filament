// @ts-check
// How much of each coding agent's plan is left, what spends it now and when it resets, in the words of the Library's
// Accounts & limits (library/accounts.js) and of the phone's app. What one account says of itself is lib/accounts.js's
// (src/ui/lib); this is what a page of all of them says. No page and no request.
import {
  accountState, coveredWords, extraWords, fullestOf, glanceOf, hasRoom, maskEmail, notYetWords, othersOf, percentWords,
  reachedWords, readsAs, signedInUnnamed, toneOf, untilWords, whenWords, whoOf, windowName,
} from "../../lib/accounts.js";

/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */
/** @typedef {import("../../lib/accounts.js").AccountView} AccountView */
/** @typedef {import("../../lib/accounts.js").WindowView} WindowView */
/** @typedef {import("./now.js").NowRow} NowRow */
/** @typedef {import("./makers.js").RanOn} RanOn */

/**
 * One thing spending an account now: a chat at work or waiting for you, or an agent at work for one. `role`: a chat
 * another chat's agent started is a `thread` (lib/now.js `NowRow`'s `threadOf`); a chat whose agents work beside it, or
 * whose threads work or wait for you, is their `lead`; a sub-agent an `agent`; "" for a chat alone. `row`: the Now row
 * it opens.
 * @typedef {{ key: string, title: string, on: RanOn, run: boolean, waits: boolean, role: "lead" | "thread" | "agent" | "", row: NowRow }} Spender
 */

/** How long a reading stands before the page's opening checks it again. */
export const STALE_MS = 10 * 60_000;
const DAY = 86_400_000;
/** How many resets the side lists. */
const RESETS_SHOWN = 8;

/** The agents whose plans report windows, which a check reads (lib/accounts.js `checkWords`). @param {AgentRow} r */
export const readsWindows = (r) => r.agent === "claude-code" || r.agent === "codex" || r.type === "codex" || r.agent === "antigravity-acp" || r.agent === "grok-build";

/** Whether an agent has more than one account on. @param {AgentRow[]} rows @param {AgentRow} r */
const several = (rows, r) => rows.filter((x) => x.agent === r.agent && x.type === r.type && !x.off).length > 1;
/** An account where its agent is the page's context: its own name where its agent has several ("Work"), else its agent's. @param {AgentRow[]} rows @param {AgentRow} r */
export const shortName = (rows, r) => (several(rows, r) ? r.label : r.agentName);
/** An account by its agent and, where that agent has several, its own name: "Claude Code · Work". @param {AgentRow[]} rows @param {AgentRow} r */
export const cardName = (rows, r) => (several(rows, r) ? `${r.agentName} · ${r.label}` : r.agentName);

/**
 * Where an even pace through a window would be by now, 0..1: how much of its length has gone since it began — its
 * reset less its length. Null where its length or its reset isn't said, or it isn't under way.
 * @param {WindowView} w @param {number} now
 */
export function evenPace(w, now) {
  if (w.resetsAt == null || !w.windowMins) return null;
  const len = w.windowMins * 60_000;
  const f = (now - (w.resetsAt - len)) / len;
  return f > 0 && f < 1 ? f : null;
}

/**
 * When a window resets, as its bar says it: "Resets 3:40 PM · in 2 h 14 m" within the day, "Resets Thu 9:00 AM"
 * further off; "Back …" where it is spent (`readsAs`: one extra usage covers still resets). "" with no reset ahead.
 * @param {AccountView} a @param {WindowView} w @param {number} now
 */
export function resetLine(a, w, now) {
  if (w.resetsAt == null || w.resetsAt <= now) return "";
  const soon = w.resetsAt - now < DAY ? ` · in ${untilWords(w.resetsAt - now)}` : "";
  return `${readsAs(a, w) === "spent" ? "Back" : "Resets"} ${whenWords(w.resetsAt, now)}${soon}`;
}

/** Whether an account reads spent: a window spent that extra usage doesn't cover, or its plan stopped. @param {AccountView} a */
export const spentNow = (a) => {
  const reads = readsAs(a, fullestOf(a));
  return reads === "spent" || (a.spent && reads !== "covered");
};

/**
 * The line under an account's bars, the one that matters most, or null: a spent plan — until when, why where Codex said
 * more, and the agent's other accounts a chat can switch to —; extra usage covering a spent window; the window its pace
 * runs out before its reset; Codex's reset credits; Claude's extra usage.
 * @param {AgentRow[]} rows @param {AgentRow} r @param {number} now
 * @returns {{ icon: string, tone: "" | "warn" | "error", text: string } | null}
 */
export function footOf(rows, r, now) {
  const a = r.account;
  if (!a) return null;
  if (spentNow(a)) {
    const until = a.freeAt != null && a.freeAt > now ? `Spent until ${whenWords(a.freeAt, now)}.` : "Spent.";
    const why = reachedWords(a.reached);
    const to = othersOf(rows, r).filter(hasRoom).map((x) => shortName(rows, x));
    const on = to.length ? ` A chat on this account can switch to ${to.join(" or ")} from its account pill.` : "";
    return { icon: "clock3", tone: "error", text: `${until}${why ? ` ${why}` : ""}${on}` };
  }
  const covered = coveredWords(a);
  if (covered) return { icon: "circleAlert", tone: "warn", text: covered };
  const paced = a.windows.filter((w) => w.state !== "reset" && w.pace != null && w.pace > now).sort((x, y) => Number(x.pace) - Number(y.pace))[0];
  if (paced?.pace != null) return { icon: "circleAlert", tone: "warn", text: `At this pace, its ${windowName(paced)} runs out around ${whenWords(paced.pace, now)}.` };
  const credits = a.resetCredits?.available || 0;
  if (credits > 0) {
    const ends = a.resetCredits?.nextExpiresAt;
    const expires = ends ? ` · ${credits === 1 ? "it expires" : "the first expires"} ${new Date(ends).toLocaleDateString([], { month: "short", day: "numeric" })}` : "";
    return { icon: "rotateCcw", tone: "", text: `${credits} reset credit${credits === 1 ? "" : "s"}, saved for when the plan is spent${expires}` };
  }
  if (a.extra && !a.extra.off && a.extra.enabled !== false) {
    const [word, line] = extraWords(a.extra, now);
    return { icon: "zap", tone: "", text: `Extra usage: ${word.toLowerCase()}${line ? ` · ${line}` : ""}` };
  }
  return null;
}

/**
 * What spends each account now, as Now's rows say it (lib/now.js): its chats at work or waiting for you, and the
 * agents at work for them, each under the upstream its turn runs on (`ranOn.upstream`) — one of `accounts`. A Space's
 * button and a chat that only stays are none of them.
 * @param {{ needs?: readonly NowRow[], works?: readonly NowRow[] } | null | undefined} groups @param {Set<string>} accounts
 * @returns {Map<string, Spender[]>}
 */
export function spendersOf(groups, accounts) {
  /** @type {Map<string, Spender[]>} */
  const out = new Map();
  /** @param {string | null | undefined} upstream @param {Spender} s */
  const put = (upstream, s) => {
    if (!upstream || !accounts.has(upstream)) return;
    const list = out.get(upstream) || [];
    list.push(s);
    out.set(upstream, list);
  };
  const going = [...(groups?.needs || []), ...(groups?.works || [])].filter((r) => !r.space && !r.stay);
  // The chats whose threads are at work or wait for you: each leads them, as one whose agents work beside it does.
  const leading = new Set(going.flatMap((r) => (!r.thread && r.threadOf ? [r.threadOf] : [])));
  for (const r of going) {
    const waits = r.group === "needs";
    const agents = (r.under || []).filter((l) => l.thread && l.ranOn);
    if (r.ranOn) put(r.ranOn.upstream, { key: r.key, title: r.title, on: r.ranOn, run: !waits, waits, role: r.thread ? "agent" : r.threadOf ? "thread" : agents.length || leading.has(r.chain) ? "lead" : "", row: r });
    for (const l of agents) put(l.ranOn?.upstream, { key: `${r.key}/${l.key}`, title: l.name, on: /** @type {RanOn} */ (l.ranOn), run: true, waits: false, role: "agent", row: r });
  }
  return out;
}

/**
 * What spends an account, counted — its threads, its other chats, its agents —: "1 thread and 1 chat on it now",
 * "3 chats and 2 agents on it now", "nothing on it now". @param {Spender[]} list
 */
export function spendWords(list) {
  const threads = list.filter((s) => s.role === "thread").length;
  const agents = list.filter((s) => s.role === "agent").length;
  const chats = list.length - threads - agents;
  const parts = [threads ? `${threads} thread${threads === 1 ? "" : "s"}` : "", chats ? `${chats} chat${chats === 1 ? "" : "s"}` : "", agents ? `${agents} agent${agents === 1 ? "" : "s"}` : ""].filter(Boolean);
  return parts.length ? `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]} on it now` : "nothing on it now";
}

/**
 * The resets ahead across every account on, soonest first: when, whose and which windows — an account's windows that
 * reset together said once —, and whether one of them is spent.
 * @param {AgentRow[]} rows @param {number} now
 * @returns {{ at: number, words: string, spent: boolean }[]}
 */
export function resetsAhead(rows, now) {
  /** @type {Map<string, { at: number, who: string, names: string[], spent: boolean }>} */
  const by = new Map();
  for (const r of rows) {
    const a = r.account;
    if (r.off || !a || accountState(r) !== "in") continue;
    for (const w of a.windows) {
      if (w.state === "reset" || w.resetsAt == null || w.resetsAt <= now) continue;
      const key = `${r.upstream}|${Math.round(w.resetsAt / 60_000)}`;
      const at = by.get(key) || { at: w.resetsAt, who: shortName(rows, r), names: [], spent: false };
      at.names.push(String(w.label).replace(/ · /g, " ").replace(/^(?:Weekly|Monthly|Daily)\b/, (s) => s.toLowerCase()));
      at.spent ||= readsAs(a, w) === "spent";
      by.set(key, at);
    }
  }
  return [...by.values()].sort((x, y) => x.at - y.at).slice(0, RESETS_SHOWN).map((x) => ({ at: x.at, words: `${x.who} · ${x.names.join(", ")}`, spent: x.spent }));
}

/** An account's fullest window in a tag: "Weekly Opus 81%", "5-hour spent"; why its plan stopped where no window says it. @param {AccountView} a */
export function tagOf(a) {
  const w = fullestOf(a);
  if (!w) return a.spent ? { text: glanceOf(a).figure, tone: "error" } : null;
  const reads = readsAs(a, w);
  const name = String(w.label).replace(/ · /g, " ");
  return { text: reads === "spent" ? `${name} spent` : reads === "covered" ? `${name}: extra usage` : `${name} ${percentWords(w)}`, tone: toneOf(reads) };
}

/**
 * A window as its bar draws it: how full, 0..100, where an even pace would be by now (none once it is spent), its share
 * in words, and its tone. @param {AccountView} a @param {WindowView} w @param {number} now
 */
export function barOf(a, w, now) {
  const reads = readsAs(a, w);
  return {
    share: w.state === "spent" ? 100 : w.usedPercent == null ? 0 : Math.max(0, Math.min(100, Number(w.usedPercent))),
    pace: reads === "spent" ? null : evenPace(w, now),
    figure: w.state === "spent" && w.usedPercent == null ? "spent" : percentWords(w),
    tone: toneOf(reads),
  };
}

/** Who an account runs as, in a few words: its organization, else its email masked; "Signed in" where it names nobody. @param {AgentRow} r */
export function whoWords(r) {
  const id = whoOf(r);
  return id?.organization || (id?.email ? maskEmail(id.email) : signedInUnnamed(r.account) ? "Signed in" : "");
}

/** Why an account on shows no window of its plan. @param {AgentRow} r */
export function quietWords(r) {
  const a = r.account;
  if (r.here === false) return "Its program isn't on this computer: Settings › Coding agents brings it back.";
  switch (accountState(r)) {
    case "signing": return `Signing in · ${r.signingIn?.name || ""}`;
    case "out": return r.ways.length || !r.login ? "Nobody is signed in." : `Nobody is signed in. Run ${r.login} in a terminal, then Check now.`;
    case "unknown": return r.says === false ? "It doesn't say which account it runs on." : "Not heard from yet.";
  }
  if (a?.noWindows) return /[.!?]$/.test(a.noWindows) ? a.noWindows : `${a.noWindows}.`;
  return signedInUnnamed(a) && r.says === false ? "Signed in. It doesn't say which account, or how much is left." : notYetWords(r);
}
