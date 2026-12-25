// @ts-check
// Session hooks (HarnessV2 §5.6): commands the developer names in the settings document, run in the project folder at
// seven moments — `prompt-submit` (the person's message, before the model reads it; a block refuses it in words, an
// allow's note rides it), `pre-compact` (before a compaction folds the turn's work; told, never a block),
// `subagent-end` (a sub-agent is about to finish; a block sends it back, as turn-end does the turn), and `pre-tool` (before a hand runs; may block it or rewrite its input), `post-tool` (after; may annotate
// or withhold the result), `turn-end` (the model is about to finish; a block sends the turn back for one more round
// with the note as a message) and `session-start` (the session's first turn — or the first after a block, or after the
// hook was added; once it allows, it is done for the session; a block refuses the turn in words). The hook
// reads the event as JSON on stdin and answers `{ verdict: "allow" | "block", args?, note? }` on stdout — a JSON
// verdict wins; without one, exit 0 is an allow and any other exit a block, the output as the note. `loop.verify.afterEdits` is a turn-end hook that runs
// only when the turn wrote files; `readBackBeforeDone` a built-in turn-end judgement. Every run is audited (ops kind
// `hook`), recorded on the request (`rec.hooks`) and published as a `hook` run event (a card in the transcript). The
// shell gets the same secret-free environment the bash hand does.
// A plugin's hook (HarnessV4_SpacesPlugins_Plan B3), joined by app/plugins.js where its plugin's hooks are switched on,
// speaks Claude's dialect (core/plugin-hooks.js): its matcher picks the tools, it reads Claude's JSON and is read as
// Claude reads it, it runs in the shell the bash hand runs — Git Bash on Windows, as Claude Code's do — with its
// plugin's environment, and a hook that cannot start or does not finish blocks nothing, as in Claude.
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { gitReady, withGitLogins } from "../../adapters/tools/git-login-env.js";
import { EXIT_DRAIN_MS, safeEnv } from "../../adapters/tools/hands.js";
import { killTree } from "../../adapters/tools/kill-tree.js";
import { SHELL, cmdLine } from "../../adapters/tools/shell.js";
import { HOOK_EVENTS } from "../../services/session-settings.js";
import { claudeMatches, claudeNames, claudeStdin, claudeVerdict, filamentArgs } from "../../core/plugin-hooks.js";

/** @typedef {import("../../core/plugin-hooks.js").HookMoment} HookEvent */
/**
 * A hook: its moment, the tool it is for, what it runs, how long it may take; a built-in's knob; a plugin's own — its
 * id, Claude's dialect, its matcher, its environment, and its servers' names as Claude says them (`aliases`).
 * @typedef {{ on: HookEvent, tool?: string | null, command: string, timeoutMs?: number | null, builtin?: string,
 *   plugin?: string, dialect?: "claude", matcher?: string, env?: Record<string, string>, aliases?: Record<string, string> }} Hook
 */
/** How long a plugin's hook may take where it names no time: Claude's minute. */
const PLUGIN_HOOK_TIMEOUT_MS = 60_000;
/**
 * @typedef {object} HookOutcome
 * @property {HookEvent} on
 * @property {string | null} tool
 * @property {string} command
 * @property {"allow" | "block"} verdict
 * @property {string} note  what the hook said (its JSON note, else its output), clipped; "" when nothing
 * @property {any | null} args  a pre-tool rewrite of the tool's input, when the hook gave one
 * @property {string} [asks]  a plugin's pre-tool hook wants the person's yes first (`permissionDecision: "ask"`): its reason, "" where it gave none
 * @property {number} ms
 * @property {number | null} exit  the exit code; null when it did not exit (timed out, could not start)
 * @property {boolean} timedOut
 * @property {string} [builtin]  the knob a built-in hook stands for (`loop.verify.afterEdits`)
 * @property {string} [plugin]  the plugin a plugin's hook came with, by its id
 */

export const DEFAULT_HOOK_TIMEOUT_MS = 30_000;
const MAX_NOTE_CHARS = 4000;
const MAX_OUTPUT_CHARS = 64_000;
const MAX_STDIN_RESULT_CHARS = 20_000;

/** @param {any} v */
const clipNote = (v) => String(v ?? "").trim().slice(0, MAX_NOTE_CHARS);

/**
 * The hooks of a document that fire at one moment, for one tool when the moment is a tool's: `hooks` entries whose
 * `on` matches (and whose `tool`, when named, matches the hand — `*` or unset covers every tool, an MCP tool named by
 * its own name or the one a Space calls it by (`called`, turn.js `mcpCalled`); a plugin's, whose Claude matcher matches
 * it by any of those, or, at a chat's start, matches `startup`, or before a compaction its trigger, `manual` or `auto`),
 * then the built-ins (`loop.verify.afterEdits` as a turn-end hook when the turn wrote files).
 * @param {any} doc  the effective settings document
 * @param {HookEvent} on @param {{ tool?: string | null, called?: string | null, wroteFiles?: boolean, trigger?: "manual" | "auto" }} [ctx]
 * @returns {Hook[]}
 */
export function hooksFor(doc, on, { tool = null, called = null, wroteFiles = false, trigger = "auto" } = {}) {
  /** @type {Hook[]} */
  const out = [];
  const names = [String(tool || ""), ...(tool && called && called !== tool ? [String(called)] : [])];
  for (const h of Array.isArray(doc?.hooks) ? doc.hooks : []) {
    if (!h || h.on !== on || typeof h.command !== "string" || !h.command.trim() || !HOOK_EVENTS.includes(h.on)) continue;
    if ((on === "pre-tool" || on === "post-tool") && h.tool && h.tool !== "*" && !names.some((n) => String(h.tool).toLowerCase() === n.toLowerCase())) continue;
    const timeoutMs = Number(h.timeoutMs) > 0 ? Number(h.timeoutMs) : null;
    if (h.dialect === "claude") {
      const aliases = h.aliases && typeof h.aliases === "object" ? h.aliases : null;
      if ((on === "pre-tool" || on === "post-tool") && !claudeMatches(h.matcher, names.flatMap((n) => claudeNames(n, aliases)))) continue;
      if (on === "session-start" && !claudeMatches(h.matcher, ["startup"])) continue;
      if (on === "pre-compact" && !claudeMatches(h.matcher, [trigger])) continue;
      out.push({ on, tool: null, command: h.command, timeoutMs: timeoutMs ?? PLUGIN_HOOK_TIMEOUT_MS, plugin: String(h.plugin || ""), dialect: "claude", matcher: String(h.matcher || ""), env: h.env && typeof h.env === "object" ? h.env : {}, ...(aliases ? { aliases } : {}) });
      continue;
    }
    out.push({ on, tool: h.tool && h.tool !== "*" ? String(h.tool) : null, command: h.command, timeoutMs });
  }
  const verify = doc?.loop?.verify?.afterEdits;
  if (on === "turn-end" && wroteFiles && typeof verify === "string" && verify.trim())
    out.push({ on, tool: null, command: verify, timeoutMs: null, builtin: "loop.verify.afterEdits" });
  return out;
}

/**
 * Parse what a hook printed: the whole stdout as JSON, else its last non-empty line as JSON, else nothing.
 * @param {string} stdout
 * @returns {{ verdict?: string, args?: any, note?: string } | null}
 */
export function parseHookOutput(stdout) {
  const text = String(stdout || "").trim();
  if (!text) return null;
  const tryJson = (/** @type {string} */ s) => {
    try {
      const j = JSON.parse(s);
      return j && typeof j === "object" && !Array.isArray(j) ? j : null;
    } catch {
      return null;
    }
  };
  const whole = tryJson(text);
  if (whole) return whole;
  const last = text.split(/\r?\n/).filter((l) => l.trim()).pop() || "";
  return tryJson(last.trim());
}

/**
 * Run one hook: the command in the project folder through the shell, the event as JSON on stdin, its stdout read for
 * the verdict. A timeout kills the process tree; whether that blocks is the caller's call (`timedOut` says so). What
 * the hook said is outside text the model may read: `redact` goes over it whole, before the note is clipped.
 * @param {Hook} hook
 * @param {{ event: HookEvent, tool?: string | null, input?: any, result?: string | null, ok?: boolean, prompt?: string | null, trigger?: "manual" | "auto", round?: number, turn?: number | null, session?: string | null, cwd: string, mode?: string | null }} payload
 *   `mode`: the chat's permission mode at the moment, which a plugin's hook reads in Claude's name for it
 * @param {{ timeoutMs?: number, signal?: AbortSignal | null, redact?: ((text: string) => string) | null, gitLogins?: boolean }} [o]
 *   `gitLogins`: false where the chat it runs for goes without the person's git accounts
 * @returns {Promise<HookOutcome>}
 */
export function runHook(hook, payload, { timeoutMs = DEFAULT_HOOK_TIMEOUT_MS, signal = null, redact = null, gitLogins = true } = {}) {
  /** What the hook said, as a note. @param {unknown} v */
  const said = (v) => clipNote(redact ? redact(String(v ?? "")) : v);
  const started = Date.now();
  const limit = Number(hook.timeoutMs) > 0 ? Number(hook.timeoutMs) : timeoutMs;
  /** @param {Partial<HookOutcome>} o */
  const done = (o) => /** @type {HookOutcome} */ ({ on: hook.on, tool: hook.tool ?? null, command: hook.command, verdict: "allow", note: "", args: null, exit: null, timedOut: false, ...(hook.plugin ? { plugin: hook.plugin } : {}), ...o, ms: Date.now() - started });
  const claude = hook.dialect === "claude";
  // A plugin's hook that could not start or did not finish blocks nothing, as in Claude: it is said in its note.
  const failed = claude ? "allow" : "block";
  return new Promise((resolveP) => {
    // A hook of a turn already stopped never starts, and says so as one stopped while it ran does: no stop ends it after.
    if (signal?.aborted) return resolveP(done({ verdict: "block", note: "the hook was stopped with the turn before it started" }));
    // A plugin's hook runs where Claude Code's do: in bash — the bash hand's, Git Bash on Windows — where there is one.
    // cmd.exe gets its line as every cmd.exe of Filament's does (shell.js `cmdLine`; r-hands, 11-12): with `/c` alone a
    // command that starts with a quoted program and quotes an argument too ran the program's path up to its first space.
    const shell =
      claude && SHELL.kind !== "cmd"
        ? { file: SHELL.file, args: ["-c", hook.command], verbatim: false }
        : process.platform === "win32"
          ? { file: `${process.env.SystemRoot || "C:\\Windows"}\\System32\\cmd.exe`, args: cmdLine(hook.command), verbatim: true }
          : { file: "/bin/sh", args: ["-c", hook.command], verbatim: false };
    const env = {
      ...withGitLogins(safeEnv(), { cwd: payload.cwd, own: gitLogins }),
      ...(claude ? { CLAUDE_PROJECT_DIR: resolve(payload.cwd), ...hook.env } : {}),
      FILAMENT_HOOK_EVENT: hook.on,
      ...(payload.tool ? { FILAMENT_HOOK_TOOL: payload.tool } : {}),
      ...(payload.session ? { FILAMENT_SESSION: payload.session } : {}),
      ...(payload.turn ? { FILAMENT_TURN: String(payload.turn) } : {}),
    };
    let proc;
    try {
      proc = spawn(shell.file, shell.args, { cwd: resolve(payload.cwd), env, detached: process.platform !== "win32", stdio: ["pipe", "pipe", "pipe"], windowsHide: true, windowsVerbatimArguments: shell.verbatim });
    } catch (/** @type {any} */ e) {
      resolveP(done({ verdict: failed, note: `the hook could not start: ${e.message}` }));
      return;
    }
    const outDec = new StringDecoder("utf8");
    const errDec = new StringDecoder("utf8");
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    let stopped = false;
    // The command goes with what it started (kill-tree.js): on Windows by its tree, elsewhere by its process group. A
    // tree that could not be ended is said in the hook's note, and the hook ends there: what is left of it may still
    // run, holding the hook's pipes open, and its end is not waited for. Nor is it where the kill was carried out
    // (r-hands, 11-12): a process the hook started that the kill does not reach — one whose parent had exited, so no
    // tree leads to it, or that left the process group — still holds the pipes, and their close, which alone ended
    // the hook, came only with that process's end; a hook past its time, or stopped with the turn, held the turn
    // until then, Stop included. Killed, the hook ends once its pipes had the moment the bash hand gives a shell's
    // (hands.js `EXIT_DRAIN_MS`), whatever still holds them.
    let unkilled = "";
    /** Its kill, once begun: its answer waits for it (`finish`). @type {Promise<void> | null} */
    let killing = null;
    const kill = () => {
      if (!proc.pid || killing) return;
      killing = killTree(proc, {
        warn: (what) => (unkilled = `; Filament could not end what it started (${what}) and killed its shell alone`),
        direct: () => (process.platform === "win32" ? proc.kill() : process.kill(-Number(proc.pid), "SIGKILL")),
      }).then(() => {
        const end = () => {
          proc.stdout.destroy();
          proc.stderr.destroy();
          finish(null);
        };
        if (unkilled) end();
        else setTimeout(end, EXIT_DRAIN_MS).unref?.();
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, limit);
    const onAbort = () => {
      stopped = true;
      kill();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    proc.stdout.on("data", (d) => {
      if (stdout.length < MAX_OUTPUT_CHARS) stdout += outDec.write(d);
    });
    proc.stderr.on("data", (d) => {
      if (stderr.length < MAX_OUTPUT_CHARS) stderr += errDec.write(d);
    });
    const finish = (/** @type {number | null} */ code, /** @type {string} */ startError = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      // A hook being killed answers once its kill is carried out, its pipes' close often coming first: its note then
      // says whether the kill could end what it started (`unkilled`), and the kill is no longer under way (t-stop-all).
      if (killing) void killing.then(() => answer(code, startError));
      else answer(code, startError);
    };
    const answer = (/** @type {number | null} */ code, /** @type {string} */ startError) => {
      stdout += outDec.end();
      stderr += errDec.end();
      if (startError) {
        resolveP(done({ verdict: failed, note: `the hook could not start: ${startError}` }));
        return;
      }
      if (timedOut) {
        resolveP(done({ verdict: failed, note: `the hook did not finish within ${limit} ms${unkilled}${stderr.trim() ? ` — ${said(stderr)}` : ""}`, timedOut: true }));
        return;
      }
      // A hook stopped with the turn, or dead on a signal, never said allow: only a JSON verdict or an exit 0 does.
      if (stopped) {
        resolveP(done({ verdict: "block", note: `the hook was stopped with the turn before it finished${unkilled}` }));
        return;
      }
      const parsed = parseHookOutput(stdout);
      if (claude) {
        const v = claudeVerdict(hook.on, code, code === 0 ? parsed : null, stdout, stderr);
        const args = v.args && hook.on === "pre-tool" ? filamentArgs(String(payload.tool || ""), v.args) : null;
        resolveP(done({ verdict: v.verdict, note: said(v.note), args, exit: code, ...(v.asks != null ? { asks: said(v.asks) } : {}) }));
        return;
      }
      const output = said([stdout.trim(), stderr.trim()].filter(Boolean).join("\n"));
      if (parsed) {
        // A command that fails and prints JSON of its own (a linter's report) said no verdict: its exit code does.
        const verdict = parsed.verdict === "block" || (code !== 0 && parsed.verdict !== "allow") ? "block" : "allow";
        const args = hook.on === "pre-tool" && parsed.args && typeof parsed.args === "object" && !Array.isArray(parsed.args) ? parsed.args : null;
        resolveP(done({ verdict, note: parsed.note != null || verdict === "allow" ? said(parsed.note ?? "") : output, args, exit: code }));
        return;
      }
      resolveP(done({ verdict: code === 0 ? "allow" : "block", note: code === 0 ? output : output || (code == null ? "the hook ended on a signal, without an exit code" : `exit ${code}`), exit: code }));
    };
    proc.on("error", (e) => finish(null, String(e?.message || e)));
    proc.on("close", (code) => finish(code));
    try {
      const stdin = JSON.stringify(claude ? claudeStdin(payload, MAX_STDIN_RESULT_CHARS) : {
        event: payload.event,
        tool: payload.tool ?? null,
        input: payload.input ?? null,
        result: payload.result == null ? null : String(payload.result).slice(0, MAX_STDIN_RESULT_CHARS),
        ...(payload.ok != null ? { ok: payload.ok } : {}),
        ...(payload.prompt != null ? { prompt: String(payload.prompt).slice(0, MAX_STDIN_RESULT_CHARS) } : {}),
        ...(payload.trigger ? { trigger: payload.trigger } : {}),
        round: payload.round ?? null,
        turn: payload.turn ?? null,
        session: payload.session ?? null,
        cwd: payload.cwd,
      });
      proc.stdin.on("error", () => {});
      proc.stdin.end(stdin);
    } catch {}
  });
}

/**
 * What the hooks that allowed said for the model to read — a plugin's at a chat's start or on the person's message, as
 * Claude adds them to its context; yours where they said a note — each under a line naming it, the whole at most
 * HOOK_CONTEXT_CHARS (Claude's own cap). "" when none said anything. @param {HookOutcome[]} outcomes
 */
export function hookContext(outcomes) {
  const parts = outcomes.filter((o) => o.verdict === "allow" && o.note.trim()).map((o) => `[${o.on} hook ${hookLabel(o)}]\n${o.note.trim()}`);
  const text = parts.join("\n\n");
  return text.length > HOOK_CONTEXT_CHARS ? `${text.slice(0, HOOK_CONTEXT_CHARS)}\n…[Filament: cut at ${HOOK_CONTEXT_CHARS.toLocaleString()} characters]` : text;
}
/** The most of what hooks said that reaches the model at one moment: Claude's 10,000. */
export const HOOK_CONTEXT_CHARS = 10_000;

/**
 * What the plugins' session-start hooks said at the chat's start, kept on its chain (`meta.hooksSaid`, by plugin), as
 * its agent hears it for the whole chat: each plugin's while a session-start hook of it is still joined here. "" for
 * none. @param {any} doc  the effective settings document @param {unknown} kept  the chain's `hooksSaid`
 */
export function startSaidOf(doc, kept) {
  const on = new Set(doc ? hooksFor(doc, "session-start").map((h) => h.plugin).filter(Boolean) : []);
  return hookContext(
    (Array.isArray(kept) ? kept : [])
      .filter((/** @type {any} */ x) => on.has(x?.plugin) && typeof x?.note === "string")
      .map((/** @type {any} */ x) => /** @type {HookOutcome} */ ({ on: "session-start", tool: null, command: "", verdict: "allow", note: x.note, args: null, ms: 0, exit: 0, timedOut: false, plugin: x.plugin })),
  );
}

/**
 * What of a session-start's hooks is kept on the chat's chain once they let it start: that it started — a blocked or
 * failed first turn leaves the next to run them again — and what each plugin's hook said. @param {readonly HookOutcome[]} started
 */
export const startedMeta = (started) => {
  const said = started.filter((o) => o.plugin && o.verdict === "allow" && o.note.trim()).map((o) => ({ plugin: String(o.plugin), note: o.note }));
  return { hooksStarted: true, ...(said.length ? { hooksSaid: said } : {}) };
};

/**
 * A hook as the model reads it in a result or a message: its command, or — a plugin's, whose command is a path into
 * Filament's copy of it — its plugin. @param {HookOutcome} o
 */
export const hookLabel = (o) => (o.plugin ? `of the plugin ${o.plugin}` : `\`${o.command}\``);

/**
 * What a call's pre-tool hooks want the person asked first, or null: the first that does, as `askedByHook` reads it.
 * @param {HookOutcome[]} ran @returns {import("./tools.js").HookAsk | null}
 */
export const hooksAsk = (ran) => {
  const o = ran.find((x) => x.asks != null);
  return o ? { by: hookLabel(o), why: String(o.asks) } : null;
};

/** The one-line form the record, the ops log and the card use. @param {HookOutcome} o */
export function describeHook(o) {
  const head = `${o.on}${o.tool ? `(${o.tool})` : ""}${o.plugin ? ` [${o.plugin}]` : ""} ${o.command}`;
  const how = o.timedOut ? "timed out" : o.exit == null ? "did not run" : `exit ${o.exit}`;
  return `${head} → ${o.asks != null ? "ask" : o.verdict} (${how}, ${o.ms} ms)${o.note ? ` — ${o.note.split(/\r?\n/)[0].slice(0, 200)}` : ""}`;
}

/**
 * Hooks that ran onto the turn's record (`rec.hooks`) and the ops log, each by what it said — the loop's turn and a
 * coding agent's alike.
 * @param {any} rec @param {{ record: (kind: string, text: string, o?: any) => void } | null | undefined} ops
 * @param {readonly HookOutcome[]} outcomes @param {string | null} [chainId]
 */
export function recordHookRuns(rec, ops, outcomes, chainId = null) {
  if (!outcomes.length) return;
  rec.hooks = [...(rec.hooks || []), ...outcomes.map((o) => ({ on: o.on, tool: o.tool, command: o.command, verdict: o.verdict, exit: o.exit, ms: o.ms, timedOut: o.timedOut, ...(o.args ? { rewrote: true } : {}), ...(o.builtin ? { builtin: o.builtin } : {}), ...(o.plugin ? { plugin: o.plugin } : {}), note: o.note.slice(0, 600) }))];
  for (const o of outcomes) ops?.record("hook", `${o.on}${o.tool ? `(${o.tool})` : ""}: ${o.command.slice(0, 80)} → ${o.verdict}`, { sub: o.verdict, detail: { on: o.on, tool: o.tool, command: o.command, exit: o.exit, ms: o.ms, timedOut: o.timedOut, note: o.note.slice(0, 300), ...(o.builtin ? { builtin: o.builtin } : {}), ...(o.plugin ? { plugin: o.plugin } : {}) }, ref: { requestId: rec.id, ...(chainId ? { chainId } : {}) } });
}

/**
 * A hook's outcome as the run's `hook` event says it (a card in the transcript), at the turn's round or step.
 * @param {HookOutcome} o @param {number} round
 */
export const hookEvent = (o, round) => ({ type: "hook", round, on: o.on, ...(o.tool ? { tool: o.tool } : {}), command: o.command, ms: o.ms, exit: o.exit, verdict: o.verdict, ...(o.note ? { note: o.note.slice(0, 1000) } : {}), ...(o.args ? { rewrote: true } : {}), ...(o.timedOut ? { timedOut: true } : {}), ...(o.builtin ? { builtin: o.builtin } : {}), ...(o.plugin ? { plugin: o.plugin } : {}) });

/**
 * The words a session-start hook's block refuses the session with, and a prompt-submit hook's the person's message:
 * nothing ran. @param {HookOutcome} o
 */
export const hookRefusal = (o) =>
  o.on === "session-start"
    ? `The session-start hook \`${o.command}\` blocked this session${saidAs(o.note)} Nothing ran.`
    : `The prompt-submit hook ${hookLabel(o)} refused this message${saidAs(o.note)} Nothing ran.`;
/** What a hook said, after its sentence: `: note` ended as a sentence, or a bare `.`. @param {string} note */
export const saidAs = (note) => {
  const s = note.trim();
  return s ? `: ${s}${/[.!?]$/.test(s) ? "" : "."}` : ".";
};

/**
 * The words a pre-tool hook's block refuses a call with, as its result: the loop's for its own call and a coding
 * agent's alike. @param {HookOutcome} o @param {string} name  the call's tool, as the model named it
 */
export const preToolRefusal = (o, name) => `Not run: the pre-tool hook ${hookLabel(o)} blocked ${name}${o.note ? ` — ${o.note}` : ""}. Take that into account before proposing it again.`;
/**
 * The words a pre-tool hook's rewrite refuses a coding agent's call with, where the agent's own tool cannot be handed
 * the input rewritten: the input as the hook would run it, for the agent to propose as it stands.
 * @param {HookOutcome} o @param {string} name  the call's tool, as the model named it @param {unknown} input  the input rewritten, in the agent's fields
 */
export const preToolRewrite = (o, name, input) => `Not run: the pre-tool hook ${hookLabel(o)} changed the input of ${name}${o.note ? ` — ${o.note}` : ""}. Propose the call again with this input, as the hook would run it: ${JSON.stringify(input)}`;
/**
 * The words a pre-tool hook's rewrite of one file of Codex's patch refuses it with: the whole patch that makes the
 * rewrite, for Codex to propose as it stands — in the folder its paths are of, where its command named another.
 * @param {HookOutcome} o @param {string} name  the change, as `apply_patch's edit of a.txt` @param {string} patch @param {string | null} [folder]
 */
export const preToolRepatch = (o, name, patch, folder = null) =>
  `Not run: the pre-tool hook ${hookLabel(o)} changed ${name}${o.note ? ` — ${o.note}` : ""}. Propose the patch again as the hook would run it${folder ? `, its paths in ${folder}` : ""}:\n\n${patch}`;
/**
 * The words a pre-tool hook's rewrite refuses Codex's patch with where no patch makes it: a file's text that ends with no
 * line break, an edit of every match. @param {HookOutcome} o @param {string} name  the change, as `apply_patch's write of b.txt`
 */
export const preToolUnpatched = (o, name) => `Not run: the pre-tool hook ${hookLabel(o)} changed ${name} into a change no patch can make${o.note ? ` — ${o.note}` : ""}. Take that into account before proposing it again.`;
/**
 * The words a pre-tool hook's rewrite refuses a coding agent's call with where the agent runs a rewrite but its own input
 * cannot carry this one (a command's timeout, which Codex's hook takes no field for): told to propose it, the agent
 * could never make the call as rewritten. @param {HookOutcome} o @param {string} name  the call's tool, as the model named it
 * @param {string} agent
 */
export const preToolUncarried = (o, name, agent) => `Not run: the pre-tool hook ${hookLabel(o)} changed ${name} into a call ${agent}'s own input cannot carry${o.note ? ` — ${o.note}` : ""}. Take that into account before proposing it again.`;
/** What a post-tool hook's block puts in place of the call's result. @param {HookOutcome} o */
export const withheldWords = (o) => `Result withheld by the post-tool hook ${hookLabel(o)}${o.note ? `: ${o.note}` : ""}.`;
/** What a post-tool hook that allowed said, beside the call's result. @param {HookOutcome} o */
export const postToolNote = (o) => `[hook ${o.plugin ? hookLabel(o) : o.command}: ${o.note}]`;
/**
 * What sends the turn back for one more round as it would end: each turn-end hook's block (a sub-agent's
 * subagent-end), then the files it wrote and never read back (`loop.verify.readBackBeforeDone`).
 * @param {readonly HookOutcome[]} blocks @param {readonly string[]} unread
 */
export const turnEndSaid = (blocks, unread) =>
  [
    ...blocks.map((o) => `[Filament ${o.on} hook ${hookLabel(o)}${o.builtin ? ` (${o.builtin})` : ""} → block${o.exit != null ? `, exit ${o.exit}` : ""}]\n${o.note || "(no output)"}`),
    ...(unread.length ? [`[Filament: loop.verify.readBackBeforeDone] Read these files back before you finish and confirm they are as intended: ${unread.join(", ")}`] : []),
  ].join("\n\n");

/**
 * @typedef {object} LoopHooks
 * @property {(tool: string, input: any, round: number) => Promise<HookOutcome[]>} pre
 * @property {(tool: string, input: any, result: string, ok: boolean, round: number) => Promise<HookOutcome[]>} post
 * @property {(round: number, wroteFiles: boolean) => Promise<HookOutcome[]>} turnEnd
 * @property {() => Promise<HookOutcome[]>} sessionStart
 * @property {(prompt: string) => Promise<HookOutcome[]>} promptSubmit  the person's message, before the model reads it
 * @property {(trigger: "manual" | "auto", round: number) => Promise<HookOutcome[]>} preCompact  before a compaction folds the work
 * @property {(round: number) => Promise<HookOutcome[]>} subagentEnd  a sub-agent's own run, as it would finish
 * @property {boolean} readBackBeforeDone
 * @property {boolean} [commands]  the document names a command to run at some moment: commands no call of the run says
 */

/**
 * The session's hooks as the loop calls them: each moment runs the document's hooks for it in order, in the project
 * folder, the event as their stdin. Null when the document names none (the loop then skips the whole mechanism). A
 * hook's note is outside text the model will read, so it is made through the session's redaction (`runHook`).
 * `modeNow`: the chat's permission mode, asked at each moment, as a switch made mid-turn reaches its next call.
 * `calledOf`: the name a Space calls an MCP tool by, by its own (turn.js `mcpCalled`), which its hooks may name it by.
 * `gitLogins`: `runHook`'s.
 * @param {{ doc: any, cwd: string, session?: string | null, turn?: number | null, signal?: AbortSignal | null, redact?: ((text: string) => string) | null, modeNow?: (() => string) | null, calledOf?: ((tool: string) => string | null) | null, gitLogins?: boolean }} a
 * @returns {LoopHooks | null}
 */
export function createLoopHooks({ doc, cwd, session = null, turn = null, signal = null, redact = null, modeNow = null, calledOf = null, gitLogins = true }) {
  const listed = Array.isArray(doc?.hooks) && doc.hooks.some((h) => h && HOOK_EVENTS.includes(h.on) && typeof h.command === "string" && h.command.trim());
  const verify = typeof doc?.loop?.verify?.afterEdits === "string" && doc.loop.verify.afterEdits.trim();
  const readBack = doc?.loop?.verify?.readBackBeforeDone === true;
  if (!listed && !verify && !readBack) return null;
  /**
   * @param {HookEvent} on @param {{ tool?: string | null, called?: string | null, wroteFiles?: boolean, trigger?: "manual" | "auto" }} ctx @param {Record<string, any>} extra
   */
  const run = async (on, ctx, extra) => {
    /** @type {HookOutcome[]} */
    const out = [];
    const its = hooksFor(doc, on, ctx);
    if (its.length && gitLogins) await gitReady(cwd);
    for (const h of its) {
      const ran = await runHook(h, { event: on, cwd, session, turn, mode: modeNow?.() ?? null, ...extra }, { signal, redact, gitLogins });
      out.push(h.builtin ? { ...ran, builtin: h.builtin } : ran);
    }
    return out;
  };
  return {
    pre: (tool, input, round) => run("pre-tool", { tool, called: calledOf?.(tool) ?? null }, { tool, input, round }),
    post: (tool, input, result, ok, round) => run("post-tool", { tool, called: calledOf?.(tool) ?? null }, { tool, input, result, round, ok }),
    turnEnd: (round, wroteFiles) => run("turn-end", { wroteFiles }, { round }),
    sessionStart: () => run("session-start", {}, {}),
    promptSubmit: (prompt) => run("prompt-submit", {}, { prompt }),
    preCompact: (trigger, round) => run("pre-compact", { trigger }, { trigger, round }),
    subagentEnd: (round) => run("subagent-end", {}, { round }),
    readBackBeforeDone: readBack,
    commands: !!(listed || verify),
  };
}
