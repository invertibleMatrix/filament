// @ts-check
// Where an agent was working in its files, said back after a compaction: each file it had open, with the functions whose
// lines it read or wrote and where they stand in the file now. A summary keeps a file's name and loses the place in it,
// and the agent then reads wide to find it again. The lines are followed by their words, never by their numbers, which
// move with every edit, so any agent's read serves: a tool's, a shell's `sed` or `cat`, a diff. Kept in memory alone.
import { readFileSync, statSync } from "node:fs";
import { extname, isAbsolute, relative, resolve } from "node:path";
import { estimateTokens } from "../../core/tokens.js";
import { hostPath } from "../agent-run.js";

/** The most files a map names, the newest first, and the most tokens it takes. */
export const MAP_FILES = 24;
export const MAP_TOKENS = 1_500;
/** The most places named in one file: those with the most lines seen. */
const PLACES = 6;
/** The files followed, and the lines of each: the oldest go first. */
const FILES_KEPT = 120;
const LINES_KEPT = 6_000;
/** A line shorter than this stands in too many places to say which was read; past the second, its start says enough. */
const LINE_LEAST = 12;
const LINE_KEY = 80;
/** The lines seen that make a place worked in: fewer is a search's hit. */
const SEEN_LEAST = 3;
const FILE_MOST = 2_000_000;
const READ_MOST = 6_000_000;

/** What a call's text puts ahead of a file's line: a number, a search's path and number, a diff's sign. */
const AHEAD = /^(?:(?:[A-Za-z]:)?[^\s:]+[:-]\d+[:-]|\s*\d+(?:\t|[:-](?=\s|\S)|→)|[+-](?![+-]))/;
const PATHS = /(?<![\w.@~/\\()[\]-])(?:[A-Za-z]:)?[\w.@~/\\()[\]-]{0,240}[\w)\]-]\.[A-Za-z][A-Za-z0-9]{0,9}(?![\w/\\])/g;
/** The most paths one call's words are read for. */
const PATHS_MOST = 60;
/** A line longer than this opens no definition: a bundle's, or data. */
const LINE_MOST = 500;

/** @param {string} line */
const keyOf = (line) => {
  const s = line.trim();
  return s.length < LINE_LEAST ? "" : s.slice(0, LINE_KEY);
};

/** @typedef {{ lines: Set<string>, wrote: boolean }} Seen */
/** A file worked in: its length, whether the agent changed it, and its places worked in. @typedef {{ file: string, lines: number, wrote: boolean, places: Place[] }} Worked */

/** The words of a call's input, whatever its fields. @param {any} input @returns {string[]} */
const wordsIn = (input) =>
  typeof input === "string" ? [input] : Array.isArray(input) ? input.flatMap(wordsIn) : input && typeof input === "object" ? Object.values(input).flatMap(wordsIn) : [];

/** What an agent worked in since its last compaction. */
export function createWorkMap() {
  /** @type {Map<string, Seen>} */
  const files = new Map();
  return {
    /**
     * A call that ended well: the files it names, by its paths or in its command, and the lines it gave or was given.
     * @param {{ paths?: readonly string[], input?: any, output?: string, wrote?: boolean, cwd: string }} call
     */
    saw({ paths = [], input = null, output = "", wrote = false, cwd }) {
      const given = wordsIn(input);
      const command = wordsIn(input?.command).join(" ");
      const from = [cwd, ...[...command.matchAll(/(?:^|[;&|(]\s*)cd\s+["']?([^\s"';&|]+)/g)].map((m) => resolve(cwd, hostPath(m[1])))];
      const named = new Set([...paths, ...(command.match(PATHS) || []), ...[...output.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1])]);
      /** @type {string[]} */
      const keys = [];
      for (const text of [output, ...given])
        for (const line of text.split("\n", LINES_KEPT)) {
          const whole = keyOf(line), bare = keyOf(line.replace(AHEAD, ""));
          if (whole) keys.push(whole);
          if (bare && bare !== whole) keys.push(bare);
        }
      for (const name of [...named].slice(0, PATHS_MOST))
        for (const dir of from) {
          const abs = resolve(dir, hostPath(name));
          if (elsewhere(abs, cwd) || !isFile(abs)) continue;
          const seen = files.get(abs) || { lines: new Set(), wrote: false };
          files.delete(abs);
          files.set(abs, seen);
          if (wrote) seen.wrote = true;
          for (const k of keys) {
            seen.lines.delete(k);
            seen.lines.add(k);
          }
          for (const k of seen.lines) {
            if (seen.lines.size <= LINES_KEPT) break;
            seen.lines.delete(k);
          }
          break;
        }
      for (const f of files.keys()) {
        if (files.size <= FILES_KEPT) break;
        files.delete(f);
      }
    },
    /** Its context was compacted, and the map said: what it opens from here on is the next one's. */
    clear: () => files.clear(),
    /** Whether it holds a file: none another model worked in, nor any after a restart. @param {string} file */
    has: (file) => files.has(file),
    /** The files worked in as they are on disk now, the newest first: of those the agent may read unasked, the rest never opened. @param {(file: string) => boolean} may @returns {Worked[]} */
    worked(may) {
      /** @type {Worked[]} */
      const out = [];
      let read = 0;
      for (const [file, seen] of [...files].reverse()) {
        if (out.length >= MAP_FILES || read >= READ_MOST) break;
        if (!may(file)) continue;
        const text = textOf(file);
        if (text === null) continue;
        read += text.length;
        const places = placesIn(text, extname(file).slice(1).toLowerCase(), seen.lines);
        if (places.length || seen.wrote) out.push({ file, lines: linesOf(text).length, wrote: seen.wrote, places });
      }
      return out;
    },
  };
}

/** @typedef {ReturnType<typeof createWorkMap>} WorkMap */

/**
 * The files worked in, a line each, within `most` tokens; "" where there are none.
 * @param {readonly Worked[]} worked @param {{ root: string, most?: number }} o
 */
export function workWords(worked, { root, most = MAP_TOKENS }) {
  /** @type {string[]} */
  const lines = [];
  let left = most;
  for (const { file, lines: long, wrote, places } of worked) {
    const line = `- ${shownPath(root, file)} (${long} lines${wrote ? ", changed" : ""})${places.length ? `: ${places.map((p) => `${p.name} ${p.from}-${p.to}`).join(", ")}` : ""}`;
    left -= estimateTokens(line);
    if (left < 0) break;
    lines.push(line);
  }
  return lines.join("\n");
}

/** The most chats whose maps are kept at once, the one heard from longest ago let go first. */
const AGENTS_KEPT = 48;
/** The map of each chat's own agent, by the chat. */
export function createWorkMaps(limit = AGENTS_KEPT) {
  /** @type {Map<string, WorkMap>} */
  const maps = new Map();
  return {
    /** @param {string} key */
    of(key) {
      const map = maps.get(key) || createWorkMap();
      maps.delete(key);
      maps.set(key, map);
      for (const k of maps.keys()) {
        if (maps.size <= limit) break;
        maps.delete(k);
      }
      return map;
    },
  };
}

/** A file as it is named to an agent working in `root`: from there where it is under it. @param {string} root @param {string} file */
export function shownPath(root, file) {
  const under = relative(root, file);
  return (under && !under.startsWith("..") && !isAbsolute(under) ? under : file).replace(/\\/g, "/");
}
/** Whether a path is on another computer than the work: even asking whether it is there signs in to it. @param {string} file @param {string} cwd */
const elsewhere = (file, cwd) => /^[\\/]{2}/.test(file) && shownPath(cwd, file).startsWith("//");
/** A file's lines, its last line's end no line more. @param {string} text */
const linesOf = (text) => {
  const lines = text.split("\n");
  if (lines.length > 1 && !lines[lines.length - 1]) lines.pop();
  return lines;
};
/** @param {string} abs */
const isFile = (abs) => {
  try {
    return statSync(abs).isFile();
  } catch {
    return false;
  }
};
/** @param {string} abs */
const textOf = (abs) => {
  try {
    if (statSync(abs).size > FILE_MOST) return null;
    const text = readFileSync(abs, "utf8");
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
};

/** @typedef {{ name: string, from: number, to: number }} Place */

/**
 * The places of a file whose lines were seen: its definitions, each by the lines no narrower one inside it holds; of a
 * file whose definitions Filament cannot read, the stretches seen.
 * @param {string} text @param {string} ext @param {ReadonlySet<string>} seen @returns {Place[]}
 */
export function placesIn(text, ext, seen) {
  const lines = linesOf(text);
  /** @type {Map<string, number>} */
  const times = new Map();
  const keys = lines.map(keyOf);
  for (const k of keys) if (k && seen.has(k)) times.set(k, (times.get(k) || 0) + 1);
  // A line that stands in several places says nothing of which was read.
  const hit = keys.map((k) => times.get(k) === 1);
  const defs = definitionsIn(lines, ext);
  if (!defs.length) return stretches(hit);
  /** @type {{ def: Place, n: number }[]} */
  const at = [];
  /** @type {Place[]} */
  const open = [];
  /** @type {Map<Place, number>} */
  const count = new Map();
  let next = 0;
  hit.forEach((h, i) => {
    while (next < defs.length && defs[next].from === i + 1) open.push(defs[next++]);
    while (open.length && /** @type {Place} */ (open.at(-1)).to < i + 1) open.pop();
    const def = open.at(-1);
    if (h && def) count.set(def, (count.get(def) || 0) + 1);
  });
  for (const [def, n] of count) if (n >= Math.min(SEEN_LEAST, def.to - def.from + 1)) at.push({ def, n });
  return at.sort((a, b) => b.n - a.n).slice(0, PLACES).map((x) => x.def).sort((a, b) => a.from - b.from);
}

/** The stretches of lines seen, a few unseen lines between two of them closed over. @param {readonly boolean[]} hit @returns {Place[]} */
function stretches(hit) {
  /** @type {(Place & { n: number })[]} */
  const out = [];
  hit.forEach((h, i) => {
    if (!h) return;
    const last = out.at(-1);
    if (last && i + 1 - last.to <= 12) {
      last.to = i + 1;
      last.n++;
    } else out.push({ name: "lines", from: i + 1, to: i + 1, n: 1 });
  });
  return out.filter((s) => s.n >= SEEN_LEAST).sort((a, b) => b.n - a.n).slice(0, PLACES).sort((a, b) => a.from - b.from).map(({ name, from, to }) => ({ name, from, to }));
}

const NAME = String.raw`([A-Za-z_$#][\w$]*)`;
const SCRIPT = [
  new RegExp(String.raw`^(\s*)(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?function\*?\s+${NAME}`),
  new RegExp(String.raw`^(\s*)(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:class|interface|enum|namespace)\s+${NAME}`),
  new RegExp(String.raw`^(\s*)(?:export\s+)?(?:const|let|var)\s+${NAME}\s*(?::[^=]+)?=\s*(?:.*=>|.*\bfunction\b|.*[({[]$)`),
  new RegExp(String.raw`^(\s+)(?:(?:public|private|protected|static|override|readonly|async|get|set)\s+)*\*?(?!if\b|for\b|while\b|switch\b|catch\b|return\b|function\b)${NAME}\s*(?:\([^;]*\)\s*(?::[^{]+)?\{|:\s*(?:async\s*)?(?:function\b|\([^;]*=>).*)$`),
];
const PYTHON = [/^(\s*)(?:async\s+)?(?:def|class)\s+(\w+)/];
const GO = [/^()func\s+(?:\([^)]*\)\s*)?(\w+)/, /^()type\s+(\w+)/];
const RUST = [/^(\s*)(?:pub(?:\([^)]*\))?\s+)?(?:default\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]*"\s+)?(?:fn|struct|enum|trait|union|mod)\s+(\w+)/, /^(\s*)(?:unsafe\s+)?impl(?:<[^>]*>)?\s+([\w:<>, ]+?)\s*(?:where\b.*)?\{?$/];
const RUBY = [/^(\s*)(?:def|class|module)\s+([\w.?!:]+)/];
const CURLY = [
  /^(\s*)(?:[\w@]+(?:\([^)]*\))?\s+)*(?:class|struct|interface|enum|record|trait|object|protocol|extension|namespace)\s+(\w+)/,
  /^(\s*)(?:\w+\s+)*(?:fun|func|function)\s+(?:<[^>]*>\s*)?(?:\w+\.)?(\w+)/,
  /^(\s*)(?!(?:return|else|if|for|while|switch|new|throw|delete|case|using)\b)(?:[\w:<>,[\]*&~]+\s+)+[*&]*([\w:~]+)\s*\([^;=]*$/,
];
const HEADING = /^(#{1,4})\s+(.+?)\s*#*$/;
/** How a file's definitions open, by its extension: the first group its indent, the second its name. @type {Readonly<Record<string, readonly RegExp[]>>} */
const OPENS = Object.freeze({
  ...Object.fromEntries(["js", "mjs", "cjs", "jsx", "ts", "mts", "cts", "tsx", "vue", "svelte"].map((x) => [x, SCRIPT])),
  py: PYTHON, pyi: PYTHON, go: GO, rs: RUST, rb: RUBY,
  ...Object.fromEntries(["c", "h", "cc", "cpp", "cxx", "hpp", "hh", "cs", "java", "kt", "kts", "swift", "php", "scala", "dart", "m", "mm"].map((x) => [x, CURLY])),
});

/** A place shorter than this is no place of its own: its lines count for the one around it. */
const PLACE_LEAST = 3;
const NESTED_LEAST = 8;

/**
 * A file's definitions in order, each to where its body closes: the last line indented past its first, and the bracket
 * that closes it. A heading's part runs to the next heading as high or higher.
 * @param {readonly string[]} lines @param {string} ext @returns {Place[]}
 */
export function definitionsIn(lines, ext) {
  const heads = ext === "md" || ext === "mdx";
  const opens = OPENS[ext];
  if (!heads && !opens) return [];
  /** @type {(Place & { depth: number })[]} */
  const found = [];
  let fenced = false;
  lines.forEach((raw, i) => {
    const line = raw.trimEnd();
    if (heads && /^\s*(```|~~~)/.test(line)) fenced = !fenced;
    let m = heads && !fenced ? HEADING.exec(line) : null;
    if (opens && line.length <= LINE_MOST) for (const re of opens) if ((m = re.exec(line))) break;
    if (m) found.push({ name: heads ? `"${m[2].slice(0, 60)}"` : m[2].trim(), from: i + 1, to: i + 1, depth: heads ? m[1].length : indentOf(line) });
  });
  /** @type {Place[]} */
  const out = [];
  /** @type {Place[]} */
  const open = [];
  if (heads) endParts(found, lines.length);
  found.forEach((def) => {
    if (!heads) def.to = closesAt(lines, def);
    while (open.length && /** @type {Place} */ (open.at(-1)).to < def.from) open.pop();
    if (def.to - def.from + 1 < (open.length && !heads ? NESTED_LEAST : PLACE_LEAST)) return;
    const place = { name: def.name, from: def.from, to: def.to };
    open.push(place);
    out.push(place);
  });
  return out;
}

/** Each heading's part, to the next heading as high or higher. @param {(Place & { depth: number })[]} heads @param {number} last */
function endParts(heads, last) {
  /** @type {(Place & { depth: number })[]} */
  const open = [];
  for (const head of heads) {
    while (open.length && /** @type {any} */ (open.at(-1)).depth >= head.depth) /** @type {any} */ (open.pop()).to = head.from - 1;
    open.push(head);
  }
  for (const head of open) head.to = last;
}

/** @param {string} line */
const indentOf = (line) => /^\s*/.exec(line)?.[0].replace(/\t/g, "    ").length ?? 0;

/** The last line of the definition that opens at `from`. @param {readonly string[]} lines @param {{ from: number, depth: number }} def */
function closesAt(lines, { from, depth }) {
  let last = from;
  for (let i = from; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (!line) continue;
    if (indentOf(line) > depth) last = i + 1;
    else if (/^\s*[)\]}]/.test(line)) {
      last = i + 1;
      if (!/[{([:]$|=>$/.test(line)) return last;
    } else if (/^\s*(?:end\b|\{$)/.test(line)) {
      last = i + 1;
      if (!line.endsWith("{")) return last;
    } else return last;
  }
  return last;
}

/**
 * The map of a run of messages, for an agent whose work Filament holds whole: its calls, each with its result.
 * @param {readonly any[]} messages @param {string} cwd
 */
export function workMapOf(messages, cwd) {
  const map = createWorkMap();
  /** @type {Map<string, any>} */
  const calls = new Map();
  for (const m of messages)
    for (const b of Array.isArray(m?.content) ? m.content : []) {
      if (b?.type === "tool_use") calls.set(String(b.id), b);
      const call = b?.type === "tool_result" && !b.is_error ? calls.get(String(b.tool_use_id)) : null;
      if (!call) continue;
      const output = typeof b.content === "string" ? b.content : (Array.isArray(b.content) ? b.content : []).map((/** @type {any} */ x) => (x?.type === "text" ? String(x.text) : "")).join("\n");
      map.saw({ ...callFiles(call.name, call.input), input: call.input, output, cwd });
    }
  return map;
}

/** The files a call's input names in a field of its own, and whether it wrote them. @param {unknown} name @param {any} input */
export const callFiles = (name, input) => ({
  paths: [input?.file_path, input?.path, input?.notebook_path, input?.target_file].filter((p) => typeof p === "string" && p),
  wrote: /(?:edit|write|patch|replace|create)/i.test(String(name || "")) || input?.old_string !== undefined || input?.new_string !== undefined,
});
