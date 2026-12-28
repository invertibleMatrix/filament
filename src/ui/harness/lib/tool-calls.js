// @ts-check
// What a tool call says of itself, read from its record: its kind and family, what it was given, how it stands or
// ended, and what its result shows — the calls of a running turn (labels/align.js) and those of an archived one
// (`archivedStubs`) alike. No page is needed for it: the desktop's rows (conversation/tools/render.js) and the phone's
// say a call in these words, through lib/tool-row.js.
import { callTook } from "./labels.js";

/** The card kind a stub draws as (D8): the card decides — any vocabulary speaks it — with our own names as
 *  the fallback for events and logs that carry no card. Exported for the DOM-free pin. @param {any} t */
export function kindOfStub(t) {
  return t?.card?.kind || NAME_KIND[String(t?.name || "").toLowerCase()] || null;
}
/** Our own names → the card kind they draw as, for events and logs that carry no card. */
const NAME_KIND = {
  read: "read", grep: "search", glob: "list", write: "write", edit: "edit",
  bash: "shell", bash_background: "shell", bash_output: "shell", bash_kill: "shell", powershell: "shell",
  ask: "ask", plan: "todo", web_fetch: "web", web_search: "web", agent: "subagent",
  show_visual: "visual", visual_guide: "visual-guide", tasks: "tasks", lsp: "search",
};

/** The family a call belongs to, for grouping. Null means it never groups. The card's kind decides (D8: any
 *  vocabulary speaks it); the name is the fallback for older events that carry no card. Takes a stub or its name.
 *  @param {any} t */
export function familyOf(t) {
  const kind = t && typeof t === "object" ? t.card?.kind : null;
  if (kind) {
    if (kind === "read" || kind === "search" || kind === "list") return "explore";
    if (kind === "write" || kind === "edit") return "changes";
    if (kind === "shell") return "terminal";
    return null;
  }
  const n = String(typeof t === "string" ? t : t?.name || "").toLowerCase();
  if (n === "read" || n === "glob" || n === "grep") return "explore";
  if (n === "write" || n === "edit") return "changes";
  if (n === "bash" || n === "bash_background" || n === "bash_output" || n === "bash_kill" || n === "powershell") return "terminal";
  return null;
}

/** A command the shell ran in the foreground: not one of the background shell's own calls. @param {any} t */
export const foreground = (t) => kindOfStub(t) === "shell" && !/^bash_(background|output|kill)$/.test(String(t.name || "").toLowerCase());

/** Whether a call is of Filament's space tool: its loop's, or a coding agent's over Filament's MCP server. @param {any} t */
export const spaceCall = (t) => /^(mcp__filament__)?space$/.test(String(t?.name || "").toLowerCase());

/** Whether a call's card says only its tool's own name (core/tool-vocab.js `cardOf`, a tool it does not know). @param {any} t */
export const namedByTool = (t) => !t.card?.title || t.card.subject === t.card.title;

/**
 * A call its run's end left running — cut off, or a background sub-agent's that its turn follows no longer
 * (lib/labels.js alignEvents, HarnessV4_Tasks U1). It never joins a group: the call a turn broke at is not folded under
 * "ran 3 commands". A call that runs does join, the group it will stand in once it ends (`roundRows`).
 * @param {{ state?: string }} t
 */
export const leftRunning = (t) => t.state === "cut" || t.state === "unfollowed";

/** A call that shows pictures (HarnessV4_Tasks U9): it never joins a group, which would fold them away. @param {any} t */
export const pictured = (t) => Array.isArray(t?.images) && t.images.length > 0;

/**
 * The rest of a memory call's input, past the words its row names, in one line ("kind: procedure · reason: …"): an
 * archived call's, whose input the transcript kept. @param {Record<string, any>} a @param {string} [key]
 */
export const givenWords = (a, key = "") =>
  Object.entries(a)
    .filter(([k, v]) => k !== key && v != null && v !== "")
    .map(([k, v]) => `${k}: ${line(valueWords(v))}`)
    .join(" · ");

/** A value of a call's input in a few words: a list of plain values joined, one of objects counted. @param {any} v */
const valueWords = (v) =>
  typeof v === "string" ? v
  : Array.isArray(v) ? (v.some((x) => x && typeof x === "object") ? `${v.length} item${v.length === 1 ? "" : "s"}` : v.join(", "))
  : JSON.stringify(v);

/** Each `"key": value` of a clipped JSON text whose value is plain. */
const JSON_PAIRS = /"([^"\\]+)":\s*("(?:[^"\\]|\\.)*"?|[^\s,{}[\]"]+)/g;
/** A call's input as words for its row, never as JSON: "owner: a · repo: b". Its line may be a clipped one. @param {any} t */
export function inputWords(t) {
  let given = t.args;
  if (typeof given === "string" && given.startsWith("{")) {
    try {
      given = JSON.parse(given);
    } catch {
      return line([...given.matchAll(JSON_PAIRS)].map(([, k, v]) => `${k}: ${v.replace(/^"|"$/g, "")}`).join(" · "));
    }
  }
  return given && typeof given === "object" ? line(givenWords(given)) : line(given);
}

/** The first line of an arg, clipped. @param {any} v */
export const line = (v) => {
  const s = String(v || "").split("\n")[0].trim();
  return s.length > 80 ? s.slice(0, 79) + "…" : s;
};

/** The loop sends args as one clipped string (argSummary); each hand's string has a shape, read back here.
 *  An object is used as-is for tests and any caller that already parsed it. @param {any} t */
export function argsOf(t) {
  if (t.name === "bash_output" || t.name === "bash_kill") {
    const m = /bg_[0-9a-z]+/.exec(String(t.args || ""));
    return m ? { id: m[0] } : {};
  }
  const a = t.args;
  if (a && typeof a === "object") return a;
  const s = String(a || "");
  const name = String(t.name || "").toLowerCase();
  // A memory tool's summary is what it looks for or keeps (agent/tools.js argSummary).
  if (name.startsWith("filament_memory")) return { query: s };
  if (name === "grep" || name === "glob") {
    const m = /^(.*?)(?: in (.*))?$/.exec(s);
    return { pattern: m?.[1] || s, path: m?.[2] || "" };
  }
  if (name === "delegate_read" || name === "task") {
    const m = /^\d+ files: (.*)$/.exec(s);
    return { brief: m?.[1] || s };
  }
  if (name === "agent") return { brief: s };
  if (name === "ask") return { question: s };
  // The envelope tool's summary (agent/envelopes.js `envelopeSummary`), a coding agent's call of it over Filament's MCP
  // server too: a letter or an answer to one, "all", a count, or none — the oldest — or a picture by its name
  // (HarnessV4_DesignPass_Plan UX1); else its input as JSON, read as it is.
  if (name === "envelope" || name.endsWith("__envelope")) {
    if (s.startsWith("picture ")) return { picture: s.slice(8) };
    // A letter to another chat, or an answer to one (app/letters.js): "letter to <chat>: <subject>", "answer <id>".
    const letter = /^letter to (.+?)(?:: (.*))?$/.exec(s);
    if (letter) return { to: letter[1], subject: letter[2] || "" };
    if (s.startsWith("answer ")) return { answer: s.slice(7) };
    if (s === "all") return { all: true };
    if (/^\d+$/.test(s)) return { count: Number(s) };
    try {
      const j = JSON.parse(s);
      return j && typeof j === "object" ? j : {};
    } catch {
      return {};
    }
  }
  if (name === "bash" || name === "powershell") return { command: s };
  // The language server's summary is its card's subject, which the row names already: no path of its own.
  if (name === "lsp") return {};
  return { path: s, command: s };
}

/** The honest facts a finished call may carry: chars and ms, never invented output. A call that never ran (refused,
 *  declined, vetoed, or one a stop came before) has neither: its chars would count the refusal's own words, its time
 *  the wait for an answer. A small result's size says nothing a reader needs: only one over 4,000 characters is
 *  said, or every one where the host asks for them (`all`: an agent's thread, how each command ended).
 *  @param {any} t @param {{ all?: boolean }} [o] */
export function factsOf(t, { all = false } = {}) {
  if (t?.state === "refused" || t?.state === "declined" || t?.state === "vetoed" || t?.notRun) return "";
  const parts = [];
  if (t?.chars != null && (all || t.chars > 4000)) parts.push(t.chars > 4000 ? `${Math.round(t.chars / 100) / 10}k chars` : `${t.chars} chars`);
  parts.push(callTook(t?.ms));
  return parts.filter(Boolean).join(" · ");
}

/** Why a refused call did not run, for a card's facts line: the session rule, the pre-tool hook, or the loop's own
 *  reason (a refused `sleep`: HarnessV3-FixRound F1 item 2); "" for any other call. @param {any} t */
export function refusedWhy(t) {
  if (t?.state !== "refused") return "";
  return t.rule ? `rule ${t.rule}` : t.hook ? `hook ${t.hook}` : t.reason || "";
}

/** A call's state as its row says it: a command whose agent said how it ended reads as that, never as a failure. @param {any} t */
export function displayState(t) {
  if (t?.state !== "failed" || !t.commandNote) return t?.state;
  if (["declined", "stopped", "refused", "vetoed"].includes(t.commandNote)) return t.commandNote;
  if (t.exitCode === 1 && (t.commandNote === "limited" || t.commandNote === "no-match")) return t.commandNote;
  return t.state;
}

/** How a call that did not simply finish ended, as its row's status word; null for any other. @param {any} t */
export function statusOf(t) {
  const state = displayState(t);
  if (state === "no-match") return { word: "No matches", title: "The search returned no matches (exit 1).", soft: true };
  if (state === "limited") return { word: "Results limited", title: "The requested number of results was shown. PowerShell reported exit 1.", soft: true };
  if (state === "failed") return t.exitCode ? { word: `Exit ${t.exitCode}`, title: `It failed: it exited with ${t.exitCode}` } : { word: "Failed", title: t.error || "the call failed" };
  if (state === "refused") return { word: "Refused", title: t.rule ? `refused by the session rule ${t.rule}` : t.hook ? `blocked by the pre-tool hook ${t.hook}` : t.reason ? `not run: ${t.reason}` : "refused by the permission mode", soft: true };
  if (state === "declined") return { word: "Denied", title: t.commandNote === "declined" ? "The call was denied before it ran." : "the developer declined", soft: true };
  if (state === "vetoed") return { word: "Stopped", title: "vetoed by the developer", soft: true };
  if (state === "stopped") return { word: "Stopped", title: t.notRun ? "not run: the turn was stopped before it started" : "stopped with the turn — its output so far is below", soft: true };
  // What its run's end left running (lib/labels.js alignEvents, HarnessV4_Tasks U1).
  if (state === "cut") return { word: "Cut off", title: "Filament stopped while this call ran: its run ended without it, and its result was never recorded", soft: true };
  // The developer sent the running command to the background (HarnessV4_Four_Plan E21): it runs on as that shell.
  if (t?.background)
    return {
      word: "In the background",
      title: t.movedBy === "timeout" ? `It ran past its timeout, so Filament sent it to the background: it runs on as ${t.background}, and the agent is told when it ends` : `You sent it to the background: it runs on as ${t.background}, and the agent is told when it ends`,
      soft: true,
    };
  if (state === "unfollowed") return { word: "Not followed", title: "this call was running when its turn's run ended, and the run heard no more of it: what followed is in the agent's own conversation, where Filament still holds one", soft: true };
  return null;
}

/** A running command's seconds, from the first: "· 3s", "· 1m 5s". @param {number} ms */
export const runningFor = (ms) => {
  const s = Math.floor(ms / 1000);
  return s < 1 ? "" : `· ${s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`}`;
};

/**
 * How a command ended, where its host draws it as a mark of its own (`outcomes`: an agent's thread, the owner's of 12-04,
 * design artifact agents-tab-redrawn-bryh): ✗ and its exit code where it exited other than 0, ✓ and what it returned
 * where it ran through. Null while it runs, for one that never ran or went to the background, and for a failure with
 * no exit code, whose status says it. @param {any} t @param {string} facts
 * @returns {{ ok: boolean, word: string, title: string } | null}
 */
export function ranOutcome(t, facts) {
  if (t.background || (t.state !== "done" && t.state !== "failed")) return null;
  const exit = t.exitCode != null ? Number(t.exitCode) : null;
  if (exit != null && exit !== 0) return { ok: false, word: `exit ${exit}`, title: [`It exited with ${exit}`, facts].filter(Boolean).join(" · ") };
  if (t.state === "failed") return exit == null ? null : { ok: false, word: "failed", title: t.error || "the call failed" };
  return { ok: true, word: facts, title: exit === 0 ? "It exited with 0" : "It ran without an error" };
}

/** The hits a search or listing result shows: its lines, less the hand's own words — "(no matches)", a notice in
 *  brackets, glob's "N paths limit reached", the -- between groups — and the backend's clip marker; a search's context
 *  lines (path-line-text, the lines around a match, HarnessV3-Tools TL-D8) are not hits either. Exported for the
 *  DOM-free pin.
 *  @param {string | undefined} preview @param {boolean} listing */
export function searchHits(preview, listing) {
  if (!preview || /^\(no matches\)/.test(preview)) return [];
  return preview
    .split("\n")
    .filter((l) => l && l !== "--" && !l.startsWith("[") && !l.startsWith("…[Filament:") && !/^\d+ paths limit reached/.test(l))
    .filter((l) => listing || /([:-])\d+\1/.exec(l)?.[1] !== "-");
}

/** A kept picture's type and size, in the words of the loop's read (core/media.js `sizeWords`): "PNG image, 55 KB" —
 *  its type in the server's words (`label`, services/run-images.js). @param {any} im */
function pictureFacts(im) {
  const kind = im?.label ? String(im.label) : "Picture";
  const b = Number(im?.bytes) || 0;
  return `${kind} image, ${b < 1024 ? `${b} bytes` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`}`;
}

/**
 * A read card's facts line. An image read (HarnessV3-Tools TL-D17) is the line naming the image: the card gives the
 * image's type and size as the line says them, and not that line's characters, which say nothing of it. A PDF read
 * (TL-D26) gives the pages it showed, as far as the preview proves them: the read's own note when it is there, else
 * the pages the preview holds when it is the whole result, else only where it started. A text read gives its line
 * count without the notices, then the call's facts.
 * @param {any} t
 */
export function readFacts(t) {
  const preview = String(t?.preview || "");
  const image = /^\[.*: a (\S+) image, ([^\]]+)\.\]$/.exec(preview.split("\n")[0]);
  if (image) return [`${image[1]} image, ${image[2]}`, factsOf({ ...t, chars: null })].filter(Boolean).join(" · ");
  // A coding agent's read of an image hands the picture alone, no words (HarnessV4_Tasks U9): its facts are the
  // picture's, as the loop's read says them, never "0 chars".
  const pics = Array.isArray(t?.images) ? t.images : [];
  if (pics.length && !preview.trim()) return [pics.length === 1 ? pictureFacts(pics[0]) : `${pics.length} pictures`, factsOf({ ...t, chars: null })].filter(Boolean).join(" · ");
  if (/^--- page \d+( \(no text[^)]*\))? ---$/.test(preview.split("\n")[0])) {
    const heads = [...preview.matchAll(/^--- page (\d+)/gm)].map((m) => Number(m[1]));
    const note = /\n\[Showing pages (\d+)-(\d+) of (\d+)\./.exec(preview);
    const whole = !(Number(t?.chars) > preview.length);
    const range = note
      ? `pages ${note[1]}–${note[2]} of ${note[3]}`
      : !whole
        ? `from page ${heads[0]}`
        : heads.length === 1
          ? `page ${heads[0]}`
          : `pages ${heads[0]}–${heads[heads.length - 1]}`;
    return [`PDF, ${range}`, factsOf(t)].filter(Boolean).join(" · ");
  }
  const lines = preview ? preview.split("\n").filter((l) => !l.startsWith("…[Filament:") && !/^\[Showing lines /.test(l)).length : 0;
  return [lines ? `${lines} line${lines === 1 ? "" : "s"}` : "", factsOf(t)].filter(Boolean).join(" · ");
}

/** A call's pictures are named as its card names its subject: a read's file, a fetch's address, a tool's subject or
 *  its title. @param {any} t */
export function pictureAltOf(t) {
  const subj = t.card?.subject != null ? String(t.card.subject) : null;
  const k = kindOfStub(t);
  if (k === "read") return String(subj ?? argsOf(t).path ?? "");
  if (k === "web") return line(subj || t.card?.title || "");
  const title = t.card?.title || t.name || "tool";
  return subj && subj !== title ? line(subj) : title;
}

/**
 * The pictures a turn's calls handed their model, in the order the calls ran — a sub-agent's after the call that
 * launched it — each named as its card names it (HarnessV4_Tasks U9). @param {any} aligned
 * @returns {{ ref: string, alt: string }[]}
 */
export function turnPictures(aligned) {
  /** @type {{ ref: string, alt: string }[]} */
  const out = [];
  /** @param {any} holder */
  const walk = (holder) => {
    for (const id of holder?.order || []) {
      const t = holder.tools?.get?.(id);
      if (!t) continue;
      for (const im of Array.isArray(t.images) ? t.images : []) if (im?.ref) out.push({ ref: String(im.ref), alt: pictureAltOf(t) });
      if (t.sub) walk(t.sub);
    }
  };
  for (const [, cell] of [...(aligned?.byRound?.entries?.() || [])].sort((x, y) => x[0] - y[0])) walk(cell);
  return out;
}

/** A claude.ai artifact's address, whole. */
const CLAUDE_ARTIFACT_URL = /^https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9-]+$/;
/** The address Claude desktop's publish was told its page went to, on its result's first line. */
const CLAUDE_PUBLISHED = /^Published [^\n]* at (https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9-]+)/;

/**
 * The claude.ai page a call of Claude desktop's artifact tool names (HarnessV4_Artifacts_Plan AFC-150, AFC-152): the
 * address its publish was told, else the one it was given — a claude.ai artifact's alone; null for any other.
 * Exported for the DOM-free pin. @param {any} t  the call's stub
 * @returns {string | null}
 */
export function claudeArtifactLink(t) {
  const told = t.state === "failed" ? null : CLAUDE_PUBLISHED.exec(String(t.preview || ""))?.[1];
  const url = argsOf(t).url;
  return told || (typeof url === "string" && CLAUDE_ARTIFACT_URL.test(url.trim()) ? url.trim() : null);
}

/**
 * Where a thread works, as the tool's answer says it after its model: on this machine (thread-tool.js `whereWords`) its
 * folder, how it came to it — a new project the person allowed or made unasked, or another folder the person allowed —
 * and its own branch, or why it shares the chat's files; on another (`thereWords`) the machine, the mode it runs in there,
 * and its folder there or the copy of this chat's sent to it, with the branch its work comes back onto. Nothing said: no
 * where. Null where the words are neither.
 * @param {string} tail @returns {{ folder: string, made: boolean, branch: string, machine: string } | null}
 */
export function threadWhere(tail) {
  if (!tail) return { folder: "", made: false, branch: "", machine: "" };
  const here = /^ in (.+?)(, a new project(?: the person allowed| made unasked as this chat's mode lets it))?(?:, which the person allowed)?(?:, on its own branch (\S+) made from this folder's last commit|, sharing this chat's files [^:]*)?$/.exec(tail);
  if (here) return { folder: here[1], made: !!here[2], branch: here[3] || "", machine: "" };
  const there = /^ on (.+?)(?:, in \S+ mode there(?: \([^)]*\))?|, in the mode that machine sets its chats)(?:, in a copy of this chat's folder there \((.+?)\)(?:, which the person allowed)?(?:, its work coming back onto the branch (\S+) here as each of its turns there ends|, what it changes staying there)|, in (.+?) there)(?:; this chat's .*)?$/.exec(tail);
  return there ? { folder: there[2] || there[4] || "", made: false, branch: there[3] || "", machine: there[1] } : null;
}

/**
 * What a call made, as its run said it (the `routine` event, kept on the call by labels.js), or as its answer says it
 * where none rode — an older run's: the routine's id, which kind, whether the call changed it, and its project and `at`
 * where the event said them.
 * @typedef {{ project: string | null, routine: string, watcher: boolean, change: boolean, at: number | null }} Proposed
 */

/**
 * The routine a space call made, or null: a call still running, refused or failed made none, and neither did any
 * other action of the tool.
 * @param {any} t  the call's record
 * @returns {Proposed | null}
 */
export function proposedOf(t) {
  if (!t || t.state === "running" || t.state === "failed" || t.state === "refused" || t.state === "declined" || t.state === "vetoed") return null;
  const r = t.routine;
  if (r && r.routine) return { project: r.project ? String(r.project) : null, routine: String(r.routine), watcher: r.watcher === true, change: r.change === true, at: Number(r.at) > 0 ? Number(r.at) : null };
  const said = String(t.preview || "");
  const m = /^(Watcher|Routine) (r\d+) "/.exec(said);
  return m ? { project: null, routine: m[2], watcher: m[1] === "Watcher", change: /" (?:\([^)]*\) )?is changed and /.test(said), at: null } : null;
}

/**
 * A transcript turn's tool calls as the stubs `archivedRows` draws (D8), DOM-free: the server's card kept whole (its
 * kind picks the row, `kindOfStub`), the result as the preview, done or failed — never running.
 * @param {any[]} tools  the transcript turn's `tools`
 * @param {{ key?: string | number }} [o]
 */
export function archivedStubs(tools, o = {}) {
  const key = o.key != null ? String(o.key) : "x";
  return (tools || []).map((x, i) => {
    const notRun = !!x.isError && notRunResult(x.result);
    return {
      id: x.id ?? `arch-${key}-${i}`,
      // A call the archive kept no id for: no change of its own can be asked (HarnessV4_Four_Plan E22).
      ...(x.id == null ? { idless: true } : {}),
      name: String(x.name || ""),
      card: x.card || null,
      args: x.input ?? {},
      // A call that never ran reads as it did live: the stub's word and title say it, with no result to show.
      preview: x.result != null && !notRun ? String(x.result) : "",
      // A call with no result recorded (an interrupted leg, a chat from an agent that keeps none) states no size,
      // and its card says the output was not kept, never that there was none (`noResult`).
      chars: x.result == null ? null : notRun ? 0 : x.resultChars || 0,
      ...(x.result == null ? { noResult: true } : {}),
      ...(x.exitCode != null ? { exitCode: x.exitCode } : {}),
      ...(x.commandNote ? { commandNote: x.commandNote } : {}),
      state: x.isError ? (vetoedResult(x.result) ? "vetoed" : stoppedResult(x.result) ? "stopped" : "failed") : "done",
      ...(notRun ? { notRun: true } : {}),
      // A command the developer sent to the background (HarnessV4_Four_Plan E21), as its answer names its shell.
      ...(!x.isError && movedResult(x.result) ? { background: movedResult(x.result), ...(/^The command ran past its timeout/.test(String(x.result)) ? { movedBy: "timeout" } : {}) } : {}),
      source: "archive",
    };
  });
}

/**
 * What an ask card says under its question: the person's answer. A call read from the archive has it as its result,
 * in the words the agent heard it in; one whose result was never kept says so, never that no answer was given.
 * @param {any} t @param {boolean} running
 */
export function askAnswerWords(t, running) {
  const heard = t?.answer || (t?.source === "archive" ? String(t.preview || "").trim() : "");
  return heard || (running ? "Waiting for your answer" : t?.noResult ? "The answer was not kept." : "No answer provided");
}

/** Whether an archived result is the loop's answer for a call the developer's stop came before (F2 item 12), the
 *  client's hang-up (the bug report's P5), or Filament's own stop (t-stop-loop). @param {unknown} result */
export function notRunResult(result) {
  return /^Not run: (the developer stopped the turn|the client disconnected|Filament stopped) before it ran\.$/.test(String(result ?? ""));
}

/** Whether an archived result is a call the developer vetoed before it ran: Vetoed after a reload, as it was live —
 *  never Failed. @param {unknown} result */
export function vetoedResult(result) {
  return String(result ?? "").startsWith("Not run: the developer objected before it ran");
}

/** The background shell an archived result names as the one the developer sent its command to (the hands' words,
 *  HarnessV4_Four_Plan E21), or its timeout did, or null: drawn In the background after a reload too. @param {unknown} result */
export function movedResult(result) {
  const m = /^(?:The developer sent this command to the background after \d+ seconds?|The command ran past its timeout of [^,]+, so Filament sent it to the background rather than stop it)\. It is still running, as background shell (bg_[0-9a-z]+):/.exec(String(result ?? ""));
  return m ? m[1] : null;
}

/** Whether an archived error result is a command the developer's stop cut, a call a stop, a Force stop or a hang-up
 *  found running (the loop's words, or a coding agent's: app/agent-run.js), or a call the stop kept from running —
 *  drawn softly as Stopped after a reload too, never as a failure (BUG-09). @param {unknown} result */
export function stoppedResult(result) {
  const s = String(result ?? "");
  return (
    /^Error: Command stopped with the turn after \d+ seconds/.test(s) ||
    /^Stopped: the (developer (force-)?stopped the turn|client disconnected) while this call ran/.test(s) ||
    notRunResult(s)
  );
}
