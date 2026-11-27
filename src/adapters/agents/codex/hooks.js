// @ts-check
// Filament's hooks for Codex (s4-midturn: k1–k3 as Claude Code takes them). Codex's hooks can call a tool of an MCP
// server its thread was given (an `mcp_tool` handler), so Filament's reach the running turn through the server it gives
// each thread already — its token their capability, as it is its tools' — with no process started per hook: the hook
// tool is answered by the hook door, as Claude Code's HTTP hooks are (http/agent-hooks.js), and never listed, so no
// model sees it (http/mcp.js). They go as the app-server's launch flags (`-c hooks.<Event>=…`), the same for every
// thread and naming no token. Codex holds such hooks untrusted until a config trusts their exact hash; Filament gives
// that trust in the config of each thread it opens with its server (`hooks.state`), read from the app-server's own list
// of them (`hooks/list`) once a process, as Codex computes it. A thread opened without that trust — without Filament's
// server, or Filament's summary fork — runs none of them, and says nothing of them. The person's own hooks and their
// trust stand as their config has them: each config adds its own hooks beside the rest, and a thread's trust joins
// theirs. All of it verified against Codex 0.163.0 offline (s4-midturn's note, 11-27).
import { HOOK_TOOL, hookTimeoutS } from "../turn-bridge.js";

/** Filament's server in a thread's config (`mcp_servers.filament`), which its hooks call. */
export const FILAMENT_SERVER = "filament";

/**
 * The events Filament's hooks are given at, each with the fields of Codex's input to it that the hook hands on, by
 * name: a whole value of `${field}` keeps its JSON type (`tool_input` an object, `stop_hook_active` a boolean). Before
 * a call: the person's objection and their own pre-tool hooks refuse it, or their hooks rewrite it, which Codex runs as
 * rewritten (app/acp-turn.js `preToolOwn`). After one and
 * as the turn would end: what the turn owes the agent (`hookSaid`). Before a compaction: the person's own pre-compact
 * hooks (k8). Not as the person's message goes in, where Filament has nothing to say.
 */
export const CODEX_HOOK_INPUTS = Object.freeze({
  PreToolUse: ["tool_name", "tool_input", "tool_use_id", "turn_id", "session_id"],
  PostToolUse: ["tool_name", "tool_input", "tool_response", "tool_use_id", "turn_id", "session_id"],
  Stop: ["stop_hook_active", "last_assistant_message", "turn_id", "session_id"],
  PreCompact: ["trigger", "turn_id", "session_id"],
});
/**
 * What one answer of Filament's hook after a call, and of the one as its turn would end, carries whole to Codex's model
 * (turn-bridge.js `HookMost`): Codex 0.163 keeps a hook's words whole to about 2,500 tokens, counted at one a 4 bytes
 * (10,000 characters went whole, 11,000 did not); past them, their head and tail, the whole saved under its temp folder
 * (`hook_outputs`) — the post-tool words and the stop's reason alike, an mcp_tool handler taking no limit of its own
 * (t-hook-cap, offline 11-27). 9,000 bytes keeps a margin.
 * @type {import("../turn-bridge.js").HookMost}
 */
export const CODEX_HOOK_MOST = Object.freeze({ PostToolUse: 9000, Stop: 9000 });
/** Codex's own names for those events, as its list of hooks says them. @type {Readonly<Record<string, string>>} */
const LISTED = Object.freeze({ preToolUse: "PreToolUse", postToolUse: "PostToolUse", stop: "Stop", preCompact: "PreCompact" });

/**
 * The app-server's launch flags that give Filament's hooks: one per event, every call matched where the event has
 * calls, waiting the event's own time (turn-bridge.js `hookTimeoutS`, as Claude Code's), its input the event's name
 * and its fields. Written in TOML's single-quoted strings, which nothing on a command line reads otherwise: no shell, nor
 * the cmd.exe an npm shim may start through, ever sees a double quote of theirs.
 * @returns {string[]}
 */
export function codexHookFlags() {
  return Object.entries(CODEX_HOOK_INPUTS).flatMap(([event, fields]) => {
    const input = [`event='${event}'`, ...fields.map((f) => `${f}='\${${f}}'`)].join(",");
    const matcher = event === "PreToolUse" || event === "PostToolUse" ? "matcher='*'," : "";
    return ["-c", `hooks.${event}=[{${matcher}hooks=[{type='mcp_tool',server='${FILAMENT_SERVER}',tool='${HOOK_TOOL}',timeout=${hookTimeoutS(event)},input={${input}}}]}]`];
  });
}

/**
 * @typedef {{ state: Record<string, { trusted_hash: string }>, events: string[] }} HookTrust
 *   `state`: what trusts Filament's hooks in a thread's config (`hooks.state`); `events`: the events they are at
 */
/**
 * What trusts Filament's hooks, read from the app-server's answer to `hooks/list`: each of its launch flags' hooks that
 * calls Filament's hook tool, by the key and the hash Codex holds for it now. Codex says the hash; Filament cannot make
 * it. `why` where none of them is there to trust: a Codex that takes no such hooks, or one whose config keeps them from
 * it.
 * @param {any} listed
 * @returns {HookTrust | { why: string }}
 */
export function hookTrustOf(listed) {
  const entries = Array.isArray(listed?.data) ? listed.data : [];
  /** @type {Record<string, { trusted_hash: string }>} */
  const state = {};
  /** @type {Set<string>} */
  const events = new Set();
  for (const e of entries)
    for (const h of Array.isArray(e?.hooks) ? e.hooks : []) {
      const event = LISTED[String(h?.eventName)];
      if (!event || h.source !== "sessionFlags" || h.handlerType !== "mcpTool" || h.server !== FILAMENT_SERVER || h.tool !== HOOK_TOOL) continue;
      if (h.enabled === false || typeof h.key !== "string" || typeof h.currentHash !== "string" || !h.currentHash) continue;
      state[h.key] = { trusted_hash: h.currentHash };
      events.add(event);
    }
  if (events.size) return { state, events: [...events] };
  const errors = entries.flatMap((/** @type {any} */ e) => (Array.isArray(e?.errors) ? e.errors : [])).map((/** @type {any} */ x) => String(x?.message || "")).filter(Boolean);
  return { why: errors.length ? `Codex's list of hooks holds none of Filament's (${errors.join("; ").slice(0, 200)})` : "Codex's list of hooks holds none of Filament's" };
}

/** A value as the words that stand for it: a string as it is, anything else as JSON. @param {unknown} v */
const wordsOf = (v) => (typeof v === "string" ? v : JSON.stringify(v ?? null));

/**
 * Filament's answer to one of Codex's hooks — the door's, in the words Claude Code takes (http/agent-hooks.js) — in
 * those Codex 0.163 acts on, and nothing else of it: Codex fails a hook whose answer holds what it does not take. Before
 * a call, a refusal: its reason is the refused call's result ("Command blocked by PreToolUse hook: <reason>…"); or the
 * call's input rewritten, `allow` with `updatedInput`, which it takes together alone (hooks/src/engine/output_parser.rs:
 * `allow` without the input fails the hook, as the input without `allow` does) and runs as given — a command's and a
 * patch's `command`, an MCP tool's arguments —, asking its own approval of it after (the parity probe's `hookRewrite`).
 * It takes no `ask`, and Filament gives none for a call Codex asks the person about itself (its approval requests reach
 * the chat's switch). After a call, Filament's words, which its model reads as a developer
 * message after the call; and the call's result rewritten (k15): Codex takes no rewrite of a result, but a block's
 * reason stands in its place, so the result with the text the chat hides taken out goes as one — its words alone,
 * without Codex's own lines around a command's output. As the turn would end, a block, whose reason its model reads as
 * the hook's (`<hook_prompt …>`). Before a compaction, nothing: Codex writes its summary in its own words.
 * @param {string} event @param {any} body
 * @returns {object}
 */
export function codexHookAnswer(event, body) {
  const out = body?.hookSpecificOutput && typeof body.hookSpecificOutput === "object" ? body.hookSpecificOutput : {};
  if (event === "PreToolUse") {
    if (out.permissionDecision === "deny") return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: String(out.permissionDecisionReason || "") } };
    const rewritten = out.updatedInput;
    return out.permissionDecision === "allow" && rewritten && typeof rewritten === "object" && !Array.isArray(rewritten) ? { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: rewritten } } : {};
  }
  if (event === "PostToolUse") {
    const context = typeof out.additionalContext === "string" && out.additionalContext ? { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: out.additionalContext } } : {};
    const rewritten = "updatedToolOutput" in out ? { decision: "block", reason: wordsOf(out.updatedToolOutput) } : {};
    return { ...rewritten, ...context };
  }
  if (event === "Stop") return body?.decision === "block" && typeof body.reason === "string" ? { decision: "block", reason: body.reason } : {};
  return {};
}
