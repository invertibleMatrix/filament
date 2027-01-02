// @ts-check
// Backups of the memory folder (docs/memory-architecture.md §2, §11): a consistent copy of archive.db and the
// Mnemosyne database through SQLite's online backup API (a plain file copy is wrong under WAL), plus memory.json,
// gzipped with SHA-256 checksums, into `<destination>/filament-memory-<timestamp>/`. Daily at the configured hour,
// rotation keeps the newest N. Restore stops the engine, replaces the two databases and restarts it.
import { removeFileSync, tryRemoveTree } from "../../files/remove-tree.js";
import { makeOwnerOnly } from "../../files/owner-only.js";
import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { join, basename, dirname, isAbsolute, relative } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip, createGunzip } from "node:zlib";
import * as sqlite from "node:sqlite";
import { toDisk } from "../on-disk.js";
import { replaceFileSync } from "../../files/replace-file.js";
import { keepName, mayWrite } from "../../files/write-fence.js";

/** A backup's folder name, before its time. */
const BACKUP_PREFIX = "filament-memory-";
/** Where Filament keeps copies by itself of a data folder that moves between machines (services/safe-copies.js), in it. */
export const SAFE_COPIES_DIR = "safe-copies";
const DAY_MS = 24 * 60 * 60 * 1000;
/** A database's files, by how each name ends: SQLite reads a WAL left beside another file into it. */
export const DB_ENDS = ["", "-wal", "-shm"];
/** What a restore names the live file it sets aside, and the copy it makes ready beside it. */
const REPLACED = ".replaced";
const READY = ".restoring";

const stamp = (t) => new Date(t).toISOString().replace(/[:.]/g, "-").slice(0, 19);
// A file's SHA-256, read as a stream: a backup's databases may be large, and a whole read held each in memory and
// blocked the server while it read. The digest is the one a whole read gives.
const fileSha256 = async (file) => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
};
// The gzipped copy and its SHA-256, hashed as it is written: the digest of the file's bytes, a chunk at a time between
// the reads and writes. Read back whole and hashed in one go, a database of hundreds of MB would hold the event loop
// for most of a second, all of it in memory.
const gzip = async (src, dst) => {
  const hash = createHash("sha256");
  await pipeline(
    createReadStream(src),
    createGzip({ level: 6 }),
    async function* (chunks) {
      for await (const chunk of chunks) {
        hash.update(chunk);
        yield chunk;
      }
    },
    // On the disk before it closes: a backup is whole once its manifest, written last, is (x92).
    createWriteStream(dst, { flush: true }),
  );
  return { bytes: statSync(dst).size, sha256: hash.digest("hex") };
};
const gunzip = async (src, dst) => {
  // On the disk before it closes: a restore renames it over the live database (x92).
  await pipeline(createReadStream(src), createGunzip(), createWriteStream(dst, { flush: true }));
};
/** A name and nothing more: no folder of its own, no way up out of the one it is in. @param {string} name */
const plainName = (name) => !!name && name === basename(name) && name !== "." && name !== "..";
/** A backup's bank database, `bank-<bank>.db.gz`. */
const BANK_FILE = /^bank-(.+)\.db\.gz$/;

// Consistent copy of a SQLite file that may be open elsewhere (WAL): open read-only, online backup to `dest`.
export async function consistentCopy(srcFile, dest) {
  const db = new sqlite.DatabaseSync(srcFile, { readOnly: true });
  try {
    if (typeof sqlite.backup === "function") await sqlite.backup(db, dest);
    else if (typeof (/** @type {any} */ (db)).backup === "function") await (/** @type {any} */ (db)).backup(dest);
    else {
      if (existsSync(dest)) unlinkSync(dest);
      db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
    }
  } finally {
    db.close();
  }
  return statSync(dest).size;
}

/**
 * Each database a backup holds, and the live one it is of.
 * @param {string} dir @param {{ files?: Record<string, unknown> }} manifest @param {string} memoryFolder @returns {[string, string][]}
 */
function databasesIn(dir, manifest, memoryFolder) {
  /** @type {[string, string][]} */
  const puts = [
    ["archive.db.gz", join(memoryFolder, "archive.db")],
    ["mnemosyne.db.gz", join(memoryFolder, "mnemosyne", "mnemosyne.db")],
  ];
  for (const f of Object.keys(manifest.files || {})) {
    const bank = BANK_FILE.exec(f)?.[1];
    if (bank) puts.push([f, join(memoryFolder, "mnemosyne", "banks", bank, "mnemosyne.db")]);
  }
  return puts.filter(([gz]) => manifest.files?.[gz] && existsSync(join(dir, gz)));
}

/** Whether a backup on the list holds a copy of the live database `file`. @param {{ dir: string, files: string[] }} backup @param {string} memoryFolder @param {string} file */
export const holdsCopyOf = ({ dir, files }, memoryFolder, file) => databasesIn(dir, { files: Object.fromEntries(files.map((f) => [f, true])) }, memoryFolder).some(([, live]) => live === file);

/** Where memory's folder is, as a safe copy of it says: in the data folder wherever its drive is, or its whole path. @param {string} dataDir @param {string} folder */
export function placeOf(dataDir, folder) {
  const at = relative(dataDir, folder);
  return at.startsWith("..") || isAbsolute(at) ? folder : at.replaceAll("\\", "/");
}

/** @param {string} from @param {string} to */
const move = (from, to) => {
  mayWrite();
  renameSync(from, to);
};
/** Whether a file is there: throws where the disk does not say, which `existsSync` answers as none. @param {string} file */
const there = (file) => statSync(file, { throwIfNoEntry: false }) !== undefined;

/**
 * A restore its machine died in, ended before memory opens (`restoreFiles`): with a copy not in its place yet, or none
 * where a live database was, each one it set aside goes back; with all of them in place, what they replaced goes.
 * @param {readonly string[]} live  every database memory may have
 */
export function endRestore(live) {
  const ready = live.filter((f) => there(f + READY));
  for (const f of live) {
    const back = ready.length > 0 || !there(f);
    for (const end of [...DB_ENDS].reverse()) {
      if (!there(f + end + REPLACED)) continue;
      removeFileSync(f + end + (back ? "" : REPLACED));
      if (back) move(f + end + REPLACED, f + end);
    }
  }
  for (const f of ready) removeFileSync(f + READY);
}

export class BackupManager {
  // service: MemoryService (folder, archive, store); getConfig: () => memory config group
  /** @param {{ service: import("./index.js").MemoryService, getConfig?: () => any, log?: (level: string, msg: string) => void, now?: () => number }} o */
  constructor({ service, getConfig = () => ({}), log = () => {}, now = () => Date.now() }) {
    this.service = service;
    this.getConfig = getConfig;
    this.log = log;
    this.now = now;
    this.timer = null;
    this.running = null;
    this.lastRunDay = null;
  }
  cfg() {
    const b = (this.getConfig() || {}).backups || {};
    return {
      enabled: b.enabled === true,
      folder: String(b.folder || "").trim(),
      hour: Number.isFinite(Number(b.hour)) ? Number(b.hour) : 3,
      keep: Math.max(1, Number(b.keep) || 14),
    };
  }
  start(intervalMs = 60_000) {
    this.stop();
    this.timer = setInterval(
      () => this.tick().catch((e) => this.log("warn", `memory backup tick failed: ${e.message}`)),
      intervalMs,
    );
    this.timer.unref?.();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  async tick() {
    const c = this.cfg();
    if (!c.enabled || !c.folder || !this.service?.folder) return;
    const d = new Date(this.now());
    const day = d.toISOString().slice(0, 10);
    if (d.getHours() !== c.hour || this.lastRunDay === day) return;
    // The newest backup written: a folder with no manifest is one a run never finished (Filament quit during it), no
    // backup, and it has no time.
    const last = this.list().find((b) => b.at);
    if (last && last.at.slice(0, 10) === day) {
      this.lastRunDay = day;
      return;
    }
    // The day is done once its backup is written: one that failed (its drive not there yet, a database busy) is tried
    // again at the next tick of the hour.
    await this.run({ reason: "scheduled" });
    this.lastRunDay = day;
  }

  // What the app shows: destination, last backup, list.
  status() {
    const c = this.cfg();
    const list = this.list();
    return {
      enabled: c.enabled,
      folder: c.folder,
      hour: c.hour,
      keep: c.keep,
      destinationExists: !!c.folder && existsSync(c.folder),
      count: list.length,
      last: list.find((b) => b.at) || list[0] || null,
      running: !!this.running,
    };
  }
  list(folder = this.cfg().folder) {
    if (!folder || !existsSync(folder)) return [];
    const out = [];
    for (const name of readdirSync(folder)) {
      if (!name.startsWith(BACKUP_PREFIX)) continue;
      const dir = join(folder, name);
      try {
        const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
        out.push({
          dir,
          name,
          at: m.at,
          bytes: m.bytes,
          files: Object.keys(m.files || {}),
          counts: m.counts || null,
          reason: String(m.reason || ""),
          place: String(m.place ?? ""),
        });
      } catch {
        out.push({ dir, name, at: null, bytes: 0, files: [], broken: true });
      }
    }
    return out.sort((a, b) => String(b.at || b.name).localeCompare(String(a.at || a.name)));
  }
  /** The copies Filament keeps by itself of this memory folder (services/safe-copies.js), the newest first. */
  safeCopies() {
    const { dataDir, folder } = this.service || {};
    return dataDir && folder ? this.list(join(dataDir, SAFE_COPIES_DIR)).filter((c) => c.at && c.place === placeOf(dataDir, folder)) : [];
  }
  /**
   * Since when, in ms, a backup kept here may hold memory as it was — what a restore could bring back, a chat deleted
   * since among it (the footprint plan): the oldest backup on the list; where daily backups run, `keep` days back at the
   * latest, so a destination that does not read (its drive away) still counts as holding that many. null: none is kept
   * and none is taken.
   * @returns {number | null}
   */
  heldSince() {
    const c = this.cfg();
    const times = [...this.list(), ...this.safeCopies()].map((b) => Date.parse(String(b.at || ""))).filter(Number.isFinite);
    if (c.enabled && c.folder) times.push(this.now() - c.keep * DAY_MS);
    return times.length ? Math.min(...times) : null;
  }

  // One backup now. Returns the manifest. `whole` says why a database's copy does not read, or null: such a copy is no
  // backup. `more`: what else the manifest says.
  /** @param {{ reason?: string, folder?: string, whole?: ((file: string) => Promise<string | null>) | null, more?: Record<string, unknown> }} [o] */
  async run({ reason = "manual", folder = this.cfg().folder, whole = null, more = {} } = {}) {
    if (this.running) return this.running;
    this.running = (async () => {
      const src = this.service?.folder;
      if (!src) throw new Error(`no archive: ${this.service.archiveWhy()}`);
      if (!folder) throw new Error("no backup destination: set memory.backups.folder");
      mkdirSync(folder, { recursive: true });
      const stamped = `${BACKUP_PREFIX}${stamp(this.now())}`;
      let name = stamped;
      for (let n = 2; existsSync(join(folder, name)); n++) name = `${stamped}-${n}`;
      const dir = join(folder, name);
      makeOwnerOnly(dir);
      const tmp = join(dir, ".tmp");
      mkdirSync(tmp, { recursive: true });
      const files = {};
      let bytes = 0;
      let manifest;
      const add = async (label, plain) => {
        const why = await whole?.(plain);
        if (why) throw new Error(`${label} does not read whole: ${why}`);
        const gz = join(dir, `${label}.gz`);
        const written = await gzip(plain, gz);
        files[`${label}.gz`] = { bytes: written.bytes, sha256: written.sha256, plainBytes: statSync(plain).size };
        bytes += written.bytes;
      };
      try {
        const arch = join(src, "archive.db");
        if (existsSync(arch)) {
          const copy = join(tmp, "archive.db");
          if (this.service.archive?.backupTo) await this.service.archive.backupTo(copy);
          else await consistentCopy(arch, copy);
          await add("archive.db", copy);
        }
        const mn = join(src, "mnemosyne", "mnemosyne.db");
        if (existsSync(mn)) {
          const copy = join(tmp, "mnemosyne.db");
          await consistentCopy(mn, copy);
          await add("mnemosyne.db", copy);
        }
        const banks = join(src, "mnemosyne", "banks");
        if (existsSync(banks))
          for (const b of readdirSync(banks)) {
            const f = join(banks, b, "mnemosyne.db");
            if (existsSync(f)) {
              const copy = join(tmp, `bank-${b}.db`);
              await consistentCopy(f, copy);
              await add(`bank-${b}.db`, copy);
            }
          }
        const man = join(src, "memory.json");
        if (existsSync(man)) {
          copyFileSync(man, join(dir, "memory.json"));
          toDisk(join(dir, "memory.json"));
          // The copy's bytes are hashed — the file's as it was copied, whatever writes it while the hash reads.
          files["memory.json"] = { bytes: statSync(man).size, sha256: await fileSha256(join(dir, "memory.json")) };
        }
        const cfgFile = join(src, "mnemosyne", "config.yaml");
        if (existsSync(cfgFile)) {
          copyFileSync(cfgFile, join(dir, "config.yaml"));
          toDisk(join(dir, "config.yaml"));
          files["config.yaml"] = { bytes: statSync(cfgFile).size, sha256: await fileSha256(join(dir, "config.yaml")) };
        }
        manifest = {
          version: 1,
          at: new Date(this.now()).toISOString(),
          reason,
          source: src,
          bytes,
          files,
          counts: this.service.archive?.counts?.() || null,
          ...more,
        };
        // The backup is whole once its manifest is: put in its place on the disk, never torn (x92).
        writeFileSync(join(dir, "manifest.json.tmp"), JSON.stringify(manifest, null, 2), { flush: true });
        replaceFileSync(join(dir, "manifest.json.tmp"), join(dir, "manifest.json"));
      } catch (e) {
        // One with no manifest stands on the list as a broken backup.
        await tryRemoveTree(dir);
        throw e;
      } finally {
        await tryRemoveTree(tmp, dir);
      }
      await this.rotate(folder);
      this.service.noteBackup?.(manifest);
      this.log("info", `memory: backup written to ${dir} (${Math.round(bytes / 1024)} KB, ${reason})`);
      return { ...manifest, dir, name };
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }
  async rotate(folder = this.cfg().folder) {
    const keep = this.cfg().keep;
    const list = this.list(folder);
    const whole = list.filter((b) => b.at);
    // One with no manifest a run never finished: no backup, so it takes no backup's place, and goes once it is a day old.
    const unfinished = list.filter((b) => !b.at && !existsSync(join(b.dir, "manifest.json")) && this.now() - (statSync(b.dir, { throwIfNoEntry: false })?.mtimeMs ?? 0) > DAY_MS);
    const gone = [...whole.slice(keep), ...unfinished];
    for (const b of gone) await tryRemoveTree(b.dir);
    return gone.length;
  }

  // Verify a backup's checksums. Every file a manifest lists is one of the backup's own folder, as a backup writes them:
  // a name that is a path, or a bank named as one, would be read and restored outside the folders it belongs in.
  /** @param {string} dir @param {(name: string) => boolean} [wanted]  the files looked at: all, unless said */
  async verify(dir, wanted = () => true) {
    const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    const problems = [];
    for (const [f, info] of Object.entries(m.files || {}).filter(([name]) => wanted(name))) {
      const bank = BANK_FILE.exec(f)?.[1];
      if (!plainName(f) || (bank != null && !plainName(bank))) {
        problems.push(`${f}: names a path, not a file of its own`);
        continue;
      }
      const p = join(dir, f);
      if (!there(p)) {
        problems.push(`${f}: missing`);
        continue;
      }
      if (info.sha256 && (await fileSha256(p)) !== info.sha256) problems.push(`${f}: checksum differs`);
    }
    return { ok: !problems.length, problems, manifest: m };
  }

  // Replace the live databases with a backup's. The caller stops the engine and closes the archive around this, and
  // memory is replaced whole or not at all: every database is copied in beside the one it replaces first, then the live
  // ones are set aside with their -wal and -shm (SQLite would read a WAL left beside a copy into it), then the copies
  // take their places. A copy that fails (a damaged backup, a full disk), or a database something still holds, stops
  // the restore with memory as it was. `only`: this one database of it alone, memory.json left as it is, and what it
  // replaces kept under the name `kept` gives it.
  /** @param {string} dir @param {string} memoryFolder @param {{ only?: string | null, kept?: ((file: string) => string) | null }} [o] */
  async restoreFiles(dir, memoryFolder, { only = null, kept = null } = {}) {
    const replaced = kept ?? ((/** @type {string} */ f) => f + REPLACED);
    const v = await this.verify(dir, only ? (name) => databasesIn(dir, { files: { [name]: 1 } }, memoryFolder).some(([gz, live]) => gz === name && live === only) : undefined);
    if (!v.ok) throw new Error(`backup failed verification: ${v.problems.join("; ")}`);
    mkdirSync(join(memoryFolder, "mnemosyne"), { recursive: true });
    const todo = databasesIn(dir, v.manifest, memoryFolder).filter(([, live]) => !only || live === only);
    if (only && !todo.length) throw new Error(`it holds no ${basename(only)}`);
    /** The live files set aside, and the copies in their places: undone if the restore stops. */
    const aside = [];
    const placed = [];
    try {
      for (const [gz, dest] of todo) {
        mkdirSync(dirname(dest), { recursive: true });
        await gunzip(join(dir, gz), dest + READY);
      }
      for (const [, dest] of todo)
        for (const f of DB_ENDS.map((end) => dest + end))
          if (existsSync(f)) {
            move(f, replaced(f));
            aside.push(f);
          }
      for (const [, dest] of todo) {
        move(dest + READY, dest);
        keepName(dest);
        placed.push(dest);
      }
    } catch (e) {
      for (const f of placed)
        try {
          removeFileSync(f);
        } catch {}
      let back = true;
      for (const f of aside)
        try {
          move(replaced(f), f);
        } catch {
          back = false;
        }
      // While one is not back, the copies stay: by them the next start on such a drive puts it back (`endRestore`).
      if (back)
        for (const [, dest] of todo)
          try {
            removeFileSync(dest + READY);
          } catch {}
      throw e;
    }
    if (!kept)
      for (const f of aside)
        try {
          removeFileSync(replaced(f));
        } catch {}
    const restored = todo.map(([, dest]) => basename(dest));
    if (!only && existsSync(join(dir, "memory.json"))) {
      try {
        const cur = JSON.parse(readFileSync(join(memoryFolder, "memory.json"), "utf8"));
        const old = JSON.parse(readFileSync(join(dir, "memory.json"), "utf8"));
        writeFileSync(
          join(memoryFolder, "memory.json.tmp"),
          JSON.stringify(
            { ...old, ...cur, restoredFrom: dir, restoredAt: new Date(this.now()).toISOString() },
            null,
            2,
          ),
          { flush: true },
        );
        replaceFileSync(join(memoryFolder, "memory.json.tmp"), join(memoryFolder, "memory.json"));
      } catch {}
    }
    return { restored, from: dir };
  }
}
