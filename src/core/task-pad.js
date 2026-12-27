// @ts-check
// The scratch pad of a chat's task graph, as a session holds it (the owner's of 12-27): what the pad says is made by
// task-graph.js `whereText`; here it is read back out of what a session was told, so that it is said once — whole
// where the session has none, only the parts that changed where it has one, and not at all where nothing did. Every
// text that carries a pad goes by the one rule (`padSince`): a turn's start, what comes back after a compaction, a
// handover to another model. Text only, nothing of the graph: the bridges keep what their session holds of it, the
// loop reads it out of its own request.
import { estimateTokens } from "./tokens.js";
import { textOf } from "./wire/flatten.js";

/** The most a pad weighs, whatever the graph holds. */
export const PAD_TOKENS = 800;

/** A pad's first line, and its last. */
export const PAD_HEAD = "[Filament: your scratch pad for this chat's work, written from your tasks in the tasks tool. It is kept outside the conversation, so it stays when your context is compacted. The word in brackets after a task is its id.";
export const PAD_END = "To open any of it, with the tasks tool: show lists the tasks, and with an id gives that one whole. read gives a note by its task's id and its title, or one on the whole work by its title alone. find looks for words in all of it.]";
/** The first and last line of the parts that changed. */
export const PAD_CHANGED = "[Filament: your scratch pad for this chat's work changed since you last read it. Only what changed:";
export const PAD_CHANGED_END = "The rest of it stands as you read it.]";
/** What takes back the pad a session holds, once nothing on it is open: its work ended or closed elsewhere. */
const OVER_HEAD = "[Filament: your scratch pad for this chat's work is empty now.";
const OVER_END = "All that stood on it is done or closed.]";
export const PAD_OVER = `${OVER_HEAD}\n${OVER_END}`;

/** The first and last line of the planner's newest checkpoints, which go behind a pad after a compaction and in a handover. */
export const LEFT_HEAD = "[Filament: where you left off, in your own words, as you kept them with the tasks tool:";
export const LEFT_END = "Those are your newest ones; the tasks tool has each of them whole.]";

/** How each part of a pad opens, in the order they stand. */
export const PAD_PARTS = Object.freeze({
  aim: "The aim:",
  done: "Done:",
  plan: "The plan:",
  now: "Working on now:",
  aside: "Set aside, to come back to:",
  failed: "Failed, for you to decide:",
  next: "Can start now:",
  side: "Can be done side by side:",
  waits: "Waiting on other tasks:",
  notes: "Notes on the whole work:",
});
const LABELS = Object.values(PAD_PARTS);

/**
 * What a session holds of a pad: a print of each part's words, by how it opens — and of each checkpoint that came behind
 * it, by the line that names it ("- t1, …"). @typedef {Record<string, string>} Pad
 */

/** The words' print, short enough to keep with each session (cyrb53, with their length). @param {string} s */
function printOf(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${s.length.toString(36)}.${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** A pad's text from its parts, in their order. @param {readonly string[]} parts */
export const padText = (parts) => [PAD_HEAD, ...parts, PAD_END].join("\n");

/** A checkpoint's line, as it names it: its words stand under it, further in. @param {string} line */
const names = (line) => line.startsWith("- ");

/** The words of each part between a block's first line and its last, by how it opens. @param {string} body @param {(line: string) => string | undefined} opens @returns {Record<string, string>} */
function partsOf(body, opens) {
  /** @type {Record<string, string>} */
  const out = {};
  let at = "";
  for (const line of body.split("\n")) {
    const label = opens(line);
    if (label) out[(at = label)] = line;
    else if (at) out[at] += `\n${line}`;
  }
  return out;
}

/** What Filament says of a graph to its planner: the pad whole, the parts of it that changed, that it is empty, the newest checkpoints. */
const BLOCKS = /** @type {const} */ ([
  { kind: "whole", head: PAD_HEAD, end: PAD_END, opens: (/** @type {string} */ line) => LABELS.find((l) => line.startsWith(l)) },
  { kind: "changed", head: PAD_CHANGED, end: PAD_CHANGED_END, opens: (/** @type {string} */ line) => LABELS.find((l) => line.startsWith(l)) },
  { kind: "over", head: OVER_HEAD, end: OVER_END, opens: () => undefined },
  { kind: "left", head: LEFT_HEAD, end: LEFT_END, opens: (/** @type {string} */ line) => (names(line) ? line : undefined) },
]);

/**
 * Where they stand in a text, in their order.
 * @param {string} text @returns {{ from: number, to: number, kind: "whole" | "changed" | "over" | "left", parts: Record<string, string> }[]}
 */
function padsIn(text) {
  /** @type {ReturnType<typeof padsIn>} */
  const out = [];
  /** Where a block's first line stands by itself from `at` on: words that quote it in a line of their own open none. @param {string} head @param {number} at */
  const opens = (head, at) => {
    let from = text.indexOf(`${head}\n`, at);
    while (from > 0 && text[from - 1] !== "\n") from = text.indexOf(`${head}\n`, from + 1);
    return from;
  };
  for (let at = 0; ; ) {
    const next = BLOCKS.map((b) => ({ b, from: opens(b.head, at) })).filter((x) => x.from >= 0).sort((x, y) => x.from - y.from)[0];
    if (!next) return out;
    const { b, from } = next;
    // Its last line begins at the left: the words of a checkpoint stand further in. One cut short, another begun before
    // its end, says nothing, and those after it are read.
    const body = from + b.head.length, end = text.indexOf(`\n${b.end}`, body), again = opens(b.head, body);
    if (end < 0 || (again >= 0 && again < end)) {
      at = body;
      continue;
    }
    const to = end + 1 + b.end.length;
    out.push({ from, to, kind: b.kind, parts: partsOf(text.slice(body + 1, end), b.opens) });
    at = to;
  }
}

/** Whether a text carries a pad, whole or changed, or checkpoints. @param {string | null | undefined} text */
export const hasPad = (text) => !!text && BLOCKS.some((b) => text.includes(b.head));

/** What it holds of checkpoints alone. @param {Pad | null} held @returns {Pad} */
const kept = (held) => Object.fromEntries(Object.entries(held || {}).filter(([label]) => names(label)));

/** How a part that changed names the tasks of its list that did not. */
const SAME = "- still here, as you read them: ";
/** A word in round brackets after a space, as the pad writes a task's id. */
const ID = / \(([a-z][\w-]*)\)/i;
/** A task's name as the pad says it: a word of its own in round brackets goes in square ones, so the first in round ones is its id. @param {string} name */
export const padName = (name) => ` ${name}`.replace(new RegExp(ID, "gi"), " [$1]").slice(1);
/** The task an item of a part's list is of, by its id; null for a line that says none, which goes whole each time. @param {string} line */
const itemOf = (line) => (names(line) ? (ID.exec(line)?.[1] ?? null) : null);
/** Each item's print by its task's id, in what a session holds of a part: "<print of its other lines> <id>:<print> …". @param {string | undefined} print */
const itemsIn = (print) => new Map((print || "").split(" ").slice(1).map((x) => /** @type {[string, string]} */ ([x.slice(0, x.lastIndexOf(":")), x.slice(x.lastIndexOf(":") + 1)])));
/**
 * The print of a part: its tasks' lines each by itself, so that one that changed is told alone. `was`: the part as the
 * session held it, which the tasks it is only told stand (`SAME`) are read from.
 * @param {string} words @param {string} [was]
 */
function partPrint(words, was) {
  /** @type {string[]} */
  const rest = [];
  /** @type {Map<string, string>} */
  const items = new Map();
  for (const line of words.split("\n")) {
    const id = itemOf(line);
    if (line.startsWith(SAME)) for (const same of line.slice(SAME.length).split(", ")) items.set(same, itemsIn(was).get(same) || "");
    else if (id && !items.has(id)) items.set(id, printOf(line));
    else rest.push(line);
  }
  return [printOf(rest.join("\n")), ...[...items].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, print]) => `${id}:${print}`)].join(" ");
}
/** A part that changed, as a session that holds it as `was` is told it: its tasks whose lines stand, by their ids alone. @param {string} words @param {string | undefined} was */
function partNews(words, was) {
  const had = itemsIn(was);
  /** @type {string[]} */
  const same = [];
  const lines = words.split("\n").filter((line) => {
    const id = itemOf(line);
    if (!id || same.includes(id) || had.get(id) !== printOf(line)) return true;
    same.push(id);
    return false;
  });
  return same.length ? [...lines, `${SAME}${same.join(", ")}`].join("\n") : words;
}

/** @param {Record<string, string>} parts @param {Pad | null} [held] @returns {Pad} */
const printed = (parts, held) => Object.fromEntries(Object.entries(parts).map(([label, words]) => [label, names(label) ? printOf(words) : partPrint(words, held?.[label])]));

/**
 * What a session holds of the pad once it read `text`: the pad in it, or its parts that changed over the one it held;
 * what it held where the text carries none. Null: none — parts that changed say nothing to one that never had it whole.
 * @param {Pad | null | undefined} held @param {string | null | undefined} text @returns {Pad | null}
 */
export function padAfter(held, text) {
  let now = held || null;
  // A pad told whole, or empty, stands for the one before it; the checkpoints the session read, it holds beside each.
  if (hasPad(text)) for (const p of padsIn(String(text))) now = p.kind === "whole" || (p.kind === "over" && now) ? { ...kept(now), ...printed(p.parts) } : p.kind === "left" || padded(now) ? { ...now, ...printed(p.parts, now) } : now;
  return now;
}

/** Whether a session holds a pad, its checkpoints aside. @param {Pad | null | undefined} held */
const padded = (held) => Object.keys(held || {}).some((label) => !names(label));
/** What takes a session's pad back where nothing of the graph is open any more; "" where it holds none. @param {Pad | null | undefined} held */
export const padOver = (held) => (padded(held) ? PAD_OVER : "");

/** A checkpoint's line, by its task, its number and when it was kept (task-graph.js `checkpointsText`). @param {string} id @param {string | number} n @param {string} at */
export const checkpointLine = (id, n, at) => `- ${id}, checkpoint ${n} (${at}):`;
/** How the tasks tool answers a pause, with the checkpoint its caller just wrote, and a start, with the one it handed back. */
const PAUSED = /^Paused (\S+) with its checkpoint \d+, kept behind it as the note "Checkpoint (\d+) · ([^"\n]+)"/;
const RESUMED = /^(\S+)'s checkpoint "Checkpoint (\d+) · ([^"\n]+)", as you left it:$/gm;
/** How the answer to a start begins, whatever came of the first task it names. */
const START = /^(?:Started |Reopened |\S+ waits: )/;
/**
 * What an answer of the tasks tool leaves its caller holding of all this, as Filament would say it: the checkpoint it
 * wrote itself, or was handed back; that nothing is open, once it closed the graph. "" for any other answer.
 * @param {string} answer
 */
export function padAnswered(answer) {
  if (answer.startsWith("Closed the graph: ")) return PAD_OVER;
  const paused = PAUSED.exec(answer), found = paused ? [paused] : START.test(answer) ? [...answer.matchAll(RESUMED)] : [];
  return found.length ? [LEFT_HEAD, ...found.map(([, id, n, at]) => checkpointLine(id, n, at)), LEFT_END].join("\n") : "";
}

/**
 * What a request of the loop's holds of the pad: the pads in its messages, in their order, as Filament put them there —
 * a block of its own on a person's message, what came back after a summary, an answer of the tasks tool
 * (`padAnswered`) — never one quoted in the person's words or another tool's result.
 * @param {readonly any[]} messages  Anthropic's shape @returns {Pad | null}
 */
export function padHeardIn(messages) {
  /** @type {Pad | null} */
  let held = null;
  /** @type {Set<string>} */
  const asked = new Set();
  for (const m of messages)
    for (const b of Array.isArray(m?.content) ? m.content : [{ type: "text", text: m?.content }]) {
      if (b?.type === "tool_use" && b.name === "tasks") asked.add(b.id);
      if (m?.role !== "user") continue;
      if (b?.type === "text" && typeof b.text === "string" && b.text.startsWith("[Filament")) held = padAfter(held, b.text);
      if (b?.type === "tool_result" && asked.has(b.tool_use_id)) held = padAfter(held, padAnswered(textOf(b.content)));
    }
  return held;
}

/** A text without any pad in it, whole or changed. @param {string} text */
export function padGone(text) {
  let out = "", at = 0;
  for (const p of padsIn(text)) {
    out += text.slice(at, p.from);
    at = p.to;
    while (text[at] === "\n") at++;
  }
  return (out + text.slice(at)).trim();
}

/** A part that stands no more, as its change says it. @param {string} label */
const emptied = (label) => `${label} nothing now`;

/** What stands in a hand-back's place for a pad the session holds as it stands: its first line names it. */
const STANDS = "Your scratch pad stands as you last read it.";
/** Whether a hand-back says of the scratch pad only that it stands (`padSince`). @param {string} text */
export const padStands = (text) => text.includes(`<tasks>\n${STANDS}\n</tasks>`);

/**
 * A text for a session that holds a pad already (`held`): each whole pad in it gone where the session has it as it
 * stands, else the parts that changed in its place, a list's own tasks that did not by their ids alone — the whole
 * again only where that is about as short —, and each
 * checkpoint it has gone, by its number and time: one told in part before said where to read it whole. The text as it is where the session holds none. "" where nothing of it is left.
 * @param {string} text @param {Pad | null | undefined} held @returns {string}
 */
export function padSince(text, held) {
  if (!held || !(text.includes(PAD_HEAD) || text.includes(LEFT_HEAD))) return text;
  let out = "", at = 0;
  /** @type {Pad} */
  let has = held;
  for (const p of padsIn(text)) {
    if (p.kind === "changed" || p.kind === "over") continue;
    const was = text.slice(p.from, p.to);
    const changed = Object.entries(p.parts).filter(([label, words]) => (p.kind === "left" ? !(label in has) : has[label] !== partPrint(words))).map(([label, words]) => (p.kind === "left" ? words : partNews(words, has[label])));
    let news = "";
    if (p.kind === "left") news = changed.length ? [LEFT_HEAD, ...changed, LEFT_END].join("\n") : "";
    else if (!padded(has)) news = was;
    else {
      const gone = Object.keys(has).filter((label) => !names(label) && !(label in p.parts) && has[label] !== partPrint(emptied(label))).map(emptied);
      news = changed.length || gone.length ? [PAD_CHANGED, ...changed, ...gone, PAD_CHANGED_END].join("\n") : text.slice(0, p.from).endsWith("<tasks>\n") ? STANDS : "";
      if (estimateTokens(news) >= estimateTokens(was) * 0.8) news = was;
    }
    out += text.slice(at, p.from) + news;
    at = p.to;
    if (!news) {
      while (text[at] === "\n") at++;
      if (text.startsWith("</tasks>", at)) out = out.replace(/\n+$/, "\n");
    }
    has = { ...(p.kind === "whole" ? kept(has) : has), ...printed(p.parts) };
  }
  return (out + text.slice(at)).trim();
}
