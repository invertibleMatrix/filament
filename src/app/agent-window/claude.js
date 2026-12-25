// @ts-check
// Claude Code's window, from the session file it writes. Beside its transcript the file holds each request it sent:
// `api-request-shape`, the system prompt and the tools; `api-request-blob`, each message once, by its hash; and
// `api-request`, which names the messages of one request — those it kept of an earlier one (`base`, `keep`) and the
// ones after them (`tail`). A message its transcript holds already has no line of its own: it is the transcript's
// lines, joined (`joined`). So the window is read as it was sent, not guessed at. The format is Claude Code's own and may
// change: a line this does not know is passed over, and with no request read the answer is none (index.js).
import { textPieces, toolPieces, toolWords, cutOf, firstWords } from "./pieces.js";
import { sha256 } from "../../core/hash.js";
import { estimateTokens } from "../../core/tokens.js";
/** @typedef {import("./pieces.js").Piece} Piece */

/**
 * One stretch between two compactions of the agent's: when it began and by whose word, what the agent held before and
 * after, the pieces of the first request after it with what the agent counted of it, and Filament's since.
 * @typedef {{ at: number, trigger: string, before: number, after: number, counted?: number, first: Piece[], filament: Piece[] }} Stretch
 */

const REQUEST = '{"type":"api-request",';
const SHAPE = '{"type":"api-request-shape",';
const BLOB = '{"type":"api-request-blob",';
/** A transcript's line of the person's side or the agent's, by its head: its message comes after it. */
const SAID = /"type":"(?:user|assistant)"|"message":\{/;
const CUT = '"subtype":"compact_boundary"';
/** Where a compaction's own line ends its search: it is short, and the words of a chat may name it. */
const CUT_MAX = 16_000;
/** The requests of the chat itself: not those of a sub-agent of the agent's own, nor of its side work. */
const OF_CHAT = /^(?:sdk|cli|repl_main_thread|main)/;
const SUMMARY = "This session is being continued from a previous conversation";
/** A picture's tokens, about: Claude counts a picture by its size, capped near this. */
const PICTURE = 1500;

/** A message as Claude Code hashes it: every object's names in order. @param {any} v @returns {any} */
const ordered = (v) => (Array.isArray(v) ? v.map(ordered) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordered(v[k])])) : v);
/** Words that may be Filament's, seen without reading the line. */
const MAY_BE_OURS = /\[Filament: |<filament-| hook additional context: |Filament's (?:context|message|note)/;
/** @param {any} t */
const ms = (t) => Date.parse(String(t || "")) || 0;
/** A message's parts, its words alone as one. @param {any} m @returns {any[]} */
const partsOf = (m) => (typeof m?.content === "string" ? [{ type: "text", text: m.content }] : Array.isArray(m?.content) ? m.content : []);
/** A tool result's words. @param {any} b */
const resultText = (b) => (typeof b.content === "string" ? b.content : (Array.isArray(b.content) ? b.content : []).map((/** @type {any} */ x) => (typeof x?.text === "string" ? x.text : "")).join("\n"));

/** What a reminder of Claude Code's own is, and whose files it carries. @param {string} text @returns {{ part: import("./pieces.js").Part, label: string }} */
function reminder(text) {
  if (/# claudeMd|Contents of [^\n]+\.md/.test(text.slice(0, 1200))) return { part: "files", label: "CLAUDE.md and its rules" };
  if (/skills? (?:are|is) available|following skills/i.test(text.slice(0, 400))) return { part: "files", label: "The skills it may load" };
  if (/was read or changed before this conversation was summarized/.test(text)) return { part: "own", label: "Files it had read" };
  return { part: "own", label: "Its own reminders" };
}

/** Where a hook's answer begins in a message: Claude Code says each as `<event> hook additional context: …`. */
const HOOK = /(?:^|\n)(?:<system-reminder>\s*)?[A-Z][A-Za-z]+(?::\S+)? hook additional context: /g;
/** What a request cost to read, whole, as the reply's line says it. */
const COUNTED = /"usage":\{"input_tokens":(\d+),"cache_creation_input_tokens":(\d+),"cache_read_input_tokens":(\d+)/;

/**
 * @param {any} m  a message as it was sent @param {string} ref @param {number} at @param {(id: string) => string} toolOf
 * @param {import("./pieces.js").Mine | undefined} mine
 * @returns {Piece[]}
 */
function messagePieces(m, ref, at, toolOf, mine) {
  /** @type {Piece[]} */
  const out = [];
  partsOf(m).forEach((b, i) => {
    const place = `${ref}.${i}`;
    if (b?.type === "text") {
      const text = String(b.text || "");
      if (m.role === "assistant") return void out.push(...textPieces(text, { part: "agent", label: "Its answers", ref: place, at }));
      if (text.startsWith(SUMMARY)) return void out.push(...textPieces(text, { part: "summary", label: "Its summary of the earlier turns", ref: place, at }));
      const hooks = [...text.matchAll(HOOK)];
      if (hooks[0]?.index === 0) {
        hooks.forEach((hook, n) => {
          const from = hook.index + hook[0].length;
          out.push(...textPieces(text.slice(from, hooks[n + 1]?.index ?? text.length), { part: "person", label: "Said by your own hooks", ref: place, from, at, mine, all: true }));
        });
        return;
      }
      const own = m.role === "system" || text.startsWith("<system-reminder>") ? reminder(text) : { part: /** @type {const} */ ("person"), label: "Your messages" };
      return void out.push(...textPieces(text, { ...own, ref: place, at, mine }));
    }
    if (b?.type === "thinking" || b?.type === "redacted_thinking") {
      // Its thinking goes back sealed (`signature`), whole; the words beside it are a summary of it.
      const words = String(b.thinking || "");
      const sealed = Math.round((String(b.signature || b.data || "").length * 3) / 4 / 4);
      return void out.push({ part: "thinking", label: "Its thinking", tokens: Math.max(estimateTokens(words), sealed), ...(words ? { ref: place, says: firstWords(words) } : {}), ...(at ? { at } : {}) });
    }
    if (b?.type === "tool_use") return void out.push({ part: "work", label: String(b.name || "A tool"), tokens: estimateTokens(JSON.stringify(b.input ?? {})) + 12, ref: place, says: firstWords(JSON.stringify(b.input ?? {})), ...(at ? { at } : {}) });
    if (b?.type === "tool_result") {
      const name = toolOf(String(b.tool_use_id || "")) || "A tool";
      out.push(...textPieces(resultText(b), { part: "work", label: name, ref: place, at, mine }));
      const pictures = (Array.isArray(b.content) ? b.content : []).filter((/** @type {any} */ x) => x?.type === "image").length;
      if (pictures) out.push({ part: "work", label: `${name}: ${pictures === 1 ? "a picture" : `${pictures} pictures`}`, tokens: pictures * PICTURE, ...(at ? { at } : {}) });
      return;
    }
    if (b?.type === "image" || b?.type === "document") return void out.push({ part: m.role === "assistant" ? "agent" : "person", label: b.type === "image" ? "Your pictures" : "Your files", tokens: PICTURE, ...(at ? { at } : {}) });
    if (b?.type === "tool_addition") {
      const d = b.tool?.definition || b.tool || {};
      const name = String(d.name || "");
      return void out.push(...toolPieces([{ name, chars: JSON.stringify(d) }], place, { whose: "Its", at }));
    }
  });
  return out;
}

/** The shape's tools as they are weighed and said. @param {any} shape */
const toolsOf = (shape) => (Array.isArray(shape?.tools) ? shape.tools : []).map((/** @type {any} */ t) => ({ name: String(t?.name || ""), chars: JSON.stringify(t), description: String(t?.description || "") }));

/**
 * The reader: lines pushed in the file's order, each with where it stands. `mine`: the words the chat's own log says
 * Filament put in. `lean`: for the stretches alone — a message is read only where Filament's words are in it, or where a
 * stretch's first request names it (`need`, read back from the file).
 * @param {{ whose?: string, mine?: import("./pieces.js").Mine, lean?: boolean }} [o]
 */
export function claudeReader({ whose = "Claude Code's", mine, lean = false } = {}) {
  /** @type {Map<string, { off: number, len: number, pieces: Piece[] | null }>} */
  const blobs = new Map();
  /** @type {Map<string, Piece[]>} */
  const shapes = new Map();
  /** The messages of each request since the newest that named them all. @type {Map<string, string[]>} */
  let lists = new Map();
  /** @type {Map<string, string>} */
  const calls = new Map();
  /** @type {Stretch[]} */
  const stretches = [];
  /** @type {{ at: number, trigger: string, before: number, after: number } | null} */
  let cut = null;
  /** The newest request: its messages and its shape. @type {{ at: number, list: string[], shape: string } | null} */
  let now = null;
  /** The messages already counted to the stretch. @type {Set<string>} */
  let counted = new Set();
  /** What the agent counted of its newest request. */
  let held = 0;
  /**
   * The transcript's newest lines, which a request may name joined: the agent's newest message, a line for each part of
   * it, and what the person's side said since. @type {{ role: string, id: string, lines: { line: string, off: number, len: number }[] }[]}
   */
  let joined = [];
  /** Messages a stretch's first request names that `lean` passed over. @type {{ stretch: Stretch, hashes: string[] }[]} */
  const owed = [];

  /** @param {string} hash */
  const piecesOf = (hash) => blobs.get(hash)?.pieces || [];
  /** @param {string} line @param {number} off @param {number} len */
  const blob = (line, off, len) => {
    if (lean && !MAY_BE_OURS.test(line)) {
      const hash = /"hash":"([0-9a-f]+)"/.exec(line.slice(0, 400))?.[1];
      if (hash) blobs.set(hash, { off, len, pieces: null });
      return;
    }
    const j = JSON.parse(line);
    for (const b of partsOf(j.message)) if (b?.type === "tool_use" && b.id) calls.set(String(b.id), String(b.name || ""));
    blobs.set(String(j.hash), { off, len, pieces: messagePieces(j.message, `${off}-${len}`, ms(j.timestamp), (id) => calls.get(id) || "", mine) });
  };
  /** A transcript's line, kept for the request that may name it. @param {string} line @param {number} off @param {number} len */
  const said = (line, off, len) => {
    const role = /"message":\{(?:"model":"[^"]*","id":"([^"]*)"|"role":"user")/.exec(line);
    if (!role || line.includes('"isSidechain":true')) return;
    const at = { line, off, len };
    const id = role[1] || "";
    const last = joined.at(-1);
    if (id) {
      if (last?.role === "assistant" && last.id === id) last.lines.push(at);
      else joined = [{ role: "assistant", id, lines: [at] }];
    } else if (last?.role === "user") last.lines.push(at);
    else joined.push({ role: "user", id: "", lines: [at] });
  };
  /** The messages a request names that no line of theirs gave: the transcript's newest, joined. @param {string[]} hashes @param {number} at */
  const fromTranscript = (hashes, at) => {
    for (const group of joined) {
      const lines = lean ? group.lines.filter((l) => MAY_BE_OURS.test(l.line)) : group.lines;
      if (!lines.length) continue;
      const read = lines.map((l) => ({ ...l, m: JSON.parse(l.line).message }));
      for (const { m } of read) for (const b of partsOf(m)) if (b?.type === "tool_use" && b.id) calls.set(String(b.id), String(b.name || ""));
      const pieces = () => read.flatMap((l) => messagePieces(l.m, `${l.off}-${l.len}`, at, (id) => calls.get(id) || "", mine));
      if (lean) {
        const h = hashes.find((x) => !blobs.has(x));
        if (h && group.role === "user") blobs.set(h, { off: 0, len: 0, pieces: pieces() });
        continue;
      }
      const hash = sha256(JSON.stringify(ordered({ role: group.role, content: read.flatMap((l) => partsOf(l.m)) })));
      if (hashes.includes(hash) && !blobs.has(hash)) blobs.set(hash, { off: 0, len: 0, pieces: pieces() });
    }
  };
  /** @param {string} line */
  const request = (line) => {
    const j = JSON.parse(line);
    if (j.querySource && !OF_CHAT.test(String(j.querySource))) return;
    const tail = (Array.isArray(j.tail) ? j.tail : []).map((/** @type {any} */ x) => String(x?.hash ?? x));
    const kept = Number(j.keep) > 0 ? lists.get(String(j.base)) : [];
    if (!kept) return; // it goes on from a request not read here
    const list = [...kept.slice(0, Number(j.keep) || 0), ...tail];
    const at = ms(j.timestamp);
    const unsaid = tail.filter((/** @type {string} */ h) => !blobs.has(h));
    if (unsaid.length) fromTranscript(unsaid, at);
    if (!kept.length) lists = new Map();
    lists.set(String(j.id), list);
    // A request is named by the next few alone: the older ones go, as each holds the whole list.
    if (lists.size > 64) lists.delete(/** @type {string} */ (lists.keys().next().value));
    for (const h of tail) for (const p of piecesOf(h)) p.at ||= at;
    if (cut || !stretches.length) {
      counted = new Set(list);
      const first = [...(shapes.get(String(j.shapeHash)) || []), ...list.flatMap(piecesOf)];
      const stretch = { at: cut?.at || at, trigger: cut?.trigger || "", before: cut?.before || 0, after: cut?.after || 0, first, filament: list.flatMap(piecesOf).filter((p) => p.part === "filament") };
      stretches.push(stretch);
      if (lean) owed.push({ stretch, hashes: list });
      cut = null;
    } else {
      const s = /** @type {Stretch} */ (stretches.at(-1));
      for (const h of tail) {
        if (counted.has(h)) continue;
        counted.add(h);
        s.filament.push(...piecesOf(h).filter((p) => p.part === "filament"));
      }
    }
    now = { at, list, shape: String(j.shapeHash || "") };
  };
  return {
    /** @param {string} line @param {number} off @param {number} len */
    push(line, off, len) {
      try {
        const usage = line.lastIndexOf('"usage":{"input_tokens"');
        if (usage > 0 && !line.includes('"isSidechain":true')) {
          const m = COUNTED.exec(line.slice(usage, usage + 400));
          const n = m ? Number(m[1]) + Number(m[2]) + Number(m[3]) : 0;
          const s = stretches.at(-1);
          if (n && now) held = n;
          if (n && s && !s.counted && !cut) s.counted = n;
        }
        if (line.startsWith(BLOB)) return blob(line, off, len);
        if (line.startsWith(REQUEST)) return request(line);
        if (line.startsWith(SHAPE)) {
          const j = JSON.parse(line);
          const system = (Array.isArray(j.shape?.system) ? j.shape.system : []).flatMap((/** @type {any} */ s, /** @type {number} */ i) => textPieces(String(s?.text ?? s ?? ""), { part: "own", label: `${whose} own instructions`, ref: `${off}-${len}.s.${i}`, mine }));
          shapes.set(String(j.shapeHash), [...system, ...toolPieces(toolsOf(j.shape), `${off}-${len}`, { whose })]);
          return;
        }
        if (SAID.test(line.slice(0, 1200))) return said(line, off, len);
        if (len < CUT_MAX && line.includes(CUT)) {
          const j = JSON.parse(line);
          if (j.type !== "system" || j.subtype !== "compact_boundary") return;
          const m = j.compactMetadata || j.compact_metadata || {};
          cut = { at: ms(j.timestamp), trigger: String(m.trigger || ""), before: Number(m.preTokens ?? m.pre_tokens) || 0, after: Number(m.postTokens ?? m.post_tokens) || 0 };
        }
      } catch {} // a line of a shape this does not know, or one still being written
    },
    /** What a stretch's first request names that was passed over: read back, then told. @returns {{ off: number, len: number, tell: (line: string) => void }[]} */
    owed() {
      const out = [];
      for (const { stretch, hashes } of owed.splice(0)) {
        /** @type {Map<string, Piece[]>} */
        const told = new Map();
        const missing = hashes.filter((h) => blobs.get(h)?.pieces === null);
        const settle = () => {
          stretch.first = [...stretch.first.filter((p) => /\.(?:s|t)\./.test(p.ref || "")), ...hashes.flatMap((h) => told.get(h) || piecesOf(h))];
        };
        for (const h of missing.slice(0, 40)) {
          const b = /** @type {{ off: number, len: number }} */ (blobs.get(h));
          out.push({
            off: b.off,
            len: b.len,
            tell: (/** @type {string} */ line) => {
              const j = JSON.parse(line);
              told.set(h, messagePieces(j.message, `${b.off}-${b.len}`, stretch.at, (id) => calls.get(id) || "", mine));
              settle();
            },
          });
        }
      }
      return out;
    },
    /** The window as the newest request sent it, in its order; null before any request was read. */
    window() {
      if (!now) return null;
      return { at: now.at, ...(held ? { held } : {}), pieces: [...(shapes.get(now.shape) || []), ...now.list.flatMap(piecesOf)], whole: now.list.every((h) => blobs.has(h)) };
    },
    stretches: () => stretches,
  };
}

/** A line the newest whole request is: it names every message of its own. @param {string} line */
export const claudeStart = (line) => line.startsWith(REQUEST) && !line.slice(0, 4000).includes('"base":"');
/** What that request needs of the lines before it: the hashes of its messages and of its shape. @param {string} line @returns {string[]} */
export function claudeNeeds(line) {
  const j = JSON.parse(line);
  return [String(j.shapeHash || ""), ...(Array.isArray(j.tail) ? j.tail : []).map((/** @type {any} */ x) => String(x?.hash ?? x))].filter(Boolean);
}
/** The hash a line gives the words of. @param {string} line */
export const claudeGives = (line) => (line.startsWith(BLOB) || line.startsWith(SHAPE) ? /"(?:hash|shapeHash)":"([0-9a-f]+)"/.exec(line.slice(0, 400))?.[1] ?? null : null);
/** Whether a line is a compaction's. @param {string} line */
export const claudeCut = (line) => line.length < CUT_MAX && line.includes(CUT);

/** A piece's words, from the line its place names (`<offset>-<length>.<part>[.<from>.<to>]`). @param {string} line @param {string[]} path */
export function claudeWords(line, path) {
  const j = JSON.parse(line);
  if (j.type === "api-request-shape") {
    if (path[0] === "t") return toolWords(toolsOf(j.shape), path.slice(1).join("."));
    const s = j.shape?.system?.[Number(path[1])];
    return cutOf(String(s?.text ?? s ?? ""), path.slice(2));
  }
  const b = partsOf(j.message)[Number(path[0])];
  if (b?.type === "text") return cutOf(String(b.text || ""), path.slice(1));
  if (b?.type === "thinking") return String(b.thinking || "");
  if (b?.type === "tool_use") return `${b.name}\n${JSON.stringify(b.input, null, 2)}`;
  if (b?.type === "tool_result") return cutOf(resultText(b), path.slice(1));
  if (b?.type === "tool_addition") return JSON.stringify(b.tool?.definition || b.tool, null, 2);
  return "";
}
