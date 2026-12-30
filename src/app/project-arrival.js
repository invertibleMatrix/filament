// @ts-check
// Where a project copied from another machine comes to stand here (services/move): a real folder the person chose,
// absent or empty, judged before a byte is sent — may a chat work there, is there room, is the name free. What arrives
// is written beside it under a name of its own and takes its place by one rename, once the whole is right; until then
// it is no project, and a copy given up leaves nothing. A folder that has files in it is never written in: one of the
// same project only lends its equal files. What stands is the person's: no sweep takes it, and no limit counts it.
//
// One a chat comes back to is the exception: it stands, and what changed of it waits beside it (project-return.js). So is
// one whose repository is here already: git brings its work into that clone, or beside it (project-clone.js), and what
// git does not track waits beside where it goes.
import { mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, statfsSync, writeFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { folderThere } from "../adapters/git/folder-there.js";
import { copyFailure, nameTrouble } from "../core/move-wire.js";
import { credentialFolderOf } from "../core/secret-files.js";
import { removeEmptyDirSync, removeTree } from "../files/remove-tree.js";
import { replaceFileSync } from "../files/replace-file.js";

/** What a file takes on a drive besides its bytes, at most: its last cluster's rest, its record. */
const PER_FILE = 4096;
/** The room left on the drive besides: a machine with none is no use to the person. */
const SPARE_BYTES = 1024 ** 3;
/** How many places are offered. */
const PLACES = 5;
/** Windows' limit on a path where a program does not ask for more. */
const WINDOWS_PATH = 259;
/** How many of the projects here a copy takes its equal files from, and how many are asked at once whether they are one of the same repository. */
const LENDERS = 2;
const ASKED_AT_ONCE = 8;
/** How long a rename waits for a program that holds a file of the folder: a scanner looks at what just came. */
const HELD_MS = 20_000;
/** Where a transfer's arrival is kept, in its folder in the data folder. */
const KEPT = "arrival.json";

/**
 * One folder that comes: its key on the wire, its name, and what it is. The project's own stands where the person chose,
 * a worktree of it or another folder the chats work in beside it, a chat's own package in the data folder.
 * @typedef {{ key: string, name: string, kind: "project" | "worktree" | "folder" | "chat" }} Coming
 * @typedef {{ key: string, at: string, final: string, kind: string, placed?: boolean, placing?: boolean, mark?: { id: string, born: string }, tree?: string, begun?: { at: number, was: string, away?: number }, on?: string, to?: { name: string, had: string, not: string }, free?: { made: string[], left: string[] } }} Standing
 *   `tree`: where git makes the worktree it will be; `begun`: when it began to go into the clone's own folder, and the commit
 *   that was on (`away`: since when that one is not there, or git does not read it); `to`: the branch it goes on on, the commit that one was on as it was picked, and why it is not the new one
 *   that was asked for; `on`: what git brought stands, on that branch ("" for none); `free`: of what git does not track, what goes in and what stood there already
 * What a project that stands here gets the changes of: the transfer its chat went by, each folder by its key, its list
 * (services/move/kept-list.js), where this machine's own files are kept, and whether run marks say the same on both.
 * @typedef {{ of: string, roots: Record<string, string>, kept: string, was: string, marks: boolean }} Back
 * A clone here the project comes into by git: its folder and the repository's main one, which way each folder that comes
 * stands — `in` the clone's own, a worktree `beside` it, or the `clone` itself as it is, where no chat works —, and what one
 * beside it is called. `why`: why one that was to go into it stands beside it all the same.
 * @typedef {{ folder: string, main: string, by: Record<string, "in" | "beside" | "clone">, names: Record<string, string>, why?: string }} Into
 * @typedef {{ folder: string, roots: Standing[], back?: Back | null, clone?: Into | null }} Arrival
 */

/**
 * @param {{ copiers: import("../services/move/copiers.js").Copiers, projects: () => string[], may?: (folder: string) => string, listed?: () => string[], closed: () => string[], trees?: Pick<typeof import("../adapters/git/by-git.js"), "treeDropped" | "workDropped">, cloneWith?: (folder: string, commit: string) => Promise<string | null>, there?: (folder: string) => Promise<boolean | null>, home?: string }} o
 *   `projects`: the folders of this machine's projects; `may`: why a chat may not work in a folder that is there, ""
 *   where it may; `listed`: the folders the person lists for chats to work in; `closed`: Filament's own folders, which hold no project;
 *   `cloneWith`: the top folder of the repository a folder is in, where that one has a commit; `there`: whether a folder is, asked off the server's thread
 */
export function createArrivals({ copiers, projects, may = () => "", listed = () => [], closed, trees, cloneWith = async () => null, there = folderThere, home = homedir() }) {
  const same = process.platform === "linux" ? (/** @type {string} */ p) => p : (/** @type {string} */ p) => p.toLowerCase();
  const within = (/** @type {string} */ p, /** @type {string} */ dir) => same(p) === same(dir) || same(p).startsWith(same(dir.endsWith(sep) ? dir : dir + sep));
  const isDir = (/** @type {string} */ p) => !!statSync(p, { throwIfNoEntry: false })?.isDirectory();
  /** Those of some folders that are there: asked off the server's thread, as one on a share gone offline would hold it. @param {readonly string[]} folders */
  const present = async (folders) => {
    const all = [...new Map(folders.map((p) => [same(resolve(p)), resolve(p)])).values()];
    const are = await Promise.all(all.map((p) => there(p)));
    return all.filter((p, i) => are[i] && isDir(p));
  };

  /** The nearest folder that is there, at or above one, by its real name, and the names under it. @param {string} folder */
  const standing = (folder) => {
    /** @type {string[]} */
    const rest = [];
    for (let at = folder; ; at = dirname(at)) {
      if (lstatSync(at, { throwIfNoEntry: false })) return { at: realpathSync.native(at), rest };
      if (dirname(at) === at) throw copyFailure(`there is no drive for ${folder} on this machine`, "FOLDER");
      rest.unshift(basename(at));
    }
  };
  /** Whether a folder holds nothing. @param {string} p */
  const empty = (p) => isDir(p) && readdirSync(p).length === 0;
  const free = (/** @type {string} */ p) => {
    const s = statfsSync(p);
    return Number(s.bavail) * Number(s.bsize);
  };
  /** A name free in a folder: this one, else with a number after it. @param {string} parent @param {string} name @param {string[]} [given]  not free either */
  const freeName = (parent, name, given = []) => {
    for (let n = 1; ; n++) {
      const at = join(parent, n > 1 ? `${name} ${n}` : name);
      if (!given.some((g) => same(g) === same(at)) && (!lstatSync(at, { throwIfNoEntry: false }) || empty(at))) return at;
    }
  };
  /** A folder's name as this machine can hold it. @param {string} name @param {string} [other] */
  const clean = (name, other = "project") => name.replace(/[<>:"|?*\\/\u0000-\u001f]/g, "-").replace(/[. ]+$/, "") || other;
  /**
   * The folders offered for a project: those most of this machine's projects stand in, the one with the most first; the
   * home's `Projects` where none is. Where a chat may work in none of them, a listed folder that is no project itself.
   */
  const parents = async () => {
    /** @type {Map<string, { path: string, n: number }>} */
    const seen = new Map();
    const at = projects().map((p) => ({ parent: dirname(resolve(p)), top: dirname(resolve(p)) === resolve(p) }));
    const are = new Set((await present(at.map((p) => p.parent))).map(same));
    const offers = await present(listed());
    for (const { parent, top } of at) {
      if (top || !are.has(same(parent)) || closed().some((c) => within(parent, c)) || credentialFolderOf(parent)) continue;
      const had = seen.get(same(parent));
      if (had) had.n++;
      else seen.set(same(parent), { path: parent, n: 1 });
    }
    const out = [...seen.values()].sort((a, b) => b.n - a.n).map((s) => s.path);
    const usual = out.length ? out : [join(home, "Projects")];
    const open = (/** @type {string} */ p) => !may(standing(p).at);
    const given = () => offers.filter((p) => !projects().some((x) => same(resolve(x)) === same(resolve(p))) && !lstatSync(join(p, ".git"), { throwIfNoEntry: false }) && open(p));
    const offered = usual.filter(open);
    const places = offered.length ? offered : given();
    return (places.length ? places : usual).slice(0, PLACES);
  };

  /**
   * Why no folder that comes may stand at a path, whatever is there; null where one may. A machine names each folder it
   * sends, those beside the project too. @param {string} final @param {readonly string[]} names  those of it that are not there yet
   */
  const neverAt = (final, names) => {
    const why = names.map((n) => nameTrouble(n, process.platform)).find(Boolean);
    if (why) return { code: "NAME", words: `${final}: ${why}` };
    if (closed().some((c) => within(final, c) || within(c, final))) return { code: "FOLDER", words: `${final} is in or around a folder Filament keeps its own files in` };
    if (credentialFolderOf(final)) return { code: "FOLDER", words: `${final} is in a folder that holds sign-ins` };
    return final.split(sep).some((n) => n.toLowerCase() === ".git") ? { code: "FOLDER", words: `${final} is inside a repository's own folder` } : null;
  };

  /** A path as this machine has it, by no link on the way. @param {string} path */
  const realOf = (path) => ((s) => join(s.at, ...s.rest))(standing(resolve(path)));
  /** The folders other transfers are on their way to. @param {string} transfer @param {readonly string[]} [but] */
  const othersOf = (transfer, but = []) => copiers.transfers().filter((t) => t !== transfer && !but.includes(t)).flatMap((t) => read(t)?.roots.filter((r) => r.kind !== "chat").map((r) => r.final) ?? []);

  /**
   * Whether a project may come to stand in a folder: where each of its folders would be, what is in the way, and what
   * the person should know. `folder` "": a free name in the first place offered. `transfer`: whose folders they are: those
   * another is on its way to are not free, but for the ones it goes in place of (`replaces`). `back`: it stands here, and what changed of it comes.
   * @param {{ folder?: string, roots: Coming[], files?: number, bytes?: number, longest?: number, transfer?: string, replaces?: readonly string[], back?: Back | null, clone?: Into | null }} o  `clone`: it comes into one here, by git
   */
  const check = async ({ folder = "", roots, files = 0, bytes = 0, longest = 0, transfer = "", replaces = [], back = null, clone = null }) => {
    const main = roots.find((r) => r.kind === "project");
    if (!main || roots.some((r) => !/^[a-z0-9-]{1,40}$/.test(r.key) || typeof r.name !== "string")) throw copyFailure("a project names its folders", "BAD");
    /** @type {{ code: string, words: string }[]} */
    const blockers = [];
    /** @type {{ code: string, words: string }[]} */
    const notes = [];
    const places = await parents();
    /** Whether one goes where something stands already. @param {Coming} r */
    const stands = (r) => !!back || (!!clone && clone.by[r.key] !== "beside");
    /** The one the folder is of: the project's own, but for a chat that works in a worktree, whose project is the clone as it stands. */
    const lead = (clone?.by[main.key] === "clone" && roots.find((r) => clone.by[r.key] === "beside")) || main;
    const typed = String(folder || "").trim();
    // The clone's own folder named is which clone, not where a worktree of it goes.
    const asked = back ? back.roots[main.key] : !clone ? typed : stands(lead) ? clone.folder : typed && same(resolve(typed)) === same(clone.folder) ? "" : typed;
    const named = (/** @type {Coming} */ r) => (clone ? clone.names[r.key] : r.name);
    const name = clean(named(lead) ?? lead.name);
    if (clone) places.splice(0, places.length, dirname(clone.main));
    const others = othersOf(transfer, replaces);
    let final = asked ? resolve(asked) : freeName(places[0], name, others);
    /** @type {Standing[]} */
    const at = [];
    let room = 0;
    const need = bytes + files * PER_FILE;
    const no = (/** @type {string} */ code, /** @type {string} */ words) => void blockers.push({ code, words });
    if (asked && !isAbsolute(asked)) no("FOLDER", `${asked} is not a whole path on this machine`);
    else {
      try {
        const s = standing(final);
        final = join(s.at, ...s.rest);
        const never = neverAt(final, s.rest);
        if (never) no(never.code, never.words);
        else if (!stands(lead) && !s.rest.length && !empty(final)) no("TAKEN", isDir(final) ? `${final} has files in it already` : `${final} is a file`);
        else if (others.some((o) => same(o) === same(final))) no("TAKEN", `another project is on its way to ${final}`);
        else {
          const refused = may(s.at);
          if (refused) no("FOLDER", refused);
        }
        room = free(s.at);
        if (room - need < SPARE_BYTES) no("ROOM", `the project needs ${gb(need)} and that drive has ${gb(room)} free`);
        // What comes beside the project takes a free name there: the person chose the project's place, not these. One no
        // folder may stand under gives way to its key.
        const beside = (/** @type {Coming} */ r) => ((n) => (neverAt(join(dirname(final), n), [n]) ? r.key : n))(clean(named(r) ?? r.name, r.key));
        for (const r of roots) at.push({ key: r.key, kind: r.kind, at: "", final: r.kind === "chat" ? "" : r === lead ? final : back?.roots[r.key] ?? (clone?.by[r.key] === "clone" ? clone.folder : null) ?? freeName(dirname(final), beside(r), [final, ...others, ...at.map((a) => a.final)]) });
        if (process.platform === "win32" && longest && final.length + 1 + longest > WINDOWS_PATH) notes.push({ code: "LONG", words: `its longest path would be ${final.length + 1 + longest} characters there; many Windows programs open none past 260` });
      } catch (/** @type {any} */ e) {
        no("FOLDER", e?.code === "FOLDER" ? e.message : `${final} could not be looked at (${e?.code || e?.message || e})`);
      }
    }
    return { folder: final, free: room, need, places, blockers, notes, roots: at, ...(blockers.some((b) => b.code === "TAKEN") ? { instead: freeName(dirname(final), basename(final), others) } : {}) };
  };
  /** Of some folders, those whose repository has a commit, each by its top one: `most` of them. @param {string[]} all @param {string} repo @param {number} most */
  const clonesIn = async (all, repo, most) => {
    /** @type {Map<string, string>} */
    const tops = new Map();
    for (let i = 0; tops.size < most && i < all.length; i += ASKED_AT_ONCE)
      for (const top of await Promise.all(all.slice(i, i + ASKED_AT_ONCE).map((p) => cloneWith(p, repo)))) if (top) tops.set(same(top), top);
    return [...tops.values()];
  };
  /**
   * The projects here that may hold the same files, each lending what is equal by its bytes: those of the same repository,
   * known by its first commit whatever their folder is called, the newest first; then those of the folder's name.
   * @param {{ roots: Coming[], repo?: string, back?: Back | null, clone?: Into | null }} o
   */
  const lendersOf = async ({ roots, repo = "", back = null, clone = null }) => {
    if (clone) return [clone.folder];
    const name = String(roots.find((r) => r.kind === "project")?.name ?? "");
    const all = back ? [] : await present(projects());
    const lends = new Map((repo ? await clonesIn(all, repo, LENDERS) : []).map((top) => [same(top), top]));
    for (const p of all) if ([name, clean(name)].some((n) => same(basename(p)) === same(n)) && !lends.has(same(p))) lends.set(same(p), p);
    return [...lends.values()].slice(0, LENDERS);
  };
  const fileOf = (/** @type {string} */ transfer) => join(copiers.folderOf(transfer), KEPT);
  /** @param {string} transfer @returns {Arrival | null} */
  const read = (transfer) => {
    try {
      return JSON.parse(readFileSync(fileOf(transfer), "utf8"));
    } catch (/** @type {any} */ e) {
      if (e?.code === "ENOENT") return null;
      throw e;
    }
  };
  /** @param {string} transfer @param {Arrival} a */
  const keep = (transfer, a) => {
    const file = fileOf(transfer);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(a), { flush: true });
    replaceFileSync(`${file}.tmp`, file);
  };
  /** A folder that comes, with where it is till it stands. @param {string} transfer @param {Standing} r @returns {Standing} */
  const arriving = (transfer, r) => {
    const own = join(copiers.folderOf(transfer), r.key);
    return r.kind === "chat" ? { ...r, at: own, final: own } : { ...r, at: join(dirname(r.final), `.${basename(r.final)}.filament-arriving-${transfer.slice(0, 8)}`) };
  };
  /** What stands of an arrival set aside again, beside where it stood: a copy goes on into it. @param {string} transfer */
  const back = async (transfer) => {
    const a = read(transfer);
    for (const r of a?.roots || []) {
      if (r.kind === "chat" || !(r.placed || r.placing)) continue;
      // Another folder under that name is the person's: they took the one that came away themselves.
      if (!lstatSync(r.at, { throwIfNoEntry: false }) && lstatSync(r.final, { throwIfNoEntry: false }) && isThat(r.final, r.mark)) await moved(r.final, r.at);
      delete r.placed;
      delete r.placing;
      delete r.mark;
      keep(transfer, /** @type {Arrival} */ (a));
    }
  };
  /** What came of one folder taken away again, with the worktree made of it. @param {Arrival} a @param {Standing} r */
  const away = async (a, r) => {
    if (r.at && lstatSync(r.at, { throwIfNoEntry: false })) await removeTree(r.at, { tries: 10, delayMs: 200 });
    if (r.tree && a.clone) await trees?.treeDropped({ top: a.clone.folder, at: r.tree });
  };
  /** Everything of an arrival taken away again: what came, and what stood already, but never what was there before. @param {string} transfer */
  const drop = async (transfer) => {
    await copiers.shut(transfer); // what was on its way still would make a folder anew
    // Set aside first, so a folder half removed never stands under the project's name.
    await back(transfer);
    const a = read(transfer);
    for (const r of a?.roots || []) if (r.kind !== "chat") await away(/** @type {Arrival} */ (a), r);
    if (a?.clone) await trees?.workDropped(a.clone.folder, transfer);
    await copiers.drop(transfer);
  };
  /** Whether two arrivals go the same way into the same place. @param {Arrival} had @param {Pick<Arrival, "folder" | "back" | "clone">} o */
  const alike = (had, o) => same(had.folder) === same(o.folder) && had.back?.of === o.back?.of && JSON.stringify([had.clone?.folder, had.clone?.by]) === JSON.stringify([o.clone?.folder, o.clone?.by]);

  return {
    check,
    /** Where a transfer's folders stand or will. @param {string} transfer */
    of: read,
    /**
     * The folders made ready to take it, beside where they will stand. Asked again it goes on, with a folder more or less
     * than before; for another place, what came to the first one goes. `repo`: the first commit of the project's repository.
     * @param {string} transfer @param {Parameters<typeof check>[0] & { repo?: string }} o
     */
    async land(transfer, o) {
      const lends = await lendersOf(o);
      const c = await check({ ...o, transfer });
      // The folder the person said yes to is the one it goes into, whichever clone it is said to be of.
      if (o.folder && !c.blockers.length && ![resolve(o.folder), realOf(o.folder)].some((f) => same(f) === same(c.folder))) throw copyFailure(`the project goes to ${c.folder}, and not to ${o.folder}: look at it again`, "CHANGED");
      const had = read(transfer);
      if (had && had.roots.some((r) => r.placed)) throw copyFailure("this project stands there already", "PLACED");
      const back = o.back ?? null;
      const clone = o.clone ?? null;
      if (had && alike(had, { folder: c.folder, back, clone })) {
        // Room and names were judged as it began; what came since takes some of that room itself.
        const other = c.blockers.filter((b) => b.code !== "ROOM");
        if (other.length) throw copyFailure(other[0].words, other[0].code);
        const finals = had.roots.map((r) => r.final);
        const roots = c.roots.map((r) => had.roots.find((h) => h.key === r.key) ?? arriving(transfer, finals.some((f) => same(f) === same(r.final)) ? { ...r, final: freeName(dirname(r.final), basename(r.final), finals) } : r));
        const gone = had.roots.filter((h) => !roots.includes(h));
        if (gone.length || roots.length !== had.roots.length) {
          // Still named while it goes, so a stop meanwhile leaves none that nobody knows.
          keep(transfer, { folder: had.folder, roots: [...roots, ...gone], back, clone });
          if (gone.length) await copiers.shut(transfer);
          for (const r of gone) await away(had, r);
          keep(transfer, { folder: had.folder, roots, back, clone });
        }
        await copiers.open(transfer, { role: "landing", what: openedAs({ folder: had.folder, roots, back, clone }, lends) });
        return { folder: had.folder };
      }
      if (c.blockers.length) throw copyFailure(c.blockers[0].words, c.blockers[0].code);
      if (had) await drop(transfer);
      const a = { folder: c.folder, roots: c.roots.map((r) => arriving(transfer, r)), back, clone };
      // Kept first: what is made after it is known for this transfer's, whenever this Filament stops.
      keep(transfer, a);
      await copiers.open(transfer, { role: "landing", what: openedAs(a, lends) });
      return { folder: a.folder };
    },
    /** What came, whole, takes its place: one rename for each folder, the project's own last. @param {string} transfer */
    async place(transfer) {
      const a = read(transfer);
      if (!a) throw copyFailure("nothing came for this transfer", "CLOSED");
      for (const r of [...a.roots].reverse()) {
        if (r.kind === "chat" || r.placed) continue;
        // Renamed and then stopped before it could say so: it stands, and what came is no more beside it.
        const came = !!lstatSync(r.at, { throwIfNoEntry: false });
        if (!came && !(r.placing && isDir(r.final))) throw copyFailure(`what came for ${r.final} is gone`, "GONE");
        if (came) {
          if (lstatSync(r.final, { throwIfNoEntry: false })) {
            if (!empty(r.final)) throw copyFailure(`${r.final} has files in it now`, "TAKEN");
            removeEmptyDirSync(r.final);
          }
          r.placing = true;
          r.mark = markOf(r.at);
          keep(transfer, a);
          await moved(r.at, r.final);
        }
        delete r.placing;
        r.placed = true;
        r.mark = markOf(r.final);
        keep(transfer, a);
      }
      return { folder: a.folder, roots: a.roots.map((r) => ({ key: r.key, folder: r.final })) };
    },
    back,
    drop,
    /** How an arrival into a clone goes on, kept before it is acted on. @param {string} transfer @param {(a: Arrival & { clone: Into }) => void} change @returns {Arrival & { clone: Into }} */
    turned(transfer, change) {
      const a = /** @type {Arrival & { clone: Into }} */ (read(transfer));
      change(a);
      keep(transfer, a);
      return a;
    },
    freeName,
    others: othersOf,
    moved,
    /** The clones here of a repository, by its first commit: of a folder the person named, first, then of this machine's projects, then where one of a `name` would come to stand. @param {string} repo @param {string} folder @param {number} most @param {string} [name] */
    clonesOf: async (repo, folder, most, name = "") => (repo ? clonesIn(await present([...(isAbsolute(folder) ? [folder] : []), ...projects(), ...(name ? (await parents()).map((p) => join(p, clean(name))) : [])]), repo, most) : []),
    /** It stands and is the person's: what Filament kept of the transfer goes, never the folder. @param {string} transfer */
    async settled(transfer) {
      const a = read(transfer);
      for (const r of a?.back || a?.clone ? a.roots : []) if (r.kind !== "chat") await removeTree(r.at, { tries: 10, delayMs: 200 });
      if (a?.clone) await trees?.workDropped(a.clone.folder, transfer);
      await copiers.drop(transfer);
    },
  };
}

/** @typedef {ReturnType<typeof createArrivals>} Arrivals */

/** What a folder is known by under any name. @param {string} p */
const markOf = (p) => {
  const s = lstatSync(p, { bigint: true });
  return { id: `${s.dev}:${s.ino}`, born: String(s.birthtimeNs) };
};
/** Whether what stands at a path is the folder that was put there: a drive gives the number of one that is gone to another, and one kind says nothing of when it was made. @param {string} p @param {Standing["mark"]} mark */
const isThat = (p, mark) => {
  if (!mark) return true;
  const m = markOf(p);
  return m.id === mark.id && m.born === mark.born;
};

/** What the copy is opened with. @param {Arrival} a @param {string[]} lends @returns {{ roots: Record<string, import("../services/move/landing.js").LandingRoot>, into?: import("../services/move/put-in-place.js").Into }} */
const openedAs = (a, lends) =>
  a.back
    ? {
        // A large file that changed in places takes the rest of itself from the one that stands here.
        roots: Object.fromEntries(a.roots.map((r) => [r.key, { at: r.at, final: r.final, ...(a.back?.roots[r.key] ? { lend: [r.final] } : {}) }])),
        into: { roots: Object.fromEntries(a.roots.filter((r) => r.kind !== "chat").map((r) => [r.key, r.final])), kept: a.back.kept, was: a.back.was, marks: a.back.marks, wins: true },
      }
    : { roots: rootsOf(a.clone ? { ...a, roots: a.roots.filter((r) => a.clone?.by[r.key] !== "clone") } : a, lends) };

/**
 * The folders as the copy takes them: the project's own first, which lends the ones beside it what they hold alike.
 * @param {Arrival} a @param {string[]} lends @returns {Record<string, import("../services/move/landing.js").LandingRoot>}
 */
const rootsOf = (a, lends) => {
  const main = a.roots.filter((r) => r.kind === "project");
  return Object.fromEntries([...main, ...a.roots.filter((r) => r.kind !== "project")].map((r) => [r.key, { at: r.at, final: r.final, ...(r.kind === "chat" ? {} : { lend: r.kind === "project" ? lends : [...main.map((m) => m.at), ...lends] }) }]));
};

/** A folder renamed, waiting for a program that holds a file in it. @param {string} from @param {string} to */
async function moved(from, to) {
  for (const until = Date.now() + HELD_MS; ; await sleep(200)) {
    try {
      return renameSync(from, to);
    } catch (/** @type {any} */ e) {
      if (!["EPERM", "EBUSY", "EACCES"].includes(e?.code)) throw e;
      if (Date.now() > until) throw copyFailure(`a program holds a file in ${from}: close it, and try again`, "HELD");
    }
  }
}

/** @param {number} n */
const gb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
