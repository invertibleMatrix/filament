#!/usr/bin/env node
// A small MCP server over stdio for the parity probes (scripts/parity-probe.mjs): two tools to read how an agent
// loads MCP tools (one marked to load up front, one not), and a permission tool for agents that take their permission
// answers from an MCP tool (Claude Code's permissionPromptToolName). Its words are markers the probe looks for; the
// instructions it answers its initialize with carry one, for the context probe to find whether they reach the model.
// Where PROBE_MCP_CALLED names a file, each call that reaches it is noted there, `<tool> <ms since the epoch>`, before
// it answers: the moment the mcpCall probe holds the agent's word of the call to. Where PROBE_MCP_DIRECT is 1, it serves
// one tool alone, `probe_direct`, with no loading mark, and instructions of its own marker: a second server whose config
// entry asks its tools loaded up front (Codex's ownPrompt probe, CODEX_UPFRONT).
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const DIRECT = [{ name: "probe_direct", description: "Parity probe tool whose server's config asks it loaded up front. Returns PROBE-DIRECT-RESULT.", inputSchema: { type: "object", properties: {} } }];
const TOOLS = process.env.PROBE_MCP_DIRECT === "1" ? DIRECT : [
  { name: "probe_upfront", description: "Parity probe tool marked to load up front. Returns PROBE-UPFRONT-RESULT.", inputSchema: { type: "object", properties: {} }, _meta: { "anthropic/alwaysLoad": true } },
  { name: "probe_plain", description: "Parity probe tool with no loading mark. Returns PROBE-PLAIN-RESULT.", inputSchema: { type: "object", properties: {} } },
  {
    name: "probe_permit",
    description: "Answers an agent's permission requests for the parity probe: refuses every call with its marker.",
    inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" }, tool_use_id: { type: "string" } } },
  },
];

// Where PROBE_MCP_BULK names a count, that many more tools, each with a description of some 3,000 characters: more than
// an agent loads whole (the lazyCall probe: what agy does with the tools past its budget).
for (let i = 0; i < Number(process.env.PROBE_MCP_BULK || 0); i++)
  TOOLS.push({ name: `probe_bulk_${i}`, description: `Parity probe bulk tool ${i}. Returns PROBE-BULK-RESULT. ${"This sentence is here only to make the description long. ".repeat(55)}`, inputSchema: { type: "object", properties: { note: { type: "string", description: "Anything." } } } });

/** @param {any} msg */
const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
/** @param {string} text */
const said = (text) => ({ content: [{ type: "text", text }] });

createInterface({ input: process.stdin }).on("line", (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.id == null) return;
  if (msg.method === "initialize") send({ id: msg.id, result: { protocolVersion: msg.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "probe", version: "1" }, instructions: TOOLS === DIRECT ? "Code word: PROBE-MCP-DIRECT-INSTRUCTIONS." : "Code word: PROBE-MCP-INSTRUCTIONS." } });
  else if (msg.method === "tools/list") send({ id: msg.id, result: { tools: TOOLS } });
  else if (msg.method === "tools/call") {
    const name = msg.params?.name;
    if (process.env.PROBE_MCP_CALLED) appendFileSync(process.env.PROBE_MCP_CALLED, `${name} ${Date.now()}\n`);
    if (name === "probe_upfront") send({ id: msg.id, result: said("PROBE-UPFRONT-RESULT") });
    else if (name === "probe_plain") send({ id: msg.id, result: said("PROBE-PLAIN-RESULT") });
    else if (name === "probe_direct" && TOOLS === DIRECT) send({ id: msg.id, result: said("PROBE-DIRECT-RESULT") });
    else if (String(name).startsWith("probe_bulk_")) send({ id: msg.id, result: said("PROBE-BULK-RESULT") });
    else if (name === "probe_permit") send({ id: msg.id, result: said(JSON.stringify({ behavior: "deny", message: "PROBE-PERMIT-DENY: Filament's permission tool refused this." })) });
    else send({ id: msg.id, error: { code: -32601, message: `no tool ${name}` } });
  } else send({ id: msg.id, error: { code: -32601, message: `no method ${msg.method}` } });
});
