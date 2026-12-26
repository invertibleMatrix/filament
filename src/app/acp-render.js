// @ts-check
// What an agent's turn says in text: a line diff and its patch, the words for a call that did not run and for how a turn
// ended, the agent's thoughts woven into a reply that keeps one text block, and a turn's calls as its record keeps them.
// Nothing here touches the network.

// One tidy line per tool call for the request's record. Agents put the whole shell command into a tool's title: a
// shell-like one becomes one short code span, and everything stays on a single line.
export function formatToolLine(title, kind = "") {
  let t = String(title || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  const quoted = /^`[^`]*`$/.test(t);
  if (quoted) t = t.slice(1, -1).trim();
  const shellish =
    quoted ||
    kind === "execute" ||
    /[;|&$<>{}]/.test(t) ||
    /^(cd|ls|cat|grep|rg|curl|npm|npx|node|python|git|powershell|pwsh|bash|sh|dir|type|echo|for|while|if) /.test(
      t,
    );
  const max = shellish ? 90 : 140;
  if (t.length > max) t = t.slice(0, max - 1).trimEnd() + "…";
  const code = "`" + t.replace(/`/g, "'") + "`";
  if (shellish) return `⚙ run ${code}`;
  return /[`$*_~<>|]/.test(t) ? `⚙ ${code}` : `⚙ ${t}`;
}

const MAX_DIFF_INPUT_LINES = 4000; // above this a line diff is not attempted, only counts

// ---------------------------------------------------------------------------------------------------
// Line diff (Myers-style shortest edit script via LCS on lines; files are small enough for O(n·m) with a cap)
// ---------------------------------------------------------------------------------------------------
export function lineDiff(oldText, newText) {
  const a = String(oldText ?? "").split(/\r?\n/),
    b = String(newText ?? "").split(/\r?\n/);
  if (a.length === 1 && a[0] === "" && oldText == null) a.length = 0; // a new file has no old lines
  // Symmetrically, a deleted file has no new lines. Without this `String(null ?? "").split()` leaves one empty line
  // in `b`, so a deletion counted a phantom added line — invisible before because renderDiff returns early for
  // deletions, but wrong the moment anything counts lines instead of rendering them.
  if (b.length === 1 && b[0] === "" && newText == null) b.length = 0;
  // strip common prefix / suffix first: most edits touch a small region of a large file
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length,
    endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA),
    midB = b.slice(start, endB);
  const ops = []; // { t: "=" | "-" | "+", line }
  for (let i = 0; i < start; i++) ops.push({ t: "=", line: a[i] });
  if (midA.length * midB.length > (MAX_DIFF_INPUT_LINES * MAX_DIFF_INPUT_LINES) / 16) {
    // too big for LCS: plain replace
    for (const l of midA) ops.push({ t: "-", line: l });
    for (const l of midB) ops.push({ t: "+", line: l });
  } else {
    const n = midA.length,
      m = midB.length;
    const dp = new Uint32Array((n + 1) * (m + 1));
    const W = m + 1;
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i * W + j] =
          midA[i] === midB[j]
            ? dp[(i + 1) * W + j + 1] + 1
            : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
    let i = 0,
      j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        ops.push({ t: "=", line: midA[i] });
        i++;
        j++;
      } else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) ops.push({ t: "-", line: midA[i++] });
      else ops.push({ t: "+", line: midB[j++] });
    }
    while (i < n) ops.push({ t: "-", line: midA[i++] });
    while (j < m) ops.push({ t: "+", line: midB[j++] });
  }
  for (let i = endA; i < a.length; i++) ops.push({ t: "=", line: a[i] });
  return ops;
}

// A change as a unified patch a diff view parses (the permission card's, HarnessV3-ACP AC3's drive D5): the ops in
// hunks of `context` unchanged lines around each change, joined where they meet, under `--- / +++` heads naming the
// file (`/dev/null` for a new one) and `@@ -a,b +c,d @@` heads with the lines' own numbers. Returns { patch, added,
// removed }; the patch is "" when nothing changes.
export function unifiedPatch(ops, { file, created = false, context = 3 }) {
  let added = 0,
    removed = 0;
  // Where each op stands: the old lines and the new ones before it.
  const at = [];
  let a = 0,
    b = 0;
  for (const op of ops) {
    at.push([a, b]);
    if (op.t === "+") (b++, added++);
    else if (op.t === "-") (a++, removed++);
    else (a++, b++);
  }
  const hunks = [];
  for (let i = 0; i < ops.length; ) {
    if (ops[i].t === "=") {
      i++;
      continue;
    }
    let last = i;
    for (let j = i + 1; j < ops.length && j - last <= 2 * context + 1; j++) if (ops[j].t !== "=") last = j;
    const from = Math.max(0, i - context),
      to = Math.min(ops.length, last + context + 1);
    const rows = ops.slice(from, to);
    const olds = rows.filter((op) => op.t !== "+").length,
      news = rows.filter((op) => op.t !== "-").length;
    const [oa, nb] = at[from];
    hunks.push(`@@ -${olds ? oa + 1 : oa},${olds} +${news ? nb + 1 : nb},${news} @@`, ...rows.map((op) => `${op.t === "=" ? " " : op.t}${op.line}`));
    i = to;
  }
  const patch = hunks.length ? `--- ${created ? "/dev/null" : file}\n+++ ${file}\n${hunks.join("\n")}\n` : "";
  return { patch, added, removed };
}

// A patch cut to what a card shows: its hunks whole while their lines fit `maxLines` and `maxChars` — the first one cut
// itself when it alone is longer, its head counted again — each line past `maxRow` characters cut, and every line as
// `shown` shows it (a redaction). A patch without heads gets them, naming `file`. Returns { patch, omitted }: the lines
// it left out.
export function capPatch(patch, { file, maxLines, maxChars, maxRow, shown = (s) => s }) {
  const lines = String(patch || "").replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const first = lines.findIndex((l) => l.startsWith("@@"));
  if (first < 0) return { patch: "", omitted: 0 };
  const heads = lines.slice(0, first).filter((l) => l.startsWith("--- ") || l.startsWith("+++ "));
  /** @type {{ head: string, rows: string[] }[]} */
  const hunks = [];
  for (const l of lines.slice(first)) {
    if (l.startsWith("@@")) hunks.push({ head: l, rows: [] });
    else if (/^[ +\-]/.test(l) || l === "") /** @type {{ head: string, rows: string[] }} */ (hunks.at(-1)).rows.push(l === "" ? " " : l);
  }
  const row = (l) => {
    const s = shown(l);
    return s.length > maxRow ? `${s.slice(0, maxRow)}…` : s;
  };
  const out = [];
  let rows = 0,
    chars = 0,
    omitted = 0,
    full = false;
  for (const hunk of hunks) {
    const drawn = full ? [] : hunk.rows.map(row);
    let kept = drawn.length;
    const size = (n) => drawn.slice(0, n).reduce((s, l) => s + l.length + 1, 0);
    if (rows + kept > maxLines || chars + size(kept) > maxChars) {
      kept = 0;
      if (!out.length) while (kept < drawn.length && kept < maxLines && size(kept + 1) <= maxChars) kept++;
      full = true;
    }
    omitted += hunk.rows.length - kept;
    if (!kept) continue;
    const head = kept === hunk.rows.length ? hunk.head : cutHead(hunk.head, hunk.rows.slice(0, kept));
    out.push(head, ...drawn.slice(0, kept));
    rows += kept;
    chars += size(kept);
  }
  if (!out.length) return { patch: "", omitted };
  const named = heads.length === 2 ? heads : [`--- ${file}`, `+++ ${file}`];
  return { patch: `${named.join("\n")}\n${out.join("\n")}\n`, omitted };
}

// A hunk's head for the first of its rows alone: its starts kept, its counts those rows'.
function cutHead(head, rows) {
  const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(head);
  if (!m) return head;
  const olds = rows.filter((l) => !l.startsWith("+")).length,
    news = rows.filter((l) => !l.startsWith("-")).length;
  return `@@ -${m[1]},${olds} +${m[2]},${news} @@${m[3]}`;
}

// A title worth announcing. Two conditions, both from the original heuristic: it must not be a generic placeholder
// ("tool call", "terminal"), AND it must actually name a target or have left `pending` — because the first update
// often arrives generic and gains its path a moment later, and announcing "⚙ Read File" then "⚙ Read src/a.js" is
// exactly the noise this mode exists to remove.
// The `status !== "pending"` arm matters: a turn that is cancelled or dies mid-tool never sends a terminal update,
// and without it such a call vanishes from the chat AND from the request record's tool list. Short titles like
// `Read`, `grep` or `TodoWrite` carry no path character at all, so this arm is the only thing that announces them.
// The run's cards wait for the same moment (app/agent-run.js), so a call is drawn when the text would announce it.
export function announceable(title, kind, status) {
  const t = String(title || "").trim();
  if (!t) return false;
  if (/^(mcp|tool|terminal|shell|read file|edit file|write file|search|command)s?((\s|:)\s*(tool|call))?$/i.test(t))
    return false;
  return status !== "pending" || /[\\/.:`]/.test(t) || (t.includes(" ") && kind === "execute");
}

/**
 * A call its permission's answer kept from running (an agent event's `notRun`), as the archive answers it: the person
 * declined it, something refused it (`why`: a rule, the switch, the policy), or the turn stopped while it was asked —
 * the loop's words for a call a stop came before, which the page reads as Stopped.
 * @param {string} how @param {string} why
 */
export const notRunWords = (how, why) =>
  how === "declined"
    ? "Not run: the developer declined it."
    : how === "stopped"
      ? "Not run: the developer stopped the turn before it ran."
      : `Not run: ${why || "the permission policy"} refused it.`;

// A sentence for stop reasons that are not a normal end of turn. A refusal's says what follows it: the bridge lets the
// agent's session go at the chat's next turn (it holds what was refused), and a harness chat's history leaves the
// refused turn out (`modelTurnsOf`); an outside client's next session starts from what the client sends.
export function describeStopReason(reason, agentName, { harness = false } = {}) {
  switch (reason) {
    case "refusal":
      return harness
        ? `${agentName} refused this request. Filament leaves this turn out of the chat's history, and your next message starts a new ${agentName} session without it.`
        : `${agentName} refused this request. Your next message starts a new ${agentName} session; rephrase or ask something else.`;
    case "cancelled":
      return `${agentName}'s turn was cancelled before it finished.`;
    case "max_tokens":
      return `${agentName} hit its output limit for one turn; say "continue" to let it go on.`;
    case "max_turn_requests":
      return `${agentName} reached its limit of model calls for one turn; say "continue" to let it go on.`;
    default:
      return null;
  }
}
/**
 * The sentence for a turn its agent ended at a call kept from running, as a cancel of its own (Grok Build's, the bridge's
 * `keptEnd`): it ended there, at the no it was told, a refusal, or a question nobody answered — not cancelled.
 * @param {"declined" | "refused" | "stopped"} how @param {string} agentName
 */
export function describeKeptEnd(how, agentName) {
  if (how === "declined") return `${agentName} ended its turn at the call it was told no to.`;
  if (how === "refused") return `${agentName} ended its turn at a call that was refused.`;
  return `${agentName} ended its turn at a call whose question nobody answered.`;
}
// The chat API's own vocabulary for the same reasons.
export function mapStopReason(reason, format) {
  const anth = {
    refusal: "refusal",
    max_tokens: "max_tokens",
    end_turn: "end_turn",
    cancelled: "end_turn",
    max_turn_requests: "end_turn",
  };
  const oai = {
    refusal: "content_filter",
    max_tokens: "length",
    end_turn: "stop",
    cancelled: "stop",
    max_turn_requests: "stop",
  };
  return (format === "anthropic" ? anth : oai)[reason] || (format === "anthropic" ? "end_turn" : "stop");
}

/**
 * A turn's tool calls as its request record keeps them: a line for each (`lines`, the record's `acp.tools`) and how many
 * there were, failed and went through Filament's own toolset (`summary`, its `acp.toolStats`). Counted by the call's id,
 * so the twenty updates one call sends are one call. The run's cards draw the calls; a client that draws none gets the
 * agent's words alone.
 */
export class TurnCalls {
  #noId = 0;
  /** @type {Map<string, { title: string, kind: string, status: string, parent: string | null, failed: boolean, routed: boolean }>} */
  #calls = new Map();
  #failures = 0;
  /** One of the agent's events: a tool call's, else nothing. @param {any} ev */
  note(ev) {
    if (ev.type !== "tool") return;
    // An event with no id cannot be told from another's, but it still happened: it is counted under a key of its own.
    const key = ev.id || `#noid-${++this.#noId}`;
    let call = this.#calls.get(key);
    if (!call) this.#calls.set(key, (call = { title: "", kind: "", status: "pending", parent: null, failed: false, routed: false }));
    if (ev.title) call.title = ev.title;
    if (ev.kind) call.kind = ev.kind;
    if (ev.status) call.status = ev.status;
    call.parent ??= ev.parentToolCallId || null;
    // A later update may be the first to say what the call was: its title can arrive generic, and the bridge may know
    // that it was Filament's own only once it resolves.
    if (ev.routed) call.routed = true;
    if (/^`?mcp__[a-z0-9_-]+__/i.test(call.title) && ev.rawInput && typeof ev.rawInput === "object") {
      const ri = ev.rawInput;
      const t = ri.file_path || ri.command || ri.pattern || ri.path || ri.query || "";
      call.title = `${call.title.replace(/^`?mcp__[a-z0-9_-]+__/i, "").replace(/`$/, "")}${t ? " " + String(t).slice(0, 160) : ""}`;
    }
    if (ev.status === "failed" && !call.failed) {
      call.failed = true;
      this.#failures++;
    }
  }
  /** A line for each call whose title says something, in their order. @returns {string[]} */
  get lines() {
    const out = [];
    for (const call of this.#calls.values()) {
      const line = announceable(call.title, call.kind, call.status) ? formatToolLine(call.title, call.kind) : null;
      // The title is the agent's, and the record is kept and read again.
      if (line) out.push(sanitizeUnicodeTags(`${call.parent ? "  ↳ " : ""}${line}`));
    }
    return out;
  }
  /** How many calls there were, failed and went through Filament's own toolset (`routed`). */
  get summary() {
    const all = [...this.#calls.values()];
    return { calls: all.length, failures: this.#failures, routed: all.filter((x) => x.routed).length };
  }
}

// Unicode TAG characters (the U+E0000–U+E007F block) are invisible, carry no meaning for a human, and some agents
// emit them as watermarking or hidden-channel markers. We strip them from all text at the edge:
// they would otherwise land in the client's transcript, be re-sent to the
// next model forever, and poison the archive's byte-exact copy of what the agent said.
//
// Deliberately NOT stripped, because each has a legitimate use and removing it would silently corrupt real text:
//   • U+E0100–U+E01EF (Variation Selectors Supplement) — these select CJK ideographic variants, so stripping them
//     changes which glyph a Han character renders as. They are a separate Unicode block from Tags.
//   • U+FE00–U+FE0F (Variation Selectors) — emoji presentation selectors; removing them changes how emoji render.
//   • U+FEFF — a leading byte-order mark is legitimate, and a mid-string one is harmless enough that guessing is
//     worse than leaving it.
//   • ZWJ sequences, combining marks — all meaningful.
const UNICODE_TAGS_RE = /[\u{E0000}-\u{E007F}]/gu;
export function sanitizeUnicodeTags(text) {
  const s = String(text ?? "");
  if (!s) return s;
  // Cheap guard first, and it returns the SAME string object when there is nothing to do: this runs on every chunk
  // of every agent reply, and an unconditional `.replace` would allocate a fresh string for each one.
  if (!/[\u{E0000}-\u{E007F}]/u.test(s)) return s;
  return s.replace(UNICODE_TAGS_RE, "");
}

// Thoughts woven into the reply text, in the order they happened, as quoted paragraphs:
//
//   > 💭 The tests mock the clock, so the retry timer never fires…
//   > I should check the fake timer setup first.
//
// Used when the wire format cannot carry a second thinking block after text has begun: OpenAI-style parsers keep ONE
// reasoning part and ONE text part per reply (the AI SDK's OpenAI-compatible parser hard-codes `reasoning-0` and
// `txt-0`), so a `reasoning_content` chunk that arrives after the text has started is painted under all the text
// or merged into the block at the top. This class only produces text; the caller appends it to the reply.
export class ThoughtInliner {
  constructor() {
    this.open = false;
    this.fresh = false;
    this.pending = "";
  }
  // Text to append for one thought chunk. `tail` is the reply text so far; it decides the blank line before the quote.
  thought(chunk, tail = "") {
    let out = "";
    if (!this.open) {
      this.open = true;
      this.fresh = true;
      this.pending = "";
      out += paragraphGap(tail) + "> 💭 ";
    }
    let t = this.pending + String(chunk ?? "");
    this.pending = "";
    if (this.fresh) {
      t = t.replace(/^\s+/, "");
      if (!t) return out;
      this.fresh = false;
    }
    // Trailing whitespace waits for the next chunk (and is dropped at close), so a thought never ends on an empty "> ".
    const m = /\s+$/.exec(t);
    if (m) {
      this.pending = m[0];
      t = t.slice(0, t.length - m[0].length);
    }
    return out + t.replace(/\r?\n/g, "\n> ");
  }
  // Text that ends an open quote before other output follows: a blank line, so the next paragraph is not quoted.
  close(tail = "") {
    if (!this.open) return "";
    this.open = false;
    this.fresh = false;
    this.pending = "";
    return paragraphGap(tail);
  }
}
function paragraphGap(tail) {
  return !tail || tail.endsWith("\n\n") ? "" : tail.endsWith("\n") ? "\n" : "\n\n";
}
