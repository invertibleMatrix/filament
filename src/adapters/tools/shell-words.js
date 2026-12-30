// @ts-check
// What a shell makes of a command before it runs anything, for the reader that says whether it only reads
// (read-only-commands.js): its simple commands, each a list of words as its program receives them.
// - The syntax read is that file's: quotes, escapes, `;`, `&&`, `||`, `|`, line breaks, output to /dev/null alone.
//   Anything else is a refusal in words, never a guess. `sh` may be a shell that expands no brace (dash): under it one
//   is refused.
// - Bash's own steps are taken where the command's text alone says what comes of them: a brace expansion (`{a,b}.js`,
//   `{1..5}`); a group (`{ a; b; } | wc`); a `for` over words written in it, its body once for each; a name the command
//   sets itself to such words (`F=src/x.js; grep -n foo $F`). A name it does not set is the environment's, which may
//   hold a secret, and stays refused, as every substitution does.
// - A name set only if a command before it succeeds, or in a pipe, is known to nobody from there on.
// - A `for` over a wildcard (`for f in src/*.js`) hands its body the wildcard, once, whatever it picks — itself where
//   it picks nothing, so bash may pick names for `x$f` again. The body runs
//   as often as there are names, so one it sets itself is known only after it is set there: what the round before left
//   in it, or none did, nobody can tell. Unquoted, its value is split at each space and may be a wildcard again: the
//   reader is told (`split`), and lets it only where no name in those folders has either.
// - `$?` is digits nobody knows: a word it stands in says so (`status`).
// - zsh takes the same steps, but splits no unquoted value, and reads more into `$f:h`, `$f[1]` and a `=` that starts a
//   word: those are refused.

/** A word as the program receives it: where its wildcards stand, whether any of it was quoted; `settled`: its wildcards
 * came by a name whose loop the shell had them picked for already, and the word picks nothing itself; `status`: a `$?`
 * stands in it, read as `0`. @typedef {{ text: string, globs: number[], quoted: boolean, settled?: true, status?: true }} Word */
/** A piece of a word as written: text, a wildcard's character, a brace or comma that may expand, `$?`, or a name's value;
 * `open`: a name with no braces of its own, which ends where its letters do. @typedef {{ k: "text" | "glob" | "brace" | "status" | "name", s: string, q: boolean, open?: boolean }} Piece */
/** What joins a command to the next, "" after the last. @typedef {"" | ";" | "&&" | "||" | "|"} Sep */
/** One command of a list: words, a `for`, or a group. @typedef {{ sep: Sep, words: Piece[][] } | { sep: Sep, name: string, over: Piece[][], body: Item[] } | { sep: Sep, body: Item[] }} Item */
/** What runs: a simple command's words, or a wildcard a `for` has the shell pick names for; `split`: a name so picked
 * stands unquoted. @typedef {{ words: Word[] } | { picks: Word, split: boolean }} Step */
/** @typedef {{ ok: false, why: string }} No */
/** A name's value, `null` where nobody can tell it; `from`: the wildcards of loops it came by.
 * @typedef {Map<string, { text: string, globs: number[], from: Word[], status?: true } | null>} Names */

/** @param {string} why @returns {No} */
const no = (why) => ({ ok: false, why });
/** A refusal on its way out of the readers below. */
class Refused extends Error {}
/** @param {string} why @returns {never} */
const refuse = (why) => {
  throw new Refused(why);
};

/** What an unquoted character outside the syntax means — each asks. @type {Record<string, string>} */
const OUTSIDE = {
  $: "a `$` (a variable or a substitution)",
  "`": "a backtick (a substitution)",
  "(": "a parenthesis (a subshell)",
  ")": "a parenthesis (a subshell)",
  "{": "a brace (a group or an expansion)",
  "}": "a brace (a group or an expansion)",
  "<": "a `<` (input from a file, or a substitution)",
  "~": "a `~` (a home folder)",
  "\r": "a carriage return",
};
const IN_QUOTES = "a `$` or a backtick inside double quotes";

/** The most words a brace expansion makes, the most commands a command's loops run, and the most words of them all. */
const WORDS_MOST = 500;
const STEPS_MOST = 500;
const ALL_WORDS_MOST = 20_000;
/** How deep loops and groups stand in one another, and the most braces of one word. */
const DEEP_MOST = 20;
const BRACES_MOST = 40;

/**
 * A name a command may set for itself: one no program reads from its environment, nor the shell for its own ends. An
 * assignment changes the environment of the programs after it where the name was exported before, and whoever reads
 * this cannot see what the agent's shell exports: so a name in lower-case letters first and no underscore (a program's
 * are capitals, the proxies' have one), or a letter or two (`F`, `D1`), or one of these few; never one zsh ties to the
 * shell itself (`path` is its PATH), nor one the environment has in any case (Windows tells `temp` from `TEMP` nowhere).
 */
const OWN_NAME = /^(?:[a-z][A-Za-z0-9]*|[A-Z][A-Z0-9]?|FILE|FILES|DIR|ROOT|BASE|SRC|LOG)$/;
const ZSH_NAMES = new Set(
  ("path cdpath fpath fignore mailpath manpath prompt argv status pipestatus psvar signals watch histchars options aliases galiases saliases functions builtins commands modules parameters history historywords dirstack " +
    "jobdirs jobtexts jobstates termcap terminfo keymaps widgets userdirs usergroups nameddirs reswords patchars funcstack functrace funcfiletrace funcsourcetrace sysparams errnos langinfo mapfile epochtime").split(" "),
);
/** @param {string} name @param {Record<string, string | undefined>} env */
const settable = (name, env) => {
  if (!OWN_NAME.test(name) || ZSH_NAMES.has(name) || Object.keys(env).some((k) => k.toLowerCase() === name.toLowerCase())) refuse(`\`${name}\` is not a name read here as the command's own: programs or the shell may read it — use a short lower-case one`);
};

/** The name of a `$NAME` or `${NAME}` that starts at `i`, and where it ends; null for anything else a `$` starts. @param {string} src @param {number} i @param {boolean} zsh */
function nameAt(src, i, zsh) {
  const named = /\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/y;
  named.lastIndex = i;
  const m = named.exec(src);
  if (!m) return null;
  const next = src[i + m[0].length] ?? "";
  // `$f[1]` is an element, and in zsh `$f:h` a modifier.
  if (m[1] && (next === "[" || (zsh && next === ":"))) return null;
  return { name: m[1] || m[2], end: i + m[0].length - 1, open: !!m[1] };
}

/**
 * The command as the shell splits it: its commands, each a list of words in pieces, and what joins each to the next.
 * Redirections to /dev/null are read and dropped.
 * @param {string} src @param {boolean} zsh @returns {{ commands: Piece[][][], seps: Sep[] }}
 */
function lex(src, zsh) {
  /** @type {Piece[][][]} */
  const commands = [];
  /** @type {Sep[]} */
  const seps = [];
  /** @type {Piece[][]} */
  let words = [];
  /** @type {Piece[] | null} */
  let w = null;
  const add = (/** @type {Piece["k"]} */ k, /** @type {string} */ s, q = false, open = false) => {
    w ||= [];
    const last = w[w.length - 1];
    if (k === "text" && last?.k === "text" && last.q === q) last.s += s;
    else w.push({ k, s, q, open });
  };
  /** The word so far, as its letters: a name may hold nothing. */
  const said = () => (w || []).map((p) => (p.k === "name" ? "" : p.s)).join("");
  const endWord = () => {
    if (w) words.push(w);
    w = null;
  };
  const endCommand = (/** @type {Sep} */ sep) => {
    endWord();
    commands.push(words);
    seps.push(sep);
    words = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === " " || c === "\t") endWord();
    // A line break after what already ended a command, or joined it to the next, is none of its own.
    else if (c === "\n") {
      if (words.length || w) endCommand(";");
    } else if (c === ";") endCommand(";");
    else if (c === "&") {
      if (src[i + 1] !== "&") refuse(src[i + 1] === ">" ? "`&>` sends output to a file" : "a lone `&` runs a command in the background");
      endCommand("&&");
      i++;
    } else if (c === "|") {
      if (src[i + 1] === "&") refuse("`|&` is a redirection this check does not read");
      const or = src[i + 1] === "|";
      endCommand(or ? "||" : "|");
      if (or) i++;
    } else if (c === ">") {
      // The descriptor is a word of digits alone before the `>` (bash's own rule): 1 or 2, else standard output.
      let fd = 1;
      const before = /** @type {Piece[] | null} */ (w); // `add` sets it, where the checker's flow analysis cannot see
      if (before?.length === 1 && before[0].k === "text" && !before[0].q && /^\d+$/.test(before[0].s)) {
        if (before[0].s !== "1" && before[0].s !== "2") refuse(`a redirection of descriptor ${before[0].s}`);
        fd = Number(before[0].s);
        w = null;
      } else endWord();
      if (src[i + 1] === "&") {
        // The two outputs joined, nothing written: `2>&1` and `>&2` only.
        const to = src[i + 2];
        if (!((fd === 2 && to === "1") || (fd === 1 && to === "2")) || !/^$|^[ \t\n;&|]/.test(src.slice(i + 3, i + 4))) refuse("a redirection other than `2>&1` and `>&2`");
        i += 2;
        continue;
      }
      if (src[i + 1] === "|") refuse("`>|` writes a file");
      if (src[i + 1] === ">") i++;
      let j = i + 1;
      while (src[j] === " " || src[j] === "\t") j++;
      const m = /^\/dev\/null(?=$|[ \t\n;&|])/.exec(src.slice(j));
      if (!m) return refuse("output into a file: only /dev/null reads nothing back");
      i = j + m[0].length - 1;
    } else if (c === "'") {
      const j = src.indexOf("'", i + 1);
      if (j < 0) refuse("an unclosed quote");
      add("text", src.slice(i + 1, j), true);
      i = j;
    } else if (c === '"') {
      add("text", "", true);
      let j = i + 1;
      for (; j < src.length && src[j] !== '"'; j++) {
        const d = src[j];
        if (d === "$" && src[j + 1] === "?") {
          add("status", "0", true);
          j++;
          continue;
        }
        const named = d === "$" ? nameAt(src, j, zsh) : null;
        if (named) {
          add("name", named.name, true);
          j = named.end;
          continue;
        }
        if (d === "`" || (d === "$" && /[\w*@#$!{([=~^+-]/.test(src[j + 1] ?? ""))) refuse(IN_QUOTES);
        if (d === "\\" && src[j + 1] === "\n") refuse("a line continuation");
        // Inside double quotes a backslash escapes only `"`, `\`, `$` and a backtick; before anything else it stays.
        if (d === "\\" && ['"', "\\", "$", "`"].includes(src[j + 1])) j++;
        add("text", src[j], true);
      }
      if (j >= src.length) refuse("an unclosed quote");
      i = j;
    } else if (c === "\\") {
      const d = src[i + 1];
      if (d === undefined || d === "\n" || d === "\r") refuse("a line continuation");
      add("text", d, true);
      i++;
    } else if (c === "#" && !w) refuse("a comment");
    else if (c === "=" && zsh && /^(?:|[A-Za-z_]\w*=(?:.*:)?|.*[{,])$/s.test(said())) refuse("a word that starts with `=`, which zsh makes the path of a program");
    else if (c === "~") {
      // bash expands a tilde that starts a word, or follows a `=` or `:` in one that reads as an assignment.
      if (/^$|[=:{,]/.test(said())) refuse(OUTSIDE[c]);
      add("text", c);
    } else if (c === "$" && src[i + 1] === "?") {
      add("status", "0");
      i++;
    } else if (c === "$" && nameAt(src, i, zsh)) {
      const named = /** @type {{ name: string, end: number, open: boolean }} */ (nameAt(src, i, zsh));
      add("name", named.name, false, named.open);
      i = named.end;
    } else if (c === "{" || c === "}" || c === ",") add("brace", c);
    else if (Object.hasOwn(OUTSIDE, c)) refuse(OUTSIDE[c]);
    else if (c === "*" || c === "?" || c === "[") add("glob", c);
    else add("text", c);
  }
  endCommand("");
  return { commands, seps };
}

/** A word that is these letters, unquoted, as the shell reads one of its own words. @param {Piece[] | undefined} w */
const plain = (w) => (w?.length === 1 && !w[0].q && (w[0].k === "text" || w[0].k === "brace") ? w[0].s : null);

/** The commands as a list, each `for` and each group whole. @param {{ commands: Piece[][][], seps: Sep[] }} read @returns {Item[]} */
function listOf({ commands, seps }) {
  // A `;` or a line break ends the last command; it starts none.
  if (commands.length > 1 && !commands[commands.length - 1].length && seps[seps.length - 2] === ";") {
    commands.pop();
    seps.pop();
    seps[seps.length - 1] = "";
  }
  let at = 0;
  let deep = 0;
  /** The list up to the word that ends it. @param {string | null} end @returns {Item[]} */
  const list = (end) => {
    /** @type {Item[]} */
    const items = [];
    for (; at < commands.length; at++) {
      const words = commands[at];
      const head = plain(words[0]);
      if (end && head === end) {
        if (words.length > 1 || !items.length || items[items.length - 1].sep !== ";") refuse(`\`${end}\` ends its commands alone, after a \`;\` or a line break`);
        return items;
      }
      if (head === "for") {
        const name = plain(words[1]) ?? "";
        if (!/^[A-Za-z_]\w*$/.test(name) || plain(words[2]) !== "in" || words.length < 4 || seps[at] !== ";" || plain(commands[at + 1]?.[0]) !== "do") refuse("a `for` other than `for name in words; do …; done`");
        at++;
        items.push({ name, over: words.slice(3), body: inside("done"), sep: seps[at] });
      } else if (head === "{") items.push({ body: inside("}"), sep: seps[at] });
      else if (!words.length) refuse(commands.length === 1 ? "no command" : "an empty command");
      else items.push({ words, sep: seps[at] });
    }
    return end ? refuse(`a \`${end}\` is missing`) : items;
  };
  /** What stands between a `do` or a `{`, which the command at `at` starts with, and its `end`. @param {string} end */
  const inside = (end) => {
    if (++deep > DEEP_MOST) refuse("loops and groups in one another, too deep");
    commands[at] = commands[at].slice(1);
    // A `do` on a line of its own.
    if (!commands[at].length) at++;
    const items = list(end);
    deep--;
    return items;
  };
  return list(null);
}

/**
 * The words a brace expansion makes of one: `a{b,c}d`, one in another, `{1..5}`. `{}` is itself; any other brace that
 * expands into nothing is refused. @param {Piece[]} w @returns {Piece[][]}
 */
function braces(w) {
  const from = w.findIndex((p) => p.k === "brace" && p.s !== ",");
  if (from < 0) return [w];
  if (w.filter((p) => p.k === "brace").length > BRACES_MOST) refuse("a brace expansion into too many words");
  let to = -1;
  /** @type {number[]} */
  const cuts = [from];
  for (let i = from, deep = 0; i < w.length && to < 0; i++) {
    if (w[i].k !== "brace") continue;
    if (w[i].s === "{") deep++;
    else if (w[i].s === "}" && --deep <= 0) to = i;
    else if (w[i].s === "," && deep === 1) cuts.push(i);
  }
  if (w[from].s !== "{" || to < 0) return refuse(OUTSIDE["{"]);
  /** @type {Piece[][]} */
  let made = [];
  if (cuts.length > 1) made = cuts.flatMap((c, n) => braces(w.slice(c + 1, cuts[n + 1] ?? to)));
  else if (to === from + 1) made = [[{ k: "text", s: "{}", q: false }]];
  else {
    const m = to === from + 2 && w[from + 1].k === "text" && !w[from + 1].q ? /^(-?\d{1,6})\.\.(-?\d{1,6})$/.exec(w[from + 1].s) : null;
    if (!m) return refuse(OUTSIDE["{"]);
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (Math.abs(b - a) >= WORDS_MOST) refuse("a brace expansion into too many words");
    if ([m[1], m[2]].some((x) => /^-?0\d/.test(x))) refuse("a range of numbers with a zero first, which one bash keeps (`01`) and an older one drops");
    for (let n = a; a <= b ? n <= b : n >= b; n += a <= b ? 1 : -1) made.push([{ k: "text", s: String(n), q: false }]);
  }
  const after = braces(w.slice(to + 1));
  if (made.length * after.length > WORDS_MOST) refuse("a brace expansion into too many words");
  return made.flatMap((m) => after.map((x) => [...w.slice(0, from), ...m, ...x]));
}

/**
 * A word with its names' values in it; null for one of nothing but empty values unquoted, which is no word at all.
 * `whole`: an assignment's value, which the shell neither splits nor picks names for. `from` takes the wildcards its
 * names came by, `split` those of the ones bash splits.
 * @param {Piece[]} w @param {Names} names @param {boolean} zsh @param {{ whole?: boolean, from?: Word[], split?: Word[] }} [o] @returns {Word | null}
 */
function wordOf(w, names, zsh, { whole = false, from = [], split = [] } = {}) {
  /** @type {Word} */
  const out = { text: "", globs: [], quoted: false };
  let own = false;
  /** The whole word, as its names' values make it. */
  const all = w.map((p) => (p.k === "name" ? (names.get(p.s)?.text ?? "") : p.s)).join("");
  for (const [i, p] of w.entries()) {
    // bash expands the braces first: of `$f{1,2}`, the names `$f1` and `$f2`; zsh, the names.
    if (p.open && w[i + 1]?.k === "text" && !w[i + 1].q && /^\w/.test(w[i + 1].s)) refuse(`\`$${p.s}\` with a brace expansion after it: write \`\${${p.s}}\``);
    if (p.q) out.quoted = true;
    if (p.k === "status") out.status = true;
    if (p.k !== "name") {
      if (p.k === "glob" && !whole) {
        out.globs.push(out.text.length);
        own = true;
      }
      out.text += p.s;
      continue;
    }
    const v = names.get(p.s);
    if (v === undefined) return refuse(p.q ? IN_QUOTES : OUTSIDE.$);
    if (v === null) return refuse(`\`$${p.s}\`, which is set only if a command before it succeeds, in a pipe, or by a loop over a wildcard`);
    if (!p.q && !whole) {
      // A loop whose wildcard picks nothing hands on the wildcard itself, which bash picks names for again where it stands
      // unquoted: none for the same one, nor below it (`$f/x`), but others beside other text (`src/$f`).
      const same = v.from.length === 1 ? v.from[0].text : null;
      if (v.globs.length && !zsh && (same === null || !(all === same || all.startsWith(`${same}/`)))) own = true;
      if (/[\s*?[\]{}\\]/.test(v.globs.length ? [...v.text].filter((_, n) => !v.globs.includes(n)).join("") : v.text)) return refuse(`\`$${p.s}\` unquoted, whose value holds a space or a wildcard: quote it`);
      if (!zsh) split.push(...v.from);
    }
    from.push(...v.from);
    if (v.status) out.status = true;
    out.globs.push(...v.globs.map((g) => out.text.length + g));
    out.text += v.text;
  }
  if (out.globs.length && !own) out.settled = true;
  return out.text || out.quoted || whole ? out : null;
}

/** The name an assignment sets, or null for a word that is none. @param {Piece[] | undefined} w */
const assigns = (w) => (w?.[0]?.k === "text" && !w[0].q && /^([A-Za-z_]\w*)=/.exec(w[0].s)?.[1]) || null;

/** How many commands a list starts with that only set names. @param {readonly Item[]} items */
export const setsFirst = (items) => {
  const n = items.findIndex((x) => !("words" in x && x.words.every((w) => assigns(w))));
  return n < 0 ? items.length : n;
};

/** The names a list sets, those of its loops too. @param {readonly Item[]} items @returns {string[]} */
export const setBy = (items) =>
  items.flatMap((x) => ("body" in x ? [...("name" in x ? [x.name] : []), ...setBy(x.body)] : x.words.every((w) => assigns(w)) ? x.words.map((w) => /** @type {string} */ (assigns(w))) : []));

/**
 * The command read: its list of commands, or why it cannot be read here. `zsh`: zsh splits it.
 * @param {string} src @param {boolean} [zsh] @returns {{ list: Item[] } | No}
 */
export function readShell(src, zsh = false) {
  try {
    return { list: listOf(lex(src, zsh)) };
  } catch (e) {
    if (e instanceof Refused) return no(e.message);
    throw e;
  }
}

/**
 * What a list runs, in order, each `for` as often as it runs, every word as its program receives it; or why that cannot
 * be told here. `expands`: whether the shell surely expands a brace. `before`: what joins the list to the command before
 * it. `unset`: names set in a part of the command that did not run, which hold nothing.
 * @param {readonly Item[]} list @param {{ zsh?: boolean, expands?: boolean, env?: Record<string, string | undefined>, before?: Sep, unset?: readonly string[] }} [o]
 * @returns {{ steps: Step[] } | No}
 */
export function stepsOf(list, { zsh = false, expands = true, env = {}, before = "", unset = [] } = {}) {
  /** @type {Step[]} */
  const steps = [];
  let ran = 0;
  let made = 0;
  /** @returns {{ word: Word, from: Word[] }[]} */
  const wordsOf = (/** @type {Piece[][]} */ words, /** @type {Names} */ names) => {
    if (!expands && words.some((w) => w.some((p) => p.k === "brace" && p.s !== ","))) refuse(OUTSIDE["{"]);
    /** @type {Word[]} */
    const split = [];
    const all = words.flatMap((w) => {
      const each = braces(w);
      // An empty word a brace expansion made (`{,x}`) is one in zsh, none in bash.
      return each.flatMap((x) => {
        /** @type {Word[]} */
        const from = [];
        const word = wordOf(x, names, zsh, { from, split }) ?? (zsh && each.length > 1 ? { text: "", globs: [], quoted: true } : null);
        return word ? { word, from } : [];
      });
    });
    for (const picks of new Set(split)) steps.push({ picks, split: true });
    made += all.length;
    if (made > ALL_WORDS_MOST) refuse("loops and braces that make too many words");
    return all;
  };
  /** @param {readonly Item[]} items @param {Names} names @param {Sep} before */
  const run = (items, names, before) => {
    // Whether the next one runs whatever came of those before it.
    let sure = true;
    /** @type {Sep} */
    let sep = before;
    for (const x of items) {
      if (++ran > STEPS_MOST) refuse("a loop that runs too many commands");
      sure = sep === "||" ? false : sep === "&&" ? sure : true;
      const piped = sep === "|" || x.sep === "|";
      sep = x.sep;
      const sets = "words" in x && x.words.every((w) => assigns(w));
      // What is set where it may not run, or in a pipe's own shell, is known to nobody after it.
      const kept = sure && !piped;
      const here = kept ? names : new Map(names);
      if (sets) {
        for (const w of x.words) {
          const name = /** @type {string} */ (assigns(w));
          settable(name, env);
          if (w.some((p) => p.k === "brace" && p.s !== ",")) refuse(OUTSIDE["{"]);
          /** @type {Word[]} */
          const from = [];
          const v = /** @type {Word} */ (wordOf([{ ...w[0], s: w[0].s.slice(name.length + 1) }, ...w.slice(1)], here, zsh, { whole: true, from }));
          here.set(name, { text: v.text, globs: v.globs, from, ...(v.status ? { status: v.status } : {}) });
        }
      } else if ("words" in x) {
        const words = wordsOf(x.words, here).map((w) => w.word);
        steps.push({ words });
      } else if ("name" in x) {
        settable(x.name, env);
        const over = wordsOf(x.over, here);
        // Run as often as a wildcard picks names: what its body sets holds what the round before left, or nothing yet.
        const again = over.some(({ word }) => word.globs.length) ? setBy(x.body) : [];
        for (const { word: w, from } of over) {
          const picks = w.globs.length && !w.settled;
          if (picks) steps.push({ picks: w, split: false });
          for (const name of again) here.set(name, null);
          here.set(x.name, { text: w.text, globs: w.globs, from: picks ? [w] : from, ...(w.status ? { status: w.status } : {}) });
          run(x.body, here, "");
        }
        if (over.some(({ word }) => word.globs.length)) for (const name of [x.name, ...again]) here.set(name, null);
      } else run(x.body, here, "");
      if (!kept) for (const name of setBy([x])) names.set(name, null);
      if (!sets) sure = false;
    }
  };
  try {
    run(list, new Map(unset.map((n) => [n, { text: "", globs: [], from: [] }])), before);
    return { steps };
  } catch (e) {
    if (e instanceof Refused) return no(e.message);
    throw e;
  }
}
