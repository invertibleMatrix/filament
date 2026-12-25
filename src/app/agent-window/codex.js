// @ts-check
// Codex's window, from the rollout it writes: its base instructions as the session began, each item as it goes in
// (`response_item`), what every developer item is (`content_item_kinds`), and at a compaction the whole of what the
// thread holds after it (`compacted`, `replacement_history`), its summary sealed. So the window is what the newest
// compaction left and the items since.
import { cutOf, firstWords, textPieces, toolPieces, toolWords } from "./pieces.js";
import { estimateTokens } from "../../core/tokens.js";
/** @typedef {import("./pieces.js").Piece} Piece */
/** @typedef {import("./claude.js").Stretch} Stretch */

/** A picture's tokens, about. */
const PICTURE = 1100;
/**
 * What a sealed item weighs, about: its bytes less its envelope at four a token, as Codex itself reckons it, and of that
 * the share the model's count bears out beside open words (fitted on 14 long threads of 12-20 to 12-22, 0.36).
 * @param {unknown} sealed
 */
const sealedTokens = (sealed) => Math.max(0, Math.round((((String(sealed || "").length * 3) / 4 - 650) / 4) * 0.36));
/** @param {any} t */
const ms = (t) => Date.parse(String(t || "")) || 0;
/** @param {any} v */
const textOf = (v) => (typeof v === "string" ? v : Array.isArray(v) ? v.map((x) => (typeof x?.text === "string" ? x.text : "")).join("\n") : v == null ? "" : JSON.stringify(v));

/** What a part of a developer or user item is, by the kind Codex names it, else by its words. @param {string} kind @param {string} role @param {string} text @returns {{ part: import("./pieces.js").Part, label: string, all?: boolean }} */
function kindOf(kind, role, text) {
  if (kind === "model.base_instructions") return { part: "own", label: "Codex's own instructions" };
  if (/^agents_md/.test(kind) || /^(?:# AGENTS\.md instructions|<user_instructions>)/.test(text)) return { part: "files", label: "AGENTS.md" };
  if (/^host_skills/.test(kind) || text.startsWith("<skills_instructions>")) return { part: "files", label: "The skills it may load" };
  if (/^hooks\./.test(kind)) return { part: "filament", label: "A note as it worked", all: true };
  if (/^permissions\./.test(kind) || text.startsWith("<permissions instructions>")) return { part: "own", label: "What it may do" };
  if (/^environments?\./.test(kind) || text.startsWith("<environment_context>")) return { part: "own", label: "Where it works" };
  if (/^tools\./.test(kind) || text.startsWith("<tools>")) return { part: "tools", label: "Tools it may look up" };
  if (role === "developer") return { part: "own", label: "Codex's own instructions" };
  return { part: "person", label: "Your messages" };
}

/** The tools an item brings, flat: a namespace's under its name. @param {any} p */
const toolsOf = (p) => (Array.isArray(p?.tools) ? p.tools : []).flatMap((/** @type {any} */ t) => (Array.isArray(t?.tools)
  ? t.tools.map((/** @type {any} */ x) => ({ name: t.name === "functions" ? String(x?.name || "") : `${t.name}__${x?.name || ""}`, chars: JSON.stringify(x), description: String(x?.description || "") }))
  : [{ name: String(t?.name || t?.type || ""), chars: JSON.stringify(t), description: String(t?.description || "") }]));

/** @param {any} p  a response item @param {string} ref @param {number} at @param {(id: string) => string} toolNamed @param {import("./pieces.js").Mine | undefined} mine @returns {Piece[]} */
function itemPieces(p, ref, at, toolNamed, mine) {
  const when = at ? { at } : {};
  switch (p?.type) {
    case "message": {
      const kinds = p.internal_chat_message_metadata_passthrough?.content_item_kinds || [];
      return (Array.isArray(p.content) ? p.content : []).flatMap((/** @type {any} */ c, /** @type {number} */ i) => {
        if (typeof c?.text !== "string") return c?.type ? [{ part: /** @type {const} */ ("person"), label: "Your pictures", tokens: PICTURE, ...when }] : [];
        const place = `${ref}.${i}`;
        if (p.role === "assistant") return textPieces(c.text, { part: "agent", label: "Its answers", ref: place, at });
        return textPieces(c.text, { ...kindOf(String(kinds[i] || ""), String(p.role || ""), c.text), ref: place, at, mine });
      });
    }
    case "additional_tools":
      return toolPieces(toolsOf(p), ref, { whose: "Codex's", at });
    case "reasoning":
      return [{ part: "thinking", label: "Its thinking", tokens: sealedTokens(p.encrypted_content), ...when }];
    case "compaction":
    case "compaction_summary":
      return [{ part: "summary", label: "Its summary of the earlier turns, sealed", tokens: sealedTokens(p.encrypted_content), ...when }];
    case "function_call":
    case "custom_tool_call":
    case "local_shell_call": {
      const said = textOf(p.input ?? p.arguments ?? p.action);
      return [{ part: "work", label: String(p.name || "A command"), tokens: estimateTokens(said) + 12, ref, says: firstWords(said), ...when }];
    }
    case "function_call_output":
    case "custom_tool_call_output": {
      const out = textPieces(textOf(p.output), { part: "work", label: toolNamed(String(p.call_id || "")) || "A command", ref, at, mine });
      const pictures = (Array.isArray(p.output) ? p.output : []).filter((/** @type {any} */ x) => /image/.test(String(x?.type || ""))).length;
      return pictures ? [...out, { part: "work", label: pictures === 1 ? "A picture" : `${pictures} pictures`, tokens: pictures * PICTURE, ...when }] : out;
    }
    default:
      return [];
  }
}

/** The kind of a line and of what it carries, read from its head alone. @param {string} line @returns {string} */
const typeOf = (line) => /"type":"(session_meta|response_item|compacted|token_usage_record)"/.exec(line.slice(0, 200))?.[1] || "";

/** @param {{ mine?: import("./pieces.js").Mine, lean?: boolean }} [o]  as claude.js's */
export function codexReader({ mine, lean = false } = {}) {
  /** @type {Piece[]} */
  let list = [];
  /** @type {Map<string, string>} */
  const calls = new Map();
  /** @type {Stretch[]} */
  const stretches = [];
  let at = 0;
  /** What the thread held at its newest request. */
  let held = 0;
  /** @param {any} p @param {string} ref @param {number} t */
  const pieces = (p, ref, t) => {
    if (p?.call_id && p?.name) calls.set(String(p.call_id), String(p.name));
    return itemPieces(p, ref, t, (id) => calls.get(id) || "", mine);
  };
  return {
    /** @param {string} line @param {number} off @param {number} len */
    push(line, off, len) {
      try {
        const type = typeOf(line);
        if (type === "token_usage_record") {
          held = Number(JSON.parse(line).payload?.usage?.input_tokens) || held;
          const s = stretches.at(-1);
          if (s && !s.counted) {
            s.counted = held;
            // A thread's own beginning is what its first request sent.
            if (!s.first.length) s.first = [...list];
          }
          return;
        }
        if (type === "session_meta") {
          const j = JSON.parse(line);
          const base = String(j.payload?.base_instructions?.text || "");
          at = ms(j.timestamp);
          if (!stretches.length) stretches.push({ at, trigger: "", before: 0, after: 0, first: [], filament: [] });
          if (base && !list.length) list = textPieces(base, { part: "own", label: "Codex's own instructions", ref: `${off}-${len}.b`, at });
          return;
        }
        if (type === "compacted") {
          const j = JSON.parse(line);
          at = ms(j.timestamp);
          const history = Array.isArray(j.payload?.replacement_history) ? j.payload.replacement_history : null;
          if (!history) return;
          list = history.flatMap((/** @type {any} */ p, /** @type {number} */ i) => pieces(p, `${off}-${len}.h.${i}`, at));
          const before = Number(j.payload.latest_token_usage_record?.usage?.input_tokens) || held;
          stretches.push({ at, trigger: "", before, after: 0, first: [...list], filament: list.filter((p) => p.part === "filament") });
          return;
        }
        if (type !== "response_item") return;
        // For the stretches alone, only what Filament may have said is read.
        if (lean && !/"role":"developer"|\[Filament: |<filament-|Filament's (?:context|message|note)/.test(line)) return;
        const j = JSON.parse(line);
        at = ms(j.timestamp) || at;
        const got = pieces(j.payload, `${off}-${len}`, at);
        // The items a thread began with name its instructions again, as an item of their own.
        if (got.some((p) => p.part === "own" && p.label === "Codex's own instructions")) list = list.filter((p) => !/\.b(?:\.|$)/.test(p.ref || ""));
        if (!lean) list.push(...got);
        stretches.at(-1)?.filament.push(...got.filter((p) => p.part === "filament"));
      } catch {} // a line of a shape this does not know, or one still being written
    },
    window: () => (list.length ? { at, ...(held ? { held } : {}), pieces: list, whole: true } : null),
    stretches: () => stretches,
    owed: () => [],
  };
}

/** A line the window begins at. @param {string} line */
export const codexStart = (line) => typeOf(line) === "compacted" && line.includes('"replacement_history":[');

/** @param {string} line @param {string[]} path */
export function codexWords(line, path) {
  const j = JSON.parse(line);
  if (path[0] === "b") return cutOf(String(j.payload?.base_instructions?.text || ""), path.slice(1));
  const inHistory = path[0] === "h";
  const p = inHistory ? j.payload?.replacement_history?.[Number(path[1])] : j.payload;
  const rest = inHistory ? path.slice(2) : path;
  if (p?.type === "additional_tools") return toolWords(toolsOf(p), rest.slice(1).join("."));
  if (p?.type === "message") return cutOf(String(p.content?.[Number(rest[0])]?.text || ""), rest.slice(1));
  if (p?.output !== undefined) return cutOf(textOf(p.output), rest);
  if (p) return `${p.name || "A command"}\n${textOf(p.input ?? p.arguments ?? p.action)}`;
  return "";
}
