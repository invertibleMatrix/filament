#!/usr/bin/env node
// `npm run test:covering`: the test files that cover a change, for a change's covering run (the typecheck and those
// files, not the whole suite). A test covers a file it names (an import, a file it reads, its own words on what it
// tests: by its path's end, or by its bare name — 86f502a15's covering run missed left-bar.test.js, which reads
// sidebar.js as src("sidebar.js"); a file of re-exports alone it names, as src/memory-brain.js, names what that opens
// onto), or a folder it walks (ratchets.test.js, every source file's map row), whether the
// test does it or the helpers, fixtures and scripts it starts from test/ and scripts/ — their code, not their comments.
// A path a helper exports (`FAKE_ACP_AGENT`) is covered only by the tests that name it, and one a file builds on it
// (`join(FIXTURES, "golden", "expected")`) is the file's own. Its own folder, or one it sits in, is where its paths
// start, not a folder it walks, unless a walking call reads it: fs's readdir, opendir or glob, or a function of the
// file's own that makes one (helpers-clock.test.js reads every file of test/ for its rules, clean-slate.test.js each
// of a list of folders, test/ among them). Following imports on into src/ would not do: a test that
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
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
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
 * one it sits in, is where its paths start, not a folder it walks (one a walking call reads is said by walksOf).
 * @param {string} root @param {string} dir  the file's folder @param {Iterable<string>} places @returns {string[]}
 */
const ownPlaces = (root, dir, places) =>
  [...places].filter((p) => existsSync(p) && p !== dir && !(dir + sep).startsWith(p.endsWith(sep) ? p : p + sep)).map((p) => repoPath(root, p)).filter((p) => p && !p.startsWith(".."));
/** A path written from where it is read: ./ or ../ ahead. */
const RELATIVE = /^\.\.?[\/\\]/;
/** One re-export of a file from here: `export * from`, `export * as x from`, `export { a, b as c } from`. */
const REEXPORT = /export\s+(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s+from\s+(["'])(\.\.?\/[^"'\n]+)\1\s*;?/g;
/** Code that is re-exports and nothing else: a door to the files it names. */
const DOOR = new RegExp(`^(?:\\s*${REEXPORT.source})+\\s*$`);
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

/** fs's calls that read a folder: the first thing handed them. */
const READS = new Set(["readdir", "readdirSync", "opendir", "opendirSync"]);
/** fs's calls that walk a folder by a pattern: from their `cwd`, or the folder the tests run in (the project's). */
const GLOBS = new Set(["glob", "globSync"]);
/** An array's methods that hand their callback each element. */
const EACH = new Set(["map", "flatMap", "forEach", "filter", "some", "every", "find"]);
/** The most values an expression may be and still be said: a join of lists past it names no folder in particular. */
const MANY = 64;

/**
 * The folders a file's code walks, from the project's folder, by where each walk is: "" at the file's top, an export's
 * name in its block. A walk is a call of fs's readdir, opendir or glob, or of a function of the file's own that makes
 * one, on a folder the code says: a literal (from the project's folder, where the tests run), the file's own place
 * (`import.meta.url`, a URL from it), a constant of those, a join or resolve of them, what a call hands a parameter, or
 * each of a literal list a loop or an array's callback goes over (`["src", "scripts"].flatMap((d) =>
 * readdirSync(join(root, d)))`). The file's own folder, or one it sits in, is a folder it walks here as any other; a
 * path built on it and never read whole (`join(HERE, "fixtures", "x.json")`) is no walk.
 * @param {string} root @param {string} file @param {string} text @returns {Map<string, string[]>}
 */
function walksOf(root, file, text) {
  /** @type {Map<string, string[]>} */
  const out = new Map();
  if (!/\b(?:readdir|opendir|glob)(?:Sync)?\b/.test(text)) return out;
  const t = (ts ??= createRequire(import.meta.url)("typescript"));
  const own = join(root, file);
  const sf = t.createSourceFile(file, text, t.ScriptTarget.Latest, true, t.ScriptKind.JS);
  /** @typedef {import("typescript").Node} Node @typedef {import("typescript").Expression} Expr */
  /** @typedef {import("typescript").SignatureDeclaration} Fn */
  /** What a walk hands each parameter of the functions it is in: the values, or null where its code does not say. @typedef {Map<Node, string[] | null>} Env */
  /** @typedef {{ value: Expr | undefined } | { fn: Fn } | { param: Fn, i: number } | { each: Expr } | { named: string, from?: string } | null} Decl */
  /** @type {Map<Node, Decl>} */
  const decls = new Map();
  /**
   * The nearest declaration of a name where it is used, looked for once: a constant's value, a function, a parameter,
   * a loop's variable, a name imported or taken out of an object (`const { readdirSync } = await import("node:fs")`).
   * @param {import("typescript").Identifier} id
   * @returns {Decl}
   */
  const declOf = (id) => {
    let d = decls.get(id);
    if (d === undefined) decls.set(id, (d = declared(id)));
    return d;
  };
  /** @param {import("typescript").Identifier} id @returns {Decl} */
  const declared = (id) => {
    const name = id.text;
    for (let n = id.parent; n; n = n.parent) {
      if (t.isFunctionLike(n)) {
        const i = n.parameters.findIndex((p) => t.isIdentifier(p.name) && p.name.text === name);
        if (i >= 0) return { param: n, i };
      }
      if (t.isForOfStatement(n) && t.isVariableDeclarationList(n.initializer) && n.initializer.declarations.some((d) => t.isIdentifier(d.name) && d.name.text === name)) return { each: n.expression };
      if (!(t.isBlock(n) || t.isSourceFile(n) || t.isCaseClause(n) || t.isDefaultClause(n))) continue;
      for (const s of n.statements) {
        if (t.isFunctionDeclaration(s) && s.name?.text === name) return { fn: s };
        if (t.isImportDeclaration(s) && t.isStringLiteral(s.moduleSpecifier) && s.importClause?.namedBindings && t.isNamedImports(s.importClause.namedBindings)) {
          const bound = s.importClause.namedBindings.elements.find((e) => e.name.text === name);
          if (bound) return { named: (bound.propertyName ?? bound.name).text, from: s.moduleSpecifier.text };
        }
        if (!t.isVariableStatement(s) || !(s.declarationList.flags & t.NodeFlags.Const)) continue;
        for (const d of s.declarationList.declarations) {
          if (t.isIdentifier(d.name) && d.name.text === name) return { value: d.initializer };
          const el = t.isObjectBindingPattern(d.name) ? d.name.elements.find((e) => t.isIdentifier(e.name) && e.name.text === name) : undefined;
          if (el) return { named: (el.propertyName && t.isIdentifier(el.propertyName) ? el.propertyName : /** @type {import("typescript").Identifier} */ (el.name)).text };
        }
      }
    }
    return null;
  };
  /** Each way of taking one of each list's, while they are few: null where a list is unknown, or they are many. @param {(string[] | null)[]} lists */
  const ways = (lists) => {
    /** @type {string[][]} */
    let all = [[]];
    for (const l of lists) {
      if (!l) return null;
      all = all.flatMap((w) => l.map((v) => [...w, v]));
      if (all.length > MANY) return null;
    }
    return all;
  };
  /** @type {Record<string, (...a: string[]) => string>} */
  const PATHS = { join, resolve: (...a) => resolve(root, ...a), dirname, fileURLToPath: (u) => fileURLToPath(u) };
  /** The constants whose value is being read: one read again within its own is unknown. @type {Set<Node>} */
  const reading = new Set();
  /** A constant's value, read once at a time. @param {Expr} e @param {(e: Expr) => string[] | null} read */
  const valueOf = (e, read) => {
    if (reading.has(e)) return null;
    reading.add(e);
    try {
      return read(e);
    } finally {
      reading.delete(e);
    }
  };
  /**
   * The strings an expression may be, where the code says: one of them each time it runs; null where it does not say.
   * @param {Expr} e @param {Env} env @returns {string[] | null}
   */
  const values = (e, env) => {
    if (t.isParenthesizedExpression(e)) return values(e.expression, env);
    if (t.isStringLiteral(e) || t.isNoSubstitutionTemplateLiteral(e)) return [e.text];
    if (t.isTemplateExpression(e)) {
      const all = ways(e.templateSpans.map((s) => values(s.expression, env)));
      return all && all.map((w) => e.head.text + w.map((v, i) => v + e.templateSpans[i].literal.text).join(""));
    }
    if (t.isPropertyAccessExpression(e) && t.isMetaProperty(e.expression))
      return e.name.text === "url" ? [pathToFileURL(own).href] : e.name.text === "dirname" ? [dirname(own)] : e.name.text === "filename" ? [own] : null;
    if (t.isIdentifier(e)) {
      const d = declOf(e);
      if (!d) return null;
      if ("value" in d) return d.value ? valueOf(d.value, (v) => values(v, env)) : null;
      if ("param" in d) return env.has(d.param.parameters[d.i]) ? /** @type {string[] | null} */ (env.get(d.param.parameters[d.i])) : d.i === 0 ? eachOf(d.param, env) : null;
      return "each" in d ? list(d.each, env) : null;
    }
    if (t.isCallExpression(e)) {
      const c = e.expression;
      if (t.isPropertyAccessExpression(c) && c.expression.getText(sf) === "process" && c.name.text === "cwd") return [root];
      const f = t.isIdentifier(c) ? c.text : t.isPropertyAccessExpression(c) && /^(?:path|posix|win32)$/.test(c.expression.getText(sf)) ? c.name.text : "";
      const all = Object.hasOwn(PATHS, f) ? ways(e.arguments.map((a) => values(a, env))) : null;
      try {
        return all && all.map((w) => PATHS[f](...w));
      } catch {
        return null;
      }
    }
    if (t.isNewExpression(e) && t.isIdentifier(e.expression) && e.expression.text === "URL") {
      const all = ways((e.arguments || []).map((a) => values(a, env)));
      try {
        return all && all.map((w) => new URL(w[0], w[1]).href);
      } catch {
        return null;
      }
    }
    return null;
  };
  /** The strings a list holds, where the code says: a literal array, or a constant of one. @param {Expr} e @param {Env} env @returns {string[] | null} */
  const list = (e, env) => {
    if (t.isParenthesizedExpression(e)) return list(e.expression, env);
    if (t.isIdentifier(e)) {
      const d = declOf(e);
      return d && "value" in d && d.value ? valueOf(d.value, (v) => list(v, env)) : null;
    }
    if (!t.isArrayLiteralExpression(e)) return null;
    /** @type {string[]} */
    const all = [];
    for (const el of e.elements) {
      const v = t.isSpreadElement(el) ? list(el.expression, env) : values(el, env);
      if (!v) return null;
      all.push(...v);
    }
    return all;
  };
  /** A callback's element: each of the literal list whose method it is handed to (`["a", "b"].flatMap((d) => …)`). @param {Fn} fn @param {Env} env */
  const eachOf = (fn, env) => {
    const call = fn.parent;
    return t.isCallExpression(call) && call.arguments[0] === fn && t.isPropertyAccessExpression(call.expression) && EACH.has(call.expression.name.text) ? list(call.expression.expression, env) : null;
  };
  /** The name of the fs call a callee is: one imported from fs or taken out of it, or any object's method of that name. @param {Expr} c */
  const fsCall = (c) => {
    if (t.isPropertyAccessExpression(c)) return c.name.text;
    if (!t.isIdentifier(c)) return "";
    const d = declOf(c);
    if (!d) return c.text;
    if (!("named" in d)) return "";
    return d.from === undefined || /^(?:node:)?fs(?:\/promises)?$/.test(d.from) ? d.named : "";
  };
  /** The function of the file's own a callee is, if it is one. @param {Expr} c @returns {Fn | null} */
  const fnOf = (c) => {
    const d = t.isIdentifier(c) ? declOf(c) : null;
    if (d && "fn" in d) return d.fn;
    return d && "value" in d && d.value && (t.isArrowFunction(d.value) || t.isFunctionExpression(d.value)) ? d.value : null;
  };
  /** @type {Map<Node, import("typescript").CallExpression[]>} */
  const calls = new Map();
  /** The calls a function makes, its own functions' among them. @param {Fn} fn */
  const callsIn = (fn) => {
    let found = calls.get(fn);
    if (!found) {
      /** @type {import("typescript").CallExpression[]} */
      const all = (found = []);
      const visit = (/** @type {Node} */ n) => {
        if (t.isCallExpression(n)) all.push(n);
        t.forEachChild(n, visit);
      };
      t.forEachChild(fn, visit);
      calls.set(fn, found);
    }
    return found;
  };
  /** The functions of the file's own that walk a folder, once asked. @type {Set<Node> | null} */
  let walkers = null;
  /** Whether a function of the file's own walks a folder: it calls fs's read or glob, or a function of the file's that does. @param {Fn} fn */
  const walks = (fn) => {
    if (!walkers) {
      /** @type {Fn[]} */
      const fns = [];
      const visit = (/** @type {Node} */ n) => {
        if (t.isFunctionDeclaration(n) || t.isArrowFunction(n) || t.isFunctionExpression(n)) fns.push(n);
        t.forEachChild(n, visit);
      };
      visit(sf);
      const found = (walkers = new Set(fns.filter((f) => callsIn(f).some((c) => READS.has(fsCall(c.expression)) || GLOBS.has(fsCall(c.expression))))));
      for (let grew = true; grew; ) {
        grew = false;
        for (const f of fns)
          if (!found.has(f) && callsIn(f).some((c) => found.has(/** @type {Node} */ (fnOf(c.expression))))) {
            found.add(f);
            grew = true;
          }
      }
    }
    return walkers.has(fn);
  };
  /** Each function's walks by what it was handed, its parameters' and those of the functions it is in. @type {Map<Fn, Map<string, string[]>>} */
  const handed = new Map();
  /** A pattern's folder: its segments before the first that has a wildcard. @param {string} p */
  const fixed = (p) => {
    const parts = p.split(/[\\/]/);
    const i = parts.findIndex((s) => /[*?[\]{}()!]/.test(s));
    return (i < 0 ? parts : parts.slice(0, i)).join("/");
  };
  /**
   * The folders a call walks, as the code says them: fs's read of one, its glob's, or each its call of a function of
   * the file's own makes with what it hands its parameters.
   * @param {import("typescript").CallExpression} call @param {Env} env
   * @param {readonly Fn[]} through  the functions of the file's the walk is in, each once
   * @returns {string[]}
   */
  const walked = (call, env, through) => {
    const name = fsCall(call.expression);
    const [first, options] = call.arguments;
    if (READS.has(name)) return (first && values(first, env)) || [];
    if (GLOBS.has(name)) {
      const cwd = options && t.isObjectLiteralExpression(options) ? options.properties.find((p) => p.name && t.isIdentifier(p.name) && p.name.text === "cwd") : undefined;
      const from = !cwd ? [root] : t.isPropertyAssignment(cwd) ? values(cwd.initializer, env) : t.isShorthandPropertyAssignment(cwd) ? values(cwd.name, env) : null;
      const patterns = first && (t.isArrayLiteralExpression(first) ? list(first, env) : values(first, env));
      try {
        return (from && patterns && from.flatMap((f) => patterns.map((p) => join(f.startsWith("file:") ? fileURLToPath(f) : f, fixed(p))))) || [];
      } catch {
        return [];
      }
    }
    const fn = fnOf(call.expression);
    if (!fn || through.includes(fn) || !walks(fn)) return [];
    /** What its code can name: its parameters, and those of the functions it is in. @type {Env} */
    const inner = new Map();
    for (let n = fn.parent; n; n = n.parent) if (t.isFunctionLike(n)) for (const p of n.parameters) if (env.has(p)) inner.set(p, env.get(p) ?? null);
    fn.parameters.forEach((p, i) => inner.set(p, call.arguments[i] ? values(call.arguments[i], env) : p.initializer ? values(p.initializer, env) : null));
    // Handed nothing known, its walks are those its own calls make as they stand, each read where it is.
    if (![...inner.values()].some(Boolean)) return [];
    const key = JSON.stringify([...inner].map(([p, v]) => [p.pos, v]));
    let seen = handed.get(fn);
    if (!seen) handed.set(fn, (seen = new Map()));
    let at = seen.get(key);
    if (!at) seen.set(key, (at = callsIn(fn).flatMap((c) => walked(c, inner, [...through, fn]))));
    return at;
  };
  /** A walked value as a folder of the project's, from its folder: "" where it is none. @param {string} v */
  const folderOf = (v) => {
    let p;
    try {
      p = v.startsWith("file:") ? fileURLToPath(v) : resolve(root, v);
    } catch {
      return "";
    }
    const r = repoPath(root, p);
    return r && !r.startsWith("..") && !isAbsolute(r) && statSync(p, { throwIfNoEntry: false })?.isDirectory() ? r : "";
  };
  /** The export whose block a node is in, by its name: "" for none. @param {Node} n */
  const exportOf = (n) => {
    while (n.parent && !t.isSourceFile(n.parent)) n = n.parent;
    if (!(t.canHaveModifiers(n) && t.getModifiers(n)?.some((m) => m.kind === t.SyntaxKind.ExportKeyword))) return "";
    if ((t.isFunctionDeclaration(n) || t.isClassDeclaration(n)) && n.name) return n.name.text;
    const d = t.isVariableStatement(n) ? n.declarationList.declarations[0] : undefined;
    return d && t.isIdentifier(d.name) ? d.name.text : "";
  };
  const visit = (/** @type {Node} */ n) => {
    if (t.isCallExpression(n)) {
      const at = [...new Set(walked(n, new Map(), []).map(folderOf))].filter(Boolean);
      if (at.length) {
        const k = exportOf(n);
        out.set(k, [...new Set([...(out.get(k) || []), ...at])]);
      }
    }
    t.forEachChild(n, visit);
  };
  visit(sf);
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
   * folders it walks, its own among them, and the places it builds on those the files it imports export.
   * @param {string} f
   */
  const of = (f) => {
    let n = names.get(f);
    if (!n) {
      const test = f.endsWith(".test.js");
      names.set(f, (n = namesOf(root, f, test ? textOf(f) : codeOf(textOf(f)), !test)));
      for (const [k, at] of walksOf(root, f, textOf(f))) {
        const into = (!test && n.exported.get(k)) || n;
        for (const p of at) if (!into.places.includes(p)) into.places.push(p);
      }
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
  /** @type {Map<string, string[]>} */
  const opened = new Map();
  /**
   * What a named file opens onto: one whose code is re-exports alone (`export * from "./services/memory/brain.js"`, a
   * module moved with its old path kept) stands for each file it re-exports, and through a door to a door, for both; a
   * test that names it uses what they hold. Any other file, none. @param {string} f @returns {string[]}
   */
  const doorTo = (f) => {
    let out = opened.get(f);
    if (out) return out;
    opened.set(f, (out = []));
    if (!CODE.test(f) || f.startsWith("test/") || !existsSync(join(root, f))) return out;
    const code = codeOf(textOf(f));
    if (!DOOR.test(code)) return out;
    for (const m of code.matchAll(REEXPORT)) {
      const to = repoPath(root, resolve(dirname(join(root, f)), m[2]));
      for (const t of [to, ...doorTo(to)]) if (!out.includes(t)) out.push(t);
    }
    return out;
  };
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
          const door = all.flatMap((n) => [...n.named]).find((name) => doorTo(name).includes(file));
          if (door) return `${file} (named as ${door}${by})`;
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
