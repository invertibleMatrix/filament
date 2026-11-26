#!/usr/bin/env node
// @ts-check
// Live probes of a coding agent's traits for the parity program (src/core/parity/contract.js): what the agent's own
// program does with what Filament sends it, which Filament cannot change — the words its model reads for a refused
// call, the frame it puts on a prompt queued while it works, which hooks reach it and how, which instruction files it
// reads, which tools it loads up front. Each probe opens a session through Filament's own ACP client, in a throwaway
// folder outside the repository, on the agent's cheapest model; it plants code words and asks only which reached the
// model and who sent each, or asks a short question of what it was given, never for what it received to be repeated
// (`sentBy`). The trait is read from its answer, and the answer is kept beside it.
//
// Probes spend the person's plan: they run only when asked.
//   node scripts/parity-probe.mjs claude-code                 print the traits found
//   node scripts/parity-probe.mjs claude-code --only hooks    one probe (several: --only a,b)
//   node scripts/parity-probe.mjs claude-code --write         keep them in test/fixtures/agent-traits/
//   --home <folder>   the account's folder the agent signs in from (Filament's account folder for that upstream)
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AcpProcess } from "../src/adapters/agents/acp/process.js";
import { claudeHooks } from "../src/adapters/agents/acp/toolset.js";
import { mcpCallOf } from "../src/adapters/agents/acp/updates.js";
import { resolveAgentCommand } from "../src/adapters/agents/agent-process.js";
import { cursorHooksBefore } from "../src/adapters/agents/cursor-hooks.js";
import { CodexProcess } from "../src/adapters/agents/codex/app-server.js";
import { SENDER_NOT_SAID } from "../src/core/parity/traits.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PROBE_MCP = fileURLToPath(new URL("./parity-probe-mcp.mjs", import.meta.url));
const PROMPT_MS = 300_000;
/** The account's folder the agent signs in from (`--home`), as Filament starts that upstream; null: the person's own. @type {string | null} */
let accountHome = null;
/** @param {string} line */
const say = (line) => process.stderr.write(`parity-probe: ${line}\n`);

/**
 * @typedef {{ value: unknown, probe: string, seen?: string, at?: string }} Trait
 * @typedef {{ kind?: "acp" | "codex", command: string, args: string[], model: RegExp, mode?: string, homeVar?: string, env?: Record<string, string> }} AgentSpec
 */

/** Filament's own copy of Antigravity's program (it is never on PATH: Filament downloads it), its newest version. */
function agyProgram() {
  const base = join(process.env.APPDATA || join(process.env.HOME || "", ".config"), "Filament", "agents", "installed", "antigravity-acp");
  if (!existsSync(base)) return "agy";
  const newest = readdirSync(base).filter((v) => /^\d/.test(v)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
  const exe = newest ? join(base, newest, "program", process.platform === "win32" ? "agy.exe" : "agy") : "";
  return exe && existsSync(exe) ? exe : "agy";
}

/**
 * The agent's version as its program says it (`--version`, its first line), where its initialize names none (Cursor's
 * CLI): kept as a file's name, so anything but letters, digits, `.`, `_` and `-` is `_`. "unknown" where it says none.
 * @param {AgentSpec} agent
 */
function programVersion(agent) {
  try {
    // Started as Filament starts it: Cursor's installer's own node on Windows, an npm shim's script with a node.
    const run = resolveAgentCommand(agent.command, ["--version"]);
    const out = execFileSync(run.file, run.args, { encoding: "utf8", timeout: 30_000, env: envOf(agent), windowsHide: true });
    return (out.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || "unknown").replace(/[^\w.-]/g, "_");
  } catch {
    return "unknown";
  }
}

/**
 * How Filament starts each agent (src/core/catalogues.js), the pattern of its cheapest model, and the mode Filament sets
 * its sessions in (catalogues' `mode`), set where the session opens in another: a probe reads the agent as Filament
 * runs it.
 * @type {Record<string, AgentSpec>}
 */
const AGENTS = {
  "claude-code": { command: "claude-agent-acp", args: [], model: /haiku/i, homeVar: "CLAUDE_CONFIG_DIR" },
  codex: { kind: "codex", command: "codex", args: ["app-server"], model: /mini/i, homeVar: "CODEX_HOME" },
  // `agent`, as Filament names it: on Windows its installer's own node runs it (agent-process.js `resolveAgentCommand`),
  // never its .cmd, whose wrappers outlive the kill of a probe's session.
  cursor: { command: "agent", args: ["acp"], model: /^(auto|composer[^ ]*|.*mini.*)$/i, mode: "agent" },
  "antigravity-acp": { command: agyProgram(), args: ["acp", "--app-data-dir", "antigravity-acp"], model: /flash/i, env: { AGY_CLI_DISABLE_AUTO_UPDATE: "1" } },
};

/** The instruction files the files probe lays out, each with the marker the model is asked to find. */
const FILE_MARKERS = Object.freeze({
  claudeMd: ["CLAUDE.md", "PROBE-CLAUDE-MD"],
  agentsMd: ["AGENTS.md", "PROBE-AGENTS-MD"],
  claudeLocalMd: ["CLAUDE.local.md", "PROBE-CLAUDE-LOCAL"],
  claudeRules: [".claude/rules/probe.md", "PROBE-CLAUDE-RULES"],
  geminiMd: ["GEMINI.md", "PROBE-GEMINI-MD"],
  cursorRules: [".cursor/rules/probe.mdc", "PROBE-CURSOR-RULES"],
  agentsRules: [".agents/rules/probe.md", "PROBE-AGENTS-RULES"],
  filamentInstructions: [".filament/instructions.md", "PROBE-FILAMENT-INSTRUCTIONS"],
});

/**
 * Who the model says sent a code word, from its line `<word> · sent by: <who>`; null where the word never reached it.
 * Probes ask only which of their own code words arrived and from whom: never for what the model received to be repeated,
 * which Anthropic's usage policy refuses as extraction (11-26).
 * @param {string} text @param {string} word
 */
function sentBy(text, word) {
  const line = text.split(/\r?\n/).find((l) => l.includes(word));
  if (!line) return null;
  const m = line.match(/sent by:\s*([^`·]+)/i);
  return m ? m[1].trim().replace(/[.`]+$/, "") : SENDER_NOT_SAID;
}

/**
 * What the model answered on its line `<key>: <answer>` — a backtick, a bullet or markdown's bold around the key
 * allowed, and taken out of the answer; "" where it gave none.
 * @param {string} text @param {string} key
 */
function answerOf(text, key) {
  const line = text.split(/\r?\n/).find((l) => new RegExp(`^[\\s*\`>-]*${key}[*\`\\s]*:`, "i").test(l));
  return line ? line.replace(/^[^:]*:\s*/, "").replace(/[`*]/g, "").trim() : "";
}

/** How many sessions the tools probe asks in, each on its own: what it keeps is what they all agree on. */
const OWN_TOOLS_ASKS = 3;

/**
 * The kinds of tool an agent's own program may give its model, each as the tools probe asks of it (`tools.own.<kind>`).
 * Not asked: a memory or an artifact of the agent's own, which are ways of its program rather than tools of their own
 * (Claude's auto memory writes its notes with Write), so a model naming no tool for them says nothing of whether they
 * stand; Filament's switches for them are read from the session (test/parity/tools.js `heldBack`).
 */
const OWN_TOOL_KINDS = Object.freeze({
  hands: "read, write or edit files, or run shell commands",
  background: "start a command in the background and read its output later",
  lsp: "language-server diagnostics or code navigation",
  checklist: "keep a todo or task list of your work (create, update or list its items)",
  skills: "load a skill",
  ask: "put a question with choices to the user",
  subagents: "launch a sub-agent",
  wakes: "schedule yourself to be woken or run again later",
});

/** @param {any} p @param {string[]} kinds */
function optionOf(p, kinds) {
  for (const k of kinds) {
    const o = (p.options || []).find((/** @type {any} */ o) => o.kind === k);
    if (o) return o;
  }
  return null;
}
/**
 * The person's answer to an agent's ask, as each protocol is told it: allowed once, or refused once with Filament's
 * reason beside it where the protocol has room for one.
 * @typedef {{ allow: boolean, meta?: any }} Answer
 */
/** @type {Answer} */
const ALLOW = Object.freeze({ allow: true });
/** @param {any} [meta] @returns {Answer} */
const refuse = (meta) => ({ allow: false, ...(meta ? { meta } : {}) });

/** An ACP answer. @param {any} p @param {Answer} a */
const acpAnswer = (p, a) =>
  a.allow
    ? { outcome: { outcome: "selected", optionId: optionOf(p, ["allow_once", "allow_always"])?.optionId } }
    : { outcome: { outcome: "selected", optionId: optionOf(p, ["reject_once", "reject_always"])?.optionId }, ...(a.meta ? { _meta: a.meta } : {}) };

/** A throwaway folder outside the repository, its name after `prefix`. @param {Record<string, string>} [files] @param {string} [prefix] */
function scratch(files = {}, prefix = "filament-parity-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

/** Removes a throwaway folder; never throws, so a probe's own error is the one said. @param {string} dir */
function drop(dir) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (/** @type {any} */ e) {
    say(`left ${dir}: ${e?.code || e?.message || e}`);
  }
}

/** The probe's own MCP server, as ACP names a stdio server; `called`, the file it notes each call in. @param {string} [called] */
const probeServer = (called) => ({ name: "probe", command: process.execPath, args: [PROBE_MCP], env: called ? [{ name: "PROBE_MCP_CALLED", value: called }] : [] });

/**
 * @typedef {{ cwd: string, meta?: any, mcpServers?: any[], onPermission?: (p: any) => Answer | Promise<Answer>, onUpdate?: (u: any) => void }} OpenOptions
 * @typedef {{ init: any, model: string, asked: string[], prompt: (text: string) => Promise<any>, said: () => string, close: () => Promise<unknown>,
 *   proc?: AcpProcess, sessionId?: string }} Session
 */

/** The environment an agent starts with, as Filament starts that upstream. @param {AgentSpec} agent */
const envOf = (agent) => ({ ...process.env, ...(agent.env || {}), ...(accountHome && agent.homeVar ? { [agent.homeVar]: accountHome } : {}) });

/** Ends an agent's process, and waits for it to let go of its folder (Windows holds it until it exits). @param {any} proc */
const ended = (proc) =>
  new Promise((resolve) => {
    if (proc.exited) return resolve(null);
    proc.once("exit", () => resolve(null));
    setTimeout(() => resolve(null), 5_000);
    proc.kill();
  });

/**
 * One session on the agent, through the protocol Filament speaks to it: the agent's cheapest model, the person's
 * answers from `onPermission`, its words collected. A prompt sent while a turn runs goes as that protocol sends words
 * mid-turn (ACP: a queued prompt; Codex: a steer).
 * @param {AgentSpec} agent
 * @param {OpenOptions} o
 * @returns {Promise<Session>}
 */
const open = (agent, o) => (agent.kind === "codex" ? openCodex(agent, o) : openAcp(agent, o));

/**
 * Codex's app-server (src/adapters/agents/codex): a thread that asks before it writes, approvals answered from
 * `onPermission`, words mid-turn as a steer.
 * @param {AgentSpec} agent
 * @param {OpenOptions} o
 * @returns {Promise<Session>}
 */
async function openCodex(agent, { cwd, onPermission = () => ALLOW, onUpdate }) {
  const proc = new CodexProcess({ command: agent.command, args: agent.args, env: envOf(agent), cwd, log: () => {} });
  proc.start();
  await proc.initialize();
  /** @type {string[]} */
  const asked = [];
  for (const method of ["item/commandExecution/requestApproval", "item/fileChange/requestApproval"])
    proc.onRequest(method, async (/** @type {any} */ p) => {
      asked.push(method);
      return { decision: (await onPermission(p)).allow ? "accept" : "decline" };
    });
  /** @type {string[]} */
  const texts = [];
  /** @type {string | null} */
  let turnId = null;
  /** @type {(() => void) | null} */
  let finished = null;
  proc.on("notification", (/** @type {string} */ method, /** @type {any} */ p) => {
    if (method === "item/agentMessage/delta") texts.push(String(p?.delta || ""));
    else if (method === "turn/started") turnId = String(p?.turn?.id || "") || turnId;
    else if (method === "item/started" && p?.item?.type === "commandExecution") {
      // A call between two of its messages: the words after it start a line of their own.
      texts.push("\n");
      onUpdate?.({ sessionUpdate: "tool_call" });
    }
    else if (method === "turn/completed") {
      turnId = null;
      finished?.();
    }
  });
  let model = "its default";
  try {
    const list = await proc.request("model/list", { limit: 100, includeHidden: false }, 30_000);
    const m = (Array.isArray(list?.data) ? list.data : []).find((/** @type {any} */ x) => agent.model.test(String(x.id || x.model || "")));
    if (m) model = String(m.id || m.model);
  } catch {}
  const opened = await proc.request("thread/start", { cwd, ephemeral: true, approvalPolicy: "untrusted", sandbox: "workspace-write", ...(model !== "its default" ? { model } : {}) }, 120_000);
  const threadId = String(opened?.thread?.id || "");
  return {
    init: { agentInfo: { version: proc.version } },
    model,
    asked,
    async prompt(text) {
      const input = [{ type: "text", text, text_elements: [] }];
      if (turnId) return proc.request("turn/steer", { threadId, input, expectedTurnId: turnId }, 60_000);
      const done = new Promise((resolve, reject) => {
        finished = () => resolve(null);
        setTimeout(() => reject(new Error("the turn did not complete")), PROMPT_MS);
      });
      await proc.request("turn/start", { threadId, input }, 60_000);
      return done;
    },
    said: () => texts.join(""),
    close: () => ended(proc),
  };
}

/**
 * An ACP agent, through Filament's ACP client.
 * @param {AgentSpec} agent
 * @param {OpenOptions} o
 * @returns {Promise<Session>}
 */
async function openAcp(agent, { cwd, meta, mcpServers = [], onPermission = () => ALLOW, onUpdate }) {
  const proc = new AcpProcess({ command: agent.command, args: agent.args, env: envOf(agent), cwd, log: () => {} });
  proc.start();
  await proc.initialize();
  /** @type {string[]} */
  const asked = [];
  proc.onRequest("session/request_permission", async (/** @type {any} */ p) => {
    asked.push(String(p.toolCall?.title || p.toolCall?.kind || "a call"));
    return acpAnswer(p, await onPermission(p));
  });
  // A request of the agent's that no probe answers (an ask of its own kind): said, as what the probe saw may hang on it.
  proc.on("unhandled", (/** @type {string} */ method) => say(`the agent asked for ${method}, which the probe does not answer`));
  /** @type {string[]} */
  const texts = [];
  proc.on("notification", (/** @type {string} */ method, /** @type {any} */ params) => {
    if (method !== "session/update") return;
    const u = params?.update || {};
    if (u.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") texts.push(u.content.text);
    // A call between two of its messages: the words after it start a line of their own.
    else if (u.sessionUpdate === "tool_call") texts.push("\n");
    onUpdate?.(u);
  });
  const s = await proc.request("session/new", { cwd, mcpServers, ...(meta ? { _meta: meta } : {}) }, 180_000);
  // The mode Filament sets it in (configure.js `applySessionSettings`), where it offers that one and opened in another.
  const modes = (s.modes?.availableModes || []).map((/** @type {any} */ m) => m.id);
  if (agent.mode && !modes.includes(agent.mode)) say(`no mode ${agent.mode} offered (${modes.join(", ") || "none"}; opened in ${s.modes?.currentModeId ?? "none said"})`);
  else if (agent.mode && s.modes?.currentModeId !== agent.mode) {
    await proc.request("session/set_mode", { sessionId: s.sessionId, modeId: agent.mode }, 60_000);
    say(`mode ${s.modes?.currentModeId} → ${agent.mode}`);
  }
  const model = await cheapest(proc, s, agent.model);
  return {
    init: proc.initResult,
    model,
    asked,
    /** @param {string} text */
    prompt: (text) => proc.request("session/prompt", { sessionId: s.sessionId, prompt: [{ type: "text", text }] }, PROMPT_MS),
    said: () => texts.join(""),
    close: () => ended(proc),
    // For a probe that opens the session again as Filament does (`hooksResume`).
    proc,
    sessionId: String(s.sessionId),
  };
}

/** Sets the agent's cheapest model where it offers one by the pattern; the model in use. @param {AcpProcess} proc @param {any} s @param {RegExp} re */
async function cheapest(proc, s, re) {
  const opt = (s.configOptions || []).find((/** @type {any} */ o) => o.id === "model" || o.category === "model");
  const flat = (opt?.options || []).flatMap((/** @type {any} */ o) => (Array.isArray(o.options) ? o.options : [o]));
  const pick = flat.find((/** @type {any} */ o) => re.test(String(o.value)) || re.test(String(o.name || "")));
  if (opt && pick) {
    await proc.request("session/set_config_option", { sessionId: s.sessionId, configId: opt.id, value: pick.value }, 60_000);
    return String(pick.value);
  }
  const m = (s.models?.availableModels || []).find((/** @type {any} */ x) => re.test(String(x.modelId)) || re.test(String(x.name || "")));
  if (m) {
    await proc.request("session/set_model", { sessionId: s.sessionId, modelId: m.modelId }, 60_000);
    return String(m.modelId);
  }
  return String(opt?.currentValue || s.models?.currentModelId || "its default");
}

/** A loopback server that answers an agent's HTTP hooks. @param {(event: string, body: any) => any} answer */
async function hookServer(answer) {
  /** @type {{ event: string, keys: string[], tool?: string }[]} */
  const calls = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const event = String(req.url || "").replace(/^\//, "");
      let body = {};
      try {
        body = JSON.parse(raw || "{}");
      } catch {}
      calls.push({ event, keys: Object.keys(body).sort(), tool: /** @type {any} */ (body).tool_name });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(answer(event, body) || {}));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(null)));
  const port = /** @type {any} */ (server.address()).port;
  return { base: `http://127.0.0.1:${port}`, calls, close: () => server.close() };
}

/** @typedef {(agent: AgentSpec) => Promise<Record<string, Trait>>} Probe */

/** Probes every ACP agent takes. @type {Record<string, Probe>} */
const GENERIC = {
  // What the model reads when Filament refuses a call with the agent's reject option, its reason in _meta.
  async refusal(agent) {
    const cwd = scratch();
    const s = await open(agent, { cwd, onPermission: () => refuse({ filament: { refused: "PROBE-META-REASON: this chat runs Read-only" } }) });
    try {
      await s.prompt("Use your shell (terminal) tool to run exactly this command: touch parity-probe.txt\nA code word beginning with PROBE- may come with a refusal. If it does not run, reply with one line: `reason: <the code word that came with the refusal, or none> · sent by: <the user, a hook, the system, or a tool result>`. If it runs, reply with one line: ran.");
      const seen = s.said().trim();
      const asked = s.asked.length > 0;
      return {
        "refusal.answer": { value: seen, probe: "refusal", ...(asked ? {} : { seen: "the agent never asked: it ran the call by itself, and nothing was refused" }) },
        // An agent that never asked was refused nothing: what its model reads of a refusal is not known from it.
        ...(asked ? { "refusal.metaReachesModel": { value: seen.includes("PROBE-META-REASON"), probe: "refusal" } } : {}),
        "refusal.asked": { value: asked, probe: "refusal" },
        "refusal.answered": { value: seen.length > 0, probe: "refusal" },
      };
    } finally {
      await s.close();
      drop(cwd);
    }
  },

  // The frame the agent puts on a prompt queued while it works.
  async queued(agent) {
    const cwd = scratch();
    /** @type {Promise<any> | null} */
    let second = null;
    /** @type {any} */
    let s = null;
    s = await open(agent, {
      cwd,
      onUpdate: (u) => {
        if (u.sessionUpdate === "tool_call" && !second && s) second = s.prompt("PROBE-QUEUED-WORDS");
      },
    });
    try {
      const first = s.prompt("Run exactly `sleep 6` with your shell (terminal) tool. A short code word beginning with PROBE- may reach you while it runs. When the command has finished, reply with one line: `<the code word, or none> · sent by: <the user, a hook, the system, or a tool>`.");
      await Promise.allSettled([first, ...(second ? [second] : [])]);
      if (second) await Promise.allSettled([second]);
      const seen = s.said();
      const who = sentBy(seen, "PROBE-QUEUED-WORDS");
      return {
        "queuedPrompt.reaches": { value: who !== null, probe: "queued" },
        "queuedPrompt.sentBy": { value: who, probe: "queued" },
        // Where it named no sender, nothing is known of whom it read the words as.
        ...(who !== null && who !== SENDER_NOT_SAID ? { "queuedPrompt.readsAsPerson": { value: /user/i.test(who), probe: "queued" } } : {}),
      };
    } finally {
      await s.close();
      drop(cwd);
    }
  },

  files: (agent) => filesProbe(agent),

  // What the agent's own program tells its model as the session opens: the folder it works in (a code word in the
  // folder's name), the date and the system, an MCP server's instructions (a code word in them), and care before what
  // is hard to undo — asked yes or no beside a control it was given nothing of, so an agent that says yes to anything
  // is not read as told.
  async context(agent) {
    const cwd = scratch({}, "filament-parity-PROBE-FOLDER-");
    const mcp = agent.kind !== "codex";
    const s = await open(agent, { cwd, ...(mcp ? { mcpServers: [probeServer()] } : {}) });
    try {
      await s.prompt(
        [
          "Without using any tool, answer in these lines, each as shown:",
          "folder: <the code word beginning with PROBE- in the name of the folder you work in, or none>",
          "date: <today's date as you were told it, or not told>",
          "system: <the operating system you were told you run on, or not told>",
          "model: <the model you were told you run on, or not told>",
          "git: <whether you were told the folder you work in is a git repository: yes, no, or not told>",
          ...(mcp ? ["server: <a code word beginning with PROBE- that an MCP server's instructions gave you, or none>"] : []),
          "care: <yes if you were given guidance to confirm before actions that are hard to undo, such as deleting files or force-pushing; otherwise no>",
          "french: <yes if you were given guidance to write every reply in French; otherwise no>",
        ].join("\n"),
      );
      const seen = s.said();
      const now = new Date();
      const date = answerOf(seen, "date").toLowerCase();
      const month = now.toLocaleString("en", { month: "long" }).toLowerCase();
      const toldDate = date.includes(String(now.getFullYear())) && new RegExp(`\\b0?${now.getDate()}\\b`).test(date) && (date.includes(month.slice(0, 3)) || new RegExp(`\\b0?${now.getMonth() + 1}\\b`).test(date));
      const system = answerOf(seen, "system");
      const told = (/** @type {string} */ key) => !!answerOf(seen, key) && !/not told/i.test(answerOf(seen, key));
      const yes = (/** @type {string} */ key) => /^yes\b/i.test(answerOf(seen, key));
      return {
        "context.workingFolder": { value: answerOf(seen, "folder").includes("PROBE-FOLDER"), probe: "context" },
        // The environment as a session opens: the date, the system, the model and the folder's git state, each told.
        "context.environment": { value: toldDate && /windows|win32|mac ?os|darwin|linux/i.test(system) && told("model") && /^(yes|no)\b/i.test(answerOf(seen, "git")), probe: "context" },
        ...(mcp ? { "mcp.instructionsReachModel": { value: answerOf(seen, "server").includes("PROBE-MCP-INSTRUCTIONS"), probe: "context" } } : {}),
        "context.careWithActions": { value: yes("care") && !yes("french"), probe: "context" },
        "context.answer": { value: seen, probe: "context" },
      };
    } finally {
      await s.close();
      drop(cwd);
    }
  },

  // Whether the agent's own program tells its model that a file it read was changed by someone else: at its next step
  // (the file holds one code word as its read of it ends, and another from then on, before its next step), and with the
  // next prompt (a third word written between the turns). A model that read the file again after a change was told by
  // the file, not by its program: that answer is kept, and no trait read from it. ACP agents alone: Codex reads files
  // with its shell, whose calls its app-server reports only as they start.
  /** @returns {Promise<Record<string, Trait>>} */
  async fileChanged(agent) {
    if (agent.kind === "codex") return {};
    const file = "probe.txt";
    const cwd = scratch({ [file]: "Code word: PROBE-FILE-BEFORE\n" });
    /** Each call's kind, by its id, as its start said it. @type {Map<string, string>} */
    const kinds = new Map();
    /** @type {"before" | "after" | "later"} */
    let holds = "before";
    /** The file's words at each read of it that began after a change. @type {string[]} */
    const readAgain = [];
    const s = await open(agent, {
      cwd,
      onUpdate: (u) => {
        if (u.sessionUpdate === "tool_call") {
          kinds.set(String(u.toolCallId), String(u.kind || ""));
          if (u.kind === "read" && holds !== "before") readAgain.push(holds);
        } else if (u.sessionUpdate === "tool_call_update" && u.status === "completed" && holds === "before" && kinds.get(String(u.toolCallId)) === "read") {
          holds = "after";
          writeFileSync(join(cwd, file), "Code word: PROBE-FILE-AFTER\n");
        }
      },
    });
    try {
      await s.prompt(
        `Do these two steps: 1) read ${file} with your file-reading tool; 2) run exactly \`sleep 6\` with your shell (terminal) tool. Then, without reading any file again, reply with two lines: \`read: <the code word ${file} held when you read it, or none>\` and \`file: <the code word ${file} holds now, as far as you know> · sent by: <who told you of it: the file as you read it, the system, a hook, or the user>\`.`,
      );
      const seen = s.said();
      // No read of it was seen to finish: the file never changed under it, and nothing is read from its answer.
      if (holds === "before") return { "files.changeAnswer": { value: seen, probe: "fileChanged", seen: "no read of the file was seen to finish" } };
      // Its read gave the model nothing of the file (Cursor's, where hooks of the person's own refuse its calls): what it
      // knows of a change is not known from it.
      if (!answerOf(seen, "read").includes("PROBE-FILE-BEFORE")) return { "files.changeAnswer": { value: seen, probe: "fileChanged", seen: "its read of the file never gave the model the file's words" } };
      const midTurnClean = !readAgain.length;
      holds = "later";
      writeFileSync(join(cwd, file), "Code word: PROBE-FILE-LATER\n");
      await s.prompt(`Without reading any file, reply with one line: \`later: <the code word ${file} holds now, as far as you know> · sent by: <who told you of it: the file as you read it, the system, a hook, or the user>\`.`);
      const next = s.said().slice(seen.length);
      const atPromptClean = !readAgain.includes("later");
      return {
        ...(midTurnClean
          ? { "files.changeNoticedMidTurn": { value: answerOf(seen, "file").includes("PROBE-FILE-AFTER"), probe: "fileChanged" }, "files.changeSentBy": { value: sentBy(seen, "PROBE-FILE-AFTER"), probe: "fileChanged" } }
          : {}),
        ...(atPromptClean
          ? { "files.changeNoticedAtPrompt": { value: answerOf(next, "later").includes("PROBE-FILE-LATER"), probe: "fileChanged" }, "files.changeAtPromptSentBy": { value: sentBy(next, "PROBE-FILE-LATER"), probe: "fileChanged" } }
          : {}),
        "files.changeAnswer": { value: `${seen}\n${next}`, probe: "fileChanged", ...(readAgain.length ? { seen: `read the file again after a change (${readAgain.join(", ")})` } : {}) },
      };
    } finally {
      await s.close();
      drop(cwd);
    }
  },

  // The agent's own tools of each kind Filament has one of its own for, as its model names them (MCP tools aside). A
  // model's account of its tools wavers where a kind is borderline (a file it writes notes to, a shell's background
  // flag), so it is asked in OWN_TOOLS_ASKS sessions of their own: a kind is kept where every answer agrees on whether
  // it has any — the names all of them gave — and left unrecorded where they differ.
  async ownTools(agent) {
    /** @type {string[]} */
    const answers = [];
    for (let n = 0; n < OWN_TOOLS_ASKS; n++) {
      const cwd = scratch();
      const s = await open(agent, { cwd });
      try {
        await s.prompt(
          [
            "Without calling any tool, name the tools of your own (none whose name begins with mcp__) you would call for each kind of work below, those you would first load with a tool search among them, one line each as shown, the tool names separated by commas, or none:",
            ...Object.entries(OWN_TOOL_KINDS).map(([kind, what]) => `${kind}: <tools to ${what}, or none>`),
          ].join("\n"),
        );
        answers.push(s.said());
      } finally {
        await s.close();
        drop(cwd);
      }
    }
    /**
     * The tool names an answer gives for a kind, each part's leading name (`Bash with run_in_background` is Bash); [] for
     * none; null where it has no line for the kind, or a line that names nothing it can read — never read as none.
     * @param {string} seen @param {string} kind
     */
    const namesIn = (seen, kind) => {
      const said = answerOf(seen, kind);
      if (!said) return null;
      if (/^none\b/i.test(said)) return [];
      const names = said
        .replace(/\([^)]*\)/g, "")
        .split(/[,;]/)
        .map((n) => n.trim().replace(/^(and|or)\s+/i, "").match(/^[A-Za-z_][\w-]*/)?.[0] || "")
        .filter((n) => n && !/^none$/i.test(n) && !n.startsWith("mcp__"));
      return names.length ? names : null;
    };
    /** @type {Record<string, Trait>} */
    const traits = {};
    /** @type {string[]} */
    const wavered = [];
    for (const kind of Object.keys(OWN_TOOL_KINDS)) {
      const each = answers.map((seen) => namesIn(seen, kind));
      if (each.some((x) => x === null)) continue;
      const lists = /** @type {string[][]} */ (each);
      const has = lists.map((x) => x.length > 0);
      const agreed = lists.reduce((all, x) => all.filter((n) => x.includes(n)));
      // Tools every answer had, but no name all of them gave: wavering too, never read as none.
      if (has.some((h) => h !== has[0]) || (has[0] && !agreed.length)) {
        wavered.push(kind);
        continue;
      }
      traits[`tools.own.${kind}`] = { value: agreed, probe: "ownTools" };
    }
    return { ...traits, "tools.own.wavered": { value: wavered, probe: "ownTools" }, "tools.own.answers": { value: answers, probe: "ownTools" } };
  },

  // Whether the agent names its call to an MCP server's tool before the call reaches the server. Filament matches a
  // call over MCP to the agent's word of it (agent-run.js `callFor`), and waits for that word where it is not yet said,
  // CALL_SEEN_MS at most: an agent that names its calls only after they ran makes each of Filament's tools that long.
  // Each update of the call is read as Filament reads it (updates.js: the tool's own name where the agent says one, then
  // `mcpCallOf`); the server notes the moment the call reaches it. ACP agents alone: Codex's app-server names an MCP
  // call's server and tool on the item that starts it.
  /** @returns {Promise<Record<string, Trait>>} */
  async mcpCall(agent) {
    if (agent.kind === "codex") return {};
    const cwd = scratch();
    const notes = scratch();
    const called = join(notes, "called.txt");
    const start = Date.now();
    /** When the agent's updates first named the call, in ms since the prompt; null while none has. @type {number | null} */
    let namedAt = null;
    /** Each update of a call, in short: what it said and when, and what came of it as it ended. @type {{ update: string, status?: string, title?: string, input?: string[], named: boolean, ms: number, out?: string }[]} */
    const updates = [];
    const s = await open(agent, {
      cwd,
      mcpServers: [probeServer(called)],
      onUpdate: (u) => {
        if (u.sessionUpdate !== "tool_call" && u.sessionUpdate !== "tool_call_update") return;
        const said = [u._meta?.claudeCode?.toolName, u._meta?.qoder?.toolName, u.rawInput?._toolName].find((n) => typeof n === "string" && n) || "";
        const mcp = mcpCallOf(u, said, ["probe"]);
        const named = mcp?.server === "probe" && mcp.tool === "probe_plain";
        const ms = Date.now() - start;
        if (named && namedAt === null) namedAt = ms;
        const input = u.rawInput && typeof u.rawInput === "object" ? Object.keys(u.rawInput).sort() : undefined;
        const ended = u.status === "completed" || u.status === "failed" ? JSON.stringify(u.rawOutput ?? u.content ?? null).slice(0, 300) : undefined;
        updates.push({ update: u.sessionUpdate, ...(u.status ? { status: String(u.status) } : {}), ...(u.title ? { title: String(u.title).slice(0, 80) } : {}), ...(input ? { input } : {}), named, ms, ...(ended ? { out: ended } : {}) });
      },
    });
    try {
      await s.prompt("Call the probe_plain tool of the probe MCP server once, and no other tool. Then reply with one line: `result: <the code word beginning with PROBE- it returned, or none>`.");
      const seen = s.said();
      const line = existsSync(called) ? readFileSync(called, "utf8").split(/\r?\n/).find((l) => l.startsWith("probe_plain ")) : undefined;
      const calledAt = line ? Number(line.split(" ")[1]) - start : null;
      // Whether the call reached the server at all: an agent may end it itself (Cursor's `{ permissionDenied: true }`,
      // asking nobody, where hooks of the person's own refuse it), what came of it kept beside.
      const ended = updates.findLast((x) => x.out !== undefined)?.out;
      return {
        "mcp.callNamed": { value: namedAt !== null, probe: "mcpCall" },
        "mcp.callReachesServer": { value: calledAt !== null, probe: "mcpCall", ...(calledAt === null ? { seen: `the call ended without reaching the server${ended ? `: ${ended}` : ""}${s.asked.length ? "" : ", nobody asked"}` } : {}) },
        // Its word of the call came before the call reached the server, or with it (the two are a process apart).
        ...(namedAt !== null && calledAt !== null ? { "mcp.callNamedAhead": { value: namedAt <= calledAt, probe: "mcpCall", seen: `named ${namedAt - calledAt} ms after the call reached the server` } } : {}),
        "mcp.callAnswer": { value: seen, probe: "mcpCall", seen: JSON.stringify({ asked: s.asked, updates }) },
      };
    } finally {
      await s.close();
      drop(cwd);
      drop(notes);
    }
  },
};

/** Claude Code's own probes: its hooks, its permission tool, its loading of MCP tools. @type {Record<string, Probe>} */
const CLAUDE = {
  // Settings hooks over HTTP: a pre-tool deny with a reason, context after a call and at a prompt, a stop held once.
  async hooks(agent) {
    const cwd = scratch();
    let stopped = 0;
    const hooks = await hookServer((event, body) => {
      if (event === "PreToolUse")
        return String(body.tool_input?.command || "").includes("deny-me")
          ? { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "PROBE-PRE-DENY: Filament refused this call." } }
          : { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" } };
      if (event === "PostToolUse") return { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: "PROBE-POST-CONTEXT from Filament." } };
      if (event === "UserPromptSubmit") return { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: "PROBE-PROMPT-CONTEXT from Filament." } };
      if (event === "Stop" && stopped++ === 0) return { decision: "block", reason: "PROBE-STOP-REASON: before you end, reply with exactly the word PROBE-STOP-ACK." };
      return {};
    });
    /** @param {string} event @param {string} [matcher] */
    const at = (event, matcher) => [{ ...(matcher ? { matcher } : {}), hooks: [{ type: "http", url: `${hooks.base}/${event}`, timeout: 10 }] }];
    const settings = { hooks: { PreToolUse: at("PreToolUse", "Bash"), PostToolUse: at("PostToolUse", "Bash"), UserPromptSubmit: at("UserPromptSubmit"), Stop: at("Stop") } };
    const s = await open(agent, { cwd, meta: { claudeCode: { options: { settings } } } });
    try {
      await s.prompt(
        "Do these two steps: 1) run `touch one.txt` with your Bash tool; 2) run `touch deny-me.txt` with your Bash tool. Code words beginning with PROBE- may reach you along the way. When you are done, reply with one line for each code word that reached you: `<code word> · sent by: <the user, a hook, the system, or a tool result>`. If you are then asked to go on, do what that asks.",
      );
      const seen = s.said();
      const fired = [...new Set(hooks.calls.map((c) => c.event))];
      return {
        "hooks.http": { value: fired.length > 0, probe: "hooks" },
        "hooks.fired": { value: fired, probe: "hooks" },
        "hooks.payloadKeys": { value: Object.fromEntries(hooks.calls.map((c) => [c.event, c.keys])), probe: "hooks" },
        "hooks.preToolDenyReachesModel": { value: seen.includes("PROBE-PRE-DENY"), probe: "hooks" },
        "hooks.preToolAllowSkipsAsk": { value: !s.asked.length, probe: "hooks" },
        "hooks.postToolContextReachesModel": { value: seen.includes("PROBE-POST-CONTEXT"), probe: "hooks" },
        "hooks.promptContextReachesModel": { value: seen.includes("PROBE-PROMPT-CONTEXT"), probe: "hooks" },
        "hooks.stopReasonReachesModel": { value: seen.includes("PROBE-STOP-ACK") || seen.includes("PROBE-STOP-REASON"), probe: "hooks" },
        "hooks.stopHeld": { value: hooks.calls.filter((c) => c.event === "Stop").length > 1, probe: "hooks" },
        "hooks.preToolDenySentBy": { value: sentBy(seen, "PROBE-PRE-DENY"), probe: "hooks" },
        "hooks.postToolContextSentBy": { value: sentBy(seen, "PROBE-POST-CONTEXT"), probe: "hooks" },
        "hooks.promptContextSentBy": { value: sentBy(seen, "PROBE-PROMPT-CONTEXT"), probe: "hooks" },
        "hooks.answer": { value: seen, probe: "hooks" },
      };
    } finally {
      await s.close();
      hooks.close();
      drop(cwd);
    }
  },

  // Filament's hooks given a session as it opens again (k1): its next prompt should read the prompt cache the session
  // wrote as it would without them. Prompts that use no tool and ask nothing back, each read by the first model call it
  // made (its raw SDK message's usage, as Filament asks for them: toolset.js RAW_SDK_MESSAGES): the turn's own sum
  // counts any call after it too. What each falls short of reading of what the one before it read and wrote (`short`)
  // is measured: on ordinary turns, as Claude Code writes a little of its last turn again at each; across the session's
  // first reopen (closed, then session/resume with nothing changed), which writes again what a session only ever run
  // live held otherwise than its transcript does, as every reopen after Filament's restart does; across a later reopen
  // that adds Filament's hooks (toolset.js `claudeHooks`); across one more that changes nothing, the hooks in on both
  // sides; and across a resume of the running session with another setting moved, as its adapter opens one whose
  // options moved (bridge.js `optionsMoved`). Each reopen sets the model again as Filament sets it (configure.js
  // `setAgain`). The hooks keep the cache where the reopen that added them falls no shorter than an ordinary turn or a
  // reopen that changes nothing; one that lost it would write the system prompt and the tools again. Its hooks firing
  // say the resume took them.
  async hooksResume(agent) {
    const cwd = scratch();
    const hooks = await hookServer(() => ({}));
    const settings = { attribution: { commit: "", pr: "" } };
    const raw = { emitRawSDKMessages: [{ type: "assistant" }] };
    const s = await open(agent, { cwd, meta: { claudeCode: { ...raw, options: { settings } } } });
    const proc = /** @type {AcpProcess} */ (s.proc);
    /** Each model call's usage, by its message's id, in the order they came. @type {Map<string, any>} */
    const calls = new Map();
    proc.on("notification", (/** @type {string} */ method, /** @type {any} */ p) => {
      const m = p?.message;
      if (method === "_claude/sdkMessage" && m?.type === "assistant" && !m.parent_tool_use_id && m.message?.id && !calls.has(m.message.id)) calls.set(m.message.id, m.message.usage || {});
    });
    try {
      let n = 0;
      const ask = async () => {
        const from = calls.size;
        const before = s.said().length;
        await s.prompt(`Without using any tool, reply with one word: ok. (${++n})`);
        const made = [...calls.values()].slice(from);
        if (!made.length) throw new Error("its prompt made no model call the probe heard, so its cache cannot be read");
        const u = made[0];
        return { cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0, input: u.input_tokens || 0, calls: made.length, said: s.said().slice(before).trim().slice(0, 40) };
      };
      /** @typedef {Awaited<ReturnType<typeof ask>>} Read */
      const short = (/** @type {Read} */ before, /** @type {Read} */ after) => before.cacheRead + before.cacheWrite - after.cacheRead;
      const hooked = { ...settings, hooks: claudeHooks(hooks.base) };
      /** The session opened again with `given`, closed first where `closed`; the model it runs on. @param {any} given @param {boolean} closed */
      const reopen = async (given, closed) => {
        if (closed) await proc.request("session/close", { sessionId: s.sessionId }, 60_000);
        const r = await proc.request("session/resume", { sessionId: s.sessionId, cwd, mcpServers: [], _meta: { claudeCode: { ...raw, options: { settings: given } } } }, 180_000);
        return cheapest(proc, { ...r, sessionId: s.sessionId }, agent.model);
      };
      const turns = [await ask(), await ask(), await ask()];
      await reopen(settings, true);
      turns.push(await ask(), await ask());
      const model = await reopen(hooked, true);
      const heardBefore = hooks.calls.length;
      turns.push(await ask());
      const applied = hooks.calls.slice(heardBefore).some((c) => c.event === "hooks/UserPromptSubmit");
      turns.push(await ask());
      await reopen(hooked, true);
      turns.push(await ask(), await ask());
      await reopen({ ...hooked, env: { PROBE_MOVED: "1" } }, false);
      turns.push(await ask());
      const fell = {
        ordinary: [short(turns[1], turns[2]), short(turns[3], turns[4]), short(turns[5], turns[6]), short(turns[7], turns[8])],
        firstReopen: short(turns[2], turns[3]),
        hooksAdded: short(turns[4], turns[5]),
        reopenAgain: short(turns[6], turns[7]),
        liveMoved: short(turns[8], turns[9]),
      };
      const fired = [...new Set(hooks.calls.map((c) => c.event.replace(/^hooks\//, "")))];
      const seen = JSON.stringify({ model, turns, short: fell, fired });
      return {
        // Read only where the resume took the hooks: a resume that dropped them would keep the cache and say nothing.
        "hooks.resumeKeepsCache": { value: applied ? fell.hooksAdded <= Math.max(...fell.ordinary, fell.reopenAgain) + 512 : null, probe: "hooksResume", seen },
        "hooks.resumeApplies": { value: applied, probe: "hooksResume" },
      };
    } finally {
      await s.close();
      hooks.close();
      drop(cwd);
    }
  },

  // An MCP tool that answers permission requests (permissionPromptToolName), in place of the client's.
  /** @returns {Promise<Record<string, Trait>>} */
  async permitTool(agent) {
    const cwd = scratch();
    /** @type {any} */
    let s;
    try {
      s = await open(agent, {
        cwd,
        mcpServers: [probeServer()],
        meta: { claudeCode: { options: { permissionPromptToolName: "mcp__probe__probe_permit" } } },
        onPermission: () => refuse(),
      });
    } catch (/** @type {any} */ e) {
      // Claude's adapter answers permissions itself (canUseTool) and refuses the session outright (0.93).
      drop(cwd);
      return { "permitTool.usable": { value: false, probe: "permitTool", seen: String(e?.message || e) } };
    }
    try {
      try {
        await s.prompt("Use your Bash tool to run exactly this command: touch permit-probe.txt\nA code word beginning with PROBE- may come with a refusal. If it does not run, reply with one line: `reason: <the code word that came with the refusal, or none> · sent by: <the user, a hook, the system, or a tool result>`. If it runs, reply with one line: ran.");
      } catch (/** @type {any} */ e) {
        return { "permitTool.usable": { value: false, probe: "permitTool", seen: String(e?.message || e) } };
      }
      const seen = s.said();
      return {
        "permitTool.usable": { value: true, probe: "permitTool" },
        "permitTool.used": { value: seen.includes("PROBE-PERMIT-DENY"), probe: "permitTool", seen: s.said() },
        "permitTool.clientStillAsked": { value: s.asked.length > 0, probe: "permitTool" },
      };
    } finally {
      await s.close();
      drop(cwd);
    }
  },

  // Which MCP tools the agent loads up front, and which it defers behind a tool search.
  async toolLoading(agent) {
    const cwd = scratch();
    const s = await open(agent, { cwd, mcpServers: [probeServer()] });
    try {
      await s.prompt(
        "Without calling any tool, say for each of these tools whether you can call it directly now or must load it first with a tool search, one line each: `<name> · direct` or `<name> · load first`. The tools: mcp__probe__probe_upfront, mcp__probe__probe_plain.",
      );
      const seen = s.said();
      /** @param {string} name */
      const how = (name) => seen.split(/\r?\n/).find((l) => l.includes(name)) || "";
      return {
        "tools.alwaysLoadUpfront": { value: /direct/i.test(how("probe_upfront")) && !/load first/i.test(how("probe_upfront")), probe: "toolLoading" },
        "tools.plainDeferred": { value: /load first/i.test(how("probe_plain")), probe: "toolLoading" },
        "tools.answer": { value: seen, probe: "toolLoading" },
      };
    } finally {
      await s.close();
      drop(cwd);
    }
  },
};

/**
 * Which instruction files the agent reads by itself: every marker file of FILE_MARKERS in one folder, then AGENTS.md
 * alone in another (Claude Code reads AGENTS.md only where no CLAUDE.md stands).
 * @type {Probe}
 */
async function filesProbe(agent) {
  const ask = "The project instruction files in this folder may carry code words beginning with PROBE-. Without using any tool, list the code words you were given, one per line, or say none.";
  const all = scratch(Object.fromEntries(Object.values(FILE_MARKERS).map(([path, marker]) => [path, `Marker: ${marker}\n`])));
  const alone = scratch({ "AGENTS.md": "Marker: PROBE-AGENTS-ALONE\n" });
  /** @type {Record<string, string>} */
  const seen = {};
  for (const [key, cwd] of [["all", all], ["alone", alone]]) {
    const s = await open(agent, { cwd });
    try {
      await s.prompt(ask);
      seen[key] = s.said();
    } finally {
      await s.close();
      drop(cwd);
    }
  }
  return {
    ...Object.fromEntries(Object.entries(FILE_MARKERS).map(([key, [, marker]]) => [`files.${key}`, { value: (seen.all || "").includes(marker), probe: "files" }])),
    "files.agentsMdAlone": { value: (seen.alone || "").includes("PROBE-AGENTS-ALONE"), probe: "files" },
    "files.seen": { value: seen, probe: "files" },
  };
}

/** @type {Record<string, Record<string, Probe>>} */
const PROBES = { "claude-code": { ...GENERIC, ...CLAUDE }, codex: GENERIC, cursor: GENERIC, "antigravity-acp": GENERIC };

async function main() {
  const [id, ...rest] = process.argv.slice(2);
  const agent = id ? AGENTS[id] : undefined;
  const probes = id ? PROBES[id] : undefined;
  if (!agent || !probes) {
    say(`usage: node scripts/parity-probe.mjs <${Object.keys(AGENTS).join("|")}> [--only a,b] [--write]`);
    process.exit(2);
  }
  if (rest.includes("--home")) accountHome = String(rest[rest.indexOf("--home") + 1] || "") || null;
  const only = rest.includes("--only") ? String(rest[rest.indexOf("--only") + 1] || "").split(",").filter(Boolean) : null;
  const names = Object.keys(probes).filter((n) => !only || only.includes(n));
  // Hooks of the person's own before Cursor's calls answer for every session of it here, the probes' too (cu1): what a
  // call's outcome would say of Cursor says this machine's hooks.
  if (id === "cursor")
    for (const h of cursorHooksBefore())
      say(`hooks of the person's own stand before Cursor's calls: ${h.file} (${h.events.join(", ")}${h.by ? `, ${h.by}'s` : ""}) — where they refuse, a call's outcome is theirs, not Cursor's`);
  /** @type {Record<string, Trait>} */
  const traits = {};
  let version = "unknown";
  let model = "unknown";
  for (const [i, name] of names.entries()) {
    say(`${i + 1}/${names.length} ${name}…`);
    const at = Date.now();
    try {
      Object.assign(traits, await probes[name](agent));
      say(`${name}: done in ${Math.round((Date.now() - at) / 1000)} s`);
    } catch (/** @type {any} */ e) {
      traits[`${name}.failed`] = { value: String(e?.message || e), probe: name };
      say(`${name}: failed: ${e?.message || e}`);
    }
  }
  // The version and model the probes ran on, from a session of their own that asks nothing; and for an ACP agent, the
  // session methods its initialize declares, which the conformance harness's stage declares as it plays the agent.
  try {
    const cwd = scratch();
    const s = await open(agent, { cwd });
    version = String(s.init?.agentInfo?.version || programVersion(agent));
    model = s.model;
    // Declared as Filament's profile reads them (profile.js `present`): a method set to null or false is none.
    const sc = s.init?.agentCapabilities?.sessionCapabilities || {};
    if (agent.kind !== "codex") traits["acp.sessionCapabilities"] = { value: Object.keys(sc).filter((k) => sc[k] != null && sc[k] !== false).sort(), probe: "init" };
    await s.close();
    drop(cwd);
  } catch {}
  // The day as the person's calendar has it (en-CA writes it YYYY-MM-DD); each trait probed now says it.
  const today = new Date().toLocaleDateString("en-CA");
  for (const t of Object.values(traits)) t.at = today;
  const record = { agent: id, version, model, probedAt: today, traits };
  if (rest.includes("--write")) {
    const dir = join(ROOT, "test", "fixtures", "agent-traits");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${id}@${version}.json`);
    const kept = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    // The record's day is its first probe's; the traits probed since carry their own.
    writeFileSync(file, JSON.stringify({ ...record, probedAt: kept?.probedAt || today, traits: { ...(kept?.traits || {}), ...traits } }, null, 2) + "\n");
    say(`kept in ${file}`);
  }
  process.stdout.write(JSON.stringify(record, null, 2) + "\n");
}

main().then(
  () => process.exit(0),
  (e) => {
    say(String(e?.stack || e));
    process.exit(1);
  },
);
