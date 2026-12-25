// A text that goes from one machine to another beside git is written there as the git there would have written it: every
// word a project can say of a file, against every setting of the two gits, with git itself as the judge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { linesIn, linesOf, saysWith } from "../src/adapters/git/line-ends.js";
import { inEnds, sameEnds } from "../src/core/line-ends.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { scratchDir } from "./helpers/scratch.js";

const SETTINGS = { yes: { autocrlf: "yes" }, input: { autocrlf: "input" }, unix: { autocrlf: "false", eol: "lf" }, windows: { autocrlf: "false", eol: "crlf" } };
/** What a project says of a file, by the end of its name. */
const WORDS = {
  plain: "", set: "text", auto: "text=auto", no: "-text", crlf: "eol=crlf", lf: "eol=lf", autolf: "text=auto eol=lf", autocrlf: "text=auto eol=crlf", bin: "binary",
  old: "crlf", oldin: "crlf=input", oldno: "-crlf", in: "text=input", incrlf: "text=input eol=crlf", odd: "text=odd crlf",
};
const TEXTS = {
  lf: "one\ntwo\n", crlf: "one\r\ntwo\r\n", mixed: "one\r\ntwo\nthree\r\n", lone: "one\rtwo\r\nthree\n", zero: "a\0b\r\nc\n", none: "", endless: "one\r\ntwo", bell: "\x07\x07\r\n", tab: "\ta\x1b\r\n", eof: "one\r\n\x1a",
};
const BINARY = /\/(?:lone|zero|bell)\./;
const FILES = Object.keys(WORDS).flatMap((w) => Object.entries(TEXTS).map(([t, text]) => ({ path: `src/${t}.${w}`, text: Buffer.from(text, "latin1") })));

/** One repository for each setting, all with the same commits. @param {string} dir */
function repositories(dir) {
  const objects = join(dir, "objects");
  mkdirSync(objects);
  return Object.entries(SETTINGS).map(([name, said]) => {
    const at = join(dir, name);
    const git = (/** @type {string[]} */ ...args) => {
      const r = spawnSync("git", args, { cwd: at, encoding: "utf8", env: { ...process.env, GIT_OBJECT_DIRECTORY: objects } });
      assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
      return r.stdout.trim();
    };
    mkdirSync(join(at, "src"), { recursive: true });
    git("init", "-q");
    mkdirSync(join(at, ".git/objects/info"), { recursive: true });
    writeFileSync(join(at, ".git/objects/info/alternates"), objects.replaceAll("\\", "/"));
    for (const [k, v] of Object.entries(said)) git("config", `core.${k}`, v);
    git("config", "core.safecrlf", "false");
    writeFileSync(join(at, ".gitattributes"), Object.entries(WORDS).map(([w, s]) => (s ? `*.${w} ${s}\n` : "")).join(""));
    return { name, at, git };
  });
}

for (const [name, first] of /** @type {const} */ ([["not in git yet", null], ["that git keeps with CRLF in it", "one\r\nolder\r\n"]])) {
  test(`a file ${name} is written as the git here writes it`, async (t) => {
    const all = repositories(scratchDir("line-ends"));
    // What git has of each from before.
    const [{ at, git }] = all;
    if (first) {
      writeFileSync(join(at, "first"), first);
      const blob = git("hash-object", "-w", "--no-filters", "first");
      for (const r of all) spawnSync("git", ["update-index", "--index-info"], { cwd: r.at, input: FILES.map((f) => `100644 ${blob}\t${f.path}\n`).join("") });
    }
    for (const there of all) {
      const index = join(there.at, ".git/index");
      const was = first ? readFileSync(index) : null;
      for (const f of FILES) writeFileSync(join(there.at, f.path), f.text);
      there.git("add", ".");
      const tree = there.git("write-tree");
      was ? writeFileSync(index, was) : rmSync(index);
      const said = await linesIn(there.at);
      for (const here of all.filter((r) => r !== there)) {
        const rules = await linesOf(here.at, FILES.map((f) => f.path), said);
        const as = join(here.at, "as-git-has-it");
        removeTreeSync(as);
        const env = { ...process.env, GIT_INDEX_FILE: join(here.at, ".git/of-there") };
        for (const args of [["read-tree", tree], ["checkout-index", "-a", "-f", `--prefix=as-git-has-it/`]]) assert.equal(spawnSync("git", args, { cwd: here.at, env }).status, 0);
        for (const f of FILES) {
          const rule = rules.get(f.path);
          if (!rule) continue; // the two write it alike
          const own = inEnds(f.text, rule) ?? f.text;
          if (BINARY.test(f.path)) {
            assert.deepEqual(own, f.text, `${f.path}: git would, and it is no text`);
            continue;
          }
          assert.deepEqual(own.toString("latin1"), readFileSync(join(as, f.path), "latin1"), `${f.path} from ${there.name} to ${here.name}`);
        }
        t.diagnostic(`${there.name} to ${here.name}: ${rules.size} of ${FILES.length} may differ`);
        assert.equal(rules.size === 0, sameEnds(said, await linesIn(here.at)));
      }
    }
  });
}

test("words that come beside those here: one git ignores is read too, those of a folder it ignores are not", async () => {
  const at = join(scratchDir("line-ends-said"), "Game");
  for (const d of ["src", "node_modules/pack"]) mkdirSync(join(at, d), { recursive: true });
  spawnSync("git", ["init", "-q"], { cwd: at });
  for (const [p, text] of Object.entries({ ".gitignore": "node_modules/\n/.gitattributes\n", ".gitattributes": "* text\n", "src/.gitattributes": "* -text\n", "node_modules/pack/.gitattributes": "* eol=crlf\n", "new": "* eol=lf\n" })) writeFileSync(join(at, p), text);
  const says = await saysWith(at, new Map([["art/.gitattributes", join(at, "new")]]));
  const its = String(/** @type {any} */ (says.env).GIT_WORK_TREE);
  assert.deepEqual([".gitattributes", "src/.gitattributes", "art/.gitattributes", "node_modules"].map((p) => existsSync(join(its, p))), [true, true, true, false]);
  await says.done();
  assert.equal(existsSync(its), false);
});
