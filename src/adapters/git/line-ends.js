// @ts-check
// What git here is told of line ends, and how files that come from another machine beside git are to be written so that
// they stand as git here would have written them (core/line-ends.js has the rules).
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { copyFailure } from "../../core/move-wire.js";
import { endsIn, sameEnds } from "../../core/line-ends.js";
import { removeTree } from "../../files/remove-tree.js";
import { NO_LOCKS } from "./inspect.js";
import { real, same } from "./move-repo.js";
import { firstLine, git, repoPlaceOf } from "./snapshot.js";
import { gitBytes } from "./worktree.js";

const SAYS = ["text", "crlf", "eol", "filter", "working-tree-encoding"];
/** How many files git is asked about in one call. */
const LOT = 500;
/** The largest file whose line ends are looked at. */
export const TEXT_MOST = 64 * 1024 * 1024;

/** Where a project says how git takes its files, in any of its folders. */
export const ATTRIBUTES = ".gitattributes";

/** What git is told of line ends in a repository here, by whatever says it; null in a folder that is none. @param {string} folder @returns {Promise<import("../../core/line-ends.js").Machine | null>} */
export async function linesIn(folder) {
  const { repo } = await repoPlaceOf(folder);
  if (!repo || same(real(repo)) !== same(real(folder))) return null;
  const of = async (/** @type {string[]} */ ...args) => {
    const r = await git(["config", ...args], { cwd: folder });
    return r.code === 0 ? r.out.trim() : null;
  };
  // Every word git takes for yes or no, else "input".
  return { platform: process.platform, autocrlf: (await of("--bool", "--get", "core.autocrlf")) ?? (await of("--get", "core.autocrlf")), eol: await of("--get", "core.eol") };
}
/** …as another machine says it. @param {any} v @returns {import("../../core/line-ends.js").Machine | null} */
export const linesHeard = (v) => (typeof v?.platform === "string" ? { platform: v.platform, autocrlf: v.autocrlf == null ? null : String(v.autocrlf), eol: v.eol == null ? null : String(v.eol) } : null);

/** @param {string[]} args @param {string} cwd @param {string} input @param {Record<string, string>} [env] */
async function asked(args, cwd, input, env = {}) {
  const r = await gitBytes([...NO_LOCKS, ...args], { cwd, input: Buffer.from(input), env });
  if (r.code !== 0) throw copyFailure(`git cannot read ${cwd}: ${firstLine(r.err)}`, "GIT");
  return r.out;
}
/**
 * Of some files that come into a working folder here, those whose line ends may be others: each with its rule. None where
 * the two gits write alike. @param {string} folder @param {readonly string[]} paths  from it @param {import("../../core/line-ends.js").Machine | null} there  what the other machine's git is told
 * @param {{ env?: Record<string, string>, index?: string }} [o]  `env`: as `saysWith` has it, where words of the project's come with them; `index`: a tree of what is staged on the other machine, "" where that is not known
 * @returns {Promise<Map<string, import("../../core/line-ends.js").Rule>>}
 */
export async function linesOf(folder, paths, there, { env = {}, index = "" } = {}) {
  /** @type {Map<string, import("../../core/line-ends.js").Rule>} */
  const out = new Map();
  const here = there && paths.length ? await linesIn(folder) : null;
  if (!there || !here || sameEnds(there, here)) return out;
  for (let i = 0; i < paths.length; i += LOT) {
    const lot = paths.slice(i, i + LOT);
    const words = (await asked(["check-attr", "-z", "--stdin", ...SAYS], folder, `${lot.join("\0")}\0`, env)).toString("utf8").split("\0");
    /** @type {Map<string, import("../../core/line-ends.js").Said>} */
    const said = new Map(lot.map((p) => [p, {}]));
    for (let n = 0; n + 2 < words.length; n += 3) Object.assign(said.get(words[n]) ?? {}, { [words[n + 1]]: words[n + 2] });
    /** Those git looks at first: one it keeps with CRLF in it stays as it is. @type {string[]} */
    const looked = [];
    for (const [p, s] of said) {
      const [from, to] = [endsIn(there, s), endsIn(here, s)];
      if (from?.to === to?.to && from?.auto === to?.auto) continue;
      out.set(p, { from, to });
      if (from?.auto && !p.includes("\n")) looked.push(p);
    }
    for (const p of await keptWithCr(folder, looked, index)) Object.assign(out.get(p) ?? {}, { kept: true });
  }
  return out;
}
/**
 * What a project says of its files once some of its words come from another machine: for `linesOf`, let go of by `done`.
 * @param {string} folder @param {ReadonlyMap<string, string | null>} news  the files by the name ATTRIBUTES that come, and where each waits; null for one that goes
 * @returns {Promise<{ env: Record<string, string>, done: () => Promise<void> }>}
 */
export async function saysWith(folder, news) {
  if (!news.size) return { env: {}, done: async () => {} };
  // git reads them in a folder that has them alone: the ones here, but for those that come in their place.
  const at = await mkdtemp(join(tmpdir(), "filament-attributes-"));
  const done = async () => void (await removeTree(at));
  try {
    const listed = async (/** @type {string[]} */ ...args) => (await asked(["ls-files", ...args], folder, "")).toString("utf8").split("\0").filter((p) => basename(p) === ATTRIBUTES);
    // One git ignores is read by it all the same; a folder it ignores is none it reads one for.
    const own = [...(await listed("-c", "-o", "--exclude-standard", "-z", "--", `:(glob)**/${ATTRIBUTES}`)), ...(await listed("-o", "-i", "--exclude-standard", "--directory", "-z"))];
    for (const [p, from] of new Map([...own.map((p) => /** @type {[string, string | null]} */ ([p, join(folder, p)])), ...news])) {
      if (!from || !existsSync(from)) continue;
      await mkdir(join(at, dirname(p)), { recursive: true });
      await copyFile(from, join(at, p));
    }
    // With no index: one of them that is gone would be read from there.
    return { env: { GIT_WORK_TREE: at, GIT_INDEX_FILE: join(at, "none") }, done };
  } catch (e) {
    await done();
    throw e;
  }
}
/** Of some files, those git has staged with CRLF in them: on the other machine, where that is known, else here. @param {string} folder @param {string[]} paths @param {string} index */
async function keptWithCr(folder, paths, index) {
  const names = (/** @type {string[]} */ l) => l.map((p) => `${index ? `${index}:` : ":./"}${p}\n`).join("");
  const sizes = paths.length ? (await asked(["cat-file", "--batch-check=%(objecttype) %(objectsize)"], folder, names(paths))).toString("utf8").split("\n").map((l) => (l.startsWith("blob ") ? Number(l.slice(5)) : Infinity)) : [];
  /** @type {string[]} */
  const out = [];
  for (let i = 0; i < paths.length; ) {
    /** @type {string[]} */
    const lot = [];
    for (let all = 0; i < paths.length && (!lot.length || all + sizes[i] <= TEXT_MOST); i++) if (sizes[i] <= TEXT_MOST) (lot.push(paths[i]), (all += sizes[i]));
    if (!lot.length) continue;
    const bytes = await asked(["cat-file", "--batch"], folder, names(lot));
    let at = 0;
    for (const p of lot) {
      const from = bytes.indexOf(10, at) + 1;
      const to = from + Number(bytes.toString("latin1", at, from - 1).split(" ")[2]);
      const cr = bytes.indexOf("\r\n", from, "latin1");
      if (cr >= 0 && cr < to) out.push(p);
      at = to + 1;
    }
  }
  return out;
}
