// @ts-check
// Another MCP server, as an agent with a budget for its servers' tools is given it beside Filament's (Antigravity: one
// budget for every server's tools, filled smallest first, the rest left out unseen — core/tool-budget.js): the agent
// starts this in the server's place, and this starts the server, its messages passed through both ways a line each —
// but for its list of tools, of which only its allowance goes on, smallest first, so it cannot crowd Filament's own out
// of the agent's prompt (the owner's chat of 11-25: a GitHub server beside Filament's took the room of its task graph,
// its agent tool and its mailbox). The server's command and arguments are this script's own; its allowance, in bytes as
// the agent measures a tool, is in `FILAMENT_MCP_ALLOWANCE`; the variables Filament added for this script alone, which
// the server must not inherit, are named in `FILAMENT_MCP_ADDED`. What it leaves out is said on stderr, which the agent
// keeps in its log. Node's own modules and Filament's own pure ones: it runs on the app's own program as Node.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { keepSmallest } from "../../../core/tool-budget.js";
import { programSpawn } from "../../tools/shell.js";

/** The variable the server's allowance is in, in bytes. */
export const ALLOWANCE_VAR = "FILAMENT_MCP_ALLOWANCE";
/** The variable naming what Filament added to the script's environment for it alone, comma-separated. */
export const ADDED_VAR = "FILAMENT_MCP_ADDED";

/**
 * The filter between an agent and its server: `toServer` takes each line the agent writes and gives what goes to the
 * server; `toAgent` each line the server writes and what goes to the agent. A list of tools the server answers is cut
 * to the allowance, smallest first, across its pages: a list asked without a cursor begins one with the whole
 * allowance, and a page asked by a cursor goes on with what the listing that gave the cursor left — two listings at once
 * each their own.
 * @param {number} allowance @param {(words: string) => void} [say]
 */
export function allowanceFilter(allowance, say = () => {}) {
  /** The agent's `tools/list` requests still unanswered, each with the listing it pages through. @type {Map<unknown, { left: number }>} */
  const asked = new Map();
  /** The listings a page's cursor goes on with, until a request takes it. @type {Map<string, { left: number }>} */
  const byCursor = new Map();
  /** @param {any} m */
  const request = (m) => {
    if (!m || typeof m !== "object" || m.method !== "tools/list" || m.id == null) return;
    const cursor = m.params?.cursor == null ? null : String(m.params.cursor);
    const going = cursor == null ? null : byCursor.get(cursor);
    if (cursor != null) byCursor.delete(cursor);
    asked.set(m.id, going || { left: allowance });
  };
  /** @param {any} m */
  const answer = (m) => {
    const listing = m && typeof m === "object" && !m.method ? asked.get(m.id) : undefined;
    if (!listing) return m;
    asked.delete(m.id);
    if (!Array.isArray(m.result?.tools)) return m;
    const kept = keepSmallest(m.result.tools, listing.left);
    listing.left -= kept.bytes;
    if (m.result.nextCursor != null) byCursor.set(String(m.result.nextCursor), listing);
    if (kept.left.length)
      say(`Filament kept ${kept.tools.length} of this server's ${m.result.tools.length} tools within the agent's budget for its servers' tools (${allowance.toLocaleString("en-US")} bytes); left out: ${kept.left.join(", ")}`);
    return { ...m, result: { ...m.result, tools: kept.tools } };
  };
  /** @param {string} line @param {(m: any) => any} each */
  const through = (line, each) => {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return line;
    }
    const out = Array.isArray(m) ? m.map(each) : each(m);
    return out === m ? line : JSON.stringify(out);
  };
  return {
    /** @param {string} line */
    toServer: (line) => through(line, (m) => (request(m), m)),
    /** @param {string} line */
    toAgent: (line) => through(line, answer),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...args] = process.argv.slice(2);
  const allowance = Number(process.env[ALLOWANCE_VAR]);
  if (!command || !Number.isFinite(allowance) || allowance < 0) {
    process.stderr.write(`Filament's MCP allowance: no server to start, or no allowance in ${ALLOWANCE_VAR}\n`);
    process.exit(2);
  }
  /** @type {Record<string, string | undefined>} */
  const env = { ...process.env };
  for (const name of [ALLOWANCE_VAR, ADDED_VAR, ...String(process.env[ADDED_VAR] || "").split(",")]) if (name) delete env[name];
  const run = programSpawn(command, args, { cwd: process.cwd(), env });
  const server = spawn(run.file, run.args, { env, stdio: ["pipe", "pipe", "inherit"], windowsHide: true, windowsVerbatimArguments: run.verbatim });
  const filter = allowanceFilter(allowance, (words) => process.stderr.write(`${words}\n`));
  server.on("error", (e) => {
    process.stderr.write(`Filament's MCP allowance: the server could not start (${e.message})\n`);
    process.exit(1);
  });
  // Out as the server goes, once its output is read and what it wrote has gone to the agent.
  server.on("close", (code, signal) => process.stdout.write("", () => process.exit(code ?? (signal ? 1 : 0))));
  process.on("exit", () => void (server.exitCode == null && server.kill()));
  if (server.stdout) createInterface({ input: server.stdout, crlfDelay: Infinity }).on("line", (l) => void process.stdout.write(`${filter.toAgent(l)}\n`));
  // A line the agent writes after the server went is no crash of this one's: it goes out with the server's own code.
  server.stdin?.on("error", () => {});
  const fromAgent = createInterface({ input: process.stdin, crlfDelay: Infinity });
  fromAgent.on("line", (l) => void server.stdin?.write(`${filter.toServer(l)}\n`));
  fromAgent.on("close", () => server.stdin?.end());
}
