// @ts-check
// A plugin's hooks as Claude Code runs them (HarnessV4_SpacesPlugins_Plan B3), pure: a hook written for Claude's events
// runs at Filament's moment for it (core/plugin-parts.js HOOK_MOMENTS), and what passes between them is translated both
// ways. What the hook reads: Claude's JSON on stdin — `session_id`, `cwd`, `hook_event_name`, the tool's name and
// input as Claude names them (`bash` is Bash, `edit` Edit or MultiEdit, its `path` a `file_path`), the result. What it
// says: exit 2 blocks, stderr the reason; `decision: "block"` with a reason; before a tool, `permissionDecision: "deny"`
// or `updatedInput`, the input rewritten, translated back into Filament's; `continue: false` stops. Anything else lets
// it be, as in Claude, where a hook that fails otherwise is no block. Its matcher matches the tool by either name.

import { isAbsolute, resolve } from "node:path";
import { patchSection, patchText, readPatch, shellPatch, shellPatchCommand } from "./codex-items.js";

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** Filament's moment → Claude's event. */
export const CLAUDE_EVENTS = Object.freeze({ "pre-tool": "PreToolUse", "post-tool": "PostToolUse", "turn-end": "Stop", "session-start": "SessionStart", "prompt-submit": "UserPromptSubmit", "pre-compact": "PreCompact", "subagent-end": "SubagentStop" });
/** @typedef {keyof typeof CLAUDE_EVENTS} HookMoment */

/** Claude's name for each of Filament's own tools; an MCP server's tool is `mcp__<server>__<tool>` in both. */
const CLAUDE_TOOLS = Object.freeze({
  read: "Read",
  write: "Write",
  edit: "Edit",
  bash: "Bash",
  bash_background: "Bash",
  bash_output: "BashOutput",
  bash_kill: "KillShell",
  powershell: "PowerShell",
  grep: "Grep",
  glob: "Glob",
  web_fetch: "WebFetch",
  web_search: "WebSearch",
});

/** grep's `output` ↔ Grep's `output_mode`. */
const GREP_MODES = Object.freeze({ content: "content", files: "files_with_matches", count: "count" });

/** An object of the keys whose value is not undefined. @param {Record<string, any>} o */
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/**
 * The names a hook's matcher matches a call by: Filament's, Claude's — `edit` both Edit and MultiEdit, as it does both —,
 * and a plugin's own MCP server's tool as Claude names it, `mcp__plugin_<plugin>_<server>__<tool>`, where the hook's
 * plugin brought that server (`aliases`: Filament's server name → Claude's).
 * @param {string} tool @param {Record<string, string> | null} [aliases]
 * @returns {string[]}
 */
export function claudeNames(tool, aliases = null) {
  const t = String(tool || "");
  const mcp = /^mcp__(.+?)__(.+)$/.exec(t);
  if (mcp) return aliases && Object.hasOwn(aliases, mcp[1]) ? [t, `mcp__${aliases[mcp[1]]}__${mcp[2]}`] : [t];
  const claude = /** @type {Record<string, string>} */ (CLAUDE_TOOLS)[t];
  return t === "edit" ? [t, "Edit", "MultiEdit"] : claude ? [t, claude] : [t];
}

/**
 * Whether a Claude matcher matches one of the names: none or `*` matches every one; a name, or names joined by `|`,
 * matches exactly; anything else is a regular expression over the whole name. One that is no expression matches none.
 * @param {unknown} matcher @param {readonly string[]} names
 */
export function claudeMatches(matcher, names) {
  const m = String(matcher ?? "").trim();
  if (!m || m === "*") return true;
  if (/^[A-Za-z0-9_|-]+$/.test(m)) return m.split("|").some((x) => names.includes(x));
  try {
    const re = new RegExp(`^(?:${m})$`);
    return names.some((n) => re.test(n));
  } catch {
    return false;
  }
}

/**
 * A call of Filament's as Claude's hook reads it: the tool's Claude name and its input in Claude's fields. A tool
 * Claude has no such tool for keeps its name and input.
 * @param {string} tool @param {any} input @returns {{ name: string, input: any }}
 */
export function claudeCall(tool, input) {
  const i = isObject(input) ? input : {};
  const ms = (/** @type {unknown} */ s) => (typeof s === "number" && s > 0 ? Math.round(s * 1000) : undefined);
  switch (tool) {
    case "read":
      return { name: "Read", input: defined({ file_path: i.path, offset: i.offset, limit: i.limit, pages: i.pages }) };
    case "write":
      return { name: "Write", input: defined({ file_path: i.path, content: i.content }) };
    case "edit": {
      const edits = (Array.isArray(i.edits) ? i.edits : []).map((/** @type {any} */ e) => defined({ old_string: e?.oldText, new_string: e?.newText, replace_all: e?.replaceAll }));
      // A Codex patch's deletion or move of the file (`patchCalls`), which Claude has no tool of its own for.
      const moved = defined({ deleted: i.deleted === true ? true : undefined, moved_to: i.movedTo, moved_from: i.from });
      return edits.length === 1 ? { name: "Edit", input: defined({ file_path: i.path, ...edits[0], ...moved }) } : { name: "MultiEdit", input: defined({ file_path: i.path, edits, ...moved }) };
    }
    case "bash":
    case "powershell":
      return { name: /** @type {string} */ (/** @type {any} */ (CLAUDE_TOOLS)[tool]), input: defined({ command: i.command, timeout: ms(i.timeout) }) };
    case "bash_background":
      return { name: "Bash", input: defined({ command: i.command, run_in_background: true }) };
    case "bash_output":
      return { name: "BashOutput", input: defined({ bash_id: i.id }) };
    case "bash_kill":
      return { name: "KillShell", input: defined({ shell_id: i.id }) };
    case "grep":
      return {
        name: "Grep",
        input: defined({
          pattern: i.literal === true && typeof i.pattern === "string" ? i.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : i.pattern,
          path: i.path,
          glob: i.glob,
          type: i.type,
          output_mode: /** @type {any} */ (GREP_MODES)[i.output] ?? undefined,
          "-C": i.context,
          "-B": i.before,
          "-A": i.after,
          multiline: i.multiline,
          "-i": i.ignoreCase,
          head_limit: i.limit,
          offset: i.offset,
        }),
      };
    default: {
      const claude = /** @type {Record<string, string>} */ (CLAUDE_TOOLS)[tool];
      return { name: claude || tool, input: i };
    }
  }
}

/**
 * A Claude hook's `updatedInput` as Filament's tool takes it: Claude's fields back into Filament's, what it leaves out
 * left out. A tool Claude has no such tool for takes it as given.
 * @param {string} tool @param {Record<string, any>} given @returns {Record<string, any>}
 */
export function filamentArgs(tool, given) {
  const g = isObject(given) ? given : {};
  const secs = (/** @type {unknown} */ ms) => (typeof ms === "number" && ms > 0 ? Math.max(1, Math.round(ms / 1000)) : undefined);
  const path = g.file_path ?? g.path;
  switch (tool) {
    case "read":
      return defined({ path, offset: g.offset, limit: g.limit, pages: g.pages });
    case "write":
      return defined({ path, content: g.content });
    case "edit": {
      // A Codex patch's deletion of the file (`patchCalls`) makes no edit: one given back with none named has none.
      const deleted = g.deleted === true;
      const list = Array.isArray(g.edits) ? g.edits : deleted && g.old_string === undefined && g.oldText === undefined ? [] : [g];
      const edits = list.map((/** @type {any} */ e) => defined({ oldText: e?.old_string ?? e?.oldText, newText: e?.new_string ?? e?.newText, replaceAll: e?.replace_all ?? e?.replaceAll }));
      return defined({ path, edits, deleted: deleted ? true : undefined, movedTo: g.moved_to ?? g.movedTo, from: g.moved_from ?? g.from });
    }
    case "bash":
    case "powershell":
      return defined({ command: g.command, timeout: secs(g.timeout) });
    case "bash_background":
      return defined({ command: g.command });
    case "bash_output":
    case "bash_kill":
      return defined({ id: g.bash_id ?? g.shell_id ?? g.id });
    case "grep": {
      const mode = Object.entries(GREP_MODES).find(([, v]) => v === g.output_mode)?.[0];
      return defined({ pattern: g.pattern, path: g.path, glob: g.glob, type: g.type, output: mode, context: g["-C"], before: g["-B"], after: g["-A"], multiline: g.multiline, ignoreCase: g["-i"], limit: g.head_limit, offset: g.offset });
    }
    default:
      return g;
  }
}

/** Filament's name for each of Claude's tools Filament has one of: `CLAUDE_TOOLS` turned round, MultiEdit an edit. */
const FILAMENT_TOOLS = Object.freeze({ Read: "read", Write: "write", Edit: "edit", MultiEdit: "edit", Bash: "bash", BashOutput: "bash_output", KillShell: "bash_kill", PowerShell: "powershell", Grep: "grep", Glob: "glob", WebFetch: "web_fetch", WebSearch: "web_search" });

/** Codex's edit tool, as its hooks name it (codex-rs; the trait `hooks.editCalls`): its patch handed as `command`. */
export const CODEX_PATCH = "apply_patch";

/**
 * Whether the person's pre-tool and post-tool hooks run on a call of Claude Code's or Codex's (k8), as the loop runs
 * them on its hands', the web's and an MCP server's tools alone: a tool Filament has as one of those (`FILAMENT_TOOLS`;
 * Codex's commands are `Bash` and its edits `apply_patch`, `filamentCalls`), or another server's over MCP — never
 * Filament's own server's, nor Claude's planning and sub-agent tools (Task, TodoWrite, Skill, ExitPlanMode,
 * AskUserQuestion), which the loop's hooks never see either. @param {string} name
 */
export const hooksSeeCall = (name) => Object.hasOwn(FILAMENT_TOOLS, name) || name === CODEX_PATCH || (/^mcp__/.test(name) && !/^mcp__filament__/.test(name));

/**
 * A call of a coding agent's as Filament's own hooks read it, as the calls of Filament's it does the work of: one
 * (`filamentCall`) — but Codex's `apply_patch`, a call a file it touches (`patchCalls`), each with the patch it is of
 * (`patch`: its text, the folder its paths are of, its place among its calls). `shellPatches`: the agent applies a
 * patch its model runs through its shell itself, its hooks seeing the command alone (Codex: `shellPatch`), so such a
 * command is that command's call and its patch's besides, its paths of the folder it names.
 * @param {string} name @param {any} input @param {string} cwd @param {{ shellPatches?: boolean }} [o]
 * @returns {{ tool: string, input: Record<string, any>, what?: string, patch?: { text: string, cwd: string, index: number } }[]}
 */
export function filamentCalls(name, input, cwd, o = {}) {
  const i = isObject(input) ? input : {};
  const ofPatch = (/** @type {string} */ text, /** @type {string} */ at) => patchCalls(text, at).map(({ tool, input: x, what }, index) => ({ tool, input: x, what, patch: { text, cwd: at, index } }));
  if (name === CODEX_PATCH) return ofPatch(String(i.command ?? ""), cwd);
  const one = filamentCall(name, input);
  const shell = o.shellPatches && name === "Bash" ? shellPatch(String(i.command ?? "")) : null;
  if (!shell) return [one];
  return [one, ...ofPatch(shell.patch, shell.cd ? (isAbsolute(shell.cd) ? shell.cd : resolve(cwd || ".", shell.cd)) : cwd)];
}

/**
 * A Codex patch as the loop's calls of the files it touches (`readPatch`), in its order, each with the words that name
 * it (`what`, the patch's own path) and the file of the patch it is (`file`): a new file the loop's write of its text; an
 * update its edit of the file, each hunk an edit (the text it replaces and the text it leaves); a deletion an edit that
 * makes none, `deleted`, as the session's switch judges one (`changeInput`); a move both files — the one it takes away
 * deleted, `movedTo`, and the one it leaves edited, `from` —, so a hook that keeps either sees it. Paths are of the
 * working folder (`cwd`). A patch Codex refuses changes nothing: none.
 * @param {string} patch @param {string} cwd
 * @returns {{ tool: string, input: Record<string, any>, what: string, file: number }[]}
 */
export function patchCalls(patch, cwd) {
  return callsOfPatch(readPatch(patch), cwd);
}

/** @param {ReturnType<typeof readPatch>} read @param {string} cwd @returns {ReturnType<typeof patchCalls>} */
const callsOfPatch = (read, cwd) => {
  const at = (/** @type {string} */ p) => resolve(cwd || ".", p);
  return (read?.files || []).flatMap((f, file) => callsOfFile(f, file, at));
};

/**
 * One file of a patch as its calls (`patchCalls`). @param {import("./codex-items.js").PatchFile} f @param {number} file
 * @param {(p: string) => string} at  a path of the patch as the folder's @returns {ReturnType<typeof patchCalls>}
 */
const callsOfFile = (f, file, at) => {
  const edits = (f.hunks || []).map((h) => ({ oldText: h.old, newText: h.new }));
  if (f.kind.type === "add") return [{ tool: "write", input: { path: at(f.path), content: f.content ?? "" }, what: `write of ${f.path}`, file }];
  if (f.kind.type === "delete") return [{ tool: "edit", input: { path: at(f.path), edits: [], deleted: true }, what: `deletion of ${f.path}`, file }];
  const to = f.kind.move_path;
  if (!to) return [{ tool: "edit", input: { path: at(f.path), edits }, what: `edit of ${f.path}`, file }];
  const what = `move of ${f.path} to ${to}`;
  return [
    { tool: "edit", input: { path: at(f.path), edits: [], deleted: true, movedTo: at(to) }, what, file },
    { tool: "edit", input: { path: at(to), edits, from: at(f.path) }, what, file },
  ];
};

/**
 * A Codex patch with one of its calls (`patchCalls`, by its place) as a hook rewrote it, the rest as they stand: that
 * call's file made again from its calls (`patchSection`, the hunks it leaves as they were kept whole), every other file's
 * lines as the patch had them; the patch itself where the rewrite reads as the call it was (a path given as the
 * folder's or spelled otherwise, an edit's `replaceAll: false`). A move's two calls each say it: the one rewritten says
 * where it goes from and to, and the other follows it. Null where no patch makes the rewrite as the hook would run it —
 * read back, its calls are not the patch's with that one rewritten: a file's text that does not end with a line break,
 * an edit of every match, a deletion that takes its mark off, a move's half that no longer says a move, a call another
 * file's.
 * @param {string} patch @param {string} cwd @param {number} index @param {Record<string, any>} input  the call rewritten, in Filament's fields
 * @returns {string | null}
 */
export function patchRewritten(patch, cwd, index, input) {
  const read = readPatch(patch);
  const calls = callsOfPatch(read, cwd);
  const c = calls[index];
  if (!read || !c || !isObject(input)) return null;
  const at = (/** @type {unknown} */ p) => (typeof p === "string" && p ? resolve(cwd || ".", p) : p);
  // An edit of the first match alone, as a patch's hunk is, says so by no mark.
  const edits = Array.isArray(input.edits) ? input.edits.map((/** @type {any} */ e) => (isObject(e) && e.replaceAll === false ? defined({ ...e, replaceAll: undefined }) : e)) : input.edits;
  const given = defined({ ...input, path: at(input.path), movedTo: at(input.movedTo), from: at(input.from), edits });
  if (stable(given) === stable(c.input)) return patch;
  // The other half of a move (the review sa_197fcce9: a hook that sent the moved file elsewhere was refused, the half it
  // left still saying the move as it was): the file it leaves where the rewritten half says it comes from, the file it
  // makes where that half says it goes.
  const partner = calls.findIndex((x, i) => i !== index && x.file === c.file);
  const follows = (/** @type {Record<string, any>} */ x) =>
    index < partner
      ? given.deleted === true && typeof given.movedTo === "string" ? { ...x, path: given.movedTo, from: given.path } : x
      : typeof given.from === "string" ? { ...x, path: given.from, movedTo: given.path } : x;
  const wanted = calls.map((x, i) => ({ tool: x.tool, input: i === index ? given : i === partner ? follows(x.input) : x.input }));
  const mine = wanted.filter((_, i) => calls[i].file === c.file);
  const was = read.files[c.file];
  /** A path as the patch named it where it is one it named, else as the hook gave it, the folder's. @param {string} abs @returns {string} */
  const named = (abs) => (abs === at(was.path) ? was.path : was.kind.move_path && abs === at(was.kind.move_path) ? was.kind.move_path : abs);
  /** The file the rewritten calls make: one a new file's, a deletion's, an update's, or a move's two. */
  const one = mine.length === 1 ? mine[0] : null;
  const moved = mine.length === 2 && mine[0].input.deleted === true && typeof mine[0].input.movedTo === "string" && mine[1].input.from === mine[0].input.path && mine[1].input.path === mine[0].input.movedTo ? mine[1] : null;
  const hunks = (/** @type {any} */ i) => (Array.isArray(i.edits) ? i.edits : []).map((/** @type {any} */ e) => ({ old: String(e?.oldText ?? ""), new: String(e?.newText ?? "") }));
  const f = one?.tool === "write"
    ? { path: named(String(one.input.path)), kind: { type: /** @type {const} */ ("add") }, content: String(one.input.content ?? "") }
    : one?.tool === "edit" && one.input.deleted === true
      ? { path: named(String(one.input.path)), kind: { type: /** @type {const} */ ("delete") } }
      : one?.tool === "edit"
        ? { path: named(String(one.input.path)), kind: { type: /** @type {const} */ ("update") }, hunks: hunks(one.input) }
        : moved
          ? { path: named(String(mine[0].input.path)), kind: { type: /** @type {const} */ ("update"), move_path: named(String(moved.input.path)) }, hunks: hunks(moved.input) }
          : null;
  const section = f ? patchSection(f, was.hunks || []) : null;
  if (!section) return null;
  const text = patchText(read.files.map((x, i) => (i === c.file ? section : x.section)), read.environment);
  const back = callsOfPatch(readPatch(text), cwd).map((x) => ({ tool: x.tool, input: x.input }));
  return stable(back) === stable(wanted) ? text : null;
}

/**
 * A coding agent's call with one of its calls as the loop names them (`filamentCalls`, by its place) as a hook of the
 * person's rewrote it, in the input the agent's hook takes back (Codex's `updatedInput`): a file of a patch, the patch
 * that makes the rewrite (`patchRewritten`) — Codex's apply_patch's `command`, or a command its shell applies it by
 * (`shellPatchCommand`, in the folder the command named) —; the call itself, the rewrite in the agent's own fields
 * (`claudeCall`) where they read back as it, a command `command` alone, as Codex's hook takes one. Null where no input
 * of the agent's makes it.
 * @param {string} name  the agent's tool @param {any} input  its call's input, as its hook was handed it @param {string} cwd
 * @param {number} index @param {Record<string, any>} args  the call rewritten, in Filament's fields @param {{ shellPatches?: boolean }} [o]
 * @returns {Record<string, any> | null}
 */
export function callRewritten(name, input, cwd, index, args, o = {}) {
  const i = isObject(input) ? input : {};
  const c = filamentCalls(name, i, cwd, o)[index];
  if (!c || !isObject(args)) return null;
  if (c.patch) {
    const patch = patchRewritten(c.patch.text, c.patch.cwd, c.patch.index, args);
    if (!patch) return null;
    if (name === CODEX_PATCH) return { ...i, command: patch };
    const shell = shellPatch(String(i.command ?? ""));
    const command = shell ? shellPatchCommand(patch, shell.cd) : null;
    return command ? { ...i, command } : null;
  }
  const back = claudeCall(c.tool, args);
  if (back.name !== name || (name === "Bash" && Object.keys(back.input).some((k) => k !== "command"))) return null;
  const read = filamentCall(name, back.input);
  return read.tool === c.tool && stable(read.input) === stable(args) ? back.input : null;
}

/** A value as JSON, its objects' keys in order: two that say the same are the same. @param {unknown} v */
const stable = (v) => JSON.stringify(v, (_, x) => (isObject(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));

/**
 * A call of Claude Code's as Filament's own hooks read it: the tool as Filament names it — a Bash run in the background
 * its `bash_background` — and its input in Filament's fields (`filamentArgs`): `claudeCall` turned round. A tool
 * Filament has no such tool for keeps Claude's name and input: an MCP server's, Claude's own others (Task, TodoWrite).
 * @param {string} name @param {any} input @returns {{ tool: string, input: Record<string, any> }}
 */
export function filamentCall(name, input) {
  const i = isObject(input) ? input : {};
  const tool = name === "Bash" && i.run_in_background === true ? "bash_background" : /** @type {Record<string, string>} */ (FILAMENT_TOOLS)[name];
  return tool ? { tool, input: filamentArgs(tool, i) } : { tool: String(name || ""), input: i };
}

/**
 * What a call of Claude Code's ended with, as a hook of Filament's reads its result, from the `tool_response` its own
 * hook after the call is given: words as they are, an MCP tool's content by its text, a command's output and then its
 * errors, a file read's content; anything else as JSON. @param {unknown} response @returns {string}
 */
export function filamentResult(response) {
  if (typeof response === "string") return response;
  if (Array.isArray(response)) return response.map((b) => (typeof b === "string" ? b : isObject(b) && typeof b.text === "string" ? b.text : "")).filter(Boolean).join("\n");
  if (!isObject(response)) return response == null ? "" : String(response);
  if (typeof response.stdout === "string" || typeof response.stderr === "string") return [response.stdout, response.stderr].filter((s) => typeof s === "string" && s).join("\n");
  if (isObject(response.file) && typeof response.file.content === "string") return response.file.content;
  if (Array.isArray(response.content)) return filamentResult(response.content);
  return JSON.stringify(response);
}

/**
 * The chat's permission mode by Claude's name for its own of the same kind: read-only is its plan mode, ask asks as
 * its default does, edit accepts edits, auto bypasses every ask.
 */
const CLAUDE_MODES = Object.freeze({ "read-only": "plan", ask: "default", edit: "acceptEdits", auto: "bypassPermissions" });

/**
 * What a Claude hook reads on stdin at a Filament moment. `mode`: the chat's permission mode as the moment comes, which
 * the hook reads in Claude's name for it (`CLAUDE_MODES`); none said, Claude's default.
 * @param {{ event: HookMoment, tool?: string | null, input?: any, result?: string | null, prompt?: string | null, trigger?: string | null, session?: string | null, cwd: string, mode?: string | null }} p
 * @param {number} [maxResult]  the most of a result it reads
 */
export function claudeStdin(p, maxResult = 20_000) {
  const mode = /** @type {Record<string, string>} */ (CLAUDE_MODES)[String(p.mode)] || "default";
  const head = { session_id: p.session || "", transcript_path: "", cwd: p.cwd, permission_mode: mode, hook_event_name: CLAUDE_EVENTS[p.event] };
  if (p.event === "turn-end" || p.event === "subagent-end") return { ...head, stop_hook_active: false };
  if (p.event === "session-start") return { ...head, source: "startup" };
  if (p.event === "prompt-submit") return { ...head, prompt: String(p.prompt ?? "") };
  if (p.event === "pre-compact") return { ...head, trigger: p.trigger === "manual" ? "manual" : "auto", custom_instructions: "" };
  const call = claudeCall(String(p.tool || ""), p.input);
  return { ...head, tool_name: call.name, tool_input: call.input, ...(p.event === "post-tool" ? { tool_response: p.result == null ? null : String(p.result).slice(0, maxResult) } : {}) };
}

/**
 * What a Claude hook said, as Filament's verdict at the moment it ran — Claude's meaning kept where Filament's moment
 * means otherwise:
 * - exit 2 blocks before a tool, at a turn's or a sub-agent's end and on the person's message, stderr the reason; after
 *   a tool (it ran already) stderr goes to the model beside the result; at a chat's start and before a compaction it
 *   blocks nothing.
 * - Before a compaction nothing blocks: it is told, as Claude's PreCompact is.
 * - Any other exit but 0 blocks nothing, as in Claude.
 * - `continue: false` stops a call or the chat's start, its `stopReason` the words.
 * - Before a tool, `permissionDecision: "deny"` (or the older `decision: "block"`) blocks, its reason the words;
 *   `updatedInput` rewrites the call, returned as `args` in Claude's fields. `"ask"` wants the person's yes first: its
 *   reason is `asks`.
 * - At a turn's end, `decision: "block"` sends the turn back with its reason; at a sub-agent's, the sub-agent; on the
 *   person's message, it refuses the message with its reason.
 * - After a tool, a block's reason goes to the model beside the result.
 * - `additionalContext` is the note; at a chat's start and on the person's message, plain output is.
 * @param {HookMoment} on @param {number | null} code
 * @param {Record<string, any> | null} parsed  stdout read as JSON, or null @param {string} stdout @param {string} stderr
 * @returns {{ verdict: "allow" | "block", note: string, args: Record<string, any> | null, asks?: string }}
 */
export function claudeVerdict(on, code, parsed, stdout, stderr) {
  const allow = (note = "") => ({ verdict: /** @type {const} */ ("allow"), note, args: null });
  const block = (/** @type {string} */ note) => ({ verdict: /** @type {const} */ ("block"), note, args: null });
  const err = stderr.trim();
  if (on === "pre-compact") return allow();
  const ends = on === "turn-end" || on === "subagent-end";
  if (code === 2) {
    if (on === "pre-tool" || ends || on === "prompt-submit") return block(err || "the hook blocked it (exit 2)");
    return allow(on === "post-tool" ? err : "");
  }
  if (code !== 0) return allow();
  if (!parsed) return allow(on === "session-start" || on === "prompt-submit" ? stdout.trim() : "");
  const out = isObject(parsed.hookSpecificOutput) ? parsed.hookSpecificOutput : {};
  const context = typeof out.additionalContext === "string" ? out.additionalContext : "";
  const reason = typeof parsed.reason === "string" ? parsed.reason : "";
  if (parsed.continue === false && !ends) return block(typeof parsed.stopReason === "string" && parsed.stopReason ? parsed.stopReason : "the hook stopped it");
  if (on === "pre-tool") {
    const decision = typeof out.permissionDecision === "string" ? out.permissionDecision : parsed.decision === "block" ? "deny" : "";
    if (decision === "deny") return block((typeof out.permissionDecisionReason === "string" && out.permissionDecisionReason) || reason || "the hook denied it");
    const asks = decision === "ask" ? { asks: (typeof out.permissionDecisionReason === "string" && out.permissionDecisionReason) || reason } : {};
    return { verdict: "allow", note: context, args: isObject(out.updatedInput) ? out.updatedInput : null, ...asks };
  }
  if (ends && parsed.decision === "block") return block(reason || "the hook sent the turn back");
  if (on === "prompt-submit" && parsed.decision === "block") return block(reason || "the hook refused the message");
  if (on === "post-tool" && parsed.decision === "block") return allow([reason, context].filter(Boolean).join("\n"));
  return allow(context);
}
