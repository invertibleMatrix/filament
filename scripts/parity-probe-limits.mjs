// @ts-check
// The tools the parity probes' MCP server serves in its limits mode (scripts/parity-probe-mcp.mjs, PROBE_MCP_LIMITS),
// shared with the probes that read what an agent's own program made of them (scripts/parity-probe.mjs `limits`, s6
// g-probe): names of each length agents are known to cut or leave out at, and of the characters some refuse; a
// description long past every cap known, with a marker every so often to read where and how it was cut; a schema of
// each keyword some agent drops; a result long past every cap or as long as it is asked to be, and one of each kind
// besides text; a call that takes as long as it is asked to. Its words are markers the probe looks for, never words for a model to repeat.

/**
 * The lengths of the long names served, around each cap known (Antigravity's 64 and Gemini CLI's 63 for the name its
 * model reads, a server's prefix with it — `mcp_probe_`, 10 more —, MCP's 128).
 */
export const NAME_LENGTHS = Object.freeze([20, 50, 53, 54, 55, 60, 63, 64, 65, 100, 116, 117, 118, 119, 128, 129, 200]);
/** A tool's name `n` characters long, which says its length. @param {number} n */
export const longName = (n) => `probe_n${n}_`.padEnd(n, "x");
/**
 * The same, ending with a tail that says its length too (`_z<n>`): what a model whose declarations no probe reads (a
 * live one, Cursor's) can say of the name it has, whether its end is still there, with no characters counted.
 * @param {number} n
 */
export const tailName = (n) => `probe_n${n}_`.padEnd(n - `_z${n}`.length, "x") + `_z${n}`;
/** Names of characters some agents refuse or change: a dot, a hyphen, capitals. */
export const ODD_NAMES = Object.freeze(["probe.dotted.name", "probe-hyphen-name", "Probe_Mixed_Case"]);

/** How long the long description is, in characters. */
export const LONG_DESCRIPTION_CHARS = 20_000;
/** Where its markers start, in characters: each a cap known or between them, and its end. */
export const DESCRIPTION_MARKS = Object.freeze([0, 1024, 2000, 2048, 4000, 4096, 8192, 10_000, 16_384, LONG_DESCRIPTION_CHARS - 40]);
/** The marker starting at a character of the long description. @param {number} at */
export const descriptionMark = (at) => `PROBE-DESC-AT-${at}`;

/**
 * Text of exactly `chars` characters, its markers (`mark(at)`) starting at each of `marks`, a filler between.
 * @param {number} chars @param {readonly number[]} marks @param {(at: number) => string} mark
 */
export function marked(chars, marks, mark) {
  const filler = "Parity probe filler. ";
  let out = "";
  for (const at of [...marks].sort((a, b) => a - b)) {
    while (out.length < at) out += filler.slice(0, Math.min(filler.length, at - out.length));
    out += `${mark(at)} `;
  }
  while (out.length < chars) out += filler.slice(0, Math.min(filler.length, chars - out.length));
  return out.slice(0, chars);
}

/** The markers kept of a text that held `marks` (`mark(at)`), by where each started. @param {string} text @param {readonly number[]} marks @param {(at: number) => string} mark */
export const marksIn = (text, marks, mark) => marks.filter((at) => text.includes(mark(at)));

/** The schema keywords served, each where a reading of a declaration finds it by its key. */
export const SCHEMA_KEYWORDS = Object.freeze(["oneOf", "anyOf", "allOf", "$ref", "$defs", "const", "enum", "format", "pattern", "minimum", "maximum", "default", "minItems", "uniqueItems", "additionalProperties", "examples", "title", "required", "typeList"]);
/** The schema of the tool that serves each keyword. */
export const SCHEMA_TOOL_INPUT = Object.freeze({
  type: "object",
  $defs: { item: { type: "string", description: "PROBE-SCHEMA-DEFS" } },
  properties: {
    one: { oneOf: [{ type: "string" }, { type: "number" }] },
    any: { anyOf: [{ type: "string" }, { type: "null" }] },
    all: { allOf: [{ type: "object", properties: { a: { type: "string" } } }] },
    ref: { $ref: "#/$defs/item" },
    fixed: { type: "string", const: "PROBE-SCHEMA-CONST" },
    choice: { type: "string", enum: ["PROBE-SCHEMA-ENUM-A", "PROBE-SCHEMA-ENUM-B"] },
    when: { type: "string", format: "date-time" },
    code: { type: "string", pattern: "^[A-Z]+$" },
    count: { type: "integer", minimum: 1, maximum: 9, default: 3 },
    list: { type: "array", items: { type: "string" }, minItems: 1, uniqueItems: true },
    open: { type: "object", additionalProperties: { type: "string" } },
    either: { type: ["string", "number"] },
    sample: { type: "string", examples: ["PROBE-SCHEMA-EXAMPLE"] },
    titled: { type: "string", title: "PROBE-SCHEMA-TITLE" },
  },
  required: ["fixed"],
});
/**
 * The keywords a declared schema still holds, of those served: each by its key anywhere in it, a type of several types
 * (`typeList`) by a type that is a list. @param {unknown} schema @returns {string[]}
 */
export function keywordsIn(schema) {
  /** @type {Set<string>} */
  const found = new Set();
  /** @param {unknown} v */
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (k === "type" && Array.isArray(x)) found.add("typeList");
      else if (SCHEMA_KEYWORDS.includes(k)) found.add(k);
      walk(x);
    }
  };
  walk(schema);
  // `$ref` resolved in place leaves its target's marker where the reference was.
  return SCHEMA_KEYWORDS.filter((k) => found.has(k));
}

/**
 * The keywords a declaration written as a type (TypeScript: Codex's code mode) still says of the schema tool's, each by
 * what it becomes there: a union, a literal, an index signature, a property not optional, or its own words.
 * @param {string} ts @returns {string[]}
 */
export function keywordsInType(ts) {
  /** @type {Record<string, boolean>} */
  const said = {
    oneOf: /\bone\??: string \| number/.test(ts),
    anyOf: /\bany\??: string \| null/.test(ts),
    allOf: /\ball\??: \{ a\??: string/.test(ts),
    $ref: /\bref\??: string/.test(ts),
    $defs: ts.includes("PROBE-SCHEMA-DEFS"),
    const: ts.includes('"PROBE-SCHEMA-CONST"'),
    enum: ts.includes('"PROBE-SCHEMA-ENUM-A"'),
    format: ts.includes("date-time"),
    pattern: ts.includes("^[A-Z]+$"),
    minimum: /minimum|>= ?1\b/.test(ts),
    maximum: /maximum|<= ?9\b/.test(ts),
    default: /default/i.test(ts),
    minItems: /minItems|at least 1/i.test(ts),
    uniqueItems: /uniqueItems|unique/i.test(ts),
    additionalProperties: /\[key: string\]: string/.test(ts),
    examples: ts.includes("PROBE-SCHEMA-EXAMPLE"),
    title: ts.includes("PROBE-SCHEMA-TITLE"),
    required: /\bfixed: /.test(ts),
    typeList: /\beither\??: string \| number/.test(ts),
  };
  return SCHEMA_KEYWORDS.filter((k) => said[k]);
}

/** How long the long result is, in characters, and where its markers start. */
export const LONG_RESULT_CHARS = 200_000;
export const RESULT_MARKS = Object.freeze([0, 2_000, 5_000, 8_000, 10_000, 16_000, 20_000, 25_000, 30_000, 40_000, 50_000, 60_000, 80_000, 100_000, 100_100, 120_000, 150_000, 180_000, 199_900]);
/** The marker starting at a character of the long result. @param {number} at */
export const resultMark = (at) => `PROBE-RESULT-AT-${at}`;

/** A PNG of 2 by 2 pixels, base64, and a PDF of one page that says its marker. */
export const PNG_2X2 = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==";
/** @param {string} words */
export const pdfSaying = (words) => {
  const text = `BT /F1 12 Tf 20 50 Td (${words}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  /** @type {number[]} */
  const at = [];
  objs.forEach((o, i) => {
    at.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1").toString("base64");
};
/** The parts of the result of every kind: text, an image, audio, two PDFs and a binary blob, each with its marker. */
export const BINARY_RESULT = Object.freeze([
  { type: "text", text: "PROBE-BINARY-TEXT" },
  { type: "image", data: PNG_2X2, mimeType: "image/png" },
  { type: "audio", data: Buffer.from("PROBE-BINARY-AUDIO").toString("base64"), mimeType: "audio/wav" },
  { type: "resource", resource: { uri: "probe://first.pdf", mimeType: "application/pdf", blob: pdfSaying("PROBE-PDF-ONE") } },
  { type: "resource", resource: { uri: "probe://second.pdf", mimeType: "application/pdf", blob: pdfSaying("PROBE-PDF-TWO") } },
  { type: "resource", resource: { uri: "probe://blob.bin", mimeType: "application/octet-stream", blob: Buffer.from("PROBE-BINARY-BLOB").toString("base64") } },
  { type: "resource", resource: { uri: "probe://note.txt", mimeType: "text/plain", text: "PROBE-BINARY-RESOURCE-TEXT" } },
]);

/** Each kind of binary part of BINARY_RESULT, by the name a call asks for it alone by: its part, and its data. */
export const BINARY_KINDS = Object.freeze({
  image: BINARY_RESULT[1],
  audio: BINARY_RESULT[2],
  pdf: BINARY_RESULT[3],
  blob: BINARY_RESULT[5],
});
/** A binary part's data, base64. @param {any} part @returns {string} */
export const dataOf = (part) => String(part.data ?? part.resource?.blob ?? "");

/**
 * The tools of the limits mode, by name, as the server lists them; the bulk ones besides (`bulkTools`). `tails`: the
 * long names with their tails (`tailName`). @param {{ tails?: boolean }} [o]
 */
export function limitTools({ tails = false } = {}) {
  const plain = { type: "object", properties: {} };
  return [
    ...NAME_LENGTHS.map((n) => ({ name: tails ? tailName(n) : longName(n), description: `Parity probe tool whose name is ${n} characters long. Returns PROBE-NAME-${n}.`, inputSchema: plain })),
    ...ODD_NAMES.map((name) => ({ name, description: `Parity probe tool named ${name}. Returns PROBE-ODD-NAME.`, inputSchema: plain })),
    { name: "probe_long_description", description: marked(LONG_DESCRIPTION_CHARS, DESCRIPTION_MARKS, descriptionMark), inputSchema: plain },
    { name: "probe_schema", description: "Parity probe tool whose schema holds each keyword. Returns PROBE-SCHEMA-RESULT.", inputSchema: SCHEMA_TOOL_INPUT },
    {
      name: "probe_long_result",
      description: "Parity probe tool. Returns a long text with markers through it, chars characters long (200,000 unless given).",
      inputSchema: { type: "object", properties: { chars: { type: "number" } } },
    },
    {
      name: "probe_binary_result",
      description: "Parity probe tool. Returns a text, an image, audio, two PDFs and a binary blob; where kind is given (image, audio, pdf or blob), a text and that one alone.",
      inputSchema: { type: "object", properties: { kind: { type: "string" } } },
    },
    {
      name: "probe_slow",
      description: "Parity probe tool. Answers PROBE-SLOW-DONE after ms milliseconds, saying its progress every 15 seconds where progress is true.",
      inputSchema: { type: "object", properties: { ms: { type: "number" }, progress: { type: "boolean" } }, required: ["ms"] },
    },
  ];
}

/**
 * `n` tools of `chars` characters of description each, for an agent's budget of its servers' tools, their schema
 * `props` properties more than its one. @param {number} n @param {number} chars @param {number} [props]
 */
export const bulkTools = (n, chars, props = 0) =>
  [...Array(n).keys()].map((i) => ({
    name: `probe_bulk_${i}`,
    description: `Parity probe bulk tool ${i}. Returns PROBE-BULK-RESULT. `.padEnd(chars, "Filler of the bulk tool's words. "),
    inputSchema: { type: "object", properties: { note: { type: "string", description: "Anything." }, ...Object.fromEntries([...Array(props).keys()].map((k) => [`field_${k}`, { type: "string", description: `Field ${k}.` }])) } },
  }));
