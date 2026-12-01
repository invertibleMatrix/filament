#!/usr/bin/env node
// `npm run test:covering`: the test files that cover a change, for a change's covering run (the typecheck and those
// files, not the whole suite). A test covers a file it names (an import, a file it reads, its own words on what it
// tests: by its path's end, or by its bare name — 86f502a15's covering run missed left-bar.test.js, which reads
// sidebar.js as src("sidebar.js")), or a folder it walks (ratchets.test.js, every source file's map row), whether the
// test does it or the helpers, fixtures and scripts it starts from test/ and scripts/ — their code, not their comments.
// A path a helper exports (`FAKE_ACP_AGENT`) is covered only by the tests that name it, and one a file builds on it
// (`join(FIXTURES, "golden", "expected")`) is the file's own. Following imports on into src/ would not do: a test that
// starts Filament reaches nearly every file. What such a test pins whole is said by its captures instead: a test covers
// code whose words a capture it reads holds (a data file of test/ it names, or one under a folder of them it walks),
// each a phrase of the code's own — golden.test.js, whose captures hold the agent's prompt and tools as the app it
// starts composes them, covers prompt.js and the tools' files. test/parity/harness.test.js is never one: it runs
// minutes, through `npm run parity`.
//
//   node scripts/covering-tests.mjs [files…] [--since <ref>] [--commit <ref>] [--why] [--run]
//
// The change: the files named; else those a commit changed (--commit); else those changed since a ref (--since),
// or in the working tree, staged or not — files git does not know yet among them. Prints the test files, one a line;
// --why says for each what it covers and how. --run runs the typecheck first and stops where it fails, then the files
// (scripts/test.mjs), and says the counts and each failure by its name.
import { execFileSync, spawn } from "node:child_process";
import { createWriteStream, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Never a covering test: the parity harness runs for minutes, through `npm run parity`. */
export const NOT_COVERING = Object.freeze(["test/parity/harness.test.js"]);
/** The kinds of file a test may name. */
const NAMED = /[A-Za-z0-9_.\/\\@-]+\.(?:mjs|cjs|js|css|json|jsonl|md|html|svg|txt|ps1|sh|toml|yml|yaml)(?![A-Za-z0-9_])/g;
const CODE = /\.(?:mjs|cjs|js)$/;
/** The kinds of file a capture may be: those a test may name that are not code. */
const DATA = /\.(?:css|json|jsonl|md|html|svg|txt|ps1|sh|toml|yml|yaml)$/;
/**
 * A phrase of a file's own: a literal of at least this many words and characters. Shorter ones (`" characters at
 * most."`, `"the person's message"`) stand in many files' words alike.
 */
const PHRASE_WORDS = 6;
const PHRASE_CHARS = 40;

/** A path as the change names it: from the project's folder, with forward slashes. @param {string} root @param {string} p */
const repoPath = (root, p) => relative(root, p).split(sep).join("/");

/** Every file under `dir` (the project's folder relative), node_modules and .git left out. @param {string} root @param {string} dir @returns {string[]} */
function filesUnder(root, dir) {
  /** @type {string[]} */
  const out = [];
  const walk = (/** @type {string} */ d) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(repoPath(root, p));
    }
  };
  walk(join(root, dir));
  return out;
}

/** A file's code without its comments, as near as a line's reading goes: `//` after a space or a line's start, and blocks. @param {string} text */
const codeOf = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

/** A path built on a name the file does not hold as a place (`join(FIXTURES, "golden")`), and the constant it makes. @typedef {{ on: string, rest: string[], as?: string, exported?: boolean }} Built */
/** @typedef {{ named: Set<string>, places: string[], built: Built[] }} Names */
/**
 * What one file of test/ or scripts/ names: the paths its words or code name (`named`: a relative one as the file it
 * is from here, any other as written), and the files and folders it reaches by its own place (`places`, from the
 * project's folder: a relative import or read, a path built on a constant of its own place, as join(ROOT, "src")). A
 * path built on a name of another's (`built`) is its place once that file is read. What a block it exports names — a
 * constant's, a function's body — is that export's (`exported`), which only the files that name it reach: a helper's
 * `copyFakeAcp` is the tests' that call it, not every importer's of the helper. `exportedPlaces`: each constant it
 * exports that holds a place, by name.
 * @param {string} root @param {string} file @param {string} text  its words (a test's own) or its code (a helper's)
 * @param {boolean} exports  whether what it exports is told apart (a helper's, a fixture's, a script's)
 * @returns {Names & { exported: Map<string, Names>, exportedPlaces: Map<string, string> }}
 */
function namesOf(root, file, text, exports) {
  const dir = dirname(join(root, file));
  /** Constants that hold a place: its own folder, or one from it (`HERE`, `ROOT`, `FIXTURES`). @type {Map<string, string>} */
  const constants = new Map();
  /** @type {Map<string, string>} */
  const exportedPlaces = new Map();
  const fresh = () => ({ named: /** @type {Set<string>} */ (new Set()), places: /** @type {Set<string>} */ (new Set()), built: /** @type {Built[]} */ ([]) });
  const top = fresh();
  /** @type {Map<string, ReturnType<typeof fresh>>} */
  const blocks = new Map();
  /** The export whose block the lines are in. @type {ReturnType<typeof fresh> | null} */
  let block = null;
  const literals = (/** @type {string} */ s) => [...s.matchAll(/(["'])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]);
  /** The place an expression names, where it is built from the file's own place or a constant of it. @param {string} expr */
  const placeOf = (expr) => {
    // Its own place: `new URL("..", import.meta.url)`, or its folder, and what a join of it adds after (`"..", "src"`).
    if (expr.includes("import.meta.url")) {
      const url = /new URL\(\s*(["'])([^"'\n]*)\1\s*,\s*import\.meta\.url\s*\)/.exec(expr);
      return resolve(url ? resolve(dir, url[2]) : dir, ...literals(expr.slice(expr.lastIndexOf("import.meta.url"))));
    }
    const built = BUILT.exec(expr.trim());
    return built && constants.has(built[1]) ? resolve(/** @type {string} */ (constants.get(built[1])), ...literals(built[2])) : null;
  };
  /** A path built on a name the file holds no place for (an import's): its place once the file it is from is read. @param {string} expr @returns {Built | null} */
  const builtOf = (expr) => {
    const built = BUILT.exec(expr.trim());
    return built && !constants.has(built[1]) ? { on: built[1], rest: literals(built[2]) } : null;
  };
  for (const line of text.split("\n")) {
    // An export's block opens at its line, at the margin, as the formatter writes one.
    const opens = exports ? /^export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/.exec(line) : null;
    if (opens) blocks.set(opens[1], (block = fresh()));
    const into = block || top;
    const def = /^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(.+)$/.exec(line);
    const at = def ? placeOf(def[2]) : null;
    const exported = /^\s*export\s/.test(line);
    if (def && at) {
      constants.set(def[1], at);
      into.places.add(at);
      if (exported) exportedPlaces.set(def[1], at);
    }
    const on = def && !at ? builtOf(def[2]) : null;
    if (def && on) into.built.push({ ...on, as: def[1], exported });
    for (const m of line.matchAll(NAMED)) {
      // A relative path is the one file it is from here; any other, by its path's end or its bare name.
      if (RELATIVE.test(m[0])) {
        into.named.add(repoPath(root, resolve(dir, m[0])));
        into.places.add(resolve(dir, m[0]));
      } else into.named.add(stripped(m[0]));
    }
    for (const m of line.matchAll(/(?:path\.)?(?:join|resolve)\(\s*[A-Za-z_$][\w$]*\s*(?:,\s*(["'])[^"'\n]*\1\s*)+\)/g)) {
      const p = placeOf(m[0]);
      const b = p ? null : builtOf(m[0]);
      if (p) into.places.add(p);
      else if (b) into.built.push(b);
    }
    // It closes where its own line ends the statement, or at a line that closes a block at the margin.
    if (block && (opens ? /;\s*$/.test(line) || (/}\s*$/.test(line) && (line.match(/{/g) || []).length <= (line.match(/}/g) || []).length) : /^[}\])]/.test(line))) block = null;
  }
  /** Its places as the project's folder holds them. @param {ReturnType<typeof fresh>} r @returns {Names} */
  const reached = (r) => ({ named: r.named, places: ownPlaces(root, dir, r.places), built: r.built });
  return { ...reached(top), exported: new Map([...blocks].map(([k, r]) => [k, reached(r)])), exportedPlaces };
}
/** A path built on a name: `join(NAME, "a", "b")`, the name and the literals after it. */
const BUILT = /^(?:path\.)?(?:join|resolve)\(\s*([A-Za-z_$][\w$]*)\s*((?:,\s*(["'])[^"'\n]*\3\s*)*)\)/;
/**
 * A file's places as the project's folder holds them, from it: those that exist, within it; the file's own folder, or
 * one it sits in, is no folder it walks.
 * @param {string} root @param {string} dir  the file's folder @param {Iterable<string>} places @returns {string[]}
 */
const ownPlaces = (root, dir, places) =>
  [...places].filter((p) => existsSync(p) && p !== dir && !(dir + sep).startsWith(p.endsWith(sep) ? p : p + sep)).map((p) => repoPath(root, p)).filter((p) => p && !p.startsWith(".."));
/** A path written from where it is read: ./ or ../ ahead. */
const RELATIVE = /^\.\.?[\/\\]/;
/** A named path with forward slashes, without a leading / (an address the page is served at, /ui/harness/app.js). @param {string} p */
const stripped = (p) => p.replace(/\\/g, "/").replace(/^\/+/, "");

/** TypeScript, loaded once a change's phrases are wanted. @type {typeof import("typescript") | null} */
let ts = null;
/**
 * A file of code's phrases: each string literal, and each run of a template's text between its `${}`s, of PHRASE_WORDS
 * words and PHRASE_CHARS characters or more, as the program holds it (its escapes read), by TypeScript's parser.
 * @param {string} file @param {string} text @returns {string[]}
 */
function phrasesOf(file, text) {
  const t = (ts ??= createRequire(import.meta.url)("typescript"));
  /** @type {string[]} */
  const out = [];
  const visit = (/** @type {import("typescript").Node} */ node) => {
    if (t.isStringLiteral(node) || t.isNoSubstitutionTemplateLiteral(node) || t.isTemplateHead(node) || t.isTemplateMiddle(node) || t.isTemplateTail(node))
      if (node.text.length >= PHRASE_CHARS && node.text.trim().split(/\s+/).length >= PHRASE_WORDS) out.push(node.text);
    t.forEachChild(node, visit);
  };
  visit(t.createSourceFile(file, text, t.ScriptTarget.Latest, false, t.ScriptKind.JS));
  return out;
}

/**
 * The words a capture holds: a JSON file's strings, keys and values, each apart, and those of a JSON text within one (a
 * request's body as it was sent), as the program read them; a JSON Lines file's, each line's; any other file's text.
 * @param {string} file @param {string} text
 */
function wordsOf(file, text) {
  if (!/\.jsonl?$/.test(file)) return text;
  /** @type {string[]} */
  const out = [];
  const strings = (/** @type {unknown} */ v) => {
    if (typeof v === "string") {
      out.push(v);
      if (/^\s*[[{]/.test(v))
        try {
          strings(JSON.parse(v));
        } catch {}
    } else if (Array.isArray(v)) for (const x of v) strings(x);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        out.push(k);
        strings(x);
      }
  };
  for (const doc of file.endsWith(".jsonl") ? text.split("\n").filter((l) => l.trim()) : [text])
    try {
      strings(JSON.parse(doc));
    } catch {
      out.push(doc);
    }
  return out.join("\n");
}

/**
 * The test files that cover `changed` (paths from the project's folder), and for each what it covers and how.
 * @param {readonly string[]} changed @param {{ root?: string }} [o]
 * @returns {Map<string, string[]>}  each test file, and its reasons (`<changed> (named|walked|its words in <capture>)
 *   [through <file>]`)
 */
export function coveringTests(changed, { root = ROOT } = {}) {
  const wanted = [...new Set(changed.map((p) => p.replace(/\\/g, "/").replace(/^\.\//, "")))];
  const own = [...filesUnder(root, "test"), ...filesUnder(root, "scripts")].filter((f) => CODE.test(f)).sort();
  const tests = own.filter((f) => f.startsWith("test/") && f.endsWith(".test.js") && !NOT_COVERING.includes(f));
  const ownSet = new Set(own);
  /** @type {Map<string, string>} */
  const texts = new Map();
  /** A file's words, read once. @param {string} f */
  const textOf = (f) => {
    let t = texts.get(f);
    if (t === undefined) texts.set(f, (t = readFileSync(join(root, f), "utf8")));
    return t;
  };
  /** @type {Map<string, ReturnType<typeof namesOf>>} */
  const names = new Map();
  /**
   * A file's names, read once: a test's from its words, a helper's, fixture's or script's from its code; with the
   * places it builds on those the files it imports export.
   * @param {string} f
   */
  const of = (f) => {
    let n = names.get(f);
    if (!n) {
      const test = f.endsWith(".test.js");
      names.set(f, (n = namesOf(root, f, test ? textOf(f) : codeOf(textOf(f)), !test)));
      placesBuilt(f, n);
    }
    return n;
  };
  /** @type {Map<string, boolean>} */
  const said = new Map();
  /** Whether a file's words name an export of another's. @param {string} f @param {string} k */
  const namesExport = (f, k) => {
    let yes = said.get(`${f}\n${k}`);
    if (yes === undefined) said.set(`${f}\n${k}`, (yes = new RegExp(`(?<![\\w$])${k.replace(/\$/g, "\\$")}(?![\\w$])`).test(textOf(f))));
    return yes;
  };
  /**
   * Adds to a file's places those it builds on a place a file it imports exports (`join(FIXTURES, "golden",
   * "expected")`, FIXTURES test/helpers/app.js's) or on a constant so built, and to what it exports, its constants so
   * built.
   * @param {string} f @param {ReturnType<typeof namesOf>} n
   */
  const placesBuilt = (f, n) => {
    const all = [n, ...n.exported.values()];
    if (!all.some((r) => r.built.length)) return;
    /** Each name a place, as the files it imports export it. @type {Map<string, string>} */
    const known = new Map();
    for (const h of n.places) if (h !== f && CODE.test(h) && ownSet.has(h)) for (const [k, p] of of(h).exportedPlaces) if (namesExport(f, k)) known.set(k, p);
    const placeOf = (/** @type {Built} */ b) => {
      const base = known.get(b.on);
      return base === undefined ? null : resolve(base, ...b.rest);
    };
    for (let grew = true; grew; ) {
      grew = false;
      for (const b of all.flatMap((r) => r.built)) {
        const p = placeOf(b);
        if (!p || !b.as || known.has(b.as)) continue;
        known.set(b.as, p);
        if (b.exported) n.exportedPlaces.set(b.as, p);
        grew = true;
      }
    }
    const dir = dirname(join(root, f));
    for (const r of all) for (const p of ownPlaces(root, dir, r.built.flatMap((b) => placeOf(b) ?? []))) if (!r.places.includes(p)) r.places.push(p);
  };
  /** Whether a named path is `file`: its whole path, its path's end, or its bare name. @param {string} name @param {string} file */
  const isFile = (name, file) => file === name || (name.includes("/") ? file.endsWith(`/${name}`) : file.slice(file.lastIndexOf("/") + 1) === name);
  /**
   * What a file the test reaches names for it: its own names, and those of each of its exports a file of the test's
   * names. @param {string} g @param {readonly string[]} closure @returns {Names[]}
   */
  const namesFor = (g, closure) => [of(g), ...[...of(g).exported].filter(([k]) => closure.some((h) => h !== g && namesExport(h, k))).map(([, r]) => r)];
  /** The test and scripts files a file reaches: what it imports or starts by its own place, and through the exports it names. */
  const reach = (/** @type {string} */ f) => {
    const out = of(f).places.filter((p) => CODE.test(p) && ownSet.has(p));
    for (const g of out.slice()) for (const [k, r] of of(g).exported) if (namesExport(f, k)) for (const p of r.places) if (CODE.test(p) && ownSet.has(p)) out.push(p);
    return out;
  };
  /** @type {Map<string, string[]>} */
  const capturesAt = new Map();
  /**
   * The captures a place holds: a data file of test/, or each under a folder of test/ that holds no code — one that
   * does (test/fixtures) is a folder a test names to reach a file of it, not one whose every file it reads.
   * @param {string} p
   */
  const captures = (p) => {
    let out = capturesAt.get(p);
    if (!out) {
      const files = !p.startsWith("test/") ? [] : DATA.test(p) ? [p] : filesUnder(root, p);
      capturesAt.set(p, (out = files.some((f) => CODE.test(f)) ? [] : files.filter((f) => DATA.test(f))));
    }
    return out;
  };
  /** @type {Map<string, string>} */
  const words = new Map();
  /** A capture's words, read once. @param {string} f */
  const wordsAt = (f) => {
    let w = words.get(f);
    if (w === undefined) words.set(f, (w = wordsOf(f, textOf(f))));
    return w;
  };
  /** @type {Map<string, string[]>} */
  const phrases = new Map();
  /** A changed file's phrases, read once: none where it is not code or is gone. @param {string} f */
  const phrasesAt = (f) => {
    let out = phrases.get(f);
    if (!out) phrases.set(f, (out = CODE.test(f) && existsSync(join(root, f)) ? phrasesOf(f, textOf(f)) : []));
    return out;
  };
  /** The capture among a file's places that holds a phrase of `file`'s, if one does. @param {string} file @param {readonly Names[]} all */
  const heldIn = (file, all) => {
    const at = [...new Set(all.flatMap((n) => n.places.flatMap(captures)))].sort();
    if (!at.length || !phrasesAt(file).length) return "";
    return at.find((c) => phrasesAt(file).some((p) => wordsAt(c).includes(p))) || "";
  };
  /** @type {Map<string, string[]>} */
  const covers = new Map();
  for (const t of tests) {
    /** The test, and the helpers, fixtures and scripts it starts from: each once. @type {string[]} */
    const closure = [t];
    for (let i = 0; i < closure.length; i++) for (const g of reach(closure[i])) if (!closure.includes(g)) closure.push(g);
    const each = closure.map((g) => /** @type {const} */ ([g === t ? "" : ` through ${g}`, namesFor(g, closure)]));
    /** @type {string[]} */
    const why = [];
    for (const file of wanted) {
      if (file === t) {
        why.push(`${file} (the test itself)`);
        continue;
      }
      const how = each
        .map(([by, all]) => {
          if (all.some((n) => [...n.named].some((name) => isFile(name, file)) || n.places.includes(file))) return `${file} (named${by})`;
          if (all.some((n) => n.places.some((p) => file.startsWith(`${p}/`)))) return `${file} (walked${by})`;
          const held = heldIn(file, all);
          return held ? `${file} (its words in ${held}${by})` : "";
        })
        .find(Boolean);
      if (how) why.push(how);
    }
    if (why.length) covers.set(t, why);
  }
  return covers;
}

/** What git says changed. @param {string[]} args @param {string} root */
const gitNames = (args, root) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" })
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

/** The change the command line names. @param {string[]} argv @param {string} root */
export function changeOf(argv, root = ROOT) {
  const at = (/** @type {string} */ flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] || "" : null;
  };
  const files = argv.filter((a, i) => !a.startsWith("--") && !["--since", "--commit"].includes(argv[i - 1] || ""));
  if (files.length) return files;
  const commit = at("--commit");
  if (commit) return gitNames(["diff-tree", "--no-commit-id", "--name-only", "-r", commit], root);
  const since = at("--since");
  return [...new Set([...gitNames(["diff", "--name-only", since || "HEAD"], root), ...gitNames(["ls-files", "--others", "--exclude-standard"], root)])];
}

/** A command run to its end, its output kept in `log`: its exit code. @param {string[]} args @param {string} log @param {(line: string) => void} [onLine] */
function runTo(args, log, onLine = () => {}) {
  const out = createWriteStream(log, { flags: "a" });
  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [child.stdout, child.stderr])
    createInterface({ input: s }).on("line", (line) => {
      out.write(`${line}\n`);
      onLine(line);
    });
  return new Promise((done) => child.on("close", (code, signal) => out.end(() => done(code ?? (signal ? 1 : 0)))));
}

async function main() {
  const argv = process.argv.slice(2);
  for (const a of argv.filter((x) => x.startsWith("--"))) if (!["--since", "--commit", "--why", "--run"].includes(a)) {
    process.stderr.write(`covering-tests: no option ${a}: node scripts/covering-tests.mjs [files…] [--since <ref>] [--commit <ref>] [--why] [--run]\n`);
    process.exit(2);
  }
  const changed = changeOf(argv);
  const covers = coveringTests(changed);
  const tests = [...covers.keys()].sort();
  if (!argv.includes("--run")) {
    for (const t of tests) process.stdout.write(argv.includes("--why") ? `${t}\n${covers.get(t)?.map((w) => `  ${w}`).join("\n")}\n` : `${t}\n`);
    process.stderr.write(`covering-tests: ${changed.length} changed file${changed.length === 1 ? "" : "s"}, ${tests.length} test file${tests.length === 1 ? "" : "s"}\n`);
    return;
  }
  const log = join(tmpdir(), `filament-covering-${process.pid}.log`);
  process.stdout.write(`covering-tests: ${changed.length} changed, ${tests.length} test files; the typecheck first. Its log: ${log}\n`);
  const typed = await runTo(["--max-old-space-size=6144", join(ROOT, "node_modules", "typescript", "bin", "tsc"), "--noEmit", "-p", "tsconfig.json"], log, (l) => process.stdout.write(`${l}\n`));
  if (typed !== 0) {
    process.stdout.write(`covering-tests: the typecheck failed (exit ${typed}): no test runs\n`);
    process.exit(typed);
  }
  if (!tests.length) return void process.stdout.write("covering-tests: the typecheck passed; no test file covers the change\n");
  process.stdout.write(`covering-tests: the typecheck passed; ${tests.length} test files\n`);
  /** @type {string[]} */
  const failed = [];
  /** @type {Record<string, string>} */
  const counts = {};
  const code = await runTo([join(ROOT, "scripts", "test.mjs"), ...tests], log, (line) => {
    const count = /^ℹ (tests|pass|fail|cancelled|skipped|todo) (\d+)/.exec(line);
    if (count) counts[count[1]] = count[2];
    // A failure as the runner names it: once, at its first word.
    const fail = /^\s*✖ (.+?)(?: \(\d[\d.]*m?s\))?$/.exec(line);
    if (fail && !failed.includes(fail[1]) && fail[1] !== "failing tests:") failed.push(fail[1]);
  });
  const besides = ["cancelled", "skipped", "todo"].filter((k) => Number(counts[k])).map((k) => `, ${counts[k]} ${k}`).join("");
  process.stdout.write(`covering-tests: ${counts.tests ?? "?"} tests, ${counts.pass ?? "?"} pass, ${counts.fail ?? "?"} fail${besides}\n`);
  for (const f of failed) process.stdout.write(`  failed: ${f}\n`);
  process.exit(code);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
