// @ts-check
// Which commands only read (HarnessV3-Launch LD-D11): the foreground `bash` hand runs one without asking, in every mode
// but Full access, which runs everything (Edit mode alone until HarnessV3-AtHome AH-F2). Asking before `wc -c` taught
// the developer to click Allow without reading.
//
// The reader is conservative: what it cannot read asks, as every command did before — read-only refuses it — and the
// question or the refusal says why.
// - Only a real bash reads the command this way (Git Bash, bash, sh), or zsh, which reads this syntax as bash does but
//   for a word that starts with `=`: cmd.exe's and PowerShell's quoting is another language, and a reader that guessed at
//   it would not be conservative. PowerShell has a reader of its own (read-only-powershell.js, HarnessV4_Tasks C10).
// - The syntax (shell-words.js): words; single quotes; double quotes holding no backtick and no `$` that expands (one before a `"`, a
//   space or another character that starts no expansion in bash or zsh is itself, as in `grep "end$"`); `$?`, the last command's exit status,
//   which expands to digits alone and reads as `0` (`echo "exit: $?"`, HarnessV3-TaskGraph-v2 TG2-D44's drive), quoted
//   or not; a name the command itself sets to words written in it (`F=src/x.js; cat $F`) — every other `$` is a variable of
//   the environment or a substitution; a backslash escaping one character; brace expansions (`src/{a,b}.js`), groups and
//   `for` loops over words or a wildcard, each read as every command it comes to;
//   `;`, `&&`, `||`, `|` and line breaks between commands; output only to /dev/null (`>`, `>>`, `1>`, `2>`), `2>&1`,
//   `>&2`. A `~` inside a word is a letter (`HEAD~3`); one that starts it, or follows a `=` or `:`, is a home folder.
// - The programs: ls, cat, head, tail, wc, du, grep, rg, sed, awk, find, cut, paste, sort, uniq, tr, od, diff, cmp, fold, nl,
//   file, the checksums, which, pwd, echo and printf, each with only the options known to read — none that follows links, runs or writes something, reads names or patterns from a
//   file, or never ends (`tail -f`) —, sed only with a script that picks lines to print (`sed -n '1,80p'`) or replaces text
//   in what it prints (`s/a/b/g`), awk with a program that opens and runs nothing (`awkReads`), and uniq
//   with one operand at most (a second is the file it writes). A variable of the environment stays refused: one the person
//   passes to commands may hold a secret. Each option is read as its program reads it — a value from the next word,
//   one only joined (`-U5`, `--color=auto`), or none; where programs of one name differ (GNU's and BSD's), as the one
//   that takes no next word — and a next word that starts with `-` is a value only where its program takes one so
//   (`grep -e -x`): read wrong, a word passes unread that the program reads as an option or a path. On macOS, whose
//   programs are BSD's, a command line is read as BSD's reads it too where it reads no option after its first operand
//   (ls, cat, head, tail, wc, du, sed, cut): every word after that operand is an operand too, a file it reads.
//   `cd <folder>` may come first, before the commands it runs in. Joined by `&&`, then `&&` and `|` only, nothing runs
//   if the cd fails; joined otherwise (`;`, `||`, a line break), the rest may run in the working folder, so each later
//   command is read from both folders (AH-F2). A `cd` piped into a command does not move it.
// - A toolchain asked its version (HarnessV3-FailurePoints §8 item 4): one of a table, with one of its own version
//   flags and nothing else (`node -v`) — not any program: the PATH holds programs with windows of their own, and to
//   many `-v` means verbose. None whose launcher acts on a file in the folder (rustup's cargo installs the toolchain a
//   rust-toolchain.toml names, corepack's yarn the version package.json names). It must be found on the PATH, a file
//   Filament can read: a Windows app alias, which may open the Store, is none.
// - What the machine is (x93): uname, sw_vers, arch, hostname, date, nproc, whoami and id, each with only the flags known
//   to print and no operand — `hostname <name>` sets the machine's name, `date <time>` the clock, and macOS's
//   `arch -arm64 <program>` runs a program —, date with one +FORMAT besides, and GNU's date with -d, the time it prints.
// - git's reading forms (§8 item 4; `GIT_FORM_NAMES`), each with the options known to only read — never `--output`,
//   `--no-index`, `--ext-diff`, grep's `-O` (it runs a pager), nor `-c` or `--git-dir` before the form — and
//   every operand read as a path inside. git runs the commands its config names (core.fsmonitor, a filter, a diff
//   driver): a repository whose own config names one is asked for, since it came with the folder (repo-programs.js).
//   And git runs only in the working folder itself, which holds its own `.git`: a write into `.git` asks in every
//   mode (agent/tools.js `intoGit`), and in any other folder files the agent wrote could pass for a repository — a
//   bare one is a few files. Or at the top of a worktree of that same repository that the run reads — named by one `-C`
//   before the form, or a `cd` — which a run that only reads is handed (the owner's of 11-09: a Reviewer could not size
//   or status the repository's worktrees): git's own records tie its `.git` to the working folder's git folder, whose
//   config it runs with, and those records lie outside the working folder or in its own `.git`.
// - The paths: every one a program reads resolves inside the working folder through the hands' fence (real paths: a
//   link that leads out asks). `..` only at a path's start: after a name the system resolves it through links, where
//   the fence reads it by its letters. Read for a run whose reads land anywhere (`anywhere`: one held to reading — a
//   Reviewer — in a chat whose agent reads anywhere, the owner's of 11-26), a path and a `cd` may be outside too, and
//   reached through links; the rest stands as written here, git's folder and the programs' with it.
// - The globs: none in a part that starts with `.` or `[` (either could match `..`), no `**`, from
//   folders that hold no link, since the shell picks the names; one before a path's last part (`src/*/index.js`) is
//   followed into each folder it may pick, `LOOKS_MOST` of them a command. A glob that starts a word comes after `--`: the
//   agent can name a file `--pre=x`, and `rg foo *` would hand it to rg as an option. In a long option's value after
//   its `=` (`grep --include=*.js`) a glob stays that option, whatever names it expands into — never in the option
//   that gives the pattern.
// - The programs themselves: the shell must find each one before any folder the agent could write to (inside the
//   working folder, or relative to the folder a command runs in), where its own file could stand in for it.
// - For another machine's agents (`agentsDevice`): Filament's own command line is no read, nor is a path in a
//   repository's own `.git` or in a credentials folder inside their folder (fs-fence.js `keptFromAgents`, by its names
//   and where the filesystem resolves it), nor a search that reads every file below a folder that holds one where it
//   walks (`grep -r`; `rg`, whose own walk passes over hidden names unless a glob or an ignore file's `!` rule lets it
//   in). A listing or a sizing of such a tree (`ls -R`, `find`, `du`) names files and reads none.
import { accessSync, closeSync, constants, existsSync, lstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { PAST_KEPT_WORDS, holdsKept, keptPast, keptWords, landsAt, resolveInside, walksIntoPast } from "./fs-fence.js";
import { RUNTIME } from "../../core/runtime.js";
import { programNamed } from "./repo-programs.js";
import { readShell, setBy, setsFirst, stepsOf } from "./shell-words.js";

/** @typedef {{ ok: true } | { ok: false, why: string }} Verdict */
/** @typedef {import("../../core/runtime.js").Runtime} Runtime */
/** A word as the program receives it, and where its unquoted glob characters stand. @typedef {import("./shell-words.js").Word} Word */
/** Where the command stands: the working folder (and its real path), the folder a command runs in, the shell's kind,
 * the folders added to it that a read may also land in (`readsAt`), and whether it runs for another machine's agents
 * (`theirs`: fs-fence.js `keptFromAgents`), whether its reads land anywhere (`anywhere`) but where fs-fence.js
 * `keptPast` keeps a read past the working folder (`past`: the person's own agent outside Full access), whether its
 * programs are BSD's (`bsd`: macOS's), the runtime Filament runs on (`runtime`, core/runtime.js), and how many folders
 * its wildcards may still have looked at (`looks`).
 * @typedef {{ root: string, realRoot: string, cwd: string, gitBash: boolean, reads: readonly Added[], theirs: boolean, anywhere: boolean, past: boolean, bsd: boolean, runtime?: Runtime, looks: { left: number } }} Place */
/** A folder added to the working folder (`loop.addedFolders`, and a run that only reads its repository's worktrees), by
 * its letters and by its real path. @typedef {{ dir: string, real: string }} Added */
/** A folder the shell searches for a program; `note` when no program may be looked for past it. @typedef {{ dir: string, note?: string }} Searched */

/** @type {Verdict} */
const YES = Object.freeze({ ok: true });
/** @param {string} why @returns {{ ok: false, why: string }} */
const no = (why) => ({ ok: false, why });

const BASHES = new Set(["git-bash", "bash", "sh", "zsh"]);
/** Bash's own: no PATH lookup finds these. */
const BUILTINS = new Set(["echo", "printf", "pwd"]);
/** bash's PATH when the environment has none: the folder a command runs in (".") is its last entry. */
const BASH_DEFAULT_PATH = "/usr/local/bin:/usr/local/sbin:/usr/bin:/usr/sbin:/bin:/sbin:.";
/** A name Windows opens as a device in any folder (the part before its first dot): `rg x CON` reads the console. */
export const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;
const normCase = (/** @type {string} */ p) => (process.platform === "win32" ? p.toLowerCase() : p);

/**
 * The folders a read may also land in (`loop.addedFolders`, HarnessV4_Overnight_Plan OV-D22; a run that only reads, its
 * repository's worktrees too — the owner's of 11-09), each with its real path; one that cannot be resolved reads nothing.
 * @param {readonly string[]} reads @returns {Added[]}
 */
export function readsAt(reads) {
  /** @type {Added[]} */
  const out = [];
  for (const f of reads)
    try {
      out.push({ dir: resolve(f), real: realpathSync(f) });
    } catch {}
  return out;
}

/**
 * Why a path in a repository's own `.git` or in a credentials folder is no read for another machine's agents (an exec of
 * their device, a chat they started), though it lies inside their folder: the file route refuses it them
 * (http/admin/remote.js `agentFileRefusal`), and a command that reads it asks, or is refused, as any that does more
 * than read. PowerShell's reader says the same.
 */
export const NOT_READ_BY_THEM = "which another machine's agents never read unasked";

/** Where a refused path is, in words. @param {{ reads: readonly Added[] }} at */
export const outsideWords = (at) => (at.reads.length ? "outside the working folder and the folders added to it" : "outside the working folder");
/** Whether `child` is `parent` or inside it, by their letters. @param {string} child @param {string} parent */
export const within = (child, parent) => {
  const r = relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(`..${sep}`) && !isAbsolute(r));
};

/**
 * The working folder of each place a command is read from, where it lands as `reaches` resolves what it is asked of:
 * looked for once. @type {WeakMap<object, string | null>}
 */
const tops = new WeakMap();
/** Whether anything stands at `p`, a link to nothing too; one that cannot be looked at may. @param {string} p */
const standsAt = (p) => {
  try {
    return !!lstatSync(p, { throwIfNoEntry: false });
  } catch (/** @type {any} */ e) {
    return e?.code !== "ENOTDIR";
  }
};
/**
 * Whether the agent could write in `dir`: it is the working folder or inside it, by its letters or where it lands as
 * the fence finds it (fs-fence.js `landsAt`) — through its deepest part that is there, and through a link to nothing yet
 * on its way, where a folder made later would land. One whose landing cannot be told counts as one it could.
 * @param {string} dir @param {{ root: string }} at
 */
export function reaches(dir, at) {
  const d = resolve(dir);
  if (within(d, resolve(at.root))) return true;
  // Both sides resolved alike: the working folder's real path link by link keeps a short name the system's spells long.
  if (!tops.has(at)) tops.set(at, landsAt(resolve(at.root)));
  const top = tops.get(at);
  // The parts not there are passed by a look each, unresolved: a folder made below the deepest part that stands lands
  // where it does. The PATH and a shell's profile name many folders that are not there.
  let there = d;
  while (dirname(there) !== there && !standsAt(there)) there = dirname(there);
  const landed = landsAt(there);
  return landed === null || top == null || within(join(landed, relative(there, d)), top);
}

/**
 * Where a path a program reads lands, when that is inside the working folder or a folder added to it.
 * @param {string} text @param {Place} at
 * @returns {{ ok: true, abs: string } | { ok: false, why: string }}
 */
function place(text, at) {
  const { root, cwd, gitBash } = at;
  // Git Bash reads /c/… as the drive C:; any other absolute POSIX path is its own tree (/usr, /tmp), or a share.
  const t = gitBash ? text.replace(/^\/([A-Za-z])(?=\/|$)/, "$1:/") : text;
  if (gitBash && /^[\\/]/.test(t)) return no(at.anywhere ? `${text} is in Git Bash's own tree or a share, which Filament cannot place: name it by its drive (/c/…)` : `${text} is ${outsideWords(at)}`);
  if (gitBash && /^[A-Za-z]:(?![\\/])/.test(t)) return no(`${text} names a drive's current folder`);
  let named = false;
  for (const [n, part] of t.split(gitBash ? /[\\/]+/ : /\/+/).entries()) {
    if (gitBash && DEVICE.test(part.split(".")[0].trimEnd())) return no(`${text} names a Windows device`);
    if (part === "..") {
      if (named) return no(`\`..\` after a name in ${text}: the system resolves it through links`);
    } else if (part && part !== "." && !(gitBash && n === 0 && /^[A-Za-z]:$/.test(part))) named = true;
  }
  const abs = resolve(cwd, t);
  if (at.anywhere) {
    const kept = at.past ? keptPast(abs, [root, ...at.reads.map((r) => r.dir)]) : "";
    return kept ? no(`${text} is in ${keptWords(kept)}, ${PAST_KEPT_WORDS}`) : { ok: true, abs };
  }
  try {
    resolveInside(root, abs, { reads: at.reads.map((r) => r.dir), theirs: at.theirs });
  } catch (/** @type {any} */ e) {
    if (e?.kept) return no(`${text} is in ${keptWords(e.kept)}, ${NOT_READ_BY_THEM}`);
    return no(`${text} ${/link/.test(String(e?.message)) ? "reaches outside the working folder through a link" : `is ${outsideWords(at)}`}`);
  }
  return { ok: true, abs };
}

/** The most folders a command's wildcards have looked at. */
const LOOKS_MOST = 2000;

/** A path's parts, each where it stands in it and whether a wildcard stands in it. @param {Word} w @param {Place} at */
function partsOf(w, at) {
  /** @type {{ from: number, text: string, picks: boolean }[]} */
  const parts = [];
  for (let i = 0, from = 0; i <= w.text.length; i++)
    if (i === w.text.length || w.text[i] === "/" || (at.gitBash && w.text[i] === "\\")) {
      parts.push({ from, text: w.text.slice(from, i), picks: w.globs.some((g) => g >= from && g < i) });
      from = i + 1;
    }
  return parts;
}

/** The folder a word's first wildcard is picked in, as the word names it. @param {Word} w @param {Place} at */
const pickedIn = (w, at) => {
  const { from } = partsOf(w, at).find((p) => p.picks) ?? { from: 0 };
  return from ? w.text.slice(0, from - 1) || "/" : ".";
};

/**
 * A word the shell expands against folders: never `**`, never a part that could match `..`, and each folder a wildcard
 * is picked in there, inside, holding no link, since the shell picks the names. A wildcard before the last part
 * (`src/*\/*.js`) is followed into each folder it may pick; one that picks nothing goes to the program as it is written,
 * so the whole of it is read as a path too. `split`: a name it picks stands unquoted, which bash splits at each space —
 * nothing in those folders may have one in its name, or a wildcard's character.
 * @param {Word} w @param {Place} at @param {boolean} [split] @returns {Verdict}
 */
function glob(w, at, split = false) {
  const t = w.text;
  if (t.includes("**")) return no(`\`**\` in ${t}`);
  const parts = partsOf(w, at);
  const written = parts.map((p) => p.text.replace(/[^]/g, (c, n) => (w.globs.includes(p.from + n) ? "x" : c))).join("/");
  const lands = place(written, at);
  if (!lands.ok) return no(lands.why.replaceAll(written, t));
  const first = parts.findIndex((p) => p.picks);
  let folders = [pickedIn(w, at)];
  for (let i = first; i < parts.length; i++) {
    const { text: part, picks } = parts[i];
    const last = i === parts.length - 1;
    if (!picks) {
      if (part) folders = folders.map((f) => `${f}/${part}`);
      for (const f of last ? folders : []) {
        const p = place(f, at);
        if (!p.ok) return p;
      }
      continue;
    }
    if (/^[.[]/.test(part)) return no(`${t}: a glob part that starts with \`.\` or \`[\` can match \`..\``);
    const may = wildcardOf(part, false);
    /** @type {string[]} */
    const next = [];
    for (const f of folders) {
      const folder = place(f, at);
      if (!folder.ok) return folder;
      if (--at.looks.left < 0) return no(`${t}: more folders than are looked through here`);
      let names;
      try {
        names = readdirSync(realpathSync(folder.abs), { withFileTypes: true });
      } catch (/** @type {any} */ e) {
        // What a wildcard before it picked and that has no such folder is passed over, as the shell passes it.
        if (i > first && (e?.code === "ENOENT" || e?.code === "ENOTDIR")) continue;
        return no(`${t}: its folder cannot be read`);
      }
      // A name whose bytes are no text comes with this in their place: the path made of it is another's, or nobody's.
      if (names.some((d) => d.name.includes("\uFFFD"))) return no(`${t}: its folder holds a name that is no text`);
      if (names.some((d) => d.isSymbolicLink())) return no(`${t}: its folder holds a link, and the shell may pick it`);
      if (split && names.some((d) => /[\s*?[\]\\]/.test(d.name))) return no(`${t}: its folder holds a name with a space or a wildcard in it, and the name it is read by stands unquoted: quote it`);
      if (last) {
        const picked = pickedPast(folder.abs, part, at, false);
        if (picked) return no(`${t} picks ${picked.at}, in ${keptWords(picked.kept)}, ${PAST_KEPT_WORDS}`);
      } else for (const d of names) if (d.isDirectory() && !d.name.startsWith(".") && (!may || may.test(d.name.normalize()))) next.push(f === "." ? d.name : `${f === "/" ? "" : f}/${d.name}`);
    }
    if (!last && next.length > at.looks.left) return no(`${t}: more folders than are looked through here`);
    folders = next;
  }
  return YES;
}

/**
 * A wildcard's part as a pattern of names, that lets no name out the shell may pick: `*` and `?` — a byte of a letter to a
 * shell of no language — any characters; names as `normalize` has them. `dots`: whether `*` and `?` pick a name that
 * starts with `.` (PowerShell's do; bash's do not). Null, which is any name, for one with a class (`[a-z]`): each shell
 * ends one by rules of its own.
 * @param {string} part @param {boolean} dots
 */
function wildcardOf(part, dots) {
  if (part.includes("[")) return null;
  const re = part.normalize().replace(/[.+^${}()|\\\]*?]/g, (c) => (c === "*" || c === "?" ? ".*" : `\\${c}`));
  return new RegExp(`^${dots ? "" : "(?!\\.)"}${re}$`, "is");
}

/**
 * What a wildcard's last part picks in `dir` that a read past the working folder keeps (`past`: fs-fence.js
 * `keptPast`) — a key, a secret's file, a credentials folder —: the first such name's path and what keeps it, or null.
 * A pattern `wildcardOf` does not read picks every name. `dots`: `wildcardOf`'s.
 * @param {string} dir @param {string} part @param {{ past: boolean, root: string, reads: readonly Added[] }} at @param {boolean} dots
 * @returns {{ at: string, kept: string } | null}
 */
export function pickedPast(dir, part, at, dots) {
  if (!at.past) return null;
  const picks = wildcardOf(part, dots);
  const bases = [at.root, ...at.reads.map((r) => r.dir)];
  try {
    for (const name of readdirSync(dir)) {
      if (picks && !picks.test(name.normalize())) continue;
      const kept = keptPast(join(dir, name), bases);
      if (kept) return { at: join(dir, name), kept };
    }
  } catch {}
  return null;
}

/** A path operand: `-` (standard input), a glob, or a path inside. @param {Word} w @param {Place} at @returns {Verdict} */
function operand(w, at) {
  if (w.text === "-") return YES;
  if (w.globs.length) return glob(w, at);
  const p = place(w.text, at);
  return p.ok ? YES : p;
}

/**
 * What a program may take, each option as the program reads it: short options alone (`flags`), with a value joined or
 * the next word (`values`: `-n5`, `-n 5`), or with one only joined (`joined`: `-U5`; alone it takes none, and the next
 * word is no value of its); long options alone (`long`), with a value after their `=` or the next word (`longValues`),
 * or with one only after their `=` (`longJoined`). One in `long` too takes, alone, none (`--color[=WHEN]`) — or, in
 * `longValues`, the next word where there is one (git branch's `--contains`). Where programs of one name read an option
 * apart (GNU's and BSD's), it is read as the one that takes no next word. A next word that starts with `-` is a value
 * only of an option in `dashed` (`grep -e -x`), whose programs read it so, or when it is `-` alone. `count`: `-NUM` is a
 * count. A searcher's first operand is its pattern unless `patternShort` / `patternLong` gave one, or a `noPattern`
 * option says there is none. `stops`: BSD's program (macOS) reads no option after its first operand — its getopt stops
 * there —, so every word after it, `--` among them, is an operand.
 * @typedef {{ flags: string, values?: string, joined?: string, long?: ReadonlySet<string>, longValues?: ReadonlySet<string>,
 *   longJoined?: ReadonlySet<string>, dashed?: ReadonlySet<string>, count?: boolean, patternShort?: string, patternLong?: string,
 *   noPattern?: ReadonlySet<string>, stops?: boolean }} Spec
 */
/** A command line as `parse` reads it. @typedef {{ operands: Word[], patterned: boolean, patterns: string[], given: [string, string][] }} Parsed */

/**
 * A GNU-style command line read against its program's Spec: the operands left, whether an option gave the pattern or
 * said there is none, the patterns the options gave, and every option given a value, as written (`-g`, `--glob`), with
 * it. An option it does not know refuses, and so does an unquoted glob in an option, in an option's value, or at the
 * start of an operand before `--`. `stops`: read as BSD's program reads it, with no option after the first operand.
 * @param {string} prog @param {Word[]} args @param {Spec} spec @param {boolean} [stops]
 * @returns {Parsed | { ok: false, why: string }}
 */
function parse(prog, args, spec, stops = false) {
  /** @type {Word[]} */
  const operands = [];
  let patterned = false;
  /** @type {string[]} */
  const patterns = [];
  /** @type {[string, string][]} */
  const given = [];
  let options = true;
  /** The next word as `opt`'s value: there, with no unquoted glob, and no word its program could read as an option. @param {Word | undefined} v @param {string} opt */
  const valueProblem = (v, opt) =>
    !v
      ? no(`${prog} ${opt} needs a value`)
      : v.globs.length
        ? no(`${prog} ${opt}: a value with an unquoted glob — quote it`)
        : v.text.startsWith("-") && v.text !== "-" && !spec.dashed?.has(opt)
          ? no(`${prog} ${opt} ${v.text}: a value that starts with \`-\` is read here only joined to its option (\`${opt}${opt.startsWith("--") ? "=" : ""}${v.text}\`)`)
          : null;
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    const t = w.text;
    if (!options || t === "-" || !t.startsWith("-")) {
      if (options && w.globs[0] === 0) return no(`${prog} ${t}: a glob that starts a word can expand into an option — it goes after \`--\``);
      operands.push(w);
      if (stops) options = false;
      continue;
    }
    if (t === "--") {
      options = false;
      continue;
    }
    // A glob in a long option's value after its `=` (`--include=*.js`): whatever names the shell expands it into start
    // with the same `--name=`, so each is that option still — never the one that gives the pattern, which a name the
    // agent made could turn into another script (sed's).
    const eq = t.startsWith("--") ? t.indexOf("=") : -1;
    if (w.globs.length && !(eq > 2 && w.globs.every((g) => g > eq) && t.slice(2, eq) !== spec.patternLong)) return no(`${prog} ${t}: an option with an unquoted glob — quote it`);
    if (t.startsWith("--")) {
      const name = eq < 0 ? t.slice(2) : t.slice(2, eq);
      let value = t.slice(eq + 1);
      if (eq >= 0) {
        if (!spec.longValues?.has(name) && !spec.longJoined?.has(name)) return no(`${prog} --${name} is not an option known to only read`);
      } else if (spec.longValues?.has(name) && (i + 1 < args.length || !spec.long?.has(name))) {
        const bad = valueProblem(args[++i], `--${name}`);
        if (bad) return bad;
        value = args[i].text;
      } else if (spec.long?.has(name)) {
        if (spec.noPattern?.has(name)) patterned = true;
        continue;
      } else return no(spec.longJoined?.has(name) ? `${prog} --${name} takes its value only after its \`=\`` : `${prog} --${name} is not an option known to only read`);
      given.push([`--${name}`, value]);
      if (name === spec.patternLong) {
        patterned = true;
        patterns.push(value);
      }
      continue;
    }
    if (spec.count && /^-\d+$/.test(t)) continue;
    for (let k = 1; k < t.length; k++) {
      const ch = t[k];
      if (spec.flags.includes(ch)) continue;
      if (spec.joined?.includes(ch)) {
        if (k < t.length - 1) given.push([`-${ch}`, t.slice(k + 1)]);
        break;
      }
      if (!spec.values?.includes(ch)) return no(`${prog} -${ch} is not an option known to only read`);
      let value = t.slice(k + 1);
      if (k === t.length - 1) {
        const bad = valueProblem(args[++i], `-${ch}`);
        if (bad) return bad;
        value = args[i].text;
      }
      given.push([`-${ch}`, value]);
      if (ch === spec.patternShort) {
        patterned = true;
        patterns.push(value);
      }
      break;
    }
  }
  return { operands, patterned, patterns, given };
}

/**
 * `judge` on each way a program of `prog`'s name may read `args`: GNU's (`parse`), and where the programs are BSD's
 * (macOS) and its own reads no option after its first operand (`Spec.stops`), BSD's too — every word after that operand
 * one, whatever it starts with: `head a.txt --lines=../x` opens `--lines=../x`. GNU's may come first on a Mac's PATH, so
 * each reading must only read.
 * @param {string} prog @param {Word[]} args @param {Spec} spec @param {Place} at @param {(p: Parsed) => Verdict} judge
 * @returns {Verdict}
 */
function eachReading(prog, args, spec, at, judge) {
  const p = parse(prog, args, spec);
  if (!("operands" in p)) return p;
  const v = judge(p);
  if (!v.ok || !at.bsd || !spec.stops) return v;
  const bsd = parse(prog, args, spec, true);
  if (!("operands" in bsd)) return bsd;
  const b = judge(bsd);
  return b.ok ? b : no(`BSD's ${prog} (macOS) reads no option after its first operand: ${b.why}`);
}

/** @param {...string} names */
const set = (...names) => Object.freeze(new Set(names));

/** @type {Spec} ls without -L / -H (they follow links); -I, -T and -w with a value only joined, as BSD's ls (macOS)
 * takes them alone */
const LS = {
  flags: "1aABcCdfFghiklmnNopqQrRsStuUvxX",
  joined: "ITw",
  long: set("all", "almost-all", "ignore-backups", "classify", "file-type", "directory", "human-readable", "si", "inode", "numeric-uid-gid", "no-group", "recursive", "reverse", "size", "literal", "hide-control-chars", "show-control-chars", "group-directories-first", "full-time", "author", "escape", "kibibytes", "color", "colour"),
  longValues: set("sort", "time", "format", "indicator-style", "quoting-style", "time-style", "block-size", "width", "tabsize", "ignore", "hide"),
  longJoined: set("color", "colour"),
  stops: true,
};
/** @type {Spec} */
const CAT = { flags: "AbeEnstTuv", long: set("show-all", "number-nonblank", "show-ends", "number", "squeeze-blank", "show-tabs", "show-nonprinting"), stops: true };
/**
 * tail's old form, `+[N][bcl]f`, which GNU's tail and BSD's still read as an option where one file follows it: `f` there
 * follows the file, so it never ends, though the reader takes a word that starts with `+` as a file.
 */
const TAIL_FOLLOWS = /^\+\d*[bcl]?f$/;
/** @type {Spec} head; tail the same, never -f / -F (it never ends) */
const HEAD = { flags: "qvz", values: "nc", count: true, long: set("quiet", "silent", "verbose", "zero-terminated"), longValues: set("lines", "bytes"), dashed: set("-n", "-c", "--lines", "--bytes"), stops: true };
/** @type {Spec} wc without --files0-from (it reads names from a file) */
const WC = { flags: "clmwL", long: set("bytes", "chars", "lines", "words", "max-line-length"), longValues: set("total"), stops: true };
/** @type {Spec} du, which only sizes (no form of it writes), without -L, -H or -D (they follow links), -X / --exclude-from
 * or --files0-from (they read patterns or names from a file) */
const DU = {
  flags: "0abchklmPsSx",
  values: "Bdt",
  long: set("null", "all", "apparent-size", "bytes", "total", "human-readable", "si", "inodes", "count-links", "no-dereference", "separate-dirs", "summarize", "one-file-system", "time"),
  longValues: set("block-size", "max-depth", "threshold", "exclude", "time-style"),
  longJoined: set("time"),
  stops: true,
};
/** @type {Spec} grep without -R (follows links), -f (patterns from a file), -d / -D (what a folder or a device is read as);
 * `--context` with a value only after its `=`, as BSD's grep (macOS) takes it. BSD's, as GNU's, reads options anywhere */
const GREP = {
  flags: "abcEFGhHiIlLnoPqrsTUvVwxyzZ",
  values: "eABCm",
  count: true,
  long: set("extended-regexp", "fixed-strings", "basic-regexp", "perl-regexp", "ignore-case", "no-ignore-case", "invert-match", "word-regexp", "line-regexp", "count", "files-with-matches", "files-without-match", "only-matching", "quiet", "silent", "no-messages", "byte-offset", "with-filename", "no-filename", "line-number", "initial-tab", "null", "null-data", "text", "recursive", "line-buffered", "color", "colour", "context"),
  longValues: set("regexp", "max-count", "after-context", "before-context", "include", "exclude", "exclude-dir", "binary-files", "label"),
  longJoined: set("color", "colour", "context"),
  dashed: set("-e", "--regexp"),
  patternShort: "e",
  patternLong: "regexp",
};
/** @type {Spec} rg without --pre / -z (they run programs), -L (follows links), -f / --ignore-file (read a file), -r */
const RG = {
  flags: "0.abcFhHiIlnNopPqsSuUvVwx",
  values: "ABCdegjmMtTE",
  long: set("files", "files-with-matches", "files-without-match", "count", "count-matches", "hidden", "no-hidden", "no-ignore", "no-ignore-vcs", "no-ignore-parent", "no-ignore-dot", "no-ignore-global", "no-ignore-exclude", "no-ignore-files", "ignore-case", "smart-case", "case-sensitive", "invert-match", "word-regexp", "line-regexp", "fixed-strings", "only-matching", "line-number", "no-line-number", "with-filename", "no-filename", "column", "no-column", "heading", "no-heading", "json", "vimgrep", "trim", "multiline", "multiline-dotall", "pcre2", "text", "binary", "null", "null-data", "no-messages", "quiet", "stats", "type-list", "unrestricted", "one-file-system", "crlf", "passthru", "byte-offset", "pretty", "no-config", "max-columns-preview", "include-zero"),
  longValues: set("glob", "iglob", "type", "type-not", "regexp", "max-count", "after-context", "before-context", "context", "max-depth", "max-filesize", "color", "colors", "sort", "sortr", "threads", "max-columns", "encoding", "engine", "path-separator", "context-separator", "field-match-separator", "field-context-separator", "type-add", "type-clear"),
  dashed: set("-e", "--regexp"),
  patternShort: "e",
  patternLong: "regexp",
  noPattern: set("files", "type-list"),
};
/** @type {Spec} sed without -i (it writes the file in place), -f (its script from a file) or -l; its script is `printOnly`'s */
const SED = {
  flags: "nErszu",
  values: "e",
  long: set("quiet", "silent", "regexp-extended", "separate", "null-data", "unbuffered", "posix"),
  longValues: set("expression"),
  patternShort: "e",
  patternLong: "expression",
  stops: true,
};

/** @type {Spec} awk without -f (its program from a file); its program is `awkReads`'s. Every awk reads no option after it. */
const AWK = { flags: "", values: "Fv", stops: true };

/** @type {Spec} cut: every form of it only prints */
const CUT = { flags: "nsz", values: "bcdf", long: set("complement", "only-delimited", "zero-terminated"), longValues: set("bytes", "characters", "delimiter", "fields", "output-delimiter"), stops: true };
/** @type {Spec} sort without -o / --output (it writes the file), -T (where its scratch goes), --compress-program (runs one),
 * --files0-from or --random-source (read a file). BSD's, as GNU's, reads options anywhere */
const SORT = {
  flags: "bdfgiMhnRrVcCmsuz",
  values: "ktS",
  long: set("ignore-leading-blanks", "dictionary-order", "ignore-case", "general-numeric-sort", "ignore-nonprinting", "month-sort", "human-numeric-sort", "numeric-sort", "random-sort", "reverse", "version-sort", "check", "debug", "merge", "stable", "unique", "zero-terminated"),
  longValues: set("sort", "key", "buffer-size", "field-separator", "parallel"),
  longJoined: set("check"),
};
/** @type {Spec} uniq; its second operand is a file it writes, refused where it is read (`PROGRAMS.uniq`) */
const UNIQ = {
  flags: "cdDiuz",
  values: "fsw",
  long: set("count", "repeated", "all-repeated", "group", "ignore-case", "unique", "zero-terminated"),
  longValues: set("skip-fields", "skip-chars", "check-chars"),
  longJoined: set("all-repeated", "group"),
};
/**
 * The first word that reads as an option after a program's first operand, or null: a value an option takes is no
 * operand (`-f 2`, `-cf2`, `--skip-fields 2`), and `--` makes every word after it one.
 * @param {Word[]} args @param {Spec} spec
 */
function optionAfterOperand(args, spec) {
  let operand = false;
  for (let i = 0; i < args.length; i++) {
    const t = args[i].text;
    if (operand) {
      if (t.startsWith("-") && t !== "-") return t;
    } else if (t === "--" || !t.startsWith("-") || t === "-") operand = true;
    else if (t.startsWith("--")) {
      if (!t.includes("=") && spec.longValues?.has(t.slice(2))) i++;
    } else
      for (let j = 1; j < t.length; j++)
        if (spec.values?.includes(t[j])) {
          if (j === t.length - 1) i++;
          break;
        }
  }
  return null;
}

/** @type {Spec} tr, which reads its input alone: its operands are sets of characters */
const TR = { flags: "cCdst", long: set("complement", "delete", "squeeze-repeats", "truncate-set1") };

/** A program whose operands are all paths. @param {string} prog @param {Spec} spec */
const reader = (prog, spec) => (/** @type {Word[]} */ args, /** @type {Place} */ at) =>
  eachReading(prog, args, spec, at, (p) => {
    for (const w of p.operands) {
      const v = operand(w, at);
      if (!v.ok) return v;
    }
    return YES;
  });
/**
 * Whether a searcher's options make it read every file below a folder, the hidden ones too: grep's `-r`; rg's
 * `--hidden`, `-.` and a second `-u`. In doubt (a letter that may be an option's value), yes.
 * @param {string} prog @param {Word[]} args
 */
function walksHidden(prog, args) {
  let unrestricted = 0;
  for (const { text } of args) {
    if (text === "--") break;
    if (!text.startsWith("-") || text === "-") continue;
    const letters = text.startsWith("--") ? "" : text.slice(1);
    if (prog === "grep" ? text === "--recursive" || letters.includes("r") : text === "--hidden" || letters.includes(".")) return true;
    unrestricted += text === "--unrestricted" ? 1 : letters.split("u").length - 1;
  }
  return prog === "rg" && unrestricted > 1;
}

/** The ignore files rg reads in a folder, git's own among them: a `!` rule in one can let its walk into a hidden name. */
const IGNORE_FILES = [".gitignore", ".ignore", ".rgignore", join(".git", "info", "exclude")];
/** How many bytes of them are read for one walk: an agent writes them, and the judge waits on the read. */
const IGNORE_BYTES = 1 << 20;

/**
 * Whether a glob or an ignore rule (gitignore's syntax, or rg's globs) could name a folder `name`, by the pattern's last
 * part — the whole path must end in it —: `*`, `?` and a class any characters, `**` or a brace any name; case aside.
 * @param {string} pattern @param {string} name
 */
function couldName(pattern, name) {
  const last = pattern.replace(/\/+$/, "").split("/").pop() || "";
  if (!last || last === "**" || last.includes("{")) return true;
  let re = "";
  for (let i = 0; i < last.length; i++) {
    const c = last[i];
    if (c === "*" || c === "[") {
      re += ".*";
      // A class ends at a `]` it may hold first: all up to the part's last `]` stands for any characters.
      if (c === "[") i = Math.max(i, last.lastIndexOf("]"));
    } else if (c === "?") re += ".";
    else re += (c === "\\" && i + 1 < last.length ? last[++i] : c).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "is").test(name);
}

/**
 * Whether rg's own walk goes into a folder whose name starts with `.`, which it passes over unless something lets it
 * in: a glob of `-g`, `--glob` or `--iglob` that excludes nothing, or a `!` rule of an ignore file it reads
 * (`IGNORE_FILES`) in the folder or one above it, by real path or, above where the walk starts, by letters — either one
 * that could name it (`couldName`). Past `IGNORE_BYTES` of them, in doubt, any. A rule in a git config's excludes file
 * is not read here.
 * @param {readonly string[]} globs  its globs, as given @param {string} start  the folder it starts from, by its letters
 * @returns {(folder: string, name: string) => boolean}
 */
function rgEnters(globs, start) {
  /** @type {Map<string, string[]>} each folder's `!` rules, with those of the folders above it */
  const rules = new Map();
  let left = IGNORE_BYTES;
  /** @param {string} dir @returns {string[]} */
  const rulesAt = (dir) => {
    const had = rules.get(dir);
    if (had) return had;
    const up = dirname(dir);
    const own = up === dir ? [] : [...rulesAt(up)];
    for (const f of IGNORE_FILES)
      try {
        const file = join(dir, f);
        const st = statSync(file);
        if (!st.isFile()) continue;
        if (st.size > left) {
          own.push("**");
          continue;
        }
        left -= st.size;
        const buf = Buffer.alloc(st.size);
        const fd = openSync(file, "r");
        let got = 0;
        try {
          got = readSync(fd, buf, 0, st.size, 0);
        } finally {
          closeSync(fd);
        }
        for (const line of buf.subarray(0, got).toString("utf8").split("\n")) if (line.trim().startsWith("!")) own.push(line.trim().slice(1));
      } catch {}
    rules.set(dir, own);
    return own;
  };
  const lets = [...globs.filter((g) => !g.startsWith("!")), ...rulesAt(resolve(start))];
  return (folder, name) => [...lets, ...rulesAt(folder)].some((p) => couldName(p, name));
}

/**
 * Why a search that reads every file below its folders is no read for another machine's agents, or null: a folder it
 * starts from — each path it names, a glob's folder, else the folder it runs in — holds a repository's own `.git` or a
 * credentials folder somewhere below where it walks (fs-fence.js `holdsKept`: rg's own walk, with `globs`, into the
 * hidden names `rgEnters` says; else into every one), or more folders than are looked through here.
 * @param {string} prog @param {Word[]} paths  its path operands, each inside already (`operand`) @param {Place} at
 * @param {readonly string[] | null} globs
 */
function walksIntoKept(prog, paths, at, globs) {
  const bases = [at.root, ...at.reads.map((r) => r.dir)];
  const starts = paths
    .filter((w) => w.text !== "-")
    .map((w) => {
      const from = place(w.globs.length ? pickedIn(w, at) : w.text, at);
      return from.ok ? from.abs : null;
    });
  for (const dir of starts.length ? starts : [at.cwd]) {
    const held = dir ? holdsKept(dir, bases, globs ? { hidden: rgEnters(globs, dir) } : {}) : null;
    if (held === "many") return `${prog} reads every file below its folder, which holds too many folders to check here for one ${NOT_READ_BY_THEM}`;
    if (held) return `${prog} reads every file below its folder, and ${relative(at.realRoot, held.at) || held.at} there is in ${keptWords(held.kept)}, ${NOT_READ_BY_THEM}`;
  }
  return null;
}

/**
 * Why a search that reads every file below its folders walks into what a read past the working folder keeps
 * (fs-fence.js `walksIntoPast`), or null: a folder it starts from — each path it names, a glob's folder, else the
 * folder it runs in — is in one, or holds one below where it walks (rg's own walk, with `globs`, into the hidden names
 * `rgEnters` says; else into every one), or more folders than are looked through here.
 * @param {string} prog @param {Word[]} paths  its path operands, each read already (`operand`) @param {Place} at
 * @param {readonly string[] | null} globs
 */
function walksPast(prog, paths, at, globs) {
  const bases = [at.root, ...at.reads.map((r) => r.dir)];
  const starts = paths
    .filter((w) => w.text !== "-")
    .map((w) => {
      const from = place(w.globs.length ? pickedIn(w, at) : w.text, at);
      return from.ok ? from.abs : null;
    });
  for (const dir of starts.length ? starts : [at.cwd]) {
    const held = dir ? walksIntoPast(dir, bases, globs ? { hidden: rgEnters(globs, dir) } : {}) : null;
    if (held === "many") return `${prog} reads every file below its folder, which holds too many folders to check here for a key or a secret's file, ${PAST_KEPT_WORDS}`;
    if (held) return `${prog} reads every file below its folder, and ${held.at} there is in ${keptWords(held.kept)}, ${PAST_KEPT_WORDS}`;
  }
  return null;
}

/** A searcher: its first operand is the pattern unless an option gave it, or said there is none. @param {string} prog @param {Spec} spec */
const searcher = (prog, spec) => (/** @type {Word[]} */ args, /** @type {Place} */ at) => {
  const p = parse(prog, args, spec);
  if (!("operands" in p)) return p;
  const [pattern, ...rest] = p.operands;
  if (!p.patterned && pattern?.globs.length) return no(`${prog}'s pattern has an unquoted glob — quote it`);
  const paths = p.patterned ? p.operands : rest;
  for (const w of paths) {
    const v = operand(w, at);
    if (!v.ok) return v;
  }
  // grep reads every file below a folder only with -r, the hidden ones too; rg always — the hidden ones where its
  // options say (`walksHidden`), or a glob or an ignore rule lets it in (`rgEnters`).
  const hidden = walksHidden(prog, args);
  const globs = prog === "rg" && !hidden ? p.given.flatMap(([o, v]) => (o === "-g" || o === "--glob" || o === "--iglob" ? [v] : [])) : null;
  const kept = at.theirs && (hidden || globs) ? walksIntoKept(prog, paths, at, globs) : at.past && (prog === "rg" || hidden) ? walksPast(prog, paths, at, globs) : null;
  return kept ? no(kept) : YES;
};

/** @type {Spec} diff: never --to-file or -X, whose file of patterns or names it reads past what is named */
const DIFF = {
  flags: "abBdeEinNpqrstTuwy",
  values: "CFILSUWx",
  long: set("normal", "brief", "report-identical-files", "context", "unified", "side-by-side", "left-column", "suppress-common-lines", "show-c-function", "initial-tab", "expand-tabs", "recursive", "no-dereference", "new-file", "unidirectional-new-file", "ignore-case", "ignore-tab-expansion", "ignore-trailing-space", "ignore-space-change", "ignore-all-space", "ignore-blank-lines", "strip-trailing-cr", "text", "minimal", "speed-large-files", "color"),
  longValues: set("exclude", "ignore-matching-lines", "label", "width", "starting-file"),
  longJoined: set("context", "unified", "color"),
};

/** awk: its program, then the files it reads, or `name=value`. gawk opens the network and its own files by names under /inet and /dev. @param {string} prog */
const awk = (prog) => (/** @type {Word[]} */ args, /** @type {Place} */ at) => {
  const p = parse(prog, args, AWK, true);
  if (!("operands" in p)) return p;
  const [script, ...files] = p.operands;
  if (!script) return no(`${prog} with no program`);
  if (script.globs.length) return no(`${prog}'s program has an unquoted glob — quote it`);
  const v = awkReads(script.text);
  if (!v.ok) return v;
  for (const w of files) {
    if (/^\/(?:inet|dev)/.test(w.text)) return no(`${prog} ${w.text}: a name of awk's own`);
    const read = operand(w, at);
    if (!read.ok) return read;
  }
  return YES;
};

/** diff reads its two operands; of a folder, every file in it (with -r, below it), the hidden ones and those behind
 * links too. @param {Word[]} args @param {Place} at */
function differ(args, at) {
  const v = reader("diff", DIFF)(args, at);
  if (!v.ok) return v;
  const p = parse("diff", args, DIFF);
  if (!("operands" in p)) return p;
  const folder = p.operands.some((w) => {
    const at_ = w.text === "-" || w.globs.length ? null : place(w.text, at);
    return !at_?.ok || !!statSync(at_.abs, { throwIfNoEntry: false })?.isDirectory();
  });
  if (!folder) return v;
  if (at.theirs || !at.anywhere) return no("diff of a folder follows the links in it");
  const kept = at.past ? walksPast("diff", p.operands, at, null) : null;
  return kept ? no(kept) : YES;
}

/**
 * Whether a file an operand names in a commit (`HEAD:.ssh/id_rsa`) is one another machine's agents read, judged as the
 * file itself. @param {Word} w @param {Place} at @returns {Verdict}
 */
function committed(w, at) {
  const file = /^[A-Za-z]:[\\/]/.test(w.text) ? "" : (/^:?[^:]*:(.*)$/s.exec(w.text)?.[1] ?? "");
  const p = file ? place(file, at) : null;
  return p && !p.ok ? p : YES;
}

/**
 * Whether an awk program only reads the files it is given: it runs no program and opens no other file (`system`, an old
 * gawk's `extension`, `getline`, a pipe, output into a file), names none (`ARGV`), prints no variable of the environment, which may hold a
 * secret, and takes nothing in by `@`. A `>` or a `|` sends output somewhere only in a print: before the first one it
 * compares, or stands in a pattern; `>=` and `||` always do.
 * @param {string} s @returns {Verdict}
 */
function awkReads(s) {
  // Anywhere in it: awk ends a number where a letter comes, so `1system("id")` is a call.
  const word = /system|extension|getline|ENVIRON|ARGV|ARGC|SYMTAB|FUNCTAB|PROCINFO|@/.exec(s)?.[0];
  if (word) return no(`awk's program uses \`${word}\`, which may run a program, read another file or the environment`);
  if (/\\\r?\n|\r/.test(s)) return no("awk's program continues a line with a backslash, or holds a carriage return");
  const print = s.indexOf("print");
  if (print >= 0 && /[>|]/.test(s.slice(print).replace(/>=|\|\|/g, ""))) return no("awk's program has a `>` or a `|` after a print, which may send output into a file or a program: write the comparison before it, or turned round (`3 < x`)");
  return YES;
}

/** sed's commands that only pick what it prints: print, the line's number, print unambiguously, delete, quit. */
const SED_PRINTS = "p=ldqQ";
/**
 * Whether no `[…]` of a sed regex is open at its end: GNU's sed ends the regex at the first delimiter, in one too, where
 * BSD's reads on, and would run what follows as other commands. Nor one with a `\]` in it, which some BSD seds end there
 * and others do not.
 * @param {string} regex
 */
function endsInNoClass(regex) {
  for (let i = 0; i < regex.length; i++) {
    if (regex[i] === "\\") {
      i++;
      continue;
    }
    if (regex[i] !== "[") continue;
    if (regex[++i] === "^") i++;
    // A `]` that comes first is a character of it.
    if (regex[i] === "]") i++;
    for (; regex[i] !== "]"; i++) {
      if (i >= regex.length || regex.startsWith("\\]", i)) return false;
      const named = /^\[([:.=])/.exec(regex.slice(i, i + 2))?.[1];
      if (named) {
        i = regex.indexOf(`${named}]`, i + 2) + 1;
        if (!i) return false;
      }
    }
  }
  return true;
}

/**
 * Whether a sed script only picks lines to print (`sed -n '1,80p'`), or prints them with text replaced: commands of
 * `SED_PRINTS`, alone, or `s/…/…/` with no flag but g, p, I, M and a number, each after an address or a range — a line
 * number, `$`, `first~step`, `/regex/` with I or M, a range's end `+N` or `~N` — and a `!`, one to a `;` or a line.
 * Never w, W, r, R or e, nor s with w or e (they write, read another file, run something), braces, a comment, nor a
 * command's own words.
 * @param {string} s @returns {Verdict}
 */
function printOnly(s) {
  const bad = no(`sed's script \`${s.length > 60 ? `${s.slice(0, 60)}…` : s}\` does more than pick lines to print or replace text in them: only line numbers, \`$\` and /regex/, their ranges, p, =, l, d or q, and s/…/…/ with g, p, I, M or a number are known to only read`);
  let i = 0;
  const space = () => {
    while (s[i] === " " || s[i] === "\t") i++;
  };
  const digits = () => {
    const from = i;
    while (i < s.length && s[i] >= "0" && s[i] <= "9") i++;
    return i > from;
  };
  /** One address; `end`: the second of a range, which may be `+N` or `~N`. @param {boolean} end */
  const address = (end) => {
    if (end && (s[i] === "+" || s[i] === "~")) {
      i++;
      return digits();
    }
    if (s[i] === "$") {
      i++;
      return true;
    }
    if (s[i] === "/") {
      i++;
      if (!upTo("/", true)) return false;
      while (s[i] === "I" || s[i] === "M") i++;
      return true;
    }
    if (!digits()) return false;
    if (!end && s[i] === "~") {
      i++;
      return digits();
    }
    return true;
  };
  /** Past the next of `end` not escaped, on one line, after a text or a regex both seds end there (`endsInNoClass`). @param {string} end @param {boolean} regex */
  const upTo = (end, regex) => {
    const from = i;
    for (; i < s.length && s[i] !== end; i++) {
      if (s[i] === "\\") i++;
      if (s[i] === "\n") return false;
    }
    if (i >= s.length) return false;
    const passed = s.slice(from, i++);
    return !regex || endsInNoClass(passed);
  };
  /** `s/regex/text/flags`, any character but a letter, a digit, a space or a backslash in the slash's place. */
  const replaces = () => {
    const mark = s[++i] ?? "";
    if (!/[!-~]/.test(mark) || /[\w\\[\];]/.test(mark)) return false;
    i++;
    if (!upTo(mark, true) || !upTo(mark, false)) return false;
    while (i < s.length && /[gpIiMm\d]/.test(s[i])) i++;
    return true;
  };
  let commands = 0;
  while (i < s.length) {
    space();
    if (s[i] === ";" || s[i] === "\n") {
      i++;
      continue;
    }
    if (i >= s.length) break;
    if (s[i] === "$" || s[i] === "/" || (s[i] >= "0" && s[i] <= "9")) {
      if (!address(false)) return bad;
      space();
      if (s[i] === ",") {
        i++;
        space();
        if (!address(true)) return bad;
        space();
      }
    }
    if (s[i] === "!") {
      i++;
      space();
    }
    if (s[i] === "s") {
      if (!replaces()) return bad;
    } else if (i >= s.length || !SED_PRINTS.includes(s[i])) return bad;
    else i++;
    commands++;
    space();
    if (i < s.length && s[i] !== ";" && s[i] !== "\n") return bad;
  }
  return commands ? YES : bad;
}

/**
 * The toolchains a version query may ask, each with its own version flags (HarnessV3-FailurePoints §8 item 4): the
 * program and one of them, nothing else.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
const VERSIONS = Object.freeze({
  node: ["-v", "--version"],
  npm: ["-v", "--version"],
  npx: ["-v", "--version"],
  deno: ["-V", "--version"],
  bun: ["-v", "--version"],
  tsc: ["-v", "--version"],
  python: ["-V", "--version"],
  python3: ["-V", "--version"],
  pip: ["-V", "--version"],
  pip3: ["-V", "--version"],
  uv: ["-V", "--version"],
  ruby: ["-v", "--version"],
  java: ["-version", "--version"],
  javac: ["-version", "--version"],
  gcc: ["--version"],
  clang: ["--version"],
  make: ["--version"],
  cmake: ["--version"],
  docker: ["-v", "--version"],
  php: ["-v", "--version"],
  perl: ["-v", "--version"],
});
/** A toolchain's version query: the program and one of its version flags. @param {string} prog @param {Word[]} args @param {readonly string[]} flags @returns {Verdict} */
const versionQuery = (prog, args, flags) =>
  args.length === 1 && flags.includes(args[0].text) ? YES : no(`of ${prog}, only ${flags.map((f) => `\`${prog} ${f}\``).join(" and ")} ${flags.length === 1 ? "is" : "are"} known to only read`);

/**
 * The programs that only say what a machine is (x93: a read-only sub-agent on a Mac was refused `uname -sm` and
 * `sw_vers -productVersion`), each with only the words known to print: its single-letter flags, joined or apart
 * (`letters`: `uname -sm`), its long ones and their forms with a value (`forms`), and date one +FORMAT besides
 * (`format`), and where the programs are GNU's an option whose value only says what to print (`gnuValue`: date's -d,
 * the time it prints in place of now). Any other word asks: a word that is no flag says what it would do (`operand`) — a
 * name sets the machine's, a time the clock, a program after arch runs it —, and a flag left out may set something too
 * (hostname's -F and -b, date's -s, BSD date's -d), or reads a file (date's -f and -r).
 * @type {Readonly<Record<string, { letters?: string, long?: readonly string[], forms?: RegExp, format?: boolean, gnuValue?: { short: string, long: string }, operand: string }>>}
 */
const MACHINE_FACTS = Object.freeze({
  uname: { letters: "asnrvmpio", long: ["--all", "--kernel-name", "--nodename", "--kernel-release", "--kernel-version", "--machine", "--processor", "--hardware-platform", "--operating-system"], operand: "uname takes its flags alone" },
  // Its keys, one dash or two (macOS 11 and later read both).
  sw_vers: { long: ["productName", "productVersion", "productVersionExtra", "buildVersion"].flatMap((k) => [`-${k}`, `--${k}`]), operand: "sw_vers takes its keys alone: -productName, -productVersion, -productVersionExtra, -buildVersion" },
  arch: { operand: "arch with anything after it runs a program (macOS's `arch -arm64 <program>`): only `arch` alone only reads" },
  hostname: { letters: "AadfIis", long: ["--alias", "--all-fqdns", "--domain", "--fqdn", "--long", "--ip-address", "--all-ip-addresses", "--short"], operand: "a name sets the machine's: only `hostname` alone, or with its flags that print, only reads" },
  date: {
    letters: "uR",
    long: ["--utc", "--universal", "--rfc-2822", "--rfc-email"],
    forms: /^-I(date|hours|minutes|seconds|ns)?$|^--iso-8601(=(date|hours|minutes|seconds|ns))?$|^--rfc-3339=(date|seconds|ns)$/,
    format: true,
    // GNU's prints the time its value names (`date -d @1700000000`); BSD's sets the clock's summer time.
    gnuValue: { short: "-d", long: "--date" },
    operand: "a time sets the clock: only `date` alone, with a +FORMAT or its flags that print, only reads",
  },
  nproc: { long: ["--all"], forms: /^--ignore=\d+$/, operand: "nproc takes its flags alone" },
  whoami: { operand: "whoami takes nothing here" },
  id: { letters: "Ggnruza", long: ["--group", "--groups", "--name", "--real", "--user", "--zero"], operand: "id takes its flags alone here, saying who it runs as" },
});

/**
 * A program that only says what the machine is, as its `MACHINE_FACTS` entry reads it.
 * @param {string} prog @param {(typeof MACHINE_FACTS)[string]} spec @returns {(args: Word[], at: Place) => Verdict}
 */
const machineFact = (prog, spec) => {
  const letters = spec.letters ? new RegExp(`^-[${spec.letters}]+$`) : null;
  const flags = !!(letters || spec.long?.length || spec.forms);
  return (args, at) => {
    const value = at.bsd ? null : spec.gnuValue;
    let formats = 0;
    for (let i = 0; i < args.length; i++) {
      const w = args[i];
      const t = w.text;
      if (!flags) return no(`${prog} ${t}: ${spec.operand}`);
      if (w.globs.length) return no(`${prog} ${t}: an unquoted glob — quote it`);
      if (letters?.test(t) || spec.long?.includes(t) || spec.forms?.test(t)) continue;
      if (value && (t === value.short || t === value.long)) {
        const v = args[++i];
        if (!v) return no(`${prog} ${t} takes a value`);
        if (v.globs.length) return no(`${prog} ${t} ${v.text}: an unquoted glob — quote it`);
        continue;
      }
      if (value && ((t.startsWith(value.short) && t.length > value.short.length) || t.startsWith(`${value.long}=`))) continue;
      if (spec.format && t.startsWith("+")) {
        if (formats++) return no(`${prog} ${t}: ${prog} takes one +FORMAT`);
        continue;
      }
      return no(t.startsWith("-") ? `${prog} ${t} is not one of its flags known to only print` : `${prog} ${t}: ${spec.operand}`);
    }
    return YES;
  };
};

/** git's diff options that only shape what it prints: never --output, --ext-diff, -O (an order file) or --no-index. */
const GIT_DIFF_LONG = ["patch", "no-patch", "raw", "patch-with-raw", "patch-with-stat", "stat", "numstat", "shortstat", "dirstat", "compact-summary", "summary", "name-only", "name-status", "full-index", "binary", "abbrev", "minimal", "patience", "histogram", "find-renames", "find-copies", "find-copies-harder", "no-renames", "ignore-space-at-eol", "ignore-space-change", "ignore-all-space", "ignore-blank-lines", "ignore-cr-at-eol", "function-context", "text", "no-prefix", "color", "no-color", "color-moved", "word-diff", "check", "exit-code", "quiet", "relative", "no-relative", "no-ext-diff", "no-textconv", "irreversible-delete", "indent-heuristic", "no-indent-heuristic", "cc", "combined-all-paths", "unified"];
/** Those with a value after their `=` or the next word, and those with one only after their `=` (`--unified=5`). */
const GIT_DIFF_VALUES = ["diff-algorithm", "diff-filter", "word-diff-regex", "src-prefix", "dst-prefix", "inter-hunk-context", "stat-width", "stat-name-width", "stat-count"];
const GIT_DIFF_JOINED = ["unified", "stat", "dirstat", "abbrev", "color", "color-moved", "word-diff", "find-renames", "find-copies", "relative"];
/** git log's own, beside its diff options: what it walks, picks and prints. */
const GIT_LOG_LONG = ["oneline", "graph", "decorate", "no-decorate", "all", "branches", "tags", "remotes", "follow", "reverse", "no-merges", "merges", "first-parent", "abbrev-commit", "no-abbrev-commit", "parents", "children", "left-right", "boundary", "cherry", "cherry-pick", "cherry-mark", "left-only", "right-only", "topo-order", "date-order", "author-date-order", "simplify-by-decoration", "source", "regexp-ignore-case", "all-match", "invert-grep", "extended-regexp", "fixed-strings", "perl-regexp", "basic-regexp", "pretty", "relative-date", "full-history", "no-walk", "walk-reflogs", "use-mailmap", "no-use-mailmap", "notes", "no-notes", "full-diff", "log-size"];
const GIT_LOG_VALUES = ["max-count", "skip", "since", "after", "until", "before", "author", "committer", "grep", "date", "decorate-refs", "decorate-refs-exclude", "glob", "exclude", "encoding"];
const GIT_LOG_JOINED = ["format", "pretty", "decorate", "branches", "tags", "remotes", "min-parents", "max-parents", "notes"];
/** @type {Spec} git log and git show: -U, -B, -M and -C with a value only joined (`-U5`, `-M50`) */
const GIT_LOG = {
  flags: "pusRzDWwbaimEFP",
  values: "nSGl",
  joined: "UBMC",
  count: true,
  long: set(...GIT_DIFF_LONG, ...GIT_LOG_LONG),
  longValues: set(...GIT_DIFF_VALUES, ...GIT_LOG_VALUES),
  longJoined: set(...GIT_DIFF_JOINED, ...GIT_LOG_JOINED),
  dashed: set("-S", "-G", "--grep"),
};
/** @type {Spec} */
const GIT_DIFF = { flags: "pusRzDWwba", values: "SGl", joined: "UBMC", long: set(...GIT_DIFF_LONG, "cached", "staged", "merge-base"), longValues: set(...GIT_DIFF_VALUES), longJoined: set(...GIT_DIFF_JOINED), dashed: set("-S", "-G") };
/** @type {Spec} git status: each value only joined (`-uno`, `--find-renames=50`) */
const GIT_STATUS = {
  flags: "sbvz",
  joined: "u",
  long: set("short", "branch", "porcelain", "long", "verbose", "untracked-files", "ignored", "column", "no-column", "ahead-behind", "no-ahead-behind", "renames", "no-renames", "find-renames", "show-stash", "ignore-submodules", "null"),
  longJoined: set("porcelain", "untracked-files", "ignored", "column", "ignore-submodules", "find-renames"),
};
/** @type {Spec} git rev-parse: alone, `--glob`, `--since` and their like are no options of its, and it prints them */
const GIT_REV_PARSE = {
  flags: "q",
  long: set("verify", "quiet", "short", "abbrev-ref", "symbolic", "symbolic-full-name", "show-toplevel", "show-prefix", "show-cdup", "git-dir", "git-common-dir", "absolute-git-dir", "is-inside-git-dir", "is-inside-work-tree", "is-bare-repository", "is-shallow-repository", "show-superproject-working-tree", "show-object-format", "all", "branches", "tags", "remotes"),
  longValues: set("git-path"),
  longJoined: set("short", "abbrev-ref", "branches", "tags", "remotes", "show-object-format", "glob", "exclude", "since", "after", "until", "before", "path-format", "disambiguate"),
};
/** @type {Spec} git branch, listing: never a name to make, move, copy or delete. `--contains` and its like take the next
 * word where there is one */
const GIT_BRANCH = {
  flags: "arlvi",
  long: set("list", "all", "remotes", "verbose", "ignore-case", "show-current", "color", "no-color", "column", "no-column", "merged", "no-merged", "contains", "no-contains", "omit-empty"),
  longValues: set("contains", "no-contains", "merged", "no-merged", "points-at", "sort", "format"),
  longJoined: set("color", "column"),
};
/** @type {Spec} git tag, listing: as git branch, a name alone makes one */
const GIT_TAG = {
  flags: "li",
  joined: "n",
  long: set("list", "ignore-case", "column", "no-column", "color", "contains", "no-contains", "merged", "no-merged", "omit-empty"),
  longValues: set("contains", "no-contains", "merged", "no-merged", "points-at", "sort", "format"),
  longJoined: set("color", "column"),
};
/** @type {Spec} git grep: its first operand is the pattern. Never -O (it runs a pager), -f (patterns from a file) or --no-index */
const GIT_GREP = {
  flags: "vwiIaGEPFnlLzcohHWqpr",
  values: "eABCm",
  count: true,
  long: set("cached", "untracked", "exclude-standard", "invert-match", "word-regexp", "ignore-case", "text", "recursive", "no-recursive", "extended-regexp", "basic-regexp", "fixed-strings", "perl-regexp", "line-number", "column", "files-with-matches", "name-only", "files-without-match", "null", "only-matching", "count", "color", "no-color", "break", "heading", "show-function", "function-context", "and", "or", "not", "all-match", "quiet", "full-name", "no-textconv"),
  longValues: set("max-depth", "threads", "max-count", "context", "after-context", "before-context"),
  longJoined: set("color"),
  dashed: set("-e"),
  patternShort: "e",
};
/** @type {Spec} */
const GIT_LS_FILES = {
  flags: "cdomsiuktvfz",
  values: "x",
  long: set("cached", "deleted", "others", "modified", "ignored", "stage", "unmerged", "killed", "directory", "no-empty-directory", "eol", "deduplicate", "exclude-standard", "error-unmatch", "full-name", "abbrev"),
  longValues: set("exclude", "with-tree", "format"),
  longJoined: set("abbrev"),
};
/** @type {Spec} git blame: never --contents, -S or --ignore-revs-file, which read a file of their own */
const GIT_BLAME = {
  flags: "bcltpfnsew",
  values: "L",
  joined: "MC",
  long: set("root", "show-stats", "porcelain", "line-porcelain", "show-name", "show-number", "show-email", "first-parent", "reverse", "minimal", "abbrev"),
  longValues: set("date", "since"),
  longJoined: set("abbrev"),
};
/** @type {Spec} */
const GIT_LS_TREE = { flags: "drtlz", long: set("name-only", "name-status", "object-only", "full-name", "full-tree", "long", "abbrev"), longJoined: set("abbrev", "format") };
/** @type {Spec} git cat-file, one object: never --filters or --textconv, which run what the config names */
const GIT_CAT_FILE = { flags: "epts" };
/** @type {Spec} */
const GIT_CHECK_IGNORE = { flags: "qvnz", long: set("quiet", "verbose", "non-matching", "no-index") };
/** @type {Spec} */
const GIT_MERGE_BASE = { flags: "a", long: set("all", "octopus", "independent", "is-ancestor", "fork-point") };
/** @type {Spec} */
const GIT_DESCRIBE = { flags: "", long: set("all", "tags", "contains", "long", "always", "exact-match", "first-parent", "abbrev"), longValues: set("match", "exclude", "candidates"), longJoined: set("abbrev") };
/** @type {Spec} */
const GIT_WORKTREE = { flags: "vz", long: set("porcelain", "verbose") };
/** git's reading forms. @type {Readonly<Record<string, Spec>>} */
const GIT_FORMS = Object.freeze({
  status: GIT_STATUS, log: GIT_LOG, show: GIT_LOG, diff: GIT_DIFF, "rev-parse": GIT_REV_PARSE,
  "rev-list": { ...GIT_LOG, long: set(...GIT_DIFF_LONG, ...GIT_LOG_LONG, "count") },
  grep: GIT_GREP, "ls-files": GIT_LS_FILES, blame: GIT_BLAME, "ls-tree": GIT_LS_TREE, "cat-file": GIT_CAT_FILE,
  "check-ignore": GIT_CHECK_IGNORE, "merge-base": GIT_MERGE_BASE, describe: GIT_DESCRIBE,
  branch: GIT_BRANCH, tag: GIT_TAG, worktree: GIT_WORKTREE, stash: GIT_LOG,
});
const GIT_FORM_NAMES = Object.keys(GIT_FORMS).map((f) => (f === "branch" || f === "tag" ? `${f} --list` : f === "worktree" || f === "stash" ? `${f} list` : f)).join(", ");

/** The git folder a worktree's `.git` file names, as written; "" where it names none. @param {string} file */
const gitdirIn = (file) => /^gitdir:[ \t]*(.+?)[ \t]*$/m.exec(readFileSync(file, "utf8"))?.[1] || "";

/**
 * Whether git, run in `dir`, finds the working folder's own repository: in the working folder itself, which holds its
 * `.git` — a folder with its HEAD, or a worktree's file naming a git folder outside — or at the top of a worktree of
 * that repository the run reads (`ownWorktree`). Anywhere else git searches folders the agent could write for a
 * repository, and runs the commands its config names.
 * @param {Place} at @param {string} [dir]  where git runs: a `-C`'s folder, else where the command runs
 * @returns {Verdict}
 */
function repository(at, dir = at.cwd) {
  if (normCase(resolve(dir)) !== normCase(resolve(at.root))) {
    if (!at.reads.some((r) => normCase(r.dir) === normCase(resolve(dir)))) return no("git runs here only in the working folder itself: in another folder, files the agent wrote could pass for a repository, whose config names commands git runs");
    const own = repository(at, at.root);
    if (!own.ok) return own;
    return ownWorktree(resolve(dir), at) ? YES : no(`${dir} is no worktree of the working folder's own repository, by git's own records: there, files an agent wrote could pass for a repository, whose config names commands git runs`);
  }
  const dot = join(at.root, ".git");
  try {
    const st = lstatSync(dot);
    if (st.isDirectory()) return existsSync(join(dot, "HEAD")) ? YES : no(".git holds no HEAD: git would read the working folder itself as a repository");
    if (!st.isFile()) return no(".git is a link");
    const gitdir = gitdirIn(dot);
    if (!gitdir) return no(".git names no git folder");
    return reaches(resolve(at.root, gitdir), at) ? no(`.git names a git folder inside the working folder (${gitdir}), whose config the agent could write`) : YES;
  } catch {
    return no("the working folder holds no .git of its own: git would search the folders above it");
  }
}

/**
 * Whether `dir`, a folder the run reads, is the top of a worktree of the working folder's own repository by git's own
 * records (the owner's of 11-09), the working folder's having passed `repository`: its `.git` is that repository's git
 * folder itself — the main folder's — or a file naming a record in that folder's `worktrees`, whose `commondir` names
 * it and whose `gitdir` names this `.git` back, as `git worktree add` writes them. git there runs with the working
 * folder's own config, and the records it reads lie outside the working folder — or in its own `.git`, where a write
 * asks in every mode and a run that only reads makes none. Each by its real path, each with its HEAD: in doubt, no.
 * @param {string} dir @param {Place} at
 */
function ownWorktree(dir, at) {
  /** @param {string} a @param {string} b */
  const same = (a, b) => normCase(a) === normCase(b);
  /** The git folder a record's `commondir` names. @param {string} record */
  const commonOf = (record) => realpathSync(resolve(record, readFileSync(join(record, "commondir"), "utf8").trim()));
  try {
    // The working folder's git folder: its own `.git`, or the one its record's `commondir` names — never one inside
    // the working folder but its own `.git`.
    const own = join(at.root, ".git");
    let common = "";
    if (lstatSync(own).isDirectory()) common = realpathSync(own);
    else {
      const record = realpathSync(resolve(at.root, gitdirIn(own)));
      common = existsSync(join(record, "commondir")) ? commonOf(record) : record;
      if (reaches(common, at)) return false;
    }
    const dot = join(dir, ".git");
    const st = lstatSync(dot);
    if (st.isDirectory()) return same(realpathSync(dot), common) && existsSync(join(dot, "HEAD"));
    if (!st.isFile()) return false;
    const named = gitdirIn(dot);
    if (!named) return false;
    const record = realpathSync(resolve(dir, named));
    return (
      same(dirname(record), join(common, "worktrees")) &&
      existsSync(join(record, "HEAD")) &&
      same(commonOf(record), common) &&
      same(realpathSync(resolve(record, readFileSync(join(record, "gitdir"), "utf8").trim())), realpathSync(dot))
    );
  } catch {
    return false;
  }
}

/** find's words that stand alone: operators, tests and actions that print. */
const FIND_PLAIN = set("(", ")", "!", ",", "-not", "-a", "-and", "-o", "-or", "-print", "-print0", "-prune", "-quit", "-ls", "-empty", "-true", "-false", "-readable", "-writable", "-executable", "-nouser", "-nogroup", "-depth", "-xdev", "-mount", "-noleaf", "-daystart");
/** find's words that take one value (a pattern, a number, a format; `-newer`'s is a path). Never -exec, -ok, -delete, -fprint, -fls, -L, -follow. */
const FIND_VALUE = set("-name", "-iname", "-path", "-ipath", "-wholename", "-iwholename", "-regex", "-iregex", "-regextype", "-type", "-size", "-mtime", "-mmin", "-atime", "-amin", "-ctime", "-cmin", "-perm", "-user", "-group", "-uid", "-gid", "-links", "-inum", "-maxdepth", "-mindepth", "-printf", "-newer", "-newermt");

/**
 * Filament's own command line (src/cli): the forms that only ask the Filament that runs what it is — over this machine's
 * loopback, the data folder its own default — and their flags that only shape the answer. Never one that changes it,
 * signs in or starts an agent (doctor), prints the key, or reads a config it would write (where); never `--data-dir`,
 * whose folder could name another address to call. Each form's words after its name: the list of their choices, `*`
 * one word of any text (a provider's id, a model's name), never a flag.
 * @type {Record<string, readonly (readonly string[])[]>}
 */
const FILAMENT_READS = Object.freeze({ status: [[]], models: [[]], chats: [[], ["archived"]], threads: [["*"], ["list", "*"]], desk: [[], ["list"], ["map"]], agents: [[], ["list"], ["limits"], ["preview", "*", "chat", "*"], ["preview", "*", "model", "*"]], keys: [[], ["list"], ["show", "*"]], routes: [[], ["list"], ["show", "*"]], memory: [[], ["show"]] });
const FILAMENT_FLAGS = set("--json", "--help", "-h");

/**
 * Why Filament's own command line is no read for another machine's agents (an exec of their device, a chat they
 * started): it asks this machine's Filament over its loopback as this machine's person, with every right theirs lack —
 * the person's chats, settings, agents, keys and memory.
 */
const NOT_THEIRS = "Filament's command line asks this machine's Filament as its person, with rights another machine's agents do not have";

/** Filament's own command line's script: the one an agent's Environment names, run by this Node (app/agent/environment.js). */
const CLI_SCRIPT = fileURLToPath(new URL("../../../bin/filament.js", import.meta.url));

/**
 * Filament's command line as the agent's Environment names it, by its path (the review of 9fc83b83a: the line names a
 * path, and only the bare name was read): the installed app's `bin/filament` (its .cmd too), or this Node — by its path,
 * or `node` found on the PATH — on Filament's own script. Each a file outside the working folder, which the agent could
 * not have written. → the words after the program the CLI's rules read, and whether `node` is looked up; null where the
 * command is not it.
 * @param {Word} prog @param {Word[]} args @param {Place} at @returns {{ args: Word[], node: boolean } | null}
 */
function filamentByPath(prog, args, at) {
  const same = (/** @type {string} */ a, /** @type {string} */ b) => normCase(resolve(a)) === normCase(resolve(b));
  /** The file is there, and the agent could not have written it. @param {string} p */
  const outside = (p) => {
    try {
      return statSync(p).isFile() && !reaches(realpathSync(p), at);
    } catch {
      return false;
    }
  };
  const t = prog.text;
  const { electron, execPath } = at.runtime ?? RUNTIME;
  if (electron && /[\\/]/.test(t)) {
    const shim = join(dirname(execPath), "bin", "filament");
    if ((same(t, shim) || same(t, `${shim}.cmd`)) && outside(resolve(t))) return { args, node: false };
  }
  const script = args[0]?.text || "";
  if (!script || args[0].globs.length || !same(script, CLI_SCRIPT) || !outside(CLI_SCRIPT)) return null;
  if (t === "node") return { args: args.slice(1), node: true };
  if (/[\\/]/.test(t) && same(t, execPath) && outside(execPath)) return { args: args.slice(1), node: false };
  return null;
}

/**
 * `filament <form>`, a form that only reads, `filament help [form]`, `filament settings get <path>` or its version.
 * @param {Word[]} args @returns {Verdict}
 */
function filamentCli(args) {
  const glob = args.find((w) => w.globs.length);
  if (glob) return no(`filament ${glob.text}: an unquoted glob — quote it`);
  const words = args.map((w) => w.text);
  const flags = words.filter((w) => w.startsWith("-"));
  const [form, ...rest] = words.filter((w) => !w.startsWith("-"));
  if (!form) return flags.length && flags.every((f) => ["-v", "--version", "-h", "--help"].includes(f)) ? YES : no("filament with no command starts Filament");
  const bad = flags.find((f) => !FILAMENT_FLAGS.has(f));
  if (bad) return no(`filament ${bad}: of its flags, only --json and --help are read here`);
  const reads =
    form === "help" ? rest.length <= 1 : form === "settings" ? rest.length === 2 && rest[0] === "get" : Object.hasOwn(FILAMENT_READS, form) && FILAMENT_READS[/** @type {keyof typeof FILAMENT_READS} */ (form)].some((c) => c.length === rest.length && c.every((x, i) => x === "*" || x === rest[i]));
  return reads ? YES : no(`filament ${[form, ...rest].join(" ")} is not one of its forms that only read: status, models, chats, chats archived, threads <chat>, desk, agents, agents limits, agents preview, keys, keys show <id>, routes, routes show <model>, memory, settings get <path>, help`);
}

/** @type {Record<string, (args: Word[], at: Place) => Verdict>} */
const PROGRAMS = {
  ls: reader("ls", LS),
  cat: reader("cat", CAT),
  head: reader("head", HEAD),
  tail: (/** @type {Word[]} */ args, /** @type {Place} */ at) => {
    const follows = args.find((w) => TAIL_FOLLOWS.test(w.text));
    return follows ? no(`tail ${follows.text} follows the file (tail's old form of -f): it never ends`) : reader("tail", HEAD)(args, at);
  },
  wc: reader("wc", WC),
  du: reader("du", DU),
  grep: searcher("grep", GREP),
  rg: searcher("rg", RG),
  cut: reader("cut", CUT),
  paste: reader("paste", { flags: "sz", values: "d", long: set("serial", "zero-terminated"), longValues: set("delimiters"), stops: true }),
  // -S and -w with a value only joined: BSD's od has neither.
  od: reader("od", { flags: "abBcdDeFfhHiIlLOosvxX", values: "AjNt", joined: "Sw", long: set("output-duplicates", "traditional"), longValues: set("address-radix", "skip-bytes", "read-bytes", "format"), longJoined: set("strings", "width"), stops: true }),
  ...Object.fromEntries(["awk", "gawk", "mawk"].map((prog) => [prog, awk(prog)])),
  diff: differ,
  cmp: reader("cmp", { flags: "bls", values: "in", long: set("print-bytes", "verbose", "quiet", "silent") }),
  fold: reader("fold", { flags: "bs", values: "w", long: set("bytes", "spaces"), longValues: set("width") }),
  nl: reader("nl", { flags: "p", values: "bdfhilnsvw" }),
  // Never -c, which reads the files a list names.
  ...Object.fromEntries(["md5sum", "sha1sum", "sha256sum"].map((prog) => [prog, reader(prog, { flags: "btz", long: set("binary", "text", "zero", "tag") })])),
  // Never -f (names from a file), -m (its own rules) or -z (it runs a program to unpack).
  file: reader("file", { flags: "bhik", long: set("brief", "mime", "mime-type", "mime-encoding", "no-dereference", "keep-going") }),
  sort: reader("sort", SORT),
  // Its input, if named, is its one operand: a second is the file it writes. BSD's uniq (macOS) reads no option after
  // its first operand: one there is that second operand.
  uniq(args, at) {
    const after = optionAfterOperand(args, UNIQ);
    if (after) return no(`uniq ${after}: an option after its input — put it before`);
    const p = parse("uniq", args, UNIQ);
    if (!("operands" in p)) return p;
    if (p.operands.length > 1) return no(`uniq ${p.operands[1].text}: uniq's second operand is a file it writes`);
    if (p.operands[0]?.globs.length && !p.operands[0].settled) return no(`uniq ${p.operands[0].text}: a glob may pick two files, and uniq writes the second`);
    return p.operands.length ? operand(p.operands[0], at) : YES;
  },
  // Its sets are characters, never paths; a glob in one is the shell reading a folder: quoted, it is a set.
  tr(args) {
    const p = parse("tr", args, TR);
    if (!("operands" in p)) return p;
    if (!p.operands.length || p.operands.length > 2) return no("tr takes one set or two");
    const starred = p.operands.find((w) => w.globs.length);
    return starred ? no(`tr ${starred.text}: a set with an unquoted glob — quote it`) : YES;
  },
  // Its script is its first operand, unless `-e` gave it — BSD's only before that operand —; each picks lines to print
  // (`printOnly`).
  sed(args, at) {
    return eachReading("sed", args, SED, at, (p) => {
      const [first, ...rest] = p.operands;
      if (!p.patterned && !first) return no("sed with no script");
      if (!p.patterned && first.globs.length) return no("sed's script has an unquoted glob — quote it");
      for (const script of p.patterned ? p.patterns : [first.text]) {
        const v = printOnly(script);
        if (!v.ok) return v;
      }
      for (const w of p.patterned ? p.operands : rest) {
        const v = operand(w, at);
        if (!v.ok) return v;
      }
      return YES;
    });
  },
  find(args, at) {
    let i = 0;
    // Its starting points come first: paths, until the expression begins. One that starts with `-` is read as the
    // expression, so a glob may not start one.
    for (; i < args.length && !args[i].text.startsWith("-") && !FIND_PLAIN.has(args[i].text); i++) {
      if (args[i].globs[0] === 0) return no(`find ${args[i].text}: a glob that starts a word can expand into an expression`);
      const v = operand(args[i], at);
      if (!v.ok) return v;
    }
    for (; i < args.length; i++) {
      const t = args[i].text;
      if (args[i].globs.length) return no(`find ${t}: an unquoted glob — quote find's patterns`);
      if (FIND_PLAIN.has(t)) continue;
      if (!FIND_VALUE.has(t)) return no(`find ${t} is not a word known to only read`);
      const v = args[++i];
      if (!v) return no(`find ${t} needs a value`);
      if (v.globs.length) return no(`find ${t}: an unquoted glob — quote find's patterns`);
      if (t === "-newer") {
        const p = place(v.text, at);
        if (!p.ok) return p;
      }
    }
    return YES;
  },
  pwd: (args) => (args.every((w) => w.text === "-L" || w.text === "-P") ? YES : no("pwd takes -L or -P only")),
  ...Object.fromEntries(Object.entries(VERSIONS).map(([prog, flags]) => [prog, (/** @type {Word[]} */ args) => versionQuery(prog, args, flags)])),
  ...Object.fromEntries(Object.entries(MACHINE_FACTS).map(([prog, spec]) => [prog, machineFact(prog, spec)])),
  git(args, at) {
    if (args.length === 1 && args[0].text === "--version") return YES;
    let i = 0;
    // Where git runs: the folder one `-C` names, read from where the command runs (`repository` says which may), its
    // operands read from there; else where the command runs.
    let there = at;
    for (; ; i++) {
      const t = args[i]?.text;
      if (t === "--no-pager" || t === "--no-optional-locks") continue;
      if (t !== "-C") break;
      if (there !== at) return no("git -C twice before its form: one is read here");
      const w = args[++i];
      if (!w?.text || w.globs.length) return no("git -C before its form takes one folder, named");
      const p = place(w.text, at);
      if (!p.ok) return no(`git -C before its form: ${p.why}`);
      there = { ...at, cwd: p.abs };
    }
    const form = args[i]?.text ?? "";
    if (form.startsWith("-")) return no(`git ${form} before its form: only --no-pager and --no-optional-locks are read here, and one -C to the working folder or a worktree of its repository that the run reads — -c, --git-dir and their like change the repository or the config it runs with`);
    if (!Object.hasOwn(GIT_FORMS, form)) return no(form ? `git ${form} is not one of git's reading forms: ${GIT_FORM_NAMES}` : "git with no form");
    const repo = repository(there);
    if (!repo.ok) return repo;
    const program = programNamed(resolve(there.cwd));
    if (program) return no(`git ${form} could run a program the repository itself names: ${program}`);
    const rest = args.slice(i + 1);
    const p = parse(`git ${form}`, rest, GIT_FORMS[form]);
    if (!("operands" in p)) return p;
    const signed = p.given.find(([o, v]) => (/^--(?:format|pretty)$/.test(o) && /%[-+ ]?G|%\(\*?signature/.test(v)) || (o === "--sort" && v.includes("signature")));
    if (signed) return no(`git ${form} ${signed[0]}=${signed[1]}: git checks a signature by running a program`);
    const shaped = rest.find((w) => w.globs.length && /^--(?:format|pretty|sort)=/.test(w.text));
    if (shaped) return no(`git ${form} ${shaped.text}: a value with an unquoted glob — quote it`);
    if (form === "branch") {
      // Listing only: with a name and no --list, git branch makes one. Its operands are patterns, never paths.
      if (p.operands.length && !rest.some((w) => w.text === "--list" || /^-[a-z]*l[a-z]*$/.test(w.text))) return no("git branch lists only with --list: with a name, it makes a branch");
      const glob = p.operands.find((w) => w.globs.length);
      return glob ? no(`git branch ${glob.text}: a pattern with an unquoted glob — quote it`) : YES;
    }
    if (form === "tag") {
      if (p.operands.length && !rest.some((w) => w.text === "--list" || /^-i?li?$/.test(w.text))) return no("git tag lists only with --list: with a name, it makes a tag");
      const glob = p.operands.find((w) => w.globs.length);
      return glob ? no(`git tag ${glob.text}: a pattern with an unquoted glob — quote it`) : YES;
    }
    if (form === "stash") return p.operands.length === 1 && rest[0].text === "list" ? YES : no("git stash is read only as `git stash list`");
    if (form === "worktree") return p.operands.length === 1 && p.operands[0].text === "list" ? YES : no("git worktree is read only as `git worktree list`");
    if (form === "grep") {
      if (there.theirs) return no(`git grep reads every file of the repository, ${NOT_READ_BY_THEM}`);
      if (!p.patterned) {
        const pattern = p.operands.shift();
        if (!pattern) return no("git grep with no pattern");
        if (pattern.globs.length) return no("git grep's pattern has an unquoted glob — quote it");
      }
    }
    for (const w of p.operands) {
      const v = operand(w, there);
      if (!v.ok) return v;
      const c = there.theirs ? committed(w, there) : YES;
      if (!c.ok) return c;
    }
    // Of two places of which one lies outside the repository, git diff reads every file below them, as diff does.
    const past = form === "diff" && there.past && p.operands.length ? walksPast("git diff", p.operands, there, null) : null;
    return past ? no(past) : YES;
  },
  // echo prints its words; a word with a glob is still the shell reading a folder. Its options only shape the output,
  // so a name it expands into one does no harm.
  echo(args, at) {
    let i = 0;
    while (i < args.length && /^-[neE]+$/.test(args[i].text)) i++;
    for (const w of args.slice(i))
      if (w.globs.length && !w.settled) {
        const v = glob(w, at);
        if (!v.ok) return v;
      }
    return YES;
  },
  // printf prints its words by a format of `%s` alone: `%n` and -v set a name, and zsh reads a number's word (`%d`, a
  // width of `*`) as arithmetic, which runs what it names.
  printf(args, at) {
    const [format, ...words] = args;
    if (!format || format.globs.length || format.status || !/^(?!-)(?:[^%]|%%|%-?\d*s)*$/.test(format.text)) return no("printf is read here only with a format of text and `%s`");
    return PROGRAMS.echo([{ text: "", globs: [], quoted: true }, ...words], at);
  },
  // Names looked for on the PATH, none run; as zsh's own, which says its own words for them too.
  which(args) {
    const p = parse("which", args, { flags: "as" });
    if (!("operands" in p)) return p;
    const path = p.operands.find((w) => w.globs.length || /[\\/]/.test(w.text));
    return path ? no(`which ${path.text}: it takes names here, never a path or a glob`) : YES;
  },
  filament: filamentCli,
};

/** The variables that change which repository, config, programs or output a Git read has. */
const GIT_CHANGES = /^GIT_(?:DIR|WORK_TREE|COMMON_DIR|CONFIG(?:_(?:COUNT|KEY_\d+|VALUE_\d+|PARAMETERS|GLOBAL|SYSTEM))?|EXEC_PATH|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|EXTERNAL_DIFF|TRACE.*|PAGER|ATTR_SOURCE|DIFF_OPTS|GRAFT_FILE|SHALLOW_FILE|NAMESPACE)$/i;

/**
 * Both shells use the same Git checks after splitting the command into literal arguments.
 * @param {Word[]} args @param {Place} at @param {Record<string, string | undefined>} env
 */
export function readOnlyGit(args, at, env) {
  if (Object.keys(env).some((k) => GIT_CHANGES.test(k) && env[k]))
    return no("the environment changes Git's repository, config, programs or output");
  return PROGRAMS.git(args, at);
}

const CD_FIRST = "`cd` only first, before the commands it runs in: `cd <folder> && …`";
/**
 * `cd <folder>`, first and before the commands it runs in: one folder, inside the working folder or a folder added to
 * it, with no link on the way (a later path's leading `..` is read by its letters from it). A pipe runs it apart from what follows, which stays in the working
 * folder. A CDPATH could land it elsewhere.
 * @param {Word[]} args @param {string} sep  what joins it to the next command @param {Record<string, string | undefined>} env @param {Place} at
 * @returns {Verdict}
 */
function cd(args, sep, env, at) {
  if (!sep) return no(CD_FIRST);
  if (sep === "|") return no("a `cd` piped into a command does not move it");
  if (Object.keys(env).some((x) => (at.gitBash ? x.toUpperCase() : x) === "CDPATH")) return no("a CDPATH is set, and `cd` could land elsewhere");
  if (args.length !== 1 || args[0].globs.length || args[0].text.startsWith("-")) return no("`cd` takes one folder, named");
  const p = place(args[0].text, at);
  if (!p.ok) return p;
  let real = "";
  try {
    real = realpathSync(p.abs);
  } catch {
    return no(`cd ${args[0].text}: no such folder`);
  }
  if (!at.anywhere && linkOnTheWay(p.abs, real, at)) return no(`cd ${args[0].text}: a link on the way`);
  at.cwd = cwdAt(p.abs, real, at);
  return YES;
}

/**
 * Whether a folder inside the working folder or one added to it is reached through a link, by its letters against its
 * real path: a path's leading `..` is read by its letters from it. One outside them all is.
 * @param {string} abs @param {string} real @param {Place} at
 */
function linkOnTheWay(abs, real, at) {
  const base = [{ dir: resolve(at.root), real: at.realRoot }, ...at.reads].find((b) => within(abs, b.dir));
  return !base || normCase(real) !== normCase(join(base.real, relative(base.dir, abs)));
}

/**
 * Where a command runs after a `cd`, as its later paths are read from it: by its letters, which a link on the way
 * never stands between — else, where its reads land anywhere, by its real path, so a leading `..` climbs where the
 * system climbs from it (the second read of 11-28: `cd <link> && git -C .. diff` read by the link's letters named the
 * working folder, and git ran in the repository behind the link, whose config names the commands it runs).
 * @param {string} abs @param {string} real @param {Place} at
 */
const cwdAt = (abs, real, at) => (at.anywhere && linkOnTheWay(abs, real, at) ? real : abs);

/**
 * The folder a call names for its command to run in (Antigravity's `Cwd`), as `cd` takes one: inside the working folder
 * or a folder added to it, there, and reached through no link — another machine's agents' never a repository's own
 * `.git` or a credentials folder (`place`). The command's paths are read from it.
 * @param {string} folder @param {Place} at @returns {Verdict}
 */
function runsIn(folder, at) {
  const p = place(folder, at);
  if (!p.ok) return no(`it runs in ${folder}, and ${p.why}`);
  let real = "";
  try {
    real = realpathSync(p.abs);
  } catch {
    return no(`it runs in ${folder}, which is not there`);
  }
  if (!at.anywhere && linkOnTheWay(p.abs, real, at)) return no(`it runs in ${folder}, reached through a link`);
  at.cwd = cwdAt(p.abs, real, at);
  return YES;
}

/** A PATH entry as a searched folder: an absolute one, or the note that stops the search there. @param {string} d @param {boolean} gitBash @returns {Searched} */
function entry(d, gitBash) {
  if (gitBash && /^[\\/]{2}/.test(d)) return { dir: d, note: "a network folder, not touched here" };
  if (gitBash ? /^[A-Za-z]:[\\/]/.test(d) : d.startsWith("/")) return { dir: d };
  return { dir: d || "an empty entry", note: d ? "relative to the folder a command runs in" : "the folder a command runs in" };
}

/**
 * The folders the shell searches for a program, in its order. Git Bash: its own two, $HOME\bin (the launcher takes
 * HOME, else HOMEDRIVE and HOMEPATH, else USERPROFILE — each is searched here), then the Windows PATH, whose empty
 * entries it drops. Elsewhere the PATH, or bash's own when there is none.
 * @param {Record<string, string | undefined>} env @param {import("./shell.js").Shell} shell @returns {Searched[]}
 */
function searchPath(env, shell) {
  if (shell.kind !== "git-bash") return String(env.PATH ?? BASH_DEFAULT_PATH).split(":").map((d) => entry(d, false));
  const git = dirname(dirname(shell.file));
  /** A POSIX path as Git Bash reads it: /c/… is the drive, any other /… is under Git's own folder. @param {string} p */
  const fromMsys = (p) => (/^\/[A-Za-z](\/|$)/.test(p) ? `${p[1]}:/${p.slice(3)}` : p.startsWith("/") ? join(git, p) : p);
  /** @param {string} name */
  const all = (name) => Object.keys(env).filter((k) => k.toUpperCase() === name).map((k) => String(env[k] ?? ""));
  const homes = [...all("HOME"), ...all("HOMEDRIVE").flatMap((d) => all("HOMEPATH").map((p) => d + p)), ...all("USERPROFILE")].filter(Boolean);
  return [
    { dir: join(git, "mingw64", "bin") },
    { dir: join(git, "usr", "bin") },
    ...homes.map((h) => entry(join(fromMsys(h), "bin"), true)),
    ...all("PATH")
      .flatMap((p) => p.split(";"))
      .map((d) => d.trim().replace(/^"(.*)"$/, "$1"))
      .filter(Boolean)
      .map((d) => entry(fromMsys(d), true)),
  ];
}

/**
 * Why the shell could run something other than the program under `prog`'s name, or null. It searches `dirs` in order,
 * and one the agent could write to — or one that moves, or is not touched — asks unless the program was surely found
 * before it: an executable file of that name (Git Bash: the name, or `<name>.exe`) whose real path is outside. In doubt
 * the search goes on. Not found at all, bash says so and nothing runs — but a program that `must` be found (a toolchain,
 * git: HarnessV3-FailurePoints §8 item 4) asks then, and at a name standing on the way that Filament can't read, as a
 * Windows app alias is: the shell may run it, and it may open the Store.
 * @param {string} prog @param {Searched[]} dirs @param {Place} at @param {boolean} [must] @returns {string | null}
 */
function lookUp(prog, dirs, at, must = false) {
  for (const s of dirs) {
    const note = s.note || (reaches(s.dir, at) ? "inside the working folder" : "");
    if (note) return `the PATH searches ${s.dir} (${note}) before it finds ${prog}`;
    for (const name of at.gitBash ? [prog, `${prog}.exe`] : [prog]) {
      const file = join(s.dir, name);
      /** @type {import("node:fs").Stats} */
      let st;
      try {
        st = statSync(file);
      } catch (/** @type {any} */ e) {
        if (must && e?.code !== "ENOENT" && e?.code !== "ENOTDIR") return `${file} stands on the PATH before any ${prog} Filament can read`;
        continue;
      }
      if (!st.isFile()) continue;
      let real = "";
      try {
        if (!at.gitBash) accessSync(file, constants.X_OK);
        real = realpathSync(file);
      } catch {
        if (must) return `${file} stands on the PATH before any ${prog} Filament can read`;
        continue;
      }
      return reaches(real, at) ? `${prog} is ${file}, which leads into the working folder` : null;
    }
  }
  return must ? `${prog} is not found on the PATH` : null;
}

/**
 * Why the shell an agent names for its command could be something it wrote, or null: a file named by its whole path,
 * outside the working folder. @param {string} program @param {Place} at @returns {string | null}
 */
function shellOutside(program, at) {
  if (!isAbsolute(program)) return `${program} is found from the folder the command runs in`;
  try {
    if (!statSync(program).isFile()) return `${program} is no file`;
    return reaches(realpathSync(program), at) ? `${program} leads into the working folder` : null;
  } catch {
    return `${program} cannot be read`;
  }
}

/**
 * Whether `command` only reads, run by `shell` in the working folder `root` with `env` (the hands' `safeEnv()`):
 * yes, or no with the reason. Anything this reader cannot read is a no. `reads`: the folders added to the working
 * folder, where a path it reads may land too — a run that only reads, its repository's worktrees among them, where git's
 * reading forms run too. `agentsDevice`: the command runs for another machine's agents — an exec of their device
 * (http/admin/exec.js), a chat they started —, for whom Filament's own command line is no read (`NOT_THEIRS`), nor a
 * path in a repository's own `.git` or a credentials folder, named or searched through (`NOT_READ_BY_THEM`). `cwd`: the
 * folder the command runs in where its call names another than the working folder (Antigravity's `Cwd`), read as a
 * `cd` to it is (`runsIn`): its paths are read from there. `anywhere`: its reads may land anywhere — whether a command
 * held to reading only reads wherever it reads, which its gate judges by the mode it reads under (agent/tools.js
 * `gate`'s `held`) —, never for another machine's agents. `past`: with `anywhere`, the person's own agent outside Full
 * access, whose read past the working folder keeps out of what fs-fence.js `keptPast` names. `platform`: the system it runs on, by Node's names (this
 * one's): on macOS (`darwin`) its programs are BSD's, and a command line is read as BSD's reads it too (`eachReading`).
 * `runtime`: the one Filament runs on, whose own command line is a read (`filamentByPath`). `program`: the shell as the
 * agent names it (Codex's `/bin/zsh`), which must stand outside the working folder (`shellOutside`).
 * @param {string} command
 * @param {{ root: string, program?: string | null, shell: import("./shell.js").Shell, env?: Record<string, string | undefined>, reads?: readonly string[], agentsDevice?: boolean, cwd?: string | null, anywhere?: boolean, past?: boolean, platform?: string, runtime?: Runtime }} o
 * @returns {Verdict}
 */
export function readOnlyCommand(command, { root, shell, program = null, env = {}, reads = [], agentsDevice = false, cwd = null, anywhere = false, past = false, platform = process.platform, runtime = RUNTIME }) {
  if (!BASHES.has(shell.kind)) return no(`${shell.name} is not a bash: its syntax is not read here`);
  let realRoot = "";
  try {
    realRoot = realpathSync(root);
  } catch {
    return no("the working folder does not exist");
  }
  const zsh = shell.kind === "zsh";
  const as = { zsh, expands: shell.kind !== "sh", env };
  const read = readShell(String(command ?? ""), zsh);
  if (!("list" in read)) return read;
  const { list } = read;
  /** @type {Place} */
  const at = { root, realRoot, cwd: resolve(root), gitBash: shell.kind === "git-bash", reads: readsAt(reads), theirs: agentsDevice, anywhere: anywhere && !agentsDevice, past: past && anywhere && !agentsDevice, bsd: platform === "darwin", runtime, looks: { left: LOOKS_MOST } };
  const why = program ? shellOutside(program, at) : null;
  if (why) return no(why);
  if (cwd) {
    const v = runsIn(cwd, at);
    if (!v.ok) return v;
  }
  /** Each way the commands may run: from where, and as what: all of them from the folder a `cd` moves to, and what still
   * runs where that fails. @type {{ at: Place, steps: import("./shell-words.js").Step[], fails: string }[]} */
  const ways = [];
  // The first command that does more than set names, where it is a `cd`.
  const n = setsFirst(list);
  const head = list[n] && "words" in list[n] ? stepsOf(list.slice(0, n + 1), as) : null;
  if (head && !("steps" in head)) return head;
  const step = head?.steps[0];
  const moves = step && "words" in step && step.words[0]?.text === "cd" ? step.words.slice(1) : null;
  // One that runs only where setting a name fails never does, and in a pipe it moves nothing.
  if (moves && list.slice(0, n).some((x) => x.sep !== ";" && x.sep !== "&&")) return no(CD_FIRST);
  if (moves) {
    /** Where the command starts: a `cd` that fails leaves the rest there. */
    const start = at.cwd;
    const { sep } = list[n];
    const v = cd(moves, sep, env, at);
    if (!v.ok) return v;
    /** What follows, with the names set before the cd. @param {import("./shell-words.js").Item[]} items @param {import("./shell-words.js").Sep} before */
    const after = (items, before) => (n ? [...list.slice(0, n - 1), { ...list[n - 1], sep: before }, ...items] : items);
    const all = stepsOf(after(list.slice(n + 1), sep), { ...as, before: n ? "" : sep });
    if (!("steps" in all)) return all;
    ways.push({ at, steps: all.steps, fails: "" });
    // Tied by `&&` and then only `&&` and `|`, nothing runs if the cd fails; else what stands after the first other.
    const tied = n + 1 + list.slice(n).findIndex((x) => x.sep !== "&&" && x.sep !== "|");
    if (tied < list.length) {
      const rest = stepsOf(after(list.slice(tied), ";"), { ...as, unset: setBy(list.slice(n + 1, tied)) });
      const fails = `if \`cd ${moves[0].text}\` fails, the rest runs in ${cwd ? "the folder its call names" : "the working folder"}, and there `;
      if (!("steps" in rest)) return no(fails + rest.why);
      ways.push({ at: { ...at, cwd: start }, steps: rest.steps, fails });
    }
  } else {
    const all = stepsOf(list, as);
    if (!("steps" in all)) return all;
    ways.push({ at, steps: all.steps, fails: "" });
  }
  /** @type {Set<string>} */
  const looked = new Set();
  /** @param {import("./shell-words.js").Step} step @param {Place} at @returns {Verdict} */
  const judge = (step, at) => {
    if ("picks" in step) return glob(step.picks, at, step.split);
    const [prog, ...args] = step.words;
    if (!prog) return no("a command whose words are all empty");
    if (prog.text.includes("=")) return no("a variable set before the program");
    if (prog.text === "cd") return no(CD_FIRST);
    if (step.words.some((w) => w.status) && (prog.status || !BUILTINS.has(prog.text))) return no("a `$?` in the words of a program that may take it for a file or an option: only echo and printf print it");
    // Filament's own command line, as the agent's Environment names it: by its path.
    const cli = filamentByPath(prog, args, at);
    if (agentsDevice && (cli || prog.text === "filament")) return no(NOT_THEIRS);
    if (cli) {
      const v = filamentCli(cli.args);
      if (v.ok && cli.node) looked.add("node");
      return v;
    }
    // A word with a glob keeps the glob's characters, which no program's name holds: it is refused here too.
    if (!Object.hasOwn(PROGRAMS, prog.text)) return no(`\`${prog.text}\` is not one of the programs known to only read`);
    const v = prog.text === "git" ? readOnlyGit(args, at, env) : PROGRAMS[prog.text](args, at);
    if (v.ok && !BUILTINS.has(prog.text)) looked.add(prog.text);
    return v;
  };
  for (const way of ways)
    for (const step of way.steps) {
      const v = judge(step, way.at);
      if (!v.ok) return way.fails ? no(way.fails + v.why) : v;
    }
  const dirs = looked.size ? searchPath(env, shell) : [];
  for (const prog of looked) {
    const why = lookUp(prog, dirs, at, prog === "git" || prog === "filament" || Object.hasOwn(VERSIONS, prog));
    if (why) return no(why);
  }
  return YES;
}
