// @ts-check
// `filament chats window <id>`: what fills a coding agent's window, part by part, and what each of its compactions left
// and got back (GET /sessions/:id/window). The words themselves stay in the chat, as a saved call's inputs do.

/** The parts as the Context popover groups them, in its order. @type {readonly [string, readonly string[]][]} */
const PARTS = Object.freeze([
  ["The agent's own instructions and tools", ["own", "tools"]],
  ["Files it reads by itself", ["files"]],
  ["From Filament", ["filament"]],
  ["MCP servers' tools", ["mcp"]],
  ["Summary of earlier turns", ["summary"]],
  ["Messages", ["person", "agent"]],
  ["Tool work", ["work"]],
  ["Thinking", ["thinking"]],
  ["Not itemised", ["rest"]],
]);
const n = (/** @type {unknown} */ v) => (Number(v) || 0).toLocaleString("en-US");
/** A piece without its words. @param {any} p */
const bare = ({ says: _says, ref: _ref, ...p }) => p;

/** @param {any} client @param {string} id @returns {Promise<any | null>} */
export async function windowOf(client, id) {
  const { window: w } = await client.get(`/sessions/${encodeURIComponent(id)}/window?full=1&all=1`);
  if (!w) return null;
  return { ...w, pieces: w.pieces.map(bare), stretches: w.stretches.map((/** @type {any} */ c) => ({ ...c, first: c.first.map(bare), filament: c.filament.map(bare) })) };
}

/** @param {any} w  windowOf's answer @returns {string[]} */
export function windowLines(w) {
  if (!w) return ["No coding agent has run in this chat yet, or nothing is known of its window."];
  /** @param {any} p @param {string} [pad] */
  const line = (p, pad = "  ") => `${pad}${p.label} · ${n(p.tokens)}${p.turn ? ` · turn ${p.turn}` : ""}${p.back ? " · put back after its compaction" : ""}`;
  const out = [`${w.agent} held ${n(w.held)} tokens at its newest request${w.source === "log" ? ", by its own count; the parts are what Filament knows of it" : ", read from its session file"}.`];
  for (const [label, parts] of PARTS) {
    const tokens = w.parts.filter((/** @type {any} */ p) => parts.includes(p.part)).reduce((/** @type {number} */ s, /** @type {any} */ p) => s + p.tokens, 0);
    if (!tokens) continue;
    out.push(`${label} · ${n(tokens)}`);
    if (parts.includes("filament")) out.push(...w.pieces.filter((/** @type {any} */ p) => p.part === "filament").map((/** @type {any} */ p) => line(p)));
  }
  for (const c of [...w.stretches].reverse()) {
    const back = [...c.first, ...c.filament].filter((/** @type {any} */ p) => p.back);
    out.push(`Compacted ${new Date(c.at).toLocaleString()}${c.turn ? `, turn ${c.turn}` : ""}: ${n(c.before)} to ${n(c.after)} tokens · Filament put back ${n(back.reduce((s, p) => s + p.tokens, 0))}`);
    out.push(...c.filament.map((/** @type {any} */ p) => line(p)));
  }
  return out;
}
