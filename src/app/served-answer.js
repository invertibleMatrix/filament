// @ts-check
// The binary parts of a chat server's answer as a coding agent's model can read them (s6 g-results). A probe measured
// what each agent's program does with a picture, a sound, a PDF and other bytes (core/tool-limits.js `binary`): keeps
// it for its model, files it and says where, leaves it out, or hands its model the raw bytes as words. A part it
// would leave out or hand as raw bytes is kept as a file of the conversation's (app/result-store.js), and in its place
// go words that say what it was and where it is kept. A PDF's text goes beside them, read by pdftotext as the read hand
// reads one. A part its program keeps or files itself goes as it is.
import { PDFTOTEXT, extractPages } from "../adapters/tools/pdf.js";
import { sizeWords } from "../core/media.js";

/** A file's extension for a part's type, where its subtype is none. */
const EXTENSIONS = Object.freeze({ "application/pdf": "pdf", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "application/octet-stream": "bin" });

/**
 * A part's kind as a probe measured an agent's program on it, or null for words, a link and anything else.
 * @param {any} c @returns {"image" | "audio" | "pdf" | "blob" | null}
 */
export function partKind(c) {
  if (c?.type === "image" && typeof c.data === "string") return "image";
  if (c?.type === "audio" && typeof c.data === "string") return "audio";
  if (c?.type === "resource" && typeof c.resource?.blob === "string") return /^application\/pdf\b/i.test(String(c.resource.mimeType || "")) ? "pdf" : "blob";
  return null;
}

/** @param {string} mime @param {string} kind */
const extensionOf = (mime, kind) => /** @type {Record<string, string>} */ (EXTENSIONS)[mime.toLowerCase()] || (mime.split("/")[1] || kind).replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin";

/** @type {Record<string, string>} */
const NAMED = { image: "a picture", audio: "a sound", pdf: "a PDF", blob: "a file's bytes" };

/**
 * A PDF's text, page by page, or why there is none, for the words that stand in its place. @param {string} path
 * @param {string | null} pdftotext
 */
async function pdfWords(path, pdftotext) {
  if (!pdftotext) return "\nIts text could not be read here: this machine has no pdftotext (Git for Windows ships it; elsewhere it comes with poppler).";
  try {
    const pages = await extractPages(path, { pdftotext });
    if (!pages.some((p) => p.trim())) return `\nIt holds no text pdftotext can read (${pages.length} page${pages.length === 1 ? "" : "s"}): a scan, perhaps.`;
    return `\nIts text, page by page (its pictures and layout are not included):\n${pages.map((p, i) => `--- page ${i + 1} ---\n${p.trimEnd()}`).join("\n")}\n--- end of the PDF ---`;
  } catch (/** @type {any} */ e) {
    return `\nIts text could not be read: ${e?.message || e}.`;
  }
}

/**
 * An answer whose binary parts its agent's program would leave out or hand its model as raw bytes (`limits.binary`:
 * "dropped", "text") each kept as a file of the conversation's, the words that name it in its place — its address and
 * a PDF's text beside them through the chat's `redact`, as the answer's own words went. The answer as it was where
 * none is, or nothing keeps them.
 * @param {any} result
 * @param {{ limits: import("../core/tool-limits.js").ToolLimits | null, results: import("../core/ports.js").ResultStore | null, key: string | null, redact?: ((text: string) => string) | null, pdftotext?: string | null, log?: (level: string, msg: string) => void }} o
 */
export async function filedParts(result, { limits, results, key, redact = null, pdftotext = PDFTOTEXT, log = () => {} }) {
  const reaches = limits?.binary;
  const parts = Array.isArray(result?.content) ? result.content : [];
  /** @param {any} c */
  const lost = (c) => {
    const kind = partKind(c);
    const how = kind && reaches ? reaches[kind] : null;
    return how === "dropped" || how === "text" ? { kind: /** @type {string} */ (kind), how } : null;
  };
  if (!reaches || !results || !key || !parts.some(lost)) return result;
  const content = [];
  for (const c of parts) {
    const l = lost(c);
    if (!l) {
      content.push(c);
      continue;
    }
    const resource = l.kind === "pdf" || l.kind === "blob";
    const mime = String((resource ? c.resource.mimeType : c.mimeType) || "");
    const named = resource && c.resource.uri ? String(c.resource.uri) : "";
    const uri = redact && named ? redact(named) : named;
    const bytes = Buffer.from(String(resource ? c.resource.blob : c.data), "base64");
    const what = `${NAMED[l.kind]}${uri ? ` (${uri})` : ""}, ${mime || "of no type it said"}, ${sizeWords(bytes.length)}`;
    const why = l.how === "dropped" ? "leaves out" : "would hand you as raw bytes";
    try {
      const path = await results.putFile(key, bytes, extensionOf(mime, l.kind));
      const pdf = l.kind === "pdf" ? await pdfWords(path, pdftotext) : "";
      content.push({ type: "text", text: `[Filament: the tool's answer held ${what}, which your program ${why}: it is kept at ${path}]${redact && pdf ? redact(pdf) : pdf}` });
    } catch (/** @type {any} */ e) {
      log("warn", `[results] ${NAMED[l.kind]} of an answer could not be kept as a file: ${e?.message || e}`);
      content.push({ type: "text", text: `[Filament: the tool's answer held ${what}, which your program ${why}, and Filament could not keep it as a file: ${e?.message || e}]` });
    }
  }
  return { ...result, content };
}
