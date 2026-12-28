// @ts-check
// What fills a coding agent's window, cut into pieces that say whose they are: the agent's own instructions and tools,
// the files it reads for itself, what Filament put in, the summary its compaction left, the messages, its thinking and
// its tool work. The two readers beside this file (claude.js, codex.js) take the pieces from the session file the agent
// itself writes, which holds each request word for word; a piece keeps where its words stand there, never the words.
import { CONTEXT_HEAD, MESSAGE_HEAD, PROMPT_AGAIN_HEAD, PROMPT_HEAD, STEER_HEAD, UPDATE_HEAD, WAKE_HEAD } from "../../adapters/agents/context.js";
import { hasPad } from "../../core/task-pad.js";
import { estimateTokens } from "../../core/tokens.js";
import { TAIL_HEAD } from "../agent/tool-tail.js";

/**
 * Whose a piece is: `own`, the agent's own instructions and reminders; `tools`, its own tools; `mcp`, the tools of MCP
 * servers other than Filament's; `files`, what it read for itself as it started (AGENTS.md, CLAUDE.md, its skills);
 * `filament`, Filament's words and tools; `summary`, what its compaction left; `person` and `agent`, the messages;
 * `thinking`; `work`, tool calls and their results.
 * @typedef {"own" | "tools" | "mcp" | "files" | "filament" | "summary" | "person" | "agent" | "thinking" | "work"} Part
 */
/**
 * @typedef {object} Piece
 * @property {Part} part
 * @property {string} label  what it is, in a few words
 * @property {number} tokens  estimated
 * @property {string} [ref]  where its words stand in the session file: none for what the agent keeps sealed
 * @property {string} [says]  its first words
 * @property {number} [at]  when it went in
 * @property {boolean} [back]  Filament's words of what a compaction of the agent's took
 */
/** @typedef {{ from: number, to: number, label: string, back?: boolean }} Span  words of Filament's in a text */
/** @typedef {((text: string) => Span[]) & { since?: number }} Mine  Filament's words in a text by the chat's own log of them, and since when it is kept */

/** What each of Filament's blocks is, by its kind (`<filament-context kind="…">`, `<filament-memory kind="…">`). */
const KINDS = Object.freeze({
  briefing: "Memory: the briefing",
  goal: "The goal you set",
  work: "How to work here",
  ask: "How to ask you",
  care: "What to be careful with",
  tasks: "The task graph",
  where: "Its scratch pad",
  "pad-over": "Its scratch pad, empty now",
  parallel: "Working side by side",
  agents: "Its sub-agents",
  "agents-now": "The agents it may start",
  threads: "Threads and sub-agents",
  commits: "Your commit trailer",
  edits: "A note on its Edit and Write",
  uses: "What this project uses",
  environment: "This machine and folder",
  date: "The date",
  instructions: "Instruction files",
  folders: "A folder's instruction files",
  skills: "The skills it may load",
  skill: "A skill you called",
  mcp: "MCP servers",
  "tools-off": "Tools that are off",
  "plugins-said": "Said by plugins as it started",
  "own-artifacts": "Its own artifacts",
});
/** What a kind of block is called: its own name where it has no words here yet. @param {string} kind @param {string} [family] */
export const kindLabel = (kind, family = "context") => {
  if (Object.hasOwn(KINDS, kind)) return KINDS[/** @type {keyof typeof KINDS} */ (kind)];
  const words = kind.replace(/^instructions:.*$/, "instruction files").replace(/[-_]+/g, " ").trim();
  return family === "memory" ? `Memory${words ? `: ${words}` : ""}` : words ? words[0].toUpperCase() + words.slice(1) : "Filament's words";
};

/** Said after the agent compacted its own context: what Filament puts back (sessions/reattach.js, agent/still-open.js). */
const BACK = /You compacted your context (?:just now|before this message|earlier)/;
/** Filament's blocks, each in a tag no words of another's can close (services/memory/brain.js `memoryBlock`). */
const BLOCKS = /<filament-(context|memory)(?:\s+kind="([^"]*)")?[^>]*>[\s\S]*?<\/filament-\1>/g;
/** The lines Filament's words open with where they stand among another's. */
const HEADS = Object.freeze([CONTEXT_HEAD, UPDATE_HEAD, MESSAGE_HEAD, STEER_HEAD, PROMPT_AGAIN_HEAD, PROMPT_HEAD, WAKE_HEAD, TAIL_HEAD, "[Filament: "]);
/** What closes the words said ahead of a prompt (context.js `ahead`). */
const AHEAD_ENDS = "\n\n---\n";

/** @param {string} text @param {number} [n] */
export const firstWords = (text, n = 140) => {
  const s = text.slice(0, n * 4).replace(/<\/?[a-z-]+(?:\s[^>]*)?>/gi, " ").replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
};

/** What Filament's words are, read from the words themselves. @param {string} text */
function wordsLabel(text) {
  if (BACK.test(text.slice(0, 400))) return "What came back after its compaction";
  if (text.startsWith(CONTEXT_HEAD)) return "How to read Filament's context";
  if (text.startsWith(UPDATE_HEAD)) return "What changed in Filament's context";
  if (text.startsWith(TAIL_HEAD)) return "Said beside its tool call";
  if (hasPad(text.slice(0, 400))) return "Its scratch pad";
  if (/envelope/i.test(text.slice(0, 200))) return "Results from other agents";
  if (/background command/i.test(text.slice(0, 120))) return "A background command's result";
  if (/files? you read changed since/i.test(text.slice(0, 200))) return "Files that changed since it read them";
  if (/^\[mem|<filament-memory/i.test(text.trimStart())) return "Memory";
  return "A note as it worked";
}

/**
 * Filament's words in a text that holds another's too: its tagged blocks, the words under one of its heads — to the
 * line that closes them, else to the text's end —, and the words the chat's own log says it put there (`mine`). In
 * order, none over another.
 * @param {string} text @param {Mine} [mine]
 * @returns {Span[]}
 */
export function filamentSpans(text, mine) {
  /** @type {Span[]} */
  const found = mine ? mine(text) : [];
  for (const m of text.matchAll(BLOCKS)) found.push({ from: m.index, to: m.index + m[0].length, label: kindLabel(m[2] || "", m[1]) });
  for (const head of HEADS) {
    for (let at = text.indexOf(head); at >= 0; at = text.indexOf(head, at + head.length)) {
      if (at > 0 && text[at - 1] !== "\n") continue;
      const end = text.indexOf(AHEAD_ENDS, at);
      const to = end < 0 ? text.length : end;
      const words = text.slice(at, to);
      found.push({ from: at, to, label: wordsLabel(words), ...(BACK.test(words.slice(0, 400)) ? { back: true } : {}) });
      break;
    }
  }
  return apart(found);
}

/**
 * Spans laid side by side: one inside another cuts it in parts, so a block keeps its own name under the head it stands
 * under. @param {Span[]} spans @returns {Span[]}
 */
function apart(spans) {
  const list = [...spans].filter((s) => s.to > s.from).sort((a, b) => a.to - a.from - (b.to - b.from) || a.from - b.from);
  /** @type {Span[]} */
  const out = [];
  for (const s of list) {
    let rest = [s];
    for (const o of out) rest = rest.flatMap((r) => (o.to <= r.from || o.from >= r.to ? [r] : [{ ...r, to: o.from }, { ...r, from: o.to }].filter((x) => x.to > x.from)));
    out.push(...rest);
  }
  return out.sort((a, b) => a.from - b.from);
}

/**
 * A text's pieces: Filament's words each a piece of its own, what stands between them the other's (`part`, `label`).
 * `ref` names the text itself; a piece of it adds where it begins and ends.
 * @param {string} text @param {{ part: Part, label: string, ref: string, at?: number, from?: number, mine?: Mine, all?: boolean }} o
 *   `from`: where this text begins in the one `ref` names; `all`: a hook's answer, whole Filament's or whole another's
 * @returns {Piece[]}
 */
export function textPieces(text, { part, label, ref, at, from: begins = 0, mine, all = false }) {
  if (!text.trim()) return [];
  const when = at ? { at } : {};
  /** @param {number} from @param {number} to @param {Part} p @param {string} l @param {boolean} [back] @returns {Piece[]} */
  const pieces = (from, to, p, l, back) => {
    const words = text.slice(from, to);
    if (!words.replace(/[\s\-—]+/g, "")) return [];
    const whole = !begins && from === 0 && to === text.length;
    return [{ part: p, label: l, tokens: estimateTokens(words), says: firstWords(words), ref: whole ? ref : `${ref}.${begins + from}.${begins + to}`, ...when, ...(back ? { back: true } : {}) }];
  };
  const spans = filamentSpans(text, mine);
  if (all) {
    // The log of what Filament said is complete from when it began: a hook's answer it does not hold since is another's.
    if (!spans.length && mine?.since && at && at > mine.since) return pieces(0, text.length, part, label);
    return pieces(0, text.length, "filament", wordsLabel(text), BACK.test(text.slice(0, 400)));
  }
  /** @type {Piece[]} */
  const out = [];
  let from = 0;
  for (const s of spans) {
    out.push(...pieces(from, s.from, part, label));
    out.push(...pieces(s.from, s.to, "filament", s.label, s.back));
    from = s.to;
  }
  out.push(...pieces(from, text.length, part, label));
  return out;
}

/** The words a piece's place names within its text: the whole, or a part (`from.to`). @param {string} text @param {string[]} rest */
export const cutOf = (text, rest) => (rest.length >= 2 ? text.slice(Number(rest[0]) || 0, Number(rest[1]) || undefined) : text);

/** The words of a list of texts under one of Filament's heads, its server's name in a tool's. */
export const FILAMENT_TOOLS = /^mcp__filament(?:__|$)/;

/**
 * A request's tools as pieces: the agent's own, Filament's, and each other MCP server's.
 * @param {{ name: string, chars: string }[]} tools  each with its definition as it is sent @param {string} ref @param {{ whose: string, at?: number }} o
 * @returns {Piece[]}
 */
export function toolPieces(tools, ref, { whose, at }) {
  /** @type {Map<string, { part: Part, label: (n: number) => string, tokens: number, names: string[] }>} */
  const by = new Map();
  for (const t of tools) {
    const server = /^mcp__(.+?)(?:__|$)/.exec(t.name)?.[1] || "";
    const key = !server ? "" : FILAMENT_TOOLS.test(t.name) ? "filament" : server;
    const s = by.get(key) || {
      part: /** @type {Part} */ (!key ? "tools" : key === "filament" ? "filament" : "mcp"),
      label: (/** @type {number} */ n) => (!key ? `${whose} own tools (${n})` : key === "filament" ? `Filament's tools (${n})` : `${key} (${n} tool${n === 1 ? "" : "s"})`),
      tokens: 0,
      names: [],
    };
    s.tokens += estimateTokens(t.chars);
    s.names.push(t.name.replace(/^mcp__.+?__/, ""));
    by.set(key, s);
  }
  return [...by].map(([key, s]) => ({ part: s.part, label: s.label(s.names.length), tokens: s.tokens, says: s.names.join(", "), ref: `${ref}.t.${key || "own"}`, ...(at ? { at } : {}) }));
}

/** The words of one server's tools, each with its size and what it says it does. @param {{ name: string, chars: string, description: string }[]} tools @param {string} key */
export function toolWords(tools, key) {
  const of = tools.filter((t) => {
    const server = /^mcp__(.+?)(?:__|$)/.exec(t.name)?.[1] || "own";
    return server === key;
  });
  return of.map((t) => `${t.name} · about ${estimateTokens(t.chars).toLocaleString("en-US")} tokens\n${t.description.trim()}`).join("\n\n");
}
