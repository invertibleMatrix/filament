// @ts-check
// A change as a patch, for a reader beside the session (HarnessV4_Tasks E13-1, BW-5; E15 step 4, AG-81 and AG-82): a
// side agent asked to review what the main agent changed. Three sources have a name: what the turn running now has
// changed so far and what the last finished turn changed — its agents' own files, in every place they wrote in, read
// from the rounds a turn records (HarnessV4_Git_Plan step 1) — and everything uncommitted in the session's folder,
// read from git — the last two are what the Changes pane shows as Turn and as Branch's uncommitted files
// (ui/harness/panes/changes.js). The fourth is a range,
// `since:<ref>`: everything from a commit, tag or branch to the folder as it stands. Read only: nothing is staged,
// written or fetched. What holds a secret is in no patch, of any source: named, none of its lines read (`handedPatch`).
// A copy of the folder sent to another machine is handed each source as its snapshot holds it (`Snapshot`).
import { MAX_PATCH_LINES, changesSince, diffFiles, isRev, ownChangesOf, withPatches } from "../../adapters/git/changes.js";
import { diffsOf, statusOf } from "../../adapters/git/inspect.js";
import { heldAt, heldOnDisk, secretLeft } from "../../adapters/git/send.js";
import { placeOf } from "../../adapters/git/snapshot.js";
import { fewAtOnce } from "../../core/at-once.js";
import { heldLine, secretFileOf } from "../../core/secret-files.js";

/** The sources a view's `changes` takes by name. A range is the fourth: `since:<ref>` (`changeSource`). */
export const CHANGE_SOURCES = Object.freeze(/** @type {const} */ (["running", "turn", "uncommitted"]));
/** What a range opens with: `since:v1.2`. */
const SINCE = "since:";
/** A patch handed to a model stops here; the files past it are named. */
const PATCH_CHARS = 120_000;
/** The files whose patch is read, at most. */
const FILES_READ = 200;

/**
 * @typedef {object} ChangesView
 * @property {"running" | "turn" | "uncommitted" | "since"} source
 * @property {string} [ref]  a range's point, as it was named
 * @property {string} text  the patch, file after file; "" where there is none
 * @property {number} files  the files that changed, those held back among them
 * @property {number} shown  the files whose patch is in `text`
 * @property {number | null} turn  the turn whose changes they are (`running`, `turn`), else null
 * @property {string | null} note  why there is no patch, in words; null where there is one
 * @property {boolean} [refused]  a range's point is no commit of this repository: whoever named it is told `note`,
 *   and nothing is launched on it
 */
/**
 * @typedef {{ repo: string, head: string | null, commit: string, left?: { path: string, why: string }[] }} RepoSnapshot  a
 *   copy of the session's folder sent to another machine (adapters/git/send.js `bundleSnapshot`): its repository, the
 *   commit HEAD was at as it was taken (null: none yet), its own commit, and what stays here
 * @typedef {RepoSnapshot | {set: import("../../core/transfer-set.js").SentSet, left: {path: string, why: string}[]} | {live: import("../../core/transfer-set.js").SourceSet}} Snapshot
 */

/**
 * A `changes` as a launch names it, checked before anything starts: one of the named sources, or a range whose point
 * is one word git could read as a commit (AG-81). Nothing named is no source.
 * @param {unknown} v
 * @returns {{ ok: true, source: string | null } | { ok: false, error: string }}
 */
export function changeSource(v) {
  const s = String(v ?? "").trim();
  if (!s) return { ok: true, source: null };
  if (CHANGE_SOURCES.includes(/** @type {any} */ (s))) return { ok: true, source: s };
  if (!s.startsWith(SINCE)) return { ok: false, error: `changes must be one of ${CHANGE_SOURCES.join(", ")}, or ${SINCE}<a commit, tag or branch>` };
  const ref = s.slice(SINCE.length);
  if (!ref) return { ok: false, error: `${SINCE} needs a commit, tag or branch after it, as in ${SINCE}v1.2` };
  return isRev(ref) ? { ok: true, source: s } : { ok: false, error: `\`${ref}\` is not a commit, tag or branch as git names one` };
}

/**
 * The patches that fit, in order: a file past the room is counted, not shown.
 * @param {{ path: string, patch: string }[]} files
 */
function fitted(files) {
  /** @type {string[]} */
  const parts = [];
  /** @type {string[]} */
  const named = [];
  let left = PATCH_CHARS;
  for (const f of files) {
    const p = String(f.patch || "").trimEnd();
    if (!p || p.length > left) {
      named.push(f.path);
      continue;
    }
    parts.push(p);
    left -= p.length;
  }
  if (named.length) parts.push(`(Filament: ${named.length} more changed file${named.length === 1 ? "" : "s"} not shown here — ${named.slice(0, 20).join(", ")}${named.length > 20 ? ", …" : ""}; read them where you need them.)`);
  return { text: parts.join("\n"), shown: files.length - named.length };
}

/** Why a change's file is held back by its name or its folder, or the one it was renamed from; "" where it is not. @param {{ path: string, oldPath?: string | null }} f */
const heldByName = (f) => secretFileOf(f.path) || (f.oldPath ? secretFileOf(f.oldPath) : "");

/**
 * Which of a change's files Filament holds back from what it hands an agent, and why, by the rule a copy sent to
 * another machine leaves them out by (adapters/git/send.js `leftOutWhy`): a secret's file by its name or its folder
 * (core/secret-files.js `secretFileOf`), tracked or not — its diff is a change of it, which no copy carries: a copy
 * takes a tracked one as the repository holds it, its change left here —; and, of the first `most` others, one whose
 * first lines hold a private key, as `keyed` reads them (send.js `heldAt`, `heldOnDisk`). Nothing else of them is read.
 * @template {{ path: string, oldPath?: string | null }} F
 * @param {readonly F[]} files @param {(files: F[]) => Promise<Map<F, string>>} keyed @param {{ most?: number }} [o]
 * @returns {Promise<Map<F, string>>}
 */
export async function heldBack(files, keyed, { most = Infinity } = {}) {
  /** @type {Map<F, string>} */
  const held = new Map();
  /** @type {F[]} */
  const open = [];
  for (const f of files) {
    const why = heldByName(f);
    if (why) held.set(f, why);
    else open.push(f);
  }
  const reading = open.slice(0, most);
  if (reading.length) for (const [f, why] of await keyed(reading)) held.set(f, why);
  return held;
}

/**
 * A reader of files' first lines by their paths, as `heldBack` asks one by the files.
 * @template {{ path: string }} F @param {(paths: string[]) => Promise<Map<string, string>>} byPath
 * @returns {(files: F[]) => Promise<Map<F, string>>}
 */
export const keyedBy = (byPath) => async (files) => {
  const got = await byPath(files.map((f) => f.path));
  /** @type {Map<F, string>} */
  const held = new Map();
  for (const f of files) if (got.has(f.path)) held.set(f, String(got.get(f.path)));
  return held;
};

/**
 * A reader of a change's files' first lines on both its sides: as each stands after it (`after`), and as each stood
 * where it starts (`before`), by its old path where it moved. A key a change deletes, or blanks, is in its patch's lines
 * as much as one it adds: its old side is in them as `-` lines.
 * @template {{ path: string }} F
 * @param {(files: F[]) => Promise<Map<F, string>>} after @param {(files: F[]) => Promise<Map<F, string>>} before
 * @returns {(files: F[]) => Promise<Map<F, string>>}
 */
const bothSides = (after, before) => async (files) => {
  const [held, was] = await Promise.all([after(files), before(files)]);
  for (const [f, why] of was) if (!held.has(f)) held.set(f, why);
  return held;
};

/**
 * Files' first lines as a commit holds them, each by its old path where it moved: where a change from `rev` starts. None
 * from no commit (the empty tree).
 * @template {{ path: string, oldPath?: string | null }} F
 * @param {string} repo @param {string | null} rev @param {F[]} files @returns {Promise<Map<F, string>>}
 */
async function keyedFrom(repo, rev, files) {
  /** @type {Map<F, string>} */
  const held = new Map();
  if (!rev) return held;
  const was = (/** @type {F} */ f) => f.oldPath || f.path;
  const got = await heldAt(repo, rev, files.map(was));
  for (const f of files) if (got.has(was(f))) held.set(f, String(got.get(was(f))));
  return held;
}

/**
 * What of a worker's change a patch of it does not show (`changes`; adapters/git/worktree.js `HeldOf`), by `heldBack`'s
 * rule, each file's first lines as `head`, the change's commit, holds them, and as `base`, where it starts, held them.
 * @type {import("../../adapters/git/worktree.js").HeldOf}
 */
export const heldInChange = async (repo, base, head, files) =>
  [...(await heldBack(files, bothSides(keyedBy((paths) => heldAt(repo, head, paths)), (fs) => keyedFrom(repo, base, fs))))].map(([f, why]) => ({ path: f.path, why }));

/**
 * A change's patch as every source hands it on: its files held back first (`heldBack`), named with why; of the others,
 * the first `FILES_READ` read (`read`, each source its own way) and fitted, the rest named. `held`: what of the change
 * was held back before it was listed (a copy's secrets, which it left out). `name`: how a file is named in it.
 * @template {{ path: string, oldPath?: string | null }} F
 * @param {F[]} files
 * @param {{ keyed: (files: F[]) => Promise<Map<F, string>>, read: (files: F[]) => Promise<{ path: string, patch: string }[]>, name?: (f: F) => string, held?: { name: string, why: string }[] }} o
 * @returns {Promise<{ text: string, files: number, shown: number }>}
 */
async function handedPatch(files, { keyed, read, name = (f) => f.path, held = [] }) {
  const back = await heldBack(files, keyed, { most: FILES_READ });
  const open = files.filter((f) => !heldByName(f));
  const reading = open.slice(0, FILES_READ).filter((f) => !back.has(f));
  const fit = fitted([...(reading.length ? await read(reading) : []), ...open.slice(FILES_READ).map((f) => ({ path: name(f), patch: "" }))]);
  const named = [...held, ...files.filter((f) => back.has(f)).map((f) => ({ name: name(f), why: String(back.get(f)) }))];
  return { text: [fit.text, ...(named.length ? [heldLine(named)] : [])].filter(Boolean).join("\n"), files: files.length + held.length, shown: fit.shown };
}

/** Items by the key each gives, each group in the items' order. @template T @param {readonly T[]} items @param {(t: T) => string} keyOf */
const groupsOf = (items, keyOf) => {
  /** @type {Map<string, T[]>} */
  const groups = new Map();
  for (const t of items) {
    const k = keyOf(t);
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  return [...groups.values()];
};

/** A file between two commits, as `fitted` takes it. @param {import("../../adapters/git/changes.js").FileChange} x */
const patchOf = (x) => ({ path: x.path, patch: x.binary ? `diff --git a/${x.path} b/${x.path}\nBinary file ${x.status}` : String(x.patch || "") });
/**
 * A turn's own file, as `fitted` takes it: one in a place other than the session's folder says which, ahead of its
 * patch, whose paths start at that place.
 * @param {import("../../adapters/git/changes.js").OwnFile} x @param {string | null} home  the folder's place
 */
const ownPatchOf = (x, home) => {
  const p = patchOf(x);
  return x.place === home ? p : { path: `${x.place}/${x.path}`, patch: `# in ${x.place}\n${p.patch}` };
};
/** @param {string[]} names */
const listed = (names) => `${names.slice(0, 20).join(", ")}${names.length > 20 ? ", …" : ""}`;
/** What a copy left out for a secret it holds (`secretLeft`), as a patch names it: in the copy's words. @param {{ path: string, why: string }[]} left */
const heldOf = (left) => left.filter(secretLeft).map((l) => ({ name: l.path, why: l.why }));

/**
 * Of a change's files, those a copy's commit holds changed from where each change starts (`fromOf`; null: the empty
 * tree), each as the diff from there to `commit` lists it; one it holds as it stood there is in none. Those of one
 * start come from one diff.
 * @template {{ path: string, oldPath: string | null }} F
 * @param {string} repo @param {string} commit @param {F[]} files @param {(f: F) => string | null} fromOf
 * @returns {Promise<{ ok: true, files: (F & import("../../adapters/git/changes.js").FileChange)[] } | { ok: false, error: string }>}
 */
async function heldInCopy(repo, commit, files, fromOf) {
  const groups = groupsOf(files, (f) => fromOf(f) ?? "");
  const got = await fewAtOnce(groups, (fs) => diffFiles(repo, fromOf(fs[0]), commit, { paths: [...new Set(fs.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path])))] }));
  const failed = got.find((d) => !d.ok);
  if (failed) return { ok: false, error: String(failed.error || "git could not read the copy's change") };
  return {
    ok: true,
    files: groups.flatMap((fs, i) => {
      const now = new Map(got[i].files.map((c) => [c.path, c]));
      return fs.flatMap((f) => {
        const c = now.get(f.path);
        return c ? [{ ...f, ...c }] : [];
      });
    }),
  };
}

/**
 * A turn's own files as a copy of the session's folder holds them: each in the copy's repository read from the snapshot
 * its change starts at to the copy's commit, its `to` (`heldInCopy`); one the copy left out for a secret it holds named
 * in the copy's words (`held`), none of it read; and those in any other place, which no copy holds (`elsewhere`). What
 * changed while its commands ran (`during`), the same way, from where that round started (`rounds`). What the folder
 * became after the snapshot is in none of them.
 * @param {import("../../adapters/git/changes.js").OwnChanges} own @param {import("../../core/types.js").RoundChange[]} rounds
 * @param {RepoSnapshot} snapshot
 */
async function ownAsCopied({ files, during }, rounds, { repo, commit, left = [] }) {
  const elsewhere = files.filter((x) => x.place !== repo);
  const mine = files.filter((x) => x.place === repo);
  const named = new Set(mine.flatMap((x) => (x.oldPath ? [x.path, x.oldPath] : [x.path])));
  const held = heldOf(left).filter((l) => named.has(l.name));
  /** Where a round in the copy's repository started. @param {number | null} round */
  const startOf = (round) => rounds.find((r) => r.place === repo && r.round === round)?.before ?? null;
  const [own, ran] = await Promise.all([
    heldInCopy(repo, commit, mine.filter((x) => !held.some((l) => l.name === x.path)), (x) => x.from),
    heldInCopy(repo, commit, during.filter((d) => d.place === repo), (d) => startOf(d.round)),
  ]);
  if (!own.ok) return { files: [], during: [], held, elsewhere, error: own.error };
  if (!ran.ok) return { files: [], during: [], held, elsewhere, error: ran.error };
  return { files: own.files.map((x) => ({ ...x, to: commit })), during: ran.files, held, elsewhere, error: null };
}

/**
 * @param {{ source: string, folder: string | null, turn: number, rounds: import("../../core/types.js").RoundChange[] | null, alone?: Set<string> | null, unread?: string | null, snapshot?: Snapshot | null }} o
 *   read only for a turn's source: `turn`, the turn the patch is of — the session's newest finished one (`turn`) or
 *   the one running now (`running`); 0 with none — `rounds`, what that turn's rounds recorded (null: none could
 *   be read), and `alone`, the places only the session works in, where what its commands changed is its own
 *   (HarnessV4_Git_Plan GW-D57); `unread`, why the session's record, where all three are read, could not be read: the
 *   turn is not known, said so. `snapshot`: a copy of the folder sent to another machine, whose patch is what it
 *   holds — a turn's files as its commit holds them (`ownAsCopied`), a range to its commit, what is uncommitted in it
 *   (`snapshotChangesView`) —: the folder is not read, and what changed in it since is in no copy, and in no patch
 * @returns {Promise<ChangesView>}
 */
export async function changesView({ source, folder, turn, rounds, alone = null, unread = null, snapshot = null }) {
  const ref = String(source).startsWith(SINCE) ? String(source).slice(SINCE.length) : null;
  /** @type {ChangesView["source"]} */
  const src = ref != null ? "since" : source === "running" || source === "turn" ? source : "uncommitted";
  const ofTurn = src === "running" || src === "turn";
  /** @param {string} note @returns {ChangesView} */
  const none = (note) => ({ source: src, ...(ref != null ? { ref } : {}), text: "", files: 0, shown: 0, turn: ofTurn && turn ? turn : null, note });
  if (!folder) return none("the session names no folder to read changes from");
  if (snapshot && !("repo" in snapshot)) {
    // The opening patch is what went. A follow-up asks for current changes in those same repositories.
    const parts = [];
    let files = 0;
    let shown = 0;
    let room = PATCH_CHARS;
    const members = "set" in snapshot ? snapshot.set.members : snapshot.live.members;
    for (const [index, m] of members.entries()) {
      const prefix = m.prefix + "/";
      let copy = null;
      if ("set" in snapshot) {
        const sent = snapshot.set.members[index];
        const left = snapshot.left.filter((f) => f.path.startsWith(prefix)).map((f) => ({ ...f, path: f.path.slice(prefix.length) }));
        copy = { repo: m.repo, head: sent.head, commit: sent.base, left };
      }
      const view = await changesView({
        source, folder: m.repo, turn, rounds: rounds?.filter((r) => r.place === m.repo) ?? null, alone, unread, snapshot: copy,
      });
      if (view.refused) return { ...none(m.prefix + ": " + view.note), refused: true };
      files += view.files;
      const section = "Repository " + JSON.stringify(m.prefix) + "\n" + (view.note || view.text);
      if (section.length <= room) {
        parts.push(section);
        shown += view.shown;
        room -= section.length;
      } else parts.push("Patch omitted for " + JSON.stringify(m.prefix) + " (" + view.files + " files).");
    }
    const text = parts.join("\n\n");
    return { ...none(text), files, shown, ...(files ? { text, note: null } : {}) };
  }
  if (ofTurn) {
    // A turn records each round that wrote as it ends: one that runs is read as far as its last such round.
    const now = src === "running";
    if (unread) return none(`${now ? "the turn running now" : "the session's last finished turn"} is not known: the session's record could not be read (${unread.replace(/[.\s]+$/, "")})`);
    if (!turn) return none(now ? "no turn is running in the session now" : "the session has no finished turn yet");
    if (!rounds?.length)
      return none(now ? `turn ${turn}, running now, has recorded no change so far (it has written nothing in a round that ended, or snapshots are off)` : `turn ${turn} recorded no change (it wrote nothing, or snapshots are off)`);
    const out = await ownChangesOf(rounds, { alone });
    if (!out.files.length && out.errors.length) return none(out.errors.map((e) => `${e.place}: ${e.error}`).join("; "));
    if (!out.files.length) return none(now ? `turn ${turn} has changed no files of its own so far` : `turn ${turn} changed no files of its own`);
    const home = (await placeOf(folder)).place;
    const copied = snapshot ? await ownAsCopied(out, rounds, snapshot) : null;
    if (copied?.error) return none(copied.error);
    if (copied && !copied.files.length && !copied.held.length && !copied.elsewhere.length)
      return none(now ? `the copy holds none of what turn ${turn}, running now, has changed so far` : `the copy holds none of what turn ${turn} changed`);
    const files = copied ? copied.files : out.files;
    const h = await handedPatch(files, {
      held: copied?.held ?? [],
      name: (x) => (x.place === home ? x.path : `${x.place}/${x.path}`),
      // Each file's first lines as the snapshot its change is read to holds them, and as the one it is read from held
      // them; a place's files of one snapshot together.
      keyed: bothSides(
        async (fs) => {
          const groups = groupsOf(fs, (x) => `${x.place}\n${x.to}`);
          const got = await fewAtOnce(groups, (xs) => heldAt(xs[0].place, xs[0].to, xs.map((x) => x.path)));
          /** @type {Map<(typeof fs)[number], string>} */
          const held = new Map();
          groups.forEach((xs, i) => xs.forEach((x) => got[i].has(x.path) && held.set(x, String(got[i].get(x.path)))));
          return held;
        },
        async (fs) => {
          const got = await fewAtOnce(groupsOf(fs, (x) => `${x.place}\n${x.from ?? ""}`), (xs) => keyedFrom(xs[0].place, xs[0].from, xs));
          return new Map(got.flatMap((m) => [...m]));
        },
      ),
      // Each span's files from one diff, as the turn's own read takes them.
      read: async (fs) => {
        const groups = groupsOf(fs, (x) => `${x.place}\n${x.from ?? ""}\n${x.to}`);
        const got = await fewAtOnce(groups, (xs) => withPatches(xs[0].place, xs[0].from, xs[0].to, xs, MAX_PATCH_LINES));
        /** @type {Map<(typeof fs)[number], { path: string, patch: string }>} */
        const patched = new Map();
        groups.forEach((xs, i) => xs.forEach((x, k) => patched.set(x, ownPatchOf({ ...x, ...got[i][k] }, home))));
        return fs.map((x) => /** @type {{ path: string, patch: string }} */ (patched.get(x)));
      },
    });
    // What its commands changed in a folder only it works in is shown as its, and named where no call of its agent named
    // it (`via` marks one a call named too); what else changed while its commands ran, and its files outside any
    // repository, are named: never shown as its. One of its own that changed while a command ran in another round is
    // shown, and said to hold lines that may be someone else's. A copy's: what it changed in another place is named too,
    // as no part of the copy.
    const keyOf = (/** @type {{ place: string, agent: string }} */ x, /** @type {string} */ p) => `${x.place}\n${x.agent}\n${p}`;
    const named = new Set(rounds.flatMap((r) => r.own.map((p) => keyOf(r, p))));
    const ran = files.filter((x) => x.via === "command" && !named.has(keyOf(x, x.path)));
    const shown = new Set(files.map((x) => `${x.place}\n${x.path}`));
    const [both, during] = [true, false].map((own) => (copied ? copied.during : out.during).filter((d) => shown.has(`${d.place}\n${d.path}`) === own));
    const mixed = [...new Set(both.map((d) => d.path))];
    const elsewhere = copied?.elsewhere ?? [];
    const also = [
      ...(ran.length ? [`(Filament: ${ran.length} of these changed through its commands, not its edit calls, in a folder only this session works in: ${listed(ran.map((x) => x.path))}.)`] : []),
      ...(mixed.length ? [`(Filament: ${mixed.length} of these also changed while its commands ran, so what is shown of ${mixed.length === 1 ? "it" : "them"} may hold someone else's lines: ${listed(mixed)}.)`] : []),
      ...(during.length ? [`(Filament: ${during.length} more file${during.length === 1 ? "" : "s"} changed while its commands ran — by them or by someone else, Filament cannot tell: ${listed(during.map((d) => d.path))}.)`] : []),
      ...(out.outside.length ? [`(Filament: it also wrote outside any repository, so with no diff: ${listed(out.outside.map((o) => o.path))}.)`] : []),
      ...(elsewhere.length ? [`(Filament: it also changed ${elsewhere.length} file${elsewhere.length === 1 ? "" : "s"} in another repository, which the copy does not hold: ${listed(elsewhere.map((x) => `${x.place}/${x.path}`))}.)`] : []),
    ];
    return { source: src, text: [h.text, ...also].filter(Boolean).join("\n"), files: h.files, shown: h.shown, turn, note: null };
  }
  // A copy's: what its snapshot held — from the range's point, or from HEAD as it was taken; the folder is not read.
  if (snapshot) {
    if (ref == null) return snapshotChangesView(snapshot);
    const { repo, commit } = snapshot;
    const out = await changesSince(repo, ref, { to: commit });
    if (!out.ok) return { ...none(out.error), ...(out.unknown ? { refused: true } : {}) };
    // What the copy left out for a secret is named in its words alone: what it holds of one is the committed one, or none.
    const held = heldOf(snapshot.left || []);
    const files = out.files.filter((f) => !held.some((l) => l.name === f.path));
    if (!files.length && !held.length) return none(`nothing has changed since \`${ref}\``);
    const h = await handedPatch(files, {
      keyed: bothSides(
        keyedBy((paths) => heldAt(repo, commit, paths)),
        (fs) => keyedFrom(repo, out.commit, fs),
      ),
      read: async (fs) => (await withPatches(repo, out.commit, commit, fs, MAX_PATCH_LINES)).map(patchOf),
      held,
    });
    return { source: src, ref, text: h.text, files: h.files, shown: h.shown, turn: null, note: null };
  }
  // A new folder's files each by its own name: a patch is read of each.
  const st = await statusOf(folder, { eachFile: true });
  if (!st.ok || !st.repo) return none(String(st.error || "git could not read the folder"));
  // The status names each file from the repository's top, which a session's folder may sit below.
  const top = st.repo;
  const loose = (st.files || []).filter((f) => f.kind !== "ignored");
  /** Each file's first lines as it stands in the folder. */
  const onDisk = (/** @type {string[]} */ paths) => heldOnDisk(top, paths);
  if (ref != null) {
    const out = await changesSince(folder, ref);
    if (!out.ok) return { ...none(out.error), ...(out.unknown ? { refused: true } : {}) };
    // A file git does not track yet was made after any commit: it is part of the range, read as an addition.
    const files = [...out.files.map((f) => ({ ...f, untracked: false })), ...loose.filter((f) => f.kind === "untracked").map((f) => ({ path: f.path, oldPath: null, untracked: true }))];
    if (!files.length) return none(`nothing has changed since \`${ref}\``);
    const h = await handedPatch(files, {
      keyed: bothSides(keyedBy(onDisk), (fs) => keyedFrom(out.repo, out.commit, fs)),
      read: async (fs) => {
        const tracked = /** @type {import("../../adapters/git/changes.js").FileChange[]} */ (fs.filter((f) => !f.untracked));
        const fresh = fs.filter((f) => f.untracked);
        const [patched, added] = await Promise.all([withPatches(out.repo, out.commit, null, tracked, MAX_PATCH_LINES), diffsOf(top, fresh.map((f) => ({ path: f.path, untracked: true })))]);
        return [...patched.map(patchOf), ...added.map((d, i) => ({ path: fresh[i].path, patch: d.patch }))];
      },
    });
    return { source: src, ref, text: h.text, files: h.files, shown: h.shown, turn: null, note: null };
  }
  if (!loose.length) return none("nothing is uncommitted in the session's folder");
  // Each file against HEAD, what is staged and what is not as one diff (HarnessV4_Git_Plan GW-D30), the files read
  // together (`diffsOf`); one the status names untracked is read from the working tree at once.
  const files = loose.map((f) => ({ path: f.path, oldPath: f.oldPath, untracked: f.kind === "untracked" }));
  const h = await handedPatch(files, { keyed: bothSides(keyedBy(onDisk), (fs) => keyedFrom(top, "HEAD", fs)), read: async (fs) => (await diffsOf(top, fs)).map((d, i) => ({ path: fs[i].path, patch: d.patch })) });
  return { source: src, text: h.text, files: h.files, shown: h.shown, turn: null, note: null };
}

/**
 * Everything uncommitted in the session's folder as a snapshot of it holds it: the files that differ from `head`, the
 * commit HEAD was at as the snapshot was taken (null: none yet), to `commit`, the snapshot's — a copy sent to another
 * machine (adapters/git/send.js `bundleSnapshot`), what stays here left out of it, the files git did not track yet in it
 * as additions. The folder is not read: what changed in it since is in no copy, and in no patch of one. What the copy
 * left out for a secret it holds (`left`, `secretLeft`) is named in the patch with the copy's own why.
 * @param {{ repo: string, head: string | null, commit: string, left?: { path: string, why: string }[] }} o
 * @returns {Promise<ChangesView>}
 */
export async function snapshotChangesView({ repo, head, commit, left = [] }) {
  /** @param {string} note @returns {ChangesView} */
  const none = (note) => ({ source: "uncommitted", text: "", files: 0, shown: 0, turn: null, note });
  const d = await diffFiles(repo, head, commit);
  if (!d.ok) return none(String(d.error || "git could not read the copy's change"));
  const held = heldOf(left);
  if (!d.files.length && !held.length) return none("nothing is uncommitted in the session's folder");
  const h = await handedPatch(d.files, {
    keyed: bothSides(keyedBy((paths) => heldAt(repo, commit, paths)), (fs) => keyedFrom(repo, head, fs)),
    read: async (fs) => (await withPatches(repo, head, commit, fs, MAX_PATCH_LINES)).map(patchOf),
    held,
  });
  return { source: "uncommitted", text: h.text, files: h.files, shown: h.shown, turn: null, note: null };
}
