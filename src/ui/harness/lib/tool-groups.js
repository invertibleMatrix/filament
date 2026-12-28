// @ts-check
// How a turn's tool calls stand together: which fold into one row, and the words that row says of them. The desktop's
// rows (conversation/tools/render.js `roundRows`) and the phone's group by these. Pure.
import { WORDS } from "./words.js";
import { toolWords } from "./labels.js";
import { argsOf, familyOf, kindOfStub, leftRunning, line, namedByTool, pictured } from "./tool-calls.js";

/**
 * A box's calls that draw a row. A plan call (the loop's `plan`, any vocabulary's: Claude's TaskCreate) is shown as the
 * Todo card built from the run's newest `plan` event; its stub would say the same thing twice. So is one whose round's
 * plan a later round's card shows (`planLater`, labels.js). The stub stays when no plan event landed (a plan call that
 * failed), so the call is never invisible.
 * @param {any} cell @returns {any[]}
 */
export function shownCalls(cell) {
  const planCall = (/** @type {any} */ t) => t.card?.kind === "todo" || String(t.name).toLowerCase() === "plan";
  const carded = !!(cell.plan?.length || cell.planLater);
  return cell.order.map((/** @type {string} */ id) => cell.tools.get(id)).filter((/** @type {any} */ t) => t && !(carded && planCall(t)));
}

/** What a group of one family holds, in counts: its files and searches, its files and lines, its commands. @param {any[]} tools @param {string} family */
export function groupSummary(tools, family) {
  if (family === "explore") {
    const reads = tools.filter((t) => kindOfStub(t) === "read");
    const files = new Set(reads.map((t) => t.card?.subject ?? argsOf(t).path)).size;
    const searches = tools.length - reads.length;
    return [files ? `${files} file${files === 1 ? "" : "s"}` : "", searches ? `${searches} search${searches === 1 ? "" : "es"}` : ""].filter(Boolean).join(" · ");
  }
  if (family === "changes") {
    const files = new Set(tools.map((t) => t.card?.subject ?? argsOf(t).path).filter(Boolean));
    const n = files.size || tools.length;
    const added = tools.reduce((s, t) => s + (Number(t.added) || 0), 0);
    const removed = tools.reduce((s, t) => s + (Number(t.removed) || 0), 0);
    const counts = [added ? `+${added}` : "", removed ? `−${removed}` : ""].filter(Boolean).join(" ");
    return `${n} file${n === 1 ? "" : "s"}${counts ? ` ${counts}` : ""}`;
  }
  return `${tools.length} command${tools.length === 1 ? "" : "s"}`;
}

/** The most names a group's line gives; the row cuts them where it ends. */
const NAMES_SHOWN = 8;
const leafOf = (/** @type {string} */ path) => path.split(/[\\/]/).filter(Boolean).at(-1) || path;
/** One call as its group's line names it: its file, the words it searched for, what its command is for, or its tool. @param {any} t */
function nameOfCall(t) {
  const key = workCategory(t);
  const a = argsOf(t);
  const subject = String(t.card?.subject ?? a.path ?? a.pattern ?? a.command ?? "").trim();
  if (key === "read" || key === "change") return leafOf(subject);
  if (key === "search") return subject && (!t.card || t.card.title === WORDS.search) ? `“${subject}”` : subject;
  if (key === "command") return String(t.card?.said || subject);
  if (key === "mcp" || key === "other") return namedByTool(t) ? toolWords(String(t.name)).tool : t.card.title;
  return subject;
}
/** What a group's calls were of, each once, in their order. @param {any[]} tools */
export const groupNames = (tools) => [...new Set(tools.map((t) => line(nameOfCall(t))).filter(Boolean))].slice(0, NAMES_SHOWN).join(", ");

/** Filament's own tools with rows of their own: the task graph's and the wait for sub-agents. */
const OWN_TOOLS = new Set(["tasks", "report", "wait"]);

/**
 * Whether a call may join a work row (AC1-6): a hand's call whose family groups, the web's, an MCP server's, a tool
 * Filament does not know. Never one its run's end left running (`leftRunning`), one that shows pictures (`pictured`), a
 * sub-agent, a plan, a question, an image, memory
 * or Filament's own tools: each has a row that says what it is.
 * @param {any} t @param {(family: string) => boolean} on @param {(t: any) => boolean} [alone]
 */
function joinsWork(t, on, alone = () => false) {
  if (leftRunning(t) || pictured(t) || alone(t)) return false;
  const family = familyOf(t);
  if (family) return on(family);
  const kind = kindOfStub(t);
  const name = String(t.name || "").toLowerCase();
  if (kind === "web" || kind === "mcp" || kind === "background") return true;
  return (kind === "other" || kind === null) && !OWN_TOOLS.has(name.replace(/^mcp__filament__/, "")) && !name.startsWith("filament_");
}

/**
 * Where the groups fall in a box's calls. Pure: a family's run is consecutive stubs of one family, a group at length
 * 2. Between the family runs, two or more calls of mixed kinds make a work run (`family: "work"`, AC1-6). A call that
 * runs stands where it will once it ends, so a running round's rows never fold back as a call ends (the owner's of
 * 12-08: "a flash of these tool calls and then the line would collapse into one"); one its run's end left running
 * (`leftRunning`) never joins one, nor one that shows pictures (`pictured`, HarnessV4_Tasks U9). `toggles`
 * (explore/terminal/changes) turns a family's grouping off, its calls' place in a work run too; without it every family
 * groups.
 * `alone`: a call that stands alone besides those — a command whose card the person opened as it ran, while its turn
 * runs (`heldOpen`).
 * @param {{ name: string, state: string, card?: any }[]} tools
 * @param {{ explore?: boolean, terminal?: boolean, changes?: boolean }} [toggles]
 * @param {(t: any) => boolean} [alone]
 * @returns {{ start: number, length: number, family: string }[]}
 */
export function groupRuns(tools, toggles, alone = () => false) {
  const on = (/** @type {string} */ f) => !toggles || /** @type {Record<string, any>} */ (toggles)[f] !== false;
  const apart = (/** @type {any} */ t) => leftRunning(t) || pictured(t) || alone(t);
  /** @type {{ start: number, length: number, family: string }[]} */
  const runs = [];
  let i = 0;
  while (i < tools.length) {
    const family = familyOf(tools[i]);
    if (!family || !on(family) || apart(tools[i])) { i++; continue; }
    let j = i + 1;
    while (j < tools.length && familyOf(tools[j]) === family && !apart(tools[j])) j++;
    if (j - i >= 2) runs.push({ start: i, length: j - i, family });
    i = j;
  }
  const grouped = new Set(runs.flatMap((r) => Array.from({ length: r.length }, (_, k) => r.start + k)));
  /** @type {{ start: number, length: number, family: string }[]} */
  const work = [];
  i = 0;
  while (i < tools.length) {
    if (grouped.has(i) || !joinsWork(tools[i], on, alone)) { i++; continue; }
    let j = i + 1;
    while (j < tools.length && !grouped.has(j) && joinsWork(tools[j], on, alone)) j++;
    if (j - i >= 2) work.push({ start: i, length: j - i, family: "work" });
    i = j;
  }
  return [...runs, ...work].sort((a, b) => a.start - b.start);
}

/** What a call did, for a work row's sentence. @param {any} t */
function workCategory(t) {
  const kind = kindOfStub(t);
  if (kind === "read") return "read";
  if (kind === "search" || kind === "list") return "search";
  if (kind === "write" || kind === "edit") return "change";
  if (kind === "shell" || kind === "background") return "command";
  if (kind === "web") return t.card?.title === "Search the web" || String(t.name).toLowerCase() === "web_search" ? "web" : "fetch";
  // Filament's mcp tool looking for a server's tools or loading them (E49), and Claude Code's ToolSearch doing the same;
  // the mcp tool's call of one is that tool's own.
  if (t.card?.title === "Load tools" || t.card?.title === "Look for tools") return "door";
  if (kind === "mcp") return String(t.name).toLowerCase() === "mcp" ? "door" : "mcp";
  return "other";
}
/** Which of a work row's categories its sentence names first: what changed something before what looked. */
const WORK_RANK = { change: 0, command: 0, read: 1, search: 1, fetch: 1, web: 1, mcp: 1, door: 1, other: 2 };

/** "once", "twice", "3 times". @param {number} n */
const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
/** @param {number} n @param {string} one @param {string} [many] */
const counted = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One category's words. @param {string} key @param {any[]} calls */
function workWords(key, calls) {
  const files = () => new Set(calls.map((t) => t.card?.subject ?? argsOf(t).path).filter(Boolean)).size || calls.length;
  if (key === "read") return `read ${counted(files(), "file")}`;
  if (key === "change") return `changed ${counted(files(), "file")}`;
  if (key === "search") return `searched ${times(calls.length)}`;
  if (key === "command") return `ran ${counted(calls.length, "command")}`;
  if (key === "fetch") return `fetched ${counted(calls.length, "page")}`;
  if (key === "web") return `searched the web ${times(calls.length)}`;
  if (key === "door") {
    const loads = calls.filter((t) => t.card?.title === "Load tools");
    const n = loads.reduce((sum, t) => sum + (String(t.card?.subject || "").split(", ").filter(Boolean).length || 1), 0);
    return loads.length ? `loaded ${counted(n, "tool")}` : `looked for tools ${times(calls.length)}`;
  }
  if (key === "mcp") {
    const servers = [...new Set(calls.map((t) => toolWords(String(t.name)).server || "an MCP server"))];
    return `used ${servers.length > 2 ? `${servers.slice(0, 2).join(", ")} and ${counted(servers.length - 2, "more server")}` : servers.join(" and ")}`;
  }
  return `used ${counted(calls.length, "tool")}`;
}

/**
 * A work row's sentence (AC1-6): what its calls did, the two kinds that matter most named — a change or
 * a command before a read — in the order they first happened, an MCP server's first; the rest counted. "Read 3 files
 * and ran 2 commands"; "Used github, changed 1 file, and made 2 other calls".
 * @param {any[]} tools
 * @returns {string}
 */
export function workSentence(tools) {
  /** @type {Map<string, { key: string, rank: number, first: number, calls: any[] }>} */
  const cats = new Map();
  tools.forEach((t, i) => {
    const key = workCategory(t);
    const c = cats.get(key) || { key, rank: /** @type {Record<string, number>} */ (WORK_RANK)[key] ?? 2, first: i, calls: [] };
    c.calls.push(t);
    cats.set(key, c);
  });
  const named = [...cats.values()].sort((a, b) => a.rank - b.rank || a.first - b.first).slice(0, 2)
    .sort((a, b) => (a.key === "mcp" ? -1 : b.key === "mcp" ? 1 : a.first - b.first));
  const others = tools.length - named.reduce((n, c) => n + c.calls.length, 0);
  const parts = named.map((c) => workWords(c.key, c.calls));
  if (others) parts.push(`made ${others} other call${others === 1 ? "" : "s"}`);
  const s = parts.length <= 2 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * A row of a box as its view drew it: its calls' ids, and the family they stand in together.
 * @typedef {{ ids: string[], family: string | null }} LaidRow
 */

/**
 * Where a box's groups fall, from the rows its calls stood in when drawn last (`was`): its rows only grow (the owner's
 * of 12-08: a row folding back as a call ended snapped the transcript's tail). A row keeps its calls, less one that must
 * stand alone now — it ended showing pictures, it was cut off, or the person opened its card where it stood alone
 * (`alone`) —, which parts the row where it stood, and less one that left the box; a call new since joins the row
 * before it where it would group with it, else starts a row of its own. No row is ever formed again from calls another
 * row holds, so a row the person opened stays the row they opened. With none of its calls drawn before, or those drawn
 * not in the order they were, the groups fall as `groupRuns` finds them. Pure.
 * @param {any[]} tools @param {{ explore?: boolean, terminal?: boolean, changes?: boolean } | undefined} toggles
 * @param {((t: any) => boolean) | undefined} alone @param {LaidRow[] | null} was  rows that may hold calls the box no longer does
 * @returns {{ runs: { start: number, length: number, family: string, from?: string }[], rows: LaidRow[] }}
 */
export function steadyRuns(tools, toggles, alone = () => false, was = null) {
  const on = (/** @type {string} */ f) => !toggles || /** @type {Record<string, any>} */ (toggles)[f] !== false;
  const apart = (/** @type {any} */ t) => leftRunning(t) || pictured(t) || alone(t);
  /** @type {Map<string, number>} */
  const at = new Map(tools.map((t, i) => [String(t.id), i]));
  /** The row each call stood in. @type {Map<string, LaidRow>} */
  const stood = new Map();
  for (const r of was || []) for (const id of r.ids) stood.set(id, r);
  const known = tools.map((t) => String(t.id)).filter((id) => stood.has(id));
  const before = (was || []).flatMap((r) => r.ids).filter((id) => at.has(id));
  if (!known.length || known.some((id, i) => before[i] !== id)) {
    const runs = groupRuns(tools, toggles, alone);
    const starts = new Map(runs.map((r) => [r.start, r]));
    /** @type {LaidRow[]} */
    const rows = [];
    for (let i = 0; i < tools.length;) {
      const r = starts.get(i);
      const n = r ? r.length : 1;
      rows.push({ ids: tools.slice(i, i + n).map((t) => String(t.id)), family: r ? r.family : null });
      i += n;
    }
    return { runs, rows };
  }
  /** Whether a call may stand in a row of `family`. @param {any} t @param {string} family */
  const fits = (t, family) => (family === "work" ? joinsWork(t, on, alone) : familyOf(t) === family && on(family) && !apart(t));
  /** The family a row and a call new since stand in together, or null where the call starts a row. @param {LaidRow} row @param {any} t */
  const together = (row, t) => {
    if (row.family) return fits(t, row.family) ? row.family : null;
    const one = tools[/** @type {number} */ (at.get(row.ids[0]))];
    const family = familyOf(t);
    if (family && familyOf(one) === family && on(family) && !apart(one) && !apart(t)) return family;
    return joinsWork(one, on, alone) && joinsWork(t, on, alone) ? "work" : null;
  };
  /** Each with the row it goes on from (`from`): a call drawn before takes its place in it. @type {(LaidRow & { from: LaidRow | null })[]} */
  const rows = [];
  for (const t of tools) {
    const id = String(t.id);
    const last = rows.at(-1);
    const r = stood.get(id);
    if (r) {
      // It stays in the row it stood in, where it still fits there; one that must stand alone now parts the row.
      const stays = !!r.family && fits(t, /** @type {string} */ (r.family));
      if (stays && last?.from === r) last.ids.push(id);
      else rows.push({ ids: [id], family: stays ? r.family : null, from: stays ? r : null });
      continue;
    }
    const family = last ? together(last, t) : null;
    if (last && family) {
      last.ids.push(id);
      last.family = family;
    } else rows.push({ ids: [id], family: null, from: null });
  }
  const runs = rows
    .filter((r) => r.ids.length > 1)
    .map((r) => ({
      start: /** @type {number} */ (at.get(r.ids[0])), length: r.ids.length, family: /** @type {string} */ (r.family),
      // Part of a row that began with another call: the row it went on from, whose open state is its own (`roundRows`).
      ...(r.from && r.from.ids[0] !== r.ids[0] ? { from: r.from.ids[0] } : {}),
    }));
  return { runs, rows: rows.map((r) => ({ ids: r.ids, family: r.ids.length > 1 ? r.family : null })) };
}
