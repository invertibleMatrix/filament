// @ts-check
// A tool call's row, described: its icon, its words, how it ended and what it opens to, in plain values any part can
// draw. The desktop's chat draws them as its rows (conversation/tools/render.js), Filament on a phone as its own, so a
// call says the same on both. What a page adds — the press that opens a thread, a running command's clock, a diff read
// as its card is shown — is each drawing's own.
import { fmt } from "../../lib/format.js";
import { guestId } from "./guest-thread.js";
import { callNamedIn, callTook, planBody, toolWords } from "./labels.js";
import {
  argsOf, askAnswerWords, claudeArtifactLink, displayState, factsOf, familyOf, foreground, givenWords, inputWords, kindOfStub, line, namedByTool,
  pictureAltOf, pictured, proposedOf, ranOutcome, readFacts, refusedWhy, searchHits, spaceCall, statusOf, threadWhere,
} from "./tool-calls.js";
import { groupNames, groupSummary, workSentence } from "./tool-groups.js";
import { WORDS } from "./words.js";

/**
 * A part of a row's words: words alone, or a thing it names —
 *   `file` a file, by its path; `counts` where an edit's lines added and removed stand, once they are read; `errors` what
 *   the language server found in the file; `subject` what a command ran, cut before `exit`, its exit code and facts;
 *   `said` a page's name beside its `link`; `chat` a chat it opens; `marks` words whose `code` and **bold** are drawn.
 * @typedef {string | { is: "file", path: string } | { is: "counts" } | { is: "errors", text: string } | { is: "subject" | "exit" | "said" | "marks", text: string }
 *   | { is: "link", url: string } | { is: "chat", id: string, title: string }} RowWords
 */
/**
 * A plan's item: its words and how it stands. @typedef {{ text: string, state: "done" | "doing" | "pending" }} PlanItem
 */
/**
 * The pictures a call handed its model: each by its reference, in `list`; `gone`, what stands for one no longer kept;
 * `lost`, how many were never kept, and why; `away`, what is said in their place where they are another machine's.
 * @typedef {{ is: "pictures", list: { ref: string, alt: string }[], gone: string, lost: string, away: string }} PicturesBlock
 */
/**
 * A block of what a row opens to —
 *   `box` other blocks, in the look of a card; `result` what the call returned, or the head of it, `fail` a failure's;
 *   `output` a command's, `held` in a box that keeps its height, and `live` its output so far; `command`, `given`,
 *   `asked`, `rest` what the call was given: a command, its parameters, a memory tool's words and the rest of its input;
 *   `note` a line of Filament's own; `none` that there was no output; `label` a heading; `words` and `markdown` words
 *   whole; `question` and `answer`; `more` what stands folded under a title; `image` a picture the agent made, by its
 *   file, `away` said in its place where it is another machine's; `errors` a file's, each at its line; `change` an
 *   edit's own change, by its file.
 * @typedef {{ is: "box", look: "term" | "pictures" | "image" | "sub" | "ask" | "edit" | "stack", parts: RowBlock[] }
 *   | { is: "result", text: string, fail?: boolean } | { is: "output", text: string, fail: boolean, held: boolean } | { is: "live", text: string }
 *   | { is: "command" | "given" | "asked" | "rest" | "note" | "none" | "label" | "words" | "markdown" | "answer", text: string }
 *   | { is: "question", text: string, marks: boolean } | { is: "more", title: string, parts: RowBlock[] }
 *   | { is: "plan", items: PlanItem[], live: boolean } | { is: "tasks", list: { id: string, text: string }[] }
 *   | { is: "image", path: string, alt: string, away: string } | { is: "errors", list: FileError[], more: string }
 *   | { is: "change", path: string } | PicturesBlock} RowBlock
 */
/** A file's error: its line and column ("12:4", "" where it names none) and its words. @typedef {{ at: string, text: string }} FileError */
/**
 * A call's row. `fit`: the kind is the row's whole label, cut short where the row is narrow. `outcome`: how it ended, as
 * a mark of its own, where the host asks for it (`outcomes`). `open`: it stands open.
 * @typedef {{ icon: string, kind: string, tone: string, running: boolean, primary: RowWords[], secondary: string | RowWords[],
 *   status?: { word: string, title: string, soft?: boolean }, source?: string, fit?: boolean,
 *   outcome?: { ok: boolean, word: string, title: string } | null, body?: RowBlock, open?: boolean }} CallRow
 */
/**
 * What a row is described with besides its call. `outcomes`: its host draws how each call ended, a refused one's status
 * red as a failure's. `live`: its turn runs. `there`: another machine its calls ran on. `movable`: a running command can
 * be sent to the background from here. `held`: its card was opened as it ran, and keeps its place. `change`: an edit's
 * own change can be asked for.
 * @typedef {{ outcomes?: boolean, live?: boolean, there?: { name: string } | null, movable?: boolean, held?: boolean, change?: boolean }} RowOptions
 */

/** What the agent tool's stop of a sub-agent is titled, as core/tool-vocab.js `SUBAGENT_STOP` says it: such a call's
 *  row is a stop's, never a sub-agent's. */
const SUBAGENT_STOP = "Stop sub-agent";
/** How a sub-agent's run that did not finish ended, as its card's status word. */
const SUBAGENT_ENDED = { "budget-stopped": "Budget", stopped: "Stopped", aborted: "Cut off", failed: "Failed" };
/** A sub-agent no one told the end of, as its card's soft status (HarnessV4_Tasks U1): its run was cut with it, or the
 *  session's list holds it no longer (`endFromList`). */
const SUBAGENT_UNTOLD = {
  cut: { word: "Cut off", title: "Filament stopped while this agent worked: its turn's run ended without it, and no report was recorded" },
  forgotten: { word: "End unknown", title: "This turn never heard how it ended. Filament holds this agent no longer (a session keeps its newest threads and those whose work waits for your Apply, and a task graph's other agents only while Filament runs), and no log of its own run was found to say" },
};

/** The asks a call's card keeps with their answers: an MCP server's questions and sampling, the agent's secret. */
const ASKED_ON_CALL = new Set(["elicitation", "mcp-sampling", "filament-secret"]);

/** What stands for a picture no longer kept. */
const PICTURE_GONE = "No longer kept: a picture is kept as long as its run's log.";

/** @param {Extract<RowBlock, { is: "box" }>["look"]} look @param {(RowBlock | null | undefined)[]} parts @returns {RowBlock} */
const box = (look, parts) => ({ is: "box", look, parts: parts.filter((p) => !!p) });
/** @param {string} text @returns {RowBlock} */
const label = (text) => ({ is: "label", text });

/** A call's result, and that it is the head of it alone where it was cut: never taken for a short result. @param {any} t @returns {RowBlock[]} */
const resultParts = (t) => [{ is: "result", text: String(t.preview) }, ...cutNote(t, String(t.preview))];
/** @param {any} t @param {string} preview @returns {RowBlock[]} */
const cutNote = (t, preview) => (t.chars != null && preview.length < t.chars ? [{ is: "note", text: `Preview of ${t.chars} characters. The whole result is in the request.` }] : []);
/** What Filament answered a call of its own tools, behind the row; nothing where nothing came. @param {any} t @param {string} [title] */
const answerBox = (t, title = "Filament's answer") => (t.preview ? box("term", [label(title), ...resultParts(t)]) : undefined);

/**
 * The pictures a call handed its model (HarnessV4_Tasks U9), or null where it handed none. A call on another machine's
 * (`there`) were kept there: said so, none asked of this one.
 * @param {any} t @param {{ name: string } | null} [there] @returns {PicturesBlock | null}
 */
function picturesOf(t, there = null) {
  const kept = Array.isArray(t.images) ? t.images : [];
  const lost = t.imagesNotKept && Number(t.imagesNotKept.count) > 0 ? t.imagesNotKept : null;
  if (!kept.length && !lost) return null;
  const n = kept.length || lost?.count;
  if (there) return { is: "pictures", list: [], gone: "", lost: "", away: `${n} picture${n === 1 ? "" : "s"} it was shown, on ${there.name}: its chat there shows ${n === 1 ? "it" : "them"}.` };
  const alt = pictureAltOf(t);
  return {
    is: "pictures",
    list: kept.map((/** @type {any} */ im) => ({ ref: String(im?.ref || ""), alt })),
    gone: PICTURE_GONE,
    lost: lost ? `${lost.count} picture${lost.count === 1 ? " was" : "s were"} not kept: ${lost.why}.` : "",
    away: "",
  };
}

/** A result's line that only stands in for a picture: an MCP result's (adapters/tools/mcp-client.js), a page's screenshot. */
const PICTURE_LINE = /^(\[image [^\]]*, shown below\]|A screenshot of \S+ \([^)]*\)\.)$/;

/** Whether a call's result says more than its pictures and what the call was given. @param {any} t */
function saysMore(t) {
  const text = String(t.preview || "");
  if (t.chars != null && text.length < t.chars) return true;
  const given = typeof t.args === "string" ? t.args : JSON.stringify(t.args ?? "");
  return text.split("\n").map((l) => l.trim())
    .some((l) => l && l !== given && l !== t.card?.subject && !PICTURE_LINE.test(l) && !given.includes(JSON.stringify(l)));
}

/** The body of a call that showed pictures: the pictures alone, any words of its own folded under them. @param {any} t @param {PicturesBlock} shots */
const picturesBox = (t, shots) => box("pictures", [shots, saysMore(t) ? { is: "more", title: "What the tool said", parts: resultParts(t) } : null]);

/**
 * A call's body of exactly what arrived: its parameters and its result, or the pictures it showed (an MCP server's
 * screenshot, HarnessV4_Tasks U9) in their place; a failed one keeps both.
 * @param {any} t @param {string} shown  its parameters, as one line
 */
function arrivedBox(t, shown) {
  const shots = picturesOf(t);
  if (shots && t.state !== "failed") return picturesBox(t, shots);
  return box("term", [
    shots,
    ...(shown || !t.preview ? [label("Parameters"), /** @type {RowBlock} */ ({ is: "given", text: shown || "(none)" })] : []),
    ...(t.preview ? [label("Result"), ...resultParts(t)] : []),
  ]);
}

/**
 * What a memory tool was given and what it returned, under its pill (the owner's of 10-28: "when memory tool is used
 * i should be able to click that chip or pill and it should expand and show the content of that tool output", and
 * "maybe for memory tool i could see both input and output"): the words it was given where its row cuts them, the
 * rest of its input in a line, then its result — a whole JSON answer laid out, else as it came, a cut one said so.
 * @param {any} t @param {{ asked: string, given: string }} ask
 */
function memoryBox(t, { asked, given }) {
  const raw = String(t.preview || "");
  let text = raw;
  try {
    const j = JSON.parse(raw);
    if (j && typeof j === "object") text = JSON.stringify(j, null, 2);
  } catch { /* a cut or plain answer: as it came */ }
  return box("term", [
    asked.trim() && line(asked) !== asked.trim() ? { is: "asked", text: asked } : null,
    given ? { is: "rest", text: given } : null,
    raw ? { is: "result", text, fail: t.state === "failed" } : null,
    ...cutNote(t, raw),
  ]);
}

/** A plan's items as a to-do card and a proposed plan's card list them. @param {any[]} items @returns {PlanItem[]} */
const planItems = (items) =>
  items.map((it) => ({
    text: String(it?.text ?? it?.content ?? ""),
    state: it?.status === "done" || it?.status === "completed" ? "done" : it?.status === "doing" || it?.status === "in_progress" ? "doing" : "pending",
  }));

/** A plan card's line: the step it is on, and how many are done. @param {any[]} items */
export function planFacts(items) {
  const current = items.find((p) => p.status === "doing");
  return { now: current?.text || items[0]?.text || "plan", done: `${items.filter((p) => p.status === "done").length}/${items.length}` };
}

/**
 * A file's errors as a write's or an edit's card lists them: each at its line and column, then its words — the lines
 * as the lsp tool says them (`path:line:column: error: words`) — and how many more there are past those it carries.
 * @param {{ errors: number, lines?: unknown }} lsp @returns {Extract<RowBlock, { is: "errors" }>}
 */
function fileErrors(lsp) {
  const lines = Array.isArray(lsp.lines) ? lsp.lines.map(String) : [];
  return {
    is: "errors",
    list: lines.map((l) => {
      const m = /^.+?:(\d+):(\d+): error: ([\s\S]*)$/.exec(l);
      return m ? { at: `${m[1]}:${m[2]}`, text: m[3] } : { at: "", text: l };
    }),
    more: lsp.errors > lines.length ? `${fmt.n(lsp.errors - lines.length)} more` : "",
  };
}

/**
 * A command's words and its facts, with its exit code where it exited other than 0 and no mark of its row says so.
 * @param {string} subject @param {number | null | undefined} exit @param {string} facts @param {unknown} told  the mark
 * @returns {string | RowWords[]}
 */
function withExit(subject, exit, facts, told) {
  const details = [exit && !told ? `exit ${exit}` : "", facts].filter(Boolean).join(" · ");
  if (!details || !exit || told) return [subject, details].filter(Boolean).join(" · ");
  /** @type {RowWords} */
  const code = { is: "exit", text: (subject ? " · " : "") + details };
  return subject ? [{ is: "subject", text: subject }, code] : [code];
}

/** Whether a call launched a sub-agent or asked one more: its row is that agent's (`describeAgent`). @param {any} t */
export const agentCall = (t) => kindOfStub(t) === "subagent" && t.card?.title !== SUBAGENT_STOP && String(t.name || "").toLowerCase() !== "delegate_read";

/** What every row takes from its call: whether it runs, how it ended, whose it is and its family's tone. @param {any} t @param {RowOptions} o */
function rowBase(t, o) {
  const name = String(t.name || "").toLowerCase();
  const ended = statusOf(t);
  return {
    running: t.state === "running",
    status: (ended && o.outcomes && t.state === "refused" ? { ...ended, soft: false } : ended) || undefined,
    source: t.source || undefined,
    tone: name.startsWith("filament_memory") ? "memory" : name === "agent" || name === "task" || t.sub ? "agent" : familyOf(t) || "other",
  };
}

/**
 * One call's row. It is chosen by the card's KIND (D8) — any vocabulary speaks it — with our own names as the fallback
 * for events older than the card. A sub-agent's is `describeAgent`'s, which reads the session's list as well.
 * @param {any} t @param {RowOptions} [o] @returns {CallRow}
 */
export function describeCall(t, o = {}) {
  const state = displayState(t);
  if (state !== t.state) t = { ...t, state };
  if (agentCall(t)) return describeAgent(t, o);
  const name = String(t.name || "").toLowerCase();
  const a = argsOf(t);
  // D8: a server-attached card names the target in the call's own words — the path, the command, the pattern —
  // whatever vocabulary spoke it. The renderer never guesses by name.
  const subj = t.card?.subject != null ? String(t.card.subject) : null;
  const k = kindOfStub(t);
  const running = t.state === "running";
  const facts = factsOf(t, { all: !!o.outcomes });
  const base = rowBase(t, o);
  const { status } = base;

  const bare = name.replace(/^mcp__filament__/, "");
  if (bare.startsWith("filament_memory")) {
    // Memory's reads recall (a search, the sessions, a load, a grep); the rest write. Opened, what it was given and
    // what it returned.
    // One that failed or never ran — memory's tools off in the chat, say — is named by what it asked, never by what it
    // would have done: its status says how it ended (the owner's drive of 10-29).
    const pair = /_(search|sessions|load|grep)$/.test(bare) ? ["Recalling", "Recalled", "Recall"] : ["Remembering", "Remembered", "Remember"];
    // What it looks for or keeps — its query, its words, the chat it loads, the memory it acts on — whole where its card
    // kept them (a coding agent's call too, whose args are its card's line), else from its input; and the rest of it.
    const c = t.card || {};
    const key = ["query", "text", "session", "id"].find((x) => a[x] != null && String(a[x]).trim());
    const asked = c.whole != null ? String(c.whole) : key ? String(a[key]) : "";
    const given = c.given != null ? String(c.given) : c.whole != null ? "" : givenWords(a, key);
    return {
      ...base, icon: "sparkles",
      kind: running ? pair[0] : status ? pair[2] : pair[1],
      primary: [line(asked || bare)], secondary: facts,
      body: t.preview || given || (asked.trim() && line(asked) !== asked.trim()) ? memoryBox(t, { asked, given }) : undefined,
    };
  }
  if (k === "read") {
    // A read of an image shows the picture the model got, open, in place of its one line of words (HarnessV4_Tasks U9).
    const shots = picturesOf(t, o.there);
    return {
      ...base, icon: "search", kind: t.card?.title || (running ? "Reading" : "Read"),
      primary: [{ is: "file", path: String(subj ?? a.path ?? "") }],
      secondary: t.exitCode ? withExit("", t.exitCode, facts, status) : readFacts(t),
      body: shots ? box("pictures", [shots]) : t.preview ? box("term", resultParts(t)) : undefined,
      open: pictured(t),
    };
  }
  if (k === "search" || k === "list") {
    const listing = t.card ? k === "list" : name === "glob";
    const pattern = line(subj ?? a.pattern ?? "");
    const hits = state === "done" || state === "limited" ? searchHits(t.preview, listing) : [];
    const where = line(a.path || a.dir || "");
    const subject = [where && where !== pattern ? `in ${where}` : "", hits.length ? `${hits.length} hit${hits.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
    // The words searched for stand in quotes; a list's pattern and what the language server is asked of stand plain.
    const quoted = !listing && (!t.card || t.card.title === WORDS.search);
    return {
      ...base, icon: "search",
      kind: t.card?.title || (running ? (listing ? "Listing" : "Searching") : (listing ? "Listed" : "Searched")),
      primary: pattern ? [quoted ? `“${pattern}”` : pattern] : [],
      secondary: withExit(subject, t.exitCode, facts, status),
      body: hits.length || (state !== "done" && t.preview) ? box("term", resultParts(t)) : undefined,
    };
  }
  if (k === "write" || k === "edit") {
    const path = subj ?? a.path;
    // The errors the language server found in the file as the call left it (the owner's LSP of 11-04): counted on its
    // row, listed over its change.
    const errs = !running && Number(t.lsp?.errors) > 0 ? t.lsp : null;
    // A call that failed or never ran changed nothing: its card opens on its own words, why (FOC-16).
    /** @type {RowBlock | null} */
    const change = running ? null
      : t.state !== "done" && t.preview ? box("term", resultParts(t))
      : !path ? null
      : o.there ? { is: "note", text: `The change is in the file on ${o.there.name}: its chat there shows it.` }
      : o.change ? { is: "change", path: String(path) } : null;
    return {
      ...base, icon: "pencil",
      kind: t.card?.title || (running ? (k === "write" ? "Writing" : "Editing") : (k === "write" ? "Wrote" : "Edited")),
      primary: [{ is: "file", path: String(path ?? "") }, { is: "counts" }],
      secondary: errs ? [{ is: "errors", text: `${fmt.n(errs.errors)} error${errs.errors === 1 ? "" : "s"}` }, ...(facts ? [` · ${facts}`] : [])] : facts,
      body: errs ? box("edit", [fileErrors(errs), change]) : change || undefined,
    };
  }
  if (k === "shell" && !foreground(t)) {
    // The background shell family: the id is the subject, the preview is the early/new output the model got.
    const command = line(subj ?? a.command);
    const id = String(a.id || "");
    return {
      ...base, icon: "terminal",
      kind: t.card?.title || (name === "bash_background" ? (running ? "Starting" : "Started") : name === "bash_output" ? (running ? "Reading" : "Read") : running ? "Stopping" : "Stopped"),
      primary: [], secondary: [command || `bg ${id}`, facts].filter(Boolean).join(" · "),
      body: t.preview ? box("term", [{ is: "result", text: String(t.preview), fail: t.state === "failed" }]) : undefined,
    };
  }
  if (k === "shell") {
    const command = line(subj ?? a.command);
    // Where its host draws how it ended, its exit code and facts are that mark's, and a failure its status says no more.
    const outcome = o.outcomes ? ranOutcome(t, facts) : null;
    // The row reads the command without its shell (the card's subject); opened, the card shows the line the call ran.
    const ran = typeof a.command === "string" && a.command.trim() ? a.command : command;
    // A command whose agent said what it is for is named by those words, the command muted after them.
    const said = t.card?.said ? String(t.card.said) : "";
    const shown = said && t.card.title === "Run in background" ? `in the background · ${command}` : command;
    /** @type {RowBlock[]} */
    const out = t.preview
      ? [{ is: "output", text: String(t.preview), fail: state === "failed", held: !!o.held }]
      : running && (t.live || o.movable)
        // Still running: the live tail of its output, pinned to its end. The way to the background is on its row.
        ? [...(t.live ? [/** @type {RowBlock} */ ({ is: "live", text: String(t.live) })] : []),
           { is: "note", text: "Still running — the result replaces this when the command exits." }]
        : state === "done" || state === "failed" || state === "no-match" ? [{ is: "none", text: t.noResult ? "The output was not kept." : "No output." }] : [];
    return {
      ...base, ...(outcome && !outcome.ok ? { status: undefined } : {}), outcome, icon: "terminal",
      kind: said || t.card?.title || (running ? "Running" : state === "declined" ? "Declined" : state === "vetoed" ? "Vetoed" : state === "refused" ? "Refused" : state === "stopped" ? "Command" : "Ran"),
      fit: !!said, primary: [],
      secondary: withExit(shown, t.exitCode, [outcome ? "" : facts, refusedWhy(t)].filter(Boolean).join(" · "), outcome || status),
      body: box("term", [{ is: "command", text: ran || "(no command)" }, ...out]),
      open: !!o.held,
    };
  }
  // A command started through Filament's background_command: it runs on past the call, which answers at once.
  if (k === "background") {
    const said = t.card?.said ? String(t.card.said) : "";
    return {
      ...base, tone: "terminal", icon: "terminal",
      kind: said || (running ? "Starting in the background" : status ? "Run in background" : "Started in the background"), fit: !!said,
      primary: [], secondary: [said ? "in the background" : "", subj || ""].filter(Boolean).join(" · "),
      body: box("term", [{ is: "command", text: subj || "(no command)" }, ...(t.preview ? [label("Filament's answer"), ...resultParts(t)] : [])]),
    };
  }
  if (k === "ask") {
    const q = line(subj ?? a.question);
    // A coding agent's question carries the person's answer in words once it settles (HarnessV3-ACP AC2-4).
    return {
      ...base, icon: "circleHelp", kind: t.card?.title || (running ? "Asking questions" : "Asked"), primary: [],
      secondary: q ? [{ is: "marks", text: q }] : "",
      body: box("ask", [{ is: "question", text: q || "(no question)", marks: true }, { is: "answer", text: askAnswerWords(t, running) }]),
    };
  }
  if (k === "todo") {
    // A plan call from any vocabulary: the item list with status icons, the card's title over it.
    const items = Array.isArray(a.items) ? a.items : Array.isArray(a.todos) ? a.todos : [];
    return {
      ...base, icon: "listTodo", kind: t.card?.title || (running ? "Planning" : "Planned"),
      primary: [subj || `${items.length} item${items.length === 1 ? "" : "s"}`], secondary: facts,
      body: items.length ? { is: "plan", items: planItems(items), live: !!o.live } : undefined,
    };
  }
  // A plan an agent proposed for the person to accept (HarnessV3-ACP AC2-4): its name; opened, its overview, the plan
  // itself and its to-dos, as its question carried them, then the person's answer.
  if (k === "proposal") {
    const p = t.form?.plan || null;
    const said = planBody(p);
    const todos = Array.isArray(p?.todos) ? p.todos : [];
    return {
      ...base,
      // Its line says the person's answer; a plan sent back (Claude's, its call declined) failed nothing, so no chip says
      // it again as a denial (HarnessV3-ACP AC3-3).
      status: t.state === "declined" && t.answer ? undefined : status,
      icon: "listTodo", kind: t.card?.title || "Propose a plan",
      primary: subj ? [line(subj)] : [], secondary: t.answer ? line(t.answer) : facts,
      body: p || t.answer
        ? box("sub", [
            p?.overview ? { is: "words", text: String(p.overview) } : null,
            said.trim() ? { is: "markdown", text: said } : null,
            todos.length ? { is: "plan", items: planItems(todos), live: false } : null,
            { is: "answer", text: String(t.answer || (running ? "Waiting for your answer" : "No answer recorded")) },
          ])
        : undefined,
    };
  }
  if (k === "web") {
    const shots = picturesOf(t);
    return {
      ...base, icon: "globe", kind: t.card?.title || (running ? "Fetching" : "Fetched"),
      primary: subj ? [line(subj)] : [], secondary: facts,
      body: shots && t.state !== "failed" ? picturesBox(t, shots) : shots || t.preview ? box("term", [shots, ...(t.preview ? resultParts(t) : [])]) : undefined,
      open: pictured(t),
    };
  }
  // The agent's own stop of a sub-agent (`SUBAGENT_STOP`): no launch and no follow-up, so no sub-agent's card — whom it
  // stopped, and Filament's answer behind the row. One that stopped nothing is named by what it asked, as a memory
  // call is: its status says how it ended.
  if (k === "subagent" && t.card?.title === SUBAGENT_STOP)
    return { ...base, icon: "bot", kind: running ? "Stopping sub-agent" : status ? SUBAGENT_STOP : "Stopped sub-agent", primary: subj ? [line(subj)] : [], secondary: facts, body: answerBox(t) };
  if (k === "image") return describeImage(t, base, o.there);
  // A visual (HarnessV4_Visuals_Plan §5): one line each in the work, the picture itself right after its round's box
  // (timeline `placeCards`). A drawing refused says why on its line (VC-50); the guide names the kinds it was read for.
  if (k === "visual" || k === "visual-guide") {
    const guide = k === "visual-guide";
    return {
      ...base,
      icon: guide ? "notepadText" : "palette",
      kind: guide ? (running ? "Reading the visual guide" : "Read the visual guide") : running ? "Drawing" : t.state === "failed" ? "Not drawn" : "Drew",
      primary: subj ? [line(subj)] : [],
      secondary: (t.state === "failed" && t.preview ? line(String(t.preview)) : "") || facts,
    };
  }
  if (name === "delegate_read" || name === "task") {
    const brief = line(subj ?? a.brief ?? "");
    return { ...base, icon: "bot", kind: "SubAgent", primary: brief ? [brief] : [], secondary: facts, body: box("sub", [label("Prompt"), { is: "words", text: brief || "(no prompt recorded)" }]), open: running };
  }
  // The loop's own pause for its background sub-agents (HarnessV3-Responsiveness R5): it ends when a report lands,
  // a message arrives or the time is up, so while it runs the most it will wait is what it says.
  if (bare === "wait") {
    const limit = Number(a.seconds) > 0 ? `up to ${Math.round(Number(a.seconds))} s` : "";
    return { ...base, icon: "timer", kind: running ? "Waiting for agents" : "Waited for agents", primary: [], secondary: running ? limit : callTook(t.ms) };
  }
  // The agent opens its sealed envelopes (HarnessV4_Envelopes_Plan EN5) — Filament's own tool, or a coding agent's call of
  // it over Filament's MCP server.
  if (name === "envelope" || name.endsWith("__envelope")) return { ...base, ...envelopeRow(t, a, facts) };
  // The task graph's call (HarnessV4_TaskGraphEasy_Plan E40, TG3) — Filament's own tool, or a coding agent's call of it
  // over Filament's MCP server: what it did and to which tasks, in words; opened, those tasks and Filament's answer.
  if (k === "tasks" || /^(mcp__filament__)?tasks$/.test(name)) return { ...base, ...tasksRow(t, a, facts) };
  if (/^(mcp__filament__)?thread$/.test(name)) return { ...base, ...describeThread(t, a, facts) };
  const made = spaceCall(t) ? proposedOf(t) : null;
  if (made) return { ...base, ...describeProposal(t, made, facts) };
  const shown = line(typeof t.args === "string" ? t.args : JSON.stringify(a));
  // Claude desktop's own artifacts, in a chat imported from Claude Code (HarnessV4_Artifacts_Plan AFC-150..AFC-153):
  // kept on claude.ai, never here. The row names the call and links the page there; opened, exactly what arrived.
  if (k === "claude-artifact") {
    const link = claudeArtifactLink(t);
    const said = subj && subj !== link ? line(subj) : "";
    return {
      ...base, icon: "appWindow", kind: t.card?.title || "Artifact on claude.ai",
      primary: [...(said ? [/** @type {RowWords} */ ({ is: "said", text: said })] : []), ...(link ? [/** @type {RowWords} */ ({ is: "link", url: link })] : [])],
      secondary: facts, body: arrivedBox(t, shown),
    };
  }
  // The generic card: the tool's own name (or the card's title), the subject it names, its arguments where they say
  // more, and a details body of exactly what arrived (the parameters, the result), collapsible, never a guess. A card
  // whose title is all it says (an agent's own title for a call it names no tool for) is cut short like a sentence.
  const title = t.card?.title || t.name || "tool";
  const said = subj && subj !== title ? line(subj) : "";
  // One named by its tool alone reads as words, with its server and what it was given.
  const plain = namedByTool(t) ? toolWords(title) : null;
  // A call its agent named no tool for (agent-run.js `nameOf`) says what it was given beside the agent's title too.
  const more = [plain?.server, !said && (plain || name === "tool" || name === "other") ? inputWords(t) : ""].filter(Boolean).join(" · ");
  // Each question its MCP server asked in the middle of the call (s6 g-asks) and its request that the chat's model write
  // for it (g-sampling), or the secret the agent asked for (t-secret-card), in the order asked, and the person's answer
  // to each — never a secret they typed: answered in the dock while it waits, kept on the call's card above what arrived.
  const asks = (Array.isArray(t.asked) ? t.asked : t.form ? [{ form: t.form, answer: t.answer }] : []).filter((/** @type {any} */ x) => ASKED_ON_CALL.has(x.form?.from));
  const asked = asks.map((/** @type {any} */ x) => box("ask", [
    { is: "question", text: String(x.form.title || x.form.questions?.[0]?.prompt || x.form.link?.url || "A question"), marks: false },
    { is: "answer", text: String(x.answer || (running ? "Waiting for your answer" : "No answer recorded")) },
  ]));
  const arrived = arrivedBox(t, shown);
  return {
    ...base, icon: "wrench", kind: plain ? plain.tool : title, fit: !said, primary: said ? [said] : [], secondary: more,
    body: asked.length ? box("stack", [box("stack", asked), arrived]) : arrived, open: pictured(t),
  };
}

/**
 * An image the agent made (Cursor's generateImage, Codex's image_generation): what it was asked to draw and, once it is
 * saved, its file. One made on another machine (`there`) is that machine's file: said so, none of this one's read for it.
 * @param {any} t @param {ReturnType<typeof rowBase>} base @param {{ name: string } | null} [there] @returns {CallRow}
 */
function describeImage(t, base, there = null) {
  const file = typeof t.file === "string" ? t.file : "";
  const asked = line(t.card?.subject ?? argsOf(t).description ?? "");
  return {
    ...base, icon: "image",
    kind: base.running ? "Generating an image" : t.state === "failed" ? "Image failed" : "Generated an image",
    primary: file ? [{ is: "file", path: file }] : asked ? [asked] : [],
    secondary: [file ? asked : "", factsOf(t)].filter(Boolean).join(" · "),
    body: file ? box("image", [{ is: "image", path: file, alt: asked || file, away: there ? `Not shown: the picture is on ${there.name}, where its chat shows it.` : "" }]) : undefined,
    open: !!file,
  };
}

/**
 * The envelopes a call opened (HarnessV4_Envelopes_Plan EN5): how many it asked for, and what it read, whole, behind the
 * row; or the letter it wrote. @param {any} t @param {any} a @param {string} facts
 */
function envelopeRow(t, a, facts) {
  const running = t.state === "running";
  const read = answerBox(t, "What it read");
  // A picture another agent drew, opened by its name (HarnessV4_DesignPass_Plan UX1).
  if (typeof a.picture === "string" && a.picture.trim())
    return { icon: "mailOpen", kind: running ? "Opening a picture" : "Opened a picture", primary: [a.picture.trim()], secondary: facts, body: read };
  // A letter to another chat, to a sub-agent of the chat's or from one to the agent that launched it (`lead`), or a
  // reply to one (app/letters.js): its subject or the letter it answers, and Filament's answer behind the row — where
  // it went, or why it was not sent.
  const answering = a.answer != null && String(a.answer).trim() !== "";
  if (answering || (a.to != null && String(a.to).trim() !== "")) {
    const said = String(t.preview || "");
    const kind = said.startsWith("Not sent") ? "Letter not sent" : answering ? (running ? "Replying to a letter" : "Replied to a letter") : running ? "Writing a letter" : "Wrote a letter";
    const primary = answering ? [String(a.answer).trim()] : [String(a.subject || "").trim() || String(a.to).trim()];
    // To whom, as Filament's answer names the chat — its title, quotes and all, up to the id after it — or the lead,
    // else its id.
    const named = /\bto the chat "(.*)" \([A-Za-z0-9_-]{1,64}\)/.exec(said)?.[1];
    const target = String(a.to ?? "").trim();
    const lead = /^Sent: letter \S+ to your team's lead\./.test(said) ? "to its team's lead" : "to the main agent";
    const to = named ? `to “${named}”` : answering ? "" : target.toLowerCase() === "lead" ? lead : /^sa_[0-9a-f]+$/i.test(target) ? `to sub-agent ${target}` : `to chat ${target}`;
    return { icon: "mail", kind, primary, secondary: to || facts, body: answerBox(t) };
  }
  const n = Math.floor(Number(a.count) || 1);
  return { icon: "mailOpen", kind: running ? "Opening envelopes" : "Opened envelopes", primary: [a.all === true ? "every one still sealed" : n > 1 ? `the ${n} oldest` : "the oldest"], secondary: facts, body: read };
}

/** The chat's move to another machine as its agent offered it by the same tool, where it goes on by the card under the reply; else why it was not. @param {any} t @param {any} a @param {string} facts */
function moveOfferRow(t, a, facts) {
  const said = String(t.preview || "");
  const why = said.replace(/^Error: /, "").replace(/^Not offered: /, "");
  const refused = t.state === "failed" || why !== said;
  const m = /goes on on (.+?)(?:, on the new branch (\S+))?, with a copy of its project\./.exec(said);
  return {
    icon: "laptop", kind: refused ? "Move not offered" : t.state === "running" ? "Offering a move" : "Offered a move",
    primary: [`to ${m?.[1] || String(a.machine || "").trim() || "another machine"}`],
    secondary: refused ? line(why) || facts : m?.[2] ? `new branch ${m[2]}` : facts,
    body: answerBox(t),
  };
}

/** The machines its agent asked about by the same tool before it starts a thread on one: what each must run, where the call named it; else why it heard nothing. @param {any} t @param {any} a @param {string} facts */
function askedMachinesRow(t, a, facts) {
  const named = (/** @type {unknown} */ v) => line(String(v ?? "").trim());
  const wants = [named(a.model), named(a.provider) && `at ${named(a.provider)}`, named(a.effort) && `${named(a.effort)} effort`].filter(Boolean).join(" · ");
  const failed = t.state === "failed";
  return {
    icon: "laptop", kind: failed ? "Machines not asked" : t.state === "running" ? "Asking your machines" : "Asked your machines",
    primary: [named(a.machine) || "which answer now"],
    secondary: failed ? line(String(t.preview || "").replace(/^Error: /, "")) || facts : wants || facts,
    body: answerBox(t),
  };
}

/**
 * A thread the agent started (core/threads.js) — Filament's own tool, or a coding agent's call of it over Filament's MCP
 * server: the thread by its title, which opens it, the model it runs on and where; a refusal says why on its line;
 * opened, Filament's answer whole, and the brief it was given where the call came whole.
 * @param {any} t @param {any} a @param {string} facts
 * @returns {Pick<CallRow, "icon" | "kind" | "primary" | "secondary" | "body">}
 */
export function describeThread(t, a, facts) {
  const said = String(t.preview || "");
  const action = String(a.action || "").trim().toLowerCase();
  if (action === "move") return moveOfferRow(t, a, facts);
  if (action === "machines") return askedMachinesRow(t, a, facts);
  // Its head, as thread-tool.js `startedWords` says it: the title, its chat, the orchestrator it runs as where one leads
  // it, by its name and then its tag, which holds no space (its name may say anything), the model and how hard it thinks;
  // then where it works (`threadWhere`).
  const m = /^Started the thread "(.*)" \(([A-Za-z0-9_-]{1,64})\)(?: as (.+?) \(@[a-z0-9][a-z0-9._:-]*\))? on (\S+)(?: at (\S+) effort)?(.*): it reads your brief now\./.exec(said);
  // Where words this page does not read leave the row its link and model, and no where.
  const at = m ? threadWhere(m[6]) : null;
  // A refusal as the loop hands it back ("Error: Not started: …") or as the tool says it.
  const why = said.replace(/^Error: /, "").replace(/^Not started: /, "");
  const refused = t.state === "failed" || why !== said;
  const title = m?.[1] || String(a.title || "").trim() || (t.card?.kind === "thread" ? String(t.card.subject || "") : "") || (typeof t.args === "string" ? line(t.args) : "");
  const leaf = at?.folder ? at.folder.split(/[\\/]/).filter(Boolean).pop() || at.folder : "";
  // On a branch of its own, the branch says where: its worktree's folder is the repository's name and the branch again.
  // On another machine, the machine first.
  const where = m ? [m[3] ? `as ${m[3]}` : "", m[4], m[5] ? `${m[5]} effort` : "", at?.machine ? `on ${at.machine}` : "", at?.branch && !at.machine ? `on ${at.branch}` : leaf ? `in ${leaf}${at?.made ? ", a new project" : ""}` : ""].filter(Boolean).join(" · ") : "";
  const brief = typeof a.brief === "string" && a.brief.trim() ? a.brief.trim() : "";
  return {
    icon: "messagesSquare", kind: refused ? "Thread not started" : t.state === "running" ? "Starting a thread" : "Started a thread",
    primary: m ? [{ is: "chat", id: m[2], title: title || "the thread" }] : title ? [title] : [],
    secondary: refused ? line(why) || facts : where || facts,
    body: said || brief
      ? box("term", [
          ...(brief ? [label("Its brief"), /** @type {RowBlock} */ ({ is: "words", text: brief })] : []),
          ...(said ? [label("Filament's answer"), ...resultParts(t)] : []),
        ])
      : undefined,
  };
}

/**
 * A routine or a watcher the agent proposed or changed with Filament's space tool (`proposedOf`): what the call did, its
 * name, and Filament's answer behind the row. The card that switches it on stands under the row.
 * @param {any} t @param {import("./tool-calls.js").Proposed} made @param {string} facts
 * @returns {Pick<CallRow, "icon" | "kind" | "primary" | "secondary" | "body">}
 */
function describeProposal(t, made, facts) {
  const title = t.card?.subject != null ? String(t.card.subject).trim() : "";
  return {
    icon: made.watcher ? "eye" : "clock3",
    kind: `${made.change ? "Changed" : "Proposed"} ${made.watcher ? "a watcher" : "a routine"}`,
    primary: title ? [line(title)] : [],
    secondary: facts,
    body: answerBox(t),
  };
}

/**
 * The task graph's call as a row of words (HarnessV4_TaskGraphEasy_Plan E40, TG3): the server's card says what it did
 * and to which tasks (core/tool-vocab.js); where the call came whole — a coding agent's — the tasks it names, a line
 * each; then Filament's answer. Never its arguments as they came: the Plan tab draws the graph itself.
 * @param {any} t @param {any} a  the call's arguments: an object where it came whole, else the loop's line
 * @param {string} facts
 */
function tasksRow(t, a, facts) {
  const title = t.card?.kind === "tasks" ? t.card.title : "Task graph";
  const subj = t.card?.kind === "tasks" ? String(t.card.subject || "") : typeof t.args === "string" ? line(t.args) : "";
  let list = a && typeof a === "object" ? a.tasks : null;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list);
    } catch {
      list = null;
    }
  }
  const tasks = (Array.isArray(list) ? list : list && typeof list === "object" ? [list] : []).filter((x) => x && typeof x === "object");
  /** One task's line: its id and name, then what else the call says of it. @param {any} x */
  const taskLine = (x) => {
    const given = x.needs ?? x.depends_on ?? x.dependencies ?? x.deps ?? x.after ?? x.blocked_by;
    const needs = Array.isArray(given) ? given : typeof given === "string" ? [given] : [];
    const writes = Array.isArray(x.writes) ? x.writes : [];
    const check = Array.isArray(x.check) ? x.check : [];
    const more = [x.by && x.by !== "you" ? `by ${x.by}` : "", needs.length ? `needs ${needs.join(", ")}` : "", writes.length ? `writes ${writes.join(", ")}` : "", check.length ? `check ${check.join("; ")}` : "", x.acceptance ? `done when ${x.acceptance}` : ""].filter(Boolean);
    return { id: String(x.id ?? "?"), text: `${x.name ?? x.title ?? ""}${more.length ? ` — ${more.join(" · ")}` : ""}` };
  };
  return {
    icon: "network", kind: title, primary: subj ? [line(subj)] : [], secondary: facts,
    body: tasks.length || t.preview
      ? box("term", [
          ...(tasks.length ? [label(tasks.length === 1 ? "The task" : `The ${tasks.length} tasks`), /** @type {RowBlock} */ ({ is: "tasks", list: tasks.map(taskLine) })] : []),
          ...(t.preview ? [label("Filament's answer"), ...resultParts(t)] : []),
        ])
      : undefined,
  };
}

/**
 * A sub-agent's row (the `agent` tool, or another vocabulary's Task): the task in a few words, while it runs the
 * call it is making now, once over its tool uses, tokens and time. `t.sub` is what the run's `subagent-*` events said
 * (alignEvents); an archived call without them says its task alone. A background launch's call returns at once while the
 * sub-agent works on, so the row runs as long as the sub-agent does — and where its turn stopped hearing of it (it
 * paused, or ended first), its end is the session's list's (`endFromList`, HarnessV4_Tasks U1); one Filament holds no
 * longer takes its end from its own run's log (`gone`), and says so where that is gone too; one whose launching call
 * was cut with its run was cut with it. A saved agent the main agent asked is the same row as one that ships.
 *
 * `end`: its end as the session's list says it. `waits`: what it waits for before it begins (`waitsFor`). `run`: the
 * run of its turn. Answered with the row: `thread`, the thread its press opens, "" for none; and `naming`, where the
 * call it makes now is named only once it has run a moment (labels.js CALL_NAMED_AFTER_MS) — till then the line keeps
 * its count, so a quick call never swaps its words in and out —, that call, the line that names it, and in how long.
 * @param {any} t @param {RowOptions & { end?: any, waits?: string, run?: string | null }} [o]
 * @returns {CallRow & { thread: string, naming: { id: string, words: string, ms: number } | null }}
 */
export function describeAgent(t, o = {}) {
  const base = rowBase(t, o);
  const end = o.end || null;
  const waits = o.waits || "";
  const s = end ? { ...t.sub, ...end } : t.sub || null;
  const unsaid = s?.state === "stopped" ? /** @type {Record<string, { word: string, title: string }>} */ (SUBAGENT_UNTOLD)[s.status === "forgotten" && t.state === "cut" ? "cut" : s.status] || null : null;
  // Its own run's log could not be read (not: is gone): the card says why it knows no more.
  const untold = unsaid === SUBAGENT_UNTOLD.forgotten && s.unread ? { word: unsaid.word, title: `${unsaid.title}: reading it failed (${s.unread})` } : unsaid;
  const running = !end && (t.state === "running" || s?.state === "running");
  const calls = s ? s.order.map((/** @type {string} */ id) => s.tools.get(id)).filter(Boolean) : [];
  // An ended turn's read leaves its calls apart (labels.js `apart`): counted as its run counted them.
  const count = s?.apart ? Number(s.apart.calls) || 0 : calls.length;
  const task = line(t.card?.subject ?? s?.description ?? argsOf(t).brief ?? "");
  const now = running ? [...calls].reverse().find((c) => c.state === "running") : null;
  const uses = count ? `${count} tool use${count === 1 ? "" : "s"}` : "";
  // Its own plan (a coding agent's sub-agent, HarnessV3-ACP AC3-4): how far it is while it runs.
  const plan = Array.isArray(s?.plan) ? s.plan : [];
  const steps = plan.length ? `${plan.filter((/** @type {any} */ p) => p?.status === "done").length} of ${plan.length} done` : "";
  const namedIn = now && !s?.asking ? callNamedIn(now) : 0;
  /** Its line while it runs, the call named or not: a question to its lead, or its plan, an older Filament's record's alone (lib/labels.js). @param {boolean} named */
  const runningWords = (named) =>
    [s?.asking ? (s.asking.to === "lead" ? (s.asking.plan ? "Sent its lead its plan" : "Asks its lead") : "Asks you") : waits ? waits : now && named ? line(now.card?.said || `${now.card?.title || now.name} ${now.card?.subject ?? ""}`) : uses || "Starting", steps, s?.background ? "in the background" : ""].filter(Boolean).join(" · ");
  const ended = s && s.state === "failed" ? /** @type {Record<string, string>} */ (SUBAGENT_ENDED)[s.status] || "Failed" : null;
  return {
    ...base,
    running,
    icon: "bot",
    kind: s?.card?.name || "Agent",
    primary: task ? [task] : [],
    secondary: running
      ? runningWords(!namedIn)
      : [uses, s?.tokens ? `${fmt.n(s.tokens)} tokens` : "", callTook(s?.ms ?? t.ms)].filter(Boolean).join(" · "),
    // A stopped sub-agent reads a soft Stopped, like the command a stop cut — never a red word beside the parent's.
    status: ended ? { word: ended, title: s?.error || `the agent ended ${s?.status}` } : s?.state === "stopped" ? { ...(untold || { word: "Stopped", title: "stopped — what it finished is its report" }), soft: true } : base.status,
    // Filament's own agent opens the conversation Filament holds; a coding agent's own has none there, and opens its
    // thread as this turn's run tells it (HarnessV4_Tasks E15 step 5, AG-153).
    thread: s?.agentId ? String(s.agentId) : s && o.run ? guestId(o.run, String(t.id)) : "",
    naming: running && now && namedIn ? { id: String(now.id), words: runningWords(true), ms: namedIn } : null,
  };
}

/** Each family's group, as its row names it. @type {Record<string, { icon: string, kind: string }>} */
const GROUPS = { terminal: { icon: "terminal", kind: "Terminal" }, changes: { icon: "pencil", kind: "Changes" } };

/**
 * A group's row (tool-groups.js `groupRuns`): what its calls did, and what they were of. A work run's is its sentence.
 * @param {any[]} run  its calls @param {string} family
 * @returns {Pick<CallRow, "icon" | "kind" | "tone" | "fit" | "primary" | "secondary" | "status">}
 */
export function describeGroup(run, family) {
  const work = family === "work";
  const failed = run.filter((x) => displayState(x) === "failed").length;
  const { icon, kind } = work ? { icon: "layers", kind: workSentence(run) } : GROUPS[family] || { icon: "search", kind: "Explore" };
  return {
    icon, kind,
    fit: work,
    tone: family || "explore",
    primary: work ? [] : [groupSummary(run, family)],
    secondary: groupNames(run),
    status: failed ? { word: `${failed} failed`, title: "a call inside the group failed" } : undefined,
  };
}

/** How many more calls a group's line holds besides the one it names while that one runs. @param {number} more */
export const heldWords = (more) => ({ word: `+${more}`, title: `This row holds ${more} more call${more === 1 ? "" : "s"} besides the one that runs: open it for each` });
