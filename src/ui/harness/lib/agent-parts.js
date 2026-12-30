// @ts-check
// The parts of a coding agent's window as they are drawn, for the page (lib/agent-window.js) and for the phone's app.
/** @typedef {import("./agent-window.js").WindowNow} WindowNow */
/**
 * The parts as they are drawn, each of one or more kinds of piece, in the colour the loop's meter gives the like of it.
 * @typedef {{ id: string, parts: readonly string[], color: string, label: (who: string) => string, title: string }} DrawnPart
 */
/** @type {readonly DrawnPart[]} */
export const DRAWN_PARTS = Object.freeze([
  { id: "own", parts: ["own", "tools"], color: "var(--color-sys-gray)", label: (who) => `${who}'s own`, title: "Its own instructions and reminders, and its own tools" },
  { id: "files", parts: ["files"], color: "var(--color-sys-yellow)", label: () => "Files it reads by itself", title: "The instruction files and skills it reads as it starts: AGENTS.md, CLAUDE.md" },
  { id: "filament", parts: ["filament"], color: "var(--color-sys-pink)", label: () => "From Filament", title: "What Filament put in: its context, memory, its tools, and each note as the agent worked" },
  { id: "mcp", parts: ["mcp"], color: "var(--color-sys-indigo)", label: () => "MCP servers' tools", title: "The tools of the MCP servers this chat uses" },
  { id: "summary", parts: ["summary"], color: "var(--color-sys-teal)", label: () => "Summary of earlier turns", title: "What its last compaction left of the turns before it" },
  { id: "messages", parts: ["person", "agent"], color: "var(--color-sys-blue)", label: () => "Messages", title: "Yours, and its answers" },
  { id: "work", parts: ["work"], color: "var(--color-sys-cyan)", label: () => "Tool work", title: "Each tool call and what came back" },
  { id: "thinking", parts: ["thinking"], color: "var(--color-sys-purple)", label: () => "Thinking", title: "Its own thinking, as it carries it on" },
  { id: "rest", parts: ["rest"], color: "", label: () => "Not itemised", title: "What it counts beyond what Filament can see" },
]);

/** The drawn parts that hold anything, each with its tokens. @param {WindowNow | null | undefined} w @returns {(DrawnPart & { tokens: number, n: number })[]} */
export function drawnParts(w) {
  if (!w) return [];
  return DRAWN_PARTS.map((d) => {
    const of = w.parts.filter((p) => d.parts.includes(p.part));
    return { ...d, tokens: of.reduce((n, p) => n + p.tokens, 0), n: of.reduce((n, p) => n + p.n, 0) };
  }).filter((d) => d.tokens > 0);
}
