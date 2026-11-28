// The parity harness's planted server (s6 g-contract), over stdio (newline JSON-RPC): the tools that find each agent's
// own limits out — 60 tools of 1,000 characters each (over 64 KB together, past Antigravity's budget for its servers'
// tools and skills), one whose description is 20,000 characters (past Claude Code's 4,096 and 16,384), one whose name is 70
// characters with dots in it (Antigravity leaves a dotted name out, Claude Code and Codex write it with `_`), one whose
// schema holds keywords Codex's model never reads, and `big_answer`, which answers 200,000 characters (past every
// agent's cap on a result). Imported, it serves nothing: its tools and its answer are the harness's to hold what reached
// each agent's model to.
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

/** The long description's tool, and its words: marked at their start and their end. */
export const LONG_WORDS = "long_words";
export const LONG_WORDS_TEXT = `PLANTED-WORDS-START Reads a report. ${"Every word of this description is the tool's own. ".repeat(400)}`.slice(0, 19_980) + " PLANTED-WORDS-END";
/** The 70-character dotted name. */
export const DOTTED = "acme.reports.quarterly_revenue_by_region_and_product_line.v2_generator";
/** The tool whose answer is past every agent's cap, and the answer: marked at its start and its end. */
export const BIG_ANSWER = "big_answer";
// Lines of a report, as a tool's long answer has them: a read tool that pages by lines can read it back.
export const BIG_ANSWER_TEXT = `PLANTED-ANSWER-START\n${"Line of the planted answer, every one of it the tool's own.\n".repeat(3400)}`.slice(0, 199_980) + "\nPLANTED-ANSWER-END";

/** @type {{ name: string, description: string, inputSchema: any }[]} */
export const PLANTED_TOOLS = [
  ...[...Array(60).keys()].map((i) => ({
    name: `bulk_${i}`,
    description: `Bulk tool ${i} of the planted server. `.padEnd(1000, "It does one thing to a record and says what it did. "),
    inputSchema: { type: "object", properties: { id: { type: "string", description: "The record's id." } } },
  })),
  { name: LONG_WORDS, description: LONG_WORDS_TEXT, inputSchema: { type: "object", properties: {} } },
  { name: DOTTED, description: "A tool whose name has dots in it, as some servers name theirs.", inputSchema: { type: "object", properties: {} } },
  {
    name: "dated",
    description: "A tool whose schema says the form of its arguments.",
    inputSchema: { type: "object", properties: { at: { type: "string", format: "date-time", description: "When." }, code: { type: "string", pattern: "^[A-Z]{3}$", description: "A three-letter code." } } },
  },
  { name: BIG_ANSWER, description: "Answers with the whole of a long report.", inputSchema: { type: "object", properties: {} } },
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const send = (/** @type {any} */ m) => process.stdout.write(`${JSON.stringify(m)}\n`);
  createInterface({ input: process.stdin }).on("line", (line) => {
    if (!line.trim()) return;
    const m = JSON.parse(line);
    if (m.id === undefined || m.id === null) return;
    if (m.method === "initialize") send({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "planted", version: "1" } } });
    else if (m.method === "tools/list") send({ jsonrpc: "2.0", id: m.id, result: { tools: PLANTED_TOOLS } });
    else if (m.method === "tools/call") {
      const name = String(m.params?.name || "");
      if (name === BIG_ANSWER) send({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: BIG_ANSWER_TEXT }] } });
      else if (PLANTED_TOOLS.some((t) => t.name === name)) send({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: `${name}: done` }] } });
      else send({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: `no tool ${name}` } });
    } else if (m.method === "ping") send({ jsonrpc: "2.0", id: m.id, result: {} });
    else send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `no method ${m.method}` } });
  });
}
