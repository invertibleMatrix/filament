// @ts-check
// What a shell makes of a command before it runs anything (src/adapters/tools/shell-words.js), held against the shells
// themselves: every word read here must be the word the real one hands its program.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { SHELL } from "../src/adapters/tools/shell.js";
import { readShell, stepsOf } from "../src/adapters/tools/shell-words.js";

/** The commands `src` runs, each as its words, or why it is not read. @param {string} src @param {{ zsh?: boolean, expands?: boolean, env?: Record<string, string> }} [o] */
const read = (src, o = {}) => {
  const r = readShell(src, o.zsh);
  if (!("list" in r)) return r.why;
  const s = stepsOf(r.list, o);
  return "steps" in s ? s.steps.map((x) => ("words" in x ? x.words.map((w) => w.text) : { picks: x.picks.text, ...(x.split ? { split: true } : {}) })) : s.why;
};

/** The shells here that this file's commands can be run by. @type {{ name: string, file: string, zsh: boolean }[]} */
const SHELLS = [
  ...(SHELL.kind === "git-bash" || SHELL.kind === "bash" ? [{ name: SHELL.name, file: SHELL.file, zsh: false }] : []),
  ...(process.platform !== "win32" && existsSync("/bin/zsh") ? [{ name: "zsh", file: "/bin/zsh", zsh: true }] : []),
];
/** Each command's `show` calls as the shell itself runs them in `cwd`, the words between marks. @param {{ file: string, zsh: boolean }} sh @param {string[]} commands @param {string} [cwd] */
const really = (sh, commands, cwd) => {
  const script = [`show() { printf '\\001'; for w in "$@"; do printf '\\002%s' "$w"; done; }`, ...commands.map((c) => `${c}\nprintf '\\003'`)].join("\n");
  const out = execFileSync(sh.file, [...(sh.zsh ? ["-f"] : ["--noprofile", "--norc"]), "-s"], { input: script, encoding: "utf8", maxBuffer: 1 << 26, cwd });
  return out.split("\u0003").slice(0, -1).map((ran) => ran.split("\u0001").slice(1).map((words) => words.split("\u0002").slice(1)));
};
/** The words read, without the program's own name. @param {string} src @param {boolean} zsh */
const shown = (src, zsh) => {
  const r = read(src, { zsh });
  return typeof r === "string" ? r : r.map((x) => (Array.isArray(x) ? x.slice(1) : x));
};

/** A name longer than any of a person's. */
const LONG = "a".repeat(80);

const COMMANDS = [
  "show a 'b c' \"d  e\" f\\ g '' \"\"",
  "show a{b,c}d {x,y}{1,2} {a,{b,c}}z {,q} pre{,}",
  "show {1..5} {3..1} {-2..1} f{8..11}.js",
  "show {} a{}b , a,b '{a,b}' \\{a,b\\} \"{a,b}\"",
  "F=src/x.js; show $F \"$F\" ${F}.bak \"${F}x\" pre$F",
  "F='a b'; show \"$F\" \"x $F y\"",
  "F=; show $F \"$F\" x$F",
  "F=a G=b; show $F$G \"$F\"$G",
  "F=a; F=${F}b; show $F",
  "for f in a b c; do show $f; done",
  "for f in a b\ndo\n  show \"$f\" x\n  show {$f,y}\ndone",
  "for f in {1..3}; do for g in x y; do show $f$g; done; done; show $f $g",
  "for f in a:b c:d; do show \"${f}\"; done",
  "{ show a; show b; }; show c",
  "show a; show b && show c || true",
  "show \"end\\$\" \"a\\\\b\" \"c\\\"d\" \"e\\`f\" \"g\\h\" 'i\\j' k\\l",
  "show \"x$\" 'a$b' \"100% $\"",
  "show a\n\n\nshow b\n",
  "show a >/dev/null 2>&1; show b 2>/dev/null",
  "show HEAD~3 a=b --x={1,2} --include=x.{js,ts}",
  "show $? \"code: $?\"",
];

describe("the shell's words (shell-words.js)", () => {
  for (const sh of SHELLS) {
    test(`${sh.name} hands its programs the words read here`, () => {
      const ran = really(sh, COMMANDS);
      COMMANDS.forEach((c, i) => {
        const mine = shown(c.replace(" || true", ""), sh.zsh);
        // What went to /dev/null is not in what came back.
        assert.deepEqual(c.includes(">/dev/null 2>&1") ? mine.slice(1) : mine, ran[i], c);
      });
    });

    test(`${sh.name} reads words made of any of its pieces as they are read here`, () => {
      const pieces = ["a", "b.js", "-n", "1", ",", "=", ":", "'q r'", "'*'", '"s  t"', '""', "\\ ", "\\$", "\\{", '"\\$"', '"\\\\"', "$x", '"$x"', "${x}", "$e", '"$e"', '"$s"', "{1,2}", "{c,'d e'}", "{,z}", "{2..4}", "{}", "{$x,y}", "$?", '"$?"', "$a80", '"$a80"', '{"$s",w}', "{a,{b,c}}", "}", "{", "~", "@", "%", "^", "+", "/"];
      let seed = 20261230;
      const roll = (/** @type {number} */ n) => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >>> 12) % n;
      const made = Array.from({ length: 900 }, () => `show ${Array.from({ length: 1 + roll(3) }, () => Array.from({ length: 1 + roll(4) }, () => pieces[roll(pieces.length)]).join("")).join(" ")}`);
      const all = made.map((c) => `x=val; e=; s='two words'; ${LONG}=long; ${c}`.replaceAll("$a80", `$${LONG}`)).map((c) => ({ c, mine: shown(c, sh.zsh) })).filter((r) => typeof r.mine !== "string");
      assert.ok(all.length > 300, `${all.length} of ${made.length} are read`);
      const ran = really(sh, all.map((r) => r.c));
      all.forEach((r, i) => assert.deepEqual(r.mine, ran[i], r.c));
    });
  }

  test("a loop over a wildcard hands its body the wildcard, picked once", () => {
    assert.deepEqual(read("for f in src/*.js b; do wc -l $f; done"), [{ picks: "src/*.js" }, { picks: "src/*.js", split: true }, ["wc", "-l", "src/*.js"], ["wc", "-l", "b"]]);
    assert.deepEqual(read("for f in src/*.js; do wc -l \"$f\"; done"), [{ picks: "src/*.js" }, ["wc", "-l", "src/*.js"]]);
    assert.deepEqual(read("for f in src/*.js; do g=a$f; wc $g; done", { zsh: true }), [{ picks: "src/*.js" }, ["wc", "asrc/*.js"]], "zsh splits none");
  });

  test("what a loop over a wildcard sets in its body is known only after it is set there", () => {
    for (const c of ["p=echo; for f in *; do $p a; p=bash; done", "d=src; for f in src/*; do cat $d/x; d=/etc; done", "a=1; b=2; for f in *; do echo $a; a=$b; b=3; done", "for f in *; do x=1; done; echo $x", "for f in *; do ls; done; echo $f", "p=a; for f in *; do for g in 1 2; do $p; p=b; done; done"])
      assert.match(String(read(c)), /by a loop over a wildcard$/, c);
    assert.deepEqual(read("for f in *; do x=1; echo $x; done"), [{ picks: "*" }, ["echo", "1"]]);
    assert.deepEqual(read("x=1; for f in a b; do echo $x; x=2; done"), [["echo", "1"], ["echo", "2"]], "one over words is run through");
  });

  test("a name whose value cannot be told is refused, never guessed", () => {
    for (const [c, why, o] of /** @type {[string, RegExp, object?][]} */ ([
      ["show $HOME", /^a `\$`/],
      ['show "$TOKEN"', /inside double quotes$/],
      ["show $(id)", /^a `\$`/],
      ['show "${x:-y}"', /inside double quotes$/],
      ["x=1; show ${#x}", /^a `\$`/],
      ["x=1; show $x[1]", /^a `\$`/],
      // Set only if the one before succeeds, or in a pipe's own shell.
      ["show a && x=1; show $x", /set only if a command before it succeeds, in a pipe/],
      ["show a || x=1; show $x", /set only if/],
      ["x=1 | show a; show $x", /set only if/],
      ["show a && for f in 1 2; do show $f; done; show $f", /set only if/],
      // Split, and each part a wildcard again.
      ["x='a b'; show $x", /holds a space or a wildcard: quote it$/],
      ["x='*'; show $x", /holds a space or a wildcard: quote it$/],
      // One a program or the shell reads for its own ends, or that may be exported already.
      [`${LONG}=src; show "$${LONG}b"`, /inside double quotes$/],
      ["f$?=src; show $f0", /^a `\$`/],
      ["temp=x; show a", /^`temp` is not/, { env: { TEMP: "C:/t" } }],
      ["PATH=.; show a", /^`PATH` is not a name read here/],
      ["LD_PRELOAD=x; show a", /^`LD_PRELOAD` is not/],
      ["IFS=,; show a", /^`IFS` is not/],
      ["http_proxy=x; show a", /^`http_proxy` is not/],
      ["path=.; show a", /^`path` is not/],
      ["for path in a; do show $path; done", /^`path` is not/],
      ["pager=x; show a", /^`pager` is not/, { env: { pager: "less" } }],
      // Modifiers and elements of zsh's.
      ["x=a; show $x:h", /^a `\$`/, { zsh: true }],
      ['x=a; show "$x:h"', /inside double quotes$/, { zsh: true }],
      ["show =node", /which zsh makes the path of a program$/, { zsh: true }],
      ["show {=node,a}", /which zsh makes/, { zsh: true }],
      ["x==node; show $x", /which zsh makes/, { zsh: true }],
      ["e=; show $e=node", /which zsh makes/, { zsh: true }],
    ])) {
      const r = read(c, o);
      assert.equal(typeof r, "string", `${c}: ${JSON.stringify(r)}`);
      assert.match(String(r), why, c);
    }
  });

  // (fails before: `src/$f` said to pick nothing — the second outside read of 12-30: `uniq src/$f` wrote over a file)
  for (const sh of SHELLS.filter((s) => !s.zsh))
    test(`${sh.name}: every name a loop's wildcard has it pick is one of a wildcard read here, where that picks nothing too`, () => {
      const cwd = mkdtempSync(join(tmpdir(), "filament-shell-words-"));
      mkdirSync(join(cwd, "sub"));
      for (const f of ["sub/one.js", "sub/two.js", "top.md"]) writeFileSync(join(cwd, f), "");
      const bodies = ["show $f", "show $f/x", "show sub/$f", "show ./$f", "show ${f}x", "show $f$f", 'show "sub/$f"', 'show sub/"$f"', 'show "$f"$f', 'g=sub/$f; show $g "$g"', "g=$f; show $g sub/$g", "for g in sub/$f; do show $g; done", 'for g in sub/$f; do show "$g" ./$g; done', "show {sub,.}/$f"];
      // Whether each wildcard picks a name there.
      const commands = Object.entries({ "*.js": false, "sub/*.md": false, "*.md": true, "s*": true }).flatMap(([over, some]) => bodies.map((b) => ({ c: `for f in ${over}; do ${b}; done`, some })));
      const ran = really(sh, commands.map((x) => x.c), cwd);
      removeTreeSync(cwd);
      /** @param {{ text: string }} w */
      const pattern = (w) => new RegExp(`^${w.text.replace(/[.*]/g, (ch) => (ch === "*" ? "[^/]*" : "\\."))}$`);
      commands.forEach(({ c, some }, i) => {
        const r = readShell(c);
        const s = "list" in r ? stepsOf(r.list) : r;
        assert.ok("steps" in s, c);
        const words = s.steps.flatMap((x) => ("words" in x ? x.words : [x.picks]));
        // A settled word stands as it is where the loop's wildcard picked nothing.
        const picks = words.filter((w) => w.globs.length && (some || !w.settled)).map(pattern);
        for (const w of ran[i].flat()) assert.ok(words.some((x) => x.text === w) || picks.some((p) => p.test(w)), `${c}: ${w}`);
      });
    });

  test("what is no list, loop, group or brace read here is refused", () => {
    for (const [c, why] of /** @type {[string, RegExp][]} */ ([
      ["", /^no command$/],
      ["a; ; b", /^an empty command$/],
      ["a &", /background$/],
      ["a > f", /^output into a file/],
      ["a >/dev/null/../f", /^output into a file/],
      ["a < f", /^a `<`/],
      ["(a)", /^a parenthesis/],
      ["show {a,b", /^a brace/],
      ["show {a..e}", /^a brace/],
      ["show {1..$?}", /^a brace/],
      ["e=; show $e~/x", /^a `~`/],
      ["show a >/dev/null\fx", /^output into a file/],
      ["show a >&2\fx", /^a redirection other than/],
      [`${"{ ".repeat(3000)}a`, /too deep$/],
      [`show ${"{a".repeat(3000)}`, /too many words$/],
      ["show {1..5..2}", /^a brace/],
      ["show {01..03}", /^a range of numbers with a zero first/],
      ["x=a; show $x{1,2}", /with a brace expansion after it: write `\$\{x\}`$/],
      ["x=a; show {$x,b}1", /with a brace expansion after it/],
      ["show {1..9999}", /too many words$/],
      ["show {1..99}{1..99}", /too many words$/],
      ["for f in a b; do show $f", /^a `done` is missing$/],
      ["for f in a b; show $f; done", /^a `for` other than/],
      ["for f; do show $f; done", /^a `for` other than/],
      ["for f in a; do done", /^`done` ends its commands alone/],
      ["for f in a; do show $f; done x", /^`done` ends its commands alone/],
      ["{ a; b }", /^a `}` is missing$/],
      ["for a in {1..99}; do for b in {1..99}; do show $a; done; done", /too many commands$/],
      ["show ~/x", /^a `~`/],
      ["show {~,x}/y", /^a `~`/],
      ["x=~/y; show $x", /^a `~`/],
      ["a # b", /^a comment$/],
      ["a \\\nb", /^a line continuation$/],
    ])) assert.match(String(read(c)), why, c);
  });

  // As the Mac's zsh and bash ran them on 12-30.
  test("an empty word of a brace expansion is one in zsh, none in bash", () => {
    for (const c of ["show {,z}", "e=; show ${e}{,z}", "e=; show {$e,z}", "e=; show {,z}$e"]) {
      assert.deepEqual(read(c, { zsh: true }), [["show", "", "z"]], c);
      assert.deepEqual(read(c), [["show", "z"]], c);
    }
    assert.deepEqual(read("e=; show $e", { zsh: true }), [["show"]]);
  });

  test("a shell that may expand no brace (sh) is handed none", () => {
    assert.match(String(read("show {a,b}", { expands: false })), /^a brace/);
    assert.deepEqual(read("show a,b '{a,b}'", { expands: false }), [["show", "a,b", "{a,b}"]]);
  });
});
