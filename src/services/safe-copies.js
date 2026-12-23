// @ts-check
// The copies Filament keeps by itself of a data folder that moves between machines (services/lease.js), in
// `<data folder>/safe-copies`: nobody sits at such a machine to set backups up, or to see a file that no longer reads.
// - Its databases, as memory's backups are made (memory/backup.js), and its settings files: each once a day, and before
//   another version of Filament opens what the last one wrote.
// - After a machine that died, each database is looked at before it opens. A damaged one is set aside, and the newest
//   copy that reads whole takes its place. With no such copy it opens as it is. The memory engine's holds nothing the
//   archive does not: beside a whole archive it begins empty and is told all of it again, as an older copy of it would
//   bring back what was forgotten since.
// A machine may die at any step of this too: a copy counts once it has its name, and a database set aside with nothing
// in its place yet goes back first, to be looked at again.
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, statfsSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { tryRemoveFileSync, tryRemoveTree, tryRemoveTreeSync } from "../files/remove-tree.js";
import { keepName, mayWrite } from "../files/write-fence.js";
import { BackupManager, DB_ENDS, endRestore, holdsCopyOf, placeOf, SAFE_COPIES_DIR } from "./memory/backup.js";
import { toDisk } from "./on-disk.js";

const DAY_MS = 24 * 3600_000;
/** How long after its start a machine first looks whether the day's copy is due: one a website starts may run a minute or two in all. */
const FIRST_LOOK_MS = 15_000;
const LOOK_MS = 3600_000;
/** How many copies of each kind stay, besides the newest another version of Filament left. */
const KEEP = 2;
/** A settings file larger than this is a cache's. */
const STORE_MAX = 20 * 1024 * 1024;
/** The folders whose files are settings as those beside them are. */
const STORE_DIRS = ["spaces", "flows"];
/** Made anew by each start. */
const NOT_STORES = new Set(["owner.key", "listening.json"]);
const STORES = "stores-";
/** What a copy made for another version says it was made for, with that version. */
const BEFORE = "before ";
/** What a damaged database is kept under, beside its own name. */
const DAMAGED = ".damaged-";

/**
 * How the data stands after the look: "restored", a damaged database was put back; "unread", one could not be looked at;
 * "damaged", one opens as it is, no copy of it reading whole. The one that weighs most, of several.
 * @typedef {{ state: "whole" | "restored" | "unread" | "damaged", copy: string | null }} DataState  `copy`: when the copy put
 *   in place was made; null where the memory engine's alone was damaged, made anew from the archive
 * @typedef {import("./lease.js").Left} Left
 */
const WEIGHT = ["whole", "restored", "unread", "damaged"];

/** @param {number} at */
const stampOf = (at) => new Date(at).toISOString().replace(/[:.]/g, "-").slice(0, 19);
/** The copies' folder, made for its owner alone: the keys and the chats are in them. @param {string} dataDir */
const rootOf = (dataDir) => {
  const root = join(dataDir, SAFE_COPIES_DIR);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  return root;
};

/** Whether a database reads whole; `empty`: with no table in it. @param {string} file @returns {Promise<{ state: "whole" | "damaged" | "unread", why: string, empty?: true }>} */
export const checkDb = (file) =>
  new Promise((resolve) => {
    const w = new Worker(new URL("./memory/db-check.js", import.meta.url), { workerData: { file }, execArgv: ["--no-warnings"] });
    w.once("message", resolve);
    w.once("error", (e) => resolve({ state: "unread", why: e.message }));
    w.once("exit", () => resolve({ state: "unread", why: "the look at it ended with no answer" }));
  });

/** The copies of the settings files, the newest first. @param {string} root @returns {{ name: string, at: number, version: string }[]} */
function storeCopies(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((name) => {
    const m = /^stores-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(.+)$/.exec(name);
    return m && !name.endsWith(".part") ? [{ name, at: Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`), version: m[5] }] : [];
  }).sort((a, b) => b.at - a.at);
}

/** The settings files of the data folder, by their names in it. @param {string} dataDir */
const storesIn = (dataDir) =>
  [".", ...STORE_DIRS].filter((d) => existsSync(join(dataDir, d))).flatMap((d) =>
    readdirSync(join(dataDir, d), { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(json|key)$/.test(e.name) && !NOT_STORES.has(e.name) && (statSync(join(dataDir, d, e.name), { throwIfNoEntry: false })?.size ?? Infinity) <= STORE_MAX)
      .map((e) => join(d, e.name)));

/**
 * The settings files copied aside, where the newest copy is a day old, or another version of Filament had them last and
 * no copy of what it left is there. Before anything reads them: a new version may write them its own way as it reads.
 * @param {{ dataDir: string, version: string, left?: Left | null, now?: () => number }} o
 * @returns {string | null} the copy's folder
 */
export function copyStores({ dataDir, version, left = null, now = Date.now }) {
  const root = join(dataDir, SAFE_COPIES_DIR);
  const had = storeCopies(root);
  const other = !!left && left.version !== version && !had.some((c) => c.version === left.version && c.at >= left.lastAt - 1000);
  if (had.length && !other && now() - had[0].at < DAY_MS) return null;
  const files = storesIn(dataDir);
  if (!files.length) return null;
  rootOf(dataDir);
  for (const n of readdirSync(root)) if (n.startsWith(STORES) && n.endsWith(".part")) tryRemoveTreeSync(join(root, n));
  // Named by the version that wrote the files.
  const name = `${STORES}${stampOf(now())}-${(other ? left.version : version).replace(/[^\w.+]/g, "")}`;
  const part = join(root, `${name}.part`);
  for (const f of files) {
    mkdirSync(dirname(join(part, f)), { recursive: true, mode: 0o700 });
    copyFileSync(join(dataDir, f), join(part, f));
    toDisk(join(part, f));
  }
  renameSync(part, join(root, name));
  keepName(join(root, name));
  const all = storeCopies(root);
  const spare = all.find((c) => c.version !== version);
  for (const c of all.slice(KEEP)) if (c !== spare) tryRemoveTreeSync(join(root, c.name));
  return join(root, name);
}

/**
 * @param {{ dataDir: string, folder: () => string, archive?: () => any, version: string, left: Left | null,
 *   log?: (level: string, msg: string) => void, say?: (title: string, detail: Record<string, unknown>) => void, now?: () => number,
 *   check?: typeof checkDb, room?: (dir: string) => number }} o
 *   `folder`: memory's; `archive`: the open one, null before it is; `left`: what the machine before left; `say`: an
 *   operation for the log of them; `room`: the bytes free on the drive
 */
export function createSafeCopies({ dataDir, folder, archive = () => null, version, left, log = () => {}, say = () => {}, now = Date.now, check = checkDb, room = (dir) => Number(statfsSync(dir).bavail) * Number(statfsSync(dir).bsize) }) {
  const root = join(dataDir, SAFE_COPIES_DIR);
  /** @type {any} */
  const of = { get folder() { return folder(); }, get archive() { return archive(); }, dataDir, archiveWhy: () => "memory has no folder" };
  // Its own, beside memory's: a copy here is never taken for the backup a person asked for. Which stay is decided here.
  const backups = new BackupManager({ service: of, getConfig: () => ({ backups: { folder: root, keep: Infinity } }), log, now });
  /** @type {DataState} */
  let state = { state: "whole", copy: null };
  /** Whether the engine begins with no database, its own set aside as damaged. */
  let engineAnew = false;
  /** Since when a copy is being made; null while none is. @type {number | null} */
  let copyingSince = null;
  /** @type {NodeJS.Timeout | null} */
  let timer = null;
  let ended = false;
  /** @type {Promise<void>} */
  let busy = Promise.resolve();

  /** @param {DataState["state"]} as @param {string | null} [copy] */
  const found = (as, copy = null) => {
    if (WEIGHT.indexOf(as) > WEIGHT.indexOf(state.state)) state = { state: as, copy };
  };
  const place = () => placeOf(dataDir, folder());
  const engineDb = () => join(folder(), "mnemosyne", "mnemosyne.db");
  /** Every database memory may have, there or not. */
  const places = () => {
    const banks = join(folder(), "mnemosyne", "banks");
    return [join(folder(), "archive.db"), engineDb(), ...(existsSync(banks) ? readdirSync(banks).map((b) => join(banks, b, "mnemosyne.db")) : [])];
  };
  const databases = () => places().filter((f) => existsSync(f));
  /** The whole copies of this memory folder, the newest first. */
  const copies = () => backups.list(root).filter((c) => c.at && c.place === place());

  /** @param {string} reason */
  const copy = async (reason) => {
    const files = databases();
    if (!files.length) return;
    copyingSince = now();
    try {
      await copyNow(reason, files);
    } finally {
      copyingSince = null;
    }
  };
  /** @param {string} reason @param {string[]} files */
  const copyNow = async (reason, files) => {
    const bytes = files.reduce((n, f) => n + statSync(f).size, 0);
    rootOf(dataDir);
    // One a machine died making, or a stop cut short: it holds no whole copy.
    for (const c of backups.list(root)) if (!c.at && !statSync(join(c.dir, "manifest.json"), { throwIfNoEntry: false })) await tryRemoveTree(c.dir);
    if (room(root) < bytes * 2) throw new Error(`the drive has no room for one: it needs ${Math.ceil((bytes * 2) / 1024 ** 2)} MB free`);
    const whole = async (/** @type {string} */ file) => {
      const r = await check(file);
      return r.state === "whole" ? null : r.why;
    };
    await backups.run({ reason, folder: root, whole, more: { place: place() } });
    // Of the older ones, those that read whole are counted: a damaged one takes no good one's place, and one the drive
    // does not give now is left for the next look.
    /** @type {ReturnType<typeof copies>} */
    const good = [];
    for (const c of copies()) {
      const read = await backups.verify(c.dir).catch(() => null);
      if (read?.ok) good.push(c);
      else if (read) await tryRemoveTree(c.dir);
    }
    const spare = good.find((c) => c.reason?.startsWith(BEFORE));
    for (const c of good.slice(KEEP)) if (c !== spare) await tryRemoveTree(c.dir);
  };

  /** The names a damaged database was set aside under, the newest first. @param {string} file */
  const asidesOf = (file) => {
    const head = `${basename(file)}${DAMAGED}`;
    const names = existsSync(dirname(file)) ? readdirSync(dirname(file)).filter((n) => n.startsWith(head)) : [];
    return [...new Set(names.map((n) => join(dirname(file), n.replace(/-(wal|shm)$/, ""))))].sort().reverse();
  };
  /** Of a database set aside, the newest name alone is kept. @param {string} file @param {string} aside */
  const dropAsides = (file, aside) => {
    for (const old of asidesOf(file).filter((a) => a !== aside)) for (const end of DB_ENDS) tryRemoveFileSync(old + end);
  };
  /** @param {string} from @param {string} to  by how a database is named: its files move with it, the one it is known by as `last` says */
  const moveDb = (from, to, last = false) => {
    for (const end of last ? [...DB_ENDS].reverse() : DB_ENDS)
      if (existsSync(from + end) && !existsSync(to + end)) {
        mayWrite();
        renameSync(from + end, to + end);
      }
  };
  /** A damaged database set aside, and the newest copy of it that reads whole in its place. → that copy's time; null where none is. @param {string} file */
  const putBack = async (file) => {
    const aside = `${file}${DAMAGED}${stampOf(now())}`;
    for (const c of copies()) {
      if (ended) return null;
      try {
        await backups.restoreFiles(c.dir, folder(), { only: file, kept: (f) => aside + f.slice(file.length) });
        dropAsides(file, aside);
        return String(c.at);
      } catch (/** @type {any} */ e) {
        log("warn", `safe copies: ${c.name} could not take the place of ${basename(file)} (${e?.message || e})`);
      }
    }
    return null;
  };
  /** A database set aside by a start that died before the copy took its place, back where it was: with no file there, memory would begin an empty one. */
  const finishCut = () => {
    endRestore(places());
    for (const file of places()) {
      const aside = existsSync(file) ? null : asidesOf(file)[0];
      if (aside) moveDb(aside, file, true);
    }
  };

  const look = async () => {
    if (!left?.clean)
      for (const file of databases()) {
        const r = await check(file);
        if (ended) return;
        if (r.empty && copies().some((c) => holdsCopyOf(c, folder(), file))) r.state = "damaged";
        if (r.state === "unread") {
          found("unread");
          log("warn", `safe copies: ${file} could not be looked at (${r.why})`);
        }
        if (r.state !== "damaged") continue;
        if (file === engineDb() && existsSync(join(folder(), "archive.db"))) {
          const aside = `${file}${DAMAGED}${stampOf(now())}`;
          moveDb(file, aside);
          dropAsides(file, aside);
          engineAnew = true;
          found("restored");
          const words = "the memory engine's database was damaged as the machine before died: it is made anew from the archive, and the damaged file is kept beside it";
          log("error", `safe copies: ${words} (${r.why})`);
          say(words, { file, copy: null, why: r.why });
          continue;
        }
        const at = await putBack(file);
        if (ended) return;
        found(at ? "restored" : "damaged", at);
        const words = at ? `${basename(file)} was damaged as the machine before died; the copy of ${at} took its place, and the damaged file is kept beside it` : `${basename(file)} is damaged, and no copy of it reads whole: it opens as it is`;
        log("error", `safe copies: ${words} (${r.why})`);
        say(words, { file, copy: at, why: r.why });
      }
    if (left && left.version !== version && (state.state === "whole" || state.state === "restored") && !copies().some((c) => c.reason === `${BEFORE}${version}` && Date.parse(String(c.at)) >= left.lastAt))
      try {
        await copy(`${BEFORE}${version}`);
      } catch (/** @type {any} */ e) {
        log("warn", `safe copies: none was made before Filament ${version} opens what ${left.version || "another version"} wrote (${e?.message || e})`);
      }
  };
  /**
   * Before memory opens: what a machine that died left is looked at, and another version's data is copied. → whether
   * memory may open: not over a database that could not go back where it was, as an empty one would take its place.
   */
  const beforeOpen = async () => {
    try {
      finishCut();
    } catch (/** @type {any} */ e) {
      found("unread");
      log("error", `safe copies: a database could not go back where it was (${e?.message || e})`);
      return false;
    }
    await (busy = look().catch((e) => {
      found("unread");
      log("error", `safe copies: what the machine before left was not looked at whole (${e?.message || e})`);
    }));
    return databases().includes(join(folder(), "archive.db")) || !asidesOf(join(folder(), "archive.db")).length;
  };

  const due = async () => {
    try {
      copyStores({ dataDir, version, now });
      const last = copies()[0];
      if (!last || now() - Date.parse(String(last.at)) >= DAY_MS) await copy("daily");
    } catch (/** @type {any} */ e) {
      log("warn", `safe copies: the day's copy was not made (${e?.message || e}): it is tried again in an hour`);
    }
  };
  const daily = () => (busy = due());
  /** @param {number} ms */
  const lookIn = (ms) => {
    timer = setTimeout(() => void daily().then(() => ended || lookIn(LOOK_MS)), ms);
    timer.unref();
  };

  return {
    beforeOpen,
    daily,
    start: () => void (ended || lookIn(FIRST_LOOK_MS)),
    /** → once what it is at has ended. */
    stop: () => {
      ended = true;
      if (timer) clearTimeout(timer);
      return busy;
    },
    /** What the look found. @returns {DataState} */
    state: () => state,
    /** Whether the memory engine begins empty, to be told again what the archive holds. */
    engineAnew: () => engineAnew,
    /** Since when a copy is being made, or null: a machine stopped now would have none of today. */
    copying: () => copyingSince,
  };
}
