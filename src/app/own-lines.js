// @ts-check
// What changed in a project on another machine comes with the line ends the git there writes. Before any of it is weighed
// against what stands here (services/move/put-in-place.js), each text is written as the git here writes it: else one that
// is the same would read as changed in every line, and stand here as no file of this machine's does.
import { ATTRIBUTES, TEXT_MOST, linesHeard, linesIn, linesOf, saysWith } from "../adapters/git/line-ends.js";
import { ignoredOf } from "../adapters/git/by-git.js";
import { sameEnds } from "../core/line-ends.js";
import { isGits } from "../services/move/kept-list.js";

/**
 * @param {(op: string, o: any) => Promise<any>} call  the landing's own calls
 * @param {readonly { wire: string, folder: string, lines: any, index?: string }[]} trees  each working folder that came, where it stands here, what the other machine's git is told of line ends there, and what is staged in it there, where that is known
 * @param {AbortSignal} [signal]
 */
export async function linesOwned(call, trees, signal) {
  const all = [];
  for (const t of trees) {
    const there = linesHeard(t.lines);
    const here = there && (await linesIn(t.folder)); // null where git was begun there alone
    if (there && here && !sameEnds(there, here)) all.push({ ...t, there, says: /** @type {Awaited<ReturnType<typeof saysWith>> | null} */ (null) });
  }
  await call("owned", { paths: [], rules: {}, start: true });
  if (!all.length) return;
  all.sort((a, b) => b.wire.length - a.wire.length); // one in another has its own word
  /** Those of some paths that are one's own, each from it. @param {typeof all[number]} t @param {readonly string[]} paths */
  const its = (t, paths) => paths.filter((p) => all.find((x) => p.startsWith(`${x.wire}/`)) === t).map((p) => p.slice(t.wire.length + 1));
  try {
    /** @type {{ files: { path: string, at: string | null }[] }} */
    const { files } = await call("named", { name: ATTRIBUTES });
    const at = new Map(files.map((f) => [f.path, f.at]));
    for (const t of all) t.says = await saysWith(t.folder, new Map(its(t, [...at.keys()]).map((p) => [p, at.get(`${t.wire}/${p}`) ?? null])));
    for (let after = "", first = true; first || after; first = false) {
      signal?.throwIfAborted();
      /** @type {{ paths: string[], next: string }} */
      const { paths, next } = await call("unlooked", { after, most: TEXT_MOST });
      /** @type {Record<string, import("../core/line-ends.js").Rule>} */
      const rules = {};
      for (const t of all) {
        const found = await linesOf(t.folder, its(t, paths.filter((p) => !isGits(p))), t.there, { env: t.says?.env, index: t.index });
        const ignored = new Set(await ignoredOf(t.folder, [...found.keys()])); // what git has no say in is as it came
        for (const [p, rule] of found) if (!ignored.has(p)) rules[`${t.wire}/${p}`] = rule;
      }
      if (paths.length) await call("owned", { paths, rules });
      after = next;
    }
  } finally {
    for (const t of all) await t.says?.done();
  }
}
