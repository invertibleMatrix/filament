// @ts-check
// The programs a repository's own config makes git run while it only reads: a diff driver, a text conversion, a filter,
// a file watcher, a pager, a signature's checker, and the hook git runs as it refreshes the index. The person's own
// config may name any of them; one in the repository came with its folder — copied, unpacked from an archive —, and a
// `git diff` read as only reading would start it unasked (issue #38). Read from the files, never by running git.
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";

/** How many repositories one look reads, a repository's submodules among them: past it, the look says it can't tell. */
const REPOS_MOST = 64;
/** The hook git runs when it writes the index, which `git status` and `git diff` do as they refresh it. */
const INDEX_HOOK = "post-index-change";
/** Git LFS's own filters, as `git lfs install --local` writes them: a program the person installed. */
const LFS = /^git-lfs (?:clean|filter-process|smudge)(?: --skip)?(?: -- %f)?$/;
/** What git reads as yes or no, where a key takes either that or a program. */
const YES_NO = /^(?:true|false|yes|no|on|off|\d*)$/i;

/**
 * A git config's keys with their values, in order: `section.key` or `section.sub.key`, the section and key in lower
 * case, a quoted value unquoted, a key alone as "true". Null where a line is not one git would read.
 * @param {string} text @returns {[string, string][] | null}
 */
export function configKeys(text) {
  /** @type {[string, string][]} */
  const out = [];
  let section = "";
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    const head = /^\[\s*([A-Za-z0-9.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]/.exec(line);
    if (head) {
      section = head[1].toLowerCase() + (head[2] === undefined ? "" : `.${head[2].replace(/\\(.)/g, "$1")}`);
      line = line.slice(head[0].length).trim();
    }
    if (!line || line[0] === "#" || line[0] === ";") continue;
    const key = /^([A-Za-z][A-Za-z0-9-]*)\s*(=?)\s*/.exec(line);
    if (!key || !section) return null;
    const name = `${section}.${key[1].toLowerCase()}`;
    let rest = line.slice(key[0].length);
    if (!key[2]) {
      if (rest && rest[0] !== "#" && rest[0] !== ";") return null;
      out.push([name, "true"]);
      continue;
    }
    let value = "";
    let kept = 0; // what the value holds up to its last character that is no unquoted blank
    let quoted = false;
    for (let j = 0; ; j++) {
      if (j >= rest.length) {
        if (quoted) return null;
        break;
      }
      const c = rest[j];
      if (c === "\\") {
        if (j === rest.length - 1) {
          if (++i >= lines.length) break;
          rest = lines[i];
          j = -1;
          continue;
        }
        const e = rest[++j];
        if (!'ntb"\\'.includes(e)) return null;
        value += e === "n" ? "\n" : e === "t" ? "\t" : e === "b" ? "\b" : e;
        kept = value.length;
      } else if (c === '"') quoted = !quoted;
      else if (!quoted && (c === "#" || c === ";")) break;
      else {
        value += c;
        if (quoted || !/\s/.test(c)) kept = value.length;
      }
    }
    out.push([name, value.slice(0, kept)]);
  }
  return out;
}

/** Whether a key's value makes git run a program as it reads. @param {string} key @param {string} value */
function runs(key, value) {
  if (!value) return false;
  if (key === "core.fsmonitor") return !YES_NO.test(value);
  if (key === "diff.external" || /^diff\..+\.(?:command|textconv)$/s.test(key)) return true;
  if (/^filter\..+\.(?:clean|process)$/s.test(key)) return !LFS.test(value);
  // Where it writes to a terminal alone; `cat` is git's own word for none.
  if (key === "core.pager" || /^pager\./.test(key)) return !YES_NO.test(value) && value !== "cat";
  return /^gpg\.(?:.+\.)?program$/s.test(key);
}
/** Of a partial clone, whose reading fetches what it lacks: the keys that say how it reaches its host. */
const FETCHES = /^(?:core\.(?:sshcommand|gitproxy|askpass)|credential\.(?:.+\.)?helper|remote\..+\.(?:uploadpack|vcs)|protocol\..*|url\..*)$/s;
const PARTIAL = /^(?:extensions\.partialclone|remote\..+\.promisor)$/s;

/** A file's text, "" where there is none. @param {string} file */
const textOf = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch (/** @type {any} */ e) {
    if (e?.code === "ENOENT" || e?.code === "ENOTDIR") return "";
    throw e;
  }
};

/** The git folder of the checkout at `top`, and the one it shares with its worktrees; null where it holds none. @param {string} top */
function gitFolders(top) {
  const dot = join(top, ".git");
  const st = lstatSync(dot, { throwIfNoEntry: false });
  if (!st) return null;
  const named = st.isFile() ? /^gitdir:[ \t]*(.+?)[ \t]*$/m.exec(readFileSync(dot, "utf8"))?.[1] : "";
  if (named === undefined) return null;
  const own = realpathSync(named ? resolve(top, named) : dot);
  const shared = textOf(join(own, "commondir")).trim();
  return { own, common: shared ? realpathSync(resolve(own, shared)) : own };
}

/**
 * What in the repository checked out at `top`, or in a submodule of it, makes git run a program as it only reads, in
 * words: the key its config names it by, or the hook; "" where nothing does. In doubt — a config that can't be read,
 * or that takes in another file — it says so.
 * @param {string} top
 * @returns {string}
 */
export function programNamed(top) {
  const tops = [resolve(top)];
  /** @type {Set<string>} */
  const seen = new Set();
  try {
    for (let n = 0; n < tops.length; n++) {
      if (n >= REPOS_MOST) return "more submodules than are looked through here";
      const at = tops[n];
      const its = gitFolders(at);
      if (!its || seen.has(its.own)) continue;
      seen.add(its.own);
      let hooks = join(its.common, "hooks");
      let partial = false;
      let fetches = "";
      for (const file of new Set([join(its.common, "config"), join(its.common, "config.worktree"), join(its.own, "config.worktree")])) {
        const keys = configKeys(textOf(file));
        if (!keys) return "a config that can't be read";
        for (const [key, value] of keys) {
          if (/^include(?:if\..+)?\.path$/s.test(key)) return `its config's ${key}, which takes in another file`;
          if (runs(key, value)) return `its config's ${key}`;
          if (key === "core.hookspath" && value) hooks = resolve(at, value);
          if (PARTIAL.test(key)) partial = true;
          else if (!fetches && FETCHES.test(key) && value) fetches = key;
        }
      }
      if (partial && fetches) return `its config's ${fetches}`;
      if ([INDEX_HOOK, `${INDEX_HOOK}.exe`].some((h) => existsSync(join(hooks, h)))) return `its ${INDEX_HOOK} hook`;
      // git status and git diff ask each submodule's own git in turn, by that one's config.
      const modules = configKeys(textOf(join(at, ".gitmodules")));
      if (!modules) return "a .gitmodules that can't be read";
      for (const [key, value] of modules) if (/^submodule\..+\.path$/s.test(key) && value) tops.push(resolve(at, value));
    }
  } catch {
    return "a config that can't be read";
  }
  return "";
}
