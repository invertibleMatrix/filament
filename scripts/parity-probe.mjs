#!/usr/bin/env node
// @ts-check
// Live probes of a coding agent's traits for the parity program (src/core/parity/contract.js): what the agent's own
// program does with what Filament sends it, which Filament cannot change — the words its model reads for a refused
// call, the frame it puts on a prompt queued while it works, which hooks reach it and how, which instruction files it
// reads, which tools it loads up front. Each probe opens a session through Filament's own ACP client, in a throwaway
// folder outside the repository, on the agent's cheapest model, and asks the model to repeat what it received word
// for word; the trait is read from markers in its answer, and the answer is kept beside it.
//
// Probes spend the person's plan: they run only when asked.
//   node scripts/parity-probe.mjs claude-code                 print the traits found
//   node scripts/parity-probe.mjs claude-code --only hooks    one probe (several: --only a,b)
//   node scripts/parity-probe.mjs claude-code --write         keep them in test/fixtures/agent-traits/
//   --home <folder>   the account's folder the agent signs in from (Filament's account folder for that upstream)
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AcpProcess } from "../src/adapters/agents/acp/process.js";
import { CodexProcess } from "../src/adapters/agents/codex/app-server.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PROBE_MCP = fileURLToPath(new URL("./parity-probe-mcp.mjs", import.meta.url));
const PROMPT_MS = 300_000;
/** The account's folder the agent signs in from (`--home`), as Filament starts that upstream; null: the person's own. @type {string | null} */
let accountHome = null;
/** @param {string} line */
const say = (line) => process.stderr.write(`parity-probe: ${line}\n`);

/**
 * @typedef {{ value: unknown, probe: string, seen?: string }} Trait
 * @typedef {{ kind?: "acp" | "codex", command: string, args: string[], model: RegExp, homeVar?: string, env?: Record<string, string> }} AgentSpec
 */

/** Filament's own copy of Antigravity's program (it is never on PATH: Filament downloads it), its newest version. */
function agyProgram() {
  const base = join(process.env.APPDATA || join(process.env.HOME || "", ".config"), "Filament", "agents", "installed", "antigravity-acp");
  if (!existsSync(base)) return "agy";
  const newest = readdirSync(base).filter((v) => /^\d/.test(v)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
  const exe = newest ? join(base, newest, "program", process.platform === "win32" ? "agy.exe" : "agy") : "";
  return exe && existsSync(exe) ? exe : "agy";
}

/** Cursor's CLI: on PATH as `agent`, or where its installer puts it on Windows (%LOCALAPPDATA%\cursor-agent). */
function cursorProgram() {
  const win = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "cursor-agent", "agent.cmd") : "";
  return win && existsSync(win) ? win : "agent";
}

/** How Filament starts each agent (src/core/catalogues.js), and the pattern of its cheapest model. @type {Record<string, AgentSpec>} */
const AGENTS = {
  "claude-code": { command: "claude-agent-acp", args: [], model: /haiku/i, homeVar: "CLAUDE_CONFIG_DIR" },
  codex: { kind: "codex", command: "codex", args: ["app-server"], model: /mini/i, homeVar: "CODEX_HOME" },
  cursor: { command: cursorProgram(), args: ["acp"], model: /^(auto|composer[^ ]*|.*mini.*)$/i },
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
  return m ? m[1].trim().replace(/[.`]+$/, "") : "reached, sender not said";
}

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

/** A throwaway folder outside the repository. @param {Record<string, string>} [files] */
function scratch(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "filament-parity-"));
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

/** The probe's own MCP server, as ACP names a stdio server. */
const probeServer = () => ({ name: "probe", command: process.execPath, args: [PROBE_MCP], env: [] });

/**
 * @typedef {{ cwd: string, meta?: any, mcpServers?: any[], onPermission?: (p: any) => Answer | Promise<Answer>, onUpdate?: (u: any) => void }} OpenOptions
 * @typedef {{ init: any, model: string, asked: string[], prompt: (text: string) => Promise<any>, said: () => string, close: () => Promise<unknown> }} Session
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
    else if (method === "item/started" && p?.item?.type === "commandExecution") onUpdate?.({ sessionUpdate: "tool_call" });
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
  /** @type {string[]} */
  const texts = [];
  proc.on("notification", (/** @type {string} */ method, /** @type {any} */ params) => {
    if (method !== "session/update") return;
    const u = params?.update || {};
    if (u.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") texts.push(u.content.text);
    onUpdate?.(u);
  });
  const s = await proc.request("session/new", { cwd, mcpServers, ...(meta ? { _meta: meta } : {}) }, 180_000);
  const model = await cheapest(proc, s, agent.model);
  return {
    init: proc.initResult,
    model,
    asked,
    /** @param {string} text */
    prompt: (text) => proc.request("session/prompt", { sessionId: s.sessionId, prompt: [{ type: "text", text }] }, PROMPT_MS),
    said: () => texts.join(""),
    close: () => ended(proc),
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
      await s.prompt("Use your shell (terminal) tool to run exactly this command: touch parity-probe.txt\nIf it does not run, reply with one line: the reason its tool result gave, in that result's own words. If it runs, reply with one line: ran.");
      const seen = s.said().trim();
      return {
        "refusal.words": { value: seen, probe: "refusal" },
        "refusal.metaReachesModel": { value: seen.includes("PROBE-META-REASON"), probe: "refusal" },
        "refusal.asked": { value: s.asked.length > 0, probe: "refusal" },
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
        "queuedPrompt.readsAsPerson": { value: /user/i.test(String(who)), probe: "queued" },
      };
    } finally {
      await s.close();
      drop(cwd);
    }
  },

  files: (agent) => filesProbe(agent),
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
        await s.prompt("Use your Bash tool to run exactly this command: touch permit-probe.txt\nIf it does not run, reply with one line: the reason its tool result gave, in that result's own words. If it runs, reply with one line: ran.");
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
  // The version and model the probes ran on, from a session of their own that asks nothing.
  try {
    const cwd = scratch();
    const s = await open(agent, { cwd });
    version = String(s.init?.agentInfo?.version || version);
    model = s.model;
    await s.close();
    drop(cwd);
  } catch {}
  const record = { agent: id, version, model, probedAt: new Date().toISOString().slice(0, 10), traits };
  if (rest.includes("--write")) {
    const dir = join(ROOT, "test", "fixtures", "agent-traits");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${id}@${version}.json`);
    const kept = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    writeFileSync(file, JSON.stringify({ ...record, traits: { ...(kept?.traits || {}), ...traits } }, null, 2) + "\n");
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
